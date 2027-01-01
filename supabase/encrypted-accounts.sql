begin;
create table public.finora_vaults(
 owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 username text not null unique check(username ~ '^[a-z0-9_]{3,24}$'),
 wrapped text not null check(wrapped ~ '^v1[.][a-f0-9]{32}[.][a-f0-9]{48}[.][a-f0-9]{96}$')
);
alter table public.finora_vaults enable row level security;
revoke all on public.finora_vaults from public, anon, authenticated;
grant select,insert(username,wrapped) on public.finora_vaults to authenticated;
create policy vault_read on public.finora_vaults for select to authenticated using(owner=(select auth.uid()));
create policy vault_init on public.finora_vaults for insert to authenticated with check(owner=(select auth.uid()));
create function public.finora_login_email(handle text) returns text language sql stable security definer set search_path='' as $$
 select u.email::text from public.finora_vaults v join auth.users u on u.id=v.owner where v.username=handle and u.email_confirmed_at is not null
$$;
revoke all on function public.finora_login_email(text) from public,anon,authenticated;
grant execute on function public.finora_login_email(text) to service_role;
commit;
