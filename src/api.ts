import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { State } from "./domain";
export type Account = {
  id: string;
  name: string;
  email: string;
  provider: "google" | "password";
};
export type Workspace = {
  id: string;
  name: string;
  kind: "personal" | "social";
  ownerId: string;
  isOwner: boolean;
  revision: number;
};
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === "web"
    ? `${location.protocol}//${location.hostname}:3001/api`
    : "http://localhost:3001/api");
let nativeToken: string | null = null;
export async function initSession() {
  if (Platform.OS !== "web")
    nativeToken = await SecureStore.getItemAsync("finora-session");
}
export async function request<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const abort = new AbortController(),
    timeout = setTimeout(() => abort.abort(), 20000);
  try {
    const res = await fetch(API_URL + path, {
      method,
      credentials: "include",
      signal: abort.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Finora-Client": Platform.OS === "web" ? "web" : "native",
        ...(nativeToken ? { Authorization: `Bearer ${nativeToken}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json();
    if (!res.ok)
      throw new ApiError(
        res.status,
        data.error || "The request could not be completed.",
      );
    if (data.token && Platform.OS !== "web") {
      nativeToken = data.token;
      await SecureStore.setItemAsync("finora-session", data.token);
    }
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new Error(
      "Cannot reach the Finora server. Check your connection and try again.",
    );
  } finally {
    clearTimeout(timeout);
  }
}
export async function logout() {
  await request("/auth/logout", "POST", {});
  nativeToken = null;
  if (Platform.OS !== "web")
    await SecureStore.deleteItemAsync("finora-session");
}
export function mapIdentity(s: State, from: string, to: string): State {
  const id = (v: string) => (v === from ? to : v);
  return {
    ...s,
    users: s.users.map((u) => ({ ...u, id: id(u.id) })),
    groups: s.groups.map((g) => ({ ...g, members: g.members.map(id) })),
    expenses: s.expenses.map((e) => ({
      ...e,
      paidBy: id(e.paidBy),
      splits: e.splits.map((p) => ({ ...p, userId: id(p.userId) })),
    })),
    settlements: s.settlements.map((p) => ({
      ...p,
      from: id(p.from),
      to: id(p.to),
    })),
  };
}
