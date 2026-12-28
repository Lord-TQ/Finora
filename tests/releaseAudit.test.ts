import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { createAccountService } from "../src/supabase/accounts";
import { createSharedQueue,SyncFailure } from "../src/sharedQueue";

test("a rejected refresh clears the expired account session without touching the ledger",async()=>{
  const sessionKey="finora-expiry-test";
  const encoded=(object:object)=>Buffer.from(JSON.stringify(object)).toString("base64url");
  const expired=Math.floor(Date.now()/1000)-120;
  const user={id:"expired-account",email:"expired@example.test",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{}};
  const persisted=new Map([["finora.device.v2","PRIVATE_LEDGER"],[sessionKey,JSON.stringify({
    access_token:`${encoded({alg:"HS256"})}.${encoded({sub:user.id,exp:expired})}.fixture`,refresh_token:"expired-fixture",
    token_type:"bearer",expires_at:expired,expires_in:3600,user,
  })]]);
  const calls:string[]=[];
  const service=createAccountService(createClient("https://example.test","public-test-key",{
    auth:{storageKey:sessionKey,autoRefreshToken:false,detectSessionInUrl:false,storage:{
      getItem:key=>persisted.get(key) ?? null,setItem:(key,value)=>{persisted.set(key,value);},removeItem:key=>{persisted.delete(key);},
    }},global:{fetch:async(input,init)=>{
      const url=new URL(String(input));calls.push(url.pathname+url.search);
      assert.equal(url.searchParams.get("grant_type"),"refresh_token");
      assert.deepEqual(JSON.parse(String(init?.body)),{refresh_token:"expired-fixture"});
      return Response.json({code:"refresh_token_not_found",msg:"Expired session"},{status:400,headers:{"x-supabase-api-version":"2024-01-01"}});
    }},
  }));
  await service.restoreSession().catch(error=>assert.equal(error.code,"refresh_token_not_found"));
  assert.equal(await service.restoreSession(),null);
  assert.ok(calls.length>0);
  assert.equal(persisted.has(sessionKey),false);
  assert.equal(persisted.get("finora.device.v2"),"PRIVATE_LEDGER");
});

test("a full 100-operation queue processes bounded foreground batches",async()=>{
  const storage=new Map<string,string>();
  const queue=createSharedQueue({getItem:async key=>storage.get(key) ?? null,setItem:async(key,value)=>{storage.set(key,value);}});
  const offline=async()=>{throw new SyncFailure("offline","retry");};
  const id=(n:number)=>n.toString(16).padStart(64,"0");
  for(let n=0;n<100;n++){
    await assert.rejects(queue.submit("alice",id(n),"create_finora_settlement",{recipient:"recipient",payment_amount:n+1},offline,()=>true));
    if(n<10)await queue.retry("alice",id(n));
  }
  await assert.rejects(queue.submit("alice",id(100),"create_finora_settlement",{recipient:"recipient",payment_amount:1},offline,()=>true),/Resolve some queued changes/);
  const sent:string[]=[];
  await queue.replay("alice",async row=>{sent.push(row.id);},()=>true);
  assert.deepEqual(sent,Array.from({length:10},(_,n)=>id(n)));
  assert.equal((await queue.list("alice")).length,90);
});
