-- One encrypted saved year per user. The browser encrypts before upload (public/js/vault.js), so this table
-- holds only ciphertext, salts, IVs, wrapped keys, a format version and timestamps.
-- Run once in the Supabase SQL editor, then check it with supabase/tests/vaults_rls.sql.

begin;

create table public.vaults (
  user_id uuid primary key references auth.users (id) on delete cascade,
  version smallint not null check (version = 1),
  iterations integer not null check (iterations between 600000 and 2000000),
  -- base64 text; the lengths are exact: 16-byte salts, 12-byte IVs, 32-byte keys plus a 16-byte tag
  pass_salt text not null check (char_length(pass_salt) = 24),
  pass_iv text not null check (char_length(pass_iv) = 16),
  pass_key text not null check (char_length(pass_key) = 64),
  recovery_salt text not null check (char_length(recovery_salt) = 24),
  recovery_iv text not null check (char_length(recovery_iv) = 16),
  recovery_key text not null check (char_length(recovery_key) = 64),
  data_iv text not null check (char_length(data_iv) = 16),
  -- up to 4 MiB of plain text, plus the tag, as base64
  ciphertext text not null check (char_length(ciphertext) <= 5600000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The server's clock sets the dates. The app compares updated_at to notice a newer copy.
create function public.vaults_stamp() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := pg_catalog.clock_timestamp();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;

create trigger vaults_stamp before insert or update on public.vaults
  for each row execute function public.vaults_stamp();

alter table public.vaults enable row level security;
alter table public.vaults force row level security;

revoke all on table public.vaults from public, anon, authenticated;
grant select, insert, update, delete on table public.vaults to authenticated;

create policy vaults_select on public.vaults for select to authenticated
  using ((select auth.uid()) = user_id);
create policy vaults_insert on public.vaults for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy vaults_update on public.vaults for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy vaults_delete on public.vaults for delete to authenticated
  using ((select auth.uid()) = user_id);

commit;
