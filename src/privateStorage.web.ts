// Keep the private login separate from the offline ledger. Like all browser
// storage, this relies on trusting scripts served by the entire site origin.
const store = "keys";
let pending: Promise<CryptoKey> | undefined;
async function deviceKey() {
  const candidate = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return new Promise<CryptoKey>((resolve, reject) => {
    const request = indexedDB.open("finora.private.storage.v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error("Close other Finora windows and retry."));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(store, "readwrite");
      const keys = tx.objectStore(store);
      const read = keys.get("device");
      read.onsuccess = () => { if (!read.result) keys.add(candidate, "device"); };
      tx.oncomplete = () => { db.close(); resolve(read.result ?? candidate); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
function key() {
  return pending ??= deviceKey().catch(err => { pending = undefined; throw err; });
}
const prefix = "finora.protected.v1.";
const encode = (s: string) => new TextEncoder().encode(s);
export const sessionStorage = {
  async getItem(name: string) {
    const value = localStorage.getItem(prefix + name);
    if (!value) return null;
    const packed = Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: packed.slice(0, 12), additionalData: encode(name) },
      await key(), packed.slice(12));
    return new TextDecoder().decode(bytes);
  },
  async setItem(name: string, value: string) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: encode(name) }, await key(), encode(value));
    localStorage.setItem(prefix + name, btoa(String.fromCharCode(...iv, ...new Uint8Array(body))));
  },
  removeItem(name: string) { localStorage.removeItem(prefix + name); },
};
