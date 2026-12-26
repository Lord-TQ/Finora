const tokenPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const defaultInviteUrl = "https://lord-tq.github.io/Finora/";

function readInvite(input: string, key: string): string | null {
  const value = input.trim();
  if (tokenPattern.test(value)) return value.toLowerCase();
  try {
    const url = new URL(value);
    const code = new URLSearchParams(url.hash.slice(1)).get(key) ?? url.searchParams.get(key);
    return (url.protocol === "https:" || url.protocol === "http:") && code && tokenPattern.test(code)
      ? code.toLowerCase() : null;
  } catch {
    return null;
  }
}

function inviteUrl(code: string, key: string, base = process.env.EXPO_PUBLIC_FINORA_INVITE_URL || defaultInviteUrl) {
  if (!tokenPattern.test(code)) throw new Error("Invalid invitation code.");
  const url = new URL(base);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.search || url.hash) {
    throw new Error("Set a valid Finora invitation website address.");
  }
  url.hash = new URLSearchParams({ [key]: code }).toString();
  return url.toString();
}

export const readFriendInvite = (input: string) => readInvite(input, "invite");
export const readGroupInvite = (input: string) => readInvite(input, "group_invite");
export const friendInviteUrl = (code: string, base?: string) => inviteUrl(code, "invite", base);
export const groupInviteUrl = (code: string, base?: string) => inviteUrl(code, "group_invite", base);
