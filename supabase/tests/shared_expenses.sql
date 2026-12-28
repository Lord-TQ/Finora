begin;
insert into auth.users(id,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000021',now()),('00000000-0000-4000-8000-000000000022',now()),
 ('00000000-0000-4000-8000-000000000023',now());
insert into public.profiles(id,username,display_name,finora_id)
select id,'expense_fixture_'||right(id::text,1),'Expense '||right(id::text,1),'FN-'||right(id::text,1)
from auth.users where id in ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000023');
insert into public.friendships(user_a,user_b) values ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000022');

set local role anon;
do $$ begin
  begin
    perform public.list_finora_shared_expenses();
    raise exception 'Anonymous access succeeded';
  exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000021';
select set_config('audit.details','{"title":"Dinner","category":"Food & drinks","spent_on":"2026-12-27","amount":90001,"split_method":"equal"}',true);
select set_config('audit.shares','[{"finora_id":"FN-1","amount":45001},{"finora_id":"FN-2","amount":45000}]',true);
select set_config('audit.expense',public.save_finora_shared_expense(repeat('a',64),current_setting('audit.details')::jsonb,current_setting('audit.shares')::jsonb,'FN-1')::text,true);
do $$
declare e uuid := current_setting('audit.expense')::uuid;
begin
  if public.save_finora_shared_expense(repeat('a',64),current_setting('audit.details')::jsonb,current_setting('audit.shares')::jsonb,'FN-1') <> e
    or public.finora_shared_expense_publication(repeat('a',64)) <> e then raise exception 'Duplicate publishing or missing reference'; end if;
  begin
    perform public.save_finora_shared_expense(repeat('b',64),current_setting('audit.details')::jsonb,
      '[{"finora_id":"FN-1","amount":45000},{"finora_id":"FN-2","amount":45001}]','FN-1');
    raise exception 'Invalid remainders accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.save_finora_shared_expense(repeat('b',64),current_setting('audit.details')::jsonb || '{"note":"PRIVATE"}',current_setting('audit.shares')::jsonb,'FN-1');
    raise exception 'Private note accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.save_finora_shared_expense(repeat('b',64),current_setting('audit.details')::jsonb,
      '[{"finora_id":"FN-1","amount":45001},{"finora_id":"FN-3","amount":45000}]','FN-1');
    raise exception 'Unrelated account accepted';
  exception when insufficient_privilege then null; end;
  begin
    update public.shared_expense_splits set amount=0;
    raise exception 'Direct write bypassed invariants';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000023';
do $$ begin
  if exists (select from public.list_finora_shared_expenses()) then raise exception 'Expense visible to unrelated user'; end if;
  begin
    perform public.get_finora_shared_expense(current_setting('audit.expense')::uuid);
    raise exception 'Unrelated user opened details';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000022';
do $$
declare e uuid := current_setting('audit.expense')::uuid;
begin
  if (select count(*) from public.finora_shared_expense_notifications()) <> 1 or
    public.finora_shared_expense_publication(repeat('a',64)) is not null then raise exception 'Notification or source privacy failed'; end if;
  perform public.respond_finora_shared_expense(e,1,'acknowledge');
  perform public.respond_finora_shared_expense(e,1,'acknowledge');
  if jsonb_array_length(public.get_finora_shared_expense(e)->'history') <> 2 or
    exists (select from public.finora_shared_expense_notifications()) then raise exception 'Acknowledgement failed or duplicated'; end if;
  begin
    perform public.respond_finora_shared_expense(e,1,'cancel');
    raise exception 'Recipient cancelled another expense';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000021';
do $$
declare e uuid := current_setting('audit.expense')::uuid;
        gid uuid;
        other_expense uuid;
begin
  perform public.save_finora_shared_expense(repeat('c',64),current_setting('audit.details')::jsonb || '{"title":"Edited dinner"}',current_setting('audit.shares')::jsonb,'FN-1',null,e,1);
  begin
    perform public.save_finora_shared_expense(repeat('d',64),current_setting('audit.details')::jsonb,current_setting('audit.shares')::jsonb,'FN-1',null,e,1);
    raise exception 'Stale edit succeeded';
  exception when serialization_failure then null; end;
  perform public.respond_finora_shared_expense(e,2,'cancel');
  if (public.get_finora_shared_expense(e)->>'cancelled') <> 'true' then raise exception 'Cancellation failed'; end if;
  gid := public.create_finora_group('{"kind":"trip","name":"Trip","emoji":"T","color":"#123456","start_date":"2026-12-27","end_date":"2026-12-29"}');
  other_expense := public.save_finora_shared_expense(repeat('e',64),current_setting('audit.details')::jsonb,
    '[{"finora_id":"FN-1","amount":90001}]','FN-1',gid);
  if (select count(*) from public.list_finora_shared_expenses(gid)) <> 1 then raise exception 'Trip expense missing'; end if;
  perform set_config('audit.trip',gid::text,true);
  perform set_config('audit.trip_expense',other_expense::text,true);
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000022';
do $$ begin
  begin
    perform public.get_finora_shared_expense(current_setting('audit.trip_expense')::uuid);
    raise exception 'Friendship granted trip access';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'Shared expense permissions, paise, notices and idempotency passed' as result;
