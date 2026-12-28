import { test } from "node:test";
import assert from "node:assert/strict";
import {
  identity,
  randomHex,
  openPacket,
  seal,
  split,
  summarize,
  ledger,
  validatePeer,
  Action,
  RecordItem,
} from "../src/privateLedger";
const code = randomHex(32),
  a = identity(code),
  b = identity(randomHex(32)),
  c = identity(randomHex(32));
const members = [a.id, b.id, c.id];
test("private recovery and tamper protection", () => {
  const p = seal(a, [b.id], {
    kind: "group",
    name: "Private trip",
    members: members.slice(0, 2),
  }).find((x) => x.dest === b.id.slice(0, 64))!;
  const row = { ...p, origin: a.id.slice(0, 64), seq: 1 };
  assert.equal(identity(code.match(/.{4}/g)!.join(" ")).id, a.id);
  assert.equal(openPacket(b, row).from, a.id);
  assert.throws(() => openPacket(c, row));
  assert.throws(() => openPacket(b, { ...row, mid: randomHex() }));
  assert.throws(() =>
    openPacket(b, {
      ...row,
      body: row.body.slice(0, -1) + (row.body.endsWith("a") ? "b" : "a"),
    }),
  );
  assert.throws(() => validatePeer(a, "0".repeat(128)));
  assert.throws(() =>
    seal(a, [b.id], { kind: "contact", name: "private label", peer: c.id }),
  );
});
test("three devices agree on encrypted trip costs, requests, partial payments and receipt confirmation", () => {
  const logs: RecordItem[][] = [[], [], []],
    devices = [a, b, c];
  function send(from: typeof a, data: Action, privateNote = false) {
    const mid = randomHex();
    for (const p of seal(from, privateNote ? [] : members, data, mid)) {
      const i = devices.findIndex((d) => d.id.startsWith(p.dest));
      logs[i].push(
        openPacket(devices[i], {
          ...p,
          origin: from.id.slice(0, 64),
          seq: logs[i].length + 1,
        }),
      );
    }
    return mid;
  }
  const room = send(a, { kind: "trip", members, name: "Hidden holiday" });
  assert.equal(ledger(b.id, logs[1]).rooms.length, 0);
  for (const device of devices)
    for (const peer of members)
      if (device.id !== peer)
        send(device, { kind: "contact", peer, name: peer.slice(-5) }, true);
  const cost = send(a, {
    kind: "expense",
    room,
    title: "Meal",
    date: "2026-12-26",
    amount: 60000,
    shares: split(60000, members, [12000, 18000, 30000]),
  });
  send(a, { kind: "request", room, to: b.id, amount: 18000 });
  const paid = send(b, { kind: "paid", room, to: a.id, amount: 5000 });
  const check = (amount: number) =>
    devices.forEach((device, i) => {
      const r = ledger(device.id, [...logs[i], ...logs[i]]).rooms.find(
        (r) => r.key === room,
      )!;
      assert.equal(summarize(r).net[a.id], amount);
    });
  send(c, { kind: "confirm", room, target: paid });
  send(b, { kind: "cancel", room, target: cost });
  check(48000);
  send(a, { kind: "confirm", room, target: paid });
  send(a, { kind: "confirm", room, target: paid });
  check(43000);
});
