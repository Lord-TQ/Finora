import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Leaf,
  LockKeyhole,
  Users,
  ArrowRight,
  LogOut,
  UserRound,
  RefreshCw,
  Plus,
  Link,
  Check,
  Trash2,
} from "lucide-react-native";
import {
  Account,
  ApiError,
  Workspace,
  initSession,
  logout,
  mapIdentity,
  request,
} from "./api";
import { State } from "./domain";
import { emptyState, removeDemoData } from "./empty";
import {
  Button,
  Card,
  Chip,
  Field,
  Row,
  Sheet,
  T,
  Theme,
  dark,
  light,
  useTheme,
} from "./ui";
import GoogleSignIn from "./GoogleSignIn";
type WorkspaceContextType = {
  user: Account;
  workspace: Workspace;
  refresh: () => Promise<void>;
  openSpaces: () => void;
  openAccount: () => void;
  saving: boolean;
};
export const WorkspaceContext = createContext<WorkspaceContextType | null>(
  null,
);
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("Account workspace unavailable.");
  return context;
}
type Commit = (next: State | ((s: State) => State)) => Promise<boolean>;
export function AccountShell({
  children,
}: {
  children: (state: State, commit: Commit, error: string) => React.ReactNode;
}) {
  const [user, setUser] = useState<Account | null>(null),
    [initializing, setInitializing] = useState(true),
    [config, setConfig] = useState(""),
    [error, setError] = useState(""),
    [workspaces, setWorkspaces] = useState<Workspace[]>([]),
    [workspace, setWorkspace] = useState<Workspace | null>(null),
    [state, setState] = useState<State>(emptyState()),
    [spaces, setSpaces] = useState(false),
    [account, setAccount] = useState(false),
    [saving, setSaving] = useState(false),
    [loading, setLoading] = useState(false),
    [legacy, setLegacy] = useState<State | null>(null);
  const latest = useRef({ state, workspace, user });
  latest.current = { state, workspace, user };
  const busy = useRef(false),
    sequence = useRef(0);
  async function initialize() {
    setInitializing(true);
    setError("");
    try {
      await initSession();
      const cfg = await request("/auth/config");
      setConfig(cfg.googleClientId);
      try {
        const me = await request("/auth/me");
        setUser(me.user);
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) throw e;
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setInitializing(false);
    }
  }
  useEffect(() => {
    initialize();
  }, []);
  async function list() {
    const data = await request("/workspaces");
    setWorkspaces(data.workspaces);
    return data.workspaces as Workspace[];
  }
  async function select(w: Workspace) {
    if (busy.current) return;
    const seq = ++sequence.current;
    setLoading(true);
    setError("");
    try {
      const data = await request(`/workspaces/${w.id}`);
      if (seq !== sequence.current) return;
      const currentUser = latest.current.user;
      if (!currentUser) return;
      const value =
        w.kind === "social"
          ? mapIdentity(data.state, currentUser.id, "me")
          : data.state;
      setState(value);
      setWorkspace(data.workspace);
      setSpaces(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!user) {
      setWorkspace(null);
      setState(emptyState());
      return;
    }
    let active = true;
    list()
      .then((rows) => {
        if (active) select(rows.find((w) => w.kind === "personal")!);
      })
      .catch((e) => setError(e.message));
    AsyncStorage.getItem("finora.v1").then((raw) => {
      if (!raw || !active) return;
      try {
        const cleaned = removeDemoData(JSON.parse(raw));
        if (
          cleaned.expenses.length ||
          cleaned.groups.length ||
          cleaned.goals.length ||
          cleaned.subscriptions.length
        )
          setLegacy(cleaned);
      } catch {}
    });
    return () => {
      active = false;
    };
  }, [user?.id]);
  async function refresh() {
    const { workspace: current, user: u } = latest.current;
    if (!current || !u || busy.current) return;
    const seq = sequence.current;
    try {
      const data = await request(`/workspaces/${current.id}`);
      if (
        busy.current ||
        seq !== sequence.current ||
        latest.current.workspace?.id !== current.id
      )
        return;
      if (data.workspace.revision !== latest.current.workspace?.revision) {
        setState(
          current.kind === "social"
            ? mapIdentity(data.state, u.id, "me")
            : data.state,
        );
        setWorkspace(data.workspace);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setUser(null);
      if (e instanceof ApiError && e.status === 404) {
        setSpaces(true);
        setWorkspace(null);
        await list();
      }
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (!workspace) return;
    const timer = setInterval(refresh, 10000);
    return () => clearInterval(timer);
  }, [workspace?.id]);
  async function commit(next: State | ((s: State) => State)): Promise<boolean> {
    const { state: previous, workspace: w, user: u } = latest.current;
    if (!w || !u || busy.current) return false;
    const changed = typeof next === "function" ? next(previous) : next;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const canonical =
        w.kind === "social" ? mapIdentity(changed, "me", u.id) : changed;
      const result = await request(`/workspaces/${w.id}`, "PUT", {
        revision: w.revision,
        state: { ...canonical, sample: false },
      });
      const updated = { ...w, revision: result.revision };
      latest.current = { state: changed, workspace: updated, user: u };
      setState(changed);
      setWorkspace(updated);
      return true;
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ApiError && e.status === 401) setUser(null);
      if (e instanceof ApiError && e.status === 409) {
        try {
          const data = await request(`/workspaces/${w.id}`);
          setState(
            w.kind === "social"
              ? mapIdentity(data.state, u.id, "me")
              : data.state,
          );
          setWorkspace(data.workspace);
        } catch {}
      }
      return false;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  async function signout() {
    if (busy.current) return;
    try {
      await logout();
      sequence.current++;
      setUser(null);
      setAccount(false);
      setSpaces(false);
      setLegacy(null);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (initializing)
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 18,
        }}
      >
        <Leaf size={42} color={light.green} />
        <ActivityIndicator color={light.green} />
        <T muted>Connecting to your Finora account…</T>
      </View>
    );
  if (!user)
    return (
      <SignIn
        clientId={config}
        error={error}
        onRetry={initialize}
        onSuccess={(u) => {
          setError("");
          setUser(u);
        }}
      />
    );
  const theme = state.dark ? dark : light;
  return (
    <Theme.Provider value={theme}>
      <View style={{ flex: 1, backgroundColor: theme.bg }}>
        <Row
          style={{
            paddingHorizontal: 18,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderColor: theme.border,
            backgroundColor: theme.card,
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <Chip
            label="Personal"
            selected={workspace?.kind === "personal" && !spaces}
            onPress={() => {
              const w = workspaces.find((w) => w.kind === "personal");
              if (w) select(w);
            }}
          />
          <Chip
            label="Social"
            selected={workspace?.kind === "social" || spaces}
            onPress={() => {
              if (!busy.current) {
                setSpaces(true);
                list().catch((e) => setError(e.message));
              }
            }}
          />
          <Row style={{ flex: 1, minWidth: 120, gap: 5 }}>
            {workspace?.kind === "social" ? (
              <Users size={13} color={theme.green} />
            ) : (
              <LockKeyhole size={13} color={theme.green} />
            )}
            <T muted style={{ fontSize: 11 }}>
              {saving
                ? "Saving…"
                : loading
                  ? "Loading…"
                  : workspace?.kind === "social"
                    ? workspace.name
                    : "Only you can see this"}
            </T>
          </Row>
          <Button
            title="My account"
            icon={UserRound}
            variant="ghost"
            small
            onPress={() => setAccount(true)}
          />
        </Row>
        {loading ? (
          <View
            style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
          >
            <ActivityIndicator color={theme.green} />
          </View>
        ) : spaces || !workspace ? (
          <Spaces
            user={user}
            workspaces={workspaces}
            error={error}
            onSelect={select}
            onRefresh={list}
            onError={setError}
          />
        ) : (
          <WorkspaceContext.Provider
            value={{
              user,
              workspace,
              refresh,
              openSpaces: () => setSpaces(true),
              openAccount: () => setAccount(true),
              saving,
            }}
          >
            <View
              key={workspace.id}
              style={{ flex: 1 }}
              pointerEvents={saving ? "none" : "auto"}
            >
              {children(state, commit, error)}
            </View>
          </WorkspaceContext.Provider>
        )}
        {account && (
          <AccountPanel
            user={user}
            onClose={() => setAccount(false)}
            onLogout={signout}
            onUpdate={(u) => {
              setUser(u);
              setState((s) => ({
                ...s,
                profile: { name: u.name, email: u.email },
              }));
            }}
          />
        )}
        {legacy && workspace?.kind === "personal" && !spaces && (
          <Sheet
            title="Bring your earlier records with you?"
            subtitle="Sample values have been removed."
            onClose={() => setLegacy(null)}
          >
            <T style={{ lineHeight: 22 }}>
              Your earlier device-only records are still stored on this device.
              Import them into this private account only if they belong to you.
              This replaces this account’s current personal ledger.
            </T>
            <T muted>
              {legacy.expenses.length} transactions · {legacy.groups.length}{" "}
              groups · {legacy.goals.length} savings records
            </T>
            <Button
              title="Import my earlier records"
              onPress={async () => {
                if (
                  await commit({
                    ...legacy,
                    profile: { name: user.name, email: user.email },
                  })
                ) {
                  await AsyncStorage.removeItem("finora.v1");
                  setLegacy(null);
                }
              }}
            />
            <Button
              title="Keep separate for now"
              variant="secondary"
              onPress={() => setLegacy(null)}
            />
          </Sheet>
        )}
      </View>
    </Theme.Provider>
  );
}
function SignIn({
  clientId,
  onSuccess,
  error: initialError,
  onRetry,
}: {
  clientId: string;
  onSuccess: (u: Account) => void;
  error: string;
  onRetry: () => void;
}) {
  const c = useTheme(),
    { width } = useWindowDimensions(),
    [register, setRegister] = useState(false),
    [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const data = await request(
        `/auth/${register ? "register" : "login"}`,
        "POST",
        { name, email: email.trim(), password },
      );
      onSuccess(data.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        padding: width > 850 ? 60 : 22,
        backgroundColor: c.bg,
      }}
    >
      <Row
        style={{
          alignSelf: "center",
          maxWidth: 1080,
          width: "100%",
          gap: 70,
          alignItems: "stretch",
        }}
      >
        {width > 850 && (
          <View style={{ flex: 1, justifyContent: "center", gap: 30 }}>
            <Row>
              <View
                style={{
                  backgroundColor: c.green,
                  padding: 12,
                  borderRadius: 16,
                }}
              >
                <Leaf size={30} color="#fff" />
              </View>
              <T
                style={{ fontSize: 35, fontWeight: "700", letterSpacing: -1.5 }}
              >
                finora.
              </T>
            </Row>
            <T
              style={{
                fontSize: 47,
                lineHeight: 55,
                fontWeight: "600",
                letterSpacing: -2,
              }}
            >
              Your money.{"\n"}Your people.{"\n"}Your peace of mind.
            </T>
            <T muted style={{ fontSize: 16, lineHeight: 26 }}>
              Keep your personal records private. Share a space when it’s time
              to split with friends.
            </T>
            <Row>
              <LockKeyhole size={20} color={c.green} />
              <T muted>Private by default. Shared by invitation.</T>
            </Row>
          </View>
        )}
        <Card
          style={{
            flex: 1,
            maxWidth: 460,
            padding: width > 850 ? 35 : 24,
            gap: 22,
          }}
        >
          <View style={{ gap: 10 }}>
            <T style={{ fontSize: 28, fontWeight: "600", letterSpacing: -0.8 }}>
              {register ? "A fresh start with Finora" : "Welcome to Finora"}
            </T>
            <T muted style={{ lineHeight: 21 }}>
              {register
                ? "Create your account. Your workspace starts empty."
                : "Sign in to your money, goals, and shared spaces."}
            </T>
          </View>
          {register && (
            <Field
              label="Full name"
              value={name}
              onChangeText={setName}
              placeholder="Your name"
            />
          )}
          <Field
            label="Email address"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secure
            placeholder={register ? "At least 12 characters" : "Your password"}
          />
          {!!(error || initialError) && (
            <T
              accessibilityRole="alert"
              style={{ color: c.red, lineHeight: 21 }}
            >
              {error || initialError}
            </T>
          )}
          {!!initialError && (
            <Button
              title="Retry connection"
              variant="secondary"
              icon={RefreshCw}
              onPress={onRetry}
            />
          )}
          <Button
            title={
              busy ? "Please wait…" : register ? "Create account" : "Sign in"
            }
            disabled={busy || !email || !password || (register && !name.trim())}
            icon={ArrowRight}
            onPress={submit}
          />
          <Row style={{ justifyContent: "center" }}>
            <T muted style={{ fontSize: 12 }}>
              {register ? "Already have an account?" : "New here?"}
            </T>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setRegister(!register);
                setError("");
              }}
            >
              <T style={{ color: c.green, fontWeight: "600", fontSize: 12 }}>
                {register ? "Sign in instead" : "Create an account"}
              </T>
            </Pressable>
          </Row>
          <View style={{ height: 1, backgroundColor: c.border }} />
          <GoogleSignIn clientId={clientId} onSuccess={onSuccess} />
        </Card>
      </Row>
    </ScrollView>
  );
}
function Spaces({
  user,
  workspaces,
  onSelect,
  onRefresh,
  error,
  onError,
}: {
  user: Account;
  workspaces: Workspace[];
  onSelect: (w: Workspace) => Promise<void>;
  onRefresh: () => Promise<Workspace[]>;
  error: string;
  onError: (s: string) => void;
}) {
  const c = useTheme(),
    [name, setName] = useState(""),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false);
  async function act(path: string, body: unknown) {
    setBusy(true);
    onError("");
    try {
      const data = await request(path, "POST", body);
      await onRefresh();
      await onSelect(data.workspace);
      setName("");
      setCode("");
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollView
      contentContainerStyle={{
        padding: 25,
        gap: 24,
        maxWidth: 1100,
        width: "100%",
        alignSelf: "center",
      }}
    >
      <View style={{ gap: 10 }}>
        <T style={{ fontSize: 29, fontWeight: "600" }}>Better together.</T>
        <T muted style={{ lineHeight: 22 }}>
          Create a social space or join one with an invite code. Members can see
          and update its shared ledger. Your Personal workspace stays private.
        </T>
      </View>
      {!!error && (
        <T accessibilityRole="alert" style={{ color: c.red }}>
          {error}
        </T>
      )}
      <Row style={{ flexWrap: "wrap", alignItems: "stretch" }}>
        {workspaces
          .filter((w) => w.kind === "social")
          .map((w) => (
            <Card key={w.id} style={{ minWidth: 240, flex: 1, gap: 18 }}>
              <Users size={28} color={c.green} />
              <T style={{ fontSize: 20, fontWeight: "600" }}>{w.name}</T>
              <T muted>
                {w.isOwner ? "You own this space" : "Shared with you"}
              </T>
              <Button
                title={`Open ${w.name}`}
                onPress={() => onSelect(w)}
                variant="secondary"
              />
            </Card>
          ))}
      </Row>
      <Row style={{ flexWrap: "wrap", alignItems: "stretch", gap: 20 }}>
        <Card style={{ minWidth: 260, flex: 1, gap: 18 }}>
          <T style={{ fontSize: 18, fontWeight: "600" }}>
            Start a social space
          </T>
          <Field
            label="Space name"
            value={name}
            onChangeText={setName}
            placeholder="Our apartment, friends, family…"
          />
          <Button
            title="Create social space"
            icon={Plus}
            disabled={busy || !name.trim()}
            onPress={() => act("/workspaces", { name })}
          />
        </Card>
        <Card style={{ minWidth: 260, flex: 1, gap: 18 }}>
          <T style={{ fontSize: 18, fontWeight: "600" }}>Join your people</T>
          <Field
            label="Invitation code"
            value={code}
            onChangeText={setCode}
            placeholder="Paste the code you received"
          />
          <Button
            title="Join social space"
            icon={Link}
            disabled={busy || !code.trim()}
            onPress={() => act("/workspaces/join", { code: code.trim() })}
          />
        </Card>
      </Row>
    </ScrollView>
  );
}
function AccountPanel({
  user,
  onClose,
  onLogout,
  onUpdate,
}: {
  user: Account;
  onClose: () => void;
  onLogout: () => Promise<void>;
  onUpdate: (u: Account) => void;
}) {
  const c = useTheme(),
    [name, setName] = useState(user.name),
    [current, setCurrent] = useState(""),
    [password, setPassword] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="My account" subtitle={user.email} onClose={onClose}>
      <Field label="Your name" value={name} onChangeText={setName} />
      <T muted>
        Signed in with{" "}
        {user.provider === "google" ? "Google" : "email and password"}.
      </T>
      <Button
        title="Save profile"
        disabled={busy || !name.trim()}
        icon={Check}
        onPress={() =>
          action(async () => {
            const data = await request("/account", "PATCH", { name });
            onUpdate(data.user);
            setMessage("Profile updated.");
          })
        }
      />
      {user.provider === "password" && (
        <Card style={{ gap: 16 }}>
          <T style={{ fontWeight: "600" }}>Change password</T>
          <Field
            label="Current password"
            value={current}
            onChangeText={setCurrent}
            secure
          />
          <Field
            label="New password"
            value={password}
            onChangeText={setPassword}
            secure
            placeholder="At least 12 characters"
          />
          <Button
            title="Update password"
            disabled={busy || !current || password.length < 12}
            variant="secondary"
            onPress={() =>
              action(async () => {
                await request("/account/password", "POST", {
                  currentPassword: current,
                  newPassword: password,
                });
                setCurrent("");
                setPassword("");
                setMessage(
                  "Password changed. Other sessions have been signed out.",
                );
              })
            }
          />
        </Card>
      )}
      {!!error && (
        <T accessibilityRole="alert" style={{ color: c.red }}>
          {error}
        </T>
      )}
      {!!message && (
        <T accessibilityRole="alert" style={{ color: c.green }}>
          {message}
        </T>
      )}
      <Button
        title="Sign out"
        icon={LogOut}
        variant="secondary"
        disabled={busy}
        onPress={() => action(onLogout)}
      />
    </Sheet>
  );
}
