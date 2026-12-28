begin;
insert into auth.users(id,email_confirmed_at) values
 ('00000000-0000-4000-8000-000000000031',now()),('00000000-0000-4000-8000-000000000032',now()),
 ('00000000-0000-4000-8000-000000000033',now());
insert into public.profiles(id,username,display_name,finora_id)
select id,'signal_fixture_'||right(id::text,1),'Signal '||right(id::text,1),'SIG-'||right(id::text,1)
from auth.users where id in ('00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000033');

set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000031';
select set_config('signal.group',public.create_finora_group('{"name":"Signals","kind":"group","emoji":"S","color":"#654321"}')::text,true);
select set_config('signal.invite',public.create_finora_group_link(current_setting('signal.group')::uuid),true);
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000032';
select public.respond_finora_group_invitation('accepted',invite_code=>current_setting('signal.invite'));
select set_config('signal.member',(select id::text from public.group_members where user_id=auth.uid()),true);

set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000031';
select set_config('signal.expense',public.save_finora_shared_expense(repeat('f',64),
 '{"amount":101,"title":"Signal test","category":"Other","spent_on":"2026-12-27","split_method":"equal"}',
 '[{"finora_id":"SIG-1","amount":101}]','SIG-1',current_setting('signal.group')::uuid)::text,true);
do $$ begin
  if (select count(*) from public.collaboration_signals) <> 1 then raise exception 'Signal RLS leaked another account'; end if;
  begin
    update public.collaboration_signals set version=99;
    raise exception 'Client wrote a signal';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000033';
do $$ begin
  if exists(select from public.collaboration_signals) then raise exception 'Outsider saw a group signal'; end if;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000032';
do $$ begin
  if (select version from public.collaboration_signals) <> 1 then raise exception 'Group viewer did not get a signal'; end if;
end $$;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000031';
select public.manage_finora_group_member(current_setting('signal.group')::uuid,'remove',current_setting('signal.member')::uuid);
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000032';
do $$ begin
  if (select version from public.collaboration_signals) <> 2 then raise exception 'Removal did not refresh the former member'; end if;
  begin
    perform public.get_finora_shared_expense(current_setting('signal.expense')::uuid);
    raise exception 'A former member retained expense access';
  exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  begin
    perform * from public.collaboration_signals;
    raise exception 'Anonymous signal read succeeded';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'Realtime signal audience, removal and RLS passed' as result;
