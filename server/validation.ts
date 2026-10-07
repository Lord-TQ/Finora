import { z } from "zod";
import { categories, validDate, State } from "../src/domain";
const id = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/);
const money = z.number().int().min(0).max(10000000000);
const date = z.string().refine(validDate, "Invalid calendar date");
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
const category = z.enum(categories as [string, ...string[]]);
export const workspaceSchema = z.object({
  version: z.literal(1),
  sample: z.literal(false),
  dark: z.boolean(),
  profile: z.object({ name: z.string().max(100), email: z.string().max(254) }),
  users: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(100),
        initials: z.string().max(5),
        color,
        archived: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(300),
  expenses: z
    .array(
      z.object({
        id,
        title: z.string().min(1).max(200),
        amount: money.positive(),
        category,
        date,
        paidBy: id,
        splits: z
          .array(z.object({ userId: id, amount: money }))
          .min(1)
          .max(300),
        groupId: id.optional(),
        note: z.string().max(2000),
        method: z.string().min(1).max(40),
        subscriptionId: id.optional(),
      }),
    )
    .max(20000),
  groups: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(100),
        kind: z.enum(["group", "trip"]),
        members: z.array(id).min(1).max(300),
        emoji: z.string().max(20),
        color,
        startDate: date.optional(),
        endDate: date.optional(),
      }),
    )
    .max(300),
  goals: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(100),
        target: money,
        saved: money,
        date: z.union([date, z.literal("")]),
        emoji: z.string().max(20),
        color,
        kind: z.enum(["mutual-funds", "online", "cash"]).optional(),
      }),
    )
    .max(300),
  settlements: z
    .array(
      z.object({
        id,
        groupId: id,
        from: id,
        to: id,
        amount: money.positive(),
        date,
      }),
    )
    .max(20000),
  subscriptions: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(100),
        amount: money.positive(),
        category,
        nextDate: date,
        billingDay: z.number().int().min(1).max(31).optional(),
        color,
        initial: z.string().max(5),
      }),
    )
    .max(300),
  budgets: z.object(
    Object.fromEntries(categories.map((c) => [c, money])) as Record<
      (typeof categories)[number],
      typeof money
    >,
  ),
});
export function validateState(input: unknown): State {
  const s = workspaceSchema.parse(input) as State;
  const users = new Set(s.users.map((u) => u.id)),
    groups = new Set(s.groups.map((g) => g.id));
  for (const list of [
    s.users,
    s.groups,
    s.expenses,
    s.goals,
    s.settlements,
    s.subscriptions,
  ])
    if (new Set(list.map((x) => x.id)).size !== list.length)
      throw new Error("Duplicate record IDs.");
  for (const g of s.groups) {
    if (
      new Set(g.members).size !== g.members.length ||
      g.members.some((u) => !users.has(u))
    )
      throw new Error("Invalid group members.");
    if (
      g.kind === "trip" &&
      (!g.startDate || !g.endDate || g.endDate < g.startDate)
    )
      throw new Error("Invalid trip dates.");
  }
  for (const e of s.expenses) {
    if (
      !users.has(e.paidBy) ||
      e.splits.some((p) => !users.has(p.userId)) ||
      new Set(e.splits.map((p) => p.userId)).size !== e.splits.length ||
      e.splits.reduce((a, p) => a + p.amount, 0) !== e.amount
    )
      throw new Error(
        "Expense shares must total the amount and reference valid people.",
      );
    if (e.groupId && !groups.has(e.groupId))
      throw new Error("Expense group does not exist.");
    if (e.groupId) {
      const g = s.groups.find((g) => g.id === e.groupId)!;
      if (
        ![e.paidBy, ...e.splits.map((p) => p.userId)].every((u) =>
          g.members.includes(u),
        )
      )
        throw new Error("Expense participants must belong to its group.");
    }
  }
  for (const p of s.settlements)
    if (
      !groups.has(p.groupId) ||
      !users.has(p.from) ||
      !users.has(p.to) ||
      p.from === p.to
    )
      throw new Error("Invalid settlement.");
  return s;
}
