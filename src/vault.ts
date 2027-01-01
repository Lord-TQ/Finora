import { scryptAsync } from "@noble/hashes/scrypt.js";
import { hexToBytes, bytesToHex } from "@noble/hashes/utils.js";
import nacl from "tweetnacl";
import { randomHex } from "./privateLedger";

export const callback = "app.finora.finance://auth/callback";
export function username(value: string) {
  const name = value.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(name))
    throw Error("Use 3–24 letters, numbers or underscores.");
  return name;
}
function derive(password: string, owner: string, salt: string) {
  return scryptAsync(password, "finora-vault-v1:" + owner + ":" + salt, {
    N: 32768,
    r: 8,
    p: 3,
    dkLen: 32,
    asyncTick: 8,
  });
}
export async function wrap(code: string, password: string, owner: string) {
  if (password.trim().length < 12)
    throw Error("Choose a recovery password of at least 12 characters.");
  const salt = randomHex(),
    nonce = randomHex(24);
  const key = await derive(password, owner, salt);
  try {
    return [
      "v1",
      salt,
      nonce,
      bytesToHex(nacl.secretbox(hexToBytes(code), hexToBytes(nonce), key)),
    ].join(".");
  } finally {
    key.fill(0);
  }
}
export async function unwrap(value: string, password: string, owner: string) {
  if (!/^v1[.][a-f0-9]{32}[.][a-f0-9]{48}[.][a-f0-9]{96}$/.test(value))
    throw Error("Invalid encrypted backup.");
  const [, salt, nonce, body] = value.split(".");
  const key = await derive(password, owner, salt);
  try {
    const code = nacl.secretbox.open(hexToBytes(body), hexToBytes(nonce), key);
    if (!code) throw Error("Incorrect recovery password or damaged backup.");
    return bytesToHex(code);
  } finally {
    key.fill(0);
  }
}
