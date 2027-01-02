import { enableUpdates } from "./backgroundUpdates";
import { directory } from "./Login";
import { username } from "./vault";
import { cachedMail, announce } from "./mailCache";
import type { Packet } from "./privateLedger";
import { LoginProvider, Login as Setup, SignOut, useLogin } from "./Login";
import React, { useContext, useEffect, useRef, useState } from "react";
import { AppState, Platform, View, Linking } from "react-native";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { Button, Field, Chip, Row, Card, Sheet, T, SectionTitle } from "./ui";
import {
  identity,
  Device,
  Action,
  RecordItem,
  ledger,
  Room,
  summarize,
  seal,
  relay,
  openPacket,
  split,
  validatePeer,
} from "./privateLedger";
import { validDate, money, parseMoney, spendingDate, today } from "./domain";
import { normalizeUpiAddress, upiPaymentUrl } from "./upi";
import { publicSupabaseConfig } from "./supabase/publicConfig";
const config = publicSupabaseConfig(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);
const storage = "finora.private.v1";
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

  const lock = useRef(false),
    cursor = useRef(0),
    history = useRef<RecordItem[]>([]);
  const [issue, warn] = useState(false);
  const [pendingFailure, failed] = useState(false);
  const { code } = useLogin();
  useEffect(() => {
    if (code) set(identity(code));
    load(true);
  }, [code]);
  async function run(fn: () => Promise<void>) {
    if (lock.current) return false;
    lock.current = true;
    wait(true);
    try {
      await fn();
      return true;
    } catch {
      message(
        "Connection failed. Check your internet, invite or account and retry.",
      );
      return false;
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const [handle, setHandle] = useState("");
  const [notice, setNotice] = useState("");
  const hydrated = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function append(d: Device, page: Packet[]) {
    for (const p of page) {
      try {
        history.current.push(openPacket(d, p));
      } catch {
        warn(true);
      }
      cursor.current = p.seq;
    }
  }
  async function sync(d: Device) {
    const mail = api(d),
      pending = storage + "." + d.id;
    if (!hydrated.current) {
      for (;;) {
        const rows = await cachedMail(d, cursor.current).catch(() => []);
        if (!rows.length) break;
        append(d, rows);
      }
      hydrated.current = true;
      display([...history.current]);
    }
    const saved = await AsyncStorage.getItem(pending);
    if (saved) {
      try {
        await mail.send(JSON.parse(saved));
        await AsyncStorage.removeItem(pending);
        failed(false);
      } catch {
        failed(true);
        message("Pending delivery. Retry when connected.");
      }
    }
    const before = cursor.current;
    for (;;) {
      const page = await mail.read(cursor.current);
      if (page.length) {
        await cachedMail(d, cursor.current, page);
        append(d, page);
        display([...history.current]);
      }
      if (page.length < 100) break;
    }
    if (!active.current) return;
    if (cursor.current !== before)
      void announce(d, history.current).then(mid => {
        if (mid && active.current && Platform.OS === "web") setNotice(mid);
      }).catch(() => {});
    const self = await directory({
      credential: d.token,
      pubkey: d.id.slice(64),
    });
    if (self?.id !== d.id) throw Error();
    setHandle(self.name);
    if (!(await AsyncStorage.getItem(pending))) message("Synced");
  }
  const refresh = () =>
    run(async () => {
      if (device) await sync(device);
    });
  useEffect(() => {
    if (!device) return;
    void enableUpdates().catch(() => {});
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
    handle,
    notice,
    ready,
    busy,
    device,
    me,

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
export const useSharedNotice = () => useContext(Context)?.notice;
export function PrivateProvider({ children }: { children: React.ReactNode }) {
  return (
    <LoginProvider>
      <MailSession>{children}</MailSession>
    </LoginProvider>
  );
}
function MailSession({ children }: { children: React.ReactNode }) {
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
          Messages from unverified contacts are hidden. Accept a verified
          request to see shared activity.
        </T>
      )}
    </>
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
        Open Friends to search by username. Your recovery password unlocks
        shared history on a new phone.
      </T>
      <Status />
      <SignOut />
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
      {kind === "direct" && <People />}
      {group && (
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
                Invite accepted friends. All members see this space. Membership
                is fixed. Create a new space to change who sees future entries.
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
              }
            }}
          />
        </>
      )}
      {!!err && <T>{err}</T>}
      {!list.length && (
        <T muted>No shared spaces yet. Add a friend to begin.</T>
      )}
      {kind === "inbox" &&
        list.flatMap((r) =>
          r.items
            .filter((i) => i.from !== m.me && i.data.kind === "expense")
            .map((i) => (
              <T key={i.mid}>A transaction was added to Finora · {r.name}</T>
            )),
        )}
      {list.map((r) => (
        <View key={r.key} style={{ gap: 6 }}>
          {summarize(r).debts.map((x) => (
            <T key={x.from + x.to}>
              {x.from === m.me
                ? "You"
                : (m.contacts.get(x.from) ?? x.from.slice(-10))}{" "}
              {x.from === m.me ? "owe" : "owes"}{" "}
              {x.to === m.me
                ? "you"
                : (m.contacts.get(x.to) ?? x.to.slice(-10))}{" "}
              · {money(x.amount, true)}
            </T>
          ))}
          <Button
            key={r.key}
            variant="secondary"
            title={r.name + " · " + r.items.length + " updates"}
            onPress={() => show(r.key)}
          />
        </View>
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
      source?.amount ? (source.amount / 100).toFixed(2) : "",
    ),
    [custom, setCustom] = useState(false),
    [amounts, setAmounts] = useState<Record<string, string>>({}),
    [err, error] = useState(""),
    [upi, address] = useState(""),
    [verified, verify] = useState("");
  const { members, key } = room;
  const name = (id: string) =>
    id === m.me ? "You" : (m.contacts.get(id) ?? "Member " + id.slice(-10));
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
      if (source && d.kind === "expense") close();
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
      <T muted>
        Only the title, date, amount and shares go to this space. Your notes
        stay on this phone.
      </T>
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
        title="Save and send encrypted split"
        disabled={m.busy}
        onPress={() => {
          try {
            if (
              source &&
              (!validDate(source.spent_on) || source.spent_on > today())
            )
              throw Error("Enter a valid date, today or earlier.");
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
              date: source?.spent_on ?? spendingDate(),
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

function People() {
  const m = useMail();
  const [term, input] = useState(""),
    [result, found] = useState<{ name: string; id: string } | null>(null),
    [err, say] = useState(""),
    [checking, wait] = useState(false);
  async function lookup(name: string) {
    const match = await directory({ handle: name });
    if (!match || match.id === m.me) throw Error("No matching friend found.");
    validatePeer(m.device!, match.id);
    return match;
  }
  async function run(job: () => Promise<void>) {
    wait(true);
    say("");
    try {
      await job();
    } catch {
      say(
        "Could not verify this username. Check the spelling and your connection.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <T>
        {m.handle ? "Your username · @" + m.handle : "Sync to enable search"}
      </T>
      <T muted>
        Only your username and public delivery key are searchable. Use the exact
        username.
      </T>
      <Field
        label="Friend’s username"
        value={term}
        onChangeText={(x) => {
          input(x);
          found(null);
          say("");
        }}
      />
      <Button
        title="Search"
        variant="secondary"
        disabled={checking || !m.handle}
        onPress={() =>
          run(async () => {
            found(null);
            found(await lookup(username(term.replace(/^@/, ""))));
          })
        }
      />
      {result && (
        <>
          <T>
            @{result.name} · {result.id.slice(-12)}
          </T>
          {m.contacts.has(result.id) ? (
            <T>Already friends</T>
          ) : m.pending.has(result.id) ? (
            <T>Request pending</T>
          ) : (
            <Button
              title="Send friend request"
              disabled={m.busy || checking}
              onPress={() =>
                run(async () => {
                  if ((await lookup(result.name)).id !== result.id)
                    throw Error();
                  if (
                    await m.send(
                      {
                        kind: "hello",
                        sender: m.handle,
                        recipient: result.name,
                        to: result.id,
                      },
                      [result.id],
                    )
                  ) {
                    found(null);
                    input("");
                  }
                })
              }
            />
          )}
        </>
      )}
      {!!err && <T>{err}</T>}
      {[...m.pending.values()].map((p) => (
        <View key={p.mid} style={{ gap: 8 }}>
          <T>
            {p.incoming ? "Incoming request · " : "Sent to "}@{p.name} ·{" "}
            {p.peer.slice(-12)}
          </T>
          {p.incoming && (
            <Row>
              <Button
                small
                title="Accept"
                disabled={!m.handle || m.busy || checking}
                onPress={() =>
                  run(async () => {
                    if ((await lookup(p.name)).id !== p.peer) throw Error();
                    await m.send(
                      { kind: "answer", ref: p.mid, to: p.peer, accept: true },
                      [p.peer],
                    );
                  })
                }
              />
              <Button
                small
                title="Decline"
                variant="ghost"
                disabled={m.busy || checking}
                onPress={() =>
                  m.send(
                    { kind: "answer", ref: p.mid, to: p.peer, accept: false },
                    [p.peer],
                  )
                }
              />
            </Row>
          )}
        </View>
      ))}
    </>
  );
}
export function OnlineSplit({
  title,
  value,
  date,
  done,
}: {
  title: string;
  value: string;
  date: string;
  done: () => void;
}) {
  const m = useContext(Context);
  const [chosen, pick] = useState("");
  if (!m?.rooms.length) return null;
  const room = m.rooms.find((r) => r.key === chosen);
  return (
    <View style={{ gap: 10 }}>
      <T>Split online · paid by you</T>
      <Row style={{ flexWrap: "wrap" }}>
        {m.rooms.map((r) => (
          <Chip
            key={r.key}
            label={r.name}
            selected={chosen === r.key}
            onPress={() => pick(r.key)}
          />
        ))}
      </Row>
      {room && (
        <Sheet title={room.name} onClose={() => pick("")}>
          <RoomView
            room={room}
            source={{
              title,
              amount: Math.round(Number(value) * 100) || 0,
              spent_on: date,
            }}
            close={() => {
              pick("");
              done();
            }}
          />
        </Sheet>
      )}
      <T muted>
        Choose a friend, group or trip to review shares. The form below is local
        only.
      </T>
    </View>
  );
}
