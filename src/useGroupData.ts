import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

export const groupError = (error: unknown) => error instanceof Error ? error.message : "Could not reach Finora. Try again.";

export function useGroupData<T>(load: () => Promise<T>, subscribe: (refresh: () => void) => () => void) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState("");
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++version.current;
    try {
      const result = await load();
      if (request === version.current) { setValue(result); setError(""); }
    } catch (reason) {
      if (request === version.current) { setValue(null); setError(groupError(reason)); }
    }
  }, [load]);

  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => void refresh(), 180);
    };
    void refresh();
    const remove = subscribe(schedule);
    const listener = AppState.addEventListener("change", state => { if (state === "active") schedule(); });
    const interval = setInterval(schedule, 30_000);
    if (Platform.OS === "web") window.addEventListener("online", schedule);
    return () => {
      version.current++;
      remove();
      listener.remove();
      clearInterval(interval);
      if (pending) clearTimeout(pending);
      if (Platform.OS === "web") window.removeEventListener("online", schedule);
    };
  }, [refresh, subscribe]);
  return { value, error, refresh };
}

export function useGroupAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const running = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function run<T>(work: () => Promise<T>, completed: (result: T) => void) {
    if (running.current) return;
    running.current = true;
    setError("");
    setBusy(true);
    try {
      const result = await work();
      if (active.current) completed(result);
    } catch (reason) {
      if (active.current) setError(groupError(reason));
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }

  return { busy, error, run, clear: () => setError("") };
}
