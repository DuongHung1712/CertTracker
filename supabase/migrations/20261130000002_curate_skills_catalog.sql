-- Curates the skills catalogue:
-- 1. Safely merges and removes 14 obscure/legacy DC34 skills into closely related canonical skills
--    so existing member_skills and skill_certificate_links references are preserved without data loss.
-- 2. Adds 31 modern, high-value skills across all 9 domains (172 canonical seeded skills total).
-- 3. Re-sequences sort_order contiguously (1..172) grouped by domain.

-- 1. Safely merge child rows (member_skills, skill_certificate_links) from obscure/legacy
--    skills into canonical skills before removing them.
do $$
declare
  v_pair record;
begin
  for v_pair in
    select *
    from (values
      -- Backend & Systems (9 removed)
      -- AdonisJS -> Node.js & NestJS Architecture
      ('5eed0000-0000-0000-0000-0000dc340014'::uuid, '5eed0000-0000-0000-0000-00000000a220'::uuid),
      -- CakePHP, FuelPHP -> PHP
      ('5eed0000-0000-0000-0000-0000dc340025'::uuid, '5eed0000-0000-0000-0000-0000dc340022'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340026'::uuid, '5eed0000-0000-0000-0000-0000dc340022'::uuid),
      -- Rocket (Rust), Loco (Rust) -> Rust Systems & Web Services (Axum/Tokio)
      ('5eed0000-0000-0000-0000-0000dc340034'::uuid, '5eed0000-0000-0000-0000-00000000a222'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340037'::uuid, '5eed0000-0000-0000-0000-00000000a222'::uuid),
      -- Beego (Go) -> Go (Golang) Microservices & Concurrency
      ('5eed0000-0000-0000-0000-0000dc340041'::uuid, '5eed0000-0000-0000-0000-00000000a221'::uuid),
      -- Sinatra (Ruby), Camping (Ruby) -> Ruby
      ('5eed0000-0000-0000-0000-0000dc340058'::uuid, '5eed0000-0000-0000-0000-0000dc340056'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340059'::uuid, '5eed0000-0000-0000-0000-0000dc340056'::uuid),
      -- ZeroMQ -> Distributed Systems & Resilient Messaging
      ('5eed0000-0000-0000-0000-0000dc340108'::uuid, '5eed0000-0000-0000-0000-00000000a206'::uuid),

      -- Frontend & Web (2 removed)
      -- MathML -> HTML5 & Semantic Markup
      ('5eed0000-0000-0000-0000-0000dc340148'::uuid, '5eed0000-0000-0000-0000-0000dc340051'::uuid),
      -- Sketch -> Figma
      ('5eed0000-0000-0000-0000-0000dc340152'::uuid, '5eed0000-0000-0000-0000-0000dc340150'::uuid),

      -- DevOps & SRE (3 removed)
      -- TeamCity, Octopus Deploy -> CI/CD Pipeline Automation
      ('5eed0000-0000-0000-0000-0000dc340125'::uuid, '5eed0000-0000-0000-0000-00000000a209'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340127'::uuid, '5eed0000-0000-0000-0000-00000000a209'::uuid),
      -- Microsoft IIS -> C# & .NET 8 Web API
      ('5eed0000-0000-0000-0000-0000dc340182'::uuid, '5eed0000-0000-0000-0000-00000000a224'::uuid)
    ) as pairs (source_id, target_id)
  loop
    if exists (select 1 from public.skills where id = v_pair.source_id)
       and exists (select 1 from public.skills where id = v_pair.target_id) then

      -- 1a. Merge conflicting member_skills rows (same member rated both source and target),
      --     preserving a coherent review tuple from the stronger row.
      with ranked as (
        select
          t.id as target_row_id,
          (
            (s.current_level,
             case s.verification_status
               when 'certified' then 4
               when 'pending_review' then 3
               when 'returned' then 2
               else 1
             end,
             s.last_evaluated_at)
            >
            (t.current_level,
             case t.verification_status
               when 'certified' then 4
               when 'pending_review' then 3
               when 'returned' then 2
               else 1
             end,
             t.last_evaluated_at)
          ) as source_wins,
          s.current_level as s_level,
          s.verification_status as s_status,
          s.manager_endorsement_requested as s_endorsement,
          s.reviewed_by as s_reviewed_by,
          s.reviewed_at as s_reviewed_at,
          s.review_note as s_review_note,
          s.years_of_experience as s_yoe,
          s.last_evaluated_at as s_evaluated_at,
          s.evidence_note as s_evidence_note
        from public.member_skills t
        join public.member_skills s
          on s.member_id = t.member_id
         and s.skill_id = v_pair.source_id
        where t.skill_id = v_pair.target_id
      )
      update public.member_skills t
      set
        current_level = case when r.source_wins then r.s_level else t.current_level end,
        verification_status = case when r.source_wins then r.s_status else t.verification_status end,
        manager_endorsement_requested = case when r.source_wins then r.s_endorsement else t.manager_endorsement_requested end,
        reviewed_by = case when r.source_wins then r.s_reviewed_by else t.reviewed_by end,
        reviewed_at = case when r.source_wins then r.s_reviewed_at else t.reviewed_at end,
        review_note = case when r.source_wins then r.s_review_note else t.review_note end,
        years_of_experience = greatest(t.years_of_experience, r.s_yoe),
        last_evaluated_at = greatest(t.last_evaluated_at, r.s_evaluated_at),
        evidence_note = case
          when r.source_wins then coalesce(nullif(btrim(r.s_evidence_note), ''), nullif(btrim(t.evidence_note), ''))
          else coalesce(nullif(btrim(t.evidence_note), ''), nullif(btrim(r.s_evidence_note), ''))
        end
      from ranked r
      where t.id = r.target_row_id;

      delete from public.member_skills s
      using public.member_skills t
      where s.skill_id = v_pair.source_id
        and t.skill_id = v_pair.target_id
        and s.member_id = t.member_id;

      update public.member_skills
      set skill_id = v_pair.target_id
      where skill_id = v_pair.source_id;

      -- 1b. Merge skill_certificate_links (keep max proves_level on conflict).
      update public.skill_certificate_links t
      set proves_level = greatest(t.proves_level, s.proves_level)
      from public.skill_certificate_links s
      where s.skill_id = v_pair.source_id
        and t.skill_id = v_pair.target_id
        and s.certificate_id = t.certificate_id;

      delete from public.skill_certificate_links s
      using public.skill_certificate_links t
      where s.skill_id = v_pair.source_id
        and t.skill_id = v_pair.target_id
        and s.certificate_id = t.certificate_id;

      update public.skill_certificate_links
      set skill_id = v_pair.target_id
      where skill_id = v_pair.source_id;

      -- 1c. Remove the now-unreferenced obscure/legacy skill.
      delete from public.skills where id = v_pair.source_id;
    end if;
  end loop;
end;
$$;

-- 2. Add 31 modern, useful skills across all 9 domains.
insert into public.skills (id, code, name, domain_id, description, benchmark_level, sort_order)
select
  v.id,
  v.code,
  v.name,
  (select id from public.skill_domains where slug = v.domain_slug),
  v.description,
  v.benchmark_level,
  v.sort_order
from (values
  -- Cloud & Infrastructure (+3)
  ('5eed0000-0000-0000-0000-00000000a266'::uuid, 'SKL-CLD-08', 'Edge Computing & CDN (Cloudflare Workers & Fastly)', 'cloud',
    'Deploying low-latency edge functions, CDN caching policies, WAF rules, and globally distributed KV/Durable Object state.', 3, 1001),
  ('5eed0000-0000-0000-0000-00000000a267'::uuid, 'SKL-CLD-09', 'Platform Engineering & Internal Developer Platforms', 'cloud',
    'Building self-service Internal Developer Platforms with Backstage portals, golden paths, Crossplane compositions, and paved roads.', 3, 1002),
  ('5eed0000-0000-0000-0000-00000000a268'::uuid, 'SKL-CLD-10', 'Service Mesh & Cloud-Native Networking (Istio & Cilium)', 'cloud',
    'Operating eBPF-based container networking, Istio/Cilium traffic policies, mTLS identity, and L7 observability across clusters.', 3, 1003),

  -- Backend & Systems (+3)
  ('5eed0000-0000-0000-0000-00000000a269'::uuid, 'SKL-BED-13', 'Durable Execution & Workflow Engines (Temporal & Inngest)', 'backend',
    'Orchestrating long-running, fault-tolerant business workflows with deterministic retries, timers, signals, and compensating sagas.', 3, 1004),
  ('5eed0000-0000-0000-0000-00000000a270'::uuid, 'SKL-BED-14', 'Modern Load & Performance Testing (k6)', 'backend',
    'Authoring code-based k6 load, spike, and soak tests with SLO thresholds, CI regression gates, and bottleneck profiling.', 3, 1005),
  ('5eed0000-0000-0000-0000-00000000a271'::uuid, 'SKL-BED-15', 'Zero-Downtime Database Migrations & Schema Evolution', 'backend',
    'Executing expand-and-contract schema changes, concurrent index creation, dual-write backfills, and safe rollbacks on live databases.', 3, 1006),

  -- Frontend & Web (+4)
  ('5eed0000-0000-0000-0000-00000000a272'::uuid, 'SKL-FED-10', 'Svelte 5 & Astro Web Frameworks', 'frontend',
    'Building high-speed content and interactive web apps using Astro islands architecture, Svelte 5 runes, and minimal client JavaScript.', 3, 1007),
  ('5eed0000-0000-0000-0000-00000000a273'::uuid, 'SKL-FED-11', 'Frontend Build Tooling & Monorepos (Vite & Turborepo)', 'frontend',
    'Configuring Vite/esbuild bundlers, Turborepo remote caching, workspace dependency graphs, and fast incremental CI builds.', 3, 1008),
  ('5eed0000-0000-0000-0000-00000000a274'::uuid, 'SKL-FED-12', 'Web Animations & View Transitions', 'frontend',
    'Crafting accessible 60fps UI motion with the View Transitions API, CSS scroll-driven animations, Motion, and reduced-motion fallbacks.', 3, 1009),
  ('5eed0000-0000-0000-0000-00000000a275'::uuid, 'SKL-FED-13', 'WebAssembly (WASM)', 'frontend',
    'Compiling Rust or C/C++ modules to WebAssembly for compute-intensive browser workloads, Web Worker offloading, and JS interop.', 3, 1010),

  -- DevOps & SRE (+2)
  ('5eed0000-0000-0000-0000-00000000a276'::uuid, 'SKL-OPS-08', 'Software Supply Chain Security (SBOM, Cosign & SLSA)', 'devops',
    'Generating CycloneDX/SPDX SBOMs, signing container images with Cosign/Sigstore, and enforcing SLSA provenance attestations in CI.', 3, 1011),
  ('5eed0000-0000-0000-0000-00000000a277'::uuid, 'SKL-OPS-09', 'Kubernetes Policy & Autoscaling (Karpenter & Kyverno)', 'devops',
    'Enforcing Kubernetes admission policies with Kyverno/OPA and right-sizing cluster compute using Karpenter and KEDA autoscaling.', 3, 1012),

  -- Security & Compliance (+4)
  ('5eed0000-0000-0000-0000-00000000a278'::uuid, 'SKL-SEC-07', 'AI & LLM Security (OWASP LLM Top 10)', 'security',
    'Defending AI systems against prompt injection, insecure output handling, data leakage, model abuse, and excessive agency.', 3, 1013),
  ('5eed0000-0000-0000-0000-00000000a279'::uuid, 'SKL-SEC-08', 'DevSecOps & Container/Kubernetes Security', 'security',
    'Hardening Kubernetes workloads with Pod Security Standards, Falco runtime detection, image vulnerability gating, and least-privilege RBAC.', 3, 1014),
  ('5eed0000-0000-0000-0000-00000000a280'::uuid, 'SKL-SEC-09', 'Security Compliance & Governance (SOC 2, ISO 27001 & GDPR)', 'security',
    'Implementing auditable security controls, evidence automation, data residency policies, and privacy-by-design practices for compliance.', 3, 1015),
  ('5eed0000-0000-0000-0000-00000000a281'::uuid, 'SKL-SEC-10', 'Passkeys & WebAuthn Authentication', 'security',
    'Implementing phishing-resistant passwordless authentication using FIDO2, WebAuthn ceremonies, passkey sync, and account recovery.', 3, 1016),

  -- Data & AI (+5)
  ('5eed0000-0000-0000-0000-00000000a282'::uuid, 'SKL-AI-03', 'AI Agents & Model Context Protocol (MCP)', 'data_ai',
    'Building autonomous multi-step AI agents with MCP tool servers, structured state graphs, human-in-the-loop approvals, and sandboxed execution.', 3, 1017),
  ('5eed0000-0000-0000-0000-00000000a283'::uuid, 'SKL-AI-04', 'LLM Evaluation, Guardrails & Observability', 'data_ai',
    'Operating automated LLM eval suites, hallucination and toxicity guardrails, prompt tracing, latency/cost telemetry, and regression benchmarks.', 3, 1018),
  ('5eed0000-0000-0000-0000-00000000a284'::uuid, 'SKL-AI-05', 'Fine-Tuning & PEFT (LoRA & QLoRA)', 'data_ai',
    'Curating instruction datasets and fine-tuning open-weight foundation models using LoRA/QLoRA, DPO alignment, and quantization.', 3, 1019),
  ('5eed0000-0000-0000-0000-00000000a285'::uuid, 'SKL-DAT-07', 'Lakehouse & Modern Analytics (Iceberg, DuckDB & ClickHouse)', 'data_ai',
    'Architecting open table formats with Apache Iceberg/Delta Lake and high-speed analytical queries using DuckDB and ClickHouse.', 3, 1020),
  ('5eed0000-0000-0000-0000-00000000a286'::uuid, 'SKL-DAT-08', 'Data Orchestration & Workflow Pipelines (Airflow & Dagster)', 'data_ai',
    'Scheduling asset-centric data pipelines with Dagster or Apache Airflow, managing backfills, SLAs, lineage, and failure alerting.', 3, 1021),

  -- Leadership & Collaboration (+3)
  ('5eed0000-0000-0000-0000-00000000a287'::uuid, 'SKL-LEA-06', 'Developer Experience (DevEx) & DORA Metrics', 'leadership',
    'Improving engineering velocity and quality by measuring DORA/SPACE metrics, reducing friction, and streamlining local and CI feedback loops.', 3, 1022),
  ('5eed0000-0000-0000-0000-00000000a288'::uuid, 'SKL-LEA-07', 'Product Engineering & Discovery', 'leadership',
    'Partnering with product and design on user discovery, instrumentation, A/B experiments, and outcome-driven iterative delivery.', 3, 1023),
  ('5eed0000-0000-0000-0000-00000000a289'::uuid, 'SKL-LEA-08', 'AI Adoption & Engineering Productivity Strategy', 'leadership',
    'Establishing team workflows, security guardrails, evaluation practices, and ROI metrics for safe AI-assisted software engineering.', 3, 1024),

  -- Mobile & Native (+3)
  ('5eed0000-0000-0000-0000-00000000a290'::uuid, 'SKL-MOB-07', 'Kotlin Multiplatform (KMP)', 'mobile',
    'Sharing business logic, networking, and persistence across Android and iOS using Kotlin Multiplatform and Compose Multiplatform.', 3, 1025),
  ('5eed0000-0000-0000-0000-00000000a291'::uuid, 'SKL-MOB-08', 'Mobile Security & App Hardening', 'mobile',
    'Protecting mobile apps with certificate pinning, secure enclave storage, biometric auth, code obfuscation, and tamper detection.', 3, 1026),
  ('5eed0000-0000-0000-0000-00000000a292'::uuid, 'SKL-MOB-09', 'On-Device AI (CoreML & LiteRT)', 'mobile',
    'Deploying quantized ML models locally on iOS and Android with CoreML/LiteRT, hardware acceleration, and privacy-preserving inference.', 3, 1027),

  -- Embedded & IoT (+4)
  ('5eed0000-0000-0000-0000-00000000a293'::uuid, 'SKL-EMB-06', 'Embedded Linux (Yocto & Buildroot)', 'embedded',
    'Building custom minimal Embedded Linux distributions, device trees, kernel modules, and reproducible root filesystems with Yocto or Buildroot.', 3, 1028),
  ('5eed0000-0000-0000-0000-00000000a294'::uuid, 'SKL-EMB-07', 'Edge AI & TinyML', 'embedded',
    'Optimizing and deploying quantized neural networks onto microcontrollers and edge NPUs within tight flash, RAM, and power envelopes.', 3, 1029),
  ('5eed0000-0000-0000-0000-00000000a295'::uuid, 'SKL-EMB-08', 'OTA Firmware Updates & Fleet Management', 'embedded',
    'Operating A/B atomic OTA firmware rollouts, delta updates, automatic rollback on boot failure, and staged IoT device fleet deployments.', 3, 1030),
  ('5eed0000-0000-0000-0000-00000000a296'::uuid, 'SKL-EMB-09', 'Embedded Rust (no_std)', 'embedded',
    'Writing memory-safe bare-metal and async embedded firmware in Rust using no_std, embedded-hal traits, Embassy, and RTIC.', 3, 1031)
) as v (id, code, name, domain_slug, description, benchmark_level, sort_order)
where not exists (
  select 1
  from public.skills existing
  where existing.id <> v.id
    and (
      lower(public.normalize_catalog_text(existing.name)) = lower(public.normalize_catalog_text(v.name))
      or upper(public.normalize_catalog_text(existing.code)) = upper(public.normalize_catalog_text(v.code))
    )
)
on conflict (id) do update set
  code = excluded.code,
  name = excluded.name,
  domain_id = excluded.domain_id,
  description = excluded.description,
  benchmark_level = excluded.benchmark_level,
  sort_order = excluded.sort_order;

-- 3. Re-sequence sort_order contiguously (1..N) across seeded catalogue skills, grouped by domain
--    with curated SKL-* core skills first and DC34-* skills following in each domain.
with ordered as (
  select
    s.id,
    row_number() over (
      order by
        d.sort_order,
        case when s.code like 'SKL-%' then 0 else 1 end,
        s.sort_order,
        s.code
    ) as new_sort_order
  from public.skills s
  join public.skill_domains d on d.id = s.domain_id
  where s.id::text like '5eed0000-0000-0000-0000-0000%'
)
update public.skills s
set sort_order = o.new_sort_order
from ordered o
where s.id = o.id
  and s.sort_order is distinct from o.new_sort_order;
