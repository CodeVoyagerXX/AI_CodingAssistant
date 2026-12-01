-- DevAssist Security, Schema, and Admin Telemetry Migration
-- Run once in Supabase SQL Editor (idempotent and non-destructive).

-- 1. Recursion-safe Admin check helper
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

-- 2. Harden public.profiles against role privilege escalation
alter table public.profiles enable row level security;

drop policy if exists "Users view own profile or admins view all" on public.profiles;
create policy "Users view own profile or admins view all"
  on public.profiles
  for select
  using (auth.uid() = id or public.is_admin());

create or replace function public.prevent_non_admin_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
       and not public.is_admin() then
      raise exception 'Only administrators can change user roles';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_non_admin_role_change on public.profiles;
create trigger trg_prevent_non_admin_role_change
  before update on public.profiles
  for each row
  execute function public.prevent_non_admin_role_change();

revoke update (role) on public.profiles from anon, authenticated;

-- 3. Harden public.projects RLS (owner-only CRUD)
alter table public.projects enable row level security;

drop policy if exists "Users own projects" on public.projects;
create policy "Users own projects"
  on public.projects
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Persist RAG citations on chat messages
alter table public.messages
  add column if not exists citations jsonb;

-- 5. Harden public.alerts so non-admins cannot mark alerts resolved directly via REST
create or replace function public.prevent_non_admin_alert_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and not public.is_admin() then
    if new.resolved is distinct from old.resolved
       or new.type is distinct from old.type
       or new.severity is distinct from old.severity
       or new.summary is distinct from old.summary
       or new.user_id is distinct from old.user_id then
      raise exception 'Only administrators can resolve or alter alert contents';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_non_admin_alert_mutation on public.alerts;
create trigger trg_prevent_non_admin_alert_mutation
  before update on public.alerts
  for each row
  execute function public.prevent_non_admin_alert_mutation();

-- 6. Extend daily_usage for provider telemetry and prevent client-side token resets
alter table public.daily_usage
  add column if not exists gemini_requests int default 0 not null,
  add column if not exists groq_requests int default 0 not null,
  add column if not exists gemini_failures int default 0 not null,
  add column if not exists groq_failures int default 0 not null;

drop policy if exists "Users manage own daily_usage" on public.daily_usage;
drop policy if exists "Users view own daily_usage" on public.daily_usage;
drop policy if exists "Users insert own daily_usage" on public.daily_usage;
drop policy if exists "Users update own daily_usage" on public.daily_usage;

create policy "Users view own daily_usage"
  on public.daily_usage
  for select
  using (auth.uid() = user_id);

create policy "Users insert own daily_usage"
  on public.daily_usage
  for insert
  with check (auth.uid() = user_id);

create policy "Users update own daily_usage"
  on public.daily_usage
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.prevent_usage_tampering()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and not public.is_admin() then
    if tg_op = 'DELETE' then
      raise exception 'Users cannot delete daily usage records';
    end if;
    if new.tokens_used < old.tokens_used
       or new.request_count < old.request_count
       or new.gemini_requests < old.gemini_requests
       or new.groq_requests < old.groq_requests
       or new.gemini_failures < old.gemini_failures
       or new.groq_failures < old.groq_failures then
      raise exception 'Daily usage counters cannot be decreased';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_usage_tampering on public.daily_usage;
create trigger trg_prevent_usage_tampering
  before update or delete on public.daily_usage
  for each row
  execute function public.prevent_usage_tampering();

-- 7. Aggregate Admin Dashboard telemetry RPC (enforces Admin role)
create or replace function public.get_admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz := now() - interval '24 hours';
  v_total_users bigint;
  v_active_users bigint;
  v_total_projects bigint;
  v_total_documents bigint;
  v_total_chunks bigint;
  v_total_chats bigint;
  v_total_messages bigint;
  v_total_tokens bigint;
  v_total_requests bigint;
  v_gemini_requests bigint;
  v_groq_requests bigint;
  v_gemini_failures bigint;
  v_groq_failures bigint;
  v_feedback_reports bigint;
  v_outage_alerts bigint;
  v_limit_alerts bigint;
  v_unresolved_alerts bigint;
  v_resolved_alerts bigint;
  v_pending_slack bigint;
  v_users jsonb;
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and not public.is_admin() then
    raise exception 'Forbidden: admin access required';
  end if;

  select count(*) into v_total_users from public.profiles;

  select count(distinct active.uid)
  into v_active_users
  from (
    select user_id as uid from public.chats where created_at >= v_since
    union all
    select user_id as uid from public.daily_usage where updated_at >= v_since
  ) active
  where active.uid is not null;

  select count(*) into v_total_projects from public.projects;
  select count(distinct (project_id, document_name)), count(*)
    into v_total_documents, v_total_chunks
  from public.document_chunks;

  select count(*) into v_total_chats from public.chats;
  select count(*) into v_total_messages from public.messages;

  select
    coalesce(sum(tokens_used), 0),
    coalesce(sum(request_count), 0),
    coalesce(sum(gemini_requests), 0),
    coalesce(sum(groq_requests), 0),
    coalesce(sum(gemini_failures), 0),
    coalesce(sum(groq_failures), 0)
  into
    v_total_tokens,
    v_total_requests,
    v_gemini_requests,
    v_groq_requests,
    v_gemini_failures,
    v_groq_failures
  from public.daily_usage;

  select
    count(*) filter (where type = 'feedback'),
    count(*) filter (where type = 'outage'),
    count(*) filter (where type = 'limit'),
    count(*) filter (where not resolved),
    count(*) filter (where resolved),
    count(*) filter (where not slack_sent)
  into
    v_feedback_reports,
    v_outage_alerts,
    v_limit_alerts,
    v_unresolved_alerts,
    v_resolved_alerts,
    v_pending_slack
  from public.alerts;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'role', u.role,
        'createdAt', u.created_at,
        'projectsCount', u.projects_count,
        'chatsCount', u.chats_count,
        'tokensUsedToday', u.tokens_today,
        'requestCountToday', u.requests_today
      )
      order by u.created_at asc
    ),
    '[]'::jsonb
  )
  into v_users
  from (
    select
      pr.id,
      pr.email,
      pr.role,
      pr.created_at,
      (select count(*) from public.projects p where p.user_id = pr.id) as projects_count,
      (select count(*) from public.chats c where c.user_id = pr.id) as chats_count,
      coalesce((select du.tokens_used from public.daily_usage du where du.user_id = pr.id and du.usage_date = (timezone('utc'::text, now())::date)), 0) as tokens_today,
      coalesce((select du.request_count from public.daily_usage du where du.user_id = pr.id and du.usage_date = (timezone('utc'::text, now())::date)), 0) as requests_today
    from public.profiles pr
    limit 100
  ) u;

  return jsonb_build_object(
    'totalUsers', v_total_users,
    'activeUsers24h', v_active_users,
    'totalProjects', v_total_projects,
    'totalDocuments', v_total_documents,
    'totalChunks', v_total_chunks,
    'totalChats', v_total_chats,
    'totalMessages', v_total_messages,
    'totalTokensUsed', v_total_tokens,
    'totalRequests', v_total_requests,
    'geminiRequests', v_gemini_requests,
    'groqRequests', v_groq_requests,
    'geminiFailures', v_gemini_failures,
    'groqFailures', v_groq_failures,
    'feedbackReports', v_feedback_reports,
    'outageAlerts', v_outage_alerts,
    'limitAlerts', v_limit_alerts,
    'unresolvedAlerts', v_unresolved_alerts,
    'resolvedAlerts', v_resolved_alerts,
    'pendingSlackAlerts', v_pending_slack,
    'users', v_users
  );
end;
$$;

grant execute on function public.get_admin_dashboard_stats() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- 8. Fix Supabase security advisor warnings on handle_new_user, match_document_chunks, and duplicate document_chunks policies
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'handle_new_user'
  ) then
    execute 'alter function public.handle_new_user() set search_path = public';
    execute 'revoke all on function public.handle_new_user() from anon, authenticated';
  end if;
end $$;

drop policy if exists "Users can view own project chunks" on public.document_chunks;

alter function public.match_document_chunks(vector, float, int, bigint)
  set search_path = public;

