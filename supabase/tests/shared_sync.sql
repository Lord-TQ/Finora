begin;
insert into auth.users(id,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000061',now()),('00000000-0000-4000-8000-000000000062',now());
insert into public.profiles(id,username,display_name,finora_id)
select id,'sync_fixture_'||right(id::text,1),'Sync '||right(id::text,1),'SYNC-'||right(id::text,1)
from auth.users where id in ('00000000-0000-4000-8000-000000000061','00000000-0000-4000-8000-000000000062');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000061';
select set_config('synctest.group',public.create_finora_group('{"kind":"group","name":"Sync","emoji":"S","color":"#182329"}')::text,true);
select set_config('synctest.payload',jsonb_build_object('details','{"title":"Dinner","category":"Food & drinks","amount":123,"split_method":"equal","spent_on":"2026-12-27"}'::jsonb,
 'shares','[{"finora_id":"SYNC-1","amount":123}]'::jsonb,'group_key',current_setting('synctest.group'),'payer_code','SYNC-1')::text,true);
select set_config('synctest.expense',public.apply_finora_shared_operation(repeat('a',64),'save_finora_shared_expense',current_setting('synctest.payload')::jsonb)::text,true);
do $$ begin
  if public.apply_finora_shared_operation(repeat('a',64),'save_finora_shared_expense',current_setting('synctest.payload')::jsonb)
    is distinct from current_setting('synctest.expense')::uuid then raise exception 'Replayed mutation duplicated an expense'; end if;
  begin
    perform public.apply_finora_shared_operation(repeat('a',64),'save_finora_shared_expense',current_setting('synctest.payload')::jsonb||'{"payer_code":"SYNC-2"}');
    raise exception 'Reused operation ID with changed payload';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.apply_finora_shared_operation(repeat('b',64),'save_finora_shared_expense',current_setting('synctest.payload')::jsonb||'{"private_ledger":[]}');
    raise exception 'Sync accepted unapproved fields';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.apply_finora_shared_operation(repeat('c',64),'respond_finora_payment_request','{"action":"initiated"}');
    raise exception 'Initiation could be replayed offline';
  exception when invalid_parameter_value then null; end;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000062';
do $$ begin
  begin
    perform public.apply_finora_shared_operation(repeat('a',64),'save_finora_shared_expense',current_setting('synctest.payload')::jsonb);
    raise exception 'Another account replayed the receipt or reached a group';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'Scoped operation receipts, replay and allowlist passed' as result;
