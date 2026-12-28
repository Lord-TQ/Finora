-- Preserve accounting identities independently of a profile's lifetime.
alter table public.shared_expenses add column payer_party uuid;
update public.shared_expenses set payer_party=coalesce(payer_id,gen_random_uuid());
alter table public.shared_expenses alter column payer_party set not null;
alter table public.expense_participants add column account_party uuid;
update public.expense_participants set account_party=coalesce(user_id,id);
alter table public.expense_participants alter column account_party set not null;

create table public.shared_settlements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups(id) on delete restrict,
  sender_id uuid not null,
  recipient_id uuid not null,
  amount bigint not null check(amount between 1 and 10000000000),
  operation_key text not null check(operation_key ~ '^[a-f0-9]{64}$'),
  status text not null default 'pending' check(status in ('pending','confirmed','cancelled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  check(sender_id<>recipient_id),
  check((status='pending')=(resolved_at is null)),
  unique(sender_id,operation_key)
);
create index settlements_group on public.shared_settlements(group_id,status,created_at desc,id);
create index settlements_sender on public.shared_settlements(sender_id,created_at desc,id);
create index settlements_recipient on public.shared_settlements(recipient_id,created_at desc,id);
create unique index settlements_pending_pair on public.shared_settlements(group_id,sender_id,recipient_id)
  nulls not distinct where status='pending';
alter table public.shared_settlements enable row level security;
revoke all on public.shared_settlements from public,anon,authenticated;

create function finora_expenses.account_financial_party() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_table_name='shared_expenses' then
    if new.payer_id is not null then new.payer_party:=new.payer_id; end if;
  else
    if new.user_id is not null then new.account_party:=new.user_id; end if;
  end if;
  return new;
end;
$$;
create trigger preserve_expense_payer before insert or update of payer_id on public.shared_expenses
  for each row execute function finora_expenses.account_financial_party();
create trigger preserve_expense_participant before insert or update of user_id on public.expense_participants
  for each row execute function finora_expenses.account_financial_party();

create function finora_expenses.group_net(group_key uuid)
returns table(party_id uuid, amount bigint) language sql stable set search_path='' as $$
  select party_id,sum(delta)::bigint from (
    select payer_party as party_id,amount as delta from public.shared_expenses where group_id=group_key and cancelled_at is null
    union all select p.account_party,-s.amount from public.shared_expenses e join public.expense_participants p on p.expense_id=e.id
      join public.shared_expense_splits s on s.participant_id=p.id where e.group_id=group_key and e.cancelled_at is null and p.active
    union all select sender_id,amount from public.shared_settlements where group_id=group_key and status='confirmed'
    union all select recipient_id,-amount from public.shared_settlements where group_id=group_key and status='confirmed'
  ) transactions group by party_id;
$$;

create function finora_expenses.outside_net(actor uuid)
returns table(party_id uuid, amount bigint) language sql stable set search_path='' as $$
  select peer,sum(delta)::bigint from (
    select case when e.payer_party=actor then p.account_party else e.payer_party end as peer,
      case when e.payer_party=actor then s.amount else -s.amount end as delta
    from public.shared_expenses e join public.expense_participants p on p.expense_id=e.id
    join public.shared_expense_splits s on s.participant_id=p.id
    where e.group_id is null and e.cancelled_at is null and p.active and p.account_party<>e.payer_party
      and actor in(e.payer_party,p.account_party)
    union all select case when sender_id=actor then recipient_id else sender_id end,
      case when sender_id=actor then amount else -amount end from public.shared_settlements
      where group_id is null and status='confirmed' and actor in(sender_id,recipient_id)
  ) transactions group by peer;
$$;

create function finora_expenses.transfer_limit(group_key uuid, sender uuid, recipient uuid)
returns bigint language sql stable set search_path='' as $$
  select greatest(0,case when group_key is null then
    -coalesce((select n.amount from finora_expenses.outside_net(sender) n where n.party_id=recipient),0)
    else least(-coalesce((select n.amount from finora_expenses.group_net(group_key) n where n.party_id=sender),0),
      coalesce((select n.amount from finora_expenses.group_net(group_key) n where n.party_id=recipient),0)) end);
$$;

create function finora_expenses.check_departure() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from finora_expenses.group_net(old.group_id) where party_id=old.user_id and amount<>0)
    or exists(select 1 from public.shared_settlements where group_id=old.group_id and status='pending'
      and old.user_id in(sender_id,recipient_id)) then
    raise exception using errcode='55000', message='Resolve this member’s shared balance and pending payments before they leave.';
  end if;
  return new;
end;
$$;
create trigger settle_before_departure before update of status on public.group_members
  for each row when(old.status='active' and new.status<>'active') execute function finora_expenses.check_departure();

create function finora_expenses.serialize_outside() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.group_id is null then
    perform pg_advisory_xact_lock(hashtextextended('finora:outside-shared-ledger',0));
  elsif tg_op='UPDATE' and exists(select 1 from public.expense_participants p where p.expense_id=new.id and p.active
    and finora_groups.group_role(new.group_id,p.account_party) is null) then
    raise exception using errcode='55000',message='Historical expenses with former members cannot be edited or cancelled.';
  end if;
  return new;
end;
$$;
create trigger serialize_outside_expense before insert or update of amount,cancelled_at,revision on public.shared_expenses
  for each row execute function finora_expenses.serialize_outside();

create function finora_expenses.settlement_access(group_key uuid, actor uuid) returns void
language plpgsql stable set search_path='' as $$
begin
  if group_key is not null and finora_groups.group_role(group_key,actor) is null then raise insufficient_privilege; end if;
end;
$$;

create function public.create_finora_settlement(operation text, recipient uuid, payment_amount bigint, group_key uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
        payment public.shared_settlements;
begin
  if recipient is null or recipient=actor or payment_amount is null or payment_amount not between 1 and 10000000000
    or operation is null or operation !~ '^[a-f0-9]{64}$' then raise invalid_parameter_value; end if;
  if group_key is null then perform pg_advisory_xact_lock(hashtextextended('finora:outside-shared-ledger',0));
  else perform finora_groups.lock_group(group_key); end if;
  perform finora_expenses.settlement_access(group_key,actor);
  select * into payment from public.shared_settlements where sender_id=actor and operation_key=operation;
  if found then
    if payment.group_id is distinct from group_key or payment.recipient_id<>recipient or payment.amount<>payment_amount then raise invalid_parameter_value; end if;
    return payment.id;
  end if;
  if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=recipient and u.email_confirmed_at is not null)
    or (group_key is not null and finora_groups.group_role(group_key,recipient) is null) then raise insufficient_privilege; end if;
  if payment_amount>finora_expenses.transfer_limit(group_key,actor,recipient) then
    raise exception using errcode='22023',message='The payment exceeds the current shared balance.';
  end if;
  insert into public.shared_settlements(group_id,sender_id,recipient_id,amount,operation_key)
    values(group_key,actor,recipient,payment_amount,operation) returning * into payment;
  return payment.id;
end;
$$;

create function public.respond_finora_settlement(settlement_key uuid, action text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
        payment public.shared_settlements;
begin
  select * into payment from public.shared_settlements where id=settlement_key;
  if not found or actor not in(payment.sender_id,payment.recipient_id) then raise insufficient_privilege; end if;
  if payment.group_id is null then perform pg_advisory_xact_lock(hashtextextended('finora:outside-shared-ledger',0));
  else perform finora_groups.lock_group(payment.group_id); end if;
  select * into payment from public.shared_settlements where id=settlement_key for update;
  perform finora_expenses.settlement_access(payment.group_id,actor);
  if not coalesce((action='confirmed' and payment.recipient_id=actor) or (action='cancelled' and payment.sender_id=actor),false) then raise insufficient_privilege; end if;
  if payment.status=action then return; end if;
  if payment.status<>'pending' then raise object_not_in_prerequisite_state; end if;
  if action='confirmed' and payment.amount>finora_expenses.transfer_limit(payment.group_id,payment.sender_id,payment.recipient_id) then
    raise exception using errcode='22023',message='The shared balance changed. Cancel this pending payment and refresh.';
  end if;
  update public.shared_settlements set status=action,resolved_at=now(),resolved_by=actor where id=settlement_key;
end;
$$;

create function finora_expenses.settlement_signal() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.collaboration_signals(account_id)
    select p.id from public.profiles p where p.id in(new.sender_id,new.recipient_id)
      or (new.group_id is not null and exists(select 1 from public.group_members m where m.group_id=new.group_id and m.user_id=p.id and m.status='active'))
    order by p.id on conflict(account_id) do update set version=collaboration_signals.version+1;
  return new;
end;
$$;
create trigger settlement_refresh after insert or update of status on public.shared_settlements
  for each row execute function finora_expenses.settlement_signal();

create function public.finora_shared_balances(group_key uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
begin
  perform finora_expenses.settlement_access(group_key,actor);
  return query select jsonb_build_object('id',n.party_id,'name',coalesce(p.display_name,'Former account'),
    'amount',n.amount,'self',n.party_id=actor,'payable',p.id is not null and
      (group_key is null or finora_groups.group_role(group_key,p.id) is not null))
    from (select * from finora_expenses.group_net(group_key) where group_key is not null
      union all select * from finora_expenses.outside_net(actor) where group_key is null) n
    left join public.profiles p on p.id=n.party_id
    where n.amount<>0 order by abs(n.amount) desc,n.party_id;
end;
$$;

create function public.finora_settlement_history(group_key uuid default null, before_key uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
begin
  return query select jsonb_build_object('id',s.id,'group_id',s.group_id,'sender',coalesce(a.display_name,'Former account'),
    'recipient',coalesce(b.display_name,'Former account'),'amount',s.amount,'status',s.status,'created_at',s.created_at,
    'resolved_at',s.resolved_at,'self_sent',s.sender_id=actor,'self_received',s.recipient_id=actor)
    from public.shared_settlements s left join public.profiles a on a.id=s.sender_id left join public.profiles b on b.id=s.recipient_id
    where s.group_id is not distinct from group_key and (actor in(s.sender_id,s.recipient_id)
      or (group_key is not null and finora_groups.group_role(group_key,actor) is not null))
      and (before_key is null or (s.created_at,s.id)<(select x.created_at,x.id from public.shared_settlements x where x.id=before_key
        and x.group_id is not distinct from group_key and (actor in(x.sender_id,x.recipient_id)
          or (group_key is not null and finora_groups.group_role(group_key,actor) is not null))))
    order by s.created_at desc,s.id desc limit 30;
end;
$$;

create function public.finora_my_past_group_payments(before_key uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
begin
  return query select jsonb_build_object('id',s.id,'group_id',s.group_id,'sender',coalesce(a.display_name,'Former account'),
    'recipient',coalesce(b.display_name,'Former account'),'amount',s.amount,'status',s.status,'created_at',s.created_at,
    'resolved_at',s.resolved_at,'self_sent',s.sender_id=actor,'self_received',s.recipient_id=actor)
    from public.shared_settlements s left join public.profiles a on a.id=s.sender_id left join public.profiles b on b.id=s.recipient_id
    where s.group_id is not null and actor in(s.sender_id,s.recipient_id) and finora_groups.group_role(s.group_id,actor) is null
      and (before_key is null or (s.created_at,s.id)<(select x.created_at,x.id from public.shared_settlements x where x.id=before_key and actor in(x.sender_id,x.recipient_id)))
    order by s.created_at desc,s.id desc limit 30;
end;
$$;

create function public.finora_balance_breakdown(person uuid, group_key uuid default null, before_key uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
begin
  perform finora_expenses.settlement_access(group_key,actor);
  return query select jsonb_build_object('id',e.id,'title',e.title,'date',e.spent_on,'delta',sum(
    case when group_key is null then case when e.payer_party=actor then s.amount else -s.amount end
    else (case when e.payer_party=person then s.amount else 0 end) - (case when p.account_party=person then s.amount else 0 end) end))
  from public.shared_expenses e join public.expense_participants p on p.expense_id=e.id
    join public.shared_expense_splits s on s.participant_id=p.id
    where e.group_id is not distinct from group_key and e.cancelled_at is null and p.active and s.amount>0
      and ((group_key is null and actor<>person and ((e.payer_party=actor and p.account_party=person) or (e.payer_party=person and p.account_party=actor)))
        or (group_key is not null and (e.payer_party=person or p.account_party=person)))
      and (before_key is null or e.id<before_key)
    group by e.id order by e.id desc limit 30;
end;
$$;

revoke execute on all functions in schema finora_expenses from public,anon,authenticated;
revoke execute on function public.create_finora_settlement(text,uuid,bigint,uuid),public.respond_finora_settlement(uuid,text),
  public.finora_shared_balances(uuid),public.finora_settlement_history(uuid,uuid),public.finora_my_past_group_payments(uuid),public.finora_balance_breakdown(uuid,uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.create_finora_settlement(text,uuid,bigint,uuid),public.respond_finora_settlement(uuid,text),
  public.finora_shared_balances(uuid),public.finora_settlement_history(uuid,uuid),public.finora_my_past_group_payments(uuid),public.finora_balance_breakdown(uuid,uuid,uuid)
  to authenticated;
