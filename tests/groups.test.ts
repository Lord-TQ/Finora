import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import type { Group, User } from "../src/domain";
import { groupInviteUrl, readFriendInvite, readGroupInvite } from "../src/supabase/friendInvitations";
import { groupImportPayload, localGroupSource } from "../src/supabase/groupImport";
import { createGroupsService } from "../src/supabase/groups";

const id = "19f958b4-8572-4677-bb16-2fe7e1432019";
const other = "c99b66ce-96a7-42de-afcf-ec8d42af9dd1";
const inviteCode = "61b88936-5449-49ae-9a9a-79e68cb55e97";
const local: Group = {
  id: "private-ledger-id", kind: "trip", name: "Lonavala", emoji: "🌴", color: "#729d79", members: ["me", "private-1", "private-2"],
  startDate: "2026-12-26", endDate: "2026-12-28",
};
const people: User[] = [{ id: "private-1", name: "Local name", initials: "LN", color: "#729d79" }];

test("local import preview preserves the source and maps only explicitly selected accounts", () => {
  const before = JSON.stringify({ local, people });
  const source = localGroupSource(local, people);
  assert.deepEqual(source.people, [{ id: "private-1", name: "Local name" }, { id: "private-2", name: "Unknown local contact" }]);
  assert.deepEqual(source.details, { kind: "trip", name: "Lonavala", description: "", emoji: "🌴", color: "#729d79", start_date: "2026-12-26", end_date: "2026-12-28" });
  assert.match(source.importKey, /^[a-f0-9]{64}$/);
  assert.equal(localGroupSource({ ...local, name: "Renamed" }, people).importKey, source.importKey);
  assert.notEqual(localGroupSource({ ...local, id: "different" }, people).importKey, source.importKey);
  assert.deepEqual(groupImportPayload(source, new Map()).friendCodes, []);
  const selected = groupImportPayload(source, new Map([["private-1", "FN-ALICE"], ["me", "FN-SELF"], ["not-in-group", "FN-UNKNOWN"]]));
  assert.deepEqual(selected.friendCodes, ["FN-ALICE"]);
  assert.doesNotMatch(JSON.stringify(selected), /private-|Local name|Unknown local contact|FN-SELF|FN-UNKNOWN/);
  assert.equal(JSON.stringify({ local, people }), before);
});

test("group RPCs scope to the initiating account and whitelist the metadata payload", async () => {
  const requests: { name: string; auth: string | null; body: Record<string, unknown> }[] = [];
  const source = localGroupSource(local, people);
  const client = createClient("https://example.test", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      const name = new URL(String(url)).pathname.split("/").at(-1)!;
      const auth = new Headers(init?.headers).get("authorization");
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      requests.push({ name, auth, body });
      if (name === "create_finora_group" || name === "respond_finora_group_invitation") return Response.json(id);
      if (name === "list_finora_groups") return Response.json({
        groups: auth === "Bearer alice-session" ? [{ id, ...source.details, revision: 1, role: "owner" }] : [], invitations: [],
      });
      if (name === "create_finora_group_link") return Response.json(inviteCode);
      return Response.json(null);
    } },
  });
  const alice = createGroupsService(client, id, "alice-session");
  const bob = createGroupsService(client, other, "bob-session");
  assert.equal(requests.length, 0);
  assert.equal((await alice.list()).groups.length, 1);
  assert.equal((await bob.list()).groups.length, 0);
  assert.ok(requests.every(request => request.name === "list_finora_groups"));
  const tainted = { ...source.details, expenses: ["PRIVATE_LEDGER"], profile: "PRIVATE_PROFILE", members: ["private-1"] };
  await alice.create(tainted);
  await alice.create(tainted, groupImportPayload(source, new Map([["private-1", "FN-ALICE"]])));
  await alice.edit(id, 4, tainted);
  await alice.inviteFriend(id, "FN-ALICE");
  assert.equal(await alice.createLink(id), inviteCode);
  assert.equal(await bob.respond("accepted", { code: inviteCode }), id);
  await alice.manage(id, "remove", other);
  assert.deepEqual(requests.map(({ name, body }) => [name, body]), [
    ["list_finora_groups", {}], ["list_finora_groups", {}],
    ["create_finora_group", { payload: source.details }],
    ["create_finora_group", { payload: source.details, import_key: source.importKey, friend_codes: ["FN-ALICE"] }],
    ["edit_finora_group", { group_key: id, expected_revision: 4, payload: source.details }],
    ["invite_finora_group_friend", { group_key: id, finora_code: "FN-ALICE" }],
    ["create_finora_group_link", { group_key: id }],
    ["respond_finora_group_invitation", { decision: "accepted", invite_code: inviteCode }],
    ["manage_finora_group_member", { group_key: id, action: "remove", member_key: other }],
  ]);
  assert.deepEqual(requests.map(({ auth }) => auth), [
    "Bearer alice-session", "Bearer bob-session", "Bearer alice-session", "Bearer alice-session", "Bearer alice-session",
    "Bearer alice-session", "Bearer alice-session", "Bearer bob-session", "Bearer alice-session",
  ]);
});

test("group invite URLs preserve the install path and stay distinct from Friends links", () => {
  const url = groupInviteUrl(inviteCode, "https://example.test/Finora/");
  assert.equal(url, `https://example.test/Finora/#group_invite=${inviteCode}`);
  assert.equal(readGroupInvite(url), inviteCode);
  assert.equal(readGroupInvite(inviteCode), inviteCode);
  assert.equal(readFriendInvite(url), null);
  assert.equal(readGroupInvite(`https://example.test/Finora/#invite=${inviteCode}`), null);
});

test("group Realtime subscriptions refresh authorized queries and discard callbacks after cleanup", () => {
  const events: { table: string; filter?: string; refresh: () => void }[] = [];
  let removed = 0;
  let refreshed = 0;
  const channel = {
    on(_type: string, options: { table: string; filter?: string }, refresh: () => void) {
      events.push({ ...options, refresh });
      return channel;
    },
    subscribe(callback: (status: string) => void) { callback("SUBSCRIBED"); return channel; },
  };
  const client = { channel: () => channel, removeChannel: async () => { removed++; } } as unknown as ReturnType<typeof createClient>;
  const service = createGroupsService(client, id, "alice-session");
  const unsubscribe = service.subscribe(() => refreshed++);
  const unsubscribeGroup = service.subscribe(() => refreshed++, other);
  assert.deepEqual(events.map(({ table, filter }) => [table, filter]), [
    ["group_members", `user_id=eq.${id}`], ["groups", undefined], ["group_members", `group_id=eq.${other}`],
  ]);
  events[0].refresh();
  unsubscribe();
  unsubscribeGroup();
  events[0].refresh();
  events[2].refresh();
  assert.equal(refreshed, 3);
  assert.equal(removed, 2);
});
