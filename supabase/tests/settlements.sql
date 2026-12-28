begin;
insert into auth.users(id,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000041',now()),('00000000-0000-4000-8000-000000000042',now()),
 ('00000000-0000-4000-8000-000000000043',now());
insert into public.profiles(id,username,display_name,finora_id)
select id,'settlement_fixture_'||right(id::text,1),'Settlement '||right(id::text,1),'SET-'||right(id::text,1)
from auth.users where id in ('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000042','00000000-0000-4000-8000-000000000043');
insert into public.friendships(user_a,user_b) values ('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000042');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000041';
select set_config('settlement.details','{"amount":90000,"title":"Dinner","category":"Food & drinks","spent_on":"2026-12-27","split_method":"equal"}',true);
select set_config('settlement.shares','[{"finora_id":"SET-1","amount":45000},{"finora_id":"SET-2","amount":45000}]',true);
select public.save_finora_shared_expense(repeat('a',64),current_setting('settlement.details')::jsonb,current_setting('settlement.shares')::jsonb,'SET-1');
select set_config('settlement.group',public.create_finora_group('{"kind":"group","name":"Dinner Group","emoji":"G","color":"#345678"}')::text,true);
select set_config('settlement.invite',public.create_finora_group_link(current_setting('settlement.group')::uuid),true);
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000042';
select public.respond_finora_group_invitation('accepted',invite_code=>current_setting('settlement.invite'));
select set_config('settlement.member',(select id::text from public.group_members where user_id=auth.uid()),true);
select set_config('settlement.payment',public.create_finora_settlement(repeat('b',64),'00000000-0000-4000-8000-000000000041',20000)::text,true);
do $$ begin
  if public.create_finora_settlement(repeat('b',64),'00000000-0000-4000-8000-000000000041',20000) is distinct from current_setting('settlement.payment')::uuid then
    raise exception 'Payment replay duplicated the record';
  end if;
  if (select (row->>'amount')::bigint from public.finora_shared_balances() row) is distinct from -45000 then raise exception 'Pending payment affected balance'; end if;
  begin
    perform public.respond_finora_settlement(current_setting('settlement.payment')::uuid,'confirmed');
    raise exception 'Sender could confirm their own payment';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000041';
select public.respond_finora_settlement(current_setting('settlement.payment')::uuid,'confirmed');
select public.respond_finora_settlement(current_setting('settlement.payment')::uuid,'confirmed');
do $$ begin
  if (select (row->>'amount')::bigint from public.finora_shared_balances() row) is distinct from 25000 then raise exception 'Payment was counted incorrectly'; end if;
  if (select (row->>'delta')::bigint from public.finora_balance_breakdown('00000000-0000-4000-8000-000000000042') row) is distinct from 45000 then
    raise exception 'Pair breakdown is wrong';
  end if;
end $$;
select public.save_finora_shared_expense(repeat('c',64),current_setting('settlement.details')::jsonb,current_setting('settlement.shares')::jsonb,'SET-1',current_setting('settlement.group')::uuid);
do $$ begin
  if (select sum((row->>'amount')::bigint) from public.finora_shared_balances(current_setting('settlement.group')::uuid) row) is distinct from 0 then raise exception 'Group balance not conserved'; end if;
  begin
    perform public.manage_finora_group_member(current_setting('settlement.group')::uuid,'remove',current_setting('settlement.member')::uuid);
    raise exception 'Removed a member with outstanding obligations';
  exception when object_not_in_prerequisite_state then null; end;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000042';
select set_config('settlement.group_payment',public.create_finora_settlement(repeat('d',64),'00000000-0000-4000-8000-000000000041',45000,current_setting('settlement.group')::uuid)::text,true);
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000041';
select public.respond_finora_settlement(current_setting('settlement.group_payment')::uuid,'confirmed');
select public.manage_finora_group_member(current_setting('settlement.group')::uuid,'remove',current_setting('settlement.member')::uuid);
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000042';
do $$ begin
  if (select count(*) from public.finora_my_past_group_payments())<>1 then raise exception 'Former member lost their own payment history'; end if;
  begin
    perform * from public.finora_shared_balances(current_setting('settlement.group')::uuid);
    raise exception 'Former member retained current group balances';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000043';
do $$ begin
  if exists(select from public.finora_settlement_history()) or exists(select from public.finora_my_past_group_payments()) then raise exception 'Outsider can see payment history'; end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform * from public.finora_shared_balances();
    raise exception 'Anonymous access succeeded';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'Shared balances, partial payments, history and membership constraints passed' as result;
