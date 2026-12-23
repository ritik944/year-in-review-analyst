-- Proves that row-level security keeps one user's saved year from another.
-- Run the whole file in the Supabase SQL editor after 001_vaults.sql. It stops with an error at the first
-- failed check; "vaults RLS checks passed" means all held. Everything is rolled back: nothing is left behind.

begin;

insert into auth.users (id, aud, role, email)
values
  ('00000000-0000-4000-8000-00000000000a', 'authenticated', 'authenticated', 'rls-a@example.invalid'),
  ('00000000-0000-4000-8000-00000000000b', 'authenticated', 'authenticated', 'rls-b@example.invalid'),
  ('00000000-0000-4000-8000-00000000000c', 'authenticated', 'authenticated', 'rls-c@example.invalid');

do $$
begin
  assert (select relrowsecurity and relforcerowsecurity from pg_catalog.pg_class where oid = 'public.vaults'::regclass),
    'row-level security is not both enabled and forced';
  assert not has_table_privilege('anon', 'public.vaults', 'select, insert, update, delete, truncate, references, trigger'),
    'anon has rights on the table';
end $$;

-- Act as the first user and save a row.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';

insert into public.vaults
  (user_id, version, iterations, pass_salt, pass_iv, pass_key, recovery_salt, recovery_iv, recovery_key, data_iv, ciphertext)
values
  ('00000000-0000-4000-8000-00000000000a', 1, 600000, repeat('A', 24), repeat('A', 16), repeat('A', 64),
   repeat('A', 24), repeat('A', 16), repeat('A', 64), repeat('A', 16), 'original');

do $$
begin
  assert (select count(*) from public.vaults) = 1, 'the owner does not see exactly their own row';

  begin
    update public.vaults set user_id = '00000000-0000-4000-8000-00000000000c';
    raise exception 'a user can hand their row to someone else';
  exception
    when insufficient_privilege then null;
  end;
end $$;

-- Act as the second user.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}';

do $$
declare
  changed integer;
begin
  assert (select count(*) from public.vaults) = 0, 'a second user can read the row';

  update public.vaults set ciphertext = 'changed';
  get diagnostics changed = row_count;
  assert changed = 0, 'a second user can change the row';

  delete from public.vaults;
  get diagnostics changed = row_count;
  assert changed = 0, 'a second user can delete the row';

  -- A new row for someone who has none, then writing over the first user's row.
  begin
    insert into public.vaults
      (user_id, version, iterations, pass_salt, pass_iv, pass_key, recovery_salt, recovery_iv, recovery_key, data_iv, ciphertext)
    values
      ('00000000-0000-4000-8000-00000000000c', 1, 600000, repeat('B', 24), repeat('B', 16), repeat('B', 64),
       repeat('B', 24), repeat('B', 16), repeat('B', 64), repeat('B', 16), 'forged');
    raise exception 'a user can insert a row for someone else';
  exception
    when insufficient_privilege then null;
  end;

  begin
    insert into public.vaults
      (user_id, version, iterations, pass_salt, pass_iv, pass_key, recovery_salt, recovery_iv, recovery_key, data_iv, ciphertext)
    values
      ('00000000-0000-4000-8000-00000000000a', 1, 600000, repeat('B', 24), repeat('B', 16), repeat('B', 64),
       repeat('B', 24), repeat('B', 16), repeat('B', 64), repeat('B', 16), 'forged')
    on conflict (user_id) do update set ciphertext = 'forged';
    raise exception 'a second user can write a row for the first';
  exception
    when insufficient_privilege then null;
  end;
end $$;

-- Without signing in there are no rights at all.
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
begin
  begin
    perform 1 from public.vaults;
    raise exception 'anon can read the table';
  exception
    when insufficient_privilege then null;
  end;
end $$;

-- The first user's row is untouched.
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}';

do $$
begin
  assert (select ciphertext from public.vaults) = 'original', 'the row was changed';
end $$;

reset role;
select 'vaults RLS checks passed' as result;

rollback;
