create table public.shared_expenses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups(id) on delete restrict,
  author_id uuid references public.profiles(id) on delete set null,
  payer_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  category text not null check (category in ('Food & drinks','Shopping','Transport','Entertainment','Home','Health','Other')),
  spent_on date not null check (spent_on between date '0001-01-01' and date '9999-12-31'),
  amount bigint not null check (amount between 1 and 10000000000),
  split_method text not null check (split_method in ('equal','exact','percentage','shares','itemized')),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create index shared_expenses_group on public.shared_expenses (group_id,created_at desc,id desc);

create table public.expense_participants (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.shared_expenses(id) on delete restrict,
  user_id uuid references public.profiles(id) on delete set null,
  active boolean not null default true,
  acknowledged_revision integer,
  unique (expense_id,user_id)
);
create index expense_participants_account on public.expense_participants (user_id,active,expense_id);

create table public.shared_expense_splits (
  participant_id uuid primary key references public.expense_participants(id) on delete restrict,
  amount bigint not null check (amount between 0 and 10000000000)
);

create table public.shared_expense_events (
  id bigint generated always as identity primary key,
  expense_id uuid not null references public.shared_expenses(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete set null,
  revision integer not null,
  kind text not null check (kind in ('published','updated','cancelled','acknowledged')),
  created_at timestamptz not null default now()
);
create index shared_expense_events_history on public.shared_expense_events (expense_id,id desc);

create table public.shared_expense_notifications (
  expense_id uuid not null references public.shared_expenses(id) on delete restrict,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  revision integer not null,
  read_at timestamptz,
  primary key (expense_id,recipient_id)
);
create index shared_expense_notifications_inbox on public.shared_expense_notifications (recipient_id,read_at,expense_id);

create table public.shared_expense_operations (
  actor_id uuid not null references public.profiles(id) on delete cascade,
  operation_id text not null check (operation_id ~ '^[0-9a-f]{64}$'),
  expense_id uuid not null references public.shared_expenses(id) on delete restrict,
  primary key (actor_id,operation_id)
);

alter table public.shared_expenses enable row level security;
alter table public.expense_participants enable row level security;
alter table public.shared_expense_splits enable row level security;
alter table public.shared_expense_events enable row level security;
alter table public.shared_expense_notifications enable row level security;
alter table public.shared_expense_operations enable row level security;
revoke all on public.shared_expenses, public.expense_participants, public.shared_expense_splits,
  public.shared_expense_events, public.shared_expense_notifications, public.shared_expense_operations
  from public, anon, authenticated;

create schema finora_expenses;
revoke all on schema finora_expenses from public, anon, authenticated;

create function finora_expenses.can_view(e public.shared_expenses, actor uuid) returns boolean
language sql stable set search_path = '' as $$
  select case when e.group_id is not null then finora_groups.group_role(e.group_id, actor) is not null
    else e.author_id = actor or exists (select 1 from public.expense_participants p
      where p.expense_id = e.id and p.user_id = actor and p.active) end;
$$;

create function public.save_finora_shared_expense(operation_key text, details jsonb, shares jsonb,
  payer_code text, group_key uuid default null, expense_key uuid default null, expected_revision integer default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := finora_groups.actor();
        e public.shared_expenses;
        existing uuid;
        payer uuid;
        share jsonb;
        person uuid;
        users uuid[] := '{}';
        amounts bigint[] := '{}';
        total bigint;
        apportioned bigint := 0;
        value bigint;
        participant uuid;
        participant_count integer;
        i integer;
begin
  if operation_key is null or operation_key !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'Missing valid operation reference.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':expense:' || operation_key, 0));
  select expense_id into existing from public.shared_expense_operations where actor_id = actor and operation_id = operation_key;
  if found then
    select * into e from public.shared_expenses where id = existing;
    if not coalesce(finora_expenses.can_view(e, actor), false) then raise insufficient_privilege; end if;
    return existing;
  end if;
  if group_key is not null then
    perform finora_groups.lock_group(group_key);
    if finora_groups.group_role(group_key, actor) is null then raise insufficient_privilege; end if;
  end if;
  if expense_key is not null then
    select * into e from public.shared_expenses where id = expense_key for update;
    if not found or e.author_id is distinct from actor or e.group_id is distinct from group_key then raise insufficient_privilege; end if;
    if e.cancelled_at is not null or expected_revision is distinct from e.revision then
      raise exception using errcode = '40001', message = 'The shared expense changed. Refresh and review your draft.';
    end if;
  end if;
  if jsonb_typeof(details) is distinct from 'object' or details - array['title','category','spent_on','amount','split_method'] <> '{}'::jsonb
    or jsonb_typeof(details->'amount') is distinct from 'number' or coalesce(details->>'amount','') !~ '^[0-9]{1,11}$'
    or coalesce(details->>'spent_on','') !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(shares) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Send approved expense details and integer-paise splits.';
  end if;
  total := (details->>'amount')::bigint;
  participant_count := jsonb_array_length(shares);
  if total not between 1 and 10000000000 or participant_count not between 1 and 50 then
    raise exception using errcode = '22023', message = 'Invalid total or participant count.';
  end if;
  select id into payer from public.profiles where finora_id = payer_code;
  for share in select * from jsonb_array_elements(shares) loop
    if jsonb_typeof(share) is distinct from 'object' or share - array['finora_id','amount'] <> '{}'::jsonb
      or jsonb_typeof(share->'amount') is distinct from 'number' or coalesce(share->>'amount','') !~ '^[0-9]{1,11}$' then
      raise exception using errcode = '22023', message = 'Each participant requires a valid split.';
    end if;
    select p.id into person from public.profiles p join auth.users u on u.id = p.id
      where p.finora_id = (share->>'finora_id') and u.email_confirmed_at is not null;
    if person is null or person = any(users) then raise exception using errcode = '22023', message = 'Choose each verified account only once.'; end if;
    if (group_key is not null and finora_groups.group_role(group_key, person) is null)
      or (group_key is null and person <> actor and not exists (select 1 from public.friendships f
        where f.user_a = least(person,actor) and f.user_b = greatest(person,actor) and f.removed_at is null)) then
      raise exception using errcode = '42501', message = 'Choose current friends or active group members.';
    end if;
    value := (share->>'amount')::bigint;
    if value > total then raise exception using errcode = '22023', message = 'A share exceeds the total.'; end if;
    users := array_append(users, person);
    amounts := array_append(amounts, value);
    apportioned := apportioned + value;
    if details->>'split_method' = 'equal' and value <> total / participant_count +
      (case when cardinality(users) <= total % participant_count then 1 else 0 end) then
      raise exception using errcode = '22023', message = 'The equal shares allocate paise incorrectly.';
    end if;
  end loop;
  if payer is null or not payer = any(users) or apportioned <> total
    or (group_key is null and (participant_count < 2 or not actor = any(users))) then
    raise exception using errcode = '22023', message = 'Select the payer and participants, and make shares add up to the total.';
  end if;
  if expense_key is null then
    insert into public.shared_expenses (group_id,author_id,payer_id,title,category,spent_on,amount,split_method)
      values (group_key,actor,payer,btrim(details->>'title'),details->>'category',(details->>'spent_on')::date,total,details->>'split_method') returning * into e;
  else
    update public.shared_expenses set payer_id=payer, title=btrim(details->>'title'), category=details->>'category',
      spent_on=(details->>'spent_on')::date,amount=total,split_method=details->>'split_method',revision=revision+1,updated_at=now()
      where id=expense_key returning * into e;
    update public.expense_participants set active=false where expense_id=e.id and (user_id is null or not user_id=any(users));
  end if;
  for i in 1..participant_count loop
    insert into public.expense_participants (expense_id,user_id) values(e.id,users[i])
      on conflict (expense_id,user_id) do update set active=true returning id into participant;
    insert into public.shared_expense_splits values (participant,amounts[i])
      on conflict (participant_id) do update set amount=excluded.amount;
    if users[i] <> actor then
      insert into public.shared_expense_notifications (expense_id,recipient_id,revision) values(e.id,users[i],e.revision)
        on conflict(expense_id,recipient_id) do update set revision=excluded.revision,read_at=null;
    end if;
  end loop;
  insert into public.shared_expense_events (expense_id,actor_id,revision,kind)
    values(e.id,actor,e.revision,case when expense_key is null then 'published' else 'updated' end);
  insert into public.shared_expense_operations values(actor,operation_key,e.id);
  return e.id;
end;
$$;

create function finora_expenses.card(e public.shared_expenses, actor uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',e.id,'title',e.title,'category',e.category,'spent_on',e.spent_on,
    'amount',e.amount,'split_method',e.split_method,'revision',e.revision,'cancelled',e.cancelled_at is not null,
    'editable',coalesce(e.author_id=actor,false),'payer',payer.finora_id,'payer_name',payer.display_name,
    'unread',exists (select 1 from public.shared_expense_notifications n
      where n.expense_id=e.id and n.recipient_id=actor and n.read_at is null),
    'shares',coalesce((select jsonb_agg(jsonb_build_object('participant_id',p.id,'finora_id',peer.finora_id,
      'name',coalesce(peer.display_name,'Former account'),'amount',s.amount,'self',coalesce(p.user_id=actor,false),
      'acknowledged',coalesce(p.acknowledged_revision=e.revision,false)) order by p.id)
      from public.expense_participants p join public.shared_expense_splits s on s.participant_id=p.id
      left join public.profiles peer on peer.id=p.user_id where p.expense_id=e.id and p.active),'[]'::jsonb))
    from (select 1) anchor left join public.profiles payer on payer.id=e.payer_id;
$$;

create function public.list_finora_shared_expenses(group_key uuid default null, before_key uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := finora_groups.actor();
begin
  if group_key is not null and finora_groups.group_role(group_key,actor) is null then raise insufficient_privilege; end if;
  return query select finora_expenses.card(e,actor) from public.shared_expenses e
    where e.group_id is not distinct from group_key and (before_key is null or (e.created_at,e.id) <
      (select b.created_at,b.id from public.shared_expenses b where b.id=before_key and b.group_id is not distinct from group_key
        and finora_expenses.can_view(b,actor)))
      and finora_expenses.can_view(e,actor)
    order by e.created_at desc,e.id desc limit 30;
end;
$$;

create function public.get_finora_shared_expense(expense_key uuid, history_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := finora_groups.actor();
        e public.shared_expenses;
begin
  select * into e from public.shared_expenses where id=expense_key;
  if not found or not coalesce(finora_expenses.can_view(e,actor),false) then raise insufficient_privilege; end if;
  return finora_expenses.card(e,actor) || jsonb_build_object('history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc)
    from (select h.id,h.kind,h.revision,h.created_at from public.shared_expense_events h
      where h.expense_id=e.id and (history_before is null or h.id<history_before) order by h.id desc limit 30) h),'[]'::jsonb));
end;
$$;

create function public.finora_shared_expense_publication(operation_key text)
returns uuid language sql stable security definer set search_path = '' as $$
  select o.expense_id from public.shared_expense_operations o join public.shared_expenses e on e.id=o.expense_id
    where o.actor_id=finora_groups.verified() and o.operation_id=operation_key and finora_expenses.can_view(e,o.actor_id);
$$;

create function public.finora_shared_expense_notifications()
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := finora_groups.actor();
begin
  return query select jsonb_build_object('expense_id',n.expense_id,'revision',n.revision)
    from public.shared_expense_notifications n join public.shared_expenses e on e.id=n.expense_id
    where n.recipient_id=actor and n.read_at is null and finora_expenses.can_view(e,actor)
    order by e.updated_at desc,e.id limit 30;
end;
$$;

create function public.respond_finora_shared_expense(expense_key uuid, expected_revision integer, action text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := finora_groups.actor();
        e public.shared_expenses;
        group_key uuid;
begin
  select group_id into group_key from public.shared_expenses where id=expense_key;
  if group_key is not null then perform finora_groups.lock_group(group_key); end if;
  select * into e from public.shared_expenses where id=expense_key for update;
  if not found or not coalesce(finora_expenses.can_view(e,actor),false) then raise insufficient_privilege; end if;
  if action='cancel' and e.author_id=actor and e.cancelled_at is not null then return; end if;
  if expected_revision is distinct from e.revision then
    raise exception using errcode = '40001', message = 'The shared expense changed. Refresh and try again.';
  end if;
  if action='cancel' and e.author_id=actor then
    update public.shared_expenses set cancelled_at=now(),updated_at=now(),revision=revision+1 where id=e.id returning * into e;
    update public.shared_expense_notifications set revision=e.revision,read_at=null where expense_id=e.id;
  elsif action='acknowledge' and e.cancelled_at is null then
    update public.expense_participants set acknowledged_revision=e.revision where expense_id=e.id and user_id=actor and active
      and acknowledged_revision is distinct from e.revision;
    if not found then return; end if;
    update public.shared_expense_notifications set read_at=now() where expense_id=e.id and recipient_id=actor;
  elsif action='read' then
    update public.shared_expense_notifications set read_at=coalesce(read_at,now()) where expense_id=e.id and recipient_id=actor;
    return;
  else raise insufficient_privilege;
  end if;
  insert into public.shared_expense_events (expense_id,actor_id,revision,kind) values
    (e.id,actor,e.revision,case when action='cancel' then 'cancelled' else 'acknowledged' end);
end;
$$;

revoke execute on all functions in schema finora_expenses from public, anon, authenticated;
revoke execute on function public.save_finora_shared_expense(text,jsonb,jsonb,text,uuid,uuid,integer),
  public.list_finora_shared_expenses(uuid,uuid),public.get_finora_shared_expense(uuid,bigint),
  public.finora_shared_expense_publication(text),public.finora_shared_expense_notifications(),
  public.respond_finora_shared_expense(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.save_finora_shared_expense(text,jsonb,jsonb,text,uuid,uuid,integer),
  public.list_finora_shared_expenses(uuid,uuid),public.get_finora_shared_expense(uuid,bigint),
  public.finora_shared_expense_publication(text),public.finora_shared_expense_notifications(),
  public.respond_finora_shared_expense(uuid,integer,text) to authenticated;
