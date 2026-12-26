import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { friendInviteUrl, readFriendInvite } from "../src/supabase/friendInvitations";
import { createFriendsService } from "../src/supabase/friends";

const alice = "19f958b4-8572-4677-bb16-2fe7e1432019";
const bob = "c99b66ce-96a7-42de-afcf-ec8d42af9dd1";
const requestId = "0d52ef20-af80-4f01-ad11-5a151f5c452b";
const invite = "61b88936-5449-49ae-9a9a-79e68cb55e97";
const person = { username: "bob", display_name: "Bob", finora_id: "FN-BOB", avatar_url: null };

test("Friends RPCs bind to the initiating account and carry only social fields", async () => {
  const seen: { auth: string | null; name: string; body: unknown }[] = [];
  const client = createClient("https://example.test", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      const name = new URL(String(url)).pathname.split("/").at(-1)!;
      const auth = new Headers(init?.headers).get("authorization");
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      seen.push({ auth, name, body });
      const aliceList = { friends: [{ id: requestId, person }], requests: [] };
      const responses: Record<string, unknown> = {
        list_finora_connections: auth === "Bearer alice-session" ? aliceList : { friends: [], requests: [] },
        search_finora_people: [{ ...person, phone: "+910000000001" }],
        send_finora_friend_request: "pending",
        resolve_finora_friend_request: null,
        remove_finora_friend: null,
        create_finora_friend_invitation: invite,
        redeem_finora_friend_invitation: "accepted",
      };
      return Response.json(responses[name]);
    } },
  });
  const first = createFriendsService(client, alice, "alice-session");
  assert.deepEqual(await first.search(" BoB "), [person]);
  assert.equal(await first.send(person.finora_id), "pending");
  await first.resolve(requestId, "accepted");
  await first.resolve(requestId, "rejected");
  await first.resolve(requestId, "cancelled");
  await first.remove(requestId);
  assert.equal(await first.invite(), invite);
  assert.equal(await first.redeem(invite), "accepted");
  const second = createFriendsService(client, bob, "bob-session");
  const [previous, current] = await Promise.all([first.list(), second.list()]);
  assert.equal(previous.friends.length, 1);
  assert.deepEqual(current, { friends: [], requests: [] });
  assert.deepEqual(seen.map(call => [call.name, call.body]), [
    ["search_finora_people", { query_text: "BoB" }],
    ["send_finora_friend_request", { finora_code: person.finora_id }],
    ["resolve_finora_friend_request", { request_id: requestId, decision: "accepted" }],
    ["resolve_finora_friend_request", { request_id: requestId, decision: "rejected" }],
    ["resolve_finora_friend_request", { request_id: requestId, decision: "cancelled" }],
    ["remove_finora_friend", { friendship_id: requestId }],
    ["create_finora_friend_invitation", {}],
    ["redeem_finora_friend_invitation", { invite_code: invite }],
    ["list_finora_connections", {}],
    ["list_finora_connections", {}],
  ]);
  assert.deepEqual(seen.map(call => call.auth), [...Array(9).fill("Bearer alice-session"), "Bearer bob-session"]);
});

test("Invitation URLs preserve the install path and keep the code in the fragment", () => {
  const url = friendInviteUrl(invite, "https://example.test/Finora/");
  assert.equal(url, `https://example.test/Finora/#invite=${invite}`);
  assert.equal(readFriendInvite(url), invite);
  assert.equal(readFriendInvite(invite.toUpperCase()), invite);
  assert.equal(readFriendInvite("https://example.test/#invite=garbage"), null);
  assert.equal(readFriendInvite("javascript:alert(1)#invite=" + invite), null);
  assert.throws(() => friendInviteUrl(invite, "http://example.test/"));
  assert.throws(() => friendInviteUrl(invite, "https://user:secret@example.test/"));
  assert.throws(() => friendInviteUrl("garbage", "https://example.test/"));
});

test("Realtime subscribes only to participant filters and stops refreshing after cleanup", () => {
  const handlers: (() => void)[] = [];
  const filters: { table: string; filter: string }[] = [];
  let statusHandler: ((status: string) => void) | undefined;
  const channel = {
    on(_type: string, filter: { table: string; filter: string }, handler: () => void) {
      filters.push(filter);
      handlers.push(handler);
      return channel;
    },
    subscribe(handler: (status: string) => void) { statusHandler = handler; return channel; },
  };
  let cleanups = 0;
  let refreshes = 0;
  const client = {
    channel: () => channel,
    removeChannel: async (removed: unknown) => { assert.equal(removed, channel); cleanups++; },
  } as unknown as ReturnType<typeof createClient>;
  const unsubscribe = createFriendsService(client, alice, "alice-session").subscribe(() => refreshes++);
  assert.deepEqual(filters.map(({ table, filter }) => [table, filter]), [
    ["friend_requests", `sender_id=eq.${alice}`],
    ["friend_requests", `receiver_id=eq.${alice}`],
    ["friendships", `user_a=eq.${alice}`],
    ["friendships", `user_b=eq.${alice}`],
  ]);
  statusHandler?.("SUBSCRIBED");
  handlers[0]();
  unsubscribe();
  statusHandler?.("SUBSCRIBED");
  handlers[1]();
  assert.equal(refreshes, 2);
  assert.equal(cleanups, 1);
});
