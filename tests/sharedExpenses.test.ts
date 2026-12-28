import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { createSharedExpenses, expenseOperation, sharedSplit, SharedDetails } from "../src/supabase/sharedExpenses";

test("each publishing split preserves paise and the first equal remainder is deterministic", () => {
  const ids = ["alice", "bob", "carol"];
  const amounts = (rows: ReturnType<typeof sharedSplit>) => rows.map(row => row.amount);
  assert.deepEqual(amounts(sharedSplit(10000, ids, "equal", {}, [], "")), [3334, 3333, 3333]);
  assert.deepEqual(amounts(sharedSplit(10000, ids, "exact", { alice: "60", bob: "25", carol: "15" }, [], "")), [6000, 2500, 1500]);
  assert.deepEqual(amounts(sharedSplit(10001, ids, "percentage", { alice: "50", bob: "30", carol: "20" }, [], "")), [5001, 3000, 2000]);
  assert.deepEqual(amounts(sharedSplit(10000, ids, "shares", { alice: "3", bob: "1", carol: "0" }, [], "")), [7500, 2500, 0]);
  assert.deepEqual(amounts(sharedSplit(501, ids, "itemized", {}, [{ amount: "5", people: ["alice", "bob"] }], "0.01")), [251, 250, 0]);
  assert.throws(() => sharedSplit(10000, ids, "percentage", { alice: "50", bob: "20" }, [], ""));
  assert.throws(() => sharedSplit(500, ids, "itemized", {}, [{ amount: "5", people: ["outsider"] }], ""));
});

test("publishing sends only the explicitly approved fields and binds writes to the originating account", async () => {
  const calls: { auth: string | null; body: unknown }[] = [];
  const expected = "61b88936-5449-49ae-9a9a-79e68cb55e97";
  const client = createClient("https://example.test", "public-key", { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (_url, init) => {
      calls.push({ auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
      return Response.json(expected);
    } } });
  const operation = expenseOperation("PRIVATE_ID");
  assert.equal(expenseOperation("PRIVATE_ID"), operation);
  assert.match(operation, /^[a-f0-9]{64}$/);
  assert.notEqual(expenseOperation(), expenseOperation());
  const details: SharedDetails = { title: "Dinner", category: "Food & drinks", spent_on: "2026-12-27", amount: 90000, split_method: "equal" };
  const local = { ...details, note: "PRIVATE_NOTE", expenses: ["PRIVATE_LEDGER"] };
  const input = { operation, details: local, payer: "FN-A", shares: [{ finora_id: "FN-A", amount: 45000 }, { finora_id: "FN-B", amount: 45000 }] };
  const alice = createSharedExpenses(client, "alice");
  const bob = createSharedExpenses(client, "bob");
  assert.equal(await alice.save(input), expected);
  await bob.publication(operation);
  assert.deepEqual(calls[0], { auth: "Bearer alice", body: { operation_key: operation, details, payer_code: "FN-A",
    shares: input.shares, group_key: null, expense_key: null, expected_revision: null } });
  assert.equal(calls[1].auth, "Bearer bob");
  assert.doesNotMatch(JSON.stringify(calls), /PRIVATE/);
  assert.equal(local.note, "PRIVATE_NOTE");
});
