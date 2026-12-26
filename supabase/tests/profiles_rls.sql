-- Run against a disposable local Supabase database using psql and ON_ERROR_STOP.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b');

set local role anon;
do $$
begin
  begin
    perform * from public.profiles;
    raise exception 'Anonymous profile read was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.private_profile_details;
    raise exception 'Anonymous phone read was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
insert into public.profiles (id, username, display_name)
values ('00000000-0000-4000-8000-00000000000a', 'finora_rls_test_a', 'Test A');
insert into public.private_profile_details (user_id, phone)
values ('00000000-0000-4000-8000-00000000000a', '+910000000001');
update public.profiles set display_name = 'Updated A' where id = auth.uid();
update public.private_profile_details set phone = '+910000000002' where user_id = auth.uid();
do $$
begin
  if not exists (select 1 from public.profiles where display_name = 'Updated A' and finora_id like 'FN-%') or
     not exists (select 1 from public.private_profile_details where phone = '+910000000002') then
    raise exception 'Account A could not save and read its own profile';
  end if;
  begin
    update public.profiles set finora_id = 'FN-OVERRIDE';
    raise exception 'A generated Finora ID was editable';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.profiles (id, username, display_name)
    values ('00000000-0000-4000-8000-00000000000b', 'finora_rls_forged', 'Forged');
    raise exception 'Account A could create a profile for B';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', true);
do $$
begin
  if exists (select 1 from public.profiles) or exists (select 1 from public.private_profile_details) then
    raise exception 'Account B can see account A data';
  end if;
  update public.profiles set display_name = 'Changed by B';
  if found then raise exception 'Account B could update account A'; end if;
  update public.private_profile_details set phone = '+910000000099';
  if found then raise exception 'Account B could update account A phone'; end if;
  begin
    insert into public.private_profile_details (user_id, phone)
    values ('00000000-0000-4000-8000-00000000000a', '+910000000003');
    raise exception 'Account B could write private details for A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.profiles (id, username, display_name)
    values (auth.uid(), 'finora_rls_test_a', 'Duplicate');
    raise exception 'Duplicate usernames were allowed';
  exception when unique_violation then null;
  end;
end $$;
insert into public.profiles (id, username, display_name)
values ('00000000-0000-4000-8000-00000000000b', 'finora_rls_test_b', 'Test B');
do $$
begin
  if (select count(*) from public.profiles) <> 1 or
     not exists (select 1 from public.profiles where username = 'finora_rls_test_b') then
    raise exception 'Account B did not receive an isolated profile';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '', true);
do $$
begin
  if exists (select 1 from public.profiles) or exists (select 1 from public.private_profile_details) then
    raise exception 'An authenticated role without an identity could read profiles';
  end if;
end $$;

reset role;
do $$
begin
  if (select count(distinct finora_id) from public.profiles
      where username in ('finora_rls_test_a', 'finora_rls_test_b')) <> 2 then
    raise exception 'Generated Finora IDs are not distinct';
  end if;
end $$;
rollback;
select 'Profile RLS passed for anon and two authenticated identities' as result;
