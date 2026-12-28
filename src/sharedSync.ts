import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Session,SupabaseClient } from "@supabase/supabase-js";
import { createSharedQueue,QueuedOperation,SharedCommand,SyncFailure } from "./sharedQueue";
import { expenseOperation } from "./supabase/sharedExpenses";

export const sharedQueue=createSharedQueue(AsyncStorage);
const cacheKey=(account:string)=>"finora.shared.cache.v1."+account;
let activeAccount:string|null=null;

export function selectSharedAccount(account:string|null) {
  const previous=activeAccount;
  activeAccount=account;
  if(previous && previous!==account) void AsyncStorage.removeItem(cacheKey(previous)).catch(()=>{});
}
export async function saveSharedRefresh(account:string) {
  if(activeAccount!==account) return;
  await AsyncStorage.setItem(cacheKey(account),new Date().toISOString());
  if(activeAccount!==account) await AsyncStorage.removeItem(cacheKey(account));
}
export function lastSharedRefresh(account:string) {return AsyncStorage.getItem(cacheKey(account));}

function transport(client:SupabaseClient, token:string) {
  return async (row:QueuedOperation)=>{
    if(typeof navigator!=="undefined" && navigator.onLine===false) throw new SyncFailure("Finora is offline.","retry");
    const { data,error,status }=await client.rpc("apply_finora_shared_operation",{
      operation_id:row.id,command:row.command,payload:row.payload,
    }).setHeader("Authorization","Bearer "+token);
    if(error) {
      if(error.code==="40001" || error.code==="55000") throw new SyncFailure(error.message,"conflict");
      if(status===0 || status===429 || status===502 || status===503 || status===504 || error.code==="") throw new SyncFailure("Could not reach Finora.","retry");
      if(error.code==="42501" || status===401 || status===403) throw new SyncFailure("Your account or membership no longer allows this change.","failed");
      throw new SyncFailure(error.message,"failed");
    }
    return data;
  };
}

export function replaySharedQueue(client:SupabaseClient,session:Session) {
  const account=session.user.id;
  return sharedQueue.replay(account,transport(client,session.access_token),()=>activeAccount===account);
}

export function submitSharedMutation(client:SupabaseClient,account:string,token:string,command:SharedCommand,
  params:Record<string,unknown>,id:string=expenseOperation()) {
  return sharedQueue.submit(account,id,command,params,transport(client,token),()=>activeAccount===account);
}
