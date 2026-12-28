import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { z } from "zod";
import type { SharedCommand } from "../sharedQueue";
import { allocate, categories, exactSplit, itemizedSplit, parseMoney, uid, validDate } from "../domain";

const methods = z.enum(["equal", "exact", "percentage", "shares", "itemized"]);
const details = z.object({
  title: z.string().trim().min(1).max(120), category: z.enum(categories), spent_on: z.string().refine(validDate),
  amount: z.int().min(1).max(10000000000), split_method: methods,
});
const card = details.extend({
  id: z.uuid(), revision: z.int().positive(), cancelled: z.boolean(), editable: z.boolean(), unread: z.boolean(),
  payer: z.string().nullable(), payer_name: z.string().nullable(),
  shares: z.array(z.object({ participant_id: z.uuid(), finora_id: z.string().nullable(), name: z.string(),
    amount: z.int().nonnegative(), self: z.boolean(), acknowledged: z.boolean() })),
});
const detail = card.extend({ history: z.array(z.object({ id: z.int(), kind: z.string(), revision: z.int(), created_at: z.string() })) });
export type SharedDetails = z.infer<typeof details>;
export type SharedExpense = z.infer<typeof card>;
export type SharedExpenseDetail = z.infer<typeof detail>;
export type SplitMethod = z.infer<typeof methods>;
export type Share = { finora_id: string; amount: number };
export const splitMethods = methods.options;

export function expenseOperation(localId?: string) {
  const input = localId ? `publication:${localId}` : `mutation:${uid()}:${uid()}`;
  return bytesToHex(sha256(utf8ToBytes(`Finora:shared-expense:v1:${input}`)));
}

export function sharedSplit(total: number, ids: string[], method: SplitMethod, inputs: Record<string, string>,
  items: { amount: string; people: string[] }[], fee: string): Share[] {
  const amountOrZero = (text: string) => !text.trim() || /^0(?:\.0{1,2})?$/.test(text.trim()) ? 0 : parseMoney(text);
  let shares;
  if (method === "itemized") {
    if (items.some(item => item.people.some(id => !ids.includes(id)))) throw new Error("Select item participants in this expense.");
    const itemTotals = itemizedSplit(items.map(item => ({ amount: parseMoney(item.amount), people: item.people })), amountOrZero(fee));
    shares = ids.map(userId => ({ userId, amount: itemTotals.find(row => row.userId === userId)?.amount ?? 0 }));
  } else if (method === "exact") {
    shares = ids.map(userId => ({ userId, amount: amountOrZero(inputs[userId] ?? "") }));
  } else if (method === "equal") {
    shares = allocate(total, ids);
  } else {
    const weights = ids.map(id => {
      const value = (inputs[id] ?? "").trim();
      if (method === "percentage") return amountOrZero(value);
      if (!/^\d{1,6}$/.test(value)) throw new Error("Use whole-number share weights.");
      return Number(value);
    });
    if (method === "percentage" && weights.reduce((sum, value) => sum + value, 0) !== 10000) {
      throw new Error("Percentages must add up to 100%.");
    }
    shares = allocate(total, ids, weights);
  }
  return exactSplit(total, shares).map(row => ({ finora_id: row.userId, amount: row.amount }));
}

export function createSharedExpenses(client: SupabaseClient, token: string,
  mutation?: (command:SharedCommand, params:Record<string,unknown>, id?:string)=>Promise<unknown>) {
  async function rpc(name: string, params?: Record<string, unknown>) {
    const { data, error } = await client.rpc(name, params).setHeader("Authorization", "Bearer " + token);
    if (error) throw new Error(error.message);
    return data;
  }
  return {
    async save(input: { operation: string; details: SharedDetails; shares: Share[]; payer: string; group?: string; existing?: SharedExpense }) {
      const payload = {
        details: details.parse(input.details),
        shares: input.shares.map(({ finora_id, amount }) => ({ finora_id, amount })), payer_code: input.payer,
        group_key: input.group ?? null, expense_key: input.existing?.id ?? null, expected_revision: input.existing?.revision ?? null,
      };
      return z.uuid().parse(mutation ? await mutation("save_finora_shared_expense",payload,input.operation) :
        await rpc("save_finora_shared_expense",{operation_key:input.operation,...payload}));
    },
    async publication(operation: string) {
      return z.uuid().nullable().parse(await rpc("finora_shared_expense_publication", { operation_key: operation }));
    },
    async list(group?: string, before?: string) {
      return z.array(card).parse(await rpc("list_finora_shared_expenses", { group_key: group ?? null, before_key: before ?? null }));
    },
    async get(id: string) {
      return detail.parse(await rpc("get_finora_shared_expense", { expense_key: id }));
    },
    async notifications() {
      return z.array(z.object({ expense_id: z.uuid(), revision: z.int() })).parse(await rpc("finora_shared_expense_notifications"));
    },
    async respond(expense: SharedExpense, action: "acknowledge" | "cancel" | "read") {
      const payload={ expense_key:expense.id,expected_revision:expense.revision,action };
      if(mutation) await mutation("respond_finora_shared_expense",payload);
      else await rpc("respond_finora_shared_expense",payload);
    },
  };
}
