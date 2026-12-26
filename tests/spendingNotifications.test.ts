import test from "node:test";
import assert from "node:assert/strict";
import { Expense } from "../src/domain";
import { freshNotificationHistory, nextSpendNotification, spendingOnDate } from "../src/spendingNotifications";

test("today's spending counts only today's personal shares and excludes settlements", () => {
  const expense: Expense = { id: "lunch", title: "Lunch", date: "2026-12-22", category: "Food & drinks", amount: 24000, paidBy: "friend", splits: [{ userId: "me", amount: 12000 }, { userId: "friend", amount: 12000 }], method: "UPI", note: "" };
  assert.equal(spendingOnDate([
    expense,
    { ...expense, id: "old", date: "2026-12-21" },
    { ...expense, id: "settlement", method: "Settlement" },
  ], "2026-12-22"), 12000);
});

test("daily warnings prioritize ₹300 and leave one slot for the money reminder", () => {
  const history = freshNotificationHistory("2026-12-22");
  assert.equal(nextSpendNotification(24999, history), null);
  const approaching = nextSpendNotification(25000, history)!;
  assert.equal(approaching.id, "250");
  history.alerts.push(approaching);
  history.lastSpend = 25000;
  assert.equal(nextSpendNotification(30000, history), null);
  const crossed = nextSpendNotification(30001, history)!;
  assert.equal(crossed.id, "300");
  history.alerts.push(crossed);
  history.lastSpend = 30001;
  assert.equal(nextSpendNotification(60000, history), null);
  assert.equal(nextSpendNotification(40000, history), null);
});

test("jumping over the limit sends the ₹300 alert first, then at most one higher alert", () => {
  const history = freshNotificationHistory("2026-12-22");
  const first = nextSpendNotification(40000, history)!;
  assert.equal(first.id, "300");
  history.alerts.push(first);
  history.lastSpend = 40000;
  const second = nextSpendNotification(50100, history)!;
  assert.equal(second.id, "500");
  history.alerts.push(second);
  assert.equal(nextSpendNotification(80000, history), null);
  assert.equal(nextSpendNotification(60000, freshNotificationHistory("2026-12-23"))?.id, "300");
});
