import { z } from "zod";

const commands = z.enum(["save_finora_shared_expense","respond_finora_shared_expense","create_finora_settlement",
  "respond_finora_settlement","create_finora_payment_request","respond_finora_payment_request"]);
const operation = z.object({ id:z.string().regex(/^[a-f0-9]{64}$/),account:z.string().min(1),command:commands,
  payload:z.record(z.string(),z.unknown()),created:z.int(),attempts:z.int().nonnegative(),retryAt:z.int(),
  status:z.enum(["pending","failed","conflict"]),message:z.string().optional() });
export type SharedCommand = z.infer<typeof commands>;
export type QueuedOperation = z.infer<typeof operation>;
type Storage = { getItem:(key:string)=>Promise<string|null>; setItem:(key:string,value:string)=>Promise<void> };
type Send = (operation:QueuedOperation)=>Promise<unknown>;
const prefix="finora.shared.queue.v1.";
const fields:Record<SharedCommand,readonly string[]> = {
  save_finora_shared_expense:["details","shares","payer_code","group_key","expense_key","expected_revision"],
  respond_finora_shared_expense:["expense_key","expected_revision","action"],
  create_finora_settlement:["recipient","payment_amount","group_key"],
  respond_finora_settlement:["settlement_key","action"],
  create_finora_payment_request:["debtor","requested_amount","request_reason","group_key","payee_upi"],
  respond_finora_payment_request:["request_key","action"],
};

export class SyncFailure extends Error {
  constructor(message:string, readonly disposition:"retry"|"failed"|"conflict") { super(message); }
}

function approvedPayload(command:SharedCommand, input:Record<string,unknown>) {
  const result=Object.fromEntries(fields[command].filter(field=>Object.hasOwn(input,field)).map(field=>[field,input[field]]));
  if (command==="save_finora_shared_expense") {
    result.details=z.object({title:z.string(),category:z.string(),spent_on:z.string(),amount:z.int(),split_method:z.string()}).parse(result.details);
    result.shares=z.array(z.object({finora_id:z.string(),amount:z.int()})).max(50).parse(result.shares);
  }
  for (const key of ['group_key','expense_key','payer_code','settlement_key','request_key','recipient','debtor','request_reason','payee_upi','action']) {
    if (Object.hasOwn(result,key)) result[key]=z.string().max(200).nullable().parse(result[key]);
  }
  for (const key of ['expected_revision','requested_amount','payment_amount']) {
    if (Object.hasOwn(result,key)) result[key]=z.int().positive().nullable().parse(result[key]);
  }
  if (JSON.stringify(result).length>16000) throw new Error("This shared operation is too large.");
  return result;
}

export function createSharedQueue(storage:Storage) {
  const locks=new Map<string,Promise<unknown>>();
  const listeners=new Set<()=>void>();
  function serialize<T>(account:string, work:()=>Promise<T>) {
    const task=(locks.get(account) ?? Promise.resolve()).catch(()=>{}).then(work);
    locks.set(account,task);
    const cleanup=()=>{if(locks.get(account)===task)locks.delete(account);};
    void task.then(cleanup,cleanup);
    return task;
  }
  async function list(account:string) {
    const json=await storage.getItem(prefix+account);
    if (!json) return [];
    return z.array(operation).parse(JSON.parse(json)).filter(item=>item.account===account);
  }
  async function write(account:string, rows:QueuedOperation[]) {
    await storage.setItem(prefix+account,JSON.stringify(rows));
    for(const notify of listeners) notify();
  }
  async function attempt(account:string, rows:QueuedOperation[], row:QueuedOperation, send:Send, active:()=>boolean) {
    if(!active()) throw new Error("These changes are waiting for their original account.");
    let result:unknown;
    try { result=await send(row); }
    catch(reason) {
      const failure=reason instanceof SyncFailure?reason:new SyncFailure("Could not reach Finora.","retry");
      const attempts=row.attempts+1;
      const retry=failure.disposition==="retry" && attempts<7;
      const status=retry?"pending":failure.disposition==="conflict"?"conflict":"failed";
      const message=retry?"Saved on this device. Finora will retry when connected.":failure.disposition==="retry"
        ?"Automatic retries paused. Review the operation before retrying.":failure.message;
      await write(account,rows.map(item=>item.id===row.id ? {...row,attempts,status,retryAt:Date.now()+Math.min(30_000*2**(attempts-1),900_000),message} : item));
      throw new SyncFailure(message,retry?"retry":failure.disposition==="conflict"?"conflict":"failed");
    }
    await write(account,rows.filter(item=>item.id!==row.id));
    return result;
  }
  return {
    list,
    subscribe(callback:()=>void) {listeners.add(callback);return ()=>{listeners.delete(callback);};},
    submit(account:string,id:string,command:SharedCommand,payload:Record<string,unknown>,send:Send,active:()=>boolean) {
      const approved=approvedPayload(command,payload);
      return serialize(account,async()=>{
        if(!active()) throw new Error("Sign in to the original account before sending changes.");
        const rows=await list(account);
        const existing=rows.find(item=>item.id===id);
        if(existing && (existing.command!==command || JSON.stringify(existing.payload)!==JSON.stringify(approved))) {
          throw new Error("A version of this change is already saved. Review it in Settings before replacing it.");
        }
        if(existing?.status!==undefined && existing.status!=="pending") throw new Error(existing.message ?? "Review this operation in Settings.");
        const row=existing ?? operation.parse({id,account,command,payload:approved,created:Date.now(),attempts:0,retryAt:0,status:"pending"});
        if(!existing && rows.length>=100) throw new Error("Resolve some queued changes before adding more.");
        const next=existing?rows:[...rows,row];
        if(!existing) await write(account,next);
        return attempt(account,next,row,send,active);
      });
    },
    replay(account:string,send:Send,active:()=>boolean) {
      return serialize(account,async()=>{
        let rows=await list(account);
        const due=rows.filter(row=>row.status==="pending" && row.retryAt<=Date.now()).slice(0,10);
        for(const row of due) {
          if(!active()) break;
          try {await attempt(account,rows,row,send,active);}
          catch(reason) {if(reason instanceof SyncFailure && reason.disposition==="retry") break;}
          rows=await list(account);
        }
      });
    },
    discard(account:string,id:string) {
      return serialize(account,async()=>write(account,(await list(account)).filter(row=>row.id!==id)));
    },
    retry(account:string,id:string,revision?:number) {
      return serialize(account,async()=>write(account,(await list(account)).map(row=>row.id===id?{
        ...row,...(revision===undefined?{}:{payload:{...row.payload,expected_revision:revision}}),status:"pending",attempts:0,retryAt:0,message:undefined,
      }:row)));
    },
  };
}
