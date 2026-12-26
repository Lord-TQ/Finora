import test from "node:test";
import assert from "node:assert/strict";
import { allocate, balances, Expense, itemizedSplit } from "../src/domain";
import { DIRECT_PAYMENT_NOTE, groupSettlementPlan, outsideGroupBalances } from "../src/ledgerBreakdown";

function entry(id: string, payer: string, person: string, amount: number, overrides: Partial<Expense> = {}): Expense {
  return {
    id, title: id, paidBy: payer, amount, splits: [{ userId: person, amount }],
    date: "2026-12-20", category: "Other", method: "UPI", note: "", ...overrides,
  };
}

test("outside-group balances keep unrelated people separate and offset only the same pair", () => {
  const rows = [
    entry("lunch", "me", "rita", 15005),
    entry("cab", "rita", "me", 5002),
    entry("coffee", "alex", "zoe", 8000),
    entry("private", "me", "me", 1000),
    entry("group", "rita", "alex", 9000, { groupId: "g" }),
  ];
  const [mine, theirs] = outsideGroupBalances(rows);
  assert.deepEqual([mine.from, mine.to, mine.amount], ["rita", "me", 10003]);
  assert.deepEqual(mine.lines.map(line => [line.title, line.amount]), [["lunch", 15005], ["cab", 5002]]);
  assert.deepEqual([theirs.from, theirs.to, theirs.amount], ["zoe", "alex", 8000]);
});

test("direct payments clear the intended pair and legacy chain payments credit the original obligations", () => {
  const bill = entry("lunch", "me", "rita", 12999);
  const cab = entry("cab", "zoe", "me", 8000);
  const legacy = entry("legacy paid", "rita", "zoe", 8000, { method: "Settlement" });
  const [remaining] = outsideGroupBalances([bill, cab, legacy]).filter(pair => pair.amount);
  assert.deepEqual([remaining.from, remaining.to, remaining.amount], ["rita", "me", 4999]);
  assert.deepEqual(remaining.lines[1].payment, { from: "rita", to: "zoe", amount: 8000 });
  const payment = entry("direct paid", "rita", "me", 4999, { method: "Settlement", note: DIRECT_PAYMENT_NOTE });
  assert.ok(outsideGroupBalances([bill, cab, legacy, payment]).every(pair => pair.amount === 0));
});

test("group payment breakdown reconciles earlier suggested transfers and recorded settlements", () => {
  const plan = groupSettlementPlan([
    entry("food", "rita", "me", 20000),
    entry("cab", "zoe", "me", 10000),
  ], [{ id: "paid", groupId: "g", from: "me", to: "rita", amount: 1500, date: "2026-12-20" }]);
  assert.deepEqual(plan.map(p => [p.amount, p.fromBefore, p.toBefore]), [[18500, 28500, 18500], [10000, 10000, 10000]]);
  assert.equal(plan[0].fromNet, -28500);
});

test("large weights and identifiers that match JavaScript object keys remain valid", () => {
  assert.deepEqual(allocate(101, ["a", "b"], [1e308, 1e308]).map(s => s.amount), [51, 50]);
  assert.deepEqual(balances([entry("cab", "constructor", "__proto__", 100)]), Object.fromEntries([["constructor", 100], ["__proto__", -100]]));
  assert.deepEqual(itemizedSplit([{ amount: 101, people: ["__proto__", "constructor"] }], 0).map(s => s.amount), [51, 50]);
});
