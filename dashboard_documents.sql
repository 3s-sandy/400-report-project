create table if not exists public.dashboard_admins (
  email text primary key,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.dashboard_documents (
  slug text primary key,
  title text not null,
  payload jsonb not null default '{}'::jsonb,
  published_by text,
  published_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.dashboard_documents add column if not exists published_by text;
alter table public.dashboard_documents add column if not exists published_at timestamptz not null default timezone('utc', now());

create table if not exists public.dashboard_drafts (
  slug text primary key,
  title text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_by text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create or replace function public.set_dashboard_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists trg_dashboard_documents_updated_at on public.dashboard_documents;
create trigger trg_dashboard_documents_updated_at
before update on public.dashboard_documents
for each row
execute function public.set_dashboard_updated_at();

drop trigger if exists trg_dashboard_drafts_updated_at on public.dashboard_drafts;
create trigger trg_dashboard_drafts_updated_at
before update on public.dashboard_drafts
for each row
execute function public.set_dashboard_updated_at();

create or replace function public.is_dashboard_admin()
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.dashboard_admins
    where lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
      and is_active = true
  );
$$;

alter table public.dashboard_admins enable row level security;
alter table public.dashboard_documents enable row level security;
alter table public.dashboard_drafts enable row level security;

drop policy if exists dashboard_documents_select_public on public.dashboard_documents;
create policy dashboard_documents_select_public
on public.dashboard_documents
for select
to anon, authenticated
using (true);

drop policy if exists dashboard_documents_admin_write on public.dashboard_documents;
create policy dashboard_documents_admin_write
on public.dashboard_documents
for all
to authenticated
using (public.is_dashboard_admin())
with check (public.is_dashboard_admin());

drop policy if exists dashboard_drafts_admin_select on public.dashboard_drafts;
create policy dashboard_drafts_admin_select
on public.dashboard_drafts
for select
to authenticated
using (public.is_dashboard_admin());

drop policy if exists dashboard_drafts_admin_write on public.dashboard_drafts;
create policy dashboard_drafts_admin_write
on public.dashboard_drafts
for all
to authenticated
using (public.is_dashboard_admin())
with check (public.is_dashboard_admin());

drop policy if exists dashboard_admins_self_select on public.dashboard_admins;
create policy dashboard_admins_self_select
on public.dashboard_admins
for select
to authenticated
using (lower(email) = lower(coalesce(auth.jwt()->>'email', '')));
