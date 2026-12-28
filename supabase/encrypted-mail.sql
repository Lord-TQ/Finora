begin;
create schema finora_private;
revoke all on schema finora_private from public,anon,authenticated;
create table finora_private.boxes(address text primary key, created timestamptz default now());
create table finora_private.packets(
 seq bigint generated always as identity primary key,
 dest text not null references finora_private.boxes,
 origin text not null references finora_private.boxes,
 mid text not null, body text not null, created timestamptz default now(),
 unique(origin,mid,dest));
create index on finora_private.packets(dest,seq);
create index on finora_private.packets(origin,created);
alter table finora_private.boxes enable row level security;
alter table finora_private.packets enable row level security;
revoke all on all tables in schema finora_private from public,anon,authenticated;

create function public.finora_mail(token text, op text, cursor_id bigint default 0, packets jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me text := encode(sha256(convert_to(token,'UTF8')),'hex');
 p jsonb;
begin
 if token is null or token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid credential'; end if;
 if op='register' then
  perform pg_advisory_xact_lock(741395);
  if (select count(*) from finora_private.boxes where created>now()-interval '1 hour')>=100 then raise exception 'Registration limit'; end if;
  insert into finora_private.boxes values(me) on conflict do nothing;
  return to_jsonb(me);
 end if;
 if not exists(select from finora_private.boxes where address=me) then raise exception 'Unknown device'; end if;
 if op='read' then
  return coalesce((select jsonb_agg(t order by seq) from (
    select seq,origin,mid,body from finora_private.packets where dest=me and seq>cursor_id order by seq limit 100
  ) t),'[]'::jsonb);
 end if;
 if op is distinct from 'send' or jsonb_typeof(packets) is distinct from 'array' or jsonb_array_length(packets) not between 1 and 16 then raise exception 'Invalid batch'; end if;
 perform pg_advisory_xact_lock(741396);
 if (select count(*) from finora_private.packets where origin=me and created>now()-interval '1 hour')>=500 then raise exception 'Send limit'; end if;
 for p in select value from jsonb_array_elements(packets) loop
  if (p->>'mid') !~ '^[0-9a-f]{32}$' or (p->>'body') !~ '^[0-9a-f]+$' or length(p->>'body') not between 160 and 24000 then raise exception 'Invalid packet'; end if;
  insert into finora_private.packets(dest,origin,mid,body) values(p->>'dest',me,p->>'mid',p->>'body') on conflict do nothing;
 end loop;
 return to_jsonb(me);
end $$;
revoke all on function public.finora_mail(text,text,bigint,jsonb) from public,authenticated;
grant execute on function public.finora_mail(text,text,bigint,jsonb) to anon;
commit;
