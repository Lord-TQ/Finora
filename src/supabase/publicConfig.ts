import { isPublicKey } from "./publicKey.cjs";

export type PublicSupabaseConfig = { url: string; key: string };

export function publicSupabaseConfig(rawUrl?: string, rawKey?: string): PublicSupabaseConfig | null {
  const key = rawKey?.trim();
  if (!rawUrl || !key || !isPublicKey(key)) return null;
  try {
    const url = new URL(rawUrl.trim());
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
        url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    return { url: url.origin, key };
  } catch {
    return null;
  }
}
