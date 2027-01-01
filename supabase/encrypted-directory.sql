begin;
create table finora_private.directory(owner uuid primary key references public.finora_vaults(owner) on delete cascade, route text unique not null, pub text not null check(pub ~ '^[0-9a-f]{64}$'));
alter table finora_private.directory enable row level security;
revoke all on finora_private.directory from public,anon,authenticated;
create function public.finora_directory(handle text default null, credential text default null, pubkey text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); addr text:=encode(sha256(convert_to(credential,'UTF8')),'hex');
begin
 if actor is null or not exists(select from public.finora_vaults where owner=actor) then raise exception 'Account required'; end if;
 if credential is not null then
  if not exists(select from finora_private.boxes where address=addr) then raise exception 'Unknown mailbox'; end if;
  insert into finora_private.directory values(actor,addr,pubkey) on conflict(owner) do nothing;
  if not exists(select from finora_private.directory where owner=actor and route=addr and pub=pubkey) then raise exception 'Identity mismatch'; end if;
 end if;
 return (select jsonb_build_object('name',v.username,'id',d.route||d.pub) from finora_private.directory d join public.finora_vaults v using(owner) where case when handle is null then d.owner=actor else v.username=lower(trim(handle)) end);
end $$;
revoke all on function public.finora_directory(text,text,text) from public,anon;
grant execute on function public.finora_directory(text,text,text) to authenticated;
commit;
