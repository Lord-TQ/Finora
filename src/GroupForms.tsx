import React, { useState } from "react";
import { View } from "react-native";
import { today, validDate } from "./domain";
import { Button, Chip, Field, Row, SectionTitle, Sheet, T } from "./ui";
import { groupImportPayload, GroupDetails, LocalGroupSource } from "./supabase/groupImport";
import type { Person } from "./supabase/friends";

export function GroupDetailsForm({ kind, existing, close, save, busy, error }: {
  kind: GroupDetails["kind"];
  existing?: GroupDetails;
  close: () => void;
  save: (details: GroupDetails) => void;
  busy: boolean;
  error: string;
}) {
  const trip = kind === "trip";
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [emoji, setEmoji] = useState(existing?.emoji ?? (trip ? "🌴" : "🏡"));
  const [color, setColor] = useState(existing?.color ?? "#729d79");
  const [start, setStart] = useState(existing?.start_date ?? today());
  const [end, setEnd] = useState(existing?.end_date ?? today());
  const [validation, setValidation] = useState("");
  return (
    <Sheet title={`${existing ? "Edit" : "New"} ${kind}`} onClose={busy ? () => {} : close}>
      <Field label={trip ? "Trip name" : "Group name"} value={name} onChangeText={setName} />
      <Field label="Description (optional)" value={description} onChangeText={setDescription} />
      <Field label="Emoji" value={emoji} onChangeText={setEmoji} />
      <Field label="Color (hex)" value={color} onChangeText={setColor} />
      {trip && <>
        <Field label="Start date (YYYY-MM-DD)" value={start} onChangeText={setStart} />
        <Field label="End date (YYYY-MM-DD)" value={end} onChangeText={setEnd} />
      </>}
      {(validation || error) ? <T accessibilityRole="alert">{validation || error}</T> : null}
      <Button title={existing ? "Save details" : `Create collaborative ${kind}`} disabled={busy} onPress={() => {
        setValidation("");
        if (!name.trim() || name.trim().length > 100 || description.trim().length > 500 ||
          !emoji.trim() || [...emoji.trim()].length > 16 || !/^#[a-f\d]{6}$/i.test(color.trim())) {
          setValidation("Enter a name of up to 100 characters, an optional description of up to 500 characters, an emoji and a hex color.");
          return;
        }
        if (trip && (!validDate(start.trim()) || !validDate(end.trim()) || end.trim() < start.trim())) {
          setValidation("Enter valid trip dates with the end date on or after the start date.");
          return;
        }
        save({ kind, name: name.trim(), description: description.trim(), emoji: emoji.trim(), color: color.trim(),
          start_date: trip ? start.trim() : null, end_date: trip ? end.trim() : null });
      }} />
    </Sheet>
  );
}

export function GroupImportForm({ source, friends, accountEmail, close, save, busy, error }: {
  source: LocalGroupSource;
  friends: readonly Person[] | null;
  accountEmail: string | undefined;
  close: () => void;
  save: (input: ReturnType<typeof groupImportPayload>) => void;
  busy: boolean;
  error: string;
}) {
  const [map, setMap] = useState(new Map<string, string>());
  const [matching, setMatching] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const { details, people } = source;
  function pick(personId: string, finoraId?: string) {
    const update = new Map(map);
    if (finoraId) update.set(personId, finoraId);
    else update.delete(personId);
    setMap(update);
    setMatching(undefined);
  }
  return (
    <Sheet title={confirm ? "Confirm what you’ll share" : `Make ${details.name} collaborative`}
      onClose={busy ? () => {} : close}>
      <SectionTitle title="Details to share" />
      <T>Type: {details.kind === "trip" ? "Trip" : "Group"}</T>
      <T>Name: {details.name}</T>
      <T>Emoji: {details.emoji} · Color: {details.color}</T>
      {details.start_date && <T>Dates: {details.start_date} to {details.end_date}</T>}
      <T>Description: {details.description || "Blank"}</T>
      <SectionTitle title="Membership and invitations" />
      <T>Owner: your verified online account{accountEmail ? ` (${accountEmail})` : ""}</T>
      {!confirm && people.length > 0 && <T muted>Choose a verified Finora friend only if you know this is their account. Local contact names can’t verify an identity.</T>}
      {people.map(person => {
        const match = friends?.find(friend => friend.finora_id === map.get(person.id));
        const taken = new Set(map.values());
        return (
          <View key={person.id} style={{ gap: 8 }}>
            <T>{person.name} · {match ? `Invite @${match.username} (${match.finora_id})` : "Unmatched · remains on this device"}</T>
            {!confirm && friends && friends.length > 0 && <Button small variant="secondary"
              title={match ? `Change match for ${person.name}` : `Match ${person.name}`}
              onPress={() => setMatching(matching === person.id ? undefined : person.id)} />}
            {!confirm && matching === person.id && <Row style={{ flexWrap: "wrap" }}>
              <Chip label="Leave unmatched" onPress={() => pick(person.id)} />
              {friends?.filter(friend => !taken.has(friend.finora_id) || match?.finora_id === friend.finora_id).map(friend =>
                <Chip key={friend.finora_id} label={`${friend.display_name} · @${friend.username}`}
                  onPress={() => pick(person.id, friend.finora_id)} />)}
            </Row>}
          </View>
        );
      })}
      {friends === null && !confirm && <T muted>Friend accounts are loading or unavailable. You can leave contacts unmatched and invite them later.</T>}
      <T muted>Accepted members can see the details and each other’s public profiles. Your original record, expenses and settlements stay on this device. Send a link later to invite unmatched people.</T>
      {!!error && <T accessibilityRole="alert">{error}</T>}
      {confirm ? <>
        <Button title="Confirm and create collaborative copy" disabled={busy} onPress={() => {
          const visible = new Map([...map].filter(([, code]) => friends?.some(friend => friend.finora_id === code)));
          save(groupImportPayload(source, visible));
        }} />
        <Button title="Back to preview" variant="secondary" disabled={busy} onPress={() => setConfirm(false)} />
      </> : <Button title="Review sharing" onPress={() => setConfirm(true)} />}
    </Sheet>
  );
}
