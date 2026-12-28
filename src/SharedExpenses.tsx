import React, { useEffect, useMemo, useState } from "react";
import { AppState, Platform, View } from "react-native";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { money } from "./domain";
import { Button, Card, Row, SectionTitle, Sheet, T } from "./ui";
import { getSupabaseClient } from "./supabase/client";
import { createAccountService } from "./supabase/accounts";
import { createGroupsService } from "./supabase/groups";
import { createFriendsService } from "./supabase/friends";
import { createSharedExpenses, expenseOperation, SharedExpense, SharedExpenseDetail } from "./supabase/sharedExpenses";
import { ExpenseSeed, SharedExpenseForm, SpendPerson } from "./SharedExpenseForm";
import { groupError, useGroupAction } from "./useGroupData";
import { SharedBalances } from "./SharedBalances";
import { saveSharedRefresh,submitSharedMutation } from "./sharedSync";
import { subscribeToSharedChanges } from "./supabase/sharedRealtime";

type Props = { group?: string; source?: ExpenseSeed & { localId: string }; inbox?: boolean; close?: () => void };

export function SharedExpenses(props: Props) {
  const client = getSupabaseClient();
  return client ? <OnlineExpenses client={client} {...props} /> : props.source ?
    <Sheet title="Notify friends" onClose={props.close!}><T>Online accounts are unavailable in this build.</T></Sheet> : null;
}

function OnlineExpenses({ client, ...props }: Props & { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null>();
  useEffect(() => {
    let active = true;
    const stop = createAccountService(client).onSessionChange(next => { if (active) setSession(next); });
    function resume(state: string) {
      if (state === "active") void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    }
    const native = Platform.OS !== "web" && !props.group;
    if (native) resume(AppState.currentState);
    const listener = native ? AppState.addEventListener("change", resume) : null;
    return () => { active = false; stop(); listener?.remove(); if (native) void client.auth.stopAutoRefresh(); };
  }, [client, props.group]);
  if (!session) return props.source ? <Sheet title="Notify friends" onClose={props.close!}>
    <T>{session === undefined ? "Checking your online account…" : "Sign in under Settings to share an expense."}</T>
  </Sheet> : null;
  return <ExpenseWorkspace key={session.user.id} client={client} session={session} {...props} />;
}

function ExpenseWorkspace({ client, session, group, source, inbox, close }: Props & { client: SupabaseClient; session: Session }) {
  const token = session.access_token;
  const account = session.user.id;
  const service = useMemo(() => createSharedExpenses(client, token, (command,params,id)=>
    submitSharedMutation(client,account,token,command,params,id)), [client,account,token]);
  const [rows, setRows] = useState<SharedExpense[] | null>(null);
  const [notifications, setNotifications] = useState<{ expense_id: string; revision: number }[]>([]);
  const [selected, setSelected] = useState<SharedExpenseDetail>();
  const [editor, setEditor] = useState<{ operation: string; existing?: SharedExpense }>();
  const [directory, setDirectory] = useState<{ self: string; people: SpendPerson[] }>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const action = useGroupAction();
  const localId = source?.localId;
  const selectedId = selected?.id;

  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => setAttempt(value => value + 1), 180);
    };
    const unsubscribe = subscribeToSharedChanges(client, account, schedule);
    const resume = AppState.addEventListener("change", state => { if (state === "active") schedule(); });
    const fallback = setInterval(schedule, 30_000);
    const offline = () => {
      setRows(null);
      setSelected(undefined);
      setNotifications([]);
      schedule();
    };
    if (Platform.OS === "web") {
      window.addEventListener("online", schedule);
      window.addEventListener("offline", offline);
    }
    return () => {
      unsubscribe();
      resume.remove();
      clearInterval(fallback);
      if (pending) clearTimeout(pending);
      if (Platform.OS === "web") {
        window.removeEventListener("online", schedule);
        window.removeEventListener("offline", offline);
      }
    };
  }, [client, account]);

  useEffect(() => {
    if (!selectedId || localId) return;
    let active = true;
    void service.get(selectedId).then(data => {
      if (active) setSelected(current => current?.id === selectedId ? data : current);
    }).catch(reason => {
      if (!active) return;
      setSelected(current => current?.id === selectedId ? undefined : current);
      setError(groupError(reason));
    });
    return () => { active = false; };
  }, [service, localId, selectedId, attempt]);

  useEffect(() => {
    let alive = true;
    setError("");
    async function load() {
      try {
        if (Platform.OS === "web" && !navigator.onLine) throw new Error("Reconnect to load shared expenses.");
        if (localId) {
          const operation = expenseOperation(localId);
          const published = await service.publication(operation);
          const current = published ? await service.get(published) : undefined;
          if (!alive) return;
          if (current) { setSelected(current); setEditor(previous=>previous?.existing ? previous : undefined); }
          else setEditor(previous => previous ?? { operation });
        } else if (inbox) {
          const data = await service.notifications();
          if (alive) setNotifications(data);
        } else {
          const data = await service.list(group);
          if (alive) setRows(data);
        }
        if(alive) void saveSharedRefresh(account).catch(()=>{});
      } catch (reason) { if (alive) { setRows(null); setNotifications([]); setSelected(undefined); setError(groupError(reason)); } }
    }
    void load();
    return () => { alive = false; };
  }, [service, account, group, localId, inbox, attempt]);

  useEffect(() => {
    if (!editor) return;
    let alive = true;
    async function loadDirectory() {
      try {
        if (group) {
          const members = await createGroupsService(client, account, token).members(group);
          const self = members.find(member => member.self)?.person.finora_id;
          if (!self) throw new Error("Your group membership is unavailable.");
          if (alive) setDirectory({ self, people: members.map(member => ({ id: member.person.finora_id, name: member.person.display_name })) });
        } else {
          const [profile, result] = await Promise.all([createAccountService(client).readProfile(account), createFriendsService(client, account, token).list()]);
          if (!profile) throw new Error("Save your online profile in Settings first.");
          if (alive) setDirectory({ self: profile.finora_id, people: [{ id: profile.finora_id, name: "You" },
            ...result.friends.map(({ person }) => ({ id: person.finora_id, name: person.display_name }))] });
        }
      } catch (reason) { if (alive) setError(groupError(reason)); }
    }
    void loadDirectory();
    return () => { alive = false; };
  }, [editor?.operation, client, account, group, token, attempt]);

  const refresh = () => setAttempt(value => value + 1);
  function open(id: string) {
    action.clear();
    setConfirmCancel(false);
    void action.run(() => service.get(id), setSelected);
  }
  function closeDetail() {
    action.clear();
    if (source) close?.();
    else setSelected(undefined);
  }
  const selfShare = selected?.shares.find(row => row.self);
  const selfPaid = !!selfShare && selfShare.finora_id === selected?.payer;
  const detailBody = selected && <>
    <T>{money(selected.amount, true)} · {selected.category} · {selected.spent_on}</T>
    <T>Paid by {selected.payer_name ?? "Former account"} · {selected.split_method} split</T>
    <T muted>{selected.cancelled ? "Cancelled" : selected.revision > 1 ? `Updated · revision ${selected.revision}` : "Shared"}</T>
    {!!notice && <T accessibilityLiveRegion="polite">{notice}</T>}
    {selected.shares.map(row => <T key={row.participant_id}>{row.self ? "Your share" : row.name} · {money(row.amount, true)}{row.acknowledged ? " · Acknowledged" : ""}</T>)}
    {selfShare && !selected.cancelled && <T>{selfPaid ? "Others’ shares" : "Your share owed to the payer"} ·
      {" "}{money(selfPaid ? selected.amount - selfShare.amount : selfShare.amount, true)}</T>}
    {!!action.error && <T accessibilityRole="alert">{action.error}</T>}
    {!selected.cancelled && selected.shares.some(row => row.self && !row.acknowledged) && <Button title="Acknowledge expense" disabled={action.busy}
      onPress={() => void action.run(async () => { await service.respond(selected, "acknowledge"); return service.get(selected.id); }, data => {
        setSelected(data); setNotice("Acknowledged. No payment was recorded."); if (!source) refresh();
      })} />}
    {selected.unread && <Button title="Mark notification read" variant="secondary" disabled={action.busy}
      onPress={() => void action.run(async () => { await service.respond(selected, "read"); return service.get(selected.id); }, data => {
        setSelected(data); if (!source) refresh();
      })} />}
    {!selected.cancelled && selected.editable && <Row style={{ flexWrap: "wrap" }}>
      <Button title="Edit shared expense" variant="secondary" onPress={() => { action.clear(); setEditor({ operation: expenseOperation(), existing: selected }); }} />
      <Button title={confirmCancel ? "Confirm cancellation" : "Cancel shared expense"} variant="secondary" disabled={action.busy}
        onPress={() => {
          if (!confirmCancel) { setConfirmCancel(true); return; }
          void action.run(async () => { await service.respond(selected, "cancel"); return service.get(selected.id); }, data => {
            setSelected(data); setConfirmCancel(false); if (!source) refresh();
          });
        }} />
    </Row>}
    <T>Activity</T>
    {selected.history.map(event => <T muted key={event.id}>{event.kind} · revision {event.revision} · {event.created_at.slice(0, 10)}</T>)}
  </>;

  return <>
    {!source && <Card style={{ gap: 12 }}>
      <SectionTitle title={inbox ? "Shared expense notifications" : "Shared expenses"} />
      {!inbox && <SharedBalances client={client} account={account} token={token} group={group} refreshTick={attempt} changed={refresh} />}
      <Row style={{ flexWrap: "wrap" }}>
        <Button title="Refresh shared expenses" small variant="secondary" onPress={refresh} />
        {group && <Button title="Add shared expense" small onPress={() => { action.clear(); setEditor({ operation: expenseOperation() }); }} />}
      </Row>
      {!!error && !editor && <T accessibilityRole="alert">{error}</T>}
      {!!action.error && !editor && !selected && <T accessibilityRole="alert">{action.error}</T>}
      {inbox ? notifications.length ? notifications.map((n, i) => <Button key={n.expense_id} title={`Open shared expense notice ${i + 1}`}
        small variant="secondary" onPress={() => open(n.expense_id)} />) : <T muted>No unread shared expense notices.</T> : <>
        {!rows && !error && <T muted>Loading shared expenses…</T>}
        {rows?.length === 0 && <T muted>No shared expenses yet.</T>}
        {rows?.map(row => <Row key={row.id} style={{ flexWrap: "wrap" }}>
          <T style={{ flex: 1 }}>{row.title} · {row.cancelled ? "Cancelled" : money(row.amount, true)}</T>
          <Button title={`View shared ${row.title}`} small variant="ghost" onPress={() => open(row.id)} />
        </Row>)}
        {!!rows?.length && rows.length % 30 === 0 && <Button title="Load more shared expenses" small variant="secondary" disabled={action.busy}
          onPress={() => void action.run(() => service.list(group, rows.at(-1)?.id), next => setRows([...rows, ...next]))} />}
      </>}
    </Card>}
    {source && !selected && !editor && <Sheet title="Notify friends" onClose={close!}>
      <T>{error || "Checking whether this expense was already shared…"}</T>
      {!!error && <Button title="Retry" onPress={refresh} />}
    </Sheet>}
    {selected && !editor && (inbox ? <Card style={{ gap: 10 }}><SectionTitle title={selected.title} />{detailBody}
      <Button title="Back to notices" variant="secondary" onPress={closeDetail} /></Card> :
      <Sheet title={selected.title} onClose={closeDetail}>{detailBody}</Sheet>)}
    {editor && !directory && <Sheet title="Choose participants" onClose={() => { setEditor(undefined); if (source && !selected) close?.(); }}>
      <T>{error || "Loading verified accounts…"}</T>{!!error && <Button title="Retry" onPress={refresh} />}
    </Sheet>}
    {editor && directory && <SharedExpenseForm people={directory.people} self={directory.self} seed={source} existing={editor.existing}
      requireSelf={!group} busy={action.busy} error={action.error} close={() => { setEditor(undefined); if (source && !selected) close?.(); }}
      confirm={input => void action.run(async () => {
        const id = await service.save({ ...input, operation: editor.operation, group, existing: editor.existing });
        return service.get(id);
      }, data => { setEditor(undefined); setSelected(data); setNotice("Shared expense saved."); if (!source) refresh(); })} />}
  </>;
}
