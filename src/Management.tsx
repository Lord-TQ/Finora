import React, { useState } from "react";
import { View, Share, Platform } from "react-native";
import {
  Plus,
  Trash2,
  Users,
  Copy,
  RefreshCw,
  CalendarDays,
  Repeat2,
} from "lucide-react-native";
import {
  Button,
  Card,
  Empty,
  Field,
  Row,
  SectionTitle,
  Sheet,
  T,
  useTheme,
} from "./ui";
import {
  State,
  money,
  myShare,
  categories,
  SavingsKind,
  savingsKinds,
} from "./domain";
import { useWorkspace } from "./AccountShell";
import { request } from "./api";
type Confirmation = { title: string; message: string; action: () => void };
export function MonthlyExpenses({
  state,
  month,
  onAdd,
  onRemove,
  onExpense,
}: {
  state: State;
  month: string;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onExpense: () => void;
}) {
  const c = useTheme(),
    { workspace } = useWorkspace(),
    personal = workspace.kind === "personal";
  const rows = state.expenses.filter(
      (e) => e.date.startsWith(month) && e.method !== "Settlement",
    ),
    spent = rows.reduce((a, e) => a + myShare(e), 0),
    fixed = state.subscriptions.reduce((a, s) => a + s.amount, 0),
    actualRecurring = rows
      .filter((e) => e.subscriptionId)
      .reduce((a, e) => a + myShare(e), 0);
  return (
    <View style={{ gap: 22 }}>
      <Row style={{ flexWrap: "wrap", alignItems: "stretch" }}>
        {[
          { title: "Spent this month", value: spent },
          {
            title: personal
              ? "Fixed monthly commitments"
              : "Shared transactions",
            value: personal ? fixed : undefined,
          },
          { title: "Variable spending", value: spent - actualRecurring },
        ].map((x) => (
          <Card key={x.title} style={{ flex: 1, minWidth: 205, gap: 13 }}>
            <T muted style={{ fontSize: 12 }}>
              {x.title}
            </T>
            <T style={{ fontSize: 28, fontWeight: "600" }}>
              {x.value === undefined ? rows.length : money(x.value, true)}
            </T>
          </Card>
        ))}
      </Row>
      {personal && (
        <Card>
          <SectionTitle
            title="Recurring monthly expenses"
            action="Add monthly expense"
            onPress={onAdd}
          />
          {state.subscriptions.length ? (
            state.subscriptions.map((s) => (
              <Row
                key={s.id}
                style={{
                  paddingVertical: 16,
                  borderBottomWidth: 1,
                  borderColor: c.border,
                  flexWrap: "wrap",
                }}
              >
                <Repeat2 size={21} color={c.green} />
                <View style={{ flex: 1, minWidth: 130, gap: 5 }}>
                  <T style={{ fontWeight: "600" }}>{s.name}</T>
                  <T muted style={{ fontSize: 11 }}>
                    {s.category} · Next due {s.nextDate}
                  </T>
                </View>
                <T style={{ fontWeight: "600" }}>{money(s.amount, true)}</T>
                <Button
                  title={`Remove ${s.name}`}
                  icon={Trash2}
                  variant="ghost"
                  small
                  onPress={() => onRemove(s.id)}
                />
              </Row>
            ))
          ) : (
            <Empty
              title="Your regular expenses, in one place"
              description="Add rent, bills, subscriptions, or any monthly commitment. No amounts are filled in for you."
              action="Add monthly expense"
              onPress={onAdd}
            />
          )}
          <T muted style={{ marginTop: 18, fontSize: 11, lineHeight: 19 }}>
            Due expenses are logged once when this private workspace is opened.
            Removing a recurring bill stops future entries and keeps its
            history.
          </T>
        </Card>
      )}
      <Card>
        <SectionTitle title="This month by category" />
        {categories.map((category) => {
          const amount = rows
            .filter((e) => e.category === category)
            .reduce((a, e) => a + myShare(e), 0);
          return (
            <Row
              key={category}
              style={{
                justifyContent: "space-between",
                paddingVertical: 13,
                borderBottomWidth: 1,
                borderColor: c.border,
              }}
            >
              <T>{category}</T>
              <T style={{ fontWeight: "600" }}>{money(amount, true)}</T>
            </Row>
          );
        })}
      </Card>
      <Card>
        <SectionTitle
          title="Monthly transaction history"
          action="All transactions"
          onPress={onExpense}
        />
        {rows.length ? (
          [...rows]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((e) => (
              <Row
                key={e.id}
                style={{
                  paddingVertical: 13,
                  borderBottomWidth: 1,
                  borderColor: c.border,
                }}
              >
                <CalendarDays size={17} color={c.muted} />
                <View style={{ flex: 1, gap: 5 }}>
                  <T>{e.title}</T>
                  <T muted style={{ fontSize: 11 }}>
                    {e.date} ·{" "}
                    {e.subscriptionId ? "Monthly commitment" : e.category}
                  </T>
                </View>
                <T>{money(myShare(e), true)}</T>
              </Row>
            ))
        ) : (
          <Empty
            title="No expenses this month"
            description="Your real transactions will appear here when you add them."
          />
        )}
      </Card>
    </View>
  );
}
export function SocialMembers({
  state,
  confirm,
  onError,
}: {
  state: State;
  confirm: (c: Confirmation) => void;
  onError: (s: string) => void;
}) {
  const c = useTheme(),
    { workspace, user, refresh, openSpaces } = useWorkspace(),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    await request(
      `/workspaces/${workspace.id}/members/${id === "me" ? user.id : id}`,
      "DELETE",
      {},
    );
    await refresh();
    if (id === "me") openSpaces();
  }
  return (
    <Card style={{ gap: 16 }}>
      <SectionTitle title="People in this social space" />
      <T muted style={{ lineHeight: 21, fontSize: 12 }}>
        Every active member can see and update this shared ledger. No one here
        can see your Personal workspace.
      </T>
      {state.users
        .filter((p) => !p.archived)
        .map((p) => (
          <Row key={p.id} style={{ flexWrap: "wrap" }}>
            <Users size={18} color={c.green} />
            <T style={{ flex: 1 }}>
              {p.id === "me" ? `${user.name} (you)` : p.name}
              {(p.id === "me" ? user.id : p.id) === workspace.ownerId
                ? " · Owner"
                : ""}
            </T>
            {(p.id === "me" ? user.id : p.id) !== workspace.ownerId &&
              (workspace.isOwner || p.id === "me") && (
                <Button
                  title={p.id === "me" ? "Leave space" : `Remove ${p.name}`}
                  variant="ghost"
                  small
                  disabled={busy}
                  onPress={() =>
                    confirm({
                      title:
                        p.id === "me"
                          ? "Leave this space?"
                          : `Remove ${p.name}?`,
                      message:
                        "Access will be removed. Historical transactions stay intact. All of this person’s balances must be settled first.",
                      action: () => action(() => remove(p.id)),
                    })
                  }
                />
              )}
          </Row>
        ))}
      {workspace.isOwner && (
        <>
          <Button
            title="Create invitation code"
            icon={Plus}
            variant="secondary"
            disabled={busy}
            onPress={() =>
              action(async () => {
                const data = await request(
                  `/workspaces/${workspace.id}/invite`,
                  "POST",
                  {},
                );
                setCode(data.code);
              })
            }
          />
          <T muted style={{ fontSize: 11, lineHeight: 18 }}>
            Codes expire after seven days. Creating a new code invalidates the
            previous one. Share only with people you want to join.
          </T>
          {!!code && (
            <View style={{ gap: 12 }}>
              <Field label="Invite code" value={code} onChangeText={() => {}} />
              <Button
                title="Copy invitation code"
                icon={Copy}
                variant="secondary"
                onPress={() =>
                  action(async () => {
                    if (Platform.OS === "web") {
                      await navigator.clipboard.writeText(code);
                      onError("Invitation code copied.");
                    } else
                      await Share.share({
                        message: `Join ${workspace.name} on Finora using this code: ${code}`,
                      });
                  })
                }
              />
            </View>
          )}
          <Button
            title="Revoke invitation code"
            variant="ghost"
            disabled={busy}
            onPress={() =>
              action(async () => {
                await request(
                  `/workspaces/${workspace.id}/invite`,
                  "DELETE",
                  {},
                );
                setCode("");
                onError("Invitation revoked.");
              })
            }
          />
          <Button
            title="Delete social space"
            icon={Trash2}
            variant="secondary"
            disabled={busy}
            onPress={() =>
              confirm({
                title: "Delete this social space for everyone?",
                message:
                  "All of its shared transactions, groups, and settlement records will be deleted. Members will lose access. Personal workspaces are unaffected.",
                action: () =>
                  action(async () => {
                    await request(`/workspaces/${workspace.id}`, "DELETE", {});
                    openSpaces();
                  }),
              })
            }
          />
        </>
      )}
    </Card>
  );
}
export function SavingsSummary({
  state,
  selected,
  onSelect,
}: {
  state: State;
  selected: SavingsKind | "all";
  onSelect: (k: SavingsKind | "all") => void;
}) {
  const c = useTheme();
  return (
    <View style={{ gap: 18 }}>
      <Row style={{ flexWrap: "wrap", alignItems: "stretch" }}>
        {savingsKinds.map((k) => (
          <Card
            key={k.id}
            style={{
              flex: 1,
              minWidth: 205,
              gap: 12,
              borderColor: selected === k.id ? c.green : c.border,
            }}
          >
            <T muted>{k.label}</T>
            <T style={{ fontSize: 27, fontWeight: "600" }}>
              {money(
                state.goals
                  .filter((g) => (g.kind || "cash") === k.id)
                  .reduce((a, g) => a + g.saved, 0),
                true,
              )}
            </T>
            <Button
              title={`View ${k.label.toLowerCase()}`}
              variant="ghost"
              small
              onPress={() => onSelect(k.id)}
            />
          </Card>
        ))}
      </Row>
      <Button
        title="Show all savings"
        variant="ghost"
        small
        onPress={() => onSelect("all")}
      />
      <T muted style={{ fontSize: 11, lineHeight: 18 }}>
        Balances are entered by you. For mutual funds, use the current value
        from your provider; Finora does not fetch prices or place investments.
      </T>
    </View>
  );
}
