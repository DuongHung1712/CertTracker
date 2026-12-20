use std::time::Duration;

use async_trait::async_trait;
use reqwest::header::{HeaderValue, CONTENT_TYPE};
use serde::Deserialize;
use serde_json::json;
use url::Url;

use crate::clients::supabase::{net_err, rest_headers};
use crate::config::Config;
use crate::domain::models::CurrentUser;
use crate::error::AppError;

const TIMEOUT_MEDIUM: Duration = Duration::from_secs(15);

#[async_trait]
pub trait StorageGateway: Send + Sync {
    async fn signed_url(
        &self,
        user: &CurrentUser,
        bucket: &str,
        path: &str,
        expires_in_secs: u32,
    ) -> Result<String, AppError>;
}

pub struct SupabaseStorage {
    http: reqwest::Client,
    supabase_url: String,
    anon_key: String,
}

impl SupabaseStorage {
    pub fn new(http: reqwest::Client, config: &Config) -> Self {
        Self {
            http,
            supabase_url: config.supabase_url.trim_end_matches('/').to_string(),
            anon_key: config.supabase_anon_key.clone(),
        }
    }
}

/// Builds a properly percent-encoded Supabase Storage sign URL.
/// Rejects empty, `.` and `..` segments instead of letting the url crate normalise them.
pub fn build_storage_sign_url(
    supabase_url: &str,
    bucket: &str,
    path: &str,
) -> Result<String, AppError> {
    if path
        .split('/')
        .any(|s| s.is_empty() || s == "." || s == ".." || s.contains('\\'))
    {
        return Err(AppError::not_found(
            "evidence_not_found",
            "Evidence not found.",
        ));
    }
    let mut url = Url::parse(supabase_url).map_err(|e| {
        AppError::internal(
            "storage_sign_failed",
            "Could not sign evidence URL.",
            Some(format!("invalid supabase_url: {e}")),
        )
    })?;
    {
        let mut segments = url.path_segments_mut().map_err(|_| {
            AppError::internal(
                "storage_sign_failed",
                "Could not sign evidence URL.",
                Some("supabase_url cannot be a base URL".to_string()),
            )
        })?;
        segments.pop_if_empty();
        segments.push("storage");
        segments.push("v1");
        segments.push("object");
        segments.push("sign");
        segments.push(bucket);
        for segment in path.split('/') {
            segments.push(segment);
        }
    }
    Ok(url.into())
}

#[async_trait]
impl StorageGateway for SupabaseStorage {
    async fn signed_url(
        &self,
        user: &CurrentUser,
        bucket: &str,
        path: &str,
        expires_in_secs: u32,
    ) -> Result<String, AppError> {
        let url = build_storage_sign_url(&self.supabase_url, bucket, path)?;
        let mut headers = rest_headers(&self.anon_key, &user.access_token)?;
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

        let resp = self
            .http
            .post(&url)
            .headers(headers)
            .timeout(TIMEOUT_MEDIUM)
            .json(&json!({ "expiresIn": expires_in_secs }))
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    "storage_sign_failed",
                    "Could not sign evidence URL.",
                    Some(net_err(&e).to_string()),
                )
            })?;

        if !resp.status().is_success() {
            return Err(AppError::not_found(
                "evidence_not_found",
                "Evidence not found.",
            ));
        }

        #[derive(Deserialize)]
        struct SignedResp {
            #[serde(rename = "signedURL")]
            signed_url_upper: Option<String>,
            #[serde(rename = "signedUrl")]
            signed_url_camel: Option<String>,
        }
        let body: SignedResp = resp.json().await.map_err(|e| {
            AppError::internal(
                "storage_sign_failed",
                "Could not sign evidence URL.",
                Some(net_err(&e).to_string()),
            )
        })?;

        let raw_url = body
            .signed_url_upper
            .or(body.signed_url_camel)
            .ok_or_else(|| {
                AppError::internal(
                    "storage_sign_failed",
                    "Could not sign evidence URL.",
                    Some("signedURL missing in storage response".to_string()),
                )
            })?;

        if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
            Ok(raw_url)
        } else if raw_url.starts_with("/storage/v1") {
            Ok(format!("{}{raw_url}", self.supabase_url))
        } else {
            let sep = if raw_url.starts_with('/') { "" } else { "/" };
            Ok(format!("{}/storage/v1{sep}{raw_url}", self.supabase_url))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_storage_sign_url_percent_encodes_segments() {
        let url = build_storage_sign_url(
            "https://example.supabase.co",
            "certificates",
            "member 1/cert #2?v=1&x=100%.pdf",
        )
        .unwrap();
        assert_eq!(
            url,
            "https://example.supabase.co/storage/v1/object/sign/certificates/member%201/cert%20%232%3Fv=1&x=100%25.pdf"
        );
    }

    #[test]
    fn storage_sign_url_rejects_traversal_and_empty_segments() {
        let ok = build_storage_sign_url("https://x.supabase.co", "certificates", "m 1/r/a b.png")
            .unwrap();
        assert_eq!(
            ok,
            "https://x.supabase.co/storage/v1/object/sign/certificates/m%201/r/a%20b.png"
        );
        for bad in [
            "m-1/../m-2/a.png",
            "m-1/./a.png",
            "m-1//a.png",
            "/m-1/a.png",
            "m-1/a.png/",
            "m-1\\..\\a.png",
            "m-1/..",
        ] {
            assert!(
                build_storage_sign_url("https://x.supabase.co", "certificates", bad).is_err(),
                "{bad} must be refused"
            );
        }
    }
}
