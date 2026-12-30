export const SUPABASE_SETUP_SQL = `-- Run in Supabase SQL Editor to create or upgrade all required tables & policies.

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password text not null,
  avatar_url text,
  theme_preference text not null default 'dark',
  is_online boolean not null default false,
  is_admin boolean not null default false,
  is_blocked boolean not null default false,
  created_at timestamptz not null default now()
);

-- Safe migrations if app_users already exists:
alter table public.app_users add column if not exists password text;
alter table public.app_users add column if not exists is_online boolean not null default false;
alter table public.app_users add column if not exists is_admin boolean not null default false;
alter table public.app_users add column if not exists is_blocked boolean not null default false;
alter table public.app_users add column if not exists created_at timestamptz not null default now();

create table if not exists public.app_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  file_url text,
  file_name text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.system_settings (
  id integer primary key default 1 check (id = 1),
  allow_login boolean not null default true,
  allow_register boolean not null default true
);

insert into public.system_settings (id, allow_login, allow_register)
values (1, true, true)
on conflict (id) do nothing;

-- RLS policies for server-side proxy access
alter table public.app_users enable row level security;
alter table public.app_items enable row level security;
alter table public.system_settings enable row level security;

create policy "Proxy read app_users" on public.app_users for select using (true);
create policy "Proxy insert app_users" on public.app_users for insert with check (true);
create policy "Proxy update app_users" on public.app_users for update using (true);
create policy "Proxy delete app_users" on public.app_users for delete using (true);

create policy "Proxy read app_items" on public.app_items for select using (true);
create policy "Proxy insert app_items" on public.app_items for insert with check (true);
create policy "Proxy update app_items" on public.app_items for update using (true);
create policy "Proxy delete app_items" on public.app_items for delete using (true);

create policy "Proxy read system_settings" on public.system_settings for select using (true);
create policy "Proxy insert system_settings" on public.system_settings for insert with check (true);
create policy "Proxy update system_settings" on public.system_settings for update using (true);

-- Storage bucket 'app-files' (create in Storage UI, then add policies)
create policy "Proxy read app-files" on storage.objects for select using (bucket_id = 'app-files');
create policy "Proxy upload app-files" on storage.objects for insert with check (bucket_id = 'app-files');
create policy "Proxy delete app-files" on storage.objects for delete using (bucket_id = 'app-files');`;
