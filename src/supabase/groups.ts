import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { GroupDetails } from "./groupImport";
import { personSchema } from "./friends";

const kind = z.enum(["group", "trip"]);
const role = z.enum(["owner", "admin", "member"]);
const groupSchema = z.object({
  id: z.uuid(), kind, role, name: z.string(), description: z.string(), emoji: z.string(), color: z.string(),
  start_date: z.string().nullable(), end_date: z.string().nullable(), revision: z.int(),
});
const previewSchema = z.object({ name: z.string(), kind, expires_at: z.string() });
const inboxSchema = previewSchema.extend({ id: z.uuid(), inviter: personSchema });
const groupIndex = z.object({ groups: z.array(groupSchema), invitations: z.array(inboxSchema) });
const memberSchema = z.object({ id: z.uuid(), role, self: z.boolean(), person: personSchema });

export type CollaborativeGroup = z.infer<typeof groupSchema>;
export type CollaborativeMember = z.infer<typeof memberSchema>;
export type GroupInvitePreview = z.infer<typeof previewSchema>;
export type GroupIndex = z.infer<typeof groupIndex>;
export type MemberAction = "remove" | "role_admin" | "role_member" | "transfer" | "leave";
let sequence = 0;

// Pick the API fields explicitly even when the source also carries local properties.
function payload(details: GroupDetails) {
  return {
    kind: details.kind, name: details.name.trim(), description: details.description.trim(),
    emoji: details.emoji, color: details.color, start_date: details.start_date, end_date: details.end_date,
  };
}

export function createGroupsService(client: SupabaseClient, accountId: string, accessToken: string) {
  async function rpc(name: string, params?: Record<string, unknown>) {
    const { data, error } = await client.rpc(name, params).setHeader("Authorization", "Bearer " + accessToken);
    if (error) throw new Error(error.message);
    return data;
  }

  function subscribe(refresh: () => void, groupId?: string) {
    let active = true;
    const signal = () => { if (active) refresh(); };
    const channel = client.channel(`finora-groups-${accountId}-${++sequence}`);
    if (groupId) {
      channel.on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter: `group_id=eq.${groupId}` }, signal);
    } else {
      channel.on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter: `user_id=eq.${accountId}` }, signal);
      channel.on("postgres_changes", { event: "UPDATE", schema: "public", table: "groups" }, signal);
    }
    channel.subscribe(status => { if (status === "SUBSCRIBED") signal(); });
    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }

  return {
    async list() {
      return groupIndex.parse(await rpc("list_finora_groups"));
    },
    async members(groupId: string) {
      return z.array(memberSchema).parse(await rpc("list_finora_group_members", { group_key: groupId }));
    },
    async create(details: GroupDetails, source?: { importKey: string; friendCodes: string[] }) {
      return z.uuid().parse(await rpc("create_finora_group", {
        payload: payload(details), ...(source ? { import_key: source.importKey, friend_codes: source.friendCodes } : {}),
      }));
    },
    async edit(groupId: string, revision: number, details: GroupDetails) {
      await rpc("edit_finora_group", { group_key: groupId, expected_revision: revision, payload: payload(details) });
    },
    async inviteFriend(groupId: string, finoraId: string) {
      await rpc("invite_finora_group_friend", { group_key: groupId, finora_code: finoraId });
    },
    async createLink(groupId: string) {
      return z.uuid().parse(await rpc("create_finora_group_link", { group_key: groupId }));
    },
    async previewLink(code: string) {
      return previewSchema.parse(await rpc("preview_finora_group_link", { invite_code: code }));
    },
    async respond(decision: "accepted" | "rejected", invitation: { id: string } | { code: string }) {
      return z.uuid().nullable().parse(await rpc("respond_finora_group_invitation", {
        decision, ...("id" in invitation ? { invitation_key: invitation.id } : { invite_code: invitation.code }),
      }));
    },
    async manage(groupId: string, action: MemberAction, memberId?: string) {
      await rpc("manage_finora_group_member", { group_key: groupId, action, ...(memberId ? { member_key: memberId } : {}) });
    },
    subscribe,
  };
}

export type GroupsService = ReturnType<typeof createGroupsService>;
