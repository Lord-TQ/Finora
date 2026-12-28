create table public.collaboration_signals (
  account_id uuid primary key references public.profiles(id) on delete cascade,
  version bigint not null default 1
);
alter table public.collaboration_signals enable row level security;
revoke all on public.collaboration_signals from public, anon, authenticated;
grant select on public.collaboration_signals to authenticated;
create policy "Read own collaboration signal" on public.collaboration_signals for select to authenticated
  using (account_id = (select finora_groups.verified()));

create function finora_expenses.send_refresh_signals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Preserve a signal for participants removed in the same mutation. The subsequent
  -- authorized query will discard their cached copy. The signal carries no record ID.
  insert into public.collaboration_signals(account_id)
    select p.id from public.profiles p join (
      select author_id as account_id from public.shared_expenses where id=new.expense_id
      union select user_id from public.expense_participants where expense_id=new.expense_id
      union select m.user_id from public.shared_expenses e join public.group_members m on m.group_id=e.group_id
        where e.id=new.expense_id and m.status='active'
    ) audience on audience.account_id=p.id order by p.id
    on conflict(account_id) do update set version=collaboration_signals.version+1;
  return new;
end;
$$;
create trigger shared_expense_refresh after insert on public.shared_expense_events
  for each row execute function finora_expenses.send_refresh_signals();

create function finora_expenses.send_membership_refresh() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.collaboration_signals(account_id) values(new.user_id)
    on conflict(account_id) do update set version=collaboration_signals.version+1;
  return new;
end;
$$;
create trigger shared_membership_refresh after update of status on public.group_members
  for each row when (old.status is distinct from new.status) execute function finora_expenses.send_membership_refresh();

revoke execute on function finora_expenses.send_refresh_signals(),finora_expenses.send_membership_refresh()
  from public,anon,authenticated;
alter publication supabase_realtime add table public.collaboration_signals;
