import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Share, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { WorkspaceContext } from "./AccountShell";
import { State, processRenewals } from "./domain";
import { emptyState, removeDemoData } from "./empty";
import { validateState } from "../server/validation";
import { Button, Field, Sheet, T, Theme, dark, light, useTheme } from "./ui";

const STORAGE_KEY = "finora.device.v2";
type Commit = (next: State | ((s: State) => State)) => Promise<boolean>;

function personalState(input: unknown): State {
  const state = validateState(input);
  if (!state.users.some((person) => person.id === "me" && !person.archived))
    throw new Error("This backup does not contain a personal profile.");
  return state;
}

export function LocalShell({ children }: {
  children: (state: State, commit: Commit, error: string) => React.ReactNode;
}) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState(false);
  const [loading, setLoading] = useState(true);
  const current = useRef<State | null>(null);
  const busy = useRef(false);

  async function initialize() {
    setLoading(true);
    setError("");
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY);
      const legacy = stored === null ? await AsyncStorage.getItem("finora.v1") : null;
      const original = stored !== null ? personalState(JSON.parse(stored))
        : legacy !== null ? personalState(removeDemoData(JSON.parse(legacy)))
        : emptyState();
      const next = processRenewals(original);
      if (JSON.stringify(next) !== stored)
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      current.current = next;
      setState(next);
    } catch {
      setError("Finora could not open your saved records. Retry before making any changes.");
    } finally {
      setLoading(false);
    }
  }

  async function commit(next: State | ((s: State) => State)): Promise<boolean> {
    if (!current.current || busy.current) return false;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const changed = personalState({ ...(typeof next === "function" ? next(current.current) : next), sample: false });
      const renewed = processRenewals(changed);
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(renewed));
      current.current = renewed;
      setState(renewed);
      return true;
    } catch (e) {
      setError(`Could not save changes. ${(e as Error).message}`);
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function refresh() {
    if (!current.current || busy.current) return;
    const next = processRenewals(current.current);
    if (JSON.stringify(next) !== JSON.stringify(current.current)) await commit(next);
  }

  useEffect(() => {
    void initialize();
    const listener = AppState.addEventListener("change", (status) => {
      if (status === "active") void refresh();
    });
    const timer = setInterval(() => void refresh(), 60_000);
    return () => { listener.remove(); clearInterval(timer); };
  }, []);

  if (!state) return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 16 }}>
      {loading ? <ActivityIndicator color={light.green} /> : <>
        <T>{error}</T>
        <Button title="Retry" onPress={initialize} />
      </>}
    </View>
  );

  const theme = state.dark ? dark : light;
  return (
    <Theme.Provider value={theme}>
      <WorkspaceContext.Provider value={{
        user: { id: "me", ...state.profile, provider: "password" },
        workspace: { id: "device", name: "Personal", kind: "personal", ownerId: "me", isOwner: true, revision: 0 },
        refresh, openSpaces: () => {}, openAccount: () => setProfile(true), saving,
      }}>
        <View style={{ flex: 1, backgroundColor: theme.bg }} pointerEvents={saving ? "none" : "auto"}>
          {children(state, commit, error)}
        </View>
        {profile && <DeviceProfile state={state} commit={commit} saving={saving} error={error} onClose={() => setProfile(false)} />}
      </WorkspaceContext.Provider>
    </Theme.Provider>
  );
}

function DeviceProfile({ state, commit, saving, error, onClose }: {
  state: State; commit: Commit; saving: boolean; error: string; onClose: () => void;
}) {
  const theme = useTheme();
  const [name, setName] = useState(state.profile.name);
  const [email, setEmail] = useState(state.profile.email);
  const [backup, setBackup] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState("");

  async function restore() {
    setMessage("");
    try {
      const next = personalState(JSON.parse(backup));
      if (await commit(next)) onClose();
    } catch {
      setMessage("This is not a valid Finora personal backup. Your current records are safe.");
    }
  }

  async function exportBackup() {
    const json = JSON.stringify(state);
    try {
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "finora-backup.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else await Share.share({ title: "Finora personal backup", message: json });
    } catch {
      setMessage("Could not share your backup. Try again.");
    }
  }

  return <Sheet title="Your device profile" subtitle="Records are saved on this device." onClose={onClose}>
    <Field label="Name" value={name} onChangeText={setName} />
    <Field label="Email (optional)" value={email} onChangeText={setEmail} />
    <Button title="Save profile" disabled={saving || !name.trim() || name.length > 100 || email.length > 254} onPress={async () => {
      if (await commit((s) => ({ ...s, profile: { name: name.trim(), email: email.trim() } }))) onClose();
    }} />
    <T muted>Finora uses your phone's screen lock for privacy. Keep a backup before uninstalling or clearing app data.</T>
    <Button title="Share full backup" variant="secondary" disabled={saving} onPress={exportBackup} />
    <Button title="Restore a backup" variant="secondary" disabled={saving} onPress={() => setRestoring(!restoring)} />
    {restoring && <>
      <T>Paste your Finora backup JSON. Restoring replaces the entire current ledger.</T>
      <TextInput accessibilityLabel="Backup JSON" multiline value={backup} onChangeText={setBackup} autoCapitalize="none" autoCorrect={false} style={{ minHeight: 100, maxHeight: 200, padding: 12, color: theme.ink, borderWidth: 1, borderColor: theme.border, borderRadius: 10 }} />
      <Button title="Replace records with backup" disabled={saving || !backup.trim()} onPress={restore} />
    </>}
    {!!(message || error) && <T>{message || error}</T>}
  </Sheet>;
}
