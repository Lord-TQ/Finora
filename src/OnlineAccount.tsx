import React, { useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { Button, Card, Field, SectionTitle, Sheet, T } from "./ui";
import { createAccountService, OnlineProfile } from "./supabase/accounts";
import { getSupabaseClient, onlineAccountConfigured } from "./supabase/client";

type AccountService = ReturnType<typeof createAccountService>;
type Mode = "login" | "register" | "verify" | "forgot" | "recovery" | "reset";
const titles: Record<Mode, string> = {
  login: "Sign in",
  register: "Create account",
  verify: "Verify email",
  forgot: "Recover account",
  recovery: "Verify reset code",
  reset: "Set new password",
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "Finora could not complete your request. Try again.";
}

export function OnlineAccount() {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle title="Online account" />
      <T muted>Your personal ledger stays on this device. Sign in to set up a separate online profile.</T>
      {onlineAccountConfigured
        ? <Button title="Manage online account" variant="secondary" onPress={() => setOpen(true)} />
        : <T muted>Online accounts are unavailable in this build.</T>}
      {open && <AccountSheet onClose={() => setOpen(false)} />}
    </Card>
  );
}

function AccountSheet({ onClose }: { onClose: () => void }) {
  const client = getSupabaseClient()!;
  const service = useMemo(() => createAccountService(client), [client]);
  const [session, setSession] = useState<Session | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(false);

  useEffect(() => {
    let mounted = true;
    let changed = false;
    const unsubscribe = service.onSessionChange(next => {
      changed = true;
      if (mounted) setSession(next);
    });
    void service.restoreSession().then(restored => {
      if (!mounted) return;
      if (!changed) setSession(restored);
      setRestoreFailed(false);
    }).catch(reason => {
      if (!mounted) return;
      setRestoreFailed(true);
      setError(message(reason));
    }).finally(() => {
      if (mounted) setRestoring(false);
    });

    const applyState = (state: string) => {
      if (state === "active") void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    };
    const listener = Platform.OS === "web" ? undefined : AppState.addEventListener("change", applyState);
    if (Platform.OS !== "web") applyState(AppState.currentState);
    return () => {
      mounted = false;
      unsubscribe();
      listener?.remove();
      if (Platform.OS !== "web") void client.auth.stopAutoRefresh();
    };
  }, [client, service, restoreAttempt]);

  function choose(next: Mode, info = "") {
    setMode(next);
    setPassword("");
    setCode("");
    setError("");
    setNotice(info);
  }

  async function run(action: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(message(reason));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  function submit() {
    void run(async () => {
      const address = email.trim().toLowerCase();
      if (mode !== "reset" && !address) throw new Error("Enter your email address.");
      switch (mode) {
        case "login":
          try {
            setSession(await service.signIn(address, password));
            setPassword("");
          } catch (reason) {
            if (typeof reason === "object" && reason && "code" in reason && reason.code === "email_not_confirmed") {
              choose("verify", "Enter your verification code or request a new one.");
            } else throw reason;
          }
          break;
        case "register": {
          if (password.length < 8) throw new Error("Use at least eight characters.");
          const registered = await service.register(address, password);
          setSession(registered);
          choose(registered ? "login" : "verify", registered ? "" : "Enter the code sent to your email.");
          break;
        }
        case "verify":
          setSession(await service.verifyCode(address, code.trim(), "email"));
          choose("login");
          break;
        case "forgot":
          await service.requestPasswordReset(address);
          choose("recovery", "If the email is registered, you’ll receive a code.");
          break;
        case "recovery":
          setSession(await service.verifyCode(address, code.trim(), "recovery"));
          choose("reset");
          break;
        case "reset":
          if (!session) throw new Error("Your recovery session expired. Request a new code.");
          if (password.length < 8) throw new Error("Use at least eight characters.");
          await service.updatePassword(password);
          choose("login", "Password updated.");
          break;
      }
    });
  }

  function signOut() {
    void run(async () => {
      await service.signOut();
      setSession(null);
      setEmail("");
      choose("login");
    });
  }

  const editingRecovery = mode === "reset" || (mode === "recovery" && busy);
  const authenticated = session && !editingRecovery && !restoring && !restoreFailed;
  return (
    <Sheet title={authenticated ? "Online profile" : "Online account"}
      onClose={() => { if (!busy && mode !== "reset") onClose(); }}>
      {restoring ? <T muted>Restoring your session…</T>
        : restoreFailed ? (
          <>
            <T accessibilityRole="alert">{error}</T>
            <Button title="Retry session restoration" onPress={() => {
              setRestoring(true);
              setError("");
              setRestoreAttempt(previous => previous + 1);
            }} />
          </>
        ) : authenticated ? (
          <>
            <T muted>{session.user.email}</T>
            {notice && <T>{notice}</T>}
            <OnlineProfileForm key={session.user.id} userId={session.user.id} service={service} />
            <Button title="Sign out" disabled={busy} variant="secondary" onPress={signOut} />
            {!!error && <T accessibilityRole="alert">{error}</T>}
          </>
        ) : (
          <>
            {mode !== "reset" && <Field label="Email address" value={email} onChangeText={setEmail} />}
            {(mode === "login" || mode === "register" || mode === "reset") &&
              <Field label={mode === "reset" ? "New password" : "Password"} value={password} onChangeText={setPassword} secure />}
            {(mode === "verify" || mode === "recovery") &&
              <Field label="Email code" value={code} onChangeText={setCode} numeric />}
            {!!notice && <T>{notice}</T>}
            {!!error && <T accessibilityRole="alert">{error}</T>}
            <Button title={busy ? "Please wait…" : titles[mode]} disabled={busy} onPress={submit} />
            {mode === "login" && <>
              <Button title="Create an account" variant="secondary" disabled={busy} onPress={() => choose("register")} />
              <Button title="Forgot password?" variant="ghost" disabled={busy} onPress={() => choose("forgot")} />
            </>}
            {mode === "verify" && <Button title="Resend verification code" variant="secondary" disabled={busy}
              onPress={() => void run(async () => {
                await service.sendVerificationCode(email.trim().toLowerCase());
                setNotice("A verification code was sent.");
              })} />}
            {mode === "reset"
              ? <Button title="Cancel and sign out" variant="ghost" disabled={busy} onPress={signOut} />
              : mode !== "login" && <Button title="Back to sign in" variant="ghost" disabled={busy} onPress={() => choose("login")} />}
          </>
        )}
    </Sheet>
  );
}

function OnlineProfileForm({ service, userId }: { service: AccountService; userId: string }) {
  const [profile, setProfile] = useState<OnlineProfile | null>(null);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function applyProfile(next: OnlineProfile | null) {
    setProfile(next);
    setUsername(next?.username ?? "");
    setDisplayName(next?.display_name ?? "");
  }

  useEffect(() => {
    let mounted = true;
    void service.readProfile(userId).then(next => {
      if (!mounted) return;
      applyProfile(next);
      setLoadFailed(false);
    }).catch(reason => {
      if (!mounted) return;
      setLoadFailed(true);
      setError(message(reason));
    }).finally(() => {
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, [service, userId, reload]);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      applyProfile(await service.saveProfile(userId, displayName, username, !!profile));
      setNotice("Online profile saved.");
    } catch (reason) {
      setError(message(reason));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <T muted>Loading online profile…</T>;
  if (loadFailed) return (
    <>
      <T accessibilityRole="alert">{error}</T>
      <Button title="Retry profile" variant="secondary" onPress={() => {
        setLoading(true);
        setError("");
        setReload(previous => previous + 1);
      }} />
    </>
  );
  return (
    <>
      {profile ? <T selectable>Finora ID {profile.finora_id}</T> : <T>Set up your online profile.</T>}
      <Field label="Display name" value={displayName} onChangeText={setDisplayName} />
      <Field label="Username" value={username} onChangeText={setUsername} />
      {!!notice && <T>{notice}</T>}
      {!!error && <T accessibilityRole="alert">{error}</T>}
      <Button
        title={saving ? "Saving…" : "Save online profile"}
        disabled={saving || (profile?.username === username && profile?.display_name === displayName)}
        onPress={() => void save()}
      />
    </>
  );
}
