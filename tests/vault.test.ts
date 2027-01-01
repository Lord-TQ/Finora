import test from "node:test";
import assert from "node:assert/strict";
import { username, wrap, unwrap } from "../src/vault";
import { identity, randomHex } from "../src/privateLedger";
test("username normalization does not accept emails or unsafe punctuation", () => {
  assert.equal(username("  Me_123 "), "me_123");
  for (const invalid of ["", "AB", "a.b", "@test", "abc@domain.com"])
    assert.throws(() => username(invalid));
});
test("encrypt and restore a legacy device key under the correct account only", async () => {
  const seed = randomHex(32),
    password = "synthetic test password";
  await assert.rejects(wrap(seed, "short", "owner"));
  const data = await wrap(seed, password, "owner");
  assert.match(data, /^v1[.][a-f0-9]{32}[.][a-f0-9]{48}[.][a-f0-9]{96}$/);
  assert.ok(!data.includes(seed));
  assert.equal(
    identity(await unwrap(data, password, "owner")).id,
    identity(seed).id,
  );
  await assert.rejects(unwrap(data, password, "another"));
  await assert.rejects(unwrap(data, password + "x", "owner"));
  await assert.rejects(
    unwrap(
      data.slice(0, -1) + (data.endsWith("1") ? "0" : "1"),
      password,
      "owner",
    ),
  );
});
