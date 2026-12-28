import type { SupabaseClient } from "@supabase/supabase-js";

let sequence = 0;
export function subscribeToSharedChanges(client: SupabaseClient, accountId: string, refresh: () => void) {
  let active = true;
  const signal = () => { if (active) refresh(); };
  const channel = client.channel(`finora-collaboration-${accountId}-${++sequence}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "collaboration_signals", filter: `account_id=eq.${accountId}` }, signal)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "collaboration_signals", filter: `account_id=eq.${accountId}` }, signal)
    .subscribe(status => { if (status === "SUBSCRIBED") signal(); });
  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}
