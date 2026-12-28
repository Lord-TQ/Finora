begin;
do $$
declare missing text;
begin
  select string_agg(c.relname,', ') into missing from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and not c.relrowsecurity;
  if missing is not null then raise exception 'Tables without RLS: %',missing; end if;
  select string_agg(c.relname,', ') into missing from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE');
  if missing is not null then raise exception 'Anonymous table privileges: %',missing; end if;
  select string_agg(c.relname,', ') into missing from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE');
  if missing is not null then raise exception 'Direct mutation privileges: %',missing; end if;
  select string_agg(p.proname,', ') into missing from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','finora_social','finora_groups','finora_expenses') and p.prosecdef
    and (has_function_privilege('anon',p.oid,'EXECUTE') or not coalesce(p.proconfig @> array['search_path=""'],false));
  if missing is not null then raise exception 'Unsafe security-definer permissions or search paths: %',missing; end if;
end $$;

insert into auth.users(id,email_confirmed_at) values ('00000000-0000-4000-8000-000000000071',now()),('00000000-0000-4000-8000-000000000072',now());
insert into public.profiles(id,username,display_name,finora_id) values
 ('00000000-0000-4000-8000-000000000071','retired_fixture','Retired','DELETE-1'),
 ('00000000-0000-4000-8000-000000000072','remaining_fixture','Remaining','DELETE-2');
insert into public.friendships(user_a,user_b) values ('00000000-0000-4000-8000-000000000071','00000000-0000-4000-8000-000000000072');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000071';
select public.save_finora_shared_expense(repeat('f',64),'{"amount":201,"title":"Shared fixture","category":"Other","spent_on":"2026-12-27","split_method":"equal"}',
  '[{"finora_id":"DELETE-1","amount":101},{"finora_id":"DELETE-2","amount":100}]','DELETE-1');
reset role;
delete from auth.users where id='00000000-0000-4000-8000-000000000071';
set local role authenticated;
do $$ begin
  begin
    perform * from public.list_finora_shared_expenses();
    raise exception 'Deleted account retained expense authorization';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000072';
do $$ begin
  if (select (row->>'amount')::bigint from public.finora_shared_balances() row) is distinct from -100
    or (select (row->>'payable')::boolean from public.finora_shared_balances() row) is distinct from false then
    raise exception 'Deleted account erased historical balances or remained payable';
  end if;
end $$;
rollback;
select 'RLS, grants, pinned function paths, and deleted-account financial history passed' as result;
