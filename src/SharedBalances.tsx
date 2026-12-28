import React, { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { money, parseMoney, simplifyDebts } from "./domain";
import { Button, Card, Field, Row, SectionTitle, Sheet, T } from "./ui";
import { expenseOperation } from "./supabase/sharedExpenses";
import { submitSharedMutation } from "./sharedSync";
import { PaymentRequests } from "./PaymentRequests";
import { groupError, useGroupAction } from "./useGroupData";

const balance = z.object({ id: z.uuid(), name: z.string(), amount: z.int(), self: z.boolean(), payable: z.boolean() });
const transfer = z.object({ id: z.uuid(), sender: z.string(), recipient: z.string(), status: z.enum(["pending","confirmed","cancelled"]),
  amount: z.int().positive(), created_at: z.string(), resolved_at: z.string().nullable(), self_sent: z.boolean(), self_received: z.boolean() });
type Balance = z.infer<typeof balance>;
type Transfer = z.infer<typeof transfer>;
const breakdownLine = z.object({id:z.uuid(),title:z.string(),date:z.string(),delta:z.int()});

export function SharedBalances({ client, account, token, group, refreshTick, changed }: {
  client: SupabaseClient; account:string; token: string; group?: string; refreshTick: number; changed: () => void;
}) {
  const [data, setData] = useState<{ balances: Balance[]; history: Transfer[] }>();
  const [past, setPast] = useState<Transfer[]>();
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const [draft, setDraft] = useState<{ payee: Balance; limit: number; operation: string }>();
  const [amount, setAmount] = useState("");
  const [choice, setChoice] = useState<{ row: Transfer; status: "confirmed" | "cancelled" }>();
  const [breakdown,setBreakdown] = useState<{ row: Balance; lines: z.infer<typeof breakdownLine>[] }>();
  const action = useGroupAction();
  async function rpc(name: string, parameters?: Record<string, unknown>) {
    const { data: result, error: failure } = await client.rpc(name, parameters).setHeader("Authorization", "Bearer " + token);
    if (failure) throw new Error(failure.message);
    return result;
  }
  useEffect(() => {
    if (!visible) return;
    let current = true;
    setError("");
    const args = { group_key: group ?? null };
    void Promise.all([rpc("finora_shared_balances",args),rpc("finora_settlement_history",args)]).then(([balances, history]) => {
      if (current) setData({ balances: z.array(balance).parse(balances), history: z.array(transfer).parse(history) });
    }).catch(reason => { if (current) { setData(undefined); setError(groupError(reason)); } });
    return () => { current=false; };
  }, [client, token, group, refreshTick, visible]);

  if (!visible) return <Button title="View shared balances and payments" variant="secondary" small onPress={() => setVisible(true)} />;
  const balances = data?.balances ?? [];
  const own = balances.find(row => row.self);
  const creditors = balances.filter(row => row.amount>0 && row.payable && !row.self);
  const owed = group ? Math.max(0,own?.amount ?? 0) : balances.reduce((sum,row) => sum+Math.max(0,row.amount),0);
  const owe = group ? Math.max(0,-(own?.amount ?? 0)) : balances.reduce((sum,row) => sum+Math.max(0,-row.amount),0);
  const offers = group ? creditors.filter(() => owe>0).map(payee => ({ payee, limit: Math.min(owe,payee.amount) })) :
    balances.filter(row => row.amount<0 && row.payable).map(payee => ({ payee, limit: -payee.amount }));
  const requestTargets = balances.filter(row => row.payable && !row.self && (group ? row.amount<0 && owed>0 : row.amount>0)).map(row => ({id:row.id,name:row.name,limit:group ? Math.min(owed,-row.amount) : row.amount}));
  const suggested = group && data ? simplifyDebts(Object.fromEntries(balances.map(row => [row.id,row.amount]))) : [];
  const name = (id: string) => balances.find(row => row.id===id)?.name ?? "Former account";
  const paymentRow = (row: Transfer, historical = false) => <Row key={row.id} style={{ flexWrap: "wrap" }}>
    <T style={{ flex: 1, minWidth: 145 }}>{row.sender} → {row.recipient} · {money(row.amount,true)} · {row.status} · {row.created_at.slice(0,10)}</T>
    {!historical && row.status === "pending" && row.self_received && <Button title="Confirm receipt" small variant="secondary" onPress={() => {
      action.clear(); setChoice({ row,status:"confirmed" });
    }} />}
    {!historical && row.status === "pending" && row.self_sent && <Button title="Cancel pending payment" small variant="secondary" onPress={() => {
      action.clear(); setChoice({ row,status:"cancelled" });
    }} />}
  </Row>;

  return <Card style={{ gap: 12 }}>
    <SectionTitle title="Shared balances and payments" />
    {!!error && <T accessibilityRole="alert">{error}</T>}
    {!data && !error && <T muted>Loading balances…</T>}
    {data && <>
      <T>You owe {money(owe,true)} · You are owed {money(owed,true)}</T>
      {balances.map(row => <Row key={row.id} style={{ flexWrap: "wrap" }}>
        <T style={{flex:1}}>{row.name} · {money(Math.abs(row.amount),true)} · {group ? row.amount<0 ? "owes" : "is owed" : row.amount<0 ? "you owe" : "owes you"}</T>
        <Button title={`Breakdown for ${row.name}`} small variant="ghost" disabled={action.busy} onPress={() =>
          void action.run(() => rpc("finora_balance_breakdown",{person:row.id,group_key:group ?? null}), lines =>
            setBreakdown({row,lines:z.array(breakdownLine).parse(lines)}))} />
      </Row>)}
      {suggested.length>0 && <><T>Suggested payments</T>{suggested.map(row => <T key={row.from+row.to}>{name(row.from)} → {name(row.to)} · {money(row.amount,true)}</T>)}</>}
      {offers.map(({ payee,limit }) => <Button key={payee.id} title={`Record payment to ${payee.name}`} small variant="secondary" onPress={() => {
        action.clear(); setAmount(String(limit/100)); setDraft({ payee,limit,operation:expenseOperation() });
      }} />)}
      <T>Payment history</T>
      {data.history.length===0 && <T muted>No payments recorded yet.</T>}
      {data.history.map(row => paymentRow(row))}
      {data.history.length>0 && data.history.length%30===0 && <Button title="Load earlier payments" small variant="secondary" disabled={action.busy}
        onPress={() => void action.run(() => rpc("finora_settlement_history",{group_key:group ?? null,before_key:data.history.at(-1)?.id}), page =>
          setData({ ...data, history:[...data.history,...z.array(transfer).parse(page)] }))} />}
    </>}
    {!group && !past && <Button title="View my payments from past groups" variant="ghost" small disabled={action.busy}
      onPress={() => void action.run(() => rpc("finora_my_past_group_payments"), rows => setPast(z.array(transfer).parse(rows)))} />}
    {past && <><T>My payments from past groups</T>{past.length ? past.map(row => paymentRow(row,true)) : <T muted>No past group payments.</T>}</>}
    {!!action.error && !draft && !choice && <T accessibilityRole="alert">{action.error}</T>}
    {breakdown && <Sheet title={`${breakdown.row.name} · expense breakdown`} onClose={() => setBreakdown(undefined)}>
      {breakdown.lines.map(line => <T key={line.id}>{line.title} · {line.date} · {line.delta<0 ? "−" : "+"}{money(Math.abs(line.delta),true)}</T>)}
      {!breakdown.lines.length && <T muted>No expense contributions.</T>}
      <T muted>Confirmed transfers appear in payment history.</T>
      {breakdown.lines.length>0 && breakdown.lines.length%30===0 && <Button title="Load more contributions" variant="secondary" disabled={action.busy}
        onPress={() => void action.run(() => rpc("finora_balance_breakdown",{person:breakdown.row.id,group_key:group ?? null,before_key:breakdown.lines.at(-1)?.id}), lines =>
          setBreakdown({...breakdown,lines:[...breakdown.lines,...z.array(breakdownLine).parse(lines)]}))} />}
    </Sheet>}
    <PaymentRequests client={client} account={account} token={token} group={group} recipients={requestTargets} refreshTick={refreshTick} changed={changed} />
    {draft && <Sheet title={`Record payment to ${draft.payee.name}`} onClose={() => { if (!action.busy) setDraft(undefined); }}>
      <T>Record money you already transferred. The balance updates after the recipient confirms receipt.</T>
      <Field label="Payment amount (₹)" value={amount} onChangeText={setAmount} numeric />
      {!!action.error && <T accessibilityRole="alert">{action.error}</T>}
      <Button title="Record pending payment" disabled={action.busy} onPress={() => void action.run(async () => {
        const paise=parseMoney(amount);
        if (paise>draft.limit) throw new Error("Enter an amount within the current shared balance.");
        return submitSharedMutation(client,account,token,"create_finora_settlement",{recipient:draft.payee.id,payment_amount:paise,group_key:group ?? null},draft.operation);
      }, () => { setDraft(undefined); changed(); })} />
    </Sheet>}
    {choice && <Sheet title={choice.status==="confirmed" ? "Confirm receipt" : "Cancel pending payment"}
      onClose={() => { if (!action.busy) setChoice(undefined); }}>
      <T>{choice.status==="confirmed" ? "Confirm that you received" : "Cancel the record for"} {money(choice.row.amount,true)} from {choice.row.sender}.</T>
      {!!action.error && <T accessibilityRole="alert">{action.error}</T>}
      <Button title="Confirm" disabled={action.busy} onPress={() => void action.run(() => submitSharedMutation(client,account,token,"respond_finora_settlement",{
        settlement_key:choice.row.id, action:choice.status,
      }), () => { setChoice(undefined); changed(); })} />
    </Sheet>}
  </Card>;
}
