import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  ScrollView,
  Pressable,
  TextInput,
  useWindowDimensions,
  Platform,
  Share,
  Switch,
  AppState,
} from "react-native";

import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Svg, { Circle, Path } from "react-native-svg";
import {
  LayoutDashboard,
  ArrowLeftRight,
  Users,
  Plane,
  Sprout,
  ChartNoAxesCombined,
  Settings,
  Plus,
  Bell,
  Search,
  ChevronDown,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRight,
  ArrowLeft,
  Wallet,
  Coffee,
  ShoppingBag,
  Car,
  Film,
  House,
  Heart,
  Ellipsis,
  Download,
  Check,
  Trash2,
  Moon,
  Sun,
  ShieldCheck,
  Leaf,
  X,
  LucideIcon,
  CalendarDays,
  Repeat2,
} from "lucide-react-native";
import {
  Theme,
  light,
  dark,
  useTheme,
  T,
  Row,
  Card,
  Button,
  IconButton,
  Chip,
  Field,
  Progress,
  SectionTitle,
  Avatar,
  Empty,
  Sheet,
} from "./src/ui";
import {
  State,
  Expense,
  Group,
  SavingsGoal,
  Subscription,
  Category,
  categories,
  categoryColors,
  money,
  myShare,
  today,
  localDate,
  balances,
  uid,
  processRenewals,
  csvExport,
} from "./src/domain";
import { BalanceDetail, BalanceDetails } from "./src/BalanceDetails";
import { DIRECT_PAYMENT_NOTE, groupSettlementPlan, outsideGroupBalances, PairBalance } from "./src/ledgerBreakdown";
import { emptyState } from "./src/empty";
import { useWorkspace } from "./src/AccountShell";
import { LocalShell } from "./src/LocalShell";
import {useLogin} from "./src/Login";
import {privateMode} from "./src/supabase/client";
import {PrivateProvider,PrivatePanel,PrivateAccount,useSharedNotice} from "./src/Private";
import { OnlineAccount } from "./src/OnlineAccount";
import { Friends, launchFriendInvite } from "./src/Friends";
import { Collaboration, launchGroupInvite } from "./src/Collaboration";
import { SharedExpenses } from "./src/SharedExpenses";
import { SharedSyncPanel,SharedSyncRunner } from "./src/SharedSyncPanel";
import { useDailyNotifications } from "./src/useDailyNotifications";
import { DAILY_LIMIT } from "./src/spendingNotifications";
import {
  MonthlyExpenses,
  SocialMembers,
  SavingsSummary,
} from "./src/Management";
import { SavingsKind } from "./src/domain";
import { ExpenseForm, CreateForm, AmountForm, FormKind } from "./src/forms";

type Page =
  | "Overview"
  | "Monthly Expenses"
  | "Expenses"
  | "Groups"
  | "Trips"
  | "Friends"
  | "Savings"
  | "Insights"
  | "Settings";
const navigation: { title: Page; icon: LucideIcon }[] = [
  { title: "Overview", icon: LayoutDashboard },
  { title: "Expenses", icon: ArrowLeftRight },
  { title: "Monthly Expenses", icon: CalendarDays },
  { title: "Groups", icon: Users },
  { title: "Trips", icon: Plane },
  { title: "Friends", icon: Users },
  { title: "Savings", icon: Sprout },
  { title: "Insights", icon: ChartNoAxesCombined },
];
const categoryIcons: Record<Category, LucideIcon> = {
  "Food & drinks": Coffee,
  Shopping: ShoppingBag,
  Transport: Car,
  Entertainment: Film,
  Home: House,
  Health: Heart,
  Other: Ellipsis,
};

function prettyDate(date: string) {
  return new Date(date + "T12:00:00").toLocaleDateString("en-IN", {
    month: "short",
    day: "numeric",
  });
}
function monthLabel(month: string) {
  return new Date(month + "-01T12:00:00").toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}
function Logo({ small = false }: { small?: boolean }) {
  return (
    <Row style={{ gap: 10 }}>
      <View
        style={{
          width: small ? 32 : 37,
          height: small ? 32 : 37,
          borderRadius: 12,
          backgroundColor: "#255e43",
          alignItems: "center",
          justifyContent: "center",
          transform: [{ rotate: "-5deg" }],
        }}
      >
        <Leaf color="#e0ecc9" size={small ? 20 : 24} strokeWidth={1.8} />
      </View>
      <T
        style={{
          fontSize: small ? 23 : 27,
          fontWeight: "700",
          letterSpacing: -1.3,
        }}
      >
        finora<T style={{ color: "#6b9471", fontSize: 28 }}>.</T>
      </T>
    </Row>
  );
}
export default function App(){return encrypted ? <PrivateProvider><Root/></PrivateProvider> : <Root/>}
const encrypted = privateMode && (Platform.OS === "android" || Platform.OS === "web");
function Root() {
  return (
    <SafeAreaProvider>
      {!encrypted && <SharedSyncRunner />}
      <Theme.Provider value={light}>
        <SafeAreaView style={{ flex: 1, backgroundColor: light.bg }}>
          <LocalShell>
            {(state, commit, error) => (
              <Finora
                key="device"
                state={state}
                setState={commit}
                storageError={error}
              />
            )}
          </LocalShell>
        </SafeAreaView>
      </Theme.Provider>
    </SafeAreaProvider>
  );
}
function Finora({
  state,
  setState,
  storageError,
}: {
  state: State;
  setState: (next: State | ((s: State) => State)) => Promise<boolean>;
  storageError: string;
}) {
  const { workspace, user: accountUser, openAccount, saving } = useWorkspace();
  const social = workspace.kind === "social";
  const accountLogin=useLogin();
  useEffect(()=>{
    if(encrypted && accountLogin.ready && accountLogin.session && !accountLogin.code) setPage("Friends");
  },[accountLogin.ready,accountLogin.session?.user.id,accountLogin.code]);
  const [savingsEdit, setSavingsEdit] = useState(false);
  const [savingsFilter, setSavingsFilter] = useState<SavingsKind | "all">(
    "all",
  );
  const c = useTheme(),
    { width } = useWindowDimensions(),
    desktop = width >= 1050,
    wide = width >= 1250;
  const [page, setPage] = useState<Page>(() => launchGroupInvite() ? "Groups" : launchFriendInvite() ? "Friends" : "Overview"),
    [form, setForm] = useState<FormKind | null>(null),
    [outsideView, setOutsideView] = useState(false),
    [balanceDetail, setBalanceDetail] = useState<BalanceDetail | null>(null),
    [selectedGroup, setSelectedGroup] = useState<string | null>(null),
    [formGroup, setFormGroup] = useState<string | undefined>(),
    [selectedExpense, setSelectedExpense] = useState<Expense | null>(null),
    [publishing, setPublishing] = useState(false),
    [fundGoal, setFundGoal] = useState<SavingsGoal | null>(null),
    [editBudget, setEditBudget] = useState<Category | null>(null),
    [notifications, setNotifications] = useState(false),
    [showMonths, setShowMonths] = useState(false),
    [selectedMonth, setMonth] = useState<string>(),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("All"),
    [toast, setToast] = useState(""),
    [confirm, setConfirm] = useState<{
      title: string;
      message: string;
      action: () => void;
    } | null>(null),
    [friendForm, setFriendForm] = useState(false),
    [friendName, setFriendName] = useState("");
  const daily = useDailyNotifications(state.expenses);
  const sharedNotice = useSharedNotice();
  useEffect(() => {
    if (sharedNotice) setToast("A transaction was added to Finora.");
  }, [sharedNotice]);
  const currentMonth = daily.date.slice(0, 7);
  const month = filter === "Today" ? currentMonth : selectedMonth ?? currentMonth;
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (daily.incoming) setToast(daily.incoming.message);
  }, [daily.incoming?.id]);
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(""), 3800);
      return () => clearTimeout(t);
    }
  }, [toast]);
  function go(next: Page) {
    setPage(next);
    if (next === "Expenses") setOutsideView(false);
    setSelectedGroup(null);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }
  function addExpense(groupId?: string) {
    setFormGroup(groupId);
    setForm("expense");
  }
  function update(fn: (s: State) => State, message: string) {
    void setState(fn).then((ok) => {
      if (ok) setToast(message);
    });
  }
  const expenses = state.expenses.filter((e) => e.date.startsWith(month));
  const spent = expenses.reduce((a, e) => a + myShare(e), 0),
    budget = Object.values(state.budgets).reduce((a, b) => a + b, 0);
  const catTotals = categories.map((cat) => ({
    cat,
    amount: expenses
      .filter((e) => e.category === cat)
      .reduce((a, e) => a + myShare(e), 0),
  }));
  const outsideExpenses = useMemo(() => state.expenses.filter(e => !e.groupId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)), [state.expenses]);
  const pairBalances = useMemo(() => outsideGroupBalances(state.expenses).filter(pair => pair.amount > 0), [state.expenses]);
  const personName = (id: string) => state.users.find(person => person.id === id)?.name ?? id;
  const involvesMe = (e: Expense) => e.paidBy === "me" || e.splits.some(split => split.userId === "me" && split.amount > 0);
  const outsideSections = [
    { label: "My transactions with others", expenses: outsideExpenses.filter(e => involvesMe(e) && (e.paidBy !== "me" || e.splits.some(split => split.userId !== "me" && split.amount > 0))), pairs: pairBalances.filter(pair => pair.from === "me" || pair.to === "me") },
    { label: "Transactions between others", expenses: outsideExpenses.filter(e => !involvesMe(e)), pairs: pairBalances.filter(pair => pair.from !== "me" && pair.to !== "me") },
  ];
  const groupNets = state.groups.map((g) => ({
    group: g,
    net: balances(
      state.expenses.filter((e) => e.groupId === g.id),
      state.settlements.filter((s) => s.groupId === g.id),
    ),
  }));
  const owed = groupNets.reduce((sum, { net }) => sum + Math.max(0, net.me || 0), 0)
    + pairBalances.reduce((sum, pair) => sum + (pair.to === "me" ? pair.amount : 0), 0);
  const owe = groupNets.reduce((sum, { net }) => sum + Math.max(0, -(net.me || 0)), 0)
    + pairBalances.reduce((sum, pair) => sum + (pair.from === "me" ? pair.amount : 0), 0);
  const saved = state.goals.reduce((a, g) => a + g.saved, 0),
    target = state.goals.reduce((a, g) => a + g.target, 0);
  const recent = [...expenses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
  );
  const currentGroup = state.groups.find((g) => g.id === selectedGroup);
  const alerts = [
    ...catTotals
      .filter(
        (x) =>
          x.amount >= state.budgets[x.cat] * 0.85 && state.budgets[x.cat] > 0,
      )
      .map(
        (x) =>
          `${x.cat}: ${state.budgets[x.cat] ? Math.round((x.amount / state.budgets[x.cat]) * 100) + "%" : "Not set"} of your monthly budget used.`,
      ),
    ...state.subscriptions
      .filter(
        (s) =>
          (new Date(s.nextDate + "T12:00:00").getTime() -
            new Date(today() + "T12:00:00").getTime()) /
            86400000 <=
          7,
      )
      .map(
        (s) =>
          `${s.name} renews on ${prettyDate(s.nextDate)} — ${money(s.amount)}.`,
      ),
  ];
  const openDebts = () => {
    go("Expenses");
    setOutsideView(true);
  };
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    return localDate(d).slice(0, 7);
  });
  async function exportData() {
    const csv = csvExport(expenses);
    if (Platform.OS === "web") {
      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8;" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `finora-${month}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else await Share.share({ title: `Finora ${month}`, message: csv });
    setToast("Your statement is ready.");
  }
  function settle(groupId: string, from: string, to: string, amount: number) {
    setConfirm({
      title: "Record this settlement?",
      message: `${state.users.find((u) => u.id === from)?.name} paid ${money(amount, true)} to ${state.users.find((u) => u.id === to)?.name}. Only confirm after the payment has happened. Finora does not transfer money.`,
      action: () =>
        update(
          (s) => ({
            ...s,
            settlements: [
              ...s.settlements,
              { id: uid(), groupId, from, to, amount, date: today() },
            ],
          }),
          "Settlement recorded. A little less to keep track of.",
        ),
    });
  }
  function recordOutsidePayment(pair: PairBalance) {
    setConfirm({
      title: "Record this payment?",
      message: personName(pair.from) + " paid " + money(pair.amount, true) + " to " + personName(pair.to) + ". Confirm after the payment has happened.",
      action: () => update(s => ({
        ...s,
        expenses: [...s.expenses, {
          id: uid(), title: "Friend settlement", amount: pair.amount, category: "Other",
          date: today(), paidBy: pair.from, splits: [{ userId: pair.to, amount: pair.amount }],
          note: DIRECT_PAYMENT_NOTE, method: "Settlement",
        }],
      }), "Payment recorded."),
    });
  }
  function BalanceRow({ payment, onDetails, onPaid }: {
    payment: { from: string; to: string; amount: number };
    onDetails: () => void;
    onPaid: () => void;
  }) {
    const label = personName(payment.from) + " owes " + personName(payment.to);
    return (
      <Row style={{ paddingVertical: 12, gap: 10, flexWrap: "wrap" }}>
        <Pressable accessibilityRole="button"
          accessibilityLabel={label + " " + money(payment.amount, true) + ", view breakdown"}
          onPress={onDetails} style={{ flex: 1, minWidth: 135, gap: 4 }}>
          <T>{label}</T>
          <T style={{ fontSize: 18, fontWeight: "600" }}>{money(payment.amount, true)}</T>
          <T style={{ color: c.green, fontSize: 12 }}>View breakdown</T>
        </Pressable>
        <Button title="Record paid" small variant="secondary" onPress={onPaid} />
      </Row>
    );
  }
  function GroupTile({ group }: { group: Group }) {
    const net = groupNets.find((g) => g.group.id === group.id)?.net.me || 0;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${group.name}`}
        onPress={() => {
          setSelectedGroup(group.id);
          setPage(group.kind === "trip" ? "Trips" : "Groups");
        }}
        style={{ flex: 1, minWidth: 190 }}
      >
        <Card style={{ padding: 19, gap: 16 }}>
          <Row style={{ justifyContent: "space-between" }}>
            <View
              style={{
                width: 45,
                height: 45,
                backgroundColor: group.color,
                borderRadius: 13,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <T style={{ fontSize: 24 }}>{group.emoji}</T>
            </View>
            <ArrowUpRight size={17} color={c.muted} />
          </Row>
          <View style={{ gap: 6 }}>
            <T style={{ fontSize: 15, fontWeight: "600" }}>{group.name}</T>
            <T muted style={{ fontSize: 11 }}>
              {group.members.length} members ·{" "}
              {state.expenses.filter((e) => e.groupId === group.id).length}{" "}
              expenses
            </T>
          </View>
          <Row style={{ justifyContent: "space-between" }}>
            <Row style={{ gap: -7 }}>
              {group.members.slice(0, 4).map((id) => {
                const u = state.users.find((u) => u.id === id)!;
                return (
                  <Avatar
                    key={id}
                    initials={u.initials}
                    color={u.color}
                    size={27}
                  />
                );
              })}
            </Row>
            <T
              style={{
                fontSize: 11,
                fontWeight: "500",
                color: net < 0 ? c.red : c.green,
              }}
            >
              {net === 0
                ? "All settled up"
                : net > 0
                  ? `You get ${money(net, true)}`
                  : `You owe ${money(-net, true)}`}
            </T>
          </Row>
        </Card>
      </Pressable>
    );
  }
  function ExpenseRow({
    expense,
    last = false,
  }: {
    expense: Expense;
    last?: boolean;
  }) {
    const Icon = categoryIcons[expense.category],
      group = state.groups.find((g) => g.id === expense.groupId);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`View expense ${expense.title}`}
        onPress={() => setSelectedExpense(expense)}
        style={{
          paddingVertical: 14,
          borderBottomWidth: last ? 0 : 1,
          borderBottomColor: c.border,
        }}
      >
        <Row>
          <View
            style={{
              width: 41,
              height: 41,
              borderRadius: 13,
              backgroundColor: categoryColors[expense.category] + "26",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon
              size={19}
              color={categoryColors[expense.category]}
              strokeWidth={1.7}
            />
          </View>
          <View style={{ flex: 1, gap: 5 }}>
            <T style={{ fontSize: 13, fontWeight: "500" }}>{expense.title}</T>
            <T muted style={{ fontSize: 11 }}>
              {group?.name || expense.category} · {prettyDate(expense.date)} · Paid by {personName(expense.paidBy)}
            </T>
          </View>
          <View style={{ alignItems: "flex-end", gap: 5 }}>
            <T style={{ fontSize: 14, fontWeight: "600" }}>
              {money(expense.amount, true)}
            </T>
            <T muted style={{ fontSize: 10 }}>
              {expense.method === "Settlement" ? "Payment" : involvesMe(expense) ? "Your share " + money(myShare(expense), true) : expense.method}
            </T>
          </View>
        </Row>
      </Pressable>
    );
  }
  function GoalRow({ goal }: { goal: SavingsGoal }) {
    return (
      <View style={{ gap: 12 }}>
        <Row>
          <View
            style={{
              width: 43,
              height: 43,
              borderRadius: 13,
              backgroundColor: goal.color,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <T style={{ fontSize: 23 }}>{goal.emoji}</T>
          </View>
          <View style={{ flex: 1, gap: 5 }}>
            <T style={{ fontWeight: "500", fontSize: 13 }}>{goal.name}</T>
            <T muted style={{ fontSize: 11 }}>
              {money(goal.saved)}{" "}
              <T muted style={{ fontSize: 10 }}>
                {goal.target
                  ? `of ${money(goal.target)}`
                  : goal.kind === "mutual-funds"
                    ? "Mutual funds"
                    : goal.kind === "online"
                      ? "Online savings"
                      : "Cash savings"}
              </T>
            </T>
          </View>
          <T style={{ color: c.green, fontSize: 12, fontWeight: "600" }}>
            {goal.target
              ? Math.round((goal.saved / goal.target) * 100) + "%"
              : "Saved"}
          </T>
        </Row>
        {goal.target > 0 && <Progress value={goal.saved / goal.target} />}
      </View>
    );
  }
  function SpendingChart() {
    const values = [0, 0, 0, 0, 0];
    expenses.forEach(
      (e) =>
        (values[Math.min(4, Math.floor((Number(e.date.slice(8)) - 1) / 7))] +=
          myShare(e)),
    );
    const max = Math.max(...values, 100000);
    return (
      <View
        style={{ flexDirection: "row", height: 172, gap: 14, marginTop: 20 }}
      >
        <View style={{ justifyContent: "space-between", paddingBottom: 26 }}>
          <T muted style={{ fontSize: 9 }}>
            {money(max)}
          </T>
          <T muted style={{ fontSize: 9 }}>
            {money(max / 2)}
          </T>
          <T muted style={{ fontSize: 9 }}>
            ₹0
          </T>
        </View>
        <View style={{ flex: 1 }}>
          <View
            style={{
              position: "absolute",
              top: 3,
              bottom: 27,
              left: 0,
              right: 0,
              justifyContent: "space-between",
            }}
          >
            {[0, 1, 2].map((i) => (
              <View
                key={i}
                style={{
                  borderBottomColor: c.border,
                  borderBottomWidth: 1,
                  borderStyle: "dashed",
                }}
              />
            ))}
          </View>
          <Row style={{ height: "100%", alignItems: "flex-end", gap: 18 }}>
            {values.map((v, i) => (
              <View
                key={i}
                style={{
                  flex: 1,
                  height: "100%",
                  justifyContent: "flex-end",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <View
                  accessibilityLabel={`Week ${i + 1}: ${money(v)}`}
                  style={{
                    height: Math.max(v > 0 ? 6 : 2, (v / max) * 133),
                    backgroundColor:
                      i === 0 ? "#2d694b" : i === 1 ? "#91af79" : "#c4d5ad",
                    width: "75%",
                    maxWidth: 50,
                    borderTopLeftRadius: 7,
                    borderTopRightRadius: 7,
                  }}
                />
                <T muted style={{ fontSize: 10 }}>
                  Week {i + 1}
                </T>
              </View>
            ))}
          </Row>
        </View>
      </View>
    );
  }
  function CategoryChart() {
    const total = catTotals.reduce((a, x) => a + x.amount, 0);
    let offset = 0;
    const radius = 60,
      circumference = 2 * Math.PI * radius;
    return (
      <>
        <View
          style={{
            alignItems: "center",
            justifyContent: "center",
            height: 177,
          }}
        >
          <Svg width={175} height={175} viewBox="0 0 175 175">
            <Circle
              cx={87.5}
              cy={87.5}
              r={radius}
              stroke={c.border}
              strokeWidth={20}
              fill="none"
            />
            {catTotals
              .filter((x) => x.amount > 0)
              .map((x) => {
                const portion = (x.amount / total) * circumference,
                  start = offset;
                offset += portion;
                return (
                  <Circle
                    key={x.cat}
                    cx={87.5}
                    cy={87.5}
                    r={radius}
                    stroke={categoryColors[x.cat]}
                    strokeWidth={20}
                    fill="none"
                    strokeDasharray={`${Math.max(0, portion - 3)} ${circumference - Math.max(0, portion - 3)}`}
                    strokeDashoffset={-start}
                    rotation={-90}
                    origin="87.5,87.5"
                  />
                );
              })}
          </Svg>
          <View style={{ position: "absolute", alignItems: "center", gap: 5 }}>
            <T muted style={{ fontSize: 10 }}>
              TOTAL SPENT
            </T>
            <T style={{ fontSize: 21, fontWeight: "600", letterSpacing: -0.6 }}>
              {money(total)}
            </T>
          </View>
        </View>
        <View style={{ gap: 11, marginTop: 15 }}>
          {catTotals
            .filter((x) => x.amount > 0)
            .sort((a, b) => b.amount - a.amount)
            .map((x) => (
              <Row key={x.cat} style={{ gap: 8 }}>
                <View
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 3,
                    backgroundColor: categoryColors[x.cat],
                  }}
                />
                <T muted style={{ flex: 1, fontSize: 11 }}>
                  {x.cat}
                </T>
                <T style={{ fontSize: 11, fontWeight: "500" }}>
                  {total ? Math.round((x.amount / total) * 100) : 0}%
                </T>
              </Row>
            ))}
        </View>
      </>
    );
  }
  function Budgets({ all = false }: { all?: boolean }) {
    return (
      <View style={{ gap: 22 }}>
        {(all
          ? catTotals
          : catTotals.filter((x) => x.cat !== "Home").slice(0, 3)
        ).map((x) => (
          <View key={x.cat} style={{ gap: 9 }}>
            <Row style={{ justifyContent: "space-between" }}>
              <T style={{ fontSize: 12 }}>{x.cat}</T>
              {all && (
                <Button
                  title="Edit budget"
                  variant="ghost"
                  small
                  onPress={() => setEditBudget(x.cat)}
                />
              )}
            </Row>
            <Progress
              value={state.budgets[x.cat] ? x.amount / state.budgets[x.cat] : 0}
              color={
                x.amount > state.budgets[x.cat] ? c.red : categoryColors[x.cat]
              }
            />
            <Row style={{ justifyContent: "space-between" }}>
              <T muted style={{ fontSize: 10 }}>
                {money(x.amount)} of {money(state.budgets[x.cat])}
              </T>
              <T muted style={{ fontSize: 10 }}>
                {state.budgets[x.cat]
                  ? Math.round((x.amount / state.budgets[x.cat]) * 100) + "%"
                  : "Not set"}
              </T>
            </Row>
          </View>
        ))}
      </View>
    );
  }
  const panelTitle =
    currentGroup?.name ||
    (page === "Overview"
      ? `A little clarity. A lot of possibility.`
      : page === "Monthly Expenses"
        ? "Your regular bills and monthly spending, together."
      : page === "Expenses"
        ? "Every little thing, accounted for."
        : page === "Groups"
          ? "Shared moments. Simple splits."
          : page === "Trips"
            ? "Collect memories, not IOUs."
            : page === "Savings"
              ? "Make someday a little closer."
              : page === "Insights"
                ? "Know where your money goes."
                : page === "Friends"
                  ? encrypted ? "Search by username and manage requests." : "Find people and manage friend requests."
                  : "Make yourself at home.");
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      <StatusBar style={state.dark ? "light" : "dark"} />
      {desktop && (
        <View
          style={{
            width: 224,
            backgroundColor: c.card,
            borderRightWidth: 1,
            borderColor: c.border,
            paddingHorizontal: 22,
            paddingTop: 35,
            paddingBottom: 22,
          }}
        >
          <View style={{ paddingLeft: 9, marginBottom: 46 }}>
            <Logo />
          </View>
          <T
            muted
            style={{
              fontSize: 9,
              letterSpacing: 1.8,
              marginLeft: 15,
              marginBottom: 17,
            }}
          >
            YOUR MONEY, IN BALANCE
          </T>
          <View style={{ gap: 7 }}>
            {navigation
              .filter(
                (n) => !social || !["Savings", "Insights"].includes(n.title),
              )
              .map(({ title, icon: Icon }) => (
                <Pressable
                  key={title}
                  accessibilityRole="button"
                  accessibilityLabel={title}
                  onPress={() => go(title)}
                  style={{
                    paddingHorizontal: 15,
                    paddingVertical: 14,
                    borderRadius: 11,
                    backgroundColor: page === title ? c.pale : "transparent",
                  }}
                >
                  <Row style={{ gap: 13 }}>
                    <Icon
                      color={page === title ? c.green : c.muted}
                      size={19}
                      strokeWidth={1.7}
                    />
                    <T
                      style={{
                        color: page === title ? c.green : c.muted,
                        fontSize: 13,
                        fontWeight: page === title ? "600" : "400",
                      }}
                    >
                      {title}
                    </T>
                    {title === "Groups" && (
                      <View
                        style={{
                          marginLeft: "auto",
                          backgroundColor: c.soft,
                          borderRadius: 5,
                          paddingHorizontal: 6,
                          paddingVertical: 2,
                        }}
                      >
                        <T muted style={{ fontSize: 9 }}>
                          {
                            state.groups.filter((g) => g.kind === "group")
                              .length
                          }
                        </T>
                      </View>
                    )}
                  </Row>
                </Pressable>
              ))}
          </View>
          <View style={{ flex: 1, minHeight: 35 }} />
          {!social && (
            <View
              style={{
                backgroundColor: c.pale,
                padding: 18,
                borderRadius: 16,
                gap: 9,
                marginBottom: 24,
              }}
            >
              <Sprout color={c.green} size={24} strokeWidth={1.5} />
              <T style={{ fontSize: 13, fontWeight: "600" }}>
                Small steps. Big dreams.
              </T>
              <T muted style={{ fontSize: 11, lineHeight: 18 }}>
                Your future self will thank you for starting today.
              </T>
              <Pressable
                accessibilityRole="button"
                onPress={() => go("Savings")}
              >
                <Row style={{ gap: 5, marginTop: 4 }}>
                  <T
                    style={{ color: c.green, fontWeight: "600", fontSize: 11 }}
                  >
                    Grow your savings
                  </T>
                  <ArrowRight size={13} color={c.green} />
                </Row>
              </Pressable>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => go("Settings")}
            style={{ padding: 13 }}
          >
            <Row>
              <Settings size={19} color={c.muted} />
              <T muted style={{ fontSize: 13 }}>
                Settings
              </T>
            </Row>
          </Pressable>
          <View
            style={{ height: 1, backgroundColor: c.border, marginVertical: 16 }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            onPress={openAccount}
          >
            <Row>
              <Avatar
                initials={state.profile.name
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
                color="#e7e5d9"
                size={36}
              />
              <View style={{ flex: 1, gap: 3 }}>
                <T style={{ fontSize: 12, fontWeight: "600" }}>
                  {state.profile.name}
                </T>
                <T muted style={{ fontSize: 10 }}>
                  {social ? "Social workspace" : "Personal workspace"}
                </T>
              </View>
              <ChevronDown size={14} color={c.muted} />
            </Row>
          </Pressable>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row
          style={{
            minHeight: desktop ? 82 : 68,
            paddingHorizontal: desktop ? 35 : 20,
            borderBottomWidth: 1,
            borderColor: c.border,
            backgroundColor: c.card,
            justifyContent: "space-between",
          }}
        >
          {desktop ? (
            <Row style={{ gap: 8 }}>
              <T muted style={{ fontSize: 12 }}>
                My workspace
              </T>
              <T muted style={{ fontSize: 12 }}>
                /
              </T>
              <T style={{ fontSize: 12, fontWeight: "500" }}>{page}</T>
            </Row>
          ) : (
            <Logo small />
          )}
          <Row style={{ gap: 15 }}>
            {desktop && (
              <Row
                style={{
                  backgroundColor: c.soft,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  width: 205,
                  gap: 9,
                }}
              >
                <Search size={15} color={c.muted} />
                <TextInput
                  accessibilityLabel="Search transactions"
                  placeholder="Search transactions…"
                  placeholderTextColor={c.muted}
                  value={query}
                  onChangeText={(text) => {
                    setQuery(text);
                    go("Expenses");
                  }}
                  style={{
                    color: c.ink,
                    paddingVertical: 11,
                    fontSize: 11,
                    flex: 1,
                  }}
                />
              </Row>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              onPress={() => setNotifications(true)}
              style={{ padding: 9 }}
            >
              <Bell size={19} color={c.ink} strokeWidth={1.7} />
              {(alerts.length > 0 || daily.dailyMessages.length > 0) && (
                <View
                  style={{
                    position: "absolute",
                    top: 7,
                    right: 8,
                    width: 6,
                    height: 6,
                    backgroundColor: "#d9a278",
                    borderRadius: 4,
                    borderWidth: 1,
                    borderColor: c.card,
                  }}
                />
              )}
            </Pressable>
            <View style={{ width: 1, height: 24, backgroundColor: c.border }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open settings"
              onPress={() => go("Settings")}
            >
              <Avatar
                initials={state.profile.name
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .slice(0, 2)
                  .toUpperCase()}
                color="#e7e5d9"
                size={34}
              />
            </Pressable>
          </Row>
        </Row>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{
            paddingHorizontal: desktop ? 35 : 18,
            paddingTop: 29,
            paddingBottom: 40,
          }}
        >
          <View
            style={{
              maxWidth: 1450,
              width: "100%",
              alignSelf: "center",
              gap: 25,
            }}
          >
            <Row
              style={{
                justifyContent: "space-between",
                flexWrap: "wrap",
                rowGap: 18,
              }}
            >
              <View style={{ gap: 8, flexShrink: 1 }}>
                {currentGroup ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setSelectedGroup(null)}
                  >
                    <Row style={{ gap: 6 }}>
                      <ArrowLeft size={14} color={c.green} />
                      <T style={{ fontSize: 12, color: c.green }}>
                        Back to {page.toLowerCase()}
                      </T>
                    </Row>
                  </Pressable>
                ) : (
                  <T muted style={{ fontSize: 12 }}>
                    {page === "Overview"
                      ? `YOUR MONEY AT A GLANCE`
                      : `YOUR ${page.toUpperCase()}`}
                  </T>
                )}
                <T
                  style={{
                    fontSize: desktop ? 28 : 24,
                    fontWeight: "600",
                    letterSpacing: -1.1,
                  }}
                >
                  {page === "Overview"
                    ? `Hello, ${state.profile.name.split(" ")[0]} ${"☀️"}`
                    : currentGroup
                      ? `${currentGroup.emoji} ${currentGroup.name}`
                      : page}
                </T>
                <T muted style={{ fontSize: 12, lineHeight: 19 }}>
                  {panelTitle}
                </T>
              </View>
              <Row style={{ gap: 10, flexWrap: "wrap" }}>
                {[
                  "Overview",
                  "Expenses",
                  "Insights",
                  "Monthly Expenses",
                ].includes(page) && (
                  <Button
                    title={monthLabel(month)}
                    icon={CalendarDays}
                    variant="secondary"
                    onPress={() => setShowMonths(true)}
                  />
                )}
                {page !== "Friends" && ((page !== "Groups" && page !== "Trips") || currentGroup) && (
                  <Button
                    title={page === "Savings" ? "Add savings" : "Add expense"}
                    icon={Plus}
                    onPress={() => page === "Savings" ? setForm("goal") : addExpense(currentGroup?.id)}
                  />
                )}
              </Row>
            </Row>
            {!!storageError && (
              <T accessibilityRole="alert" style={{ color: c.red }}>
                {storageError}
              </T>
            )}

            {page === "Overview" && (
              <>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 17 }}
                >
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setMonth(undefined);
                      setFilter("Today");
                      setQuery("");
                      go("Expenses");
                    }}
                    style={{
                      flex: width >= 750 ? 1.3 : undefined,
                      flexBasis: width < 750 ? "100%" : 220,
                      minHeight: 173,
                      backgroundColor: "#24553e",
                      borderRadius: 20,
                      padding: 23,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        position: "absolute",
                        width: 190,
                        height: 190,
                        borderRadius: 95,
                        borderWidth: 1,
                        borderColor: "#70967244",
                        right: -72,
                        top: -45,
                      }}
                    />
                    <View
                      style={{
                        position: "absolute",
                        width: 150,
                        height: 150,
                        borderRadius: 75,
                        borderWidth: 1,
                        borderColor: "#70967244",
                        right: -52,
                        top: -25,
                      }}
                    />
                    <Row style={{ justifyContent: "space-between" }}>
                      <T style={{ fontSize: 12, color: "#d7e5d4" }}>
                        Today’s Spend
                      </T>
                      <CalendarDays size={18} color="#c5d6bc" strokeWidth={1.6} />
                    </Row>
                    <T
                      style={{
                        color: "#fffef4",
                        fontSize: 34,
                        fontWeight: "600",
                        letterSpacing: -1.2,
                        marginTop: 16,
                        marginBottom: 17,
                      }}
                    >
                      {money(daily.spent - (daily.spent % 100))}
                      <T style={{ color: "#b7cdb5", fontSize: 17 }}>
                        .{String(daily.spent % 100).padStart(2, "0")}
                      </T>
                    </T>
                    <Row style={{ gap: 7 }}>
                      <View
                        style={{
                          padding: 4,
                          backgroundColor: "#ffffff16",
                          borderRadius: 6,
                        }}
                      >
                        <ChartNoAxesCombined size={12} color="#c5dbb9" />
                      </View>
                      <T style={{ fontSize: 10, color: "#d7e5d4" }}>
                        {daily.spent > DAILY_LIMIT
                          ? `${money(daily.spent - DAILY_LIMIT, true)} over your ₹300 limit`
                          : `${money(DAILY_LIMIT - daily.spent, true)} left of your ₹300 daily limit`}
                      </T>
                    </Row>
                  </Pressable>
                  {[
                    {
                      label: "Monthly Spending",
                      amount: spent,
                      icon: Wallet,
                      sub: `${money(Math.max(0, budget - spent))} left in your monthly budget`,
                      color: c.green,
                      bg: c.pale,
                      onPress: () => {
                        setFilter("All");
                        setQuery("");
                        go("Expenses");
                      },
                    },
                    {
                      label: "You’re owed",
                      amount: owed,
                      icon: ArrowDownLeft,
                      sub: "Good things come back",
                      color: c.green,
                      bg: c.pale,
                      onPress: openDebts,
                    },
                    {
                      label: "You owe",
                      amount: owe,
                      icon: ArrowUpRight,
                      sub: "A clean slate feels good",
                      color: "#bd865b",
                      bg: "#f8f0e7",
                      onPress: openDebts,
                    },
                    {
                      label: "Money Saved",
                      amount: saved,
                      icon: Sprout,
                      sub: "A little closer to your goals",
                      color: "#82906b",
                      bg: "#eef1e6",
                      onPress: () => go("Savings"),
                    },
                  ]
                    .filter((stat) => !social || stat.label !== "Money Saved")
                    .map((stat) => (
                      <Pressable
                        key={stat.label}
                        accessibilityRole="button"
                        onPress={stat.onPress}
                        style={{
                          flex: 1,
                          flexBasis: width < 750 ? "45%" : undefined,
                          minWidth: width >= 750 ? 145 : undefined,
                        }}
                      >
                        <Card
                          style={{
                            minHeight: width >= 750 ? 173 : 135,
                            padding: width >= 750 ? 21 : 18,
                          }}
                        >
                          <Row style={{ justifyContent: "space-between" }}>
                            <T muted style={{ fontSize: 12 }}>
                              {stat.label}
                            </T>
                            <View
                              style={{
                                backgroundColor: stat.bg,
                                padding: 7,
                                borderRadius: 10,
                              }}
                            >
                              <stat.icon
                                size={16}
                                color={stat.color}
                                strokeWidth={1.8}
                              />
                            </View>
                          </Row>
                          <T
                            style={{
                              fontSize: 29,
                              fontWeight: "600",
                              letterSpacing: -1,
                              marginTop: 13,
                              marginBottom: 17,
                            }}
                          >
                            {money(stat.amount, stat.label !== "Money Saved")}
                          </T>
                          <T muted style={{ fontSize: 10 }}>
                            {stat.sub}
                          </T>
                        </Card>
                      </Pressable>
                    ))}
                </View>
                <View
                  style={{ flexDirection: wide ? "row" : "column", gap: 21 }}
                >
                  <View style={{ flex: 1, gap: 21 }}>
                    <Card>
                      <SectionTitle
                        title="Spending, in perspective"
                        action={social ? "Monthly expenses" : "View insights"}
                        onPress={() =>
                          go(social ? "Monthly Expenses" : "Insights")
                        }
                      />
                      <Row style={{ justifyContent: "space-between" }}>
                        <View style={{ gap: 5 }}>
                          <T
                            style={{
                              fontSize: 25,
                              fontWeight: "600",
                              letterSpacing: -0.7,
                            }}
                          >
                            {money(spent)}
                          </T>
                          <T muted style={{ fontSize: 10 }}>
                            Your share of expenses this month
                          </T>
                        </View>
                        <Row style={{ gap: 5 }}>
                          <View
                            style={{
                              width: 6,
                              height: 6,
                              backgroundColor: "#729b65",
                              borderRadius: 4,
                            }}
                          />
                          <T muted style={{ fontSize: 10 }}>
                            {monthLabel(month).split(" ")[0]}
                          </T>
                        </Row>
                      </Row>
                      <SpendingChart />
                    </Card>
                    <Card>
                      <SectionTitle
                        title="Recent transactions"
                        action="View all"
                        onPress={() => go("Expenses")}
                      />
                      {recent.length ? (
                        recent
                          .slice(0, 4)
                          .map((e, i, a) => (
                            <ExpenseRow
                              key={e.id}
                              expense={e}
                              last={i === a.length - 1}
                            />
                          ))
                      ) : (
                        <Empty
                          title="A fresh page"
                          description="Add your first expense to see your spending here."
                          action="Add expense"
                          onPress={() => addExpense()}
                        />
                      )}
                    </Card>
                    <View>
                      <SectionTitle
                        title="Life’s better together"
                        action="All groups"
                        onPress={() => go("Groups")}
                      />
                      <Row style={{ alignItems: "stretch", flexWrap: "wrap" }}>
                        {state.groups.slice(0, 3).map((g) => (
                          <GroupTile key={g.id} group={g} />
                        ))}
                        {!state.groups.length && (
                          <Card style={{ flex: 1 }}>
                            <Empty
                              title="Find your people"
                              description="Create a group for your home, friends, or next adventure."
                              action="Open groups"
                              onPress={() => go("Groups")}
                            />
                          </Card>
                        )}
                      </Row>
                    </View>
                  </View>
                  <View style={{ width: wide ? 310 : undefined, gap: 21 }}>
                    <Card>
                      <SectionTitle title="Where it’s going" />
                      <CategoryChart />
                    </Card>
                    {!social && (
                      <Card>
                        <SectionTitle
                          title="Dreams in progress"
                          action="See all"
                          onPress={() => go("Savings")}
                        />
                        <View style={{ gap: 24 }}>
                          {state.goals.slice(0, 2).map((g) => (
                            <GoalRow key={g.id} goal={g} />
                          ))}
                          {!state.goals.length && (
                            <Empty
                              title="Dream a little"
                              description="Turn your next big thing into a savings goal."
                              action="New goal"
                              onPress={() => setForm("goal")}
                            />
                          )}
                        </View>
                      </Card>
                    )}
                    {!social && (
                      <Card>
                        <SectionTitle
                          title="Coming up"
                          action="Manage"
                          onPress={() => go("Monthly Expenses")}
                        />
                        <View style={{ gap: 20 }}>
                          {state.subscriptions.slice(0, 3).map((s) => (
                            <Row key={s.id}>
                              <View
                                style={{
                                  width: 33,
                                  height: 33,
                                  borderRadius: 10,
                                  backgroundColor: s.color,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <T
                                  style={{
                                    fontWeight: "700",
                                    color: "#475c47",
                                  }}
                                >
                                  {s.initial}
                                </T>
                              </View>
                              <View style={{ flex: 1, gap: 4 }}>
                                <T style={{ fontSize: 12, fontWeight: "500" }}>
                                  {s.name}
                                </T>
                                <T muted style={{ fontSize: 10 }}>
                                  {prettyDate(s.nextDate)}
                                </T>
                              </View>
                              <T style={{ fontSize: 12, fontWeight: "500" }}>
                                {money(s.amount)}
                              </T>
                            </Row>
                          ))}
                          {!state.subscriptions.length && (
                            <T muted>No recurring bills yet.</T>
                          )}
                        </View>
                        <View
                          style={{
                            height: 1,
                            backgroundColor: c.border,
                            marginVertical: 17,
                          }}
                        />
                        <Row style={{ justifyContent: "space-between" }}>
                          <T muted style={{ fontSize: 10 }}>
                            Fixed monthly commitments
                          </T>
                          <T style={{ fontSize: 11, fontWeight: "600" }}>
                            {money(
                              state.subscriptions.reduce(
                                (a, s) => a + s.amount,
                                0,
                              ),
                            )}
                          </T>
                        </Row>
                      </Card>
                    )}
                  </View>
                </View>
                <Row
                  style={{ justifyContent: "center", gap: 6, paddingTop: 3 }}
                >
                  <ShieldCheck size={13} color={c.muted} />
                  <T muted style={{ fontSize: 10 }}>
                    A clearer picture. A calmer relationship with money.
                  </T>
                </Row>
              </>
            )}
            {page === "Monthly Expenses" && (
              <MonthlyExpenses
                state={state}
                month={month}
                onAdd={() => setForm("subscription")}
                onExpense={() => go("Expenses")}
                onRemove={(id) =>
                  setConfirm({
                    title: "Remove monthly expense?",
                    message:
                      "Future entries will stop. Existing transaction history stays.",
                    action: () =>
                      update(
                        (s) => ({
                          ...s,
                          subscriptions: s.subscriptions.filter(
                            (x) => x.id !== id,
                          ),
                        }),
                        "Monthly expense removed.",
                      ),
                  })
                }
              />
            )}
            {page === "Expenses" && (
              <>
                <Row style={{ flexWrap: "wrap" }}>
                  <Chip label="All expenses" selected={!outsideView} onPress={() => setOutsideView(false)} />
                  <Chip label="Outside groups" selected={outsideView} onPress={() => setOutsideView(true)} />
                </Row>
                {encrypted&&<PrivatePanel kind="all"/>}
                {outsideView ? (
                  <>
                    <Row style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                      <T muted>Outside-group balances and transactions · All time</T>
                      <Button title="Group balances" small variant="secondary" onPress={() => go("Groups")} />
                    </Row>
                    {!encrypted && <SharedExpenses />}
                    {outsideSections.map(section => (
                      <Card key={section.label} style={{ gap: 8 }}>
                        <SectionTitle title={section.label} />
                        {section.pairs.map(pair => (
                          <BalanceRow key={JSON.stringify([pair.from, pair.to])} payment={pair}
                            onDetails={() => setBalanceDetail({ pair })} onPaid={() => recordOutsidePayment(pair)} />
                        ))}
                        {section.pairs.length === 0 && <T muted>No outstanding balances.</T>}
                        {section.expenses.map((expense, i) => <ExpenseRow key={expense.id} expense={expense} last={i === section.expenses.length - 1} />)}
                        {section.expenses.length === 0 && <T muted>No transactions yet.</T>}
                      </Card>
                    ))}
                  </>
                ) : <Card>
                  <Row
                    style={{
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      marginBottom: 20,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 180 }}>
                      <Field
                        label="Find a transaction"
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Search by name, category or note"
                      />
                    </View>
                    <Button
                      title="Export CSV"
                      icon={Download}
                      variant="secondary"
                      onPress={exportData}
                    />
                  </Row>
                  <Row style={{ flexWrap: "wrap", marginBottom: 15 }}>
                    {["All", "Today", ...categories].map((cat) => (
                      <Chip
                        key={cat}
                        label={cat}
                        selected={filter === cat}
                        onPress={() => {
                          if (cat === "Today") setMonth(undefined);
                          setFilter(cat);
                        }}
                      />
                    ))}
                  </Row>
                  {(() => {
                    const found = recent.filter(
                      (e) =>
                        (filter === "All" || (filter === "Today" ? e.date === daily.date : e.category === filter)) &&
                        `${e.title} ${e.category} ${e.note}`
                          .toLowerCase()
                          .includes(query.toLowerCase()),
                    );
                    return found.length ? (
                      found.map((e, i) => (
                        <ExpenseRow
                          key={e.id}
                          expense={e}
                          last={i === found.length - 1}
                        />
                      ))
                    ) : (
                      <Empty
                        title="Nothing here just yet"
                        description="Try another search or add a new expense."
                      />
                    );
                  })()}
                </Card>}
              </>
            )}
            {(page === "Groups" || page === "Trips") &&
              (currentGroup ? (
                <>
                  <Button
                    title={
                      currentGroup.kind === "trip"
                        ? "Remove trip"
                        : "Remove group"
                    }
                    icon={Trash2}
                    variant="secondary"
                    onPress={() =>
                      setConfirm({
                        title: "Remove " + currentGroup.name + "?",
                        message:
                          "This removes the group, its expenses, and its settlement records" +
                          (social
                            ? " for everyone in this space."
                            : " from your personal ledger."),
                        action: () => {
                          update(
                            (s) => ({
                              ...s,
                              groups: s.groups.filter(
                                (g) => g.id !== currentGroup.id,
                              ),
                              expenses: s.expenses.filter(
                                (e) => e.groupId !== currentGroup.id,
                              ),
                              settlements: s.settlements.filter(
                                (p) => p.groupId !== currentGroup.id,
                              ),
                            }),
                            "Group and its records removed.",
                          );
                          setSelectedGroup(null);
                        },
                      })
                    }
                  />
                  <Row style={{ flexWrap: "wrap", alignItems: "stretch" }}>
                    <Card style={{ flex: 1, minWidth: 200, gap: 12 }}>
                      <T muted>Total shared spending</T>
                      <T style={{ fontSize: 30, fontWeight: "600" }}>
                        {money(
                          state.expenses
                            .filter((e) => e.groupId === currentGroup.id)
                            .reduce((a, e) => a + e.amount, 0),
                        )}
                      </T>
                      <Row>
                        {currentGroup.members.map((id) => {
                          const u = state.users.find((u) => u.id === id)!;
                          return (
                            <Row key={id} style={{ gap: 4 }}>
                              <Avatar initials={u.initials} color={u.color} />
                              <T muted style={{ fontSize: 11 }}>
                                {u.name}
                              </T>
                            </Row>
                          );
                        })}
                      </Row>
                      {currentGroup.startDate && (
                        <T muted style={{ fontSize: 12 }}>
                          {prettyDate(currentGroup.startDate)} –{" "}
                          {prettyDate(currentGroup.endDate!)} · INR
                        </T>
                      )}
                    </Card>
                    <Card style={{ flex: 1, minWidth: 240 }}>
                      <SectionTitle title="Group balances" />
                      {(() => {
                        const expenses = state.expenses.filter(expense => expense.groupId === currentGroup.id);
                        const settlements = state.settlements.filter(payment => payment.groupId === currentGroup.id);
                        const plan = groupSettlementPlan(expenses, settlements);
                        return plan.length ? plan.map(payment => (
                          <BalanceRow key={JSON.stringify([payment.from, payment.to])} payment={payment}
                            onDetails={() => setBalanceDetail({ group: currentGroup.name, payment, expenses, settlements })}
                            onPaid={() => settle(currentGroup.id, payment.from, payment.to, payment.amount)} />
                        )) : <Empty title="All settled up" description="There are no outstanding group balances." />;
                      })()}
                    </Card>
                  </Row>
                  <Card>
                    <SectionTitle title="Shared expenses" />
                    {state.expenses
                      .filter((e) => e.groupId === currentGroup.id)
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((e) => (
                        <ExpenseRow key={e.id} expense={e} />
                      ))}
                    {!state.expenses.some(
                      (e) => e.groupId === currentGroup.id,
                    ) && (
                      <Empty
                        title="Start the story"
                        description="Add the first shared expense for this group."
                        action="Add expense"
                        onPress={() => addExpense(currentGroup.id)}
                      />
                    )}
                  </Card>
                  <Card>
                    <SectionTitle title="Settlement history" />
                    {state.settlements
                      .filter((s) => s.groupId === currentGroup.id)
                      .map((s) => (
                        <Row key={s.id} style={{ paddingVertical: 12 }}>
                          <Check size={17} color={c.green} />
                          <T style={{ flex: 1, fontSize: 12 }}>
                            {state.users.find((u) => u.id === s.from)?.name}{" "}
                            paid {state.users.find((u) => u.id === s.to)?.name}{" "}
                            · {prettyDate(s.date)}
                          </T>
                          <T>{money(s.amount, true)}</T>
                          <Button
                            title="Undo"
                            small
                            variant="ghost"
                            onPress={() =>
                              setConfirm({
                                title: "Undo settlement?",
                                message:
                                  "This restores the balance in your tracker. It does not reverse an actual payment.",
                                action: () =>
                                  update(
                                    (st) => ({
                                      ...st,
                                      settlements: st.settlements.filter(
                                        (x) => x.id !== s.id,
                                      ),
                                    }),
                                    "Settlement undone.",
                                  ),
                              })
                            }
                          />
                        </Row>
                      ))}
                    {!state.settlements.some(
                      (s) => s.groupId === currentGroup.id,
                    ) && <T muted>No settlements recorded yet.</T>}
                  </Card>
                </>
              ) : (
                <>
                {encrypted && <PrivatePanel kind={page==="Trips"?"trip":"group"}/>}
                <Collaboration
                  kind={page === "Trips" ? "trip" : "group"}
                  localGroups={state.groups}
                  localUsers={state.users}
                  openAccount={() => go("Settings")}
                  createLocal={() => setForm(page === "Trips" ? "trip" : "group")}
                  openKind={(kind) => go(kind === "trip" ? "Trips" : "Groups")}
                >
                  {state.groups.some((g) => g.kind === (page === "Trips" ? "trip" : "group")) && (
                    <SectionTitle title={page === "Trips" ? "Trips on this device" : "Groups on this device"} />
                  )}
                  <Row style={{ flexWrap: "wrap", alignItems: "stretch" }}>
                    {state.groups
                      .filter(
                        (g) =>
                          g.kind === (page === "Groups" ? "group" : "trip"),
                      )
                      .map((g) => (
                        <GroupTile key={g.id} group={g} />
                      ))}
                  </Row>
                  {page === "Groups" && (
                    <>
                      {social ? (
                        <SocialMembers
                          state={state}
                          confirm={setConfirm}
                          onError={setToast}
                        />
                      ) : (
                        <Card>
                          <SectionTitle
                            title="Your private contacts"
                            action="Add friend"
                            onPress={() => setFriendForm(true)}
                          />
                          <View style={{ gap: 20 }}>
                            {state.users
                              .filter((u) => u.id !== "me" && !u.archived)
                              .map((u) => (
                                <Row key={u.id}>
                                  <Avatar
                                    initials={u.initials}
                                    color={u.color}
                                    size={42}
                                  />
                                  <View style={{ flex: 1, gap: 5 }}>
                                    <T style={{ fontWeight: "500" }}>
                                      {u.name}
                                    </T>
                                    <T muted style={{ fontSize: 10 }}>
                                      Visible only to you
                                    </T>
                                  </View>
                                  <Button
                                    title={"Remove " + u.name}
                                    icon={Trash2}
                                    variant="ghost"
                                    small
                                    onPress={() =>
                                      setConfirm({
                                        title: "Remove " + u.name + "?",
                                        message:
                                          "This contact will be hidden from new transactions. Their name and existing financial history are preserved.",
                                        action: () =>
                                          update(
                                            (s) => ({
                                              ...s,
                                              users: s.users.map((p) =>
                                                p.id === u.id
                                                  ? { ...p, archived: true }
                                                  : p,
                                              ),
                                            }),
                                            "Contact removed. Existing history preserved.",
                                          ),
                                      })
                                    }
                                  />
                                </Row>
                              ))}
                          </View>
                          {!state.users.some(
                            (u) => u.id !== "me" && !u.archived,
                          ) && (
                            <Empty
                              title="No contacts yet"
                              description="Add people whose transactions you want to track privately."
                            />
                          )}
                          <T muted style={{ marginTop: 23, fontSize: 11 }}>
                            Adding a contact here never sends an invitation or
                            shares your ledger.
                          </T>
                        </Card>
                      )}
                    </>
                  )}
                </Collaboration></>
              ))}
            {page === "Savings" && (
              <>
                <SavingsSummary
                  state={state}
                  selected={savingsFilter}
                  onSelect={setSavingsFilter}
                />
                <Card style={{ backgroundColor: c.pale }}>
                  <Row style={{ justifyContent: "space-between" }}>
                    <View style={{ gap: 10 }}>
                      <T muted>Your future is taking shape</T>
                      <T
                        style={{
                          fontSize: 36,
                          fontWeight: "600",
                          letterSpacing: -1,
                        }}
                      >
                        {money(saved)}
                      </T>
                      <T muted style={{ fontSize: 12 }}>
                        saved across {state.goals.length} savings records
                      </T>
                    </View>
                    <Sprout size={65} color={c.green} strokeWidth={1} />
                  </Row>
                  {target > 0 && <View style={{ marginTop: 23 }}>
                    <Progress value={state.goals.filter(g => g.target > 0).reduce((a, g) => a + Math.min(g.saved, g.target), 0) / target} height={8} />
                  </View>}
                </Card>
                <Row
                  style={{ flexWrap: "wrap", alignItems: "stretch", gap: 20 }}
                >
                  {state.goals
                    .filter(
                      (g) =>
                        savingsFilter === "all" ||
                        (g.kind || "cash") === savingsFilter,
                    )
                    .map((g) => {
                      const weeks = Math.max(
                        1,
                        Math.ceil(
                          (new Date(g.date + "T12:00:00").getTime() -
                            new Date(today() + "T12:00:00").getTime()) /
                            604800000,
                        ),
                      );
                      return (
                        <Card
                          key={g.id}
                          style={{ minWidth: 255, flex: 1, gap: 24 }}
                        >
                          <GoalRow goal={g} />
                          <View style={{ gap: 8 }}>
                            <T muted style={{ fontSize: 12 }}>
                              {g.target && g.date
                                ? `Target: ${prettyDate(g.date)}, ${g.date.slice(0, 4)}`
                                : "Balance tracked by you"}
                            </T>
                            <T style={{ fontSize: 13, lineHeight: 21 }}>
                              {!g.target
                                ? "Keep this balance up to date as you save or withdraw."
                                : g.saved >= g.target
                                  ? "You did it! A dream turned into a milestone. ✨"
                                  : `Set aside ${money(Math.ceil((g.target - g.saved) / weeks))} a week to get there.`}
                            </T>
                          </View>
                          <Button
                            title="Add money"
                            icon={Plus}
                            variant="secondary"
                            onPress={() => {
                              setSavingsEdit(false);
                              setFundGoal(g);
                            }}
                          />
                          <Button
                            title="Update balance"
                            variant="ghost"
                            onPress={() => {
                              setSavingsEdit(true);
                              setFundGoal(g);
                            }}
                          />
                          <Button
                            title="Remove savings"
                            icon={Trash2}
                            variant="ghost"
                            onPress={() =>
                              setConfirm({
                                title: "Remove " + g.name + "?",
                                message:
                                  "This removes this savings record and its tracked balance. No actual money or investments are moved.",
                                action: () =>
                                  update(
                                    (s) => ({
                                      ...s,
                                      goals: s.goals.filter(
                                        (x) => x.id !== g.id,
                                      ),
                                    }),
                                    "Savings record removed.",
                                  ),
                              })
                            }
                          />
                        </Card>
                      );
                    })}
                </Row>
                {!state.goals.length && (
                  <Card>
                    <Empty
                      title="What are you dreaming of?"
                      description="A rainy day fund, a big adventure, or just a little breathing room."
                      action="Create your first goal"
                      onPress={() => setForm("goal")}
                    />
                  </Card>
                )}
                <T muted style={{ fontSize: 11 }}>
                  Savings are manually tracked. Finora is not a bank and does
                  not hold or move funds.
                </T>
              </>
            )}
            {page === "Insights" && (
              <>
                <Row style={{ flexWrap: "wrap", alignItems: "stretch" }}>
                  <Card style={{ flex: 1, minWidth: 240 }}>
                    <SectionTitle title="Spending by week" />
                    <T style={{ fontSize: 30, fontWeight: "600" }}>
                      {money(spent)}
                    </T>
                    <SpendingChart />
                  </Card>
                  <Card style={{ flex: 1, minWidth: 240 }}>
                    <SectionTitle title="Your spending mix" />
                    <CategoryChart />
                  </Card>
                </Row>
                <Card>
                  <SectionTitle title="Budgets that keep you balanced" />
                  <Budgets all />
                </Card>
                <Row style={{ flexWrap: "wrap" }}>
                  <Card style={{ flex: 1, minWidth: 200, gap: 10 }}>
                    <T muted>Top spending category</T>
                    <T style={{ fontSize: 22, fontWeight: "600" }}>
                      {[...catTotals].sort((a, b) => b.amount - a.amount)[0]
                        .amount
                        ? [...catTotals].sort((a, b) => b.amount - a.amount)[0]
                            .cat
                        : "No spending yet"}
                    </T>
                  </Card>
                  <Card style={{ flex: 1, minWidth: 200, gap: 10 }}>
                    <T muted>Biggest personal share</T>
                    <T style={{ fontSize: 22, fontWeight: "600" }}>
                      {expenses.length
                        ? money(Math.max(...expenses.map(myShare)))
                        : "₹0"}
                    </T>
                    <T muted style={{ fontSize: 12 }}>
                      {[...expenses].sort((a, b) => myShare(b) - myShare(a))[0]
                        ?.title || "Add your first expense"}
                    </T>
                  </Card>
                </Row>
              </>
            )}
            {page === "Friends" && (encrypted ? <><Card style={{gap:10}}><SectionTitle title="Only on this phone" action="Add local friend" onPress={()=>setFriendForm(true)}/>{state.users.filter(u=>u.id!=="me"&&!u.archived).map(u=><T key={u.id}>{u.name}</T>)}<Button title="New local group" variant="secondary" onPress={()=>setForm("group")}/></Card><PrivatePanel/></> : <Friends openAccount={() => go("Settings")} />)}
            {page === "Settings" && (
              <>
                {!encrypted && <SharedSyncPanel />}
                <Card style={{ gap: 20 }}>
                  <SectionTitle title="My profile" />
                  <T style={{ fontSize: 20, fontWeight: "600" }}>
                    {accountUser.name}
                  </T>
                  <T muted>{accountUser.email}</T>
                  <Button
                    title="Manage profile and backups"
                    onPress={openAccount}
                    variant="secondary"
                  />
                  <T muted style={{ fontSize: 12 }}>
                    Your records are saved on this device and work offline.
                  </T>
                </Card>
                {encrypted?<PrivateAccount/>:<OnlineAccount />}
                <Card>
                  <SectionTitle title="Appearance" />
                  <Row style={{ justifyContent: "space-between" }}>
                    <T>Dark mode</T>
                    <Switch
                      accessibilityLabel="Dark mode"
                      value={state.dark}
                      onValueChange={(value) => {
                        void setState((s) => ({ ...s, dark: value }));
                      }}
                    />
                  </Row>
                </Card>
                <Card style={{ gap: 18 }}>
                  <SectionTitle title="Your records" />
                  <T muted style={{ lineHeight: 22 }}>
                    {social
                      ? "This social ledger is visible to every member of this space. Your personal records stay private."
                      : "This ledger is stored on your device. Friends and groups can be tracked without inviting anyone."}
                  </T>
                  <Button
                    title="Export this month"
                    icon={Download}
                    variant="secondary"
                    onPress={exportData}
                  />
                  {!social && (
                    <Button
                      title="Clear personal records"
                      icon={Trash2}
                      variant="secondary"
                      onPress={() =>
                        setConfirm({
                          title: "Clear your personal records?",
                          message:
                            "This permanently removes your private expenses, contacts, groups, monthly bills, and savings records. Export anything you want to keep first.",
                          action: () =>
                            update(
                              () => ({
                                ...emptyState(
                                  accountUser.name,
                                  accountUser.email,
                                ),
                                dark: state.dark,
                              }),
                              "Personal records cleared.",
                            ),
                        })
                      }
                    />
                  )}
                </Card>
                {social && (
                  <SocialMembers
                    state={state}
                    confirm={setConfirm}
                    onError={setToast}
                  />
                )}
              </>
            )}
          </View>
        </ScrollView>
        {!desktop && (
          <View
            style={{
              backgroundColor: c.card,
              borderTopWidth: 1,
              borderColor: c.border,
            }}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ padding: 7, gap: 3 }}
            >
              {[
                ...navigation.filter(
                  (n) => !social || !["Savings", "Insights"].includes(n.title),
                ),
                { title: "Settings" as Page, icon: Settings },
              ].map(({ title, icon: Icon }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={title}
                  key={title}
                  onPress={() => go(title)}
                  style={{
                    alignItems: "center",
                    paddingHorizontal: 13,
                    paddingVertical: 10,
                    borderRadius: 12,
                    gap: 5,
                    backgroundColor: page === title ? c.pale : "transparent",
                  }}
                >
                  <Icon
                    size={20}
                    color={page === title ? c.green : c.muted}
                    strokeWidth={1.7}
                  />
                  <T
                    style={{
                      fontSize: 9,
                      color: page === title ? c.green : c.muted,
                    }}
                  >
                    {title}
                  </T>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
      {!!toast && (
        <View
          accessibilityRole="alert"
          style={{
            position: "absolute",
            bottom: desktop ? 24 : 85,
            alignSelf: "center",
            left: desktop ? "35%" : 20,
            right: desktop ? "20%" : 20,
            backgroundColor: c.green,
            padding: 16,
            borderRadius: 12,
          }}
        >
          <T style={{ color: c.bg, fontSize: 13, textAlign: "center" }}>
            {toast}
          </T>
        </View>
      )}
      {form === "expense" && (
        <ExpenseForm
          state={state}
          groupId={formGroup}
          onClose={() => setForm(null)}
          onSave={(e) => {
            update(
              (s) => ({ ...s, expenses: [...s.expenses, e] }),
              "Expense added. You’re all caught up.",
            );
            setForm(null);
          }}
        />
      )}
      {form && form !== "expense" && (
        <CreateForm
          kind={form}
          state={state}
          onClose={() => setForm(null)}
          onSave={(data) => {
            const key =
              form === "goal"
                ? "goals"
                : form === "subscription"
                  ? "subscriptions"
                  : "groups";
            update(
              (s) => processRenewals({ ...s, [key]: [...s[key], data] }),
              form === "goal"
                ? "A new dream to work toward."
                : "Saved. Let’s make it happen.",
            );
            setForm(null);
          }}
        />
      )}
      {fundGoal && (
        <AmountForm
          title={`${savingsEdit ? "Update balance: " : "Add to "}${fundGoal.name}`}
          initial={savingsEdit ? String(fundGoal.saved / 100) : ""}
          allowZero={savingsEdit}
          onClose={() => setFundGoal(null)}
          onSave={(amount) => {
            update(
              (s) => ({
                ...s,
                goals: s.goals.map((g) =>
                  g.id === fundGoal.id
                    ? { ...g, saved: savingsEdit ? amount : g.saved + amount }
                    : g,
                ),
              }),
              fundGoal.target > 0 &&
                (savingsEdit ? amount : fundGoal.saved + amount) >=
                  fundGoal.target
                ? "Goal reached! Look how far you’ve come. ✨"
                : "A little closer. Savings added.",
            );
            setFundGoal(null);
          }}
        />
      )}
      {editBudget && (
        <AmountForm
          title={`${editBudget} budget`}
          initial={String(state.budgets[editBudget] / 100)}
          allowZero
          onClose={() => setEditBudget(null)}
          onSave={(amount) => {
            update(
              (s) => ({
                ...s,
                budgets: { ...s.budgets, [editBudget]: amount },
              }),
              "Monthly budget updated.",
            );
            setEditBudget(null);
          }}
        />
      )}
      {confirm && (
        <Sheet title={confirm.title} onClose={() => setConfirm(null)}>
          <T style={{ lineHeight: 24 }}>{confirm.message}</T>
          <Row>
            <Button
              title="Cancel"
              variant="secondary"
              onPress={() => setConfirm(null)}
              style={{ flex: 1 }}
            />
            <Button
              title="Confirm"
              onPress={() => {
                confirm.action();
                setConfirm(null);
              }}
              style={{ flex: 1 }}
            />
          </Row>
        </Sheet>
      )}
      {showMonths && (
        <Sheet title="Choose a month" onClose={() => setShowMonths(false)}>
          <View style={{ gap: 9 }}>
            {months.map((m) => (
              <Chip
                key={m}
                label={monthLabel(m)}
                selected={month === m}
                onPress={() => {
                  setMonth(m === currentMonth ? undefined : m);
                  if (filter === "Today") setFilter("All");
                  setShowMonths(false);
                }}
              />
            ))}
          </View>
        </Sheet>
      )}
      {notifications && (
        <Sheet
          title="A gentle heads-up"
          subtitle="Spending reminders and shared activity"
          onClose={() => setNotifications(false)}
        >
          {encrypted?<PrivatePanel kind="inbox"/>:<SharedExpenses inbox />}
          {Platform.OS !== "web" && !daily.systemEnabled && (
            <Button title="Enable phone notifications" onPress={() => void daily.enableSystemNotifications()} />
          )}
          {Platform.OS === "web" && <T muted>Daily reminders appear here and while Finora is open.</T>}
          {daily.dailyMessages.map(message => (
            <Card key={message.id} style={{ padding: 18 }}>
              <Row>
                <Bell size={18} color={c.green} />
                <View style={{ flex: 1, gap: 5 }}>
                  <T style={{ fontWeight: "600" }}>{message.title}</T>
                  <T muted>{message.body}</T>
                </View>
              </Row>
            </Card>
          ))}
          {alerts.length ? (
            <T muted style={{ fontSize: 11 }}>Budget and bill status</T>
          ) : null}
          {alerts.length ? (
            alerts.map((a, i) => (
              <Card key={i} style={{ padding: 18 }}>
                <Row>
                  <Bell size={18} color={c.green} />
                  <T style={{ flex: 1, lineHeight: 23 }}>{a}</T>
                </Row>
              </Card>
            ))
          ) : daily.dailyMessages.length === 0 ? (
            <Empty
              title="You’re all caught up"
              description="Money reminders, spending alerts and upcoming bills appear here."
            />
          ) : null}
          <T muted style={{ fontSize: 11 }}>
            Budget alerts reflect {monthLabel(month)}. Renewal reminders cover
            the coming week.
          </T>
        </Sheet>
      )}
      {friendForm && (
        <Sheet
          title="Add a friend"
          subtitle="A private contact. Only you can see these records."
          onClose={() => setFriendForm(false)}
        >
          <Field
            label="Friend’s name"
            value={friendName}
            onChangeText={setFriendName}
            placeholder="e.g. Priya"
          />
          <Button
            title="Add friend"
            disabled={!friendName.trim()}
            onPress={() => {
              update(
                (s) => ({
                  ...s,
                  users: [
                    ...s.users,
                    {
                      id: uid(),
                      name: friendName.trim(),
                      initials: friendName
                        .trim()
                        .split(" ")
                        .map((n) => n[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase(),
                      color: "#e4e7d6",
                    },
                  ],
                }),
                "Friend added.",
              );
              setFriendName("");
              setFriendForm(false);
            }}
          />
        </Sheet>
      )}
      {balanceDetail && <BalanceDetails detail={balanceDetail} name={personName} close={() => setBalanceDetail(null)} />}
      {selectedExpense && publishing && encrypted && <Sheet title="Choose who to notify" onClose={()=>setPublishing(false)}><PrivatePanel kind="all" source={{title:selectedExpense.title,spent_on:selectedExpense.date,amount:selectedExpense.amount}}/></Sheet>}
      {selectedExpense && publishing && !encrypted && <SharedExpenses source={{ localId: selectedExpense.id, title: selectedExpense.title,
        category: selectedExpense.category, spent_on: selectedExpense.date, amount: selectedExpense.amount }} close={() => setPublishing(false)} />}
      {selectedExpense && !publishing && (
        <Sheet
          title={selectedExpense.title}
          subtitle={prettyDate(selectedExpense.date)}
          onClose={() => setSelectedExpense(null)}
        >
          <T style={{ fontSize: 36, fontWeight: "600" }}>
            {money(selectedExpense.amount, true)}
          </T>
          <T muted>
            {selectedExpense.category} · {selectedExpense.method} · Paid by{" "}
            {state.users.find((u) => u.id === selectedExpense.paidBy)?.name}
          </T>
          {!!selectedExpense.note && <T>{selectedExpense.note}</T>}
          {selectedExpense.method !== "Settlement" && <Button title="Notify friends" variant="secondary" onPress={() => setPublishing(true)} />}
          <Card style={{ gap: 14 }}>
            <T style={{ fontWeight: "600" }}>{selectedExpense.method === "Settlement" ? "Paid to" : "Everyone’s share"}</T>
            {selectedExpense.splits.map((s) => (
              <Row key={s.userId} style={{ justifyContent: "space-between" }}>
                <T>{state.users.find((u) => u.id === s.userId)?.name}</T>
                <T>{money(s.amount, true)}</T>
              </Row>
            ))}
          </Card>
          <Button
            title={selectedExpense.method === "Settlement" ? "Undo payment" : "Delete expense"}
            icon={Trash2}
            variant="secondary"
            onPress={() => {
              const id = selectedExpense.id;
              setSelectedExpense(null);
              setConfirm({
                title: selectedExpense.method === "Settlement" ? "Undo this payment?" : "Delete this expense?",
                message: "Finora will recalculate the affected balances.",
                action: () =>
                  update(
                    (s) => ({
                      ...s,
                      expenses: s.expenses.filter((e) => e.id !== id),
                    }),
                    "Expense deleted.",
                  ),
              });
            }}
          />
        </Sheet>
      )}
    </View>
  );
}
