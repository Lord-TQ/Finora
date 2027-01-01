import nacl from "tweetnacl";
import { sha256 } from "@noble/hashes/sha2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import {
  bytesToHex as hex,
  hexToBytes as bytes,
  utf8ToBytes as utf,
} from "@noble/hashes/utils.js";
import { z } from "zod";
import { allocate, exactSplit, simplifyDebts, validDate } from "./domain";

export function randomHex(n = 16) {
  if (
    typeof __DEV__ !== "undefined" &&
    __DEV__ &&
    typeof navigator !== "undefined" &&
    navigator.product === "ReactNative" &&
    !(globalThis as any).RN$Bridgeless
  )
    throw Error("Use the release build for private keys.");
  return hex(globalThis.crypto.getRandomValues(new Uint8Array(n)));
}
export function invitation(id: string) {
  return "FN1-" + id + "-" + hex(sha256(utf(id))).slice(0, 12);
}
export function identity(code: string) {
  const seed = code.replace(/[\s-]/g, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(seed))
    throw Error("Enter your 64-character recovery code.");
  const derive = (label: string) =>
    hkdf(sha256, bytes(seed), undefined, utf("Finora private v1 " + label), 32);
  const key = nacl.box.keyPair.fromSecretKey(derive("box"));
  const token = hex(derive("mail"));
  return { id: hex(sha256(utf(token))) + hex(key.publicKey), token, key };
}
export type Device = ReturnType<typeof identity>;
const id = z.string().regex(/^[a-f0-9]{128}$/),
  ref = z.string().regex(/^[a-f0-9]{32}$/);
const title = z.string().trim().min(1).max(100),
  amount = z.number().int().positive().max(1e10);
const handle = z.string().regex(/^[a-z0-9_]{3,24}$/);
export const event = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("hello"),
    to: id,
    sender: handle,
    recipient: handle,
  }),
  z.object({ kind: z.literal("answer"), to: id, ref, accept: z.boolean() }),
  z.object({ kind: z.literal("contact"), peer: id, name: title }),
  z.object({
    kind: z.enum(["group", "trip"]),
    name: title,
    members: z.array(id).min(2).max(16),
  }),
  z.object({
    kind: z.literal("expense"),
    room: ref,
    title,
    amount,
    date: z.string().refine(validDate),
    shares: z
      .array(
        z.object({ userId: id, amount: z.number().int().min(0).max(1e10) }),
      )
      .max(16),
  }),
  z.object({
    kind: z.enum(["request", "paid"]),
    room: ref,
    to: id,
    amount,
    upi: z.string().max(128).optional(),
  }),
  z.object({ kind: z.enum(["confirm", "cancel"]), room: ref, target: ref }),
]);
export type Action = z.infer<typeof event>;
export type Entry = { mid: string; from: string; data: Action };
export type Packet = { mid: string; body: string; origin: string; seq: number };
export function validatePeer(device: Device, peer: string) {
  const pub = bytes(id.parse(peer).slice(64));
  if (!nacl.scalarMult(device.key.secretKey, pub).some(Boolean))
    throw Error("Invalid invite");
  return pub;
}
export function seal(
  device: Device,
  recipients: string[],
  action: Action,
  mid = randomHex(),
) {
  const data = event.parse(action);
  if (data.kind === "contact" && recipients.length)
    throw Error("Labels are private");
  const audience = [...new Set([device.id, ...recipients])].sort();
  if (audience.length > 16) throw Error("Choose at most 15 friends");
  return audience.map((to) => {
    const nonce = bytes(randomHex(24));
    const message = utf(
      JSON.stringify({ v: 1, mid, from: device.id, to, audience, data }),
    );
    const body =
      device.id.slice(64) +
      hex(nonce) +
      hex(
        nacl.box(
          message,
          nonce,
          validatePeer(device, to),
          device.key.secretKey,
        ),
      );
    return { dest: to.slice(0, 64), mid, body };
  });
}
export function openPacket(device: Device, p: Packet) {
  const from = p.origin + p.body.slice(0, 64);
  const clear = nacl.box.open(
    bytes(p.body.slice(112)),
    bytes(p.body.slice(64, 112)),
    validatePeer(device, from),
    device.key.secretKey,
  );
  if (!clear) throw Error("Invalid packet");
  const x = JSON.parse(new TextDecoder().decode(clear));
  if (
    x.v !== 1 ||
    x.mid !== ref.parse(p.mid) ||
    x.from !== from ||
    x.to !== device.id
  )
    throw Error("Incorrect destination");
  const audience = z.array(id).min(1).max(16).parse(x.audience);
  if (!audience.includes(device.id) || !audience.includes(from))
    throw Error("Incorrect audience");
  return { mid: p.mid, from, data: event.parse(x.data), audience };
}
export type RecordItem = ReturnType<typeof openPacket>;
export type Room = {
  key: string;
  name: string;
  members: string[];
  kind: "group" | "trip" | "direct";
  items: Entry[];
};
export function direct(a: string, b: string) {
  return hex(sha256(utf([a, b].sort().join(":")))).slice(0, 32);
}
type Pending = { peer: string; name: string; mid: string; incoming: boolean };
export function friendships(me: string, records: RecordItem[]) {
  const pending = new Map<string, Pending>(),
    accepted = new Map<string, string>();
  const seen = new Set<string>();
  for (const { from, mid, data: d, audience } of records) {
    if (d.kind !== "hello" && d.kind !== "answer") continue;
    if (
      seen.has(from + mid) ||
      audience.length !== 2 ||
      !audience.includes(me) ||
      !audience.includes(from) ||
      !audience.includes(d.to) ||
      from === d.to
    )
      continue;
    seen.add(from + mid);
    const incoming = from !== me,
      peer = incoming ? from : d.to;
    if (accepted.has(peer)) continue;
    if (d.kind === "hello") {
      if (!pending.has(peer))
        pending.set(peer, {
          peer,
          mid,
          incoming,
          name: incoming ? d.sender : d.recipient,
        });
    } else {
      const p = pending.get(peer);
      if (!p || p.mid !== d.ref || p.incoming === incoming) continue;
      if (d.accept) accepted.set(peer, "@" + p.name);
      pending.delete(peer);
    }
  }
  return { accepted, pending };
}
export function ledger(me: string, records: RecordItem[]) {
  const { accepted: contacts, pending } = friendships(me, records);
  const rooms = new Map<string, Room>();
  for (const { from, data } of records)
    if (
      from === me &&
      data.kind === "contact" &&
      data.peer !== me &&
      !contacts.has(data.peer)
    )
      contacts.set(data.peer, data.name);
  for (const [peer, name] of contacts) {
    const key = direct(me, peer);
    rooms.set(key, {
      key,
      name,
      members: [me, peer].sort(),
      kind: "direct",
      items: [],
    });
  }
  let hidden = 0;
  const seen = new Set<string>();
  for (const entry of records) {
    const { mid, from, data: d, audience } = entry;
    if (
      d.kind === "hello" ||
      d.kind === "answer" ||
      d.kind === "contact" ||
      seen.has(from + mid)
    )
      continue;
    seen.add(from + mid);
    if (
      from !== me &&
      !contacts.has(from) &&
      !("room" in d && rooms.get(d.room)?.members.includes(from))
    ) {
      hidden++;
      continue;
    }
    if (d.kind === "group" || d.kind === "trip") {
      const members = [...new Set(d.members)].sort();
      if (
        members.join() !== audience.join() ||
        rooms.has(mid) ||
        !members.includes(me) ||
        !members.includes(from)
      ) {
        hidden++;
        continue;
      }
      rooms.set(mid, {
        key: mid,
        members,
        kind: d.kind,
        name: d.name,
        items: [],
      });
    } else if ("room" in d) {
      const room = rooms.get(d.room);
      if (
        !room ||
        room.members.join() !== audience.join() ||
        !room.members.includes(from) ||
        room.items.some((i) => i.mid === mid)
      )
        continue;
      if ("to" in d && (!room.members.includes(d.to) || d.to === from))
        continue;
      if (d.kind === "expense") {
        if (
          !d.shares.length ||
          d.shares.some((s) => !room.members.includes(s.userId)) ||
          new Set(d.shares.map((s) => s.userId)).size !== d.shares.length ||
          d.shares.reduce((n, s) => n + s.amount, 0) !== d.amount
        )
          continue;
      }
      if ("target" in d) {
        const target = room.items.find((i) => i.mid === d.target);
        if (
          !target ||
          room.items.some(
            (i) => "target" in i.data && i.data.target === d.target,
          )
        )
          continue;
        if (
          d.kind === "confirm"
            ? target.data.kind !== "paid" || target.data.to !== from
            : target.from !== from || "target" in target.data
        )
          continue;
      }
      room.items.push(entry);
    }
  }
  return { contacts, pending, rooms: [...rooms.values()], hidden };
}
export function summarize(room: Room) {
  const net: Record<string, number> = Object.fromEntries(
    room.members.map((m) => [m, 0]),
  );
  const resolved = new Map<string, string>();
  for (const { data: d } of room.items)
    if ("target" in d) resolved.set(d.target, d.kind);
  for (const { mid, from, data: d } of room.items) {
    if (resolved.get(mid) === "cancel") continue;
    if (d.kind === "expense") {
      net[from] += d.amount;
      for (const s of d.shares) net[s.userId] -= s.amount;
    }
    if (d.kind === "paid" && resolved.get(mid) === "confirm") {
      net[from] += d.amount;
      net[d.to] -= d.amount;
    }
  }
  return { net, resolved, debts: simplifyDebts(net) };
}
export function split(total: number, ids: string[], custom?: number[]) {
  return custom
    ? exactSplit(
        total,
        ids.map((userId, i) => ({ userId, amount: custom[i] })),
      )
    : allocate(total, ids);
}
export function relay(url: string, key: string, device: Device) {
  async function call(op: string, extra: object = {}) {
    const response = await fetch(url + "/rest/v1/rpc/finora_mail", {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ token: device.token, op, ...extra }),
    });
    if (!response.ok)
      throw Error(
        "Could not sync. Check your connection, recovery code or invite and retry.",
      );
    return response.json();
  }
  return {
    register: () => call("register"),
    send: (packets: ReturnType<typeof seal>) => call("send", { packets }),
    read: (cursor_id: number): Promise<Packet[]> => call("read", { cursor_id }),
  };
}
