-- Synthetic only. Run against a disposable database with all migrations applied.
begin;
create temp table perf_accounts (n integer primary key, id uuid not null);
insert into perf_accounts select n,gen_random_uuid() from generate_series(0,320) n;
insert into auth.users(id,email_confirmed_at) select id,now() from perf_accounts;
insert into public.profiles(id,username,display_name,finora_id)
  select id,'perf_friend_'||n,'Test friend '||n,'FN-'||upper(replace(id::text,'-','')) from perf_accounts;
insert into public.friendships(user_a,user_b)
  select least(root.id,peer.id),greatest(root.id,peer.id) from perf_accounts root cross join perf_accounts peer where root.n=0 and peer.n>0;

create temp table perf_groups (n integer primary key, id uuid not null);
insert into perf_groups select n,gen_random_uuid() from generate_series(1,24) n;
insert into public.groups(id,kind,name,emoji,color,created_by)
  select g.id,'group','Test group '||g.n,'G','#123456',root.id from perf_groups g cross join perf_accounts root where root.n=0;
insert into public.group_members(group_id,user_id,role)
  select g.id,case when peer.n=0 then root.id else peer.id end,case when peer.n=0 then 'owner' else 'member' end
  from perf_groups g cross join perf_accounts root cross join perf_accounts peer where root.n=0 and peer.n<=5;

create temp table perf_expenses(n integer primary key,id uuid not null,group_id uuid,payer uuid not null,peer uuid not null);
insert into perf_expenses
  select series.i,gen_random_uuid(),case when series.i>4500 then g.id else null end, root.id,peer.id
  from generate_series(1,6000) as series(i) join perf_groups g on g.n=1+(series.i%24) cross join perf_accounts root
    join perf_accounts peer on peer.n=1+(series.i%case when series.i>4500 then 5 else 320 end) where root.n=0;
insert into public.shared_expenses(id,group_id,author_id,payer_id,title,category,spent_on,amount,split_method,created_at)
  select id,group_id,payer,payer,'Synthetic '||n,'Other',date '2026-12-27',400,'equal',now()-n*interval '1 minute' from perf_expenses;
insert into public.expense_participants(expense_id,user_id)
  select id,payer from perf_expenses union all select id,peer from perf_expenses;
insert into public.shared_expense_splits(participant_id,amount)
  select p.id,200 from public.expense_participants p join perf_expenses e on e.id=p.expense_id;
insert into public.shared_expense_notifications(expense_id,recipient_id,revision)
  select id,peer,1 from perf_expenses union all select id,payer,1 from perf_expenses;
insert into public.shared_expense_events(expense_id,actor_id,revision,kind)
  select id,payer,1,'published' from perf_expenses where n<=300;

select set_config('perf.group',(select id::text from perf_groups where n=1),true);
select set_config('request.jwt.claim.sub',(select id::text from perf_accounts where n=0),true);
set local role authenticated;
explain (analyze,buffers,timing off) select * from public.list_finora_connections();
explain (analyze,buffers,timing off) select * from public.list_finora_groups();
explain (analyze,buffers,timing off) select * from public.list_finora_shared_expenses();
explain (analyze,buffers,timing off) select * from public.list_finora_shared_expenses(current_setting('perf.group')::uuid);
explain (analyze,buffers,timing off) select * from public.finora_shared_balances();
explain (analyze,buffers,timing off) select * from public.finora_shared_expense_notifications();
do $$ begin
  if (select count(*) from public.search_finora_people('perf_friend'))<>20 or
    (select count(*) from public.list_finora_shared_expenses())<>30 or
    (select count(*) from public.finora_shared_expense_notifications())<>30 then raise exception 'Search or history exceeded or missed its page size'; end if;
  if (select count(*) from public.finora_shared_balances())<>320 then raise exception 'Paginated history truncated aggregate balances'; end if;
end $$;
rollback;
