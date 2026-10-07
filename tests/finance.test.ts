import test from "node:test";
import assert from "node:assert/strict";
import {
  allocate,
  itemizedSplit,
  balances,
  simplifyDebts,
  parseMoney,
  nextMonth,
  processRenewals,
  myShare,
  csvExport,
  validDate,
} from "../src/domain";
import { createState } from "./fixtures";
test("equal and weighted splits conserve every paisa", () => {
  assert.deepEqual(
    allocate(100, ["a", "b", "c"]).map((s) => s.amount),
    [34, 33, 33],
  );
  for (let amount = 1; amount < 10000; amount += 13) {
    const result = allocate(amount, ["a", "b", "c"], [1, 2, 4]);
    assert.equal(
      result.reduce((a, s) => a + s.amount, 0),
      amount,
    );
    assert.ok(result.every((s) => Number.isInteger(s.amount) && s.amount >= 0));
  }
});
test("itemized split allocates shared dishes and fees proportionally", () => {
  assert.deepEqual(
    itemizedSplit(
      [
        { amount: 10000, people: ["a"] },
        { amount: 20000, people: ["b"] },
        { amount: 10000, people: ["a", "b"] },
      ],
      4000,
    ),
    [
      { userId: "a", amount: 16500 },
      { userId: "b", amount: 27500 },
    ],
  );
  assert.throws(() => itemizedSplit([{ amount: 100, people: [] }], 0));
});
test("invalid amounts, dates, and split weights are rejected", () => {
  for (const amount of ["-1", "0", "NaN", "1.001", "Infinity", "1e3", ""])
    assert.throws(() => parseMoney(amount));
  assert.equal(parseMoney("10.01"), 1001);
  assert.throws(() => allocate(100, ["a", "a"]));
  assert.throws(() => allocate(100, ["a"], [0]));
  assert.throws(() => allocate(100, ["a"], [-1]));
  assert.equal(validDate("2026-02-30"), false);
  assert.equal(validDate("2028-02-29"), true);
});
test("net settlements eliminate all debt and never exceed n-1 transfers", () => {
  for (let i = 1; i < 200; i++) {
    const net = { a: -i * 57, b: i * 31, c: -i * 19, d: i * 45 };
    const payments = simplifyDebts(net);
    assert.ok(payments.length <= 3);
    const remaining: Record<string, number> = { ...net };
    payments.forEach((p) => {
      remaining[p.from] += p.amount;
      remaining[p.to] -= p.amount;
    });
    assert.ok(Object.values(remaining).every((n) => n === 0));
  }
  assert.deepEqual(simplifyDebts({ a: 0, b: 0 }), []);
  assert.throws(() => simplifyDebts({ a: 1, b: 2 }));
});
test("recorded settlement cancels a group balance", () => {
  const expense = {
    id: "e",
    title: "Dinner",
    amount: 30000,
    category: "Food & drinks" as const,
    date: "2026-09-01",
    paidBy: "a",
    splits: allocate(30000, ["a", "b"]),
    note: "",
    method: "UPI",
  };
  assert.deepEqual(balances([expense]), { a: 15000, b: -15000 });
  assert.deepEqual(
    balances(
      [expense],
      [
        {
          id: "s",
          groupId: "g",
          from: "b",
          to: "a",
          amount: 15000,
          date: "2026-09-02",
        },
      ],
    ),
    { a: 0, b: 0 },
  );
  assert.equal(
    myShare({
      ...expense,
      method: "Settlement",
      splits: [{ userId: "me", amount: 30000 }],
    }),
    0,
  );
});
test("renewals catch up without logging duplicates and handle month ends", () => {
  assert.equal(nextMonth("2026-01-31"), "2026-02-28");
  assert.equal(nextMonth("2028-01-31"), "2028-02-29");
  const state = createState(false);
  state.subscriptions = [
    {
      id: "rent",
      name: "Rent",
      amount: 10000,
      category: "Home",
      nextDate: "2026-07-01",
      color: "",
      initial: "R",
    },
  ];
  const first = processRenewals(state, "2026-09-10");
  assert.equal(first.expenses.length, 3);
  assert.equal(first.subscriptions[0].nextDate, "2026-10-01");
  assert.deepEqual(processRenewals(first, "2026-09-10"), first);
  state.subscriptions[0].nextDate = "2026-01-31";
  const monthEnds = processRenewals(state, "2026-04-30");
  assert.deepEqual(
    monthEnds.expenses.map((e) => e.date),
    ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"],
  );
  assert.equal(monthEnds.subscriptions[0].nextDate, "2026-05-31");
});
test("CSV quotes commas and protects formula-like user text", () => {
  const state = createState(true);
  state.expenses[0].title = '=HYPERLINK("bad")';
  assert.ok(csvExport(state.expenses).includes('"\'=HYPERLINK(""bad"")"'));
});
