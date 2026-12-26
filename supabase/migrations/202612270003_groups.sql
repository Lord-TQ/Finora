create table public.groups (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('group', 'trip')),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 100),
  description text not null default '' check (char_length(description) <= 500),
  emoji text not null check (char_length(emoji) between 1 and 16),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  start_date date,
  end_date date,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision >= 1),
  archived_at timestamptz,
  check ((kind = 'group' and start_date is null and end_date is null) or
    (kind = 'trip' and start_date is not null and end_date is not null and
     start_date >= date '0001-01-01' and end_date <= date '9999-12-31' and start_date <= end_date))
);

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  status text not null default 'active' check (status in ('active', 'left', 'removed')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  unique (group_id, user_id),
  check ((status = 'active') = (left_at is null))
);
create unique index group_members_active_owner on public.group_members (group_id)
  where role = 'owner' and status = 'active';
create index group_members_user on public.group_members (user_id, status, group_id);

create table public.group_invitations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid references public.profiles(id) on delete cascade,
  code_hash bytea unique,
  status text not null default 'pending' check (status in ('pending', 'closed', 'revoked')),
  expires_at timestamptz not null,
  max_uses integer not null default 1 check (max_uses = 1),
  uses integer not null default 0 check (uses between 0 and max_uses),
  created_at timestamptz not null default clock_timestamp(),
  check ((recipient_id is null) <> (code_hash is null)),
  check (recipient_id is distinct from inviter_id)
);
create unique index group_invites_pending_recipient on public.group_invitations (group_id, recipient_id)
  where status = 'pending' and recipient_id is not null;
create index group_invites_group on public.group_invitations (group_id, status, created_at);
create index group_invites_recipient on public.group_invitations (recipient_id, status, created_at);
create index group_invites_inviter on public.group_invitations (inviter_id);

create table public.group_invitation_responses (
  invitation_id uuid not null references public.group_invitations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  decision text not null check (decision in ('accepted', 'rejected')),
  created_at timestamptz not null default now(),
  primary key (invitation_id, user_id)
);
create index group_invite_responses_user on public.group_invitation_responses (user_id);

create table public.group_imports (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
  group_id uuid not null unique references public.groups(id) on delete cascade,
  primary key (owner_id, source_hash)
);

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invitations enable row level security;
alter table public.group_invitation_responses enable row level security;
alter table public.group_imports enable row level security;
revoke all on public.groups, public.group_members, public.group_invitations,
  public.group_invitation_responses, public.group_imports from public, anon, authenticated;
grant select on public.groups, public.group_members to authenticated;

create schema finora_groups;
revoke all on schema finora_groups from public, anon, authenticated;

create function finora_groups.verified() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p join auth.users u on p.id = u.id
  where p.id = auth.uid() and u.email_confirmed_at is not null;
$$;

create function finora_groups.actor() returns uuid
language plpgsql stable set search_path = '' as $$
declare actor_id uuid := finora_groups.verified();
begin
  if actor_id is null then
    raise exception using errcode = '42501', message = 'Verify your online account and save your profile first.';
  end if;
  return actor_id;
end;
$$;

create function finora_groups.active_member(group_key uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members m join public.groups g on g.id = m.group_id
    where m.group_id = group_key and m.user_id = finora_groups.verified() and m.status = 'active' and g.archived_at is null);
$$;

create policy "Active members read groups" on public.groups for select to authenticated
  using (finora_groups.active_member(id));
create policy "Members read active membership and their own status" on public.group_members for select to authenticated
  using (user_id = (select finora_groups.verified()) or (status = 'active' and finora_groups.active_member(group_id)));

create function finora_groups.group_role(group_key uuid, actor_id uuid) returns text
language sql stable set search_path = '' as $$
  select m.role from public.group_members m join public.groups g on g.id = m.group_id
    where m.group_id = group_key and m.user_id = actor_id and m.status = 'active' and g.archived_at is null;
$$;

create function finora_groups.lock_group(group_key uuid) returns void
language sql set search_path = '' as $$
  select from public.groups where id = group_key and archived_at is null for update;
$$;

create function finora_groups.require_manager(group_key uuid, actor_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if coalesce(finora_groups.group_role(group_key, actor_id), 'none') not in ('owner', 'admin') then
    raise exception using errcode = '42501', message = 'Only group managers can do this.';
  end if;
end;
$$;

create function finora_groups.metadata(payload jsonb) returns public.groups
language plpgsql set search_path = '' as $$
declare result public.groups;
begin
  if jsonb_typeof(payload) is distinct from 'object'
    or payload - array['kind','name','description','emoji','color','start_date','end_date'] <> '{}'::jsonb then
    raise exception using errcode = '22023', message = 'Only group details can be saved here.';
  end if;
  if (payload->>'name' is null or char_length(btrim(payload->>'name')) not between 1 and 100)
    or char_length(coalesce(payload->>'description', '')) > 500
    or coalesce(char_length(payload->>'emoji'), 0) not between 1 and 16
    or coalesce(payload->>'color', '') !~ '^#[0-9a-fA-F]{6}$'
    or coalesce(payload->>'kind', '') not in ('group', 'trip') then
    raise exception using errcode = '22023', message = 'Enter valid group details.';
  end if;
  result.kind := payload->>'kind';
  result.name := btrim(payload->>'name');
  result.description := btrim(coalesce(payload->>'description', ''));
  result.emoji := payload->>'emoji';
  result.color := payload->>'color';
  if result.kind = 'trip' then
    if coalesce(payload->>'start_date','') !~ '^\d{4}-\d{2}-\d{2}$' or
      coalesce(payload->>'end_date','') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception using errcode = '22023', message = 'Enter both trip dates as YYYY-MM-DD.';
    end if;
    result.start_date := (payload->>'start_date')::date;
    result.end_date := (payload->>'end_date')::date;
    if result.end_date < result.start_date then
      raise exception using errcode = '22023', message = 'The end date must be on or after the start date.';
    end if;
  elsif payload->>'start_date' is not null or payload->>'end_date' is not null then
    raise exception using errcode = '22023', message = 'Only trips have dates.';
  end if;
  return result;
end;
$$;

create function finora_groups.invite_friend(group_key uuid, actor_id uuid, finora_code text) returns void
language plpgsql set search_path = '' as $$
declare peer_id uuid;
begin
  select p.id into peer_id from public.profiles p join auth.users u on p.id = u.id
    join public.friendships f on f.user_a = least(actor_id, p.id) and f.user_b = greatest(actor_id, p.id)
    where p.finora_id = upper(btrim(finora_code)) and u.email_confirmed_at is not null and f.removed_at is null;
  if peer_id is null then raise exception using errcode = '42501', message = 'You can invite a verified Finora friend or share a link.'; end if;
  if finora_groups.group_role(group_key, peer_id) is not null then return; end if;
  update public.group_invitations i set status = 'revoked'
    where i.group_id = group_key and i.recipient_id = peer_id and i.status = 'pending' and i.expires_at <= clock_timestamp();
  insert into public.group_invitations (group_id, inviter_id, recipient_id, expires_at)
    values (group_key, actor_id, peer_id, now() + interval '7 days')
    on conflict (group_id, recipient_id) where status = 'pending' and recipient_id is not null do nothing;
end;
$$;

create function public.create_finora_group(payload jsonb, import_key text default null, friend_codes text[] default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
        g public.groups := finora_groups.metadata(payload);
        group_key uuid;
        code text;
begin
  if coalesce(cardinality(friend_codes), 0) > 50 then
    raise exception using errcode = '22023', message = 'Select at most 50 friends for this import.';
  end if;
  if import_key is not null then
    if import_key !~ '^[0-9a-f]{64}$' then raise exception using errcode = '22023', message = 'Invalid import reference.'; end if;
    perform pg_advisory_xact_lock(hashtextextended(actor_id::text || ':' || import_key, 0));
    select i.group_id into group_key from public.group_imports i where i.owner_id = actor_id and i.source_hash = import_key;
    if found then
      if finora_groups.group_role(group_key, actor_id) is null then
        raise exception using errcode = '55000', message = 'This local record was already made collaborative.';
      end if;
      return group_key;
    end if;
  end if;
  insert into public.groups (kind,name,description,emoji,color,start_date,end_date,created_by)
    values (g.kind,g.name,g.description,g.emoji,g.color,g.start_date,g.end_date,actor_id) returning id into group_key;
  insert into public.group_members (group_id,user_id,role) values (group_key,actor_id,'owner');
  if import_key is not null then
    insert into public.group_imports (owner_id,source_hash,group_id) values (actor_id,import_key,group_key);
  end if;
  for code in select distinct unnest(friend_codes) loop
    perform finora_groups.invite_friend(group_key, actor_id, code);
  end loop;
  return group_key;
end;
$$;

create function public.edit_finora_group(group_key uuid, expected_revision integer, payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
        g public.groups := finora_groups.metadata(payload);
begin
  perform finora_groups.lock_group(group_key);
  perform finora_groups.require_manager(group_key, actor_id);
  update public.groups set name = g.name, description = g.description, emoji = g.emoji, color = g.color,
    start_date = g.start_date, end_date = g.end_date, updated_at = now(), revision = revision + 1
    where id = group_key and revision = expected_revision and kind = g.kind;
  if not found then raise exception using errcode = '40001', message = 'Group details changed. Refresh and try again.'; end if;
end;
$$;

create function public.list_finora_groups() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
begin
  return jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'kind', g.kind, 'name', g.name,
      'description', g.description, 'emoji', g.emoji, 'color', g.color, 'start_date', g.start_date,
      'end_date', g.end_date, 'revision', g.revision, 'role', m.role) order by g.updated_at desc, g.id)
      from public.groups g join public.group_members m on m.group_id = g.id
      where m.user_id = actor_id and m.status = 'active' and g.archived_at is null), '[]'::jsonb),
    'invitations', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', g.name, 'kind', g.kind,
      'inviter', finora_social.card(p), 'expires_at', i.expires_at) order by i.created_at desc)
      from public.group_invitations i join public.groups g on g.id = i.group_id join public.profiles p on p.id = i.inviter_id
      where i.recipient_id = actor_id and i.status = 'pending' and i.expires_at > now() and g.archived_at is null
        and finora_groups.group_role(g.id, i.inviter_id) in ('owner','admin')
        and finora_groups.group_role(g.id, actor_id) is null), '[]'::jsonb));
end;
$$;

create function public.list_finora_group_members(group_key uuid) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
begin
  if finora_groups.group_role(group_key, actor_id) is null then
    raise exception using errcode = '42501', message = 'This group is unavailable.';
  end if;
  return query select jsonb_build_object('id', m.id, 'role', m.role, 'self', m.user_id = actor_id, 'person', finora_social.card(p))
    from public.group_members m join public.profiles p on p.id = m.user_id
    where m.group_id = group_key and m.status = 'active' order by p.display_name, m.id;
end;
$$;

create function public.invite_finora_group_friend(group_key uuid, finora_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
begin
  perform finora_groups.lock_group(group_key);
  perform finora_groups.require_manager(group_key, actor_id);
  perform finora_groups.invite_friend(group_key, actor_id, finora_code);
end;
$$;

create function public.create_finora_group_link(group_key uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
        code text := gen_random_uuid()::text;
begin
  perform finora_groups.lock_group(group_key);
  perform finora_groups.require_manager(group_key, actor_id);
  if (select count(*) from public.group_invitations where group_id = group_key and recipient_id is null
    and status = 'pending' and expires_at > clock_timestamp()) >= 10 then
    raise exception using errcode = '54000', message = 'This group already has 10 active invitation links.';
  end if;
  insert into public.group_invitations (group_id, inviter_id, code_hash, expires_at)
    values (group_key, actor_id, sha256(convert_to(code, 'UTF8')), now() + interval '7 days');
  return code;
end;
$$;

create function finora_groups.invitation(invitation_key uuid, invite_code text) returns public.group_invitations
language plpgsql stable set search_path = '' as $$
declare code text := lower(btrim(invite_code));
        result public.group_invitations;
begin
  if invite_code is null and invitation_key is not null then
    select * into result from public.group_invitations where id = invitation_key and recipient_id is not null;
  elsif invitation_key is null and code ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    select * into result from public.group_invitations where code_hash = sha256(convert_to(code, 'UTF8'));
  end if;
  return result;
end;
$$;

create function finora_groups.check_invitation(i public.group_invitations, actor_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if i.id is null or (i.recipient_id is not null and i.recipient_id <> actor_id) or i.inviter_id = actor_id
    or i.status <> 'pending' or i.expires_at <= clock_timestamp() or i.uses >= i.max_uses
    or exists (select 1 from public.group_members m where m.group_id = i.group_id and m.user_id = actor_id
      and m.status <> 'active' and m.left_at >= i.created_at)
    or coalesce(finora_groups.group_role(i.group_id, i.inviter_id), 'none') not in ('owner','admin') then
    raise exception using errcode = '22023', message = 'This invitation is invalid, expired, or already used.';
  end if;
end;
$$;

create function public.preview_finora_group_link(invite_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
        i public.group_invitations := finora_groups.invitation(null, invite_code);
        preview jsonb;
begin
  perform finora_groups.check_invitation(i, actor_id);
  if finora_groups.group_role(i.group_id, actor_id) is not null or exists
    (select 1 from public.group_invitation_responses where invitation_id = i.id and user_id = actor_id) then
    raise exception using errcode = '22023', message = 'You already belong to this group or responded to this invitation.';
  end if;
  select jsonb_build_object('name', g.name, 'kind', g.kind, 'expires_at', i.expires_at) into preview
    from public.groups g where g.id = i.group_id and g.archived_at is null;
  return preview;
end;
$$;

create function public.respond_finora_group_invitation(decision text, invitation_key uuid default null, invite_code text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
        i public.group_invitations := finora_groups.invitation(invitation_key, invite_code);
        previous text;
begin
  if decision is null or decision not in ('accepted', 'rejected') then
    raise exception using errcode = '22023', message = 'Choose accept or reject.';
  end if;
  if i.id is null or (i.recipient_id is not null and i.recipient_id <> actor_id) then
    raise exception using errcode = '22023', message = 'This invitation is invalid, expired, or already used.';
  end if;
  perform finora_groups.lock_group(i.group_id);
  select * into i from public.group_invitations where id = i.id for update;
  select r.decision into previous from public.group_invitation_responses r where r.invitation_id = i.id and r.user_id = actor_id;
  if previous = decision then
    if decision = 'rejected' then return null; end if;
    if finora_groups.group_role(i.group_id, actor_id) is not null then return i.group_id; end if;
    raise exception using errcode = '55000', message = 'You need a new invitation to rejoin this group.';
  end if;
  if previous is not null then raise exception using errcode = '55000', message = 'You already responded to this invitation.'; end if;
  perform finora_groups.check_invitation(i, actor_id);
  if finora_groups.group_role(i.group_id, actor_id) is not null then
    return case when decision = 'accepted' then i.group_id else null end;
  end if;
  insert into public.group_invitation_responses (invitation_id,user_id,decision) values (i.id,actor_id,decision);
  if decision = 'accepted' then
    insert into public.group_members (group_id,user_id,role) values (i.group_id,actor_id,'member')
      on conflict (group_id,user_id) do update set role = 'member', status = 'active', joined_at = now(), left_at = null;
    update public.group_invitations set uses = uses + 1, status = 'closed' where id = i.id;
    update public.group_invitations set status = 'revoked'
      where group_id = i.group_id and recipient_id = actor_id and status = 'pending';
    return i.group_id;
  end if;
  if i.recipient_id is not null then update public.group_invitations set status = 'closed' where id = i.id; end if;
  return null;
end;
$$;

create function public.manage_finora_group_member(group_key uuid, action text, member_key uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_groups.actor();
        actor_role text;
        member public.group_members;
begin
  perform finora_groups.lock_group(group_key);
  actor_role := finora_groups.group_role(group_key, actor_id);
  if actor_role is null then raise exception using errcode = '42501', message = 'This group is unavailable.'; end if;
  if action = 'leave' and member_key is null then
    if actor_role = 'owner' then
      if exists (select 1 from public.group_members where group_id = group_key and user_id <> actor_id and status = 'active') then
        raise exception using errcode = '55000', message = 'Transfer ownership before leaving this group.';
      end if;
      update public.groups set archived_at = now(), updated_at = now(), revision = revision + 1 where id = group_key;
      update public.group_invitations set status = 'revoked' where group_id = group_key and status = 'pending';
    end if;
    update public.group_members set status = 'left', left_at = clock_timestamp() where group_id = group_key and user_id = actor_id;
    update public.group_invitations set status = 'revoked'
      where group_id = group_key and inviter_id = actor_id and status = 'pending';
    return;
  end if;
  select * into member from public.group_members where id = member_key and group_id = group_key and status = 'active';
  if not found or member.user_id = actor_id or member.role = 'owner' then
    raise exception using errcode = '42501', message = 'This member cannot be changed.';
  end if;
  if action = 'remove' and (actor_role = 'owner' or (actor_role = 'admin' and member.role = 'member')) then
    update public.group_members set status = 'removed', left_at = clock_timestamp() where id = member.id;
  elsif action = 'role_admin' and actor_role = 'owner' then
    update public.group_members set role = 'admin' where id = member.id;
    return;
  elsif action = 'role_member' and actor_role = 'owner' then
    update public.group_members set role = 'member' where id = member.id;
  elsif action = 'transfer' and actor_role = 'owner' then
    update public.group_members set role = 'admin' where group_id = group_key and user_id = actor_id;
    update public.group_members set role = 'owner' where id = member.id;
    return;
  else
    raise exception using errcode = '42501', message = 'Your role cannot perform this action.';
  end if;
  update public.group_invitations set status = 'revoked'
    where group_id = group_key and inviter_id = member.user_id and status = 'pending';
end;
$$;

create function finora_groups.replace_deleted_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare successor uuid;
begin
  perform finora_groups.lock_group(old.group_id);
  if exists (select 1 from public.groups where id = old.group_id and archived_at is null) then
    select id into successor from public.group_members where group_id = old.group_id and status = 'active'
      order by (role = 'admin') desc, joined_at, id limit 1;
    if successor is null then
      update public.groups set archived_at = now(), updated_at = now(), revision = revision + 1 where id = old.group_id;
      update public.group_invitations set status = 'revoked' where group_id = old.group_id and status = 'pending';
    else
      update public.group_members set role = 'owner' where id = successor;
    end if;
  end if;
  return null;
end;
$$;

create trigger group_owner_deleted after delete on public.group_members for each row
  when (old.role = 'owner' and old.status = 'active') execute function finora_groups.replace_deleted_owner();

revoke execute on all functions in schema finora_groups from public, anon, authenticated;
grant execute on function finora_groups.verified(), finora_groups.active_member(uuid) to authenticated;
revoke execute on function public.create_finora_group(jsonb,text,text[]), public.edit_finora_group(uuid,integer,jsonb),
  public.list_finora_groups(), public.list_finora_group_members(uuid), public.invite_finora_group_friend(uuid,text),
  public.create_finora_group_link(uuid), public.preview_finora_group_link(text),
  public.respond_finora_group_invitation(text,uuid,text), public.manage_finora_group_member(uuid,text,uuid)
  from public, anon, authenticated;
grant execute on function public.create_finora_group(jsonb,text,text[]), public.edit_finora_group(uuid,integer,jsonb),
  public.list_finora_groups(), public.list_finora_group_members(uuid), public.invite_finora_group_friend(uuid,text),
  public.create_finora_group_link(uuid), public.preview_finora_group_link(text),
  public.respond_finora_group_invitation(text,uuid,text), public.manage_finora_group_member(uuid,text,uuid)
  to authenticated;

alter publication supabase_realtime add table public.groups, public.group_members;
