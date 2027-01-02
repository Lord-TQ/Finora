import {OnlineSplit} from "./Private";
import React, { useState } from "react";
import { View } from "react-native";
import { Plus, Trash2, Check, Wallet } from "lucide-react-native";
import {
  State,
  Expense,
  Group,
  SavingsGoal,
  Subscription,
  categories,
  Category,
  today, spendingDate,
  uid,
  parseMoney,
  allocate,
  exactSplit,
  itemizedSplit,
  money,
  validDate,
  Split,
  SavingsKind,
  savingsKinds,
} from "./domain";
import { useWorkspace } from "./AccountShell";
import { Sheet, Field, Row, T, Chip, Button, Card, useTheme } from "./ui";
export type FormKind = "expense" | "group" | "trip" | "goal" | "subscription";
export function ExpenseForm({
  state,
  groupId,
  onSave,
  onClose,
}: {
  state: State;
  groupId?: string;
  onSave: (e: Expense) => void;
  onClose: () => void;
}) {
  const c = useTheme();
  const [title, setTitle] = useState(""),
    [amount, setAmount] = useState(""),
    [category, setCategory] = useState<Category>("Food & drinks"),
    [manualDate, setDate] = useState<string>(),
    date = manualDate ?? spendingDate(),
    [note, setNote] = useState(""),
    [method, setMethod] = useState("UPI"),
    [group, setGroup] = useState(groupId || ""),
    [paidBy, setPaidBy] = useState(() => {
      const members = state.groups.find(g => g.id === groupId)?.members.filter(id => !state.users.find(u => u.id === id)?.archived) || ['me'];
      return members.includes('me') ? 'me' : members[0] || 'me';
    }),
    [selected, setSelected] = useState<string[]>(
      state.groups
        .find((g) => g.id === groupId)
        ?.members.filter(
          (id) => !state.users.find((u) => u.id === id)?.archived,
        ) || ["me"],
    ),
    [mode, setMode] = useState("Equal"),
    [weights, setWeights] = useState<Record<string, string>>({}),
    [fees, setFees] = useState(""),
    [error, setError] = useState("");
  const [items, setItems] = useState([
    { id: uid(), name: "", price: "", people: [...selected] },
  ]);
  const people = (
    group
      ? state.users.filter((u) =>
          state.groups.find((g) => g.id === group)?.members.includes(u.id),
        )
      : state.users
  ).filter((u) => !u.archived);
  function calculate(): { total: number; splits: Split[] } {
    if (mode === "Itemized") {
      if (items.some((i) => !i.name.trim()))
        throw new Error("Give each receipt item a name.");
      const parsed = items.map((i) => ({
        amount: parseMoney(i.price),
        people: i.people,
      }));
      const extra = fees.trim() && Number(fees) !== 0 ? parseMoney(fees) : 0;
      const splits = itemizedSplit(parsed, extra);
      return { total: parsed.reduce((a, i) => a + i.amount, extra), splits };
    }
    const total = parseMoney(amount);
    if (mode === "Equal") return { total, splits: allocate(total, selected) };
    if (!selected.length) throw new Error("Select at least one person.");
    if (mode === "Exact") {
      const splits = selected.map((userId) => ({
        userId,
        amount: weights[userId] === "0" ? 0 : parseMoney(weights[userId] || ""),
      }));
      return { total, splits: exactSplit(total, splits) };
    }
    const values = selected.map((id) => Number(weights[id] || 0));
    if (
      mode === "Percentage" &&
      Math.abs(values.reduce((a, b) => a + b, 0) - 100) > 0.00001
    )
      throw new Error("Percentages must add up to 100.");
    return { total, splits: allocate(total, selected, values) };
  }
  let preview: ReturnType<typeof calculate> | null = null;
  try {
    preview = calculate();
  } catch {}
  function save() {
    try {
      if (!title.trim()) throw new Error("Give this expense a description.");
      if (!validDate(date) || date > today())
        throw new Error("Use a valid date, today or earlier (YYYY-MM-DD).");
      const { total, splits } = calculate();
      if (total > 10000000000) throw new Error("The expense is too large.");
      onSave({
        id: uid(),
        title: title.trim(),
        amount: total,
        category,
        date,
        paidBy,
        splits,
        groupId: group || undefined,
        note,
        method,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Sheet
      title="Add an expense"
      subtitle="The little things add up. Keep them in view."
      onClose={onClose}
    >
      {!group&&<OnlineSplit title={title} value={amount} date={date} done={onClose}/>}
      <Field
        label="What was it for?"
        value={title}
        onChangeText={setTitle}
        placeholder="Dinner with the crew"
      />
      <View style={{ gap: 9 }}>
        <T style={{ fontSize: 12, fontWeight: "600" }}>Add to</T>
        <Row style={{ flexWrap: "wrap" }}>
          {[
            { id: "", name: "Personal / friends", members: ["me"] },
            ...state.groups,
          ].map((g) => (
            <Chip
              key={g.id}
              label={g.name}
              selected={group === g.id}
              onPress={() => {
                setGroup(g.id);
                const active = g.members.filter(
                  (id) => !state.users.find((u) => u.id === id)?.archived,
                );
                setSelected(active);
                setPaidBy(active.includes("me") ? "me" : active[0]);
                setItems([{ id: uid(), name: "", price: "", people: active }]);
              }}
            />
          ))}
        </Row>
      </View>
      {mode !== "Itemized" && (
        <Field
          label="Total amount (₹)"
          value={amount}
          onChangeText={setAmount}
          numeric
          placeholder="0.00"
        />
      )}
      <View style={{ gap: 9 }}>
        <T style={{ fontSize: 12, fontWeight: "600" }}>Category</T>
        <Row style={{ flexWrap: "wrap" }}>
          {categories.map((cat) => (
            <Chip
              key={cat}
              label={cat}
              selected={category === cat}
              onPress={() => setCategory(cat)}
            />
          ))}
        </Row>
      </View>
      <Row style={{ alignItems: "flex-start" }}>
        <Field
          label="Spending date (YYYY-MM-DD) · Day starts at 4 AM"
          value={date}
          onChangeText={setDate}
          style={{ flex: 1 }}
        />
        <Field
          label="Note (optional)"
          value={note}
          onChangeText={setNote}
          style={{ flex: 1 }}
        />
      </Row>
      <View style={{ gap: 9 }}>
        <T style={{ fontSize: 12, fontWeight: "600" }}>Paid by</T>
        <Row style={{ flexWrap: "wrap" }}>
          {people.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              selected={paidBy === p.id}
              onPress={() => setPaidBy(p.id)}
            />
          ))}
        </Row>
      </View>
      <Row style={{ flexWrap: "wrap" }}>
        {["UPI", "Card", "Cash", "Bank transfer"].map((m) => (
          <Chip
            key={m}
            label={m}
            selected={method === m}
            onPress={() => setMethod(m)}
          />
        ))}
      </Row>
      <View style={{ gap: 9 }}>
        <T style={{ fontSize: 12, fontWeight: "600" }}>
          How would you like to split?
        </T>
        <Row style={{ flexWrap: "wrap" }}>
          {["Equal", "Exact", "Percentage", "Shares", "Itemized"].map((m) => (
            <Chip
              key={m}
              label={m}
              selected={mode === m}
              onPress={() => setMode(m)}
            />
          ))}
        </Row>
      </View>
      {mode !== "Itemized" ? (
        <View style={{ gap: 12 }}>
          <Row style={{ flexWrap: "wrap" }}>
            {people.map((p) => (
              <Chip
                key={p.id}
                label={p.name}
                selected={selected.includes(p.id)}
                onPress={() =>
                  setSelected(
                    selected.includes(p.id)
                      ? selected.filter((id) => id !== p.id)
                      : [...selected, p.id],
                  )
                }
              />
            ))}
          </Row>
          {!["Equal", "Itemized"].includes(mode) &&
            selected.map((id) => (
              <Field
                key={id}
                label={`${state.users.find((u) => u.id === id)?.name} — ${mode === "Exact" ? "amount (₹)" : mode === "Percentage" ? "percentage (%)" : "shares"}`}
                value={weights[id] || ""}
                numeric
                onChangeText={(v) => setWeights({ ...weights, [id]: v })}
              />
            ))}
        </View>
      ) : (
        <View style={{ gap: 16 }}>
          {items.map((item, index) => (
            <Card
              key={item.id}
              style={{ padding: 16, gap: 12, backgroundColor: c.soft }}
            >
              <Row>
                <Field
                  label={`Item ${index + 1}`}
                  value={item.name}
                  onChangeText={(v) =>
                    setItems(
                      items.map((i) =>
                        i.id === item.id ? { ...i, name: v } : i,
                      ),
                    )
                  }
                  placeholder="Margherita pizza"
                  style={{ flex: 1.6 }}
                />
                <Field
                  label="Price (₹)"
                  value={item.price}
                  numeric
                  onChangeText={(v) =>
                    setItems(
                      items.map((i) =>
                        i.id === item.id ? { ...i, price: v } : i,
                      ),
                    )
                  }
                  style={{ flex: 1 }}
                />
              </Row>
              <Row style={{ flexWrap: "wrap" }}>
                {people.map((p) => (
                  <Chip
                    key={p.id}
                    label={p.name}
                    selected={item.people.includes(p.id)}
                    onPress={() =>
                      setItems(
                        items.map((i) =>
                          i.id === item.id
                            ? {
                                ...i,
                                people: i.people.includes(p.id)
                                  ? i.people.filter((id) => id !== p.id)
                                  : [...i.people, p.id],
                              }
                            : i,
                        ),
                      )
                    }
                  />
                ))}
                {items.length > 1 && (
                  <Button
                    title="Remove item"
                    icon={Trash2}
                    variant="ghost"
                    small
                    onPress={() =>
                      setItems(items.filter((i) => i.id !== item.id))
                    }
                  />
                )}
              </Row>
            </Card>
          ))}
          <Button
            title="Add receipt item"
            icon={Plus}
            variant="secondary"
            onPress={() =>
              setItems([
                ...items,
                { id: uid(), name: "", price: "", people: [...selected] },
              ])
            }
          />
          <Field
            label="Tax, tip & delivery combined (₹, optional)"
            value={fees}
            numeric
            onChangeText={setFees}
            placeholder="Allocated proportionally to each person's items"
          />
        </View>
      )}
      {preview && (
        <Card style={{ backgroundColor: c.pale, gap: 12, padding: 18 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <T style={{ fontWeight: "600" }}>Split preview</T>
            <T style={{ fontWeight: "600" }}>{money(preview.total, true)}</T>
          </Row>
          {preview.splits.map((s) => (
            <Row key={s.userId} style={{ justifyContent: "space-between" }}>
              <T muted>{state.users.find((u) => u.id === s.userId)?.name}</T>
              <T>{money(s.amount, true)}</T>
            </Row>
          ))}
        </Card>
      )}
      {!!error && (
        <T accessibilityRole="alert" style={{ color: c.red }}>
          {error}
        </T>
      )}
      <Button title="Save expense" icon={Check} onPress={save} />
    </Sheet>
  );
}
export function CreateForm({
  kind,
  state,
  onSave,
  onClose,
}: {
  kind: Exclude<FormKind, "expense">;
  state: State;
  onSave: (data: Group | SavingsGoal | Subscription) => void;
  onClose: () => void;
}) {
  const { workspace } = useWorkspace();
  const [savingsKind, setSavingsKind] = useState<SavingsKind>("online"),
    [balance, setBalance] = useState("");
  const c = useTheme(),
    [name, setName] = useState(""),
    [amount, setAmount] = useState(""),
    [date, setDate] = useState(today()),
    [end, setEnd] = useState(today()),
    [members, setMembers] = useState(["me"]),
    [emoji, setEmoji] = useState(
      kind === "trip" ? "🌴" : kind === "goal" ? "✨" : "🏡",
    ),
    [category, setCategory] = useState<Category>("Entertainment"),
    [error, setError] = useState("");
  const title =
    kind === "goal"
      ? "Add your savings"
      : kind === "subscription"
        ? "Add a recurring bill"
        : kind === "trip"
          ? "Plan your next adventure"
          : "Better, together";
  function save() {
    try {
      if (!name.trim()) throw new Error("Please enter a name.");
      if (
        (kind === "trip" ||
          kind === "subscription" ||
          (kind === "goal" && amount.trim())) &&
        !validDate(date)
      )
        throw new Error("Enter a valid date (YYYY-MM-DD).");
      if (
        (kind === "subscription" || (kind === "goal" && amount.trim())) &&
        date < today()
      )
        throw new Error("Choose today or a future date.");
      if (kind === "trip" && (!validDate(end) || end < date))
        throw new Error("The end date must be on or after the start date.");
      if ((kind === "group" || kind === "trip") && members.length < 2)
        throw new Error("Choose at least one friend.");
      const base = { id: uid(), name: name.trim(), color: "#e5ecdc" };
      if (kind === "goal")
        onSave({
          ...base,
          emoji,
          kind: savingsKind,
          target: amount.trim() ? parseMoney(amount) : 0,
          saved:
            balance.trim() && Number(balance) !== 0 ? parseMoney(balance) : 0,
          date: amount.trim() ? date : "",
        });
      else if (kind === "subscription")
        onSave({
          ...base,
          amount: parseMoney(amount),
          category,
          nextDate: date,
          initial: name[0].toUpperCase(),
        });
      else
        onSave({
          ...base,
          kind,
          emoji,
          members,
          ...(kind === "trip" ? { startDate: date, endDate: end } : {}),
        });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Sheet
      title={title}
      subtitle={
        kind === "group" || kind === "trip"
          ? workspace.kind === "social"
            ? "Visible to members of this social space."
            : "Private records. Only you can see this group."
          : "Make room for what matters to you."
      }
      onClose={onClose}
    >
      <Field
        label="Name"
        value={name}
        onChangeText={setName}
        placeholder={
          kind === "goal"
            ? "My next big thing"
            : kind === "subscription"
              ? "Netflix, rent, gym…"
              : "Give your crew a name"
        }
      />
      {kind === "goal" && (
        <>
          <View style={{ gap: 10 }}>
            <T>Where is this money saved?</T>
            <Row style={{ flexWrap: "wrap" }}>
              {savingsKinds.map((k) => (
                <Chip
                  key={k.id}
                  label={k.label}
                  selected={savingsKind === k.id}
                  onPress={() => setSavingsKind(k.id)}
                />
              ))}
            </Row>
          </View>
          <Field
            label={
              savingsKind === "mutual-funds"
                ? "Current fund value (₹)"
                : "Current balance (₹)"
            }
            value={balance}
            numeric
            onChangeText={setBalance}
            placeholder="0.00"
          />
          <T muted style={{ fontSize: 11 }}>
            Track a balance, or add a target to save toward a goal.
          </T>
        </>
      )}
      {kind !== "subscription" && (
        <Row style={{ flexWrap: "wrap" }}>
          {["🏡", "🌴", "⛩️", "✨", "🍕", "☂️", "💻", "🚗"].map((e) => (
            <Chip
              key={e}
              label={e}
              selected={emoji === e}
              onPress={() => setEmoji(e)}
            />
          ))}
        </Row>
      )}
      {(kind === "goal" || kind === "subscription") && (
        <Field
          label={
            kind === "goal"
              ? "Savings target (₹, optional)"
              : "Monthly amount (₹)"
          }
          value={amount}
          onChangeText={setAmount}
          numeric
        />
      )}
      {kind !== "group" && (kind !== "goal" || !!amount.trim()) && (
        <Field
          label={`${kind === "goal" ? "Target date" : kind === "trip" ? "Start date" : "Next payment"} (YYYY-MM-DD)`}
          value={date}
          onChangeText={setDate}
        />
      )}
      {kind === "trip" && (
        <Field
          label="End date (YYYY-MM-DD)"
          value={end}
          onChangeText={setEnd}
        />
      )}
      {(kind === "group" || kind === "trip") && (
        <View style={{ gap: 10 }}>
          <T>Who’s coming?</T>
          <Row style={{ flexWrap: "wrap" }}>
            {state.users
              .filter((u) => !u.archived)
              .map((u) => (
                <Chip
                  key={u.id}
                  label={u.name}
                  selected={members.includes(u.id)}
                  onPress={() => {
                    if (u.id !== "me")
                      setMembers(
                        members.includes(u.id)
                          ? members.filter((id) => id !== u.id)
                          : [...members, u.id],
                      );
                  }}
                />
              ))}
          </Row>
        </View>
      )}
      {kind === "subscription" && (
        <>
          <Row style={{ flexWrap: "wrap" }}>
            {categories.map((cat) => (
              <Chip
                key={cat}
                label={cat}
                selected={cat === category}
                onPress={() => setCategory(cat)}
              />
            ))}
          </Row>
          <T muted style={{ lineHeight: 20, fontSize: 12 }}>
            Due bills are added automatically when Finora opens. Background
            reminders require a connected notification service.
          </T>
        </>
      )}
      {!!error && (
        <T accessibilityRole="alert" style={{ color: c.red }}>
          {error}
        </T>
      )}
      <Button
        title={
          kind === "goal"
            ? "Save savings record"
            : kind === "subscription"
              ? "Save recurring bill"
              : `Create ${kind}`
        }
        icon={Plus}
        onPress={save}
      />
    </Sheet>
  );
}
export function AmountForm({
  title,
  label = "Amount (₹)",
  initial = "",
  allowZero = false,
  onSave,
  onClose,
}: {
  title: string;
  label?: string;
  initial?: string;
  allowZero?: boolean;
  onSave: (amount: number) => void;
  onClose: () => void;
}) {
  const c = useTheme(),
    [value, setValue] = useState(initial),
    [error, setError] = useState("");
  return (
    <Sheet title={title} onClose={onClose}>
      <Field label={label} value={value} numeric onChangeText={setValue} />
      <T muted style={{ fontSize: 12 }}>
        This updates your tracker. No money is moved.
      </T>
      {!!error && <T style={{ color: c.red }}>{error}</T>}
      <Button
        title="Save amount"
        icon={Wallet}
        onPress={() => {
          try {
            onSave(
              allowZero && /^(0|0\.0{1,2})$/.test(value.trim())
                ? 0
                : parseMoney(value),
            );
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      />
    </Sheet>
  );
}
