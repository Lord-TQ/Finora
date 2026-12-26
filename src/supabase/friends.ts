import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export const personSchema = z.object({
  display_name: z.string(),
  username: z.string(),
  finora_id: z.string(),
  avatar_url: z.string().nullable(),
});
const connectionsSchema = z.object({
  friends: z.array(z.object({ id: z.uuid(), person: personSchema })),
  requests: z.array(z.object({
    id: z.uuid(),
    direction: z.enum(["incoming", "sent"]),
    person: personSchema,
  })),
});
const outcomeSchema = z.enum(["pending", "accepted", "already_pending", "already_friends", "already_redeemed"]);
export type Person = z.infer<typeof personSchema>;
export type Connections = z.infer<typeof connectionsSchema>;
export type FriendDecision = "accepted" | "rejected" | "cancelled";
let subscriptionSequence = 0;

export function createFriendsService(client: SupabaseClient, accountId: string, accessToken: string) {
  async function rpc(name: string, parameters?: Record<string, string>) {
    // Bind queued calls to the session that initiated them, even during account switching.
    const { data, error } = await client.rpc(name, parameters).setHeader("Authorization", "Bearer " + accessToken);
    if (error) throw new Error(error.message);
    return data;
  }
  return {
    async search(query: string) {
      return z.array(personSchema).parse(await rpc("search_finora_people", { query_text: query.trim() }));
    },
    async list() {
      return connectionsSchema.parse(await rpc("list_finora_connections"));
    },
    async send(finoraId: string) {
      return outcomeSchema.parse(await rpc("send_finora_friend_request", { finora_code: finoraId }));
    },
    async resolve(requestId: string, decision: FriendDecision) {
      await rpc("resolve_finora_friend_request", { request_id: requestId, decision });
    },
    async remove(friendshipId: string) {
      await rpc("remove_finora_friend", { friendship_id: friendshipId });
    },
    async invite() {
      return z.uuid().parse(await rpc("create_finora_friend_invitation"));
    },
    async redeem(code: string) {
      return outcomeSchema.parse(await rpc("redeem_finora_friend_invitation", { invite_code: code }));
    },
    subscribe(refresh: () => void) {
      const channel = client.channel("finora-friends-" + accountId + "-" + ++subscriptionSequence);
      let listening = true;
      const receive = () => { if (listening) refresh(); };
      for (const [table, columns] of [
        ["friend_requests", ["sender_id", "receiver_id"]],
        ["friendships", ["user_a", "user_b"]],
      ] as const) {
        for (const column of columns) {
          channel.on("postgres_changes", { event: "*", schema: "public", table, filter: column + "=eq." + accountId }, receive);
        }
      }
      channel.subscribe(status => { if (status === "SUBSCRIBED") receive(); });
      return () => {
        listening = false;
        void client.removeChannel(channel);
      };
    },
  };
}
