-- Standardizes the skills catalogue: merges and removes 27 duplicate/redundant skills,
-- fixes domain misclassifications, typos, and casing, replaces all DC34 boilerplate
-- descriptions with consistent technical descriptions, re-sequences sort_order by domain,
-- and adds DB-level normalization triggers and case/whitespace-insensitive uniqueness guards.

-- 1. Safely merge child rows (member_skills, skill_certificate_links) from duplicate/redundant
--    skills into their canonical skill IDs before deleting the redundant skills.
do $$
declare
  v_pair record;
begin
  for v_pair in
    select *
    from (values
      -- React 19 & RSC -> Modern Frontend (Next.js & React)
      ('5eed0000-0000-0000-0000-00000000a225'::uuid, '5eed0000-0000-0000-0000-00000000a204'::uuid),
      -- Java Core -> Java
      ('5eed0000-0000-0000-0000-0000dc340010'::uuid, '5eed0000-0000-0000-0000-0000dc340006'::uuid),
      -- JavaScript/Typescript, ES5, ES6 -> JavaScript (ES6+)
      ('5eed0000-0000-0000-0000-0000dc340012'::uuid, '5eed0000-0000-0000-0000-0000dc340137'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340138'::uuid, '5eed0000-0000-0000-0000-0000dc340137'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340139'::uuid, '5eed0000-0000-0000-0000-0000dc340137'::uuid),
      -- C#, ASP.NET -> C# & .NET 8 Web API
      ('5eed0000-0000-0000-0000-0000dc340030'::uuid, '5eed0000-0000-0000-0000-00000000a224'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340031'::uuid, '5eed0000-0000-0000-0000-00000000a224'::uuid),
      -- Rust -> Rust Systems & Web Services (Axum/Tokio)
      ('5eed0000-0000-0000-0000-0000dc340033'::uuid, '5eed0000-0000-0000-0000-00000000a222'::uuid),
      -- Scripting -> Linux Systems Administration & Shell Scripting
      ('5eed0000-0000-0000-0000-0000dc340043'::uuid, '5eed0000-0000-0000-0000-00000000a239'::uuid),
      -- HTML/CSS, Markup Languages -> HTML5 & Semantic Markup
      ('5eed0000-0000-0000-0000-0000dc340050'::uuid, '5eed0000-0000-0000-0000-0000dc340051'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340144'::uuid, '5eed0000-0000-0000-0000-0000dc340051'::uuid),
      -- Caching -> Redis & In-Memory Data Structures
      ('5eed0000-0000-0000-0000-0000dc340070'::uuid, '5eed0000-0000-0000-0000-00000000a246'::uuid),
      -- Database -> PostgreSQL & Relational Data Modeling
      ('5eed0000-0000-0000-0000-0000dc340073'::uuid, '5eed0000-0000-0000-0000-00000000a207'::uuid),
      -- Cloud Firestore -> Firebase & Cloud Firestore
      ('5eed0000-0000-0000-0000-0000dc340085'::uuid, '5eed0000-0000-0000-0000-0000dc340086'::uuid),
      -- Security -> Information Security & CISSP Principles
      ('5eed0000-0000-0000-0000-0000dc340087'::uuid, '5eed0000-0000-0000-0000-00000000a208'::uuid),
      -- JWT -> Identity & Access Management (OAuth2, OIDC & PKCE)
      ('5eed0000-0000-0000-0000-0000dc340089'::uuid, '5eed0000-0000-0000-0000-00000000a254'::uuid),
      -- Version Control -> Git
      ('5eed0000-0000-0000-0000-0000dc340091'::uuid, '5eed0000-0000-0000-0000-0000dc340092'::uuid),
      -- Cloud Development -> Cloud Architecture & AWS Services
      ('5eed0000-0000-0000-0000-0000dc340094'::uuid, '5eed0000-0000-0000-0000-00000000a201'::uuid),
      -- Message Broker -> Distributed Systems & Resilient Messaging
      ('5eed0000-0000-0000-0000-0000dc340105'::uuid, '5eed0000-0000-0000-0000-00000000a206'::uuid),
      -- API Tool -> API Design & Protocol Architecture (gRPC & REST)
      ('5eed0000-0000-0000-0000-0000dc340117'::uuid, '5eed0000-0000-0000-0000-00000000a212'::uuid),
      -- Soft skill -> Cross-Functional & Stakeholder Communication
      ('5eed0000-0000-0000-0000-0000dc340132'::uuid, '5eed0000-0000-0000-0000-00000000a264'::uuid),
      -- Design & UI/UX -> Wireframing & UI/UX Prototyping
      ('5eed0000-0000-0000-0000-0000dc340149'::uuid, '5eed0000-0000-0000-0000-0000dc340153'::uuid),
      -- Browser Expertise -> Browser Developer Tools
      ('5eed0000-0000-0000-0000-0000dc340164'::uuid, '5eed0000-0000-0000-0000-0000dc340165'::uuid),
      -- Storages, Cookies -> Browser Storage & Cookie Security
      ('5eed0000-0000-0000-0000-0000dc340166'::uuid, '5eed0000-0000-0000-0000-0000dc340208'::uuid),
      ('5eed0000-0000-0000-0000-0000dc340167'::uuid, '5eed0000-0000-0000-0000-0000dc340208'::uuid),
      -- Background Services -> Service Workers & PWA
      ('5eed0000-0000-0000-0000-0000dc340168'::uuid, '5eed0000-0000-0000-0000-0000dc340169'::uuid),
      -- Web server -> NGINX
      ('5eed0000-0000-0000-0000-0000dc340179'::uuid, '5eed0000-0000-0000-0000-0000dc340180'::uuid)
    ) as pairs (source_id, target_id)
  loop
    -- Only merge if both source and target exist.
    if exists (select 1 from public.skills where id = v_pair.source_id)
       and exists (select 1 from public.skills where id = v_pair.target_id) then

      -- 1a. Merge conflicting member_skills rows (same member rated both source and target).
      --     Keep the coherent review tuple from the stronger row (highest level, then strongest status)
      --     so all level/status/review_note check constraints stay satisfied.
      with ranked as (
        select
          t.id as target_row_id,
          s.id as source_row_id,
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

      -- 1c. Remove the now-unreferenced duplicate skill.
      delete from public.skills where id = v_pair.source_id;
    end if;
  end loop;
end;
$$;

-- 2. Upsert all 155 canonical skills with standardized Title Case names, accurate domains,
--    crisp 1-sentence English technical descriptions, and domain-grouped sort_order.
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
  -- =========================================================================
  -- Cloud & Infrastructure (7 skills: sort_order 1..7)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a201'::uuid, 'SKL-CLD-01', 'Cloud Architecture & AWS Services', 'cloud',
    'Designing high-availability, fault-tolerant VPCs, multi-region architectures, and managed compute services on AWS.', 4, 1),
  ('5eed0000-0000-0000-0000-00000000a203'::uuid, 'SKL-CLD-02', 'Infrastructure as Code (Terraform)', 'cloud',
    'Declarative infrastructure provisioning with remote state locking, reusable Terraform modules, and automated drift remediation.', 3, 2),
  ('5eed0000-0000-0000-0000-00000000a241'::uuid, 'SKL-CLD-03', 'Google Cloud Platform (GCP & GKE)', 'cloud',
    'Operating workloads on GKE, Cloud Run, BigQuery, Cloud Pub/Sub, and IAM service account impersonation.', 3, 3),
  ('5eed0000-0000-0000-0000-00000000a242'::uuid, 'SKL-CLD-04', 'Microsoft Azure Cloud Infrastructure', 'cloud',
    'Deploying Azure App Services, AKS clusters, Azure SQL Managed Instances, Entra ID integration, and VNet peering.', 3, 4),
  ('5eed0000-0000-0000-0000-00000000a243'::uuid, 'SKL-CLD-05', 'Serverless Architecture (AWS Lambda & EventBridge)', 'cloud',
    'Building event-driven serverless backends with Lambda cold-start tuning, EventBridge buses, SQS DLQs, and DynamoDB single-table design.', 3, 5),
  ('5eed0000-0000-0000-0000-00000000a244'::uuid, 'SKL-CLD-06', 'Cloud FinOps & Cost Optimization', 'cloud',
    'Managing AWS Savings Plans, Spot fleets, S3 intelligent tiering, budget anomaly alarms, and cloud spend forecasting.', 3, 6),
  ('5eed0000-0000-0000-0000-00000000a245'::uuid, 'SKL-CLD-07', 'Cloud IAM & Security Posture', 'cloud',
    'Enforcing cloud SCP policies, least-privilege IAM roles, GuardDuty threat detection, KMS envelope encryption, and VPC endpoint isolation.', 3, 7),

  -- =========================================================================
  -- Backend & Systems (58 skills: sort_order 8..65)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a206'::uuid, 'SKL-BED-01', 'Distributed Systems & Resilient Messaging', 'backend',
    'Implementing saga workflows, idempotency keys, transactional outbox patterns, message brokers, and distributed locking.', 4, 8),
  ('5eed0000-0000-0000-0000-00000000a207'::uuid, 'SKL-BED-02', 'PostgreSQL & Relational Data Modeling', 'backend',
    'Designing normalized relational schemas, ACID transactions, Row-Level Security policies, partial indexes, and EXPLAIN ANALYZE query tuning.', 3, 9),
  ('5eed0000-0000-0000-0000-00000000a212'::uuid, 'SKL-BED-03', 'API Design & Protocol Architecture (gRPC & REST)', 'backend',
    'Designing versioned REST and gRPC contracts, Protobuf schemas, streaming RPCs, rate limiting, and backward-compatible APIs.', 4, 10),
  ('5eed0000-0000-0000-0000-00000000a213'::uuid, 'SKL-BED-04', 'System Architecture & Scalability Patterns', 'backend',
    'Architecting event-driven backbones, multi-tier caching, horizontal data sharding, and graceful degradation strategies.', 4, 11),
  ('5eed0000-0000-0000-0000-00000000a217'::uuid, 'SKL-BED-05', 'Python (FastAPI & AsyncIO)', 'backend',
    'Building high-throughput asynchronous Python APIs with FastAPI, Pydantic v2 validation, dependency injection, and background task queues.', 3, 12),
  ('5eed0000-0000-0000-0000-00000000a218'::uuid, 'SKL-BED-06', 'Python (Django & Django REST Framework)', 'backend',
    'Developing web backends with Django ORM query optimization, schema migrations, DRF viewsets, serializers, and custom middleware.', 3, 13),
  ('5eed0000-0000-0000-0000-00000000a219'::uuid, 'SKL-BED-07', 'Java (Spring Boot 3 & Microservices)', 'backend',
    'Building Spring Boot 3 microservices with Spring Data JPA, Hibernate tuning, Spring Security OAuth2, and Resilience4j circuit breakers.', 3, 14),
  ('5eed0000-0000-0000-0000-00000000a220'::uuid, 'SKL-BED-08', 'Node.js & NestJS Architecture', 'backend',
    'Structuring modular NestJS backends with custom decorators, interceptors, validation pipes, NATS/Kafka transports, and Prisma ORM.', 3, 15),
  ('5eed0000-0000-0000-0000-00000000a221'::uuid, 'SKL-BED-09', 'Go (Golang) Microservices & Concurrency', 'backend',
    'Writing concurrent Go services using goroutines, channels, sync primitives, context cancellation, net/http, and Protobuf.', 3, 16),
  ('5eed0000-0000-0000-0000-00000000a222'::uuid, 'SKL-BED-10', 'Rust Systems & Web Services (Axum/Tokio)', 'backend',
    'Building memory-safe systems and async web services in Rust with ownership lifetimes, Tokio runtime, and Axum HTTP handlers.', 3, 17),
  ('5eed0000-0000-0000-0000-00000000a223'::uuid, 'SKL-BED-11', 'GraphQL API Design & Apollo Federation', 'backend',
    'Designing schema-first GraphQL APIs, Apollo Federation subgraphs, DataLoader batching for N+1 prevention, and custom directives.', 3, 18),
  ('5eed0000-0000-0000-0000-00000000a224'::uuid, 'SKL-BED-12', 'C# & .NET 8 Web API', 'backend',
    'Developing C# and ASP.NET Core services with Minimal APIs, Entity Framework Core 8, LINQ optimization, DI scopes, and hosted workers.', 3, 19),
  ('5eed0000-0000-0000-0000-0000dc340001'::uuid, 'DC34-001', 'Python', 'backend',
    'Core Python programming including standard library idioms, type hints, packaging, virtual environments, and automation scripting.', 3, 20),
  ('5eed0000-0000-0000-0000-0000dc340003'::uuid, 'DC34-003', 'Tornado', 'backend',
    'Building non-blocking Python web services and long-lived connections using Tornado event loops and async request handlers.', 3, 21),
  ('5eed0000-0000-0000-0000-0000dc340004'::uuid, 'DC34-004', 'Flask', 'backend',
    'Developing lightweight Python web services with Flask blueprints, WSGI deployment, extensions, and SQLAlchemy integration.', 3, 22),
  ('5eed0000-0000-0000-0000-0000dc340006'::uuid, 'DC34-006', 'Java', 'backend',
    'Core Java development covering JVM memory model, collections, streams, concurrency utilities, generics, and garbage collection tuning.', 3, 23),
  ('5eed0000-0000-0000-0000-0000dc340008'::uuid, 'DC34-008', 'Hibernate ORM', 'backend',
    'Mapping Java domain entities with JPA/Hibernate, lazy loading strategies, second-level caching, and HQL query optimization.', 3, 24),
  ('5eed0000-0000-0000-0000-0000dc340009'::uuid, 'DC34-009', 'Apache Struts', 'backend',
    'Maintaining and modernizing enterprise Java MVC web applications built with Apache Struts actions, interceptors, and validators.', 3, 25),
  ('5eed0000-0000-0000-0000-0000dc340013'::uuid, 'DC34-013', 'Express.js', 'backend',
    'Building Node.js REST APIs with Express middleware pipelines, routing, structured error handling, and request validation.', 3, 26),
  ('5eed0000-0000-0000-0000-0000dc340014'::uuid, 'DC34-014', 'AdonisJS', 'backend',
    'Developing full-featured TypeScript Node.js backends with AdonisJS IoC container, Lucid ORM, VineJS validation, and auth guards.', 3, 27),
  ('5eed0000-0000-0000-0000-0000dc340022'::uuid, 'DC34-022', 'PHP', 'backend',
    'Modern PHP 8+ development covering strict typing, Composer dependency management, PSR standards, and PHP-FPM runtime tuning.', 3, 28),
  ('5eed0000-0000-0000-0000-0000dc340023'::uuid, 'DC34-023', 'Laravel', 'backend',
    'Building PHP applications with Laravel Eloquent ORM, service providers, queued jobs, policies, and Sanctum/Passport authentication.', 3, 29),
  ('5eed0000-0000-0000-0000-0000dc340024'::uuid, 'DC34-024', 'Symfony', 'backend',
    'Architecting modular PHP backends using Symfony dependency injection, Doctrine ORM, Messenger queues, and reusable bundles.', 3, 30),
  ('5eed0000-0000-0000-0000-0000dc340025'::uuid, 'DC34-025', 'CakePHP', 'backend',
    'Developing convention-driven PHP web applications with CakePHP MVC routing, ORM table classes, baking workflows, and plugins.', 3, 31),
  ('5eed0000-0000-0000-0000-0000dc340026'::uuid, 'DC34-026', 'FuelPHP', 'backend',
    'Maintaining HMVC PHP applications using FuelPHP ORM models, Oil CLI tooling, presenters, and security output encoding.', 3, 32),
  ('5eed0000-0000-0000-0000-0000dc340034'::uuid, 'DC34-034', 'Rocket (Rust)', 'backend',
    'Building type-safe Rust web APIs with Rocket request guards, fairings, typed routing macros, and async state management.', 3, 33),
  ('5eed0000-0000-0000-0000-0000dc340035'::uuid, 'DC34-035', 'Actix Web (Rust)', 'backend',
    'Developing high-throughput Rust HTTP services with Actix Web extractors, middleware, actor concurrency, and WebSocket support.', 3, 34),
  ('5eed0000-0000-0000-0000-0000dc340037'::uuid, 'DC34-037', 'Loco (Rust)', 'backend',
    'Building convention-driven full-stack Rust APIs with Loco, SeaORM migrations, background workers, and integrated testing.', 3, 35),
  ('5eed0000-0000-0000-0000-0000dc340039'::uuid, 'DC34-039', 'Gin (Go)', 'backend',
    'Developing fast Go HTTP APIs using Gin radix-tree routing, middleware chains, JSON binding, and structured validation.', 3, 36),
  ('5eed0000-0000-0000-0000-0000dc340040'::uuid, 'DC34-040', 'Echo (Go)', 'backend',
    'Building minimalist Go web services with Echo route groups, custom middleware, context binding, and centralized error handling.', 3, 37),
  ('5eed0000-0000-0000-0000-0000dc340041'::uuid, 'DC34-041', 'Beego (Go)', 'backend',
    'Developing MVC Go enterprise backends with Beego ORM, namespace routing, built-in caching, and configuration modules.', 3, 38),
  ('5eed0000-0000-0000-0000-0000dc340042'::uuid, 'DC34-042', 'Fiber (Go)', 'backend',
    'Building low-allocation Go HTTP APIs on fasthttp with Fiber Express-style routing, middleware, and zero-copy parsing.', 3, 39),
  ('5eed0000-0000-0000-0000-0000dc340056'::uuid, 'DC34-056', 'Ruby', 'backend',
    'Idiomatic Ruby programming including metaprogramming, blocks/procs, Bundler gem management, RSpec testing, and memory profiling.', 3, 40),
  ('5eed0000-0000-0000-0000-0000dc340057'::uuid, 'DC34-057', 'Ruby on Rails', 'backend',
    'Building web applications with Rails ActiveRecord, migrations, Sidekiq background jobs, ActionCable, and RESTful MVC conventions.', 3, 41),
  ('5eed0000-0000-0000-0000-0000dc340058'::uuid, 'DC34-058', 'Sinatra (Ruby)', 'backend',
    'Creating lightweight Ruby HTTP microservices and Rack middleware applications with Sinatra DSL routing and modular extensions.', 3, 42),
  ('5eed0000-0000-0000-0000-0000dc340059'::uuid, 'DC34-059', 'Camping (Ruby)', 'backend',
    'Maintaining compact Rack-based Ruby web micro-applications built with the Camping MVC microframework.', 3, 43),
  ('5eed0000-0000-0000-0000-0000dc340069'::uuid, 'DC34-069', 'WebSockets & Real-Time Protocols', 'backend',
    'Implementing bidirectional real-time communication with WebSockets, Server-Sent Events, connection heartbeats, and horizontal pub/sub fan-out.', 3, 44),
  ('5eed0000-0000-0000-0000-0000dc340072'::uuid, 'DC34-072', 'Memcached', 'backend',
    'Operating distributed in-memory key-value caching with Memcached slab allocation, consistent hashing, and cache stampede prevention.', 3, 45),
  ('5eed0000-0000-0000-0000-0000dc340074'::uuid, 'DC34-074', 'MySQL', 'backend',
    'Designing and tuning MySQL InnoDB schemas, composite B-tree indexes, replication topologies, slow-query profiling, and backup recovery.', 3, 46),
  ('5eed0000-0000-0000-0000-0000dc340076'::uuid, 'DC34-076', 'SQLite', 'backend',
    'Embedding lightweight SQLite databases with WAL mode concurrency, pragma tuning, FTS5 full-text search, and zero-config persistence.', 3, 47),
  ('5eed0000-0000-0000-0000-0000dc340078'::uuid, 'DC34-078', 'MariaDB', 'backend',
    'Administering and optimizing MariaDB relational workloads, Galera multi-master clusters, storage engines, and query execution plans.', 3, 48),
  ('5eed0000-0000-0000-0000-0000dc340080'::uuid, 'DC34-080', 'Oracle Database', 'backend',
    'Developing PL/SQL packages, partitioning strategies, AWR performance diagnostics, and high-availability Oracle Database workloads.', 3, 49),
  ('5eed0000-0000-0000-0000-0000dc340081'::uuid, 'DC34-081', 'Apache Cassandra', 'backend',
    'Modeling wide-column partition keys, tunable quorum consistency, compaction tuning, and multi-datacenter replication in Cassandra.', 3, 50),
  ('5eed0000-0000-0000-0000-0000dc340082'::uuid, 'DC34-082', 'Neo4j Graph Database', 'backend',
    'Modeling connected domains as property graphs and writing optimized Cypher traversal queries and graph indexes in Neo4j.', 3, 51),
  ('5eed0000-0000-0000-0000-0000dc340083'::uuid, 'DC34-083', 'InfluxDB', 'backend',
    'Ingesting and querying high-cardinality time-series metrics with InfluxDB retention policies, downsampling tasks, and Flux/InfluxQL.', 3, 52),
  ('5eed0000-0000-0000-0000-0000dc340084'::uuid, 'DC34-084', 'Supabase', 'backend',
    'Building full-stack Postgres apps with Supabase Auth, Row-Level Security policies, Realtime subscriptions, Storage, and Edge Functions.', 3, 53),
  ('5eed0000-0000-0000-0000-0000dc340086'::uuid, 'DC34-086', 'Firebase & Cloud Firestore', 'backend',
    'Building real-time apps with Firebase Auth, Cloud Firestore document modeling, security rules, Cloud Functions, and push messaging.', 3, 54),
  ('5eed0000-0000-0000-0000-0000dc340102'::uuid, 'DC34-102', 'Microservices Architecture', 'backend',
    'Decomposing domains into independently deployable services with bounded contexts, service discovery, API gateways, and contract testing.', 3, 55),
  ('5eed0000-0000-0000-0000-0000dc340103'::uuid, 'DC34-103', 'Load Balancing & Traffic Routing', 'backend',
    'Configuring L4/L7 load balancers, health checks, TLS termination, weighted canary routing, and session affinity strategies.', 3, 56),
  ('5eed0000-0000-0000-0000-0000dc340104'::uuid, 'DC34-104', 'Fault Tolerance & Resilience', 'backend',
    'Engineering resilient services using circuit breakers, bulkheads, exponential backoff with jitter, timeouts, and graceful failover.', 3, 57),
  ('5eed0000-0000-0000-0000-0000dc340107'::uuid, 'DC34-107', 'RabbitMQ', 'backend',
    'Implementing AMQP exchanges, routing keys, dead-letter queues, publisher confirms, and consumer prefetch tuning in RabbitMQ.', 3, 58),
  ('5eed0000-0000-0000-0000-0000dc340108'::uuid, 'DC34-108', 'ZeroMQ', 'backend',
    'Building brokerless low-latency messaging topologies with ZeroMQ PUB/SUB, PUSH/PULL, and DEALER/ROUTER socket patterns.', 3, 59),
  ('5eed0000-0000-0000-0000-0000dc340118'::uuid, 'DC34-118', 'Postman', 'backend',
    'Authoring automated API test collections, environment variables, pre-request scripts, mock servers, and Newman CI runs in Postman.', 3, 60),
  ('5eed0000-0000-0000-0000-0000dc340119'::uuid, 'DC34-119', 'Swagger / OpenAPI', 'backend',
    'Writing OpenAPI 3.x specifications for contract-first API design, interactive Swagger documentation, schema validation, and SDK generation.', 3, 61),
  ('5eed0000-0000-0000-0000-0000dc340120'::uuid, 'DC34-120', 'SoapUI', 'backend',
    'Testing SOAP/WSDL and REST enterprise services with SoapUI assertions, mock responses, and data-driven functional test suites.', 3, 62),
  ('5eed0000-0000-0000-0000-0000dc340121'::uuid, 'DC34-121', 'Apache JMeter', 'backend',
    'Designing load, stress, and soak test plans in Apache JMeter to measure throughput, latency percentiles, and backend bottlenecks.', 3, 63),
  ('5eed0000-0000-0000-0000-0000dc340135'::uuid, 'DC34-135', 'Software Design Patterns', 'backend',
    'Applying creational, structural, and behavioral design patterns alongside SOLID principles to build maintainable, extensible software.', 3, 64),
  ('5eed0000-0000-0000-0000-0000dc340136'::uuid, 'DC34-136', 'Data Structures & Algorithms', 'backend',
    'Analyzing time and space complexity and applying trees, graphs, hashing, dynamic programming, and search algorithms to solve problems.', 3, 65),

  -- =========================================================================
  -- Frontend & Web (30 skills: sort_order 66..95)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a204'::uuid, 'SKL-FED-01', 'Modern Frontend (Next.js & React)', 'frontend',
    'Building React 19 and Next.js App Router apps with Server Components, Server Actions, Suspense streaming, and client caching.', 3, 66),
  ('5eed0000-0000-0000-0000-00000000a205'::uuid, 'SKL-FED-02', 'TypeScript & Type-Level Design', 'frontend',
    'Enforcing strict compile-time safety with conditional types, generic inference, discriminated unions, and runtime schema synchronization.', 4, 67),
  ('5eed0000-0000-0000-0000-00000000a216'::uuid, 'SKL-FED-03', 'Web Performance & Core Web Vitals Optimization', 'frontend',
    'Optimizing LCP, INP, and CLS through resource budgeting, font loading strategies, bundle tree-shaking, and main-thread scheduling.', 3, 68),
  ('5eed0000-0000-0000-0000-00000000a226'::uuid, 'SKL-FED-05', 'Vue.js 3 & Nuxt 3 Full-Stack', 'frontend',
    'Developing Vue 3 Composition API apps with Pinia state stores, Nuxt 3 hybrid rendering, and Nitro server routes.', 3, 69),
  ('5eed0000-0000-0000-0000-00000000a227'::uuid, 'SKL-FED-06', 'Tailwind CSS & Design Token Architecture', 'frontend',
    'Implementing CSS variable token hierarchies, dark-mode contrast compliance, utility-first Tailwind styling, and headless UI primitives.', 3, 70),
  ('5eed0000-0000-0000-0000-00000000a228'::uuid, 'SKL-FED-07', 'State Management & Data Fetching (TanStack Query)', 'frontend',
    'Managing server cache invalidation, optimistic updates with rollbacks, query key factories, and Zustand client UI state.', 3, 71),
  ('5eed0000-0000-0000-0000-00000000a229'::uuid, 'SKL-FED-08', 'Web Accessibility (WCAG 2.2 AA)', 'frontend',
    'Implementing semantic ARIA roles, keyboard focus management, screen-reader announcements, color contrast compliance, and accessible dialogs.', 3, 72),
  ('5eed0000-0000-0000-0000-00000000a230'::uuid, 'SKL-FED-09', 'Frontend Testing Automation (Vitest & Playwright)', 'frontend',
    'Writing component unit tests with Vitest and Testing Library, network boundary mocks, and Playwright end-to-end regression suites.', 3, 73),
  ('5eed0000-0000-0000-0000-0000dc340137'::uuid, 'DC34-137', 'JavaScript (ES6+)', 'frontend',
    'Modern ECMAScript development covering closures, prototypes, async/await, event loop semantics, ES modules, and browser APIs.', 3, 74),
  ('5eed0000-0000-0000-0000-0000dc340015'::uuid, 'DC34-015', 'Angular', 'frontend',
    'Building enterprise SPAs with Angular standalone components, signals, RxJS reactive streams, dependency injection, and NgRx.', 3, 75),
  ('5eed0000-0000-0000-0000-0000dc340019'::uuid, 'DC34-019', 'Three.js & WebGL', 'frontend',
    'Rendering interactive 3D browser scenes with Three.js cameras, PBR materials, custom GLSL shaders, and GPU frame-rate optimization.', 3, 76),
  ('5eed0000-0000-0000-0000-0000dc340051'::uuid, 'DC34-051', 'HTML5 & Semantic Markup', 'frontend',
    'Authoring semantic HTML5 landmarks, accessible forms, native dialog/popover elements, and structured document metadata.', 3, 77),
  ('5eed0000-0000-0000-0000-0000dc340052'::uuid, 'DC34-052', 'CSS3 & Modern Layouts', 'frontend',
    'Crafting responsive interfaces with CSS Grid, Flexbox, container queries, cascade layers, custom properties, and GPU-composited animations.', 3, 78),
  ('5eed0000-0000-0000-0000-0000dc340141'::uuid, 'DC34-141', 'Bootstrap', 'frontend',
    'Building responsive web layouts with Bootstrap grid breakpoints, Sass theme customization, utility classes, and UI components.', 3, 79),
  ('5eed0000-0000-0000-0000-0000dc340143'::uuid, 'DC34-143', 'Sass / SCSS', 'frontend',
    'Organizing maintainable stylesheets with SCSS modules, mixins, functions, nesting discipline, and design-system partials.', 3, 80),
  ('5eed0000-0000-0000-0000-0000dc340146'::uuid, 'DC34-146', 'XML & XSD', 'frontend',
    'Structuring, validating, and transforming XML documents using XSD schemas, XPath queries, and XSLT stylesheets.', 3, 81),
  ('5eed0000-0000-0000-0000-0000dc340147'::uuid, 'DC34-147', 'SVG & Vector Graphics', 'frontend',
    'Creating and optimizing scalable SVG icons, viewBox coordinate systems, accessible inline graphics, and path animations.', 3, 82),
  ('5eed0000-0000-0000-0000-0000dc340148'::uuid, 'DC34-148', 'MathML', 'frontend',
    'Authoring accessible web mathematical notation with semantic MathML markup and cross-browser rendering fallbacks.', 3, 83),
  ('5eed0000-0000-0000-0000-0000dc340150'::uuid, 'DC34-150', 'Figma', 'frontend',
    'Translating Figma auto-layouts, component variants, variables, and interactive prototypes into accurate production UI code.', 3, 84),
  ('5eed0000-0000-0000-0000-0000dc340151'::uuid, 'DC34-151', 'HTML5 Canvas API', 'frontend',
    'Drawing high-FPS 2D graphics, custom charts, hit testing, and offscreen rendering pipelines with the HTML5 Canvas API.', 3, 85),
  ('5eed0000-0000-0000-0000-0000dc340152'::uuid, 'DC34-152', 'Sketch', 'frontend',
    'Inspecting Sketch artboards, shared symbol libraries, and exported visual assets for frontend handoff and implementation.', 3, 86),
  ('5eed0000-0000-0000-0000-0000dc340153'::uuid, 'DC34-153', 'Wireframing & UI/UX Prototyping', 'frontend',
    'Designing user flows, information architecture, low-to-high fidelity wireframes, and interactive usability prototypes.', 3, 87),
  ('5eed0000-0000-0000-0000-0000dc340154'::uuid, 'DC34-154', 'Frontend API Integration', 'frontend',
    'Integrating HTTP APIs with Fetch/Axios, typed error envelopes, abort controllers, CORS handling, and request retry policies.', 3, 88),
  ('5eed0000-0000-0000-0000-0000dc340162'::uuid, 'DC34-162', 'Technical SEO', 'frontend',
    'Implementing crawlable SSR markup, structured JSON-LD metadata, canonical URLs, sitemaps, and Open Graph tags.', 3, 89),
  ('5eed0000-0000-0000-0000-0000dc340163'::uuid, 'DC34-163', 'Responsive & Mobile-First Design', 'frontend',
    'Building fluid mobile-first layouts with adaptive breakpoints, touch-friendly targets, responsive images, and viewport handling.', 3, 90),
  ('5eed0000-0000-0000-0000-0000dc340165'::uuid, 'DC34-165', 'Browser Developer Tools', 'frontend',
    'Profiling DOM layout thrashing, JavaScript flamegraphs, memory heap snapshots, and network waterfalls in browser DevTools.', 3, 91),
  ('5eed0000-0000-0000-0000-0000dc340169'::uuid, 'DC34-169', 'Service Workers & PWA', 'frontend',
    'Implementing offline caching strategies, background sync, Web App Manifests, and push notifications using Service Workers.', 3, 92),
  ('5eed0000-0000-0000-0000-0000dc340184'::uuid, 'DC34-184', 'Frontend Modular Architecture', 'frontend',
    'Structuring scalable frontend monorepos with feature-sliced boundaries, lazy-loaded chunks, and strict module dependency rules.', 3, 93),
  ('5eed0000-0000-0000-0000-0000dc340185'::uuid, 'DC34-185', 'Micro-Frontends', 'frontend',
    'Composing independently deployed frontend applications using Module Federation, shared runtime contracts, and isolated routing.', 3, 94),
  ('5eed0000-0000-0000-0000-0000dc340186'::uuid, 'DC34-186', 'Shared Component Libraries', 'frontend',
    'Authoring versioned, tree-shakeable UI component packages with Storybook documentation, visual regression tests, and semantic releases.', 3, 95),

  -- =========================================================================
  -- DevOps & SRE (22 skills: sort_order 96..117)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a202'::uuid, 'SKL-OPS-01', 'Kubernetes & Container Orchestration', 'devops',
    'Deploying, scaling, and operating multi-tenant Kubernetes clusters with custom CRDs, Helm charts, RBAC, and ingress routing.', 3, 96),
  ('5eed0000-0000-0000-0000-00000000a209'::uuid, 'SKL-OPS-02', 'CI/CD Pipeline Automation', 'devops',
    'Building automated build, test, semantic-versioning, container-signing, and zero-downtime deployment pipelines with rollback gates.', 3, 97),
  ('5eed0000-0000-0000-0000-00000000a210'::uuid, 'SKL-OPS-03', 'Observability & SRE (OpenTelemetry & Grafana)', 'devops',
    'Implementing SLO/SLI tracking, structured logging, OpenTelemetry distributed tracing, Grafana dashboards, and Prometheus alerting.', 3, 98),
  ('5eed0000-0000-0000-0000-00000000a237'::uuid, 'SKL-OPS-04', 'Docker & Container Image Optimization', 'devops',
    'Authoring multi-stage Dockerfiles, distroless runtime images, BuildKit layer caching, rootless containers, and Trivy CVE scans.', 3, 99),
  ('5eed0000-0000-0000-0000-00000000a238'::uuid, 'SKL-OPS-05', 'GitOps Continuous Delivery (ArgoCD & Flux)', 'devops',
    'Managing declarative cluster state, automated drift reconciliation, and Argo Rollouts canary deployments driven by Prometheus metrics.', 3, 100),
  ('5eed0000-0000-0000-0000-00000000a239'::uuid, 'SKL-OPS-06', 'Linux Systems Administration & Shell Scripting', 'devops',
    'Writing POSIX Bash scripts, managing systemd services, configuring iptables/nftables networking, and diagnosing Linux kernel performance.', 3, 101),
  ('5eed0000-0000-0000-0000-00000000a240'::uuid, 'SKL-OPS-07', 'Incident Management & Chaos Engineering', 'devops',
    'Running on-call incident response, SLO error budgets, blameless post-mortem RCAs, and controlled Chaos Mesh fault injection.', 3, 102),
  ('5eed0000-0000-0000-0000-0000dc340046'::uuid, 'DC34-046', 'PowerShell', 'devops',
    'Automating Windows and cross-platform infrastructure administration with PowerShell modules, remoting, pipelines, and desired-state scripts.', 3, 103),
  ('5eed0000-0000-0000-0000-0000dc340047'::uuid, 'DC34-047', 'Perl', 'devops',
    'Maintaining legacy Unix system automation, high-speed regex text processing, and operational glue scripts written in Perl.', 3, 104),
  ('5eed0000-0000-0000-0000-0000dc340048'::uuid, 'DC34-048', 'Groovy', 'devops',
    'Authoring JVM build automation, Gradle plugins, and declarative/scripted Jenkins shared pipeline libraries in Groovy.', 3, 105),
  ('5eed0000-0000-0000-0000-0000dc340049'::uuid, 'DC34-049', 'Ansible Configuration Management', 'devops',
    'Automating idempotent server provisioning, inventory management, encrypted Vault secrets, and reusable Ansible roles/playbooks.', 3, 106),
  ('5eed0000-0000-0000-0000-0000dc340092'::uuid, 'DC34-092', 'Git', 'devops',
    'Managing branching workflows, interactive rebasing, bisect debugging, submodules, hooks, and conflict resolution in Git.', 3, 107),
  ('5eed0000-0000-0000-0000-0000dc340093'::uuid, 'DC34-093', 'Apache Subversion (SVN)', 'devops',
    'Operating centralized Subversion repositories, branch/tag lifecycle policies, externals, and repository migrations to Git.', 3, 108),
  ('5eed0000-0000-0000-0000-0000dc340123'::uuid, 'DC34-123', 'Jenkins', 'devops',
    'Configuring Jenkinsfiles, distributed build agents, shared pipeline libraries, credential bindings, and plugin lifecycle management.', 3, 109),
  ('5eed0000-0000-0000-0000-0000dc340124'::uuid, 'DC34-124', 'GitLab CI/CD', 'devops',
    'Designing multi-stage .gitlab-ci.yml pipelines, self-hosted runners, artifact caching, review apps, and environment deployment rules.', 3, 110),
  ('5eed0000-0000-0000-0000-0000dc340125'::uuid, 'DC34-125', 'TeamCity', 'devops',
    'Building Kotlin DSL pipeline configurations, build chains, snapshot dependencies, and agent pools in JetBrains TeamCity.', 3, 111),
  ('5eed0000-0000-0000-0000-0000dc340126'::uuid, 'DC34-126', 'GitHub Actions', 'devops',
    'Authoring reusable GitHub Actions workflows, composite actions, OIDC cloud federation, matrix builds, and environment protection gates.', 3, 112),
  ('5eed0000-0000-0000-0000-0000dc340127'::uuid, 'DC34-127', 'Octopus Deploy', 'devops',
    'Orchestrating multi-environment release promotions, deployment runbooks, tenant variables, and rolling deployments in Octopus Deploy.', 3, 113),
  ('5eed0000-0000-0000-0000-0000dc340131'::uuid, 'DC34-131', 'Grafana Loki', 'devops',
    'Aggregating label-indexed logs with Promtail/Alloy, writing LogQL queries, and defining log-derived alerts in Grafana Loki.', 3, 114),
  ('5eed0000-0000-0000-0000-0000dc340180'::uuid, 'DC34-180', 'NGINX', 'devops',
    'Configuring NGINX reverse proxies, TLS termination, HTTP/2-3 tuning, rate limiting, caching, and upstream load balancing.', 3, 115),
  ('5eed0000-0000-0000-0000-0000dc340181'::uuid, 'DC34-181', 'Apache Tomcat', 'devops',
    'Deploying and tuning Java servlet workloads on Apache Tomcat with connector thread pools, JVM options, and TLS configuration.', 3, 116),
  ('5eed0000-0000-0000-0000-0000dc340182'::uuid, 'DC34-182', 'Microsoft IIS', 'devops',
    'Hosting and hardening .NET web applications on Microsoft IIS with application pools, URL Rewrite rules, and SSL bindings.', 3, 117),

  -- =========================================================================
  -- Security & Compliance (9 skills: sort_order 118..126)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a208'::uuid, 'SKL-SEC-01', 'Information Security & CISSP Principles', 'security',
    'Applying CISSP security governance, risk management, compliance controls, asset classification, and defense-in-depth architecture.', 3, 118),
  ('5eed0000-0000-0000-0000-00000000a252'::uuid, 'SKL-SEC-02', 'OWASP Top 10 Mitigation & AppSec', 'security',
    'Preventing SQL injection, XSS, CSRF, SSRF, and broken access control with secure coding and automated CI SAST/DAST gates.', 3, 119),
  ('5eed0000-0000-0000-0000-00000000a253'::uuid, 'SKL-SEC-03', 'Threat Modeling & STRIDE Methodology', 'security',
    'Conducting architectural threat modeling with data flow diagrams, STRIDE categorization, trust boundaries, and risk prioritization.', 3, 120),
  ('5eed0000-0000-0000-0000-00000000a254'::uuid, 'SKL-SEC-04', 'Identity & Access Management (OAuth2, OIDC & PKCE)', 'security',
    'Implementing OAuth 2.1 authorization code with PKCE, OIDC federation, JWT signature validation, and refresh-token rotation.', 3, 121),
  ('5eed0000-0000-0000-0000-00000000a255'::uuid, 'SKL-SEC-05', 'Cryptography & Secret Management (Vault)', 'security',
    'Implementing envelope encryption, TLS 1.3 hardening, HashiCorp Vault dynamic secrets, and automated cryptographic key rotation.', 3, 122),
  ('5eed0000-0000-0000-0000-00000000a256'::uuid, 'SKL-SEC-06', 'Zero Trust & Network Security', 'security',
    'Designing software-defined perimeters, mutual TLS (mTLS) service meshes, workload micro-segmentation, and strict egress filtering.', 3, 123),
  ('5eed0000-0000-0000-0000-0000dc340207'::uuid, 'DC34-207', 'Content Security Policy (CSP)', 'security',
    'Hardening web apps against XSS and data exfiltration with strict nonce-based CSP headers, Trusted Types, and violation reporting.', 3, 124),
  ('5eed0000-0000-0000-0000-0000dc340208'::uuid, 'DC34-208', 'Browser Storage & Cookie Security', 'security',
    'Securing client state across HttpOnly/SameSite cookies, localStorage, sessionStorage, and IndexedDB against XSS and CSRF.', 3, 125),
  ('5eed0000-0000-0000-0000-0000dc340209'::uuid, 'DC34-209', 'Input Validation & Sanitization', 'security',
    'Enforcing strict server-side schema validation, allowlist sanitization, output encoding, and safe file-upload inspection.', 3, 126),

  -- =========================================================================
  -- Data & AI (8 skills: sort_order 127..134)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a211'::uuid, 'SKL-AI-01', 'Generative AI Systems & LLM Tooling', 'data_ai',
    'Engineering structured prompt pipelines, function calling, tool-use schemas, LLM evaluation harnesses, and agentic workflows.', 2, 127),
  ('5eed0000-0000-0000-0000-00000000a215'::uuid, 'SKL-AI-02', 'Stream Processing & Real-time Data (Kafka)', 'data_ai',
    'Operating Kafka topics with partition keys, consumer-group rebalancing, log compaction, schema registry, and exactly-once semantics.', 2, 128),
  ('5eed0000-0000-0000-0000-00000000a246'::uuid, 'SKL-DAT-01', 'Redis & In-Memory Data Structures', 'data_ai',
    'Applying cache-aside patterns, Redis Streams, distributed locks, sorted sets, TTL eviction tuning, and cluster failover.', 3, 129),
  ('5eed0000-0000-0000-0000-00000000a247'::uuid, 'SKL-DAT-02', 'NoSQL & Document Stores (MongoDB)', 'data_ai',
    'Designing MongoDB document schemas, aggregation pipelines, compound indexes, replica-set failover, and sharded clusters.', 3, 130),
  ('5eed0000-0000-0000-0000-00000000a248'::uuid, 'SKL-DAT-03', 'Vector Databases & RAG Architectures (pgvector)', 'data_ai',
    'Building retrieval-augmented generation with embedding chunking, pgvector HNSW/IVFFlat indexes, and hybrid semantic-keyword search.', 3, 131),
  ('5eed0000-0000-0000-0000-00000000a249'::uuid, 'SKL-DAT-04', 'Data Engineering & Batch Pipelines (Spark & dbt)', 'data_ai',
    'Building dimensional star schemas, incremental dbt models, data quality tests, and distributed Apache Spark batch pipelines.', 3, 132),
  ('5eed0000-0000-0000-0000-00000000a250'::uuid, 'SKL-DAT-05', 'MLOps & Model Serving Infrastructure', 'data_ai',
    'Deploying containerized ML inference with FastAPI/vLLM, MLflow model registries, latency benchmarking, and GPU autoscaling.', 3, 133),
  ('5eed0000-0000-0000-0000-00000000a251'::uuid, 'SKL-DAT-06', 'Elasticsearch & Full-Text Search Tuning', 'data_ai',
    'Tuning Elasticsearch analyzers, BM25 relevance scoring, index lifecycle policies, and high-throughput search aggregations.', 3, 134),

  -- =========================================================================
  -- Leadership & Collaboration (7 skills: sort_order 135..141)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a214'::uuid, 'SKL-LEA-01', 'Technical Mentorship & Code Standards', 'leadership',
    'Conducting constructive code reviews, leading architectural spikes, establishing engineering conventions, and mentoring developers.', 3, 135),
  ('5eed0000-0000-0000-0000-00000000a262'::uuid, 'SKL-LEA-02', 'Architecture Decision Proposals (ADR) & RFCs', 'leadership',
    'Authoring clear architectural RFCs and ADRs with trade-off analysis, risk evaluation, and cross-team technical alignment.', 3, 136),
  ('5eed0000-0000-0000-0000-00000000a263'::uuid, 'SKL-LEA-03', 'Agile Estimation & Engineering Roadmapping', 'leadership',
    'Calibrating delivery estimates, balancing sprint capacity, managing technical risk, and translating product goals into epics.', 3, 137),
  ('5eed0000-0000-0000-0000-00000000a264'::uuid, 'SKL-LEA-04', 'Cross-Functional & Stakeholder Communication', 'leadership',
    'Communicating technical debt, delivery trade-offs, and system risks clearly to executives, product managers, and clients.', 3, 138),
  ('5eed0000-0000-0000-0000-00000000a265'::uuid, 'SKL-LEA-05', 'Engineering Hiring & Technical Interviewing', 'leadership',
    'Designing structured system-design and coding rubrics, evaluating behavioral signals, and calibrating hiring panels.', 3, 139),
  ('5eed0000-0000-0000-0000-0000dc340133'::uuid, 'DC34-133', 'Problem Solving', 'leadership',
    'Decomposing ambiguous engineering incidents and product constraints into testable hypotheses and pragmatic root-cause solutions.', 3, 140),
  ('5eed0000-0000-0000-0000-0000dc340134'::uuid, 'DC34-134', 'Critical Thinking', 'leadership',
    'Evaluating architectural assumptions, verifying evidence objectively, and identifying hidden failure modes before committing decisions.', 3, 141),

  -- =========================================================================
  -- Mobile & Native (7 skills: sort_order 142..148)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a231'::uuid, 'SKL-MOB-01', 'React Native & Expo Cross-Platform', 'mobile',
    'Building cross-platform apps with Expo EAS, native TurboModules, Reanimated gesture animations, and mobile memory profiling.', 3, 142),
  ('5eed0000-0000-0000-0000-00000000a232'::uuid, 'SKL-MOB-02', 'Flutter & Dart Mobile Architecture', 'mobile',
    'Developing cross-platform Flutter apps with BLoC/Riverpod state management, native platform channels, and 60fps custom rendering.', 3, 143),
  ('5eed0000-0000-0000-0000-00000000a233'::uuid, 'SKL-MOB-03', 'iOS Native (Swift & SwiftUI)', 'mobile',
    'Building native iOS apps with Swift structured concurrency, declarative SwiftUI layouts, Combine streams, and Keychain security.', 3, 144),
  ('5eed0000-0000-0000-0000-00000000a234'::uuid, 'SKL-MOB-04', 'Android Native (Kotlin & Jetpack Compose)', 'mobile',
    'Developing Android apps with Kotlin Coroutines and Flow, Jetpack Compose UI, Hilt DI, ViewModels, and Room persistence.', 3, 145),
  ('5eed0000-0000-0000-0000-00000000a235'::uuid, 'SKL-MOB-05', 'Mobile Offline-First & SQLite Sync', 'mobile',
    'Designing offline-first mobile storage with local SQLite caches, delta synchronization protocols, and CRDT/LWW conflict resolution.', 3, 146),
  ('5eed0000-0000-0000-0000-00000000a236'::uuid, 'SKL-MOB-06', 'Mobile CI/CD & App Store Delivery (Fastlane)', 'mobile',
    'Automating mobile code signing, provisioning profiles, Fastlane release lanes, TestFlight distribution, and Play Console tracks.', 3, 147),
  ('5eed0000-0000-0000-0000-0000dc340064'::uuid, 'DC34-064', 'Objective-C', 'mobile',
    'Maintaining legacy iOS/macOS frameworks, ARC memory management, runtime messaging, and Swift-Objective-C interoperability bridges.', 3, 148),

  -- =========================================================================
  -- Embedded & IoT (7 skills: sort_order 149..155)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a257'::uuid, 'SKL-EMB-01', 'C/C++ Systems & Embedded Programming', 'embedded',
    'Developing deterministic bare-metal firmware with memory-mapped registers, DMA buffers, volatile semantics, and strict RAM budgets.', 3, 149),
  ('5eed0000-0000-0000-0000-00000000a258'::uuid, 'SKL-EMB-02', 'Real-Time Operating Systems (FreeRTOS & Zephyr)', 'embedded',
    'Designing preemptive RTOS tasks, semaphores, message queues, priority-inversion safeguards, and tickless low-power modes.', 3, 150),
  ('5eed0000-0000-0000-0000-00000000a259'::uuid, 'SKL-EMB-03', 'Hardware Communication (UART, SPI, I2C, CAN)', 'embedded',
    'Implementing serial bus drivers, SPI clock modes, DMA burst transfers, CRC checks, and hardware logic-analyzer debugging.', 3, 151),
  ('5eed0000-0000-0000-0000-00000000a260'::uuid, 'SKL-EMB-04', 'IoT Protocols & Edge Telemetry (MQTT & BLE)', 'embedded',
    'Building reliable edge telemetry with MQTT QoS tiers, topic hierarchies, BLE GATT profiles, and compact binary payloads.', 3, 152),
  ('5eed0000-0000-0000-0000-00000000a261'::uuid, 'SKL-EMB-05', 'Embedded Security & Secure Bootloaders', 'embedded',
    'Implementing hardware Root of Trust, signed firmware verification, MCUboot rollback protection, and encrypted flash storage.', 3, 153),
  ('5eed0000-0000-0000-0000-0000dc340028'::uuid, 'DC34-028', 'C', 'embedded',
    'Systems programming in ISO C (C99/C11) covering manual memory management, pointer arithmetic, POSIX APIs, and static analysis.', 3, 154),
  ('5eed0000-0000-0000-0000-0000dc340029'::uuid, 'DC34-029', 'C++', 'embedded',
    'Modern C++ (C++17/20) development covering RAII smart pointers, templates, STL algorithms, move semantics, and concurrency.', 3, 155)
) as v (id, code, name, domain_slug, description, benchmark_level, sort_order)
on conflict (id) do update set
  code = excluded.code,
  name = excluded.name,
  domain_id = excluded.domain_id,
  description = excluded.description,
  benchmark_level = excluded.benchmark_level,
  sort_order = excluded.sort_order;

-- 3. DB-level text normalization helper, triggers, case/whitespace-insensitive unique indexes,
--    and non-empty description guard.
create or replace function public.normalize_catalog_text(p_text text)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select regexp_replace(btrim(p_text), '\s+', ' ', 'g');
$$;

-- Normalize any pre-existing custom rows safely before adding constraints/indexes.
update public.skill_domains
set
  name = public.normalize_catalog_text(name),
  slug = lower(public.normalize_catalog_text(slug))
where name is distinct from public.normalize_catalog_text(name)
   or slug is distinct from lower(public.normalize_catalog_text(slug));

update public.skills
set
  code = upper(public.normalize_catalog_text(code)),
  name = public.normalize_catalog_text(name),
  description = case
    when length(btrim(description)) = 0 then public.normalize_catalog_text(name) || ' competency and practical application.'
    else public.normalize_catalog_text(description)
  end
where code is distinct from upper(public.normalize_catalog_text(code))
   or name is distinct from public.normalize_catalog_text(name)
   or description is distinct from public.normalize_catalog_text(description)
   or length(btrim(description)) = 0;

create or replace function public.normalize_skill_domains_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.name is not null then
    new.name := public.normalize_catalog_text(new.name);
  end if;
  if new.slug is not null then
    new.slug := lower(public.normalize_catalog_text(new.slug));
  end if;
  return new;
end;
$$;

drop trigger if exists skill_domains_normalize_text on public.skill_domains;
create trigger skill_domains_normalize_text
  before insert or update on public.skill_domains
  for each row execute function public.normalize_skill_domains_row();

create or replace function public.normalize_skills_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.code is not null then
    new.code := upper(public.normalize_catalog_text(new.code));
  end if;
  if new.name is not null then
    new.name := public.normalize_catalog_text(new.name);
  end if;
  if new.description is not null then
    new.description := public.normalize_catalog_text(new.description);
  end if;
  return new;
end;
$$;

drop trigger if exists skills_normalize_text on public.skills;
create trigger skills_normalize_text
  before insert or update on public.skills
  for each row execute function public.normalize_skills_row();

create unique index if not exists skill_domains_normalized_name_uidx
  on public.skill_domains (lower(public.normalize_catalog_text(name)));

create unique index if not exists skills_normalized_name_uidx
  on public.skills (lower(public.normalize_catalog_text(name)));

alter table public.skills
  alter column description drop default,
  drop constraint if exists skills_description_nonempty_check,
  add constraint skills_description_nonempty_check
    check (length(btrim(description)) > 0);
