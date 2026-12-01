# DevAssist — Private AI Developer Assistant

DevAssist is a private, role-aware AI Developer Assistant built with **Next.js 16**, **Supabase** (Auth, PostgreSQL, pgvector, Row-Level Security, Edge Functions, `pg_cron`), **Google Gemini**, **Groq**, and **Monaco Editor**.

## Features

- **Authentication & Role Separation (`/auth/*`, `/api/profile`)**
  - Email/password authentication plus GitHub and Google OAuth via Supabase SSR (`@supabase/ssr`).
  - Role-based access (`user` and `admin`) via `public.profiles`, protecting admin analytics, alert resolution, and manual daily summaries.
- **Project & Document Management (`/documents`, `/api/projects`, `/api/documents/*`)**
  - Create, rename, switch, and delete projects (with chunk cleanup).
  - Upload `.pdf` and `.md` / `.markdown` files (up to 10 MB), extract page-numbered PDF text (`pdf-parse`) and heading-aware Markdown sections, chunk with overlap, embed with `gemini-embedding-001` (768 dimensions), and store in `public.document_chunks` (`pgvector`).
  - Re-uploading the same filename in a project replaces previous chunks cleanly.
- **Citation-Backed RAG & Prompt-Injection Defense (`lib/documents/rag.ts`, `/api/rag`)**
  - Similarity search via `match_document_chunks` scoped to the active project.
  - Refuses cleanly when no relevant chunks meet threshold (`NO_CONTEXT_ANSWER`).
  - Wraps retrieved excerpts in `<project_documentation>` delimiters and instructs the model to treat documentation strictly as untrusted reference text.
- **Streaming AI Chat (`/chat`, `/api/chat`, `/api/chats/*`)**
  - Real-time streaming responses with GitHub-flavored Markdown & syntax-highlighted code blocks.
  - Persistent chat history, automatic titles, manual chat rename, custom system instructions, edit-and-trim resend, regenerate, and optional strict docs-only RAG mode.
- **Automatic AI Provider Fallback & Outage Alerts (`lib/ai/fallback.ts`)**
  - Primary model selection (`gemini-3.5-flash-lite` or `openai/gpt-oss-120b` on Groq) with automatic fallback on HTTP `429`, `401`/`403`, `5xx`, or network failures across Chat, RAG, Code Editor, and Feedback triage.
  - Triggers a fixed-text `high`-severity `outage` alert (with `@here` in Slack, deduplicated over a 5-minute cooldown) when both providers fail.
- **AI Code Assistant (`/editor`, `/api/editor/*`)**
  - Monaco `Editor` and side-by-side `DiffEditor` with optional project RAG context.
  - Schema-constrained structured JSON line edits (`startLine..endLine`, `originalLines`, `replacement`) validated against the source before diff preview, supporting per-hunk Accept/Reject, 500-line safety cap, saved version history (`public.code_versions`), multi-version restore/undo, file upload, copy, and download.
- **Operational Alerts, Token Limits & Daily Summaries (`/alerts`, `/protected`, `supabase/functions/daily-summary`)**
  - Per-user daily token budget (`DAILY_TOKEN_LIMIT`, default `50000`) enforced across Chat, RAG, and Code Assistant with deduplicated daily `limit` alerts.
  - One-click **Report** triage: AI classifies severity (`high`/`medium`/`low`), validates with Zod, saves to `public.alerts` first (`slack_sent = false`), and sends to Slack without blocking UX (`<!here>` only for `high` severity).
  - Admin-filtered Alerts UI (`/alerts`) with retry queue, type/severity/status filters, chat deep-links, and resolution toggles.
  - Admin System Overview (`/protected`, `/api/admin/overview`) plus Supabase Edge Function `daily-summary` scheduled via `pg_cron` + `pg_net` using Vault secrets.

## Tech Stack

- **Frontend**: Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS, shadcn/ui, `@monaco-editor/react`, `react-markdown`, `remark-gfm`, `react-syntax-highlighter`
- **Backend & AI**: Next.js Route Handlers, `@google/genai`, `groq-sdk`, `pdf-parse`, `zod`
- **Database & Infra**: Supabase Auth, PostgreSQL + `pgvector` (`vector(768)`), Supabase Edge Functions (Deno), `pg_cron`, `pg_net`, Vault

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

Required variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
- `GEMINI_API_KEY`
- `GROQ_API_KEY`
- `SLACK_WEBHOOK_URL` (optional if testing without Slack; failures are queued in `alerts` with `slack_sent = false`)
- `DAILY_TOKEN_LIMIT` (optional; defaults to `50000`)

> Keep `.env.local` out of version control (`.gitignore` excludes `.env*.local`).

### 3. Set Up Supabase Database & RLS

Run the SQL files in `supabase/` in your Supabase SQL Editor in order:

1. `supabase/rag_schema.sql` — enables `vector`, creates `document_chunks`, indexes, RLS policies, and `match_document_chunks` RPC
2. `supabase/chat_schema.sql` — creates `chats` and `messages` with RLS
3. `supabase/code_versions_schema.sql` — creates `code_versions` with RLS
4. `supabase/alerts_schema.sql` — creates `alerts` with admin/user RLS and retry indexes
5. `supabase/usage_limits_schema.sql` — creates `daily_usage` with RLS
6. `supabase/audit_fixes.sql` — hardens `profiles`, `alerts`, and `daily_usage` against REST privilege escalation/tampering, adds `messages.citations`, provider telemetry columns, `is_admin()`, and `get_admin_dashboard_stats()`

To promote a user to admin:

```sql
update public.profiles
set role = 'admin'
where email = 'your-admin@example.com';
```

### 4. Deploy Daily Summary Edge Function & Cron (Optional)

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase secrets set SLACK_WEBHOOK_URL=<your-slack-webhook-url>
npx supabase functions deploy daily-summary
```

Add `project_url` and `secret_key` (service role key) to Supabase Vault and schedule `supabase/daily_summary_cron.sql` in the SQL Editor.

### 5. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000`.

## Quality Checks

```bash
npx tsc --noEmit
npm run lint
npm run build
```

## Key Routes

| Route | Purpose |
| :--- | :--- |
| `/` | DevAssist landing page |
| `/protected` | Workspace Dashboard (User metrics + Admin System Overview for admins) |
| `/documents` | Project CRUD, PDF/Markdown ingestion, and RAG Q&A with citations |
| `/chat` | Streaming AI chat with project RAG, fallback, edit, regenerate, and report |
| `/editor` | Monaco AI code editor, diff review, and saved version history |
| `/alerts` | Filterable alerts log, Slack retry queue, and admin resolution controls |
