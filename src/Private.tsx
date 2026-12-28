import React, { useContext, useEffect, useRef, useState } from "react";
import { AppState, View, Share, Linking, TextInput } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Button,
  Field,
  Chip,
  Row,
  Card,
  Sheet,
  T,
  SectionTitle,
  useTheme,
} from "./ui";
import {
  invitation,
  identity,
  Device,
  Action,
  RecordItem,
  ledger,
  Room,
  summarize,
  randomHex,
  seal,
  relay,
  openPacket,
  split,
  validatePeer,
} from "./privateLedger";
import { money, parseMoney, today } from "./domain";
import { normalizeUpiAddress, upiPaymentUrl } from "./upi";
import { publicSupabaseConfig } from "./supabase/publicConfig";
const config = publicSupabaseConfig(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);
const storage = "finora.private.v1";
const options = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const api = (d: Device) => {
  if (!config) throw Error("This build has no private relay.");
  return relay(config.url, config.key, d);
};
function usePrivate() {
  const [device, set] = useState<Device>();
  const [ready, load] = useState(false),
    [busy, wait] = useState(false),
    [status, message] = useState("");
  const [entries, display] = useState<RecordItem[]>([]);
  const displayed = useRef(0);
  const lock = useRef(false),
    cursor = useRef(0),
    history = useRef<RecordItem[]>([]);
  const [issue, warn] = useState(false);
  const [pendingFailure, failed] = useState(false);
  useEffect(() => {
    SecureStore.getItemAsync(storage, options)
      .then((code) => {
        if (code) set(identity(code));
        load(true);
      })
      .catch(() =>
        message(
          "Cannot open device key. Unlock your phone and restart Finora.",
        ),
      );
  }, []);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return false;
    lock.current = true;
    wait(true);
    try {
      await fn();
      return true;
    } catch {
      message(
        "Connection failed. Check your internet, invite or recovery code and retry.",
      );
      return false;
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  async function start(code: string, create: boolean) {
    return run(async () => {
      const d = identity(code);
      if (create) await api(d).register();
      await api(d).read(0);
      await SecureStore.setItemAsync(storage, code, options);
      set(d);
      message("Connected");
    });
  }
  async function sync(d: Device) {
    const mail = api(d),
      pending = storage + "." + d.id;
    const saved = await AsyncStorage.getItem(pending);
    if (saved) {
      try {
        await mail.send(JSON.parse(saved));
      } catch {
        failed(true);
        throw Error("Delivery failed");
      }
      await AsyncStorage.removeItem(pending);
      failed(false);
    }
    let changed = false;
    for (;;) {
      const page = await mail.read(cursor.current);
      for (const p of page) {
        try {
          history.current.push(openPacket(d, p));
          changed = true;
        } catch {
          warn(true);
        }
        cursor.current = p.seq;
      }
      if (page.length < 100) break;
    }
    if (changed || history.current.length !== displayed.current) {
      displayed.current = history.current.length;
      display([...history.current]);
    }
    message("Synced");
  }
  const refresh = () =>
    run(async () => {
      if (device) await sync(device);
    });
  useEffect(() => {
    if (!device) return;
    void refresh();
    const t = setInterval(() => {
      if (AppState.currentState === "active") void refresh();
    }, 30000);
    const listener = AppState.addEventListener("change", (s) => {
      if (s === "active") void refresh();
    });
    return () => {
      clearInterval(t);
      listener.remove();
    };
  }, [device]);
  async function send(data: Action, peers: string[]) {
    if (!device) return false;
    let queued = false;
    await run(async () => {
      const key = storage + "." + device.id;
      if (await AsyncStorage.getItem(key)) {
        await sync(device);
        message("Previous change synced. Review and submit this one again.");
        return;
      }
      await AsyncStorage.setItem(
        key,
        JSON.stringify(seal(device, peers, data)),
      );
      queued = true;
      try {
        await sync(device);
      } catch {
        message(
          "Saved encrypted on this phone. Waiting for delivery. Tap Sync to retry.",
        );
      }
    });
    return queued;
  }
  const me = device?.id ?? "";
  const state = React.useMemo(() => ledger(me, entries), [me, entries]);
  return {
    ready,
    busy,
    device,
    me,
    start,
    status,
    issue,
    pendingFailure,
    discard: () =>
      run(async () => {
        if (device) {
          await AsyncStorage.removeItem(storage + "." + device.id);
          failed(false);
          await sync(device);
        }
      }),
    refresh,
    send,
    ...state,
  };
}
const Context = React.createContext<ReturnType<typeof usePrivate> | null>(null);
const useMail = () => useContext(Context)!;
export function PrivateProvider({ children }: { children: React.ReactNode }) {
  return <Context.Provider value={usePrivate()}>{children}</Context.Provider>;
}
function Status() {
  const [confirm, ask] = useState(false);
  const m = useMail();
  return (
    <>
      <Row>
        <T muted style={{ flex: 1 }}>
          {m.busy ? "Connecting…" : m.status}
        </T>
        {!!m.me && (
          <Button title="Sync" small disabled={m.busy} onPress={m.refresh} />
        )}
      </Row>
      {m.pendingFailure && (
        <>
          <T>
            One encrypted change is waiting. Retry before discarding. A
            delivered copy cannot be recalled.
          </T>
          <Button
            small
            disabled={m.busy}
            variant="ghost"
            title={
              confirm ? "Confirm discard pending copy" : "Discard pending copy"
            }
            onPress={() => {
              if (confirm) {
                ask(false);
                void m.discard();
              } else ask(true);
            }}
          />
        </>
      )}
      {m.issue && <T>Some messages failed verification and were ignored.</T>}
      {!!m.hidden && (
        <T muted>
          Messages from unverified contacts are hidden. Exchange invites with
          everyone in a group to view it.
        </T>
      )}
    </>
  );
}
function Setup() {
  const m = useMail(),
    theme = useTheme();
  const [code, change] = useState(""),
    [mode, setMode] = useState(""),
    [error, fail] = useState("");
  useEffect(() => {
    const listener = AppState.addEventListener("change", (s) => {
      if (s !== "active") {
        change("");
        setMode("");
      }
    });
    return () => listener.remove();
  }, []);
  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle title="Private online account" />
      <T>
        No email or public username. Only people with your invite can find you.
        Keep your recovery code private.
      </T>
      <Status />
      {m.ready && !mode && (
        <>
          <Button
            title="Create private account"
            onPress={() => {
              change(randomHex(32));
              setMode("new");
            }}
          />
          <Button
            title="Recover account"
            variant="secondary"
            onPress={() => setMode("restore")}
          />
        </>
      )}
      {mode === "new" && (
        <>
          <T>
            Write down all 16 groups now. Anyone with this code can read your
            shared history. There is no password reset. Your personal ledger
            needs its own backup.
          </T>
          <T style={{ fontFamily: "monospace", fontSize: 18 }}>
            {code.match(/.{4}/g)?.join(" ")}
          </T>
          <Button
            title="I saved my code · Connect"
            disabled={m.busy}
            onPress={() => m.start(code, true)}
          />
        </>
      )}
      {mode === "restore" && (
        <>
          <TextInput
            accessibilityLabel="Private recovery code"
            style={{
              color: theme.ink,
              padding: 12,
              borderWidth: 1,
              borderColor: theme.border,
            }}
            autoCorrect={false}
            autoCapitalize="none"
            autoComplete="off"
            secureTextEntry
            placeholder="Recovery code"
            value={code}
            onChangeText={change}
          />
          <Button
            title="Restore shared history"
            disabled={m.busy}
            onPress={() => {
              try {
                identity(code);
                fail("");
                void m.start(code, false);
              } catch {
                fail("Enter the full 64-character code.");
              }
            }}
          />
        </>
      )}
      {!!error && <T>{error}</T>}
      {!!mode && (
        <Button
          title="Cancel"
          disabled={m.busy}
          variant="ghost"
          onPress={() => {
            change("");
            setMode("");
            fail("");
          }}
        />
      )}
    </Card>
  );
}
export function PrivateAccount() {
  const m = useMail();
  if (!m.device) return <Setup />;
  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle title="Private online account" />
      <T>Connected · {m.me.slice(0, 12)}</T>
      <T muted>
        Open Friends to exchange private invites. Keep your recovery code safe.
        Local backups do not include it.
      </T>
      <Status />
    </Card>
  );
}
type Source = { title: string; amount: number; spent_on: string };
export function PrivatePanel({
  kind = "direct",
  source,
}: {
  kind?: Room["kind"] | "all" | "inbox";
  source?: Source;
}) {
  const m = useMail(),
    [invite, paste] = useState(""),
    [name, label] = useState(""),
    [selected, select] = useState<string[]>([]),
    [key, show] = useState(""),
    [err, error] = useState("");
  if (!m.device)
    return kind === "direct" ? (
      <Setup />
    ) : (
      <T muted>Open Friends to set up encrypted sharing.</T>
    );
  const room = m.rooms.find((r) => r.key === key);
  const group = kind === "group" || kind === "trip";
  const list = m.rooms.filter(
    (r) => kind === "all" || kind === "inbox" || r.kind === kind,
  );
  const mine = invitation(m.me);
  return (
    <Card style={{ gap: 12 }}>
      <SectionTitle
        title={
          kind === "direct"
            ? "Private friends"
            : group
              ? "Encrypted " + kind + "s"
              : kind === "inbox"
                ? "Shared activity"
                : "Encrypted expenses"
        }
      />
      <Status />
      {kind === "direct" && (
        <>
          <T>
            Exchange invites privately. Both people must add each other. Compare
            the first and last 12 characters by voice before sharing money
            details.
          </T>
          <T selectable style={{ fontFamily: "monospace" }}>
            {mine}
          </T>
          <Button
            title="Share my invite"
            variant="secondary"
            onPress={() =>
              void Share.share({ message: mine }).catch(() =>
                error("Select the invite above to copy it."),
              )
            }
          />
          <Field label="Friend’s invite" value={invite} onChangeText={paste} />
        </>
      )}
      {(group || kind === "direct") && (
        <>
          <Field
            label={
              group ? "New " + kind + " name" : "Private nickname for friend"
            }
            value={name}
            onChangeText={label}
          />
          {group && (
            <>
              <T muted>
                Everyone must exchange invites first. Membership is fixed.
                Create a new space to change who sees future entries.
              </T>
              <Row style={{ flexWrap: "wrap" }}>
                {[...m.contacts].map(([id, n]) => (
                  <Chip
                    key={id}
                    label={n}
                    selected={selected.includes(id)}
                    onPress={() =>
                      select(
                        selected.includes(id)
                          ? selected.filter((x) => x !== id)
                          : [...selected, id],
                      )
                    }
                  />
                ))}
              </Row>
            </>
          )}
          <Button
            title={group ? "Create encrypted " + kind : "Add verified friend"}
            disabled={m.busy}
            onPress={async () => {
              error("");
              const n = name.trim();
              if (!n || n.length > 60)
                return error("Choose a name up to 60 characters.");
              if (group) {
                if (!selected.length || selected.length > 15)
                  return error(
                    "Choose 1 to 15 friends. Add them under Friends first.",
                  );
                if (
                  await m.send(
                    { kind, name: n, members: [m.me, ...selected] },
                    selected,
                  )
                ) {
                  select([]);
                  label("");
                }
              } else {
                const peer = invite.trim().split("-")[1] ?? "";
                try {
                  validatePeer(m.device!, peer);
                  if (peer === m.me || invitation(peer) !== invite.trim())
                    throw Error();
                } catch {
                  return error("Paste a valid invite from another person.");
                }
                if ([...m.contacts].some(([id, x]) => id !== peer && x === n))
                  return error("Choose a different nickname.");
                if (await m.send({ kind: "contact", peer, name: n }, [])) {
                  paste("");
                  label("");
                }
              }
            }}
          />
        </>
      )}
      {!!err && <T>{err}</T>}
      {!list.length && (
        <T muted>No shared spaces yet. Add a friend to begin.</T>
      )}
      {list.map((r) => (
        <Button
          key={r.key}
          variant="secondary"
          title={r.name + " · " + r.items.length + " updates"}
          onPress={() => show(r.key)}
        />
      ))}
      {!!room && (
        <Sheet title={room.name} onClose={() => show("")}>
          <RoomView room={room} source={source} close={() => show("")} />
        </Sheet>
      )}
    </Card>
  );
}
function RoomView({
  room,
  source,
  close,
}: {
  room: Room;
  source?: Source;
  close: () => void;
}) {
  const m = useMail(),
    [title, setTitle] = useState(source?.title ?? ""),
    [value, setValue] = useState(
      source ? (source.amount / 100).toFixed(2) : "",
    ),
    [custom, setCustom] = useState(false),
    [amounts, setAmounts] = useState<Record<string, string>>({}),
    [err, error] = useState(""),
    [upi, address] = useState(""),
    [verified, verify] = useState("");
  const { members, key } = room;
  const name = (id: string) =>
    id === m.me ? "You" : (m.contacts.get(id) ?? "Unknown");
  const { debts, resolved } = summarize(room);
  const [action, choose] = useState<{
    kind: "paid" | "request";
    to: string;
    max: number;
  }>();
  const [pay, setPay] = useState("");
  async function post(d: Action) {
    error("");
    if (await m.send(d, members)) {
      setTitle("");
      setValue("");
      setAmounts({});
      choose(undefined);
      address("");
      if (source) close();
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <Status />
      <T>Visible to {members.map(name).join(", ")}</T>
      <SectionTitle title="Balances" />
      {!debts.length && <T muted>All settled</T>}
      {debts.map((x) => {
        const paid = x.from === m.me,
          request = x.to === m.me;
        return (
          <View key={x.from + x.to} style={{ gap: 6 }}>
            <T>
              {name(x.from)} → {name(x.to)} · {money(x.amount, true)}
            </T>
            {(paid || request) && (
              <Button
                small
                variant="secondary"
                title={paid ? "Report payment" : "Request payment"}
                onPress={() => {
                  choose({
                    kind: paid ? "paid" : "request",
                    to: paid ? x.to : x.from,
                    max: x.amount,
                  });
                  setPay((x.amount / 100).toFixed(2));
                }}
              />
            )}
          </View>
        );
      })}
      {action && (
        <>
          <Field
            label={
              (action.kind === "paid" ? "Paid to " : "Request from ") +
              name(action.to)
            }
            numeric
            value={pay}
            onChangeText={setPay}
          />
          {action.kind === "request" && (
            <Field
              label="UPI ID (optional, visible to this space)"
              value={upi}
              onChangeText={address}
            />
          )}
          <Button
            title={
              action.kind === "paid" ? "I sent this payment" : "Send request"
            }
            disabled={m.busy}
            onPress={() => {
              try {
                const amount = parseMoney(pay);
                if (amount > action.max) throw Error("Amount exceeds balance.");
                void post({
                  kind: action.kind,
                  to: action.to,
                  amount,
                  room: key,
                  upi:
                    action.kind === "request" && upi
                      ? normalizeUpiAddress(upi)
                      : undefined,
                });
              } catch (e) {
                error((e as Error).message);
              }
            }}
          />
          <Button
            title="Cancel"
            variant="ghost"
            onPress={() => choose(undefined)}
          />
        </>
      )}
      {!!err && <T>{err}</T>}
      <SectionTitle title="Expense you paid" />
      <Field label="Title" value={title} onChangeText={setTitle} />
      <Field
        label="Amount in rupees"
        numeric
        value={value}
        onChangeText={setValue}
      />
      <Row>
        <Chip
          label="Equal"
          selected={!custom}
          onPress={() => setCustom(false)}
        />
        <Chip label="Exact" selected={custom} onPress={() => setCustom(true)} />
      </Row>
      {custom &&
        members.map((id) => (
          <Field
            key={id}
            label={name(id)}
            numeric
            value={amounts[id] ?? ""}
            onChangeText={(x) => setAmounts({ ...amounts, [id]: x })}
          />
        ))}
      <Button
        title="Encrypt and share expense"
        disabled={m.busy}
        onPress={() => {
          try {
            const amount = parseMoney(value);
            if (!title.trim() || title.trim().length > 100)
              throw Error("Choose a title up to 100 characters.");
            const shares = split(
              amount,
              members,
              custom
                ? members.map((id) =>
                    amounts[id] === "0" ? 0 : parseMoney(amounts[id] ?? ""),
                  )
                : undefined,
            );
            void post({
              kind: "expense",
              title: title.trim(),
              date: source?.spent_on ?? today(),
              room: key,
              amount,
              shares,
            });
          } catch (e) {
            error((e as Error).message);
          }
        }}
      />
      <SectionTitle title="Breakdown" />
      {[...room.items].reverse().map(({ data: d, mid, from }) => {
        if (!("amount" in d)) return null;
        const state = resolved.get(mid);
        return (
          <Card key={mid} style={{ gap: 9 }}>
            <T style={{ fontWeight: "700" }}>
              {d.kind === "expense"
                ? d.title
                : d.kind === "request"
                  ? "Payment request"
                  : "Payment reported"}{" "}
              · {money(d.amount, true)}
            </T>
            {d.kind === "expense" ? (
              <>
                <T>
                  {name(from)} paid · {d.date}
                </T>
                {d.shares.map((s) => (
                  <T key={s.userId}>
                    {name(s.userId)} · {money(s.amount, true)}
                  </T>
                ))}
              </>
            ) : (
              <T>
                {name(from)} → {name(d.to)}
              </T>
            )}
            {!!state && (
              <T>{state === "confirm" ? "Confirmed" : "Cancelled"}</T>
            )}
            {!state && d.kind === "paid" && (
              <>
                <T muted>Pending receipt. Only confirm money received.</T>
                {d.to === m.me && (
                  <Button
                    title="Confirm money received"
                    disabled={m.busy}
                    onPress={() =>
                      post({ kind: "confirm", room: key, target: mid })
                    }
                  />
                )}
              </>
            )}
            {!state && d.kind === "request" && d.to === m.me && !!d.upi && (
              <>
                <T>
                  Verify {d.upi} with {name(from)} first. Opening UPI does not
                  record a payment.
                </T>
                <Field
                  label="Re-enter verified UPI ID"
                  value={verified}
                  onChangeText={verify}
                />
                <Button
                  title="Open UPI"
                  disabled={verified !== d.upi}
                  onPress={async () => {
                    try {
                      await Linking.openURL(
                        upiPaymentUrl({
                          address: d.upi!,
                          verifiedAddress: verified,
                          name: name(from),
                          amount: d.amount,
                          requestId: mid.replace(
                            /(.{8})(.{4})(.{4})(.{4})(.{12})/,
                            "$1-$2-$3-$4-$5",
                          ),
                        }),
                      );
                    } catch {
                      error("Check the verified address and UPI app.");
                    }
                  }}
                />
              </>
            )}
            {!state && from === m.me && (
              <Button
                title="Cancel this entry"
                variant="ghost"
                disabled={m.busy}
                onPress={() => post({ kind: "cancel", room: key, target: mid })}
              />
            )}
          </Card>
        );
      })}
    </View>
  );
}
