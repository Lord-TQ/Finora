import React,{useEffect,useState} from "react";
import { AppState,Platform } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { Button,Card,Row,SectionTitle,Sheet,T } from "./ui";
import { getSupabaseClient } from "./supabase/client";
import { createAccountService } from "./supabase/accounts";
import { createSharedExpenses } from "./supabase/sharedExpenses";
import { lastSharedRefresh,replaySharedQueue,selectSharedAccount,sharedQueue } from "./sharedSync";
import { QueuedOperation } from "./sharedQueue";
import { groupError,useGroupAction } from "./useGroupData";

export function SharedSyncRunner() {
  useEffect(()=>{
    const client=getSupabaseClient();
    if(!client) return;
    let session:Session|null=null;
    let active=true;
    let pumping=false;
    const pump=()=>{
      if(!active || !session || pumping || AppState.currentState==="background") return;
      const account=session.user.id;
      pumping=true;
      void createAccountService(client).restoreSession().then(next=>{
        if(active && next?.user.id===account && session?.user.id===account) return replaySharedQueue(client,next);
      }).catch(()=>{}).finally(()=>{pumping=false;});
    };
    const stop=createAccountService(client).onSessionChange(next=>{
      session=next;
      selectSharedAccount(next?.user.id ?? null);
      setTimeout(pump,0);
    });
    const resume=AppState.addEventListener("change",state=>{if(state==="active")pump();});
    const interval=setInterval(pump,30_000);
    if(Platform.OS==="web") window.addEventListener("online",pump);
    return ()=>{
      active=false;stop();selectSharedAccount(null);clearInterval(interval);resume.remove();
      if(Platform.OS==="web")window.removeEventListener("online",pump);
    };
  },[]);
  return null;
}

const titles={save_finora_shared_expense:"Share or edit expense",respond_finora_shared_expense:"Expense action",
  create_finora_settlement:"Record payment",respond_finora_settlement:"Payment confirmation",
  create_finora_payment_request:"Payment request",respond_finora_payment_request:"Payment request action"};

export function SharedSyncPanel() {
  const [session,setSession]=useState<Session|null>(null);
  useEffect(()=>{
    const client=getSupabaseClient();
    return client?createAccountService(client).onSessionChange(setSession):undefined;
  },[]);
  return session?<AccountSyncPanel key={session.user.id} session={session} />:null;
}

function AccountSyncPanel({session}:{session:Session}) {
  const account=session.user.id;
  const client=getSupabaseClient()!;
  const [rows,setRows]=useState<QueuedOperation[]>([]);
  const [refreshed,setRefreshed]=useState<string|null>(null);
  const [selected,setSelected]=useState("");
  const [latest,setLatest]=useState<{revision:number,title:string,amount:number}>();
  const [checking,setChecking]=useState(false);
  const [discard,setDiscard]=useState(false);
  const [error,setError]=useState("");
  const work=useGroupAction();
  useEffect(()=>{
    let active=true;
    function load() {
      void Promise.all([sharedQueue.list(account),lastSharedRefresh(account)]).then(([data,stamp])=>{
        if(active){setRows(data);setRefreshed(stamp);setError("");}
      }).catch(reason=>{if(active)setError(groupError(reason));});
    }
    load();const unsubscribe=sharedQueue.subscribe(load);
    return ()=>{active=false;unsubscribe();};
  },[account]);
  const row=rows.find(item=>item.id===selected);
  const draft=row?.command==="save_finora_shared_expense" ? row.payload.details as {title:string;amount:number}|undefined:undefined;
  const target=row?.payload.expense_key;
  return <Card style={{gap:10}}>
    <SectionTitle title="Shared sync" />
    {refreshed && <T muted>Last authorized refresh {new Date(refreshed).toLocaleString()}</T>}
    {!!error && <T accessibilityRole="alert">{error}</T>}
    {!rows.length && <T muted>No queued changes.</T>}
    {rows.map(item=><Row key={item.id} style={{flexWrap:"wrap"}}>
      <T style={{flex:1,minWidth:140}}>{titles[item.command]} · {item.status==="pending"?"Waiting to sync":item.status==="conflict"?"Review conflict":"Needs attention"}</T>
      <Button title="Review change" variant="secondary" small onPress={()=>{
        work.clear();setSelected(item.id);setLatest(undefined);setDiscard(false);setChecking(false);
      }} />
    </Row>)}
    {row && <Sheet title={titles[row.command]} onClose={()=>{if(!work.busy)setSelected("");}}>
      <T>{row.message ?? "This confirmed change is waiting to sync."}</T>
      {draft && <T>Draft {draft.title} · ₹{(draft.amount/100).toFixed(2)}</T>}
      {!!work.error && <T accessibilityRole="alert">{work.error}</T>}
      {row.status==="conflict" && typeof target==="string" && <>
        <Button title="Review latest server version" disabled={work.busy} variant="secondary" onPress={()=>{
          setChecking(true);
          void work.run(()=>createSharedExpenses(client,session.access_token).get(target),value=>setLatest(value));
        }} />
        {checking && latest && <>
          <T>Current revision {latest.revision} · {latest.title} · ₹{(latest.amount/100).toFixed(2)}</T>
          <Button title="Apply the saved draft to this revision" disabled={work.busy} onPress={()=>void work.run(async()=>{
            await sharedQueue.retry(account,row.id,latest.revision);
            await replaySharedQueue(client,session);
          },()=>{setSelected("");})} />
        </>}
      </>}
      {row.status!=="conflict" && <Button title="Retry sync" disabled={work.busy} variant="secondary" onPress={()=>void work.run(async()=>{
        await sharedQueue.retry(account,row.id);await replaySharedQueue(client,session);
      },()=>{setSelected("");})} />}
      <Button title={discard?"Confirm discard queued change":"Discard queued change"} disabled={work.busy} variant="ghost" onPress={()=>{
        if(!discard){setDiscard(true);return;}
        void work.run(()=>sharedQueue.discard(account,row.id),()=>setSelected(""));
      }} />
    </Sheet>}
  </Card>;
}
