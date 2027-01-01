import {
  identity,
  randomHex,
  relay,
  seal,
  openPacket,
  Action,
  Device,
  ledger,
  direct,
  summarize,
  split,
} from "../src/privateLedger";
import assert from "node:assert/strict";
async function main() {
  const [a, b, c] = [1, 2, 3].map(() => identity(randomHex(32)));
  const mail = (d: Device) =>
    relay(
      process.env.EXPO_PUBLIC_SUPABASE_URL!,
      process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      d,
    );
  for (const d of [a, b, c]) await mail(d).register();
  const rows = async (d: Device) =>
    (await mail(d).read(0)).map((p) => openPacket(d, p));
  const send = async (d: Device, other: Device, action: Action) => {
    const packets = seal(d, [other.id], action);
    assert.equal(
      packets.every((p) => /^[a-f0-9]+$/.test(p.body)),
      true,
    );
    await mail(d).send(packets);
  };
  await send(a, b, {
    kind: "hello",
    sender: "alpha",
    recipient: "beta",
    to: b.id,
  });
  const pending = ledger(b.id, await rows(b)).pending.get(a.id)!;
  assert(pending.incoming);
  await send(b, a, {
    kind: "answer",
    to: a.id,
    accept: true,
    ref: pending.mid,
  });
  assert.equal(ledger(a.id, await rows(a)).contacts.get(b.id), "@beta");
  await send(a, b, {
    kind: "expense",
    title: "Synthetic lunch",
    room: direct(a.id, b.id),
    date: "2026-12-26",
    amount: 90000,
    shares: split(90000, [a.id, b.id]),
  });
  for (const d of [a, b])
    assert.equal(
      summarize(ledger(d.id, await rows(d)).rooms[0]).net[b.id],
      -45000,
    );
  assert.deepEqual(await rows(c), []);
  console.log(
    "Hosted encrypted request, acceptance, expense, balances and outsider isolation passed",
  );
}
main();
