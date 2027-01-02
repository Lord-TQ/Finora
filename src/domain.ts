export type Category =
  | "Food & drinks"
  | "Shopping"
  | "Transport"
  | "Entertainment"
  | "Home"
  | "Health"
  | "Other";
export const categories: Category[] = [
  "Food & drinks",
  "Shopping",
  "Transport",
  "Entertainment",
  "Home",
  "Health",
  "Other",
];
export const categoryColors: Record<Category, string> = {
  "Food & drinks": "#e7aa66",
  Shopping: "#9791cd",
  Transport: "#7eabb6",
  Entertainment: "#df91a5",
  Home: "#729d79",
  Health: "#88bfc0",
  Other: "#a5aaac",
};
export type User = {
  id: string;
  name: string;
  initials: string;
  color: string;
  archived?: boolean;
};
export type Split = { userId: string; amount: number };
export type Expense = {
  id: string;
  title: string;
  amount: number;
  category: Category;
  date: string;
  paidBy: string;
  splits: Split[];
  groupId?: string;
  note: string;
  method: string;
  subscriptionId?: string;
};
export type Group = {
  id: string;
  name: string;
  kind: "group" | "trip";
  members: string[];
  emoji: string;
  color: string;
  startDate?: string;
  endDate?: string;
};
export type SavingsKind = "mutual-funds" | "online" | "cash";
export const savingsKinds: { id: SavingsKind; label: string }[] = [
  { id: "mutual-funds", label: "Mutual funds" },
  { id: "online", label: "Online savings" },
  { id: "cash", label: "Cash savings" },
];
export type SavingsGoal = {
  id: string;
  name: string;
  target: number;
  saved: number;
  date: string;
  emoji: string;
  color: string;
  kind?: SavingsKind;
};
export type Settlement = {
  id: string;
  groupId: string;
  from: string;
  to: string;
  amount: number;
  date: string;
};
export type Subscription = {
  id: string;
  name: string;
  amount: number;
  category: Category;
  nextDate: string;
  billingDay?: number;
  color: string;
  initial: string;
};
export type State = {
  version: 1;
  profile: { name: string; email: string };
  users: User[];
  expenses: Expense[];
  groups: Group[];
  goals: SavingsGoal[];
  settlements: Settlement[];
  budgets: Record<Category, number>;
  subscriptions: Subscription[];
  dark: boolean;
  sample: boolean;
};
export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const today = () => localDate(new Date());
// Ledger entries store only a date. Use local calendar arithmetic across DST.
export const SPENDING_DAY_HOUR = 4;
export function spendingDate(now = new Date()) {
  const day = new Date(now);
  if (day.getHours() < SPENDING_DAY_HOUR) day.setDate(day.getDate() - 1);
  return localDate(day);
}
export function nextSpendingReset(now: Date) {
  const reset = new Date(now);
  if (now.getHours() >= SPENDING_DAY_HOUR) reset.setDate(reset.getDate() + 1);
  reset.setHours(SPENDING_DAY_HOUR, 0, 0, 0);
  return reset;
}
export function localDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function validDate(value: string) {
  const d = new Date(`${value}T12:00:00`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !isNaN(d.getTime()) &&
    localDate(d) === value
  );
}
export function money(amount: number, decimals = false) {
  return (
    "₹" +
    (amount / 100).toLocaleString("en-IN", {
      maximumFractionDigits: decimals ? 2 : 0,
      minimumFractionDigits: decimals ? 2 : 0,
    })
  );
}
export function parseMoney(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim()))
    throw new Error("Enter an amount with at most two decimal places.");
  const n = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(n) || n <= 0 || n > 10000000000)
    throw new Error("Enter an amount between ₹0.01 and ₹10 crore.");
  return n;
}
// Largest-remainder allocation preserves every paisa, including uneven splits.
export function allocate(
  total: number,
  ids: string[],
  weights: number[] = ids.map(() => 1),
): Split[] {
  if (
    !Number.isSafeInteger(total) ||
    total < 0 ||
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.length !== weights.length ||
    weights.some((w) => !Number.isFinite(w) || w < 0) ||
    weights.reduce((a, b) => a + b, 0) <= 0
  )
    throw new Error("Choose people and valid positive split weights.");
  const sum = weights.reduce((a, b) => a + b, 0);
  const scale = Math.max(...weights);
  const normalized = Number.isFinite(sum) && Number.isFinite(total * scale) ? weights : weights.map(w => w / scale);
  const denominator = normalized.reduce((a, b) => a + b, 0);
  const raw = normalized.map((w) => (total * w) / denominator),
    values = raw.map(Math.floor);
  const order = raw
    .map((n, i) => ({ i, remainder: n - values[i] }))
    .sort((a, b) => b.remainder - a.remainder);
  for (
    let i = 0, left = total - values.reduce((a, b) => a + b, 0);
    i < left;
    i++
  )
    values[order[i % order.length].i]++;
  return ids.map((userId, i) => ({ userId, amount: values[i] }));
}
export function exactSplit(total: number, shares: Split[]): Split[] {
  if (!shares.length || new Set(shares.map(share => share.userId)).size !== shares.length ||
      shares.some(share => !Number.isSafeInteger(share.amount) || share.amount < 0) ||
      shares.reduce((sum, share) => sum + share.amount, 0) !== total)
    throw new Error("Use each person once and make sure the exact amounts add up to the expense total.");
  return shares;
}
export function itemizedSplit(
  items: { amount: number; people: string[] }[],
  fees: number,
): Split[] {
  if (!items.length || !Number.isSafeInteger(fees) || fees < 0)
    throw new Error("Add at least one item and valid fees.");
  const totals = new Map<string, number>();
  items.forEach((item) => {
    if (item.amount <= 0) throw new Error("Each item needs a price.");
    allocate(item.amount, item.people).forEach(
      (s) => totals.set(s.userId, (totals.get(s.userId) ?? 0) + s.amount),
    );
  });
  const ids = [...totals.keys()];
  return allocate(
    fees,
    ids,
    ids.map((id) => totals.get(id)!),
  ).map((s) => ({ userId: s.userId, amount: totals.get(s.userId)! + s.amount }));
}
export function balances(expenses: Expense[], settlements: Settlement[] = []) {
  const result = new Map<string, number>();
  const add = (id: string, amount: number) => result.set(id, (result.get(id) ?? 0) + amount);
  for (const e of expenses) {
    add(e.paidBy, e.amount);
    for (const share of e.splits) add(share.userId, -share.amount);
  }
  for (const s of settlements) {
    add(s.from, s.amount);
    add(s.to, -s.amount);
  }
  return Object.fromEntries(result);
}
// Greedy net settlement: at most n-1 transfers, without circular debts.
// It reduces transfers but is not a globally minimum-transfer optimizer.
export function simplifyDebts(net: Record<string, number>) {
  if (
    Object.values(net).some((n) => !Number.isSafeInteger(n)) ||
    Object.values(net).reduce((a, b) => a + b, 0) !== 0
  )
    throw new Error("Balances must sum to zero.");
  const debtors = Object.entries(net)
    .filter(([, n]) => n < 0)
    .map(([id, n]) => ({ id, amount: -n }))
    .sort((a, b) => b.amount - a.amount);
  const creditors = Object.entries(net)
    .filter(([, n]) => n > 0)
    .map(([id, amount]) => ({ id, amount }))
    .sort((a, b) => b.amount - a.amount);
  const payments: { from: string; to: string; amount: number }[] = [];
  let d = 0,
    c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].amount, creditors[c].amount);
    payments.push({ from: debtors[d].id, to: creditors[c].id, amount });
    debtors[d].amount -= amount;
    creditors[c].amount -= amount;
    if (!debtors[d].amount) d++;
    if (!creditors[c].amount) c++;
  }
  return payments;
}
export function myShare(e: Expense) {
  return e.method === "Settlement"
    ? 0
    : e.splits.find((s) => s.userId === "me")?.amount || 0;
}
export function nextMonth(date: string, billingDay?: number) {
  const d = new Date(date + "T12:00:00");
  const day = billingDay || d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, end));
  return localDate(d);
}
export function processRenewals(state: State, asOf = today()): State {
  const expenses = [...state.expenses];
  const subscriptions = state.subscriptions.map((s) => {
    let nextDate = s.nextDate;
    if (!validDate(nextDate)) return s;
    const billingDay = s.billingDay || Number(nextDate.slice(8));
    while (nextDate <= asOf) {
      const id = `renewal-${s.id}-${nextDate}`;
      if (!expenses.some((e) => e.id === id))
        expenses.push({
          id,
          title: s.name,
          amount: s.amount,
          category: s.category,
          date: nextDate,
          paidBy: "me",
          splits: [{ userId: "me", amount: s.amount }],
          note: "Recurring monthly expense",
          method: "Card",
          subscriptionId: s.id,
        });
      nextDate = nextMonth(nextDate, billingDay);
    }
    return { ...s, nextDate, billingDay };
  });
  return { ...state, expenses, subscriptions };
}
export function csvExport(expenses: Expense[]) {
  const cell = (v: string) =>
    '"' + (/^[=+@\-\t\r]/.test(v) ? "'" : "") + v.replace(/"/g, '""') + '"';
  return (
    "\uFEFF" +
    [
      "Date,Description,Category,Total INR,Your share INR,Payment,Note",
      ...expenses.map((e) =>
        [
          e.date,
          e.title,
          e.category,
          (e.amount / 100).toFixed(2),
          (myShare(e) / 100).toFixed(2),
          e.method,
          e.note,
        ]
          .map(cell)
          .join(","),
      ),
    ].join("\r\n")
  );
}
