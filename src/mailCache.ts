import AsyncStorage from "@react-native-async-storage/async-storage";
import { Device, Packet, RecordItem, ledger } from "./privateLedger";
import {
  prepareSystemNotifications,
  sendSpendingAlert,
} from "./notificationsPlatform";

// Persist ciphertext only. Write the page before publishing its cursor.
export async function cachedMail(d: Device, cursor: number, page?: Packet[]) {
  const key = "finora.inbox.v1." + d.id + "." + cursor;
  if (page) {
    await AsyncStorage.setItem(key, JSON.stringify(page));
    return page;
  }
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  const rows: Packet[] = JSON.parse(raw);
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    rows.some(
      (r, i) =>
        !Number.isSafeInteger(r.seq) || r.seq <= (i ? rows[i - 1].seq : cursor),
    )
  )
    throw Error("Invalid page");
  return rows;
}
export async function announce(d: Device, records: RecordItem[]) {
  const key = "finora.notice.v1." + d.id;
  const { rooms } = ledger(d.id, records);
  const incoming = rooms.flatMap((r) =>
    r.items.filter((i) => i.from !== d.id && i.data.kind === "expense"),
  );
  const latest = records
    .filter(
      (r) =>
        r.data.kind === "expense" &&
        r.from !== d.id &&
        incoming.some((i) => i.from === r.from && i.mid === r.mid),
    )
    .at(-1);
  if (
    !latest ||
    !incoming.some((i) => i.mid === latest.mid && i.from === latest.from)
  )
    return;
  if ((await AsyncStorage.getItem(key)) === latest.mid) return;
  await AsyncStorage.setItem(key, latest.mid);
  if (await prepareSystemNotifications(false))
    await sendSpendingAlert("Finora", "A transaction was added to Finora.");
  return latest.mid;
}
