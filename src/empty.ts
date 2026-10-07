import { State, categories } from "./domain";
export function emptyState(name = "You", email = ""): State {
  return {
    version: 1,
    profile: { name, email },
    users: [
      {
        id: "me",
        name: "You",
        initials: name
          .split(" ")
          .map((s) => s[0])
          .join("")
          .slice(0, 2)
          .toUpperCase(),
        color: "#dce8d7",
      },
    ],
    expenses: [],
    groups: [],
    goals: [],
    settlements: [],
    budgets: Object.fromEntries(
      categories.map((c) => [c, 0]),
    ) as State["budgets"],
    subscriptions: [],
    dark: false,
    sample: false,
  };
}
// Preserve user-created records in the earlier local version; discard only known sample IDs.
export function removeDemoData(old: State): State {
  if (!old.sample) return { ...old, sample: false };
  const clean = emptyState(
    old.profile.name === "Alex Morgan" ? "You" : old.profile.name,
    old.profile.email,
  );
  const expenses = old.expenses.filter(
    (e) =>
      !e.id.startsWith("seed-") &&
      !/^renewal-(netflix|spotify|icloud)-/.test(e.id),
  );
  const usedGroups = new Set(expenses.map((e) => e.groupId));
  const groups = old.groups.filter(
    (g) => !["home", "weekend", "goa"].includes(g.id) || usedGroups.has(g.id),
  );
  const usedUsers = new Set([
    ...expenses.flatMap((e) => [e.paidBy, ...e.splits.map((s) => s.userId)]),
    ...groups.flatMap((g) => g.members),
  ]);
  return {
    ...clean,
    dark: old.dark,
    expenses,
    groups,
    users: old.users.filter(
      (u) =>
        u.id === "me" ||
        !["riya", "arjun", "sam"].includes(u.id) ||
        usedUsers.has(u.id),
    ),
    goals: old.goals.filter(
      (g) => !["japan", "rainy", "laptop"].includes(g.id),
    ),
    subscriptions: old.subscriptions.filter(
      (s) => !["netflix", "spotify", "icloud"].includes(s.id),
    ),
    settlements: old.settlements.filter((s) =>
      groups.some((g) => g.id === s.groupId),
    ),
  };
}
