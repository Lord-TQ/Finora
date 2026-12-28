import React, { useEffect,useState } from "react";
import { Linking } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { money,parseMoney } from "./domain";
import { Button,Card,Field,Row,SectionTitle,Sheet,T } from "./ui";
import { expenseOperation } from "./supabase/sharedExpenses";
import { groupError,useGroupAction } from "./useGroupData";
import { submitSharedMutation } from "./sharedSync";
import { normalizeUpiAddress,upiPaymentUrl } from "./upi";

const request = z.object({ id:z.uuid(),self_requested:z.boolean(),requester:z.string(),recipient:z.string(),amount:z.int().positive(),
  reason:z.string(),currency:z.literal("INR"),state:z.enum(["pending","accepted","rejected","cancelled","initiated","awaiting_confirmation","confirmed","disputed","expired"]),
  upi:z.string().nullable(),expires_at:z.string(),created_at:z.string() });
type Payment = z.infer<typeof request>;
type Recipient = { id:string; name:string; limit:number };
const labels = {
  pending:"Pending", accepted:"Accepted", rejected:"Declined", cancelled:"Cancelled", initiated:"UPI handoff initiated",
  awaiting_confirmation:"Reported paid · awaiting confirmation", confirmed:"Receipt confirmed by recipient",
  disputed:"Receipt disputed", expired:"Expired",
};

export function PaymentRequests({ client,account,token,group,recipients,refreshTick,changed }: {
  client:SupabaseClient; account:string; token:string; group?:string; recipients:Recipient[]; refreshTick:number; changed:()=>void;
}) {
  const [rows,setRows]=useState<Payment[]>();
  const [error,setError]=useState("");
  const [compose,setCompose]=useState<{ recipient:Recipient; operation:string }>();
  const [amount,setAmount]=useState("");
  const [reason,setReason]=useState("");
  const [upi,setUpi]=useState("");
  const [selectedId,setSelectedId]=useState("");
  const [verifiedAddress,setVerifiedAddress]=useState("");
  const [confirmation,setConfirmation]=useState<"report" | "confirmed">();
  const action=useGroupAction();
  async function rpc(name:string,parameters:Record<string,unknown>) {
    const {data,error:failure}=await client.rpc(name,parameters).setHeader("Authorization","Bearer "+token);
    if(failure) throw new Error(failure.message);
    return data;
  }
  useEffect(()=>{
    let active=true;
    void rpc("finora_payment_requests",{group_key:group ?? null}).then(data=>{
      if(active) {setRows(z.array(request).parse(data));setError("");}
    }).catch(reason=>{if(active){setRows(undefined);setError(groupError(reason));}});
    return ()=>{active=false;};
  },[client,token,group,refreshTick]);
  const selected=rows?.find(row=>row.id===selectedId);
  function respond(row:Payment,next:string) {
    void action.run(()=>submitSharedMutation(client,account,token,"respond_finora_payment_request",{request_key:row.id,action:next}),()=>{setConfirmation(undefined);changed();});
  }
  return <Card style={{gap:10}}>
    <SectionTitle title="Payment requests" />
    {recipients.map(recipient=><Button key={recipient.id} title={`Request payment from ${recipient.name}`} small variant="secondary" onPress={()=>{
      setAmount(String(recipient.limit/100));setReason("");setUpi("");action.clear();setCompose({recipient,operation:expenseOperation()});
    }} />)}
    {!!error && <T accessibilityRole="alert">{error}</T>}
    {!rows && !error && <T muted>Loading payment requests…</T>}
    {rows?.length===0 && <T muted>No payment requests.</T>}
    {rows?.map(row=><Row key={row.id} style={{ flexWrap:"wrap" }}>
      <T style={{flex:1,minWidth:145}}>{row.self_requested ? row.recipient : row.requester} · {money(row.amount,true)} · {labels[row.state]}</T>
      <Button title={`View request from ${row.requester}`} small variant="ghost" onPress={()=>{
        action.clear();setSelectedId(row.id);setVerifiedAddress("");setConfirmation(undefined);
      }} />
    </Row>)}
    {!!rows?.length && rows.length%30===0 && <Button title="Load older requests" variant="secondary" small disabled={action.busy}
      onPress={()=>void action.run(()=>rpc("finora_payment_requests",{group_key:group ?? null,before_key:rows.at(-1)?.id}),data=>setRows([...rows,...z.array(request).parse(data)]))} />}
    {!!action.error && !compose && !selected && <T accessibilityRole="alert">{action.error}</T>}
    {compose && <Sheet title={`Request payment from ${compose.recipient.name}`} onClose={()=>{if(!action.busy)setCompose(undefined);}}>
      <Field label="Requested amount (₹)" value={amount} onChangeText={setAmount} numeric />
      <Field label="Reason shared with recipient" value={reason} onChangeText={setReason} />
      <Field label="Your UPI ID (optional)" value={upi} onChangeText={setUpi} />
      <T muted>Only this recipient can view your request and optional UPI ID.</T>
      {!!action.error && <T accessibilityRole="alert">{action.error}</T>}
      <Button title="Send payment request" disabled={action.busy} onPress={()=>void action.run(async()=>{
        const paise=parseMoney(amount);
        if(paise>compose.recipient.limit || !reason.trim() || reason.trim().length>160) throw new Error("Enter a valid amount and a reason of up to 160 characters.");
        return submitSharedMutation(client,account,token,"create_finora_payment_request",{debtor:compose.recipient.id,requested_amount:paise,
          request_reason:reason.trim(),group_key:group ?? null,payee_upi:upi.trim()?normalizeUpiAddress(upi):null},compose.operation);
      },()=>{setCompose(undefined);changed();})} />
    </Sheet>}
    {selected && <Sheet title="Payment request" onClose={()=>{if(!action.busy)setSelectedId("");}}>
      <T>{money(selected.amount,true)} to {selected.requester}</T>
      <T>{selected.reason} · {labels[selected.state]}</T>
      {!selected.self_requested && selected.state==="pending" && <>
        <Button title="Accept payment request" disabled={action.busy} onPress={()=>respond(selected,"accepted")} />
        <Button title="Decline payment request" variant="secondary" disabled={action.busy} onPress={()=>respond(selected,"rejected")} />
      </>}
      {selected.self_requested && ["pending","accepted","initiated"].includes(selected.state) &&
        <Button title="Cancel payment request" variant="secondary" disabled={action.busy} onPress={()=>respond(selected,"cancelled")} />}
      {!selected.self_requested && ["accepted","initiated"].includes(selected.state) && <>
        {selected.upi && <>
          <T selectable>Recipient’s UPI ID {selected.upi}</T>
          <T muted>Verify this ID directly with the recipient. If the link cannot open, enter the verified details in your UPI app.</T>
          <Field label="Verified recipient UPI ID" value={verifiedAddress} onChangeText={setVerifiedAddress} />
          <Button title="Open UPI app" disabled={action.busy || !verifiedAddress.trim()} variant="secondary" onPress={()=>void action.run(async()=>{
            const url=upiPaymentUrl({address:selected.upi!,verifiedAddress,name:selected.requester,amount:selected.amount,requestId:selected.id});
            await rpc("respond_finora_payment_request",{request_key:selected.id,action:"initiated"});
            try {await Linking.openURL(url);} catch {throw new Error("Could not open a UPI app. Use the verified UPI ID and amount in your payment app.");}
          },changed)} />
        </>}
        <T muted>Opening a payment app does not report or confirm a transfer.</T>
        <Button title="I sent the payment" disabled={action.busy} onPress={()=>setConfirmation("report")} />
      </>}
      {selected.self_requested && ["awaiting_confirmation","disputed"].includes(selected.state) && <>
        <Button title="Confirm receipt of requested payment" disabled={action.busy} onPress={()=>setConfirmation("confirmed")} />
        {selected.state==="awaiting_confirmation" && <Button title="Dispute receipt" variant="secondary" disabled={action.busy} onPress={()=>respond(selected,"disputed")} />}
      </>}
      {!selected.self_requested && ["awaiting_confirmation","disputed"].includes(selected.state) &&
        <Button title="Cancel my payment report" variant="secondary" disabled={action.busy} onPress={()=>respond(selected,"cancelled")} />}
      {confirmation && <>
        <T>{confirmation==="report" ? "Only continue if you sent" : "Only continue if you received"} {money(selected.amount,true)}.</T>
        <Button title={confirmation==="report" ? "Report payment sent" : "Confirm money received"} disabled={action.busy} onPress={()=>respond(selected,confirmation)} />
      </>}
      {!!action.error && <T accessibilityRole="alert">{action.error}</T>}
    </Sheet>}
  </Card>;
}
