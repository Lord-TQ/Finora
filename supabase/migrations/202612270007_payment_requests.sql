create table public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups(id) on delete restrict,
  requester_id uuid not null,
  recipient_id uuid not null,
  amount bigint not null check(amount between 1 and 10000000000),
  balance_at_request bigint not null check(balance_at_request>=amount),
  currency text not null default 'INR' check(currency='INR'),
  reason text not null check(char_length(reason) between 1 and 160),
  upi_address text check(upi_address ~ '^[a-z0-9][a-z0-9._-]{0,63}@[a-z0-9][a-z0-9.-]{1,63}$'),
  operation_key text not null check(operation_key ~ '^[a-f0-9]{64}$'),
  settlement_id uuid unique references public.shared_settlements(id) on delete restrict,
  state text not null default 'pending' check(state in ('pending','accepted','rejected','cancelled','initiated','awaiting_confirmation','confirmed','disputed','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now()+interval '7 days'),
  unique(requester_id,operation_key),
  check(requester_id<>recipient_id)
);
create index payment_request_incoming on public.payment_requests(recipient_id,group_id,created_at desc,id);
create index payment_request_outgoing on public.payment_requests(requester_id,group_id,created_at desc,id);
create unique index payment_request_open_pair on public.payment_requests(group_id,requester_id,recipient_id)
  nulls not distinct where state in ('pending','accepted','initiated','awaiting_confirmation','disputed');

create table public.payment_request_events (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.payment_requests(id) on delete restrict,
  actor_id uuid not null,
  state text not null,
  created_at timestamptz not null default now()
);
create index payment_request_events_request on public.payment_request_events(request_id,id desc);

alter table public.payment_requests enable row level security;
alter table public.payment_request_events enable row level security;
revoke all on public.payment_requests,public.payment_request_events from public,anon,authenticated;

create function finora_expenses.payment_scope_lock(group_key uuid) returns void
language plpgsql set search_path='' as $$
begin
  if group_key is null then perform pg_advisory_xact_lock(hashtextextended('finora:outside-shared-ledger',0));
  else perform finora_groups.lock_group(group_key); end if;
end;
$$;

create function finora_expenses.payment_request_event() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.payment_request_events(request_id,actor_id,state) values(new.id,auth.uid(),new.state);
  insert into public.collaboration_signals(account_id)
    select id from public.profiles where id in(new.requester_id,new.recipient_id) order by id
    on conflict(account_id) do update set version=collaboration_signals.version+1;
  return new;
end;
$$;
create trigger payment_request_created after insert on public.payment_requests
  for each row execute function finora_expenses.payment_request_event();
create trigger payment_request_changed after update of state on public.payment_requests
  for each row when(old.state is distinct from new.state) execute function finora_expenses.payment_request_event();

create function public.create_finora_payment_request(operation text, debtor uuid, requested_amount bigint,
  request_reason text, group_key uuid default null, payee_upi text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
        payment public.payment_requests;
        owing bigint;
begin
  if debtor is null or debtor=actor or requested_amount is null or requested_amount not between 1 and 10000000000
    or operation is null or operation !~ '^[a-f0-9]{64}$' or coalesce(char_length(btrim(request_reason)),0) not between 1 and 160 then
    raise invalid_parameter_value;
  end if;
  perform finora_expenses.payment_scope_lock(group_key);
  perform finora_expenses.settlement_access(group_key,actor);
  perform finora_expenses.settlement_access(group_key,debtor);
  select * into payment from public.payment_requests where requester_id=actor and operation_key=operation;
  if found then
    if payment.group_id is distinct from group_key or payment.recipient_id<>debtor or payment.amount<>requested_amount then raise invalid_parameter_value; end if;
    return payment.id;
  end if;
  if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=debtor and u.email_confirmed_at is not null) then raise insufficient_privilege; end if;
  owing:=finora_expenses.transfer_limit(group_key,debtor,actor);
  if requested_amount>owing then raise exception using errcode='22023',message='The request exceeds the current shared balance.'; end if;
  update public.payment_requests set state='expired',updated_at=now() where group_id is not distinct from group_key
    and requester_id=actor and recipient_id=debtor and state in ('pending','accepted','initiated') and expires_at<=now();
  if exists(select 1 from public.payment_requests where group_id is not distinct from group_key and requester_id=actor and recipient_id=debtor
    and state in ('pending','accepted','initiated','awaiting_confirmation','disputed')) then
    raise exception using errcode='55000',message='Resolve the existing request first.';
  end if;
  insert into public.payment_requests(group_id,requester_id,recipient_id,amount,balance_at_request,reason,upi_address,operation_key)
    values(group_key,actor,debtor,requested_amount,owing,btrim(request_reason),nullif(lower(btrim(payee_upi)),''),operation) returning * into payment;
  return payment.id;
end;
$$;

create function finora_expenses.request_settlement_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='confirmed' then
    update public.payment_requests set state='confirmed',updated_at=now() where settlement_id=new.id and state in ('awaiting_confirmation','disputed');
  elsif new.status='cancelled' then
    update public.payment_requests set state='cancelled',updated_at=now() where settlement_id=new.id and state in ('awaiting_confirmation','disputed');
  end if;
  return new;
end;
$$;
create trigger payment_request_settlement after update of status on public.shared_settlements
  for each row when(old.status is distinct from new.status) execute function finora_expenses.request_settlement_changed();

create function public.respond_finora_payment_request(request_key uuid, action text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
        payment public.payment_requests;
        next_state text;
        linked uuid;
begin
  select * into payment from public.payment_requests where id=request_key;
  if not found or actor not in(payment.requester_id,payment.recipient_id) then raise insufficient_privilege; end if;
  perform finora_expenses.payment_scope_lock(payment.group_id);
  select * into payment from public.payment_requests where id=request_key for update;
  perform finora_expenses.settlement_access(payment.group_id,payment.requester_id);
  perform finora_expenses.settlement_access(payment.group_id,payment.recipient_id);
  if payment.state in ('pending','accepted','initiated') and payment.expires_at<=now() then
    raise exception using errcode='55000',message='This request expired.';
  end if;
  if actor=payment.recipient_id then
    if action='accepted' and payment.state in ('pending','accepted') then next_state:='accepted';
    elsif action='rejected' and payment.state in ('pending','accepted','rejected') then next_state:='rejected';
    elsif action='initiated' and payment.state in ('accepted','initiated') and payment.upi_address is not null then
      if payment.amount>finora_expenses.transfer_limit(payment.group_id,payment.recipient_id,payment.requester_id) then
        raise exception using errcode='22023',message='The shared balance changed. Refresh before paying.';
      end if;
      next_state:='initiated';
    elsif action='report' and payment.state in ('accepted','initiated','awaiting_confirmation') then
      if payment.state='awaiting_confirmation' then return; end if;
      linked:=public.create_finora_settlement(encode(sha256(convert_to('request:'||payment.id::text,'UTF8')),'hex'),payment.requester_id,payment.amount,payment.group_id);
      next_state:='awaiting_confirmation';
    elsif action='cancelled' and payment.state in ('awaiting_confirmation','disputed') then
      perform public.respond_finora_settlement(payment.settlement_id,'cancelled'); return;
    end if;
  else
    if action='cancelled' and payment.state in ('pending','accepted','initiated','cancelled') then next_state:='cancelled';
    elsif action='disputed' and payment.state in ('awaiting_confirmation','disputed') then next_state:='disputed';
    elsif action='confirmed' and payment.state in ('awaiting_confirmation','disputed','confirmed') then
      perform public.respond_finora_settlement(payment.settlement_id,'confirmed'); return;
    end if;
  end if;
  if next_state is null then raise exception using errcode='42501',message='This payment request action is unavailable.'; end if;
  if next_state<>payment.state then
    update public.payment_requests set state=next_state,settlement_id=coalesce(linked,settlement_id),updated_at=now() where id=request_key;
  end if;
end;
$$;

create function public.finora_payment_requests(group_key uuid default null,before_key uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
begin
  perform finora_expenses.settlement_access(group_key,actor);
  return query select jsonb_build_object('id',p.id,'self_requested',p.requester_id=actor,'requester',coalesce(a.display_name,'Former account'),
    'recipient',coalesce(b.display_name,'Former account'),'amount',p.amount,'currency',p.currency,'reason',p.reason,
    'state',case when p.state in ('pending','accepted','initiated') and p.expires_at<=now() then 'expired' else p.state end,
    'upi',case when p.state in ('accepted','initiated') and p.expires_at>now() and a.id is not null and b.id is not null and
      (p.group_id is null or (finora_groups.group_role(p.group_id,p.requester_id) is not null and finora_groups.group_role(p.group_id,p.recipient_id) is not null))
      then p.upi_address else null end,'created_at',p.created_at,'expires_at',p.expires_at,'settlement_id',p.settlement_id)
  from public.payment_requests p left join public.profiles a on a.id=p.requester_id left join public.profiles b on b.id=p.recipient_id
  where p.group_id is not distinct from group_key and actor in(p.requester_id,p.recipient_id)
    and (before_key is null or (p.created_at,p.id)<(select x.created_at,x.id from public.payment_requests x where x.id=before_key
      and x.group_id is not distinct from group_key and actor in(x.requester_id,x.recipient_id)))
  order by p.created_at desc,p.id desc limit 30;
end;
$$;

revoke execute on all functions in schema finora_expenses from public,anon,authenticated;
revoke execute on function public.create_finora_payment_request(text,uuid,bigint,text,uuid,text),
  public.respond_finora_payment_request(uuid,text),public.finora_payment_requests(uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_finora_payment_request(text,uuid,bigint,text,uuid,text),
  public.respond_finora_payment_request(uuid,text),public.finora_payment_requests(uuid,uuid) to authenticated;
