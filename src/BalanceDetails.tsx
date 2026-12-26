import React from "react";
import { View } from "react-native";
import { Expense, money, Settlement } from "./domain";
import { groupSettlementPlan, PairBalance } from "./ledgerBreakdown";
import { Card, Row, Sheet, T, useTheme } from "./ui";

type GroupPayment = ReturnType<typeof groupSettlementPlan>[number];
export type BalanceDetail = { pair: PairBalance } | {
  group: string;
  payment: GroupPayment;
  expenses: Expense[];
  settlements: Settlement[];
};

const signed = (amount: number) => (amount < 0 ? "−" : "+") + money(Math.abs(amount), true);

export function BalanceDetails({ detail, name, close }: {
  detail: BalanceDetail;
  name: (id: string) => string;
  close: () => void;
}) {
  const c = useTheme();
  const payment = "pair" in detail ? detail.pair : detail.payment;
  return (
    <Sheet title={name(payment.from) + " owes " + name(payment.to)}
      subtitle={"pair" in detail ? "Outside groups · All time" : detail.group + " · Group settlement"} onClose={close}>
      <T style={{ fontSize: 30, fontWeight: "600" }}>{money(payment.amount, true)}</T>
      {"pair" in detail ? (
        <Card style={{ gap: 14 }}>
          <T style={{ fontWeight: "600" }}>Expenses and payments</T>
          {detail.pair.lines.map((line, index) => {
            const amount = line.from === payment.from ? line.amount : -line.amount;
            return (
              <Row key={line.id + "-" + index} style={{ alignItems: "flex-start", paddingBottom: 10, borderBottomWidth: 1, borderColor: c.border }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <T>{line.title}</T>
                  <T muted style={{ fontSize: 12 }}>{line.date} · {line.payment
                    ? name(line.payment.from) + " paid " + name(line.payment.to) + " " + money(line.payment.amount, true)
                    : name(line.from) + "’s share of " + money(line.expenseTotal ?? 0, true) + ", paid by " + name(line.to)}</T>
                </View>
                <T style={{ fontWeight: "600" }}>{signed(amount)}</T>
              </Row>
            );
          })}
          <Row style={{ justifyContent: "space-between" }}>
            <T style={{ fontWeight: "600" }}>Remaining balance</T>
            <T style={{ fontWeight: "600" }}>{money(payment.amount, true)}</T>
          </Row>
          <T muted>Opposite-direction shares and recorded payments offset each other.</T>
        </Card>
      ) : (
        <>
          <Card style={{ gap: 10 }}>
            <T style={{ fontWeight: "600" }}>How this payment was matched</T>
            <T>{name(detail.payment.from)} has {money(detail.payment.fromBefore, true)} left to pay.</T>
            <T>{name(detail.payment.to)} has {money(detail.payment.toBefore, true)} left to receive.</T>
            <T muted>This transfer uses the smaller amount after earlier transfers in the group’s suggested payment list.</T>
          </Card>
          {[detail.payment.from, detail.payment.to].map(id => (
            <Card key={id} style={{ gap: 12 }}>
              <T style={{ fontWeight: "600" }}>{name(id)}’s group balance</T>
              {detail.expenses.map(expense => {
                const paid = expense.paidBy === id ? expense.amount : 0;
                const share = expense.splits.find(split => split.userId === id)?.amount ?? 0;
                if (!paid && !share) return null;
                return <Row key={expense.id} style={{ alignItems: "flex-start" }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <T>{expense.title}</T>
                    <T muted style={{ fontSize: 12 }}>{expense.date} · Paid {money(paid, true)} · Share {money(share, true)}</T>
                  </View>
                  <T>{signed(paid - share)}</T>
                </Row>;
              })}
              {detail.settlements.filter(settlement => settlement.from === id || settlement.to === id).map(settlement => (
                <Row key={settlement.id} style={{ justifyContent: "space-between" }}>
                  <T style={{ flex: 1 }}>{settlement.date} · {name(settlement.from)} paid {name(settlement.to)}</T>
                  <T>{signed(settlement.from === id ? settlement.amount : -settlement.amount)}</T>
                </Row>
              ))}
              <T style={{ fontWeight: "600" }}>Net group balance {signed(id === detail.payment.from ? detail.payment.fromNet : detail.payment.toNet)}</T>
            </Card>
          ))}
        </>
      )}
    </Sheet>
  );
}
