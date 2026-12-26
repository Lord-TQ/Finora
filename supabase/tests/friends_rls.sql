-- Run after the profile and social migrations in a disposable database.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-00000000000c');
insert into public.profiles (id, username, display_name, finora_id) values
  ('00000000-0000-4000-8000-00000000000a', 'audit_alice', 'Alice', 'FN-0000000000000000000000000000000A'),
  ('00000000-0000-4000-8000-00000000000b', 'audit_bob', 'Bob', 'FN-0000000000000000000000000000000B'),
  ('00000000-0000-4000-8000-00000000000c', 'audit_carol', 'Carol', 'FN-0000000000000000000000000000000C');
insert into public.private_profile_details (user_id, phone)
 values ('00000000-0000-4000-8000-00000000000b', '+910000000001');
insert into public.friend_invitations (inviter_id, code_hash, expires_at, max_uses)
 values ('00000000-0000-4000-8000-00000000000b',
   sha256(convert_to('61b88936-5449-49ae-9a9a-79e68cb55e97', 'UTF8')), now() - interval '1 second', 1);

set local role anon;
do $$
begin
  begin
    perform public.search_finora_people('audit');
    raise exception 'Anonymous search succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.friend_requests;
    raise exception 'Anonymous request read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.create_finora_friend_invitation();
    raise exception 'Anonymous invite creation succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.friendships;
    raise exception 'Anonymous friendship read succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
do $$
declare card jsonb;
begin
  select result into card from public.search_finora_people('AUDIT_BO') result;
  if card is null or card->>'display_name' <> 'Bob' or card ?| array['phone','email','id'] then
    raise exception 'Public search projection or case-insensitive prefix is incorrect';
  end if;
  if (select count(*) from public.search_finora_people('fn-0000000000000000000000000000000b')) <> 1 then
    raise exception 'Finora ID search failed';
  end if;
  if exists (select 1 from public.search_finora_people('audit_ali')) or
     exists (select 1 from public.search_finora_people('au')) or
     exists (select 1 from public.private_profile_details) then
    raise exception 'Self, short search, or private profile was exposed';
  end if;
  begin
    perform public.send_finora_friend_request('FN-0000000000000000000000000000000A');
    raise exception 'A self-request was allowed';
  exception when invalid_parameter_value then null;
  end;
  begin
    insert into public.friend_requests (sender_id, receiver_id) values
      ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c');
    raise exception 'A direct request write was allowed';
  exception when insufficient_privilege then null;
  end;
  if public.send_finora_friend_request('FN-0000000000000000000000000000000B') <> 'pending' then
    raise exception 'Initial request was not pending';
  end if;
  if public.send_finora_friend_request('FN-0000000000000000000000000000000B') <> 'already_pending' then
    raise exception 'Duplicate request behavior is incorrect';
  end if;
end $$;
select set_config('finora.request_id', (select id::text from public.friend_requests where status = 'pending'), true);
do $$
begin
  begin
    perform public.resolve_finora_friend_request(current_setting('finora.request_id')::uuid, 'accepted');
    raise exception 'Sender could accept';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.friend_invitations;
    raise exception 'Client could read invitation hashes';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000c', true);
do $$
begin
  if exists (select 1 from public.friend_requests) or jsonb_array_length(public.list_finora_connections()->'requests') <> 0 then
    raise exception 'Unrelated account saw a request';
  end if;
  begin
    perform public.resolve_finora_friend_request(current_setting('finora.request_id')::uuid, 'rejected');
    raise exception 'Unrelated account modified request';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', true);
do $$
begin
  begin
    perform public.resolve_finora_friend_request(current_setting('finora.request_id')::uuid, 'cancelled');
    raise exception 'Receiver could cancel';
  exception when insufficient_privilege then null;
  end;
  perform public.resolve_finora_friend_request(current_setting('finora.request_id')::uuid, 'rejected');
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
select public.send_finora_friend_request('FN-0000000000000000000000000000000B');
select set_config('finora.request_id', (select id::text from public.friend_requests where status = 'pending'), true);
select public.resolve_finora_friend_request(current_setting('finora.request_id')::uuid, 'cancelled');
select public.send_finora_friend_request('FN-0000000000000000000000000000000B');
select set_config('finora.request_id', (select id::text from public.friend_requests where status = 'pending'), true);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', true);
select public.resolve_finora_friend_request(current_setting('finora.request_id')::uuid, 'accepted');
select public.resolve_finora_friend_request(current_setting('finora.request_id')::uuid, 'accepted');
select set_config('finora.friendship_id', (select id::text from public.friendships where removed_at is null), true);
do $$
begin
  if jsonb_array_length(public.list_finora_connections()->'friends') <> 1 then
    raise exception 'Acceptance did not create exactly one friendship';
  end if;
  begin
    delete from public.friendships;
    raise exception 'Client could delete friendships directly';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000c', true);
do $$
begin
  if exists (select 1 from public.friendships) then raise exception 'Unrelated account saw a friendship'; end if;
  begin
    perform public.remove_finora_friend(current_setting('finora.friendship_id')::uuid);
    raise exception 'Unrelated account removed a friendship';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.redeem_finora_friend_invitation('61b88936-5449-49ae-9a9a-79e68cb55e97');
    raise exception 'Expired invitation was usable';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.redeem_finora_friend_invitation('not-a-token');
    raise exception 'Invalid invitation was usable';
  exception when invalid_parameter_value then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
select public.remove_finora_friend(current_setting('finora.friendship_id')::uuid);
do $$
begin
  if jsonb_array_length(public.list_finora_connections()->'friends') <> 0 then
    raise exception 'Removed friend remained in the list';
  end if;
end $$;
select set_config('finora.invite_code', public.create_finora_friend_invitation(), true);
do $$
begin
  begin
    perform public.redeem_finora_friend_invitation(current_setting('finora.invite_code'));
    raise exception 'Self-invitation was usable';
  exception when invalid_parameter_value then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000b', true);
do $$
begin
  if public.redeem_finora_friend_invitation(current_setting('finora.invite_code')) <> 'pending' then
    raise exception 'Invitation redemption did not create a request';
  end if;
  if public.redeem_finora_friend_invitation(current_setting('finora.invite_code')) <> 'already_redeemed' then
    raise exception 'Invitation retry was not idempotent';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000c', true);
do $$
begin
  begin
    perform public.redeem_finora_friend_invitation(current_setting('finora.invite_code'));
    raise exception 'Consumed invitation was reusable by another person';
  exception when invalid_parameter_value then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000000a', true);
do $$
begin
  if public.send_finora_friend_request('FN-0000000000000000000000000000000B') <> 'accepted' then
    raise exception 'Reciprocal request was not accepted';
  end if;
  if (select count(*) from public.friendships where removed_at is null) <> 1 or
     (select count(*) from public.friend_requests where status = 'pending') <> 0 then
    raise exception 'Reciprocal request did not reconcile to a single friendship';
  end if;
end $$;
rollback;
select 'Friends search, lifecycle, invitations, and RLS passed' as result;
