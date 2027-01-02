import { Expense, money, myShare, spendingDate } from "./domain";

export const DAILY_LIMIT = 30_000;
export const DAILY_REMINDER_HOUR = 10;
export const DAILY_REMINDERS = [
  "Small savings today, big freedom tomorrow.",
  "Make your money work for you.",
  "A little saved every day goes a long way.",
  "Spend with purpose. Save with patience.",
  "Your future self will thank you for saving today.",
  "Every rupee counts.",
  "Financial freedom begins with small decisions.",
  "Before you buy it, ask yourself if you need it.",
  "Saving money is a form of self-care.",
  "Build wealth one habit at a time.",
  "Enjoy today, but plan for tomorrow.",
  "Make saving a habit, not an occasion.",
];

export type SpendNotification = { id: "250" | "300" | "500"; title: string; body: string };
export type DailyNotificationHistory = {
  date: string;
  lastSpend: number;
  alerts: SpendNotification[];
  reminderShown: boolean;
};

export function spendingOnDate(expenses: Expense[], date = spendingDate()) {
  return expenses.filter(expense => expense.date === date).reduce((sum, expense) => sum + myShare(expense), 0);
}

export function reminderFor(date: string) {
  let hash = 2166136261;
  for (const character of date) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return DAILY_REMINDERS[(hash >>> 0) % DAILY_REMINDERS.length];
}

export function freshNotificationHistory(date: string): DailyNotificationHistory {
  return { date, lastSpend: 0, alerts: [], reminderShown: false };
}

// One slot is reserved for the daily money reminder. Always prioritize the limit alert.
export function nextSpendNotification(spent: number, history: DailyNotificationHistory): SpendNotification | null {
  const sent = new Set(history.alerts.map(alert => alert.id));
  if (history.alerts.length >= 2) return null;
  if (spent > DAILY_LIMIT && !sent.has("300")) return {
    id: "300", title: "Daily limit exceeded!", body: `You've spent ${money(spent, true)} today.`,
  };
  if (spent > 50_000 && history.lastSpend <= 50_000 && !sent.has("500")) return {
    id: "500", title: "Time for a spending check.", body: `Your total today is ${money(spent, true)}.`,
  };
  if (spent >= 25_000 && spent <= DAILY_LIMIT && !sent.has("250") && !sent.has("300")) return {
    id: "250", title: "You're approaching your daily limit", body: "Keep an eye on your ₹300 daily spending limit.",
  };
  return null;
}
