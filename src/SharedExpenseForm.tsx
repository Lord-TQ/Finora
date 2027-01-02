import React, { useState } from "react";
import { View } from "react-native";
import { categories, Category, money, parseMoney, spendingDate, validDate } from "./domain";
import { Button, Chip, Field, Row, Sheet, T } from "./ui";
import { sharedSplit, Share, SharedDetails, SharedExpense, splitMethods, SplitMethod } from "./supabase/sharedExpenses";

export type SpendPerson = { id: string; name: string };
export type ConfirmedExpense = { details: SharedDetails; shares: Share[]; payer: string };
export type ExpenseSeed = { title: string; amount: number; category: Category; spent_on: string };

export function SharedExpenseForm({ people, self, seed, existing, requireSelf, busy, error, close, confirm }: {
  people: SpendPerson[];
  self: string;
  seed?: ExpenseSeed;
  existing?: SharedExpense;
  requireSelf: boolean;
  busy: boolean;
  error: string;
  close: () => void;
  confirm: (input: ConfirmedExpense) => void;
}) {
  const initial = existing ?? seed;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [amount, setAmount] = useState(initial ? String(initial.amount / 100) : "");
  const [category, setCategory] = useState<Category>(initial?.category ?? "Food & drinks");
  const [manualDate, setDate] = useState(initial?.spent_on);
  const date = manualDate ?? spendingDate();
  const [ids, setIds] = useState(() => existing ? existing.shares.flatMap(row => row.finora_id ? [row.finora_id] : []) : [self]);
  const [payer, setPayer] = useState(existing?.payer ?? self);
  const [method, setMethod] = useState<SplitMethod>(existing ? "exact" : "equal");
  const [weights, setWeights] = useState<Record<string, string>>(() => Object.fromEntries(
    existing?.shares.flatMap(row => row.finora_id ? [[row.finora_id, String(row.amount / 100)]] : []) ?? [],
  ));
  const [items, setItems] = useState([{ amount: "", people: [] as string[] }]);
  const [fees, setFees] = useState("");
  const [validation, setValidation] = useState("");
  const [preview, setPreview] = useState<ConfirmedExpense>();
  const name = (id: string) => people.find(person => person.id === id)?.name ?? "Unavailable account";
  const chosen = people.filter(person => ids.includes(person.id));

  function review() {
    setValidation("");
    try {
      if (!title.trim() || title.trim().length > 120 || !validDate(date.trim())) throw new Error("Enter a title and a valid date.");
      if (chosen.length !== ids.length) throw new Error("Remove unavailable accounts before sharing.");
      if (!ids.includes(payer) || (requireSelf && (ids.length < 2 || !ids.includes(self)))) {
        throw new Error("Choose the payer from the participants. Outside groups, include yourself and a friend.");
      }
      const total = parseMoney(amount);
      setPreview({ details: { title: title.trim(), category, spent_on: date.trim(), amount: total, split_method: method },
        shares: sharedSplit(total, ids, method, weights, items, fees), payer });
    } catch (reason) { setValidation(reason instanceof Error ? reason.message : "Check the split and try again."); }
  }

  return <Sheet title={preview ? "Review what you’ll share" : existing ? "Edit shared expense" : seed ? "Notify friends" : "Add shared expense"}
    onClose={busy ? () => {} : close}>
    {preview ? <>
      <T>{preview.details.title} · {money(preview.details.amount, true)}</T>
      <T>{preview.details.category} · {preview.details.spent_on} · {preview.details.split_method}</T>
      <T>Paid by {name(preview.payer)}</T>
      {preview.shares.map(row => <T key={row.finora_id}>{name(row.finora_id)} · {money(row.amount, true)}</T>)}
      <T muted>{requireSelf ? "Participants can see these details. Your original expense stays private." : "Active members can see these details. The selected participants get an in-app notification."}</T>
      {!!error && <T accessibilityRole="alert">{error}</T>}
      <Button title={busy ? "Publishing…" : existing ? "Confirm update" : "Confirm and share"} disabled={busy} onPress={() => confirm(preview)} />
      <Button title="Back to draft" variant="secondary" disabled={busy} onPress={() => setPreview(undefined)} />
    </> : <>
      <Field label="Shared title" value={title} onChangeText={setTitle} />
      <Field label="Shared total (₹)" value={amount} onChangeText={setAmount} numeric />
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} />
      <Row style={{ flexWrap: "wrap" }}>{categories.map(c => <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(c)} />)}</Row>
      <T>Participants</T>
      <Row style={{ flexWrap: "wrap" }}>{people.map(person => <Chip key={person.id} label={person.name} selected={ids.includes(person.id)}
        onPress={() => {
          if (person.id === self && requireSelf) return;
          setIds(ids.includes(person.id) ? ids.filter(id => id !== person.id) : [...ids, person.id]);
        }} />)}
        {ids.filter(id => !people.some(person => person.id === id)).map(id => <Chip key={id} label="Remove unavailable account" onPress={() => setIds(ids.filter(code => code !== id))} />)}
      </Row>
      <T>Paid by</T>
      <Row style={{ flexWrap: "wrap" }}>{chosen.map(person => <Chip key={person.id} label={person.name} selected={payer === person.id} onPress={() => setPayer(person.id)} />)}</Row>
      <T>Split method</T>
      <Row style={{ flexWrap: "wrap" }}>{splitMethods.map(mode => <Chip key={mode} label={mode} selected={method === mode} onPress={() => setMethod(mode)} />)}</Row>
      {method !== "equal" && method !== "itemized" && chosen.map(person => <Field key={person.id}
        label={`${person.name} ${method === "exact" ? "(₹)" : method === "percentage" ? "(%)" : "weight"}`}
        value={weights[person.id] ?? ""} onChangeText={value => setWeights({ ...weights, [person.id]: value })} numeric />)}
      {method === "itemized" && <>
        {items.map((item, i) => <View key={i} style={{ gap: 8 }}>
          <Field label={`Item ${i + 1} amount (₹)`} value={item.amount} numeric onChangeText={value =>
            setItems(items.map((row, index) => index === i ? { ...row, amount: value } : row))} />
          <Row style={{ flexWrap: "wrap" }}>{chosen.map(person => <Chip key={person.id} label={person.name} selected={item.people.includes(person.id)}
            onPress={() => setItems(items.map((row, index) => index === i ? { ...row, people: row.people.includes(person.id)
              ? row.people.filter(id => id !== person.id) : [...row.people, person.id] } : row))} />)}</Row>
          {items.length > 1 && <Button title={`Remove item ${i + 1}`} small variant="ghost" onPress={() => setItems(items.filter((_, index) => index !== i))} />}
        </View>)}
        <Button title="Add item" variant="secondary" onPress={() => setItems([...items, { amount: "", people: [] }])} />
        <Field label="Fees (₹)" value={fees} onChangeText={setFees} numeric />
      </>}
      {!!validation && <T accessibilityRole="alert">{validation}</T>}
      <Button title="Review sharing" onPress={review} />
    </>}
  </Sheet>;
}
