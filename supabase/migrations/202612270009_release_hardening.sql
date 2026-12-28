create index shared_expenses_outside_payer on public.shared_expenses(payer_party,id)
  where group_id is null and cancelled_at is null;
create index shared_expenses_participant_party on public.expense_participants(account_party,expense_id) where active;
create index settlements_outside_sender on public.shared_settlements(sender_id,recipient_id) where group_id is null and status='confirmed';
create index settlements_outside_recipient on public.shared_settlements(recipient_id,sender_id) where group_id is null and status='confirmed';

create or replace function finora_expenses.outside_net(actor uuid)
returns table(party_id uuid, amount bigint) language sql stable set search_path='' as $$
  select peer,sum(delta)::bigint from (
    select p.account_party as peer,s.amount as delta
    from public.shared_expenses e join public.expense_participants p on p.expense_id=e.id
      join public.shared_expense_splits s on s.participant_id=p.id
    where e.payer_party=actor and e.group_id is null and e.cancelled_at is null and p.active and p.account_party<>actor
    union all
    select e.payer_party,-s.amount
    from public.expense_participants p join public.shared_expenses e on e.id=p.expense_id
      join public.shared_expense_splits s on s.participant_id=p.id
    where p.account_party=actor and p.active and e.group_id is null and e.cancelled_at is null and e.payer_party<>actor
    union all select recipient_id,amount from public.shared_settlements where group_id is null and status='confirmed' and sender_id=actor
    union all select sender_id,-amount from public.shared_settlements where group_id is null and status='confirmed' and recipient_id=actor
  ) transactions group by peer;
$$;
revoke execute on function finora_expenses.outside_net(uuid) from public,anon,authenticated;
