import assert from "node:assert/strict";
import test from "node:test";
import { createSharedQueue,SyncFailure } from "../src/sharedQueue";

function fixture() {
  const values=new Map([["finora.device.v2","PRIVATE_LEDGER"]]);
  const storage={ getItem:async(key:string)=>values.get(key) ?? null,setItem:async(key:string,value:string)=>{values.set(key,value);} };
  return {values,storage};
}

test("an offline confirmed write survives restart and another account cannot replay it",async()=>{
  const {values,storage}=fixture();
  const first=createSharedQueue(storage);
  const id="a".repeat(64);
  await assert.rejects(first.submit("alice",id,"create_finora_settlement",{recipient:"bob",payment_amount:99,group_key:null,private:"PRIVATE_NOTE"},
    async()=>{throw new SyncFailure("offline","retry");},()=>true),/saved on this device/i);
  const restarted=createSharedQueue(storage);
  assert.equal((await restarted.list("alice")).length,1);
  assert.deepEqual(await restarted.list("bob"),[]);
  let dispatched=0;
  await restarted.retry("alice",id);
  await restarted.replay("alice",async()=>dispatched++,()=>false);
  assert.equal(dispatched,0);
  await restarted.replay("alice",async op=>{dispatched++;assert.deepEqual(op.payload,{recipient:"bob",payment_amount:99,group_key:null});},()=>true);
  assert.equal(dispatched,1);
  assert.deepEqual(await restarted.list("alice"),[]);
  assert.equal(values.get("finora.device.v2"),"PRIVATE_LEDGER");
  assert.doesNotMatch(values.get("finora.shared.queue.v1.alice")!,/PRIVATE/);
});

test("a stale draft stays local, strips private content and requires explicit revision review",async()=>{
  const {values,storage}=fixture();
  const queue=createSharedQueue(storage);
  const op="b".repeat(64);
  const payload={details:{title:"Dinner",category:"Food & drinks",spent_on:"2026-12-27",amount:100,split_method:"exact",note:"PRIVATE_NOTE"},
    shares:[{finora_id:"FN-1",amount:100}],payer_code:"FN-1",group_key:null,expense_key:"share-id",expected_revision:1};
  await assert.rejects(queue.submit("alice",op,"save_finora_shared_expense",payload,
    async()=>{throw new SyncFailure("revision conflict","conflict");},()=>true),/conflict/);
  assert.doesNotMatch(values.get("finora.shared.queue.v1.alice")!,/PRIVATE_NOTE/);
  assert.equal((await queue.list("alice"))[0].status,"conflict");
  await queue.replay("alice",async()=>assert.fail("Dispatched an unresolved conflict"),()=>true);
  await queue.retry("alice",op,3);
  await queue.replay("alice",async row=>{assert.equal(row.payload.expected_revision,3);throw new SyncFailure("membership revoked","failed");},()=>true);
  assert.equal((await queue.list("alice"))[0].status,"failed");
});
