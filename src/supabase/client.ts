import "react-native-url-polyfill/auto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import { publicSupabaseConfig } from "./publicConfig";
import { sessionStorage } from "./sessionStorage";

export const privateMode = process.env.EXPO_PUBLIC_FINORA_PRIVATE === "1" || process.env.EXPO_PUBLIC_SUPABASE_URL?.includes("oyqavkfitehshxpzfcmy");
const config = privateMode ? null : publicSupabaseConfig(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

export const onlineAccountConfigured = config !== null;
let client: SupabaseClient | undefined;

export function getSupabaseClient() {
  if (!config) return undefined;
  if (!client) {
    const host = new URL(config.url).host.replace(/[^A-Za-z0-9.-]/g, "_");
    client = createClient(config.url, config.key, {
      auth: {
        storage: sessionStorage,
        storageKey: "finora-supabase-" + host,
        autoRefreshToken: Platform.OS === "web",
        persistSession: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    });
  }
  return client;
}
