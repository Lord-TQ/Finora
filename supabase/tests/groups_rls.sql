-- Run with psql against a disposable database after applying all migrations.
begin;
insert into auth.users (id, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000001a', now()), ('00000000-0000-4000-8000-00000000001b', now()),
  ('00000000-0000-4000-8000-00000000001c', now()), ('00000000-0000-4000-8000-00000000001d', now()),
  ('00000000-0000-4000-8000-00000000001e', now()), ('00000000-0000-4000-8000-00000000001f', null);
insert into public.profiles (id, username, display_name, finora_id)
select id, 'group_audit_' || right(id::text, 1), 'Group audit ' || right(id::text, 1),
  'FN-' || upper(replace(id::text, '-', '')) from auth.users where id::text like '00000000-0000-4000-8000-00000000001%';
insert into public.private_profile_details (user_id, phone) values ('00000000-0000-4000-8000-00000000001a', '+910000000001');
insert into public.friendships (user_a, user_b)
values ('00000000-0000-4000-8000-00000000001a', '00000000-0000-4000-8000-00000000001b');

set local role anon;
do $$
begin
  begin
    perform * from public.groups;
    raise exception 'Anonymous group read succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform public.list_finora_groups();
    raise exception 'Anonymous group RPC succeeded';
  exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001f';
do $$
begin
  begin
    perform public.list_finora_groups();
    raise exception 'Unverified profile received access';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001a';
select set_config('finora.group_payload', '{"kind":"group","name":"Import Test","description":"Context","emoji":"G","color":"#729d79","start_date":null,"end_date":null}', true);
select set_config('finora.group_id', public.create_finora_group(current_setting('finora.group_payload')::jsonb,
  repeat('a', 64), array['FN-0000000000004000800000000000001B'])::text, true);
select set_config('finora.trip_id', public.create_finora_group(
  '{"kind":"trip","name":"Lonavala","description":"December","emoji":"T","color":"#a5aaac","start_date":"2026-12-01","end_date":"2026-12-03"}')::text,true);
do $$
declare group_id uuid := current_setting('finora.group_id')::uuid;
        trip_id uuid := current_setting('finora.trip_id')::uuid;
        payload jsonb := current_setting('finora.group_payload')::jsonb;
begin
  if public.create_finora_group(payload, repeat('a', 64)) <> group_id then
    raise exception 'Import replay created a duplicate';
  end if;
  if (select count(*) from public.groups) <> 2 or
    (select count(*) from public.list_finora_group_members(group_id)) <> 1 then
    raise exception 'Create did not provision exactly the verified owner';
  end if;
  perform public.edit_finora_group(trip_id, 1, '{"kind":"trip","name":"Updated trip","emoji":"T","color":"#a5aaac","start_date":"2026-12-02","end_date":"2026-12-04"}');
  if not exists (select 1 from public.groups where id = trip_id and name = 'Updated trip'
    and start_date = date '2026-12-02' and end_date = date '2026-12-04' and revision = 2) then
    raise exception 'Trip edits were not persisted';
  end if;
  perform public.edit_finora_group(group_id, 1, payload || '{"name":"Renamed group"}');
  begin
    perform public.edit_finora_group(group_id, 1, payload);
    raise exception 'A stale revision overwrote the group';
  exception when serialization_failure then null; end;
  begin
    perform public.create_finora_group(payload || '{"expenses":[42]}');
    raise exception 'Group metadata accepted financial fields';
  exception when invalid_parameter_value then null; end;
  begin
    update public.groups set name = 'Changed directly';
    raise exception 'Group client bypassed its mutation function';
  exception when insufficient_privilege then null; end;
  begin
    perform public.invite_finora_group_friend(group_id, 'FN-0000000000004000800000000000001C');
    raise exception 'Direct invitation accepted a nonfriend';
  exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001b';
select set_config('finora.invite_id', public.list_finora_groups()->'invitations'->0->>'id', true);
do $$
begin
  if current_setting('finora.invite_id') = '' or exists (select 1 from public.groups) or exists (select 1 from public.group_members) then
    raise exception 'Pending invitation or friendship granted membership';
  end if;
  begin
    insert into public.group_members (group_id,user_id,role)
      values (current_setting('finora.group_id')::uuid, auth.uid(), 'owner');
    raise exception 'User added themselves to a group';
  exception when insufficient_privilege then null; end;
  perform public.respond_finora_group_invitation('rejected', current_setting('finora.invite_id')::uuid);
  if jsonb_array_length(public.list_finora_groups()->'invitations') <> 0 then
    raise exception 'Rejected direct invitation remained pending';
  end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001a';
select public.invite_finora_group_friend(current_setting('finora.group_id')::uuid, 'FN-0000000000004000800000000000001B');
select set_config('finora.link_code', public.create_finora_group_link(current_setting('finora.group_id')::uuid), true);
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001b';
select set_config('finora.invite_id', public.list_finora_groups()->'invitations'->0->>'id', true);

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001c';
do $$
begin
  if exists (select 1 from public.groups) or exists (select 1 from public.group_members) then
    raise exception 'Unrelated user could read groups or memberships';
  end if;
  begin
    perform public.list_finora_group_members(current_setting('finora.group_id')::uuid);
    raise exception 'Unrelated user could look up members';
  exception when insufficient_privilege then null; end;
  begin
    perform public.respond_finora_group_invitation('accepted', current_setting('finora.invite_id')::uuid);
    raise exception 'Another user was able to consume a personal invitation';
  exception when invalid_parameter_value then null; end;
  begin
    perform * from public.group_invitations;
    raise exception 'Invitation hashes were exposed';
  exception when insufficient_privilege then null; end;
  if (public.preview_finora_group_link(current_setting('finora.link_code'))->>'name') <> 'Renamed group' then
    raise exception 'Invitation preview failed';
  end if;
  perform public.respond_finora_group_invitation('rejected', invite_code => current_setting('finora.link_code'));
  if exists (select 1 from public.groups) then raise exception 'Rejecting a link joined the group'; end if;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001b';
do $$
declare gid uuid := current_setting('finora.group_id')::uuid;
begin
  if public.respond_finora_group_invitation('accepted', current_setting('finora.invite_id')::uuid) <> gid then
    raise exception 'Direct acceptance did not return the joined group';
  end if;
  if (select count(*) from public.groups) <> 1 or (select count(*) from public.list_finora_group_members(gid)) <> 2
    or exists (select 1 from public.private_profile_details) then
    raise exception 'Member access or private profile rules failed';
  end if;
  begin
    perform public.edit_finora_group(gid, 2, current_setting('finora.group_payload')::jsonb);
    raise exception 'A member could edit group details';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_finora_group_link(gid);
    raise exception 'A member could issue a group link';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('finora.bob_member', (select id::text from public.group_members where group_id = current_setting('finora.group_id')::uuid and user_id = auth.uid()), true);

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001d';
select public.respond_finora_group_invitation('accepted', invite_code => current_setting('finora.link_code'));
select set_config('finora.dan_member', (select id::text from public.group_members where group_id = current_setting('finora.group_id')::uuid and user_id = auth.uid()), true);
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001e';
do $$
begin
  begin
    perform public.respond_finora_group_invitation('accepted', invite_code => current_setting('finora.link_code'));
    raise exception 'A consumed link accepted another account';
  exception when invalid_parameter_value then null; end;
end $$;

reset role;
insert into public.group_invitations (group_id,inviter_id,code_hash,expires_at)
values (current_setting('finora.group_id')::uuid,'00000000-0000-4000-8000-00000000001a',
  sha256(convert_to('61b88936-5449-49ae-9a9a-79e68cb55e97','UTF8')),now() - interval '1 second');
set local role authenticated;
do $$
begin
  begin
    perform public.preview_finora_group_link('61b88936-5449-49ae-9a9a-79e68cb55e97');
    raise exception 'An expired group link was valid';
  exception when invalid_parameter_value then null; end;
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001a';
select public.manage_finora_group_member(current_setting('finora.group_id')::uuid, 'role_admin', current_setting('finora.bob_member')::uuid);
do $$
begin
  begin
    perform public.manage_finora_group_member(current_setting('finora.group_id')::uuid, 'leave');
    raise exception 'An owner left with no successor';
  exception when object_not_in_prerequisite_state then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001b';
select public.edit_finora_group(current_setting('finora.group_id')::uuid, 2, current_setting('finora.group_payload')::jsonb);
select set_config('finora.stale_link', public.create_finora_group_link(current_setting('finora.group_id')::uuid), true);
select public.manage_finora_group_member(current_setting('finora.group_id')::uuid, 'remove', current_setting('finora.dan_member')::uuid);
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001d';
do $$
begin
  if exists (select 1 from public.groups) or
    (select count(*) from public.group_members where status = 'removed' and user_id = auth.uid()) <> 1
    or jsonb_array_length(public.list_finora_groups()->'groups') <> 0 then
    raise exception 'Removed member retained group access or lost their own removal signal';
  end if;
  begin
    perform public.list_finora_group_members(current_setting('finora.group_id')::uuid);
    raise exception 'Removed member can still read membership';
  exception when insufficient_privilege then null; end;
  begin
    perform public.respond_finora_group_invitation('accepted', invite_code => current_setting('finora.stale_link'));
    raise exception 'Removed member rejoined using a previously issued unused link';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.respond_finora_group_invitation('accepted', invite_code => current_setting('finora.link_code'));
    raise exception 'Removed member reused their previous invitation';
  exception when object_not_in_prerequisite_state then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001a';
select public.manage_finora_group_member(current_setting('finora.group_id')::uuid, 'transfer', current_setting('finora.bob_member')::uuid);
select public.manage_finora_group_member(current_setting('finora.group_id')::uuid, 'leave');
set local request.jwt.claim.sub = '00000000-0000-4000-8000-00000000001b';
select public.manage_finora_group_member(current_setting('finora.group_id')::uuid, 'leave');
do $$
begin
  if exists (select 1 from public.groups) then raise exception 'Last owner did not archive their group'; end if;
end $$;

rollback;
select 'Group and trip lifecycle, consent, and access policies passed' as result;
