-- Ghareeb Khana Supabase Schema & Storage Setup
-- Run via `supabase db push` or paste into the Supabase Dashboard SQL Editor.

create table if not exists public.mess_workspaces (
  id text primary key default 'default',
  flat_name text not null default 'Ghareeb Khana',
  currency text not null default 'Rs.',
  monthly_budget_limit numeric(12, 2) not null default 15000 check (monthly_budget_limit >= 0),
  rota_start_date text not null,
  flatmates jsonb not null default '[]'::jsonb,
  weekly_menu jsonb not null default '[]'::jsonb,
  cook_overrides jsonb not null default '{}'::jsonb,
  reminder_config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mess_expenses (
  id text primary key,
  workspace_id text not null default 'default' references public.mess_workspaces(id) on delete cascade,
  expense_date text not null,
  amount numeric(12, 2) not null check (amount > 0 and amount <= 1000000),
  paid_by_id text not null,
  description text not null,
  category text not null,
  split_between_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_mess_expenses_workspace_date
  on public.mess_expenses (workspace_id, expense_date desc, created_at desc);

create table if not exists public.mess_reminder_logs (
  id text primary key,
  workspace_id text not null default 'default' references public.mess_workspaces(id) on delete cascade,
  log_date text not null,
  sent_at timestamptz not null default now(),
  cook_name text not null,
  recipient_phone text,
  slot text,
  message text not null,
  channel text not null,
  delivery_status text,
  status_detail text
);

create index if not exists idx_mess_reminder_logs_workspace_sent
  on public.mess_reminder_logs (workspace_id, sent_at desc);

create table if not exists public.mess_chat_messages (
  id text primary key,
  workspace_id text not null default 'default' references public.mess_workspaces(id) on delete cascade,
  role text not null check (role in ('user', 'model')),
  assistant_role text,
  text text not null,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security across all application tables.
-- Server routes authenticate using SUPABASE_SERVICE_ROLE_KEY.
alter table public.mess_workspaces enable row level security;
alter table public.mess_expenses enable row level security;
alter table public.mess_reminder_logs enable row level security;
alter table public.mess_chat_messages enable row level security;

-- Storage bucket for uploaded dish photos (public read, server-side upload).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'dish-images',
  'dish-images',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists "Public read dish images" on storage.objects;
create policy "Public read dish images"
  on storage.objects
  for select
  using (bucket_id = 'dish-images');
