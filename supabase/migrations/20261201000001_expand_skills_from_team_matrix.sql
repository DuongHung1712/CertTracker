-- Expands the skills catalogue to cover all remaining areas from the team skills matrix:
-- 1. Adds 28 curated, non-overlapping skills across Data & AI (+9), DevOps & SRE (+9),
--    Embedded & IoT (+6), and Mobile & Native (+4), bringing the seeded catalogue to 200 skills.
-- 2. Re-sequences sort_order contiguously (1..200) grouped by domain.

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
  -- 2. Data & AI (+9)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a297'::uuid, 'SKL-AI-06', 'Machine Learning Fundamentals & Classical Modeling', 'data_ai',
    'Training and validating supervised, unsupervised, ensemble, time-series, and graph ML models with cross-validation and bias-variance analysis.', 3, 2010),
  ('5eed0000-0000-0000-0000-00000000a298'::uuid, 'SKL-AI-07', 'Deep Learning & Neural Networks (PyTorch & TensorFlow)', 'data_ai',
    'Designing and training deep neural architectures, transformers, and attention models using PyTorch, TensorFlow, and GPU acceleration.', 3, 2011),
  ('5eed0000-0000-0000-0000-00000000a299'::uuid, 'SKL-AI-08', 'Computer Vision & Image Processing', 'data_ai',
    'Building image classification, object detection, semantic segmentation, pose estimation, and real-time object tracking pipelines.', 3, 2012),
  ('5eed0000-0000-0000-0000-00000000a29a'::uuid, 'SKL-AI-09', 'OCR & Document Intelligence', 'data_ai',
    'Extracting structured fields, layouts, and tables from scanned documents and PDFs using OCR and vision-language models.', 3, 2013),
  ('5eed0000-0000-0000-0000-00000000a29b'::uuid, 'SKL-AI-10', 'Natural Language Processing (NLP)', 'data_ai',
    'Developing text classification, named entity recognition, information retrieval, summarization, machine translation, and question-answering pipelines.', 3, 2014),
  ('5eed0000-0000-0000-0000-00000000a29c'::uuid, 'SKL-AI-11', 'Speech & Audio AI (ASR, TTS & Voice Biometrics)', 'data_ai',
    'Building audio signal processing, speech-to-text transcription, text-to-speech synthesis, and speaker verification systems.', 3, 2015),
  ('5eed0000-0000-0000-0000-00000000a29d'::uuid, 'SKL-AI-12', 'AI Inference Optimization (ONNX, OpenVINO & TensorRT)', 'data_ai',
    'Accelerating neural network inference with ONNX Runtime, OpenVINO, TensorRT, and NVIDIA Jetson edge hardware optimization.', 3, 2016),
  ('5eed0000-0000-0000-0000-00000000a29e'::uuid, 'SKL-DAT-09', 'Business Intelligence & Data Analytics (Power BI)', 'data_ai',
    'Building executive KPI dashboards, DAX semantic models, self-service analytics, and ETL/ELT reporting pipelines in Power BI.', 3, 2017),
  ('5eed0000-0000-0000-0000-00000000a29f'::uuid, 'SKL-DAT-10', 'RPA & Workflow Automation (Power Automate & UiPath)', 'data_ai',
    'Automating enterprise business processes with Microsoft Power Automate, UiPath robots, Center of Excellence governance, and unattended agents.', 3, 2018),

  -- =========================================================================
  -- 3. DevOps & SRE (+9)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a2a0'::uuid, 'SKL-OPS-10', 'On-Premises Virtualization (KVM, VMware & Hyper-V)', 'devops',
    'Provisioning and administering on-premises hypervisors, virtual networking, snapshots, and high-availability clusters on KVM, VMware, and Hyper-V.', 3, 2019),
  ('5eed0000-0000-0000-0000-00000000a2a1'::uuid, 'SKL-OPS-11', 'OpenShift Container Platform', 'devops',
    'Operating enterprise Red Hat OpenShift clusters with Operators, Routes, Security Context Constraints, and Source-to-Image pipelines.', 3, 2020),
  ('5eed0000-0000-0000-0000-00000000a2a2'::uuid, 'SKL-OPS-12', 'Reverse Proxies & Ingress (HAProxy & Traefik)', 'devops',
    'Configuring L4/L7 reverse proxies, dynamic service discovery, TLS termination, and high-availability traffic routing with HAProxy and Traefik.', 3, 2021),
  ('5eed0000-0000-0000-0000-00000000a2a3'::uuid, 'SKL-OPS-13', 'Core Networking & Protocols (TCP/IP, DNS & TLS)', 'devops',
    'Troubleshooting TCP/UDP sockets, HTTP/TLS handshakes, DNS resolution, DHCP, NAT routing, and packet captures across production networks.', 3, 2022),
  ('5eed0000-0000-0000-0000-00000000a2a4'::uuid, 'SKL-OPS-14', 'Infrastructure Provisioning (AWS CDK, Packer & Vagrant)', 'devops',
    'Automating golden machine images, local dev VMs, and programmatic infrastructure stacks with Packer, Vagrant, AWS CDK, and Chef/Puppet.', 3, 2023),
  ('5eed0000-0000-0000-0000-00000000a2a5'::uuid, 'SKL-OPS-15', 'Azure DevOps Pipelines & Release Management', 'devops',
    'Authoring YAML build and release pipelines, variable groups, self-hosted agent pools, and environment approval gates in Azure DevOps.', 3, 2024),
  ('5eed0000-0000-0000-0000-00000000a2a6'::uuid, 'SKL-OPS-16', 'Enterprise APM & Log Analytics (Datadog & Splunk)', 'devops',
    'Instrumenting APM traces, log indexing, SLO monitors, anomaly alerts, and operational dashboards in Datadog and Splunk.', 3, 2025),
  ('5eed0000-0000-0000-0000-00000000a2a7'::uuid, 'SKL-OPS-17', 'Cloud-Native Monitoring (CloudWatch, Azure Monitor & GCP)', 'devops',
    'Configuring CloudWatch, CloudTrail, Azure Monitor, Log Analytics, and GCP Cloud Monitoring alerts, audit logs, and metric dashboards.', 3, 2026),
  ('5eed0000-0000-0000-0000-00000000a2a8'::uuid, 'SKL-OPS-18', 'Windows Server Administration & Build Automation (Make)', 'devops',
    'Managing Windows Server processes, services, and CMD/WinRM operations alongside cross-platform Make and Makefile build automation.', 3, 2027),

  -- =========================================================================
  -- 4. Embedded & IoT (+6)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a2a9'::uuid, 'SKL-EMB-10', 'OpenWrt & Linux BSP Engineering', 'embedded',
    'Customizing OpenWrt distributions, UCI configuration, OPKG packages, board support packages, and router SoC firmware builds.', 3, 2028),
  ('5eed0000-0000-0000-0000-00000000a2aa'::uuid, 'SKL-EMB-11', 'Microcontroller Platforms (ESP32, STM32 & ARM Cortex)', 'embedded',
    'Developing firmware and peripheral drivers across Espressif ESP32, STM32, ARM Cortex-M microcontrollers, and Raspberry Pi boards.', 3, 2029),
  ('5eed0000-0000-0000-0000-00000000a2ab'::uuid, 'SKL-EMB-12', 'Hardware Bring-Up & Peripheral Debugging (JTAG/SWD)', 'embedded',
    'Reading schematics and datasheets to bring up ADC/DAC, PWM, GNSS/IMU sensors, and debug boards via JTAG/SWD and oscilloscopes.', 3, 2030),
  ('5eed0000-0000-0000-0000-00000000a2ac'::uuid, 'SKL-EMB-13', 'Embedded Wireless & Cellular Connectivity (Wi-Fi & LTE)', 'embedded',
    'Integrating Wi-Fi 4/5/6/HaLow provisioning, cellular LTE modems, GNSS parsing, and resilient Wi-Fi/LTE dual-backhaul failover.', 3, 2031),
  ('5eed0000-0000-0000-0000-00000000a2ad'::uuid, 'SKL-EMB-14', 'Embedded Networking & VPN (Sockets, NAT & WireGuard)', 'embedded',
    'Implementing embedded TCP/UDP sockets, DHCP/DNS services, IP routing/NAT, and WireGuard or OpenVPN tunnels on edge devices.', 3, 2032),
  ('5eed0000-0000-0000-0000-00000000a2ae'::uuid, 'SKL-EMB-15', 'Embedded Toolchains & Automated HIL Testing', 'embedded',
    'Configuring GCC cross-compilers, PlatformIO, hardware-in-the-loop test benches, and CI/CD automated firmware verification.', 3, 2033),

  -- =========================================================================
  -- 5. Mobile & Native (+4)
  -- =========================================================================
  ('5eed0000-0000-0000-0000-00000000a2af'::uuid, 'SKL-MOB-10', 'Mobile Testing Automation (JUnit, XCTest & Flutter Test)', 'mobile',
    'Building automated mobile unit, widget, and UI test suites using JUnit, Mockito, Robolectric, XCTest, Flutter Test, and Jest.', 3, 2034),
  ('5eed0000-0000-0000-0000-00000000a2b0'::uuid, 'SKL-MOB-11', 'Mobile App Architecture (MVVM, Clean & Modularization)', 'mobile',
    'Structuring scalable mobile codebases with MVVM/MVP patterns, feature modularization, micro-app boundaries, and dependency injection.', 3, 2035),
  ('5eed0000-0000-0000-0000-00000000a2b1'::uuid, 'SKL-MOB-12', 'Android Classic UI & Build Tooling (XML, RxJava & Gradle)', 'mobile',
    'Maintaining Android View/XML layouts, Material Design components, Data Binding, RxJava reactive streams, and Gradle build pipelines.', 3, 2036),
  ('5eed0000-0000-0000-0000-00000000a2b2'::uuid, 'SKL-MOB-13', 'iOS UIKit & Mobile Device Capabilities', 'mobile',
    'Building UIKit/Storyboard interfaces alongside WebView bridges, runtime permissions, hardware sensors, and mobile memory/vitals profiling.', 3, 2037)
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

-- Re-sequence sort_order contiguously (1..200) grouped by domain (SKL-* first, DC34-* following).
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
