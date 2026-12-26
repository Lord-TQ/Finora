create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null check (display_name = btrim(display_name) and char_length(display_name) between 1 and 80),
  finora_id text not null unique default ('FN-' || upper(replace(gen_random_uuid()::text, '-', ''))),
  avatar_url text check (avatar_url is null or (char_length(avatar_url) <= 2048 and avatar_url like 'https://%')),
  created_at timestamptz not null default now()
);

create table public.private_profile_details (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$')
);

alter table public.profiles enable row level security;
alter table public.private_profile_details enable row level security;

revoke all on public.profiles, public.private_profile_details from public, anon, authenticated;
grant select on public.profiles, public.private_profile_details to authenticated;
grant insert (id, username, display_name, avatar_url) on public.profiles to authenticated;
grant update (username, display_name, avatar_url) on public.profiles to authenticated;
grant insert (user_id, phone) on public.private_profile_details to authenticated;
grant update (phone) on public.private_profile_details to authenticated;

create policy "Read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Create own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "Update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create policy "Read own private profile details" on public.private_profile_details
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own private profile details" on public.private_profile_details
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own private profile details" on public.private_profile_details
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
