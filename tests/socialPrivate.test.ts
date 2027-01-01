import test from "node:test";
import assert from "node:assert/strict";
import {
  Action,
  Device,
  RecordItem,
  identity,
  randomHex,
  seal,
  openPacket,
  ledger,
  direct,
  summarize,
  split,
} from "../src/privateLedger";
const [a, b, c] = [1, 2, 3].map(() => identity(randomHex(32)));
function send(from: Device, to: Device[], data: Action) {
  const batch = seal(
    from,
    to.map((d) => d.id),
    data,
  );
  return (device: Device) => {
    const p = batch.find((p) => device.id.startsWith(p.dest))!;
    return openPacket(device, { ...p, origin: from.id.slice(0, 64), seq: 1 });
  };
}
const invite = send(a, [b], {
  kind: "hello",
  sender: "alice",
  recipient: "bob",
  to: b.id,
});
const accept = send(b, [a], {
  kind: "answer",
  ref: invite(b).mid,
  to: a.id,
  accept: true,
});
test("encrypted friendship requires a matching request from the correct sender", () => {
  assert.equal(ledger(b.id, [invite(b)]).contacts.size, 0);
  assert.equal(ledger(a.id, [accept(a)]).contacts.size, 0);
  assert.equal(
    ledger(a.id, [
      invite(a),
      send(c, [a], {
        kind: "answer",
        ref: invite(a).mid,
        to: a.id,
        accept: true,
      })(a),
    ]).contacts.size,
    0,
  );
  const no = send(b, [a], {
    kind: "answer",
    ref: invite(b).mid,
    to: a.id,
    accept: false,
  });
  assert.equal(ledger(a.id, [invite(a), no(a), accept(a)]).contacts.size, 0);
  assert.equal(
    ledger(b.id, [invite(b), accept(b)]).contacts.get(a.id),
    "@alice",
  );
  assert.equal(ledger(a.id, [invite(a), accept(a)]).contacts.get(b.id), "@bob");
});
test("two phones agree on a shared split after encrypted local replay", () => {
  const expense = send(a, [b], {
    kind: "expense",
    title: "Lunch",
    date: "2026-12-26",
    amount: 90000,
    shares: split(90000, [a.id, b.id]),
    room: direct(a.id, b.id),
  });
  for (const d of [a, b]) {
    const rows = [invite(d), accept(d), expense(d), expense(d)];
    const state = ledger(d.id, rows);
    assert.deepEqual(summarize(state.rooms[0]).debts, [
      { from: b.id, to: a.id, amount: 45000 },
    ]);
  }
  assert.equal(ledger(b.id, [invite(b), expense(b)]).rooms.length, 0);
});
test("friends of a trip host see trip entries without creating direct contacts", () => {
  const members = [a.id, b.id, c.id];
  const trip = send(a, [b, c], { kind: "trip", name: "Trip", members });
  const expense = send(c, [a, b], {
    kind: "expense",
    title: "Petrol",
    date: "2026-12-26",
    amount: 90000,
    shares: split(90000, members),
    room: trip(b).mid,
  });
  const state = ledger(b.id, [invite(b), accept(b), trip(b), expense(b)]);
  assert.equal(state.contacts.has(c.id), false);
  assert.equal(
    summarize(state.rooms.find((r) => r.kind === "trip")!).net[b.id],
    -30000,
  );
});
