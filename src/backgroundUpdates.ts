import * as Tasks from "expo-task-manager";
import * as Background from "expo-background-task";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";
import { identity, relay, openPacket, RecordItem } from "./privateLedger";
import { announce, cachedMail } from "./mailCache";
import { publicSupabaseConfig } from "./supabase/publicConfig";
const task = "finora-private-activity-v1";
const sessionKey = "finora-login-v1";
async function owner() {
  const raw = await SecureStore.getItemAsync(sessionKey);
  if (!raw) return;
  const session = JSON.parse(raw);
  return session?.user?.id as string | undefined;
}
if (Platform.OS === "android")
  Tasks.defineTask(task, async () => {
    try {
      const uid = await owner();
      const cfg = publicSupabaseConfig(
        process.env.EXPO_PUBLIC_SUPABASE_URL,
        process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      );
      if (!uid || !cfg || AppState.currentState === "active")
        return Background.BackgroundTaskResult.Success;
      const code = await SecureStore.getItemAsync("finora.private.v1." + uid);
      if (!code) return Background.BackgroundTaskResult.Success;
      const d = identity(code),
        mail = relay(cfg.url, cfg.key, d);
      const history: RecordItem[] = [];
      let cursor = 0,
        online = false,
        changed = false;
      for (;;) {
        let rows = online ? [] : await cachedMail(d, cursor);
        if (!rows.length) {
          online = true;
          rows = await mail.read(cursor);
          if (!rows.length) break;
          changed = true;
        }
        for (const p of rows) {
          try {
            history.push(openPacket(d, p));
          } catch {}
          cursor = p.seq;
        }
        if (online && rows.length < 100) break;
      }
      if (changed && (await owner()) === uid) await announce(d, history);
      return Background.BackgroundTaskResult.Success;
    } catch {
      return Background.BackgroundTaskResult.Failed;
    }
  });
export async function enableUpdates() {
  if (Platform.OS === "android" && !(await Tasks.isTaskRegisteredAsync(task)))
    await Background.registerTaskAsync(task, { minimumInterval: 15 });
}
