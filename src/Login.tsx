import React, { useState, useEffect } from "react";
import { AppState, Platform } from "react-native";
import * as Browser from "expo-web-browser";
import { createClient, Session } from "@supabase/supabase-js";
import { sha256 } from "@noble/hashes/sha2.js";
import { sessionStorage } from "./privateStorage";
import { publicSupabaseConfig } from "./supabase/publicConfig";
import { callback, username, wrap, unwrap } from "./vault";
import { identity, randomHex, relay } from "./privateLedger";
import { Card, T, SectionTitle, Button, Field } from "./ui";
const cfg = publicSupabaseConfig(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);
const web = Platform.OS === "web";
const redirect = web ? new URL("./", window.location.href).href : callback;
const db =
  (web || Platform.OS === "android") &&
  process.env.EXPO_PUBLIC_FINORA_PRIVATE === "1" &&
  cfg
    ? createClient(cfg.url, cfg.key, {
        auth: {
          storage: sessionStorage,
          storageKey: "finora-login-v1",
          flowType: "pkce",
          autoRefreshToken: false,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;
// Handle the browser return once, even if the account view isn't mounted.
let returnMessage = "";
async function webReturn() {
  if (!db || !web) return;
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const failed = url.searchParams.has("error") || url.hash.includes("error=");
  if (!code && !failed) return;
  window.history.replaceState({}, "", redirect);
  if (failed || !code) {
    returnMessage = "That link could not be used. Check your email or sign in again.";
    return;
  }
  try {
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (error) throw error;
  } catch {
    returnMessage = "Return to the Finora window where you started and sign in again. Email confirmation may already be complete.";
  }
}
const browserReturn = webReturn();
const legacy = "finora.private.v1";
const local = (uid: string) => legacy + "." + uid;
const Context = React.createContext<{
  session: Session | null;
  code?: string;
  unlock: (s: string) => void;
  ready: boolean;
}>({ session: null, ready: false, unlock: () => {} });
export const useLogin = () => React.useContext(Context);
export function LoginProvider({ children }: { children: React.ReactNode }) {
  const [session, set] = useState<Session | null>(null),
    [ready, load] = useState(false);
  useEffect(() => {
    if (!db) return;
    let mounted = true;
    if (web) void Promise.all([browserReturn, db.auth.getSession()]).then(() => { if (mounted) load(true); }).catch(() => {
      returnMessage = "Unable to open your saved login. Try signing in again.";
      if (mounted) load(true);
    });
    const { data } = db.auth.onAuthStateChange((_, s) => {
      set(s);
      if (!web) load(true);
    });
    const active = (state: string) => {
      if (state === "active") void db!.auth.startAutoRefresh();
      else void db!.auth.stopAutoRefresh();
    };
    active(AppState.currentState);
    const listener = AppState.addEventListener("change", active);
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
      listener.remove();
      void db!.auth.stopAutoRefresh();
    };
  }, []);
  return (
    <DeviceSession
      key={session?.user.id ?? "guest"}
      ready={ready}
      session={session}
    >
      {children}
    </DeviceSession>
  );
}
function DeviceSession({
  session,
  children,
  ready,
}: {
  session: Session | null;
  children: React.ReactNode;
  ready: boolean;
}) {
  const [code, unlock] = useState<string>(),
    [loaded, done] = useState(false);
  const uid = session?.user.id;
  useEffect(() => {
    if (uid)
      void Promise.resolve(sessionStorage.getItem(local(uid)))
        .then((x) => {
          if (x) unlock(x);
        })
        .catch(() => {})
        .finally(() => done(true));
  }, [uid]);
  return (
    <Context.Provider
      value={{ session, code, unlock, ready: ready && (!uid || loaded) }}
    >
      {children}
    </Context.Provider>
  );
}
async function signIn(login: string, password: string) {
  if (login.includes("@"))
    return db!.auth.signInWithPassword({ email: login.trim(), password });
  const result = await fetch(cfg!.url + "/functions/v1/finora-login", {
    method: "POST",
    headers: { apikey: cfg!.key, "Content-Type": "application/json" },
    body: JSON.stringify({ handle: username(login), password }),
  }).catch(err => {
    if (web) throw Error("Username sign-in is unavailable. Use your email and password instead.");
    throw err;
  });
  if (!result.ok) throw Error("Check your username and password.");
  const { access_token, refresh_token } = await result.json();
  return db!.auth.setSession({ access_token, refresh_token });
}
async function google() {
  const settings = await fetch(cfg!.url + "/auth/v1/settings", {
    headers: { apikey: cfg!.key },
  });
  if (!(await settings.json()).external?.google)
    throw Error("Google sign-in is awaiting setup. Use email for now.");
  if (web) {
    const { error } = await db!.auth.signInWithOAuth({
      provider: "google", options: { redirectTo: redirect },
    });
    if (error) throw error;
    return;
  }
  const verifier = randomHex(32);
  const challenge = btoa(
    String.fromCharCode(...sha256(new TextEncoder().encode(verifier))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const url =
    cfg!.url +
    "/auth/v1/authorize?provider=google&redirect_to=" +
    encodeURIComponent(callback) +
    "&code_challenge_method=s256&code_challenge=" +
    challenge;
  const result = await Browser.openAuthSessionAsync(url, callback);
  if (result.type !== "success") return;
  if (!result.url.startsWith(callback + "?"))
    throw Error("Unexpected sign-in address.");
  const code = new URL(result.url).searchParams.get("code");
  if (!code) throw Error("Google sign-in was cancelled.");
  const r = await fetch(cfg!.url + "/auth/v1/token?grant_type=pkce", {
    method: "POST",
    headers: { apikey: cfg!.key, "Content-Type": "application/json" },
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
  });
  if (!r.ok) throw Error("Google sign-in failed. Try again.");
  const { access_token, refresh_token } = await r.json();
  const { error } = await db!.auth.setSession({ access_token, refresh_token });
  if (error) throw error;
}
export function SignOut() {
  const [err, fail] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        title="Sign out"
        onPress={async () => {
          try {
            const r = await db!.auth.signOut({ scope: "local" });
            if (r.error) fail(true);
          } catch {
            fail(true);
          }
        }}
      />
      {err && <T>Could not sign out. Check your connection.</T>}
    </>
  );
}
export function Login() {
  const { session, unlock, ready } = useLogin();
  useEffect(() => { if (ready && returnMessage) { say(returnMessage); returnMessage = ""; } }, [ready]);
  const [login, input] = useState(""),
    [password, pass] = useState(""),
    [busy, wait] = useState(false),
    [message, say] = useState(returnMessage),
    [register, mode] = useState(false);
  const [existing, backup] = useState<string | null>(),
    [handle, name] = useState(""),
    [confirm, again] = useState(""),
    [old, found] = useState(false),
    [attempt, retry] = useState(0);
  const uid = session?.user.id;
  useEffect(() => {
    if (!uid || !ready) return;
    let current = true;
    async function check() {
      const { data, error } = await db!
        .from("finora_vaults")
        .select("wrapped")
        .eq("owner", uid!)
        .maybeSingle();
      if (error) throw error;
      const previous = await sessionStorage.getItem(legacy);
      if (current) {
        backup(data?.wrapped ?? null);
        found(!!previous);
      }
    }
    void check().catch(() => {
      if (current)
        say("Could not load your account. Check your connection and retry.");
    });
    return () => {
      current = false;
    };
  }, [uid, ready, attempt]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(e instanceof Error ? e.message : "Connection failed. Please retry.");
    } finally {
      wait(false);
    }
  }
  async function connect() {
    if (!password) throw Error("Enter a password.");
    if (register) {
      if (!login.includes("@")) throw Error("Enter your email address.");
      const { data, error } = await db!.auth.signUp({
        email: login.trim(),
        password,
        options: { emailRedirectTo: redirect },
      });
      if (error) throw error;
      if (!data.session) {
        say(web ? "Confirm the link in your email. Then return to this Home Screen app and sign in with your email." : "Confirm the link in your email, then sign in here.");
        mode(false);
        pass("");
      }
    } else {
      const { error } = await signIn(login, password);
      if (error) throw error;
    }
  }
  async function recover() {
    if (!uid || existing === undefined) return;
    let code: string;
    if (existing === null) {
      const user = username(handle);
      if (password !== confirm) throw Error("The passwords do not match.");
      const previous = await sessionStorage.getItem(legacy);
      if (!!previous !== old)
        throw Error("Account state changed. Please retry.");
      code = previous?.replace(/[\s-]/g, "").toLowerCase() ?? randomHex(32);
      const wrapped = await wrap(code, password, uid);
      const mail = relay(cfg!.url, cfg!.key, identity(code));
      if (!previous) await mail.register();
      await mail.read(0);
      const { error } = await db!
        .from("finora_vaults")
        .insert({ username: user, wrapped });
      if (error) {
        if (error.code === "23505")
          throw Error(
            "Username unavailable or account already set up. Try another name or reopen this page.",
          );
        throw error;
      }
    } else code = await unwrap(existing, password, uid);
    await sessionStorage.setItem(local(uid), code);
    if (
      old &&
      (await sessionStorage.getItem(legacy)) &&
      identity((await sessionStorage.getItem(legacy))!).id === identity(code).id
    )
      await sessionStorage.removeItem(legacy);
    unlock(code);
  }
  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle
        title={
          uid
            ? "Encrypted history"
            : register
              ? "Create account"
              : "Sign in to Finora"
        }
      />
      {!ready ? (
        <T>Checking account…</T>
      ) : !uid ? (
        <React.Fragment>
          <Button
            title="Continue with Google"
            variant="secondary"
            disabled={busy}
            onPress={() => run(google)}
          />
          <Field
            label={register ? "Email" : "Email or username"}
            value={login}
            onChangeText={input}
          />
          <Field label="Password" secure value={password} onChangeText={pass} />
          <Button
            title={register ? "Create account" : "Sign in"}
            disabled={busy}
            onPress={() => run(connect)}
          />
          <Button
            title={register ? "Back to sign in" : "Create account with email"}
            variant="ghost"
            disabled={busy}
            onPress={() => {
              mode(!register);
              pass("");
              say("");
            }}
          />
        </React.Fragment>
      ) : (
        <>
          <T>{session?.user.email}</T>
          {existing === undefined ? (
            <Button
              title="Retry account check"
              onPress={() => {
                say("");
                retry(attempt + 1);
              }}
            />
          ) : (
            <>
              {existing === null ? (
                <>
                  <Field
                    label="Choose your username"
                    value={handle}
                    onChangeText={name}
                  />
                  {old && (
                    <T>
                      This links the existing private history on this phone to
                      the account above. Continue only if both are yours.
                    </T>
                  )}
                  <T>
                    Choose a separate recovery password of at least 12
                    characters. You’ll need it on a new phone or after
                    reinstalling. An email reset cannot restore encrypted
                    history.
                  </T>
                </>
              ) : (
                <T>
                  Unlock your shared history on this phone. Your recovery
                  password stays on this device during decryption.
                </T>
              )}
              <Field
                label="Recovery password"
                secure
                value={password}
                onChangeText={pass}
              />
              {existing === null && (
                <Field
                  label="Repeat recovery password"
                  secure
                  value={confirm}
                  onChangeText={again}
                />
              )}
              <Button
                title={
                  busy
                    ? "Working…"
                    : existing
                      ? "Unlock history"
                      : old
                        ? "Link my private history"
                        : "Finish setup"
                }
                disabled={busy}
                onPress={() => run(recover)}
              />
            </>
          )}
          {!busy && <SignOut />}
        </>
      )}
      {!!message && <T>{message}</T>}
    </Card>
  );
}

export async function directory(
  params: { handle: string } | { credential: string; pubkey: string },
) {
  if (!db) throw Error("Sign in to search.");
  const { data, error } = await db.rpc("finora_directory", params);
  if (error) throw Error("Directory unavailable. Try syncing again.");
  return data as { name: string; id: string } | null;
}
