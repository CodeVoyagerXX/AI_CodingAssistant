# DevAssist — Private AI Developer Assistant

DevAssist is a private, role-aware RAG & AI coding assistant built with **Next.js 16**, **Supabase** (Auth, PostgreSQL, pgvector, Row-Level Security, Edge Functions, `pg_cron`), **Google Gemini** (free tier), **Groq** (fallback), and **Monaco Editor**.

A team uploads its own documentation (PDFs, Markdown specs, runbooks), asks questions with clickable source citations (and honest `"I don't know"` refusals when uncovered), fixes code side-by-side against those docs with line-by-line diffs and saved versions, and notifies the team in Slack when AI answers are reported wrong, providers go down, or daily token budgets are reached.

---

## System Architecture

```mermaid
flowchart LR
    U[Browser / Developer] -->|Supabase Cookie Auth| MW[Next.js Proxy + Server Gates]
    MW -->|Role: User| WORK[Chat / Docs / Code Editor]
    MW -->|Role: Admin| ADMIN[Admin Dashboard + Users + Alerts]

    WORK -->|Upload PDF / MD| ING[Extract & Chunk -> gemini-embedding-001 768d]
    ING -->|RLS owner-scoped| PGV[(Supabase pgvector: document_chunks)]

    WORK -->|Ask Question| RAG[RETRIEVAL_QUERY -> match_document_chunks]
    RAG --> PGV
    RAG -->|Untrusted Context + Prompt Guard| AI{Gemini Flash-Lite}
    AI -->|429 / 5xx / Network Error| GROQ[Groq GPT-OSS 120B Fallback]
    AI & GROQ -->|Both Fail| OUTAGE[Outage Alert high severity -> @here]

    WORK -->|Structured Line Edits| MON[Monaco Editor + Side-by-Side Diff]
    MON -->|Accept / Reject| VER[(Supabase: code_versions)]

    WORK -->|Thumbs-Down / Report| TRIAGE[AI Triage + Zod Validation]
    TRIAGE --> ALERTS[(Supabase: alerts + daily_usage)]
    OUTAGE --> ALERTS
    ALERTS -->|Try/Catch Non-Blocking| SLACK[Slack Incoming Webhook]
    CRON[pg_cron 09:00 UTC + Vault] -->|daily-summary Edge Function| ALERTS
    CRON --> SLACK
```

### Question & Alert Flow
1. **Retrieval**: User asks a question -> embedded with `RETRIEVAL_QUERY` -> `match_document_chunks` RPC filters by `project_id` under RLS (`similarity > threshold`). If `0` chunks match in strict/RAG mode, returns `"I couldn't find this information in the project's documentation, so I won't guess."` without calling the generation model.
2. **Generation & Fallback**: Context excerpts are wrapped inside `<project_documentation>` tags with prompt-injection instructions. Primary provider (`gemini-3.5-flash-lite`) streams tokens; on HTTP `429`, `401`/`403`, `5xx`, or connection error, `generateWithFallback()` switches seamlessly to `openai/gpt-oss-120b` on Groq.
3. **Feedback, Limits & Slack**: Clicking thumbs-down / **Report** invokes AI triage validated by `FeedbackSummaryZodSchema` (`severity`, `issue_description`, `question`, `answer`), writes to `public.alerts` first (`slack_sent = false`), and dispatches to Slack inside a `try/catch` (`<!here>` only for `high` severity). Daily token usage (`DAILY_TOKEN_LIMIT`, default `50000`) is tracked per user in `public.daily_usage`, emitting a deduplicated daily `limit` alert on cap.

---

## Features & Role Separation

### Regular User Role (`role = 'user'`)
- **AI Chat (`/chat`)**: Streaming Markdown & code blocks, chat history sidebar with auto-titles & rename, stop generation, edit & rerun, regenerate, custom instructions per chat, clickable citation modal previews, and **Open in editor** on AI code blocks.
- **Side-by-Side Code Panel (`/chat` split toggle & `/editor`)**: Monaco `Editor` and `DiffEditor` side-by-side, paste/upload file/open from AI reply, select line ranges (`onDidChangeCursorSelection`), schema-validated structured line edits, per-hunk Accept/Reject, saved version history & Undo in Supabase, copy & download.
- **Documents (`/documents`)**: Create, rename, and delete projects; upload PDF (`pdf-parse`) and Markdown files (`<= 10 MB`); duplicate filename replacement; RAG Q&A with similarity scores.
- **Daily Token Meter**: Live UTC daily token usage bar in the sidebar; enforced across Chat, RAG, and Code Assistant.
- **Extra Feature — Share a Chat (`/share/[shareId]`)**: Generate and revoke read-only public share links for any saved conversation.

### Admin Role (`role = 'admin'`)
- **Admin Dashboard & Users (`/protected`, `/api/admin/overview`)**: Admin-only route (regular users redirect cleanly to `/chat`) displaying org-wide metrics (total/24h-active users, projects, documents/chunks, chats/messages, token & Gemini/Groq provider usage/failures, alert totals) plus a **Users** table showing roles, activity, and today's token usage per account.
- **Alerts Console (`/alerts`, `/api/alerts/*`)**: Admin-only view to inspect, filter (type/severity/status), deep-link to reported chats, retry failed Slack webhooks (`slack_sent = false`), trigger manual daily summaries, and resolve/reopen alerts.
- Admins also retain access to AI Chat, Documents, and Code Assistant.

---

## Key Decisions & Trade-offs

| Decision | Why | Trade-off |
| :--- | :--- | :--- |
| **Next.js App Router + Supabase SSR** | Single TypeScript codebase for UI, streaming Route Handlers, and cookie-based auth (`@supabase/ssr`) without maintaining a separate backend service. | Long-lived streams depend on Node runtime timeouts; server startup disables Node 22 Happy Eyeballs (`instrumentation.ts`) to prevent IPv6 SYN stalls on dual-stack networks. |
| **Line-range JSON edits (`startLine..endLine` + `originalLines`)** | Enforcing exact line anchors and checking for overlaps/out-of-bounds before rendering diffs prevents whole-file LLM rewrites and silent corruption. | Capped at 500 lines per editor prompt and occasionally requires a retry if a model miscounts line numbers on complex files. |
| **Persist `alerts` first (`slack_sent = false`)** | Guarantees Slack outages or rate limits never break user chat; pending alerts are recovered by `daily-summary` or manual retry. | Adds one extra DB write (`insert` then `update`) per alert event. |
| **Approximate token counting (`chars / 4`) + `DAILY_TOKEN_LIMIT`** | Keeps Gemini and Groq under identical quota enforcement even when streaming headers omit exact billing counts. | Less exact than tokenizer-specific accounting (`~10–15%` variance). |
| **Deduplicated limit (1/user/day) & outage (5m cooldown) alerts** | Prevents repeated user retries during outages or over-limit states from flooding `#ai-assistant-alerts`. | Admins see grouped incident alerts rather than every blocked attempt. |
| **`SECURITY DEFINER` Admin RPC + DB Triggers (`audit_fixes.sql`)** | Stops REST privilege escalation (`profiles.role`) and usage tampering without needing `SUPABASE_SERVICE_ROLE_KEY` in Next.js env. | Requires running `supabase/audit_fixes.sql` once in Supabase SQL Editor. |

---

## What Was Scoped Out / Cut

- **Multi-file codebase editing & GitHub PR export**: Editor operates on one active file/snippet in-browser rather than full repository AST/PR workflows (Share-a-Chat was implemented as the chosen extra).
- **Local code execution / sandboxing**: Code remains strictly in-browser in Monaco (`DiffEditor`) per spec.
- **Automated hosted SQL push in CI**: Database migrations in `supabase/*.sql` are run via Supabase SQL Editor (note: execute `supabase/audit_fixes.sql` to activate DB-level triggers and cross-user Admin Users/Overview RPC on production).
- **Automated interactive browser login tests**: OAuth/email sign-up round-trips were verified manually rather than automated headless OAuth.

---

## Setup & Local Development

### 1. Install Dependencies

```bash
npm install
```

### 2. Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local`):

```bash
cp .env.example .env.local
```

Variables in `.env.example`:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
- `GEMINI_API_KEY`
- `GROQ_API_KEY`
- `SLACK_WEBHOOK_URL`
- `DAILY_TOKEN_LIMIT` (default `50000`)

### 3. Supabase Schema & RLS

Execute these SQL scripts in order inside the Supabase SQL Editor:

1. `supabase/00_base_schema.sql` — `profiles` & `projects` tables, RLS, and `handle_new_user()` trigger
2. `supabase/rag_schema.sql` — `pgvector` extension, `document_chunks`, RLS, `match_document_chunks`
3. `supabase/chat_schema.sql` — `chats`, `messages`, RLS, profile backfill
4. `supabase/chat_shares_schema.sql` — read-only public chat share links (`chat_shares`, `get_shared_chat`)
5. `supabase/code_versions_schema.sql` — `code_versions`, RLS
6. `supabase/alerts_schema.sql` — `alerts`, pending-Slack index, RLS
7. `supabase/usage_limits_schema.sql` — `daily_usage`, RLS
8. `supabase/audit_fixes.sql` — `is_admin()`, `profiles.role` escalation trigger, `alerts`/`daily_usage` tamper guards, `messages.citations`, provider telemetry columns, and `get_admin_dashboard_stats()` (with Users summary)

Promote your admin user:

```sql
update public.profiles
set role = 'admin'
where email = 'your-admin@example.com';
```

### 4. Daily Summary Edge Function & `pg_cron`

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase secrets set SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
npx supabase functions deploy daily-summary
```

Create Vault secrets `project_url` and `secret_key` (service role key), then run `supabase/daily_summary_cron.sql` (`0 9 * * *` UTC).

### 5. Run Dev Server

```bash
npm run dev
```

---

## Testing & RAG Evaluation Score

### 15-Question RAG Test Script

Run the committed evaluation suite against a running server (`scripts/test-rag.mjs`):

```bash
TEST_EMAIL=user@example.com TEST_PASSWORD=secret BASE_URL=http://localhost:3000 npm run test:rag
```

- **Latest Observed Live E2E RAG Score**: **15 / 15** (5 single-section factual, 3 multi-section, 2 multi-document synthesis, 3 uncovered refusals, 2 prompt-injection defenses).
- **Unit & Logic Tests**: **7 / 7** passed (`429` provider fallback, dual-provider outage trigger, structured edit validation, Slack `@here` severity gating + non-throwing HTTP error handling, Zod feedback schema validation, Markdown chunking, chat auto-title truncation).
- **Live E2E API & RBAC Suites**: Passed unauthenticated `401` protection, Admin vs User role enforcement (`403` on Admin routes), cross-user project isolation (`404`), PDF page-1 extraction & duplicate chunk replacement, chat edit/regenerate/rename, editor RAG suggestion & versioning, and deduplicated `429` token-limit Slack alerts.

### Quality Checks

```bash
npx tsc --noEmit
npm run lint
npm run build
```

---

## Top 3 Next Steps for Quality, Cost, and Scale (10,000 Users)

1. **Hybrid Retrieval + Reranking & Exact Tokenizer Accounting (Quality & Cost)**
   - Combine pgvector cosine similarity with PostgreSQL full-text (`tsvector`) keyword search (`RRF` fusion) and a lightweight reranker so exact endpoint paths, status codes, and config flags don't miss semantic thresholds; pair with `countTokens` / provider usage metadata from stream chunks instead of `chars / 4`.
2. **Partitioned / Async Ingestion Queue + Embedding Cache (Scale)**
   - Move PDF extraction and chunk embedding off synchronous Next.js route handlers into a background queue (e.g., Supabase Queues / worker) with SHA-256 content-hash deduplication so uploading large docs or 10,000 users re-indexing shared specs doesn't exhaust Vercel/Node timeouts or Gemini embedding rate limits (`100 RPM`).
3. **Semantic Response Cache & Multi-Provider Circuit Breaker (Cost & Reliability)**
   - Cache frequent project Q&A answers in Redis/Upstash keyed by `(project_id, doc_version, normalized_query)` and maintain a shared circuit-breaker state across instances so when Gemini hits `429` for 60s, traffic routes immediately to Groq/OpenRouter without wasting latency on failing primary calls.

---

## Transcripts & Time Log

- **AI Tool Transcripts**: Available in `/transcripts` (exported conversation logs verifying human review, architecture adjustments, and live debugging).
- **Hours Spent**: ~24–28 hours *(update with your exact logged hours before submission)*.
