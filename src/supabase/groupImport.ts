import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Group, User } from "../domain";

export type GroupDetails = {
  kind: "group" | "trip";
  name: string;
  description: string;
  emoji: string;
  color: string;
  start_date: string | null;
  end_date: string | null;
};

export type LocalGroupSource = {
  details: GroupDetails;
  importKey: string;
  people: { id: string; name: string }[];
};

export function localGroupSource(group: Group, users: readonly User[]): LocalGroupSource {
  const details: GroupDetails = {
    kind: group.kind,
    name: group.name,
    description: "",
    emoji: group.emoji,
    color: group.color,
    start_date: group.kind === "trip" ? group.startDate ?? null : null,
    end_date: group.kind === "trip" ? group.endDate ?? null : null,
  };
  return {
    details,
    importKey: bytesToHex(sha256(utf8ToBytes(`finora-local-group-v1:${group.id}`))),
    people: [...new Set(group.members)].filter(id => id !== "me").map(id => ({
      id,
      name: users.find(person => person.id === id)?.name ?? "Unknown local contact",
    })),
  };
}

export function groupImportPayload(source: LocalGroupSource, matches: ReadonlyMap<string, string>) {
  const friendCodes = [...new Set(source.people.flatMap(person => {
    const finoraId = matches.get(person.id);
    return finoraId ? [finoraId] : [];
  }))];
  return { details: source.details, importKey: source.importKey, friendCodes };
}
