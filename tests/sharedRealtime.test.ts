import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { subscribeToSharedChanges } from "../src/supabase/sharedRealtime";

test("Realtime drops old listeners on account change and uses events as refresh signals", () => {
  const handlers: ((event: unknown) => void)[] = [];
  const joins: ((status: string) => void)[] = [];
  const filters: string[] = [];
  const names: string[] = [];
  let removed = 0;
  const client = {
    channel(name: string) {
      names.push(name);
      const channel = {
        on(_type: string, filter: { filter: string }, handler: (event: unknown) => void) {
          filters.push(filter.filter); handlers.push(handler); return channel;
        },
        subscribe(join: (status: string) => void) { joins.push(join); return channel; },
      };
      return channel;
    },
    async removeChannel() { removed++; },
  } as unknown as SupabaseClient;
  let a = 0, b = 0;
  const removeAlice = subscribeToSharedChanges(client, "alice", () => a++);
  joins[0]("SUBSCRIBED");
  handlers[0]({ amount: "untrusted" });
  removeAlice();
  const removeBob = subscribeToSharedChanges(client, "bob", () => b++);
  handlers[1]({}); joins[0]("SUBSCRIBED");
  joins[1]("SUBSCRIBED"); handlers[3]({});
  removeBob();
  assert.equal(removed, 2);
  assert.deepEqual([a,b], [2,2]);
  assert.notEqual(...names as [string,string]);
  assert.deepEqual(filters,["account_id=eq.alice","account_id=eq.alice","account_id=eq.bob","account_id=eq.bob"]);
});
