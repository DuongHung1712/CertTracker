# CertTracker

App quản lý chứng chỉ cho team, thay thế Excel. Next.js + Supabase (RLS) + Vercel.

## Trạng thái hiện tại

- **Release Cert Core trước** (decision #59, thay #54): phần chứng chỉ, phạm vi manager, role/YoE, chi phí khóa học, UI tiếng Anh **đã chạy trên `main` và production** (2026-11-05), cloud chưa có dữ liệu thật. Theo `docs/process/04-wbs.md`: C0 duyệt phạm vi → C1 tài khoản qua e-mail (decision #60), danh mục khóa học và **pilot DAS giai đoạn 1** (decision #61, tiếp theo: 20 người, gói miễn phí; runbook ở `docs/deploy/`, checklist `docs/deploy/pilot-checklist.md`), **giai đoạn 2** (gửi và duyệt chứng chỉ, lĩnh vực quan tâm, số liệu theo tháng/quý; WBS 15.4–15.6) làm trong lúc pilot chạy → C2 AI phục vụ chứng chỉ (DeepSeek, decision #52, sau mục A) → C3 hosting, G1, production. Spec: `docs/superpowers/specs/2026-11-06-cert-core-das-pilot-design.md`. Sau đó (Later): Skill Matrix, mục tiêu theo quý, lộ trình role, chuyển backend sang Rust. 3 vai trò: Admin (= DC lead), Manager phạm vi team/program, Member (decision #55). Giai đoạn 1 (`feat/cert-core-accounts`) đã merge vào `dev`; migration `20261106000001_link_account_to_member.sql` **chưa `db push` lên production**. Tiếp theo: PR Part D vào `dev`, rồi owner làm các bước production (spec §8, thứ tự: backup, `supabase db push`, merge vào `main`). **15.4 Gửi và duyệt (decision #66) đã code trên `feat/enhanceLayoutUX`, chưa commit; hai migration `20261117000001`–`2` chưa `db push`.** Còn nợ: migration xóa `team_managers` (decision #58). **Mục học tập tách khỏi chứng chỉ (decision #72) code trên `feat/skills-ui-refine`; migration `20261120000002`–`9` chưa `db push`.** **AI đọc chứng chỉ (decision #75, WBS 13.1–13.2) code trên `feat/ai-certificate-reader`, tắt mặc định; migration `20261122000002`–`3` chưa `db push`, chưa bật cho người thật trước khi Admin duyệt điều khoản DeepSeek (1.8); runbook `docs/deploy/ai-certificate-reader.md`.** **Product tour (`driver.js`, decisions #77–#81: dashboard, `/me` My learning, form Add certificate và Add learning, `/skills` My skills) code trên `feat/product-tour`; migration `20261203000001_onboarding_tour.sql` chưa `db push`.** Part D (decision #65) tách danh mục chứng chỉ và khóa học trên nhánh `feat/certificate-catalogue`, **chưa merge**; migration `20261111000001`–`3` **chưa `db push`**, rollout ở `docs/deploy/accounts-and-catalogue.md`. **Wave 1 security/skills/export fixes (decisions #72, #76): migration `20261206000001_evidence_path_and_certificate_guards.sql` chưa `db push`.**
- Cập nhật dòng này khi chuyển tuần/giai đoạn.

## Nguồn sự thật (đọc khi cần, đừng đọc hết mỗi phiên)

| Cần biết | File |
|---|---|
| Data model, RLS, luồng, lộ trình | `docs/superpowers/specs/2026-09-26-certtracker-design.md` |
| Các quyết định đã chốt + lý do | `docs/decisions.md` |
| Token, component, pattern UI | `docs/design-system.md` (xem trực quan: `/design` khi chạy dev) |
| Phạm vi (use case, FR/NFR), WBS và mốc C0–C3, Later | BRD v3.0 `exports/CertTracker-BRD-v3.0-2026-10-31.docx` (ngoài git), `docs/process/04-wbs.md` |
| Kế hoạch triển khai | `docs/superpowers/plans/` |
| Yêu cầu gốc | `CertTracker - Feature List.pdf` |
| Quy trình theo thứ tự (ý tưởng, CA, yêu cầu, WBS, SAD gọn, thiết kế, PoC/MVP, production), cổng G1 | `docs/process/` 00–08 (bắt đầu từ `README.md`) |

Không bàn lại quyết định đã có trong `docs/decisions.md` trừ khi người dùng yêu cầu. Quyết định mới → thêm một mục vào file đó.

## Lệnh

```bash
pnpm dev            # dev server
pnpm lint && pnpm typecheck
pnpm test           # Vitest
pnpm test:db        # pgTAP (cần `supabase start`)
pnpm test:e2e       # Playwright
pnpm db:types       # sinh src/types/database.ts sau mỗi migration
supabase db reset   # chạy lại migrations + seed local
```

## Quy tắc bất biến

1. **RLS là lớp bảo mật chính.** Truy vấn của người dùng luôn qua `lib/supabase/server.ts` (JWT người dùng). Không lọc quyền bằng code thay cho RLS.
2. **Service role** chỉ trong `lib/supabase/admin.ts` (`import "server-only"`), chỉ cho cron (import chạy bằng JWT của admin, xem decisions #20).
3. Mọi view tạo với `security_invoker = true`.
4. Trường tính toán (expiry, days_to_expiry) nằm trong view, không lưu vào bảng.
5. Ngày tháng tính theo `Asia/Ho_Chi_Minh` (dùng `lib/dates.ts`), không dùng `current_date` UTC trần.
6. Không dùng `any`; validate input bằng Zod ở server kể cả khi client đã validate.
7. Không commit secret; `.env.local` không vào git.

## Quy ước

- **Ngôn ngữ:** trao đổi với người dùng bằng tiếng Việt; code, tên biến, comment, commit bằng tiếng Anh; text trên UI bằng tiếng Anh (English first; song ngữ Anh–Việt sau Release 1, decision #51).
- **Tổ chức code theo nghiệp vụ:** `src/features/<feature>/{actions.ts, queries.ts, schema.ts, components/}`.
- Server Action trả về `Result<T>`; không throw ra UI.
- Commit: Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`). Branch: `feat/<tên>`, `fix/<tên>`.
- Thay đổi schema = file mới trong `supabase/migrations/` + test RLS tương ứng + `pnpm db:types`.

## Quy trình làm việc

- Tính năng mới: brainstorm → plan (`docs/superpowers/plans/`) → TDD → review.
- Chưa được yêu cầu thì không commit/push.
- Trước khi báo "xong": chạy lint, typecheck, test liên quan và nêu kết quả thật.

Rule chi tiết theo vùng code: `.claude/rules/` (tự nạp khi làm việc với file khớp đường dẫn).

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
