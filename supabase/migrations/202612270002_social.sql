create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (sender_id <> receiver_id)
);
create unique index friend_requests_pending_pair on public.friend_requests
  (least(sender_id, receiver_id), greatest(sender_id, receiver_id)) where status = 'pending';
create index friend_requests_sender on public.friend_requests (sender_id, status, created_at);
create index friend_requests_receiver on public.friend_requests (receiver_id, status, created_at);

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check (user_a < user_b),
  unique (user_a, user_b)
);
create index friendships_user_b on public.friendships (user_b);

create table public.friend_invitations (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  code_hash bytea not null unique,
  expires_at timestamptz not null,
  max_uses integer not null check (max_uses between 1 and 10),
  uses integer not null default 0 check (uses between 0 and max_uses),
  created_at timestamptz not null default now()
);
create index friend_invitations_inviter on public.friend_invitations (inviter_id, created_at);

create table public.friend_invitation_redemptions (
  invitation_id uuid not null references public.friend_invitations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (invitation_id, user_id)
);
create index friend_invitation_redemptions_user on public.friend_invitation_redemptions (user_id);

alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.friend_invitations enable row level security;
alter table public.friend_invitation_redemptions enable row level security;

revoke all on public.friend_requests, public.friendships, public.friend_invitations,
  public.friend_invitation_redemptions from public, anon, authenticated;
grant select on public.friend_requests, public.friendships to authenticated;
create policy "Read own friend requests" on public.friend_requests for select to authenticated
  using ((select auth.uid()) in (sender_id, receiver_id));
create policy "Read own friendships" on public.friendships for select to authenticated
  using ((select auth.uid()) in (user_a, user_b));

create schema if not exists finora_social;
revoke all on schema finora_social from public, anon, authenticated;

create function finora_social.actor() returns uuid
language plpgsql stable set search_path = '' as $$
declare actor_id uuid := auth.uid();
begin
  if actor_id is null or not exists (select 1 from public.profiles where id = actor_id) then
    raise exception using errcode = '42501', message = 'Set up your online profile first.';
  end if;
  return actor_id;
end;
$$;

create function finora_social.card(profile public.profiles) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('username', profile.username, 'display_name', profile.display_name,
    'finora_id', profile.finora_id, 'avatar_url', profile.avatar_url);
$$;

create function finora_social.lock_pair(first_user uuid, second_user uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(least(first_user, second_user)::text || greatest(first_user, second_user)::text, 0));
$$;

create function finora_social.activate_friendship(first_user uuid, second_user uuid) returns void
language sql set search_path = '' as $$
  insert into public.friendships (user_a, user_b) values (least(first_user, second_user), greatest(first_user, second_user))
  on conflict (user_a, user_b) do update set removed_at = null, created_at = now();
$$;

create function finora_social.connect(actor_id uuid, peer_id uuid) returns text
language plpgsql set search_path = '' as $$
declare pending public.friend_requests%rowtype;
begin
  if peer_id is null then raise exception using errcode = '22023', message = 'Finora user not found.'; end if;
  if actor_id = peer_id then raise exception using errcode = '22023', message = 'You cannot send a request to yourself.'; end if;
  perform finora_social.lock_pair(actor_id, peer_id);
  if exists (select 1 from public.friendships where user_a = least(actor_id, peer_id)
    and user_b = greatest(actor_id, peer_id) and removed_at is null) then
    return 'already_friends';
  end if;
  select * into pending from public.friend_requests where least(sender_id, receiver_id) = least(actor_id, peer_id)
    and greatest(sender_id, receiver_id) = greatest(actor_id, peer_id) and status = 'pending';
  if found then
    if pending.sender_id = actor_id then return 'already_pending'; end if;
    update public.friend_requests set status = 'accepted', updated_at = now() where id = pending.id;
    perform finora_social.activate_friendship(actor_id, peer_id);
    return 'accepted';
  end if;
  insert into public.friend_requests (sender_id, receiver_id) values (actor_id, peer_id);
  return 'pending';
end;
$$;

create function public.search_finora_people(query_text text) returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor_id uuid := finora_social.actor();
        needle text := lower(btrim(coalesce(query_text, '')));
begin
  if needle !~ '^[a-z0-9_]{3,24}$' and needle !~ '^fn-[a-f0-9]{32}$' then return; end if;
  return query select finora_social.card(p) from public.profiles p
    where p.id <> actor_id and (
      (needle ~ '^fn-' and p.finora_id = upper(needle))
      or (needle !~ '^fn-' and starts_with(p.username, needle)))
    order by (p.username = needle) desc, p.username limit 20;
end;
$$;

create function public.list_finora_connections() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare actor_id uuid := finora_social.actor();
begin
  return jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'person', finora_social.card(p)) order by p.display_name, p.username)
      from public.friendships f join public.profiles p on p.id = case when f.user_a = actor_id then f.user_b else f.user_a end
      where actor_id in (f.user_a, f.user_b) and f.removed_at is null), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'direction',
      case when r.sender_id = actor_id then 'sent' else 'incoming' end, 'person', finora_social.card(p)) order by r.created_at desc, r.id)
      from public.friend_requests r join public.profiles p on p.id = case when r.sender_id = actor_id then r.receiver_id else r.sender_id end
      where actor_id in (r.sender_id, r.receiver_id) and r.status = 'pending'), '[]'::jsonb));
end;
$$;

create function public.send_finora_friend_request(finora_code text) returns text
language sql security definer set search_path = '' as $$
  select finora_social.connect(finora_social.actor(), (select id from public.profiles where finora_id = upper(btrim(finora_code))));
$$;

create function public.resolve_finora_friend_request(request_id uuid, decision text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_social.actor();
        request public.friend_requests%rowtype;
begin
  select * into request from public.friend_requests where id = request_id and actor_id in (sender_id, receiver_id);
  if not found then raise exception using errcode = '42501', message = 'Friend request is unavailable.'; end if;
  perform finora_social.lock_pair(request.sender_id, request.receiver_id);
  select * into request from public.friend_requests where id = request_id;
  if not found or not coalesce(((decision in ('accepted', 'rejected') and actor_id = request.receiver_id)
    or (decision = 'cancelled' and actor_id = request.sender_id)), false) then
    raise exception using errcode = '42501', message = 'This action is unavailable for this request.';
  end if;
  if request.status = decision then return; end if;
  if request.status <> 'pending' then raise exception using errcode = '55000', message = 'This request has already changed.'; end if;
  update public.friend_requests set status = decision, updated_at = now() where id = request_id;
  if decision = 'accepted' then perform finora_social.activate_friendship(request.sender_id, request.receiver_id); end if;
end;
$$;

create function public.remove_finora_friend(friendship_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_social.actor();
        friendship public.friendships%rowtype;
begin
  select * into friendship from public.friendships where id = friendship_id and actor_id in (user_a, user_b);
  if not found then raise exception using errcode = '42501', message = 'Friendship is unavailable.'; end if;
  perform finora_social.lock_pair(friendship.user_a, friendship.user_b);
  update public.friendships set removed_at = now() where id = friendship_id and removed_at is null;
end;
$$;

create function public.create_finora_friend_invitation() returns text
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_social.actor();
        invite_code text := gen_random_uuid()::text;
begin
  perform finora_social.lock_pair(actor_id, actor_id);
  if (select count(*) from public.friend_invitations where inviter_id = actor_id and expires_at > now() and uses < max_uses) >= 10 then
    raise exception using errcode = '54000', message = 'You have 10 active invitations. Share an existing link or wait for one to expire.';
  end if;
  insert into public.friend_invitations (inviter_id, code_hash, expires_at, max_uses)
    values (actor_id, sha256(convert_to(invite_code, 'UTF8')), now() + interval '7 days', 1);
  return invite_code;
end;
$$;

create function public.redeem_finora_friend_invitation(invite_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := finora_social.actor();
        invitation public.friend_invitations%rowtype;
        code text := lower(btrim(coalesce(invite_code, '')));
        outcome text;
begin
  if code !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception using errcode = '22023', message = 'This invitation is invalid.';
  end if;
  select * into invitation from public.friend_invitations where code_hash = sha256(convert_to(code, 'UTF8')) for update;
  if not found then raise exception using errcode = '22023', message = 'This invitation is invalid.'; end if;
  if actor_id = invitation.inviter_id then raise exception using errcode = '22023', message = 'You cannot use your own invitation.'; end if;
  if exists (select 1 from public.friend_invitation_redemptions where invitation_id = invitation.id and user_id = actor_id) then
    return 'already_redeemed';
  end if;
  if invitation.expires_at <= now() or invitation.uses >= invitation.max_uses then
    raise exception using errcode = '22023', message = 'This invitation expired or has already been used.';
  end if;
  outcome := finora_social.connect(actor_id, invitation.inviter_id);
  if outcome in ('pending', 'accepted') then
    insert into public.friend_invitation_redemptions (invitation_id, user_id) values (invitation.id, actor_id);
    update public.friend_invitations set uses = uses + 1 where id = invitation.id;
  end if;
  return outcome;
end;
$$;

revoke execute on all functions in schema finora_social from public, anon, authenticated;
revoke execute on function public.search_finora_people(text), public.list_finora_connections(),
  public.send_finora_friend_request(text), public.resolve_finora_friend_request(uuid, text),
  public.remove_finora_friend(uuid), public.create_finora_friend_invitation(), public.redeem_finora_friend_invitation(text)
  from public, anon, authenticated;
grant execute on function public.search_finora_people(text), public.list_finora_connections(),
  public.send_finora_friend_request(text), public.resolve_finora_friend_request(uuid, text),
  public.remove_finora_friend(uuid), public.create_finora_friend_invitation(), public.redeem_finora_friend_invitation(text)
  to authenticated;

alter publication supabase_realtime add table public.friend_requests, public.friendships;
