create table public.shared_sync_receipts (
  account_id uuid not null references public.profiles(id) on delete cascade,
  operation_id text not null check(operation_id ~ '^[0-9a-f]{64}$'),
  command text not null,
  payload_hash bytea not null,
  result_id uuid,
  applied_at timestamptz not null default now(),
  primary key(account_id,operation_id)
);
alter table public.shared_sync_receipts enable row level security;
revoke all on public.shared_sync_receipts from public,anon,authenticated;

create function public.apply_finora_shared_operation(operation_id text,command text,payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=finora_groups.actor();
        receipt public.shared_sync_receipts;
        fingerprint bytea;
        result uuid;
        allowed text[];
begin
  allowed:=case command
    when 'save_finora_shared_expense' then array['details','shares','payer_code','group_key','expense_key','expected_revision']
    when 'respond_finora_shared_expense' then array['expense_key','expected_revision','action']
    when 'create_finora_settlement' then array['recipient','payment_amount','group_key']
    when 'respond_finora_settlement' then array['settlement_key','action']
    when 'create_finora_payment_request' then array['debtor','requested_amount','request_reason','group_key','payee_upi']
    when 'respond_finora_payment_request' then array['request_key','action']
    else null end;
  if allowed is null or operation_id is null or operation_id !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(payload) is distinct from 'object' or payload-allowed<>'{}'::jsonb
    or octet_length(payload::text)>16000 then raise invalid_parameter_value; end if;
  if command='respond_finora_payment_request' and payload->>'action'='initiated' then
    raise exception using errcode='22023',message='Open UPI while connected. The handoff cannot be queued.';
  end if;
  fingerprint:=sha256(convert_to(payload::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':sync:'||operation_id,0));
  select * into receipt from public.shared_sync_receipts r where r.account_id=actor and r.operation_id=apply_finora_shared_operation.operation_id;
  if found then
    if receipt.command<>command or receipt.payload_hash<>fingerprint then
      raise exception using errcode='22023',message='This operation ID was already used with different changes.';
    end if;
    return receipt.result_id;
  end if;
  case command
    when 'save_finora_shared_expense' then result:=public.save_finora_shared_expense(operation_id,payload->'details',payload->'shares',
      payload->>'payer_code',(payload->>'group_key')::uuid,(payload->>'expense_key')::uuid,(payload->>'expected_revision')::integer);
    when 'respond_finora_shared_expense' then perform public.respond_finora_shared_expense((payload->>'expense_key')::uuid,
      (payload->>'expected_revision')::integer,payload->>'action');
    when 'create_finora_settlement' then result:=public.create_finora_settlement(operation_id,(payload->>'recipient')::uuid,
      (payload->>'payment_amount')::bigint,(payload->>'group_key')::uuid);
    when 'respond_finora_settlement' then perform public.respond_finora_settlement((payload->>'settlement_key')::uuid,payload->>'action');
    when 'create_finora_payment_request' then result:=public.create_finora_payment_request(operation_id,(payload->>'debtor')::uuid,
      (payload->>'requested_amount')::bigint,payload->>'request_reason',(payload->>'group_key')::uuid,payload->>'payee_upi');
    when 'respond_finora_payment_request' then perform public.respond_finora_payment_request((payload->>'request_key')::uuid,payload->>'action');
  end case;
  insert into public.shared_sync_receipts(account_id,operation_id,command,payload_hash,result_id) values(actor,operation_id,command,fingerprint,result);
  return result;
end;
$$;
revoke execute on function public.apply_finora_shared_operation(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.apply_finora_shared_operation(text,text,jsonb) to authenticated;
