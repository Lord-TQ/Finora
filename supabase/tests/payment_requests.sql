begin;
insert into auth.users(id,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000051',now()),('00000000-0000-4000-8000-000000000052',now()),
 ('00000000-0000-4000-8000-000000000053',now());
insert into public.profiles(id,username,display_name,finora_id)
select id,'request_fixture_'||right(id::text,1),'Pay '||right(id::text,1),'PAY-'||right(id::text,1)
from auth.users where id in ('00000000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000052','00000000-0000-4000-8000-000000000053');
insert into public.friendships(user_a,user_b) values ('00000000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000052');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000051';
select public.save_finora_shared_expense(repeat('a',64),'{"amount":90000,"title":"Dinner","category":"Food & drinks","spent_on":"2026-12-27","split_method":"equal"}',
  '[{"finora_id":"PAY-1","amount":45000},{"finora_id":"PAY-2","amount":45000}]','PAY-1');
select set_config('payment.request',public.create_finora_payment_request(repeat('a',64),'00000000-0000-4000-8000-000000000052',20000,'Dinner',null,'payee@bank')::text,true);
do $$ begin
  if public.create_finora_payment_request(repeat('a',64),'00000000-0000-4000-8000-000000000052',20000,'Dinner',null,'payee@bank')
    is distinct from current_setting('payment.request')::uuid then raise exception 'Request replay duplicated the record'; end if;
  begin
    perform public.respond_finora_payment_request(current_setting('payment.request')::uuid,'accepted');
    raise exception 'Requester accepted their own request';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000053';
do $$ begin
  if exists(select from public.finora_payment_requests()) then raise exception 'A third account saw a payment request'; end if;
  begin
    perform public.respond_finora_payment_request(current_setting('payment.request')::uuid,'accepted');
    raise exception 'Outsider accepted payment request';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000052';
select public.respond_finora_payment_request(current_setting('payment.request')::uuid,'accepted');
select public.respond_finora_payment_request(current_setting('payment.request')::uuid,'initiated');
do $$ begin
  if (select item->>'state' from public.finora_payment_requests() item) is distinct from 'initiated'
    or (select item->>'upi' from public.finora_payment_requests() item) is distinct from 'payee@bank'
    or exists(select from public.finora_settlement_history()) then raise exception 'UPI handoff recorded a transfer'; end if;
end $$;
select public.respond_finora_payment_request(current_setting('payment.request')::uuid,'report');
select public.respond_finora_payment_request(current_setting('payment.request')::uuid,'report');
do $$ begin
  if (select item->>'state' from public.finora_payment_requests() item) is distinct from 'awaiting_confirmation'
    or (select count(*) from public.finora_settlement_history())<>1
    or (select (item->>'amount')::bigint from public.finora_shared_balances() item) is distinct from -45000 then
    raise exception 'Self-report changed a balance or duplicated the transfer';
  end if;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000051';
select public.respond_finora_payment_request(current_setting('payment.request')::uuid,'disputed');
select public.respond_finora_payment_request(current_setting('payment.request')::uuid,'confirmed');
select public.respond_finora_payment_request(current_setting('payment.request')::uuid,'confirmed');
do $$ begin
  if (select item->>'state' from public.finora_payment_requests() item) is distinct from 'confirmed'
    or (select (item->>'amount')::bigint from public.finora_shared_balances() item) is distinct from 25000 then
    raise exception 'Confirmed request did not settle exactly once'; end if;
end $$;
set local role anon;
do $$ begin
  begin
    perform * from public.finora_payment_requests();
    raise exception 'Anonymous request read';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'Payment request privacy, handoff, dispute and exactly-once confirmation passed' as result;
