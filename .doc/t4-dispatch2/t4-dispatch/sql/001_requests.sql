create table if not exists requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id text,
  query text not null,
  status text not null default 'received',  -- received | completed | failed
  route text,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists requests_user_created on requests (user_id, created_at desc);

-- The service connects with a privileged role and always filters by user_id.
-- RLS protects any direct client access via Supabase.
alter table requests enable row level security;
create policy "own requests" on requests for select using (auth.uid() = user_id);
