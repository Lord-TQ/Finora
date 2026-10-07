import { State, Expense, allocate, today, localDate } from "../src/domain";
export function createState(sample = true): State {
  const now = new Date();
  const date = (day: number) =>
    localDate(
      new Date(now.getFullYear(), now.getMonth(), Math.min(day, now.getDate())),
    );
  const future = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return localDate(d);
  };
  const expenses: Expense[] = [];
  const add = (
    title: string,
    amount: number,
    category: Expense["category"],
    day: number,
    groupId?: string,
    paidBy = "me",
    members = ["me"],
  ) =>
    expenses.push({
      id: `seed-${expenses.length}`,
      title,
      amount: amount * 100,
      category,
      date: date(day),
      groupId,
      paidBy,
      splits: allocate(amount * 100, members),
      method: "UPI",
      note: "",
    });
  if (sample) {
    add("Monthly rent", 15000, "Home", 1);
    add("Weekend groceries", 1860, "Food & drinks", 3, "home", "me", [
      "me",
      "riya",
      "arjun",
    ]);
    add("A little retail therapy", 2499, "Shopping", 4);
    add("Airport cab", 900, "Transport", 5, "goa", "arjun", [
      "me",
      "riya",
      "arjun",
    ]);
    add("Lunch at The Good Bowl", 780, "Food & drinks", 6, "weekend", "me", [
      "me",
      "riya",
    ]);
    add("Metro recharge", 500, "Transport", 6);
    add("Beachside stay", 12000, "Home", 7, "goa", "me", [
      "me",
      "riya",
      "arjun",
    ]);
    add("Movie night", 960, "Entertainment", 8, "weekend", "riya", [
      "me",
      "riya",
    ]);
    add("Blue Tokai Coffee", 340, "Food & drinks", 9);
    add("Spotify Premium", 119, "Entertainment", 9);
    add("Fresh produce", 640, "Food & drinks", 10, "home", "riya", [
      "me",
      "riya",
      "arjun",
    ]);
  }
  return {
    version: 1,
    profile: { name: sample ? "Alex Morgan" : "You", email: "" },
    dark: false,
    sample,
    users: [
      {
        id: "me",
        name: "You",
        initials: sample ? "AM" : "YO",
        color: "#dce8d7",
      },
      { id: "riya", name: "Riya", initials: "RK", color: "#eedad3" },
      { id: "arjun", name: "Arjun", initials: "AS", color: "#dfdcf0" },
      { id: "sam", name: "Sam", initials: "SJ", color: "#e2e9d3" },
    ].filter((u) => sample || u.id === "me"),
    expenses,
    settlements: [],
    budgets: {
      "Food & drinks": 600000,
      Shopping: 500000,
      Transport: 300000,
      Entertainment: 200000,
      Home: 2000000,
      Health: 200000,
      Other: 200000,
    },
    groups: sample
      ? [
          {
            id: "home",
            name: "Our apartment",
            kind: "group",
            members: ["me", "riya", "arjun"],
            emoji: "🏡",
            color: "#e5ecdc",
          },
          {
            id: "weekend",
            name: "The weekend crew",
            kind: "group",
            members: ["me", "riya"],
            emoji: "🍕",
            color: "#f4e4d4",
          },
          {
            id: "goa",
            name: "A little Goa getaway",
            kind: "trip",
            members: ["me", "riya", "arjun"],
            emoji: "🌴",
            color: "#d9eae3",
            startDate: date(5),
            endDate: future(4),
          },
        ]
      : [],
    goals: sample
      ? [
          {
            id: "japan",
            name: "Japan, here I come",
            target: 15000000,
            saved: 6450000,
            date: future(180),
            emoji: "⛩️",
            color: "#efe5de",
          },
          {
            id: "rainy",
            name: "Rainy day fund",
            target: 10000000,
            saved: 7200000,
            date: future(240),
            emoji: "☂️",
            color: "#e5e2f1",
          },
          {
            id: "laptop",
            name: "New MacBook",
            target: 12000000,
            saved: 2800000,
            date: future(300),
            emoji: "💻",
            color: "#e2eadf",
          },
        ]
      : [],
    subscriptions: sample
      ? [
          {
            id: "netflix",
            name: "Netflix",
            amount: 49900,
            category: "Entertainment",
            nextDate: future(3),
            color: "#fbe2e2",
            initial: "N",
          },
          {
            id: "spotify",
            name: "Spotify",
            amount: 11900,
            category: "Entertainment",
            nextDate: future(8),
            color: "#e0f2e3",
            initial: "S",
          },
          {
            id: "icloud",
            name: "iCloud+",
            amount: 7500,
            category: "Other",
            nextDate: future(12),
            color: "#e2edfb",
            initial: "☁",
          },
        ]
      : [],
  };
}
