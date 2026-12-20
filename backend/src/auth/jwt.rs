use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::time::{Duration, Instant};

use jsonwebtoken::jwk::{AlgorithmParameters, JwkSet, KeyAlgorithm};
use jsonwebtoken::{Algorithm, DecodingKey};
use tokio::sync::{Mutex, RwLock};
use uuid::Uuid;

use crate::config::JwtConfig;

const REFRESH_INTERVAL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone)]
pub struct VerifiedClaims {
    pub sub: Uuid,
    pub role: String,
    pub raw: serde_json::Value,
}

type Fetcher = Box<dyn Fn() -> Pin<Box<dyn Future<Output = Option<JwkSet>> + Send>> + Send + Sync>;

pub struct JwksVerifier {
    fetch: Fetcher,
    keys: RwLock<HashMap<String, (Algorithm, DecodingKey)>>,
    last_fetch: Mutex<Option<Instant>>,
    audience: String,
    issuer: Option<String>,
    refresh_interval: Duration,
}

impl JwksVerifier {
    pub fn new(cfg: &JwtConfig, http: reqwest::Client) -> Self {
        let url = cfg.jwks_url.clone();
        Self::with_fetcher(
            cfg,
            Box::new(move || {
                let (http, url) = (http.clone(), url.clone());
                Box::pin(async move {
                    http.get(&url)
                        .timeout(Duration::from_secs(5))
                        .send()
                        .await
                        .ok()?
                        .error_for_status()
                        .ok()?
                        .json::<JwkSet>()
                        .await
                        .ok()
                })
            }),
        )
    }

    pub fn with_static_keys(keys: JwkSet, cfg: &JwtConfig) -> Self {
        Self::with_fetcher(
            cfg,
            Box::new(move || {
                let keys = keys.clone();
                Box::pin(async move { Some(keys) })
            }),
        )
    }

    pub(crate) fn with_fetcher(cfg: &JwtConfig, fetch: Fetcher) -> Self {
        Self {
            fetch,
            keys: RwLock::new(HashMap::new()),
            last_fetch: Mutex::new(None),
            audience: cfg.audience.clone(),
            issuer: cfg.issuer.clone(),
            refresh_interval: REFRESH_INTERVAL,
        }
    }

    /// Fetches the key set once at startup; `false` if no usable keys arrived (the lazy refresh still recovers).
    pub async fn warm(&self) -> bool {
        self.key_for("").await;
        !self.keys.read().await.is_empty()
    }

    /// `None` for every invalid token; no detail about why leaves this function.
    pub async fn verify(&self, token: &str) -> Option<VerifiedClaims> {
        let header = jsonwebtoken::decode_header(token).ok()?;
        let kid = header.kid?;
        let (alg, key) = self.key_for(&kid).await?;
        // The JWK decides the algorithm; a token header that disagrees is rejected.
        if header.alg != alg {
            return None;
        }
        let mut v = jsonwebtoken::Validation::new(alg);
        v.leeway = 0;
        v.validate_nbf = true;
        v.set_audience(&[&self.audience]);
        v.set_required_spec_claims(&["exp", "aud", "sub"]);
        if let Some(iss) = &self.issuer {
            v.set_issuer(&[iss]);
        }
        let raw = jsonwebtoken::decode::<serde_json::Value>(token, &key, &v)
            .ok()?
            .claims;
        let sub = Uuid::parse_str(raw.get("sub")?.as_str()?).ok()?;
        let role = raw.get("role")?.as_str()?.to_string();
        Some(VerifiedClaims { sub, role, raw })
    }

    async fn key_for(&self, kid: &str) -> Option<(Algorithm, DecodingKey)> {
        if let Some(k) = self.keys.read().await.get(kid) {
            return Some(k.clone());
        }
        // One refetch per interval; the lock also serialises concurrent unknown-kid lookups.
        let mut last = self.last_fetch.lock().await;
        if let Some(k) = self.keys.read().await.get(kid) {
            return Some(k.clone());
        }
        if last.is_some_and(|t| t.elapsed() < self.refresh_interval) {
            return None;
        }
        *last = Some(Instant::now());
        let set = (self.fetch)().await?;
        let parsed = parse_keys(&set);
        // An empty or unusable set keeps the previous keys; the attempt still counts toward the window.
        if parsed.is_empty() {
            return None;
        }
        let found = parsed.get(kid).cloned();
        *self.keys.write().await = parsed;
        found
    }
}

fn parse_keys(set: &JwkSet) -> HashMap<String, (Algorithm, DecodingKey)> {
    set.keys
        .iter()
        .filter_map(|jwk| {
            let kid = jwk.common.key_id.clone()?;
            let alg = match (&jwk.common.key_algorithm, &jwk.algorithm) {
                (Some(KeyAlgorithm::ES256), AlgorithmParameters::EllipticCurve(_)) => {
                    Algorithm::ES256
                }
                (Some(KeyAlgorithm::RS256), AlgorithmParameters::RSA(_)) => Algorithm::RS256,
                (None, AlgorithmParameters::EllipticCurve(_)) => Algorithm::ES256,
                (None, AlgorithmParameters::RSA(_)) => Algorithm::RS256,
                _ => return None,
            };
            Some((kid, (alg, DecodingKey::from_jwk(jwk).ok()?)))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
    use base64::Engine;
    use jsonwebtoken::{encode, EncodingKey, Header};
    use serde_json::{json, Value};

    use super::*;

    // Test-only P-256 key (tests/fixtures); x/y are its public coordinates.
    const PRIV_DER: &[u8] = include_bytes!("../../tests/fixtures/es256_test_private.der");
    const X: &str = "TgbcCC8DnAU6JMrk9VXzqGxmvCi7nvmYqk74pioHow4";
    const Y: &str = "XDIKDPVaH0IulWp5INIqsg2TC8-yBlT0zVHF5R4MHls";
    const SUB: &str = "6f1d3c5e-0b7a-4c1e-9d2f-3a4b5c6d7e8f";

    fn cfg() -> JwtConfig {
        JwtConfig {
            jwks_url: "http://127.0.0.1:1/jwks".into(),
            audience: "authenticated".into(),
            issuer: None,
        }
    }

    fn jwks() -> JwkSet {
        serde_json::from_value(json!({"keys": [
            {"kty": "EC", "crv": "P-256", "alg": "ES256", "use": "sig", "kid": "k1", "x": X, "y": Y}
        ]}))
        .unwrap()
    }

    fn now() -> i64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64
    }

    fn claims() -> Value {
        json!({"sub": SUB, "role": "authenticated", "aud": "authenticated", "exp": now() + 600})
    }

    fn sign(claims: &Value, kid: &str) -> String {
        let mut h = Header::new(Algorithm::ES256);
        h.kid = Some(kid.into());
        encode(&h, claims, &EncodingKey::from_ec_der(PRIV_DER)).unwrap()
    }

    fn verifier() -> JwksVerifier {
        JwksVerifier::with_static_keys(jwks(), &cfg())
    }

    #[tokio::test]
    async fn accepts_valid_es256() {
        let c = claims();
        let got = verifier().verify(&sign(&c, "k1")).await.unwrap();
        assert_eq!(got.sub.to_string(), SUB);
        assert_eq!(got.role, "authenticated");
        assert_eq!(got.raw, c);
    }

    #[tokio::test]
    async fn rejects_expired() {
        let mut c = claims();
        c["exp"] = json!(now() - 60);
        assert!(verifier().verify(&sign(&c, "k1")).await.is_none());
    }

    #[tokio::test]
    async fn rejects_wrong_audience() {
        let mut c = claims();
        c["aud"] = json!("other");
        assert!(verifier().verify(&sign(&c, "k1")).await.is_none());
    }

    #[tokio::test]
    async fn rejects_unknown_kid() {
        assert!(verifier().verify(&sign(&claims(), "nope")).await.is_none());
    }

    #[tokio::test]
    async fn rejects_alg_none() {
        let enc = |v: Value| B64.encode(v.to_string());
        let token = format!(
            "{}.{}.",
            enc(json!({"alg": "none", "typ": "JWT", "kid": "k1"})),
            enc(claims())
        );
        assert!(verifier().verify(&token).await.is_none());
    }

    #[tokio::test]
    async fn rejects_hs256_signed_with_public_key_bytes() {
        let secret = [B64.decode(X).unwrap(), B64.decode(Y).unwrap()].concat();
        let mut h = Header::new(Algorithm::HS256);
        h.kid = Some("k1".into());
        let token = encode(&h, &claims(), &EncodingKey::from_secret(&secret)).unwrap();
        assert!(verifier().verify(&token).await.is_none());
    }

    #[tokio::test]
    async fn rejects_missing_sub() {
        let mut c = claims();
        c.as_object_mut().unwrap().remove("sub");
        assert!(verifier().verify(&sign(&c, "k1")).await.is_none());
    }

    #[tokio::test]
    async fn rejects_non_uuid_sub() {
        let mut c = claims();
        c["sub"] = json!("not-a-uuid");
        assert!(verifier().verify(&sign(&c, "k1")).await.is_none());
    }

    #[tokio::test]
    async fn refreshes_keys_once_on_unknown_kid() {
        let count = Arc::new(AtomicUsize::new(0));
        let counter = count.clone();
        let v = JwksVerifier::with_fetcher(
            &cfg(),
            Box::new(move || {
                counter.fetch_add(1, Ordering::SeqCst);
                Box::pin(async { Some(jwks()) })
            }),
        );
        let token = sign(&claims(), "unknown");
        assert!(v.verify(&token).await.is_none());
        assert!(v.verify(&token).await.is_none());
        assert_eq!(count.load(Ordering::SeqCst), 1);
        // A known kid is found after the first refresh without another fetch.
        assert!(v.verify(&sign(&claims(), "k1")).await.is_some());
        assert_eq!(count.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn rejects_wrong_issuer() {
        let mut c = claims();
        c["iss"] = json!("https://other.example");
        let token = sign(&c, "k1");
        let mut with_iss = cfg();
        with_iss.issuer = Some("https://auth.example".into());
        let v = JwksVerifier::with_static_keys(jwks(), &with_iss);
        assert!(v.verify(&token).await.is_none());
        c["iss"] = json!("https://auth.example");
        assert!(v.verify(&sign(&c, "k1")).await.is_some());
    }

    #[tokio::test]
    async fn rejects_not_yet_valid() {
        let mut c = claims();
        c["nbf"] = json!(now() + 600);
        assert!(verifier().verify(&sign(&c, "k1")).await.is_none());
    }

    #[tokio::test]
    async fn empty_refresh_keeps_previous_keys() {
        let count = Arc::new(AtomicUsize::new(0));
        let counter = count.clone();
        let mut v = JwksVerifier::with_fetcher(
            &cfg(),
            Box::new(move || {
                let first = counter.fetch_add(1, Ordering::SeqCst) == 0;
                Box::pin(async move {
                    Some(if first {
                        jwks()
                    } else {
                        serde_json::from_value(json!({"keys": []})).unwrap()
                    })
                })
            }),
        );
        v.refresh_interval = Duration::ZERO;
        assert!(v.verify(&sign(&claims(), "k1")).await.is_some());
        assert!(v.verify(&sign(&claims(), "other")).await.is_none());
        assert_eq!(count.load(Ordering::SeqCst), 2);
        assert!(v.verify(&sign(&claims(), "k1")).await.is_some());
    }
}
