import {
  identity,
  relay,
  seal,
  openPacket,
  randomHex,
  direct,
  ledger,
  summarize,
  split,
} from "../src/privateLedger";
import assert from "node:assert/strict";
async function run() {
  const code = randomHex(32),
    a = identity(code),
    b = identity(randomHex(32)),
    c = identity(randomHex(32));
  const [A, B, C] = [a, b, c].map((d) =>
    relay(
      process.env.EXPO_PUBLIC_SUPABASE_URL!,
      process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      d,
    ),
  );
  for (const x of [A, B, C]) await x.register();
  const room = direct(a.id, b.id);
  await A.send(
    seal(a, [], { kind: "contact", peer: b.id, name: "Synthetic Bravo" }),
  );
  await B.send(
    seal(b, [], { kind: "contact", peer: a.id, name: "Synthetic Alpha" }),
  );
  const batch = seal(a, [b.id], {
    kind: "expense",
    title: "Synthetic meal",
    amount: 12345,
    date: "2026-12-28",
    room,
    shares: split(12345, [a.id, b.id]),
  });
  await Promise.all([A.send(batch), A.send(batch)]);
  const rows = await B.read(0);
  assert.equal(rows.length, 2);
  assert.doesNotMatch(JSON.stringify(rows), /Synthetic|meal|expense|contact/);
  assert.throws(() => openPacket(c, rows[1]));
  assert.equal((await C.read(0)).length, 0);
  const recovered = identity(code);
  const restored = ledger(
    a.id,
    (await A.read(0)).map((r) => openPacket(recovered, r)),
  );
  assert.equal(summarize(restored.rooms[0]).net[a.id], 6172);
  assert.equal(
    summarize(
      ledger(
        b.id,
        rows.map((r) => openPacket(b, r)),
      ).rooms[0],
    ).net[a.id],
    6172,
  );
  console.log(
    "Live encrypted exchange, duplicate protection, outsider isolation and recovery passed",
  );
}
run();
