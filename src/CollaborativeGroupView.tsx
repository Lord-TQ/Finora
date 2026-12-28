import React, { useCallback, useState } from "react";
import { Platform, Share, View } from "react-native";
import { Avatar, Button, Card, Chip, Row, SectionTitle, Sheet, T } from "./ui";
import { GroupDetailsForm } from "./GroupForms";
import { InvitationQr } from "./InvitationQr";
import { SharedExpenses } from "./SharedExpenses";
import { groupInviteUrl } from "./supabase/friendInvitations";
import type { Person } from "./supabase/friends";
import type { CollaborativeGroup, CollaborativeMember, GroupsService, MemberAction } from "./supabase/groups";
import { useGroupAction, useGroupData } from "./useGroupData";

const prompts = {
  remove: "Remove member",
  role_admin: "Make admin",
  role_member: "Change to member",
  transfer: "Transfer ownership",
  leave: "Leave",
};

export function CollaborativeGroupView({ group, service, friends, back, changed, left }: {
  group: CollaborativeGroup;
  service: GroupsService;
  friends: readonly Person[] | null;
  back: () => void;
  changed: () => void;
  left: () => void;
}) {
  const { id, role, kind } = group;
  const load = useCallback(() => service.members(id), [service, id]);
  const subscribe = useCallback((refresh: () => void) => service.subscribe(refresh, id), [service, id]);
  const { value: members, error, refresh } = useGroupData(load, subscribe);
  const [profileId, setProfileId] = useState("");
  const [editRevision, setEditRevision] = useState<number>();
  const [shareUrl, setShareUrl] = useState("");
  const [openInvites, setOpenInvites] = useState(false);
  const [friendId, setFriendId] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState<MemberAction>();
  const action = useGroupAction();
  const profile = members?.find(member => member.id === profileId);
  const manager = role === "owner" || role === "admin";
  const memberCodes = new Set(members?.map(member => member.person.finora_id));
  const availableFriends = friends?.filter(friend => !memberCodes.has(friend.finora_id));
  const canLeave = role !== "owner" || members?.length === 1;
  const canShare = Platform.OS !== "web" || typeof navigator.share === "function";

  function manage(next: MemberAction, member?: CollaborativeMember) {
    void action.run(() => service.manage(id, next, member?.id), () => {
      setConfirm(undefined);
      setProfileId("");
      if (next === "leave") left();
      else {
        void refresh();
        changed();
        setNotice(next === "remove" ? "Member removed." : "Membership updated.");
      }
    });
  }

  function choose(next: MemberAction) {
    action.clear();
    setConfirm(next);
  }

  return (
    <View style={{ gap: 16 }}>
      <Card style={{ gap: 12 }}>
        <Button title={`Back to ${kind}s`} small variant="ghost" onPress={back} />
        <Row>
          <Avatar initials={group.emoji} color={group.color} />
          <SectionTitle title={group.name} />
        </Row>
        {!!group.description && <T>{group.description}</T>}
        {!!group.start_date && <T>{group.start_date} to {group.end_date}</T>}
        <T muted>Your role: {role}</T>
        {!!notice && <T accessibilityLiveRegion="polite">{notice}</T>}
        {!!action.error && editRevision === undefined && !profile && !confirm && <T accessibilityRole="alert">{action.error}</T>}
        <Row style={{ flexWrap: "wrap" }}>
          {manager && <>
            <Button title={`Edit ${kind}`} variant="secondary" onPress={() => { action.clear(); setEditRevision(group.revision); }} />
            <Button title="Invite people" variant="secondary" onPress={() => { action.clear(); setOpenInvites(!openInvites); }} />
          </>}
          <Button title={`Leave ${kind}`} variant="ghost" disabled={!canLeave} onPress={() => choose("leave")} />
        </Row>
        {role === "owner" && (members?.length ?? 0) > 1 && <T muted>Transfer ownership from a member’s profile before leaving.</T>}
      </Card>
      {manager && openInvites && <Card style={{ gap: 12 }}>
        <SectionTitle title="Invite a Finora friend" />
        {friends === null && <T muted>Friend accounts are loading or unavailable. You can share an invitation link.</T>}
        {availableFriends?.length === 0 && <T muted>No friends are available to invite.</T>}
        <Row style={{ flexWrap: "wrap" }}>
          {availableFriends?.map(friend => <Chip key={friend.finora_id} label={`${friend.display_name} · @${friend.username}`}
            selected={friendId === friend.finora_id} onPress={() => setFriendId(friend.finora_id)} />)}
        </Row>
        {availableFriends?.some(friend => friend.finora_id === friendId) && <Button title="Send group invitation" disabled={action.busy}
          onPress={() => void action.run(() => service.inviteFriend(id, friendId), () => {
            setFriendId(""); setNotice("Invitation ready for your friend to respond.");
          })} />}
        <SectionTitle title="Share a link or QR code" />
        <T muted>An invitation link can be accepted once within seven days.</T>
        <Button title="Create group invitation link" variant="secondary" disabled={action.busy}
          onPress={() => void action.run(async () => groupInviteUrl(await service.createLink(id)), setShareUrl)} />
        {!!shareUrl && <>
          <InvitationQr url={shareUrl} label="Group invitation QR code" />
          <T selectable>{shareUrl}</T>
          {canShare && <Button title="Share invitation" variant="secondary" disabled={action.busy}
            onPress={() => void action.run(async () => {
              if (Platform.OS === "web") {
                try { await navigator.share({ title: `Join ${group.name} on Finora`, url: shareUrl }); }
                catch (error) { if (!(error instanceof Error) || error.name !== "AbortError") throw error; }
              } else await Share.share({ message: shareUrl });
            }, () => {})} />}
        </>}
      </Card>}
      <Card style={{ gap: 12 }}>
        <SectionTitle title="Members" />
        {!!error && <>
          <T accessibilityRole="alert">{error}</T>
          <Button title="Refresh members" variant="secondary" onPress={() => void refresh()} />
        </>}
        {!members && !error && <T muted>Loading members…</T>}
        {members?.map(member => <Row key={member.id} style={{ flexWrap: "wrap" }}>
          <View style={{ flex: 1, minWidth: 145 }}>
            <T>{member.person.display_name}{member.self ? " (you)" : ""}</T>
            <T muted>@{member.person.username} · {member.role}</T>
          </View>
          <Button title={`View ${member.person.display_name}`} variant="ghost" small onPress={() => {
            action.clear(); setConfirm(undefined); setProfileId(member.id);
          }} />
        </Row>)}
      </Card>
      <SharedExpenses group={id} />
      {editRevision !== undefined && manager && <GroupDetailsForm kind={kind} existing={group} busy={action.busy} error={action.error}
        close={() => { setEditRevision(undefined); action.clear(); }} save={details => void action.run(() => service.edit(id, editRevision, details), () => {
          setEditRevision(undefined); setNotice(`${kind === "trip" ? "Trip" : "Group"} updated.`); changed();
        })} />}
      {profile && <Sheet title={profile.person.display_name} subtitle={`@${profile.person.username} · ${profile.role}`}
        onClose={() => { if (!action.busy) { setProfileId(""); setConfirm(undefined); action.clear(); } }}>
        <T selectable>Finora ID {profile.person.finora_id}</T>
        {!!action.error && <T accessibilityRole="alert">{action.error}</T>}
        {confirm && confirm !== "leave" ? <>
          <T>{prompts[confirm]} for {profile.person.display_name}?</T>
          <Button title="Confirm member change" disabled={action.busy} onPress={() => manage(confirm, profile)} />
          <Button title="Cancel" variant="secondary" disabled={action.busy} onPress={() => setConfirm(undefined)} />
        </> : !profile.self && profile.role !== "owner" && <>
          {(role === "owner" || (role === "admin" && profile.role === "member")) &&
            <Button title="Remove member" variant="secondary" onPress={() => choose("remove")} />}
          {role === "owner" && <>
            <Button title={profile.role === "member" ? "Make admin" : "Change to member"} variant="secondary"
              onPress={() => choose(profile.role === "member" ? "role_admin" : "role_member")} />
            <Button title="Transfer ownership" variant="secondary" onPress={() => choose("transfer")} />
          </>}
        </>}
      </Sheet>}
      {confirm === "leave" && <Sheet title={`Leave ${group.name}?`} onClose={() => { if (!action.busy) setConfirm(undefined); }}>
        <T>{role === "owner" ? `Leaving will close this ${kind} because you are its last member.`
          : `You’ll need a new invitation to rejoin this ${kind}.`}</T>
        {!!action.error && <T accessibilityRole="alert">{action.error}</T>}
        <Button title="Confirm leave" disabled={action.busy} onPress={() => manage("leave")} />
      </Sheet>}
    </View>
  );
}
