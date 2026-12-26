import { balances, Expense, Settlement, simplifyDebts } from "./domain";

export const DIRECT_PAYMENT_NOTE = "Direct balance payment";

export type BalanceLine = {
  id: string;
  date: string;
  title: string;
  from: string;
  to: string;
  amount: number;
  expenseTotal?: number;
  payment?: { from: string; to: string; amount: number };
};

export type PairBalance = {
  from: string;
  to: string;
  amount: number;
  lines: BalanceLine[];
};

export function outsideGroupBalances(expenses: Expense[]): PairBalance[] {
  const pairs = new Map<string, { a: string; b: string; net: number; lines: BalanceLine[] }>();
  function add(line: BalanceLine) {
    const [a, b] = [line.from, line.to].sort();
    const key = JSON.stringify([a, b]);
    let pair = pairs.get(key);
    if (!pair) {
      pair = { a, b, net: 0, lines: [] };
      pairs.set(key, pair);
    }
    pair.net += line.from === a ? line.amount : -line.amount;
    pair.lines.push(line);
  }

  const outside = expenses.filter(expense => !expense.groupId).sort((a, b) => a.date.localeCompare(b.date));
  for (const expense of outside) {
    if (expense.method !== "Settlement") {
      for (const share of expense.splits) {
        if (share.userId === expense.paidBy || share.amount === 0) continue;
        add({
          id: expense.id, date: expense.date, title: expense.title,
          from: share.userId, to: expense.paidBy, amount: share.amount,
          expenseTotal: expense.amount,
        });
      }
      continue;
    }

    // Older versions allowed payments along a chain of debts. Apply those
    // against the original links where possible and show the allocation.
    for (const share of expense.splits) {
      const payment = { from: expense.paidBy, to: share.userId, amount: share.amount };
      if (payment.from === payment.to) continue;
      let remaining = payment.amount;
      const credit = (from: string, to: string, amount: number) => add({
        id: expense.id, date: expense.date, title: expense.title,
        from: to, to: from, amount, payment,
      });
      if (expense.note !== DIRECT_PAYMENT_NOTE) {
        while (remaining > 0) {
          const outgoing = new Map<string, { from: string; to: string; amount: number }[]>();
          for (const { a, b, net } of pairs.values()) {
            if (net === 0) continue;
            const from = net > 0 ? a : b, to = net > 0 ? b : a;
            const links = outgoing.get(from) ?? [];
            links.push({ from, to, amount: Math.abs(net) });
            outgoing.set(from, links);
          }
          const visited = new Set([payment.from]);
          const paths = [{ person: payment.from, links: [] as { from: string; to: string; amount: number }[] }];
          let route: (typeof paths)[number]["links"] | undefined;
          for (const { person, links } of paths) {
            if (person === payment.to) {
              route = links;
              break;
            }
            for (const link of outgoing.get(person) ?? []) {
              if (visited.has(link.to)) continue;
              visited.add(link.to);
              paths.push({ person: link.to, links: [...links, link] });
            }
          }
          if (!route) break;
          const applied = Math.min(remaining, ...route.map(link => link.amount));
          for (const link of route) credit(link.from, link.to, applied);
          remaining -= applied;
        }
      }
      if (remaining > 0) credit(payment.from, payment.to, remaining);
    }
  }
  return [...pairs.values()].map(({ a, b, net, lines }) => ({
    from: net < 0 ? b : a,
    to: net < 0 ? a : b,
    amount: Math.abs(net),
    lines: lines.sort((a, b) => a.date.localeCompare(b.date)),
  })).sort((a, b) => b.amount - a.amount);
}

export function groupSettlementPlan(expenses: Expense[], settlements: Settlement[]) {
  const net = balances(expenses, settlements);
  const remaining = { ...net };
  return simplifyDebts(net).map(payment => {
    const fromBefore = -remaining[payment.from];
    const toBefore = remaining[payment.to];
    remaining[payment.from] += payment.amount;
    remaining[payment.to] -= payment.amount;
    return { ...payment, fromBefore, toBefore, fromNet: net[payment.from], toNet: net[payment.to] };
  });
}
