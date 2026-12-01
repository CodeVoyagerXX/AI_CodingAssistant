-- Read-only public share links for chats. Run after chat_schema.sql and
-- audit_fixes.sql. Idempotent: safe to re-run.
--
-- The share id (a random UUID, 122 bits) is the secret in the link. Revoking
-- sets revoked_at; the link then stops working immediately. Anonymous viewers
-- never read chats/messages directly: they call get_shared_chat(), which only
-- returns a chat that has an active share, and only the fields safe to show
-- (no user id, no custom instructions, no system messages).

create table if not exists public.chat_shares (
  id uuid primary key default gen_random_uuid(),
  chat_id bigint references public.chats(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- At most one active link per chat
create unique index if not exists chat_shares_one_active_per_chat
  on public.chat_shares (chat_id)
  where revoked_at is null;

alter table public.chat_shares enable row level security;

drop policy if exists "Users manage shares of own chats" on public.chat_shares;
create policy "Users manage shares of own chats"
  on public.chat_shares
  for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.chats c
      where c.id = chat_shares.chat_id
        and c.user_id = auth.uid()
    )
  );

-- Public read of a shared chat. SECURITY DEFINER bypasses RLS, so this
-- function is the only door, and it checks the share is active.
create or replace function public.get_shared_chat(p_share_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'title', c.title,
    'created_at', c.created_at,
    'shared_at', s.created_at,
    'messages', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'role', m.role,
            'content', m.content,
            'citations', m.citations,
            'created_at', m.created_at
          )
          order by m.created_at asc, m.id asc
        )
        from public.messages m
        where m.chat_id = c.id
          and m.role in ('user', 'assistant')
      ),
      '[]'::jsonb
    )
  )
  from public.chat_shares s
  join public.chats c on c.id = s.chat_id
  where s.id = p_share_id
    and s.revoked_at is null;
$$;

revoke all on function public.get_shared_chat(uuid) from public;
grant execute on function public.get_shared_chat(uuid) to anon, authenticated;
