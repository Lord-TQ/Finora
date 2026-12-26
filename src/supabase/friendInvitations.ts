const tokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const defaultInviteUrl = "https://lord-tq.github.io/Finora/";

export function readFriendInvite(input: string): string | null {
  const value = input.trim();
  if (tokenPattern.test(value)) return value.toLowerCase();
  try {
    const url = new URL(value);
    const code = new URLSearchParams(url.hash.slice(1)).get("invite") ?? url.searchParams.get("invite");
    return (url.protocol === "https:" || url.protocol === "http:") && code && tokenPattern.test(code)
      ? code.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function friendInviteUrl(code: string, base = process.env.EXPO_PUBLIC_FINORA_INVITE_URL || defaultInviteUrl) {
  if (!tokenPattern.test(code)) throw new Error("Invalid invitation code.");
  const url = new URL(base);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.search || url.hash) {
    throw new Error("Set a valid Finora invitation website address.");
  }
  url.hash = new URLSearchParams({ invite: code }).toString();
  return url.toString();
}
