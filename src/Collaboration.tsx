import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Platform, View } from "react-native";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { Group, User } from "./domain";
import { Avatar, Button, Card, Field, Row, SectionTitle, T } from "./ui";
import { GroupDetailsForm, GroupImportForm } from "./GroupForms";
import { CollaborativeGroupView } from "./CollaborativeGroupView";
import { createAccountService } from "./supabase/accounts";
import { getSupabaseClient } from "./supabase/client";
import { createFriendsService, Person } from "./supabase/friends";
import { readGroupInvite } from "./supabase/friendInvitations";
import { createGroupsService, GroupInvitePreview } from "./supabase/groups";
import { localGroupSource, GroupDetails, LocalGroupSource } from "./supabase/groupImport";
import { groupError, useGroupData, useGroupAction } from "./useGroupData";

type Props = {
  kind: GroupDetails["kind"];
  localGroups: readonly Group[];
  localUsers: readonly User[];
  openAccount: () => void;
  createLocal: () => void;
  openKind: (kind: GroupDetails["kind"]) => void;
  children: React.ReactNode;
};

export function launchGroupInvite() {
  return Platform.OS === "web" && typeof window !== "undefined" ? readGroupInvite(window.location.href) : null;
}

export function Collaboration(props: Props) {
  const client = getSupabaseClient();
  return client ? <AccountCollaboration client={client} {...props} /> : <>
    <Card style={{ gap: 12 }}>
      {!!launchGroupInvite() && <T muted>Open this invitation in a connected Finora build.</T>}
      <Button title={`New local ${props.kind}`} onPress={props.createLocal} />
    </Card>
    {props.children}
  </>;
}

function AccountCollaboration({ client, ...props }: Props & { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null>();
  const [error, setError] = useState("");
  useEffect(() => {
    const service = createAccountService(client);
    let live = true;
    let changed = false;
    const unsubscribe = service.onSessionChange(next => {
      changed = true;
      if (live) { setError(""); setSession(next); }
    });
    void service.restoreSession().then(next => {
      if (live && !changed) setSession(next);
    }).catch(reason => {
      if (live && !changed) { setError(groupError(reason)); setSession(null); }
    });
    function autoRefresh(state: string) {
      if (state === "active") void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    }
    const native = Platform.OS !== "web";
    if (native) autoRefresh(AppState.currentState);
    const listener = native ? AppState.addEventListener("change", autoRefresh) : undefined;
    return () => {
      live = false;
      unsubscribe();
      listener?.remove();
      if (native) void client.auth.stopAutoRefresh();
    };
  }, [client]);
  if (session === undefined) return <><T muted>Connecting to your online account…</T>{props.children}</>;
  if (!session) return <>
    <Card style={{ gap: 12 }}>
      <SectionTitle title={launchGroupInvite() ? "Finora group invitation" : `Collaborative ${props.kind}s`} />
      <T muted>{launchGroupInvite() ? "Sign in or create an account, then return to Groups to review your invitation."
        : `Sign in to create a ${props.kind} with your friends.`}</T>
      {!!error && <T accessibilityRole="alert">{error}</T>}
      <Row style={{ flexWrap: "wrap" }}>
        <Button title="Open online account settings" onPress={props.openAccount} />
        <Button title={`New local ${props.kind}`} variant="secondary" onPress={props.createLocal} />
      </Row>
    </Card>
    {props.children}
  </>;
  return <GroupWorkspace key={session.user.id} client={client} session={session} {...props} />;
}

function GroupWorkspace({ client, session, kind, localGroups, localUsers, openAccount, createLocal, openKind, children }:
  Props & { client: SupabaseClient; session: Session }) {
  const { access_token: token, user: { id: accountId, email } } = session;
  const service = useMemo(() => createGroupsService(client, accountId, token), [client, accountId, token]);
  const { value: index, error, refresh } = useGroupData(service.list, service.subscribe);
  const [selected, setSelected] = useState("");
  const [create, setCreate] = useState(false);
  const [source, setSource] = useState<LocalGroupSource>();
  const [friends, setFriends] = useState<Person[] | null>(null);
  const [inviteInput, setInviteInput] = useState(() => launchGroupInvite() ?? "");
  const [showLinkInput, setShowLinkInput] = useState(() => !!launchGroupInvite());
  const [preview, setPreview] = useState<{ code: string; info: GroupInvitePreview }>();
  const [notice, setNotice] = useState("");
  const action = useGroupAction();
  useEffect(() => {
    let active = true;
    void createFriendsService(client, accountId, token).list().then(result => {
      if (active) setFriends(result.friends.map(item => item.person));
    }).catch(() => { if (active) setFriends(null); });
    return () => { active = false; };
  }, [client, accountId, token]);

  const groups = index?.groups.filter(group => group.kind === kind) ?? [];
  const group = groups.find(row => row.id === selected);
  const invitations = index?.invitations.filter(invite => invite.kind === kind) ?? [];

  function openGroup(groupId: string, groupKind: GroupDetails["kind"]) {
    setSelected(groupId);
    if (kind !== groupKind) openKind(groupKind);
    void refresh();
  }

  function clearInvite() {
    setPreview(undefined);
    setInviteInput("");
    setShowLinkInput(false);
    if (Platform.OS !== "web" || !launchGroupInvite()) return;
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    hash.delete("group_invite");
    url.hash = hash.toString();
    url.searchParams.delete("group_invite");
    window.history.replaceState(window.history.state, "", url);
  }

  function respond(decision: "accepted" | "rejected", invitation: { id: string } | { code: string },
    groupKind: GroupDetails["kind"]) {
    void action.run(() => service.respond(decision, invitation), groupId => {
      if ("code" in invitation) clearInvite();
      if (groupId) openGroup(groupId, groupKind);
      else void refresh();
      setNotice(decision === "accepted" ? "Invitation accepted." : "Invitation declined.");
    });
  }

  if (group) return <CollaborativeGroupView key={group.id} group={group} service={service} friends={friends}
    back={() => { setSelected(""); setNotice(""); }} changed={() => { void refresh(); }}
    left={() => { setSelected(""); void refresh(); setNotice(`You left the ${kind}.`); }} />;

  return (
    <View style={{ gap: 16 }}>
      <Card style={{ gap: 12 }}>
        <SectionTitle title={`Collaborative ${kind}s`} />
        {!!notice && <T accessibilityLiveRegion="polite">{notice}</T>}
        {!index && !error && <T muted>Loading {kind}s…</T>}
        {error ? <>
          <T accessibilityRole="alert">{error}</T>
          <Row style={{ flexWrap: "wrap" }}>
            <Button title="Retry online" variant="secondary" onPress={() => void refresh()} />
            <Button title="Open online account settings" variant="ghost" onPress={openAccount} />
            <Button title={`New local ${kind}`} variant="secondary" onPress={createLocal} />
          </Row>
        </> : index && <>
          <Row style={{ flexWrap: "wrap" }}>
            <Button title={`New ${kind}`} onPress={() => { action.clear(); setCreate(true); }} />
            <Button title="Use invitation link" variant="secondary" onPress={() => {
              action.clear(); setShowLinkInput(!showLinkInput); setPreview(undefined);
            }} />
          </Row>
          {!groups.length && <T muted>No collaborative {kind}s yet.</T>}
          {groups.map(row => <Row key={row.id} style={{ flexWrap: "wrap" }}>
            <Avatar initials={row.emoji} color={row.color} />
            <View style={{ flex: 1, minWidth: 145 }}>
              <T>{row.name}</T>
              <T muted>{row.start_date ? `${row.start_date} to ${row.end_date} · ` : ""}{row.role}</T>
            </View>
            <Button title={`Open collaborative ${row.name}`} variant="ghost" small onPress={() => setSelected(row.id)} />
          </Row>)}
        </>}
      </Card>
      {!!index && (invitations.length > 0 || showLinkInput) && <Card style={{ gap: 12 }}>
        <SectionTitle title="Invitations" />
        {invitations.map(invite => <View key={invite.id} style={{ gap: 8 }}>
          <T>{invite.name} · invited by @{invite.inviter.username}</T>
          <Row style={{ flexWrap: "wrap" }}>
            <Button title={`Accept ${invite.name}`} small disabled={action.busy} onPress={() => respond("accepted", invite, invite.kind)} />
            <Button title={`Decline ${invite.name}`} small variant="secondary" disabled={action.busy} onPress={() => respond("rejected", invite, invite.kind)} />
          </Row>
        </View>)}
        {showLinkInput && <>
          <Field label="Group or trip invitation link" value={inviteInput} onChangeText={value => {
            setInviteInput(value); setPreview(undefined); action.clear();
          }} />
          {!preview && <Button title="Review invitation" disabled={!inviteInput.trim() || action.busy} onPress={() => {
            void action.run(async () => {
              const code = readGroupInvite(inviteInput);
              if (!code) throw new Error("Enter a valid group or trip invitation link.");
              return { code, info: await service.previewLink(code) };
            }, setPreview);
          }} />}
          {preview && <>
            <T>Invitation to {preview.info.name} ({preview.info.kind})</T>
            <T muted>Joining shares your public Finora profile with the members.</T>
            <Row style={{ flexWrap: "wrap" }}>
              <Button title="Accept invitation" disabled={action.busy} onPress={() => respond("accepted", preview, preview.info.kind)} />
              <Button title="Decline invitation" variant="secondary" disabled={action.busy} onPress={() => respond("rejected", preview, preview.info.kind)} />
            </Row>
          </>}
        </>}
      </Card>}
      {!source && !create && !!action.error && <T accessibilityRole="alert">{action.error}</T>}
      {!!index && localGroups.some(row => row.kind === kind) && <Card style={{ gap: 12 }}>
        <SectionTitle title={`Make a local ${kind} collaborative`} />
        {localGroups.filter(row => row.kind === kind).map(row => <Row key={row.id} style={{ flexWrap: "wrap" }}>
          <T style={{ flex: 1, minWidth: 120 }}>{row.name}</T>
          <Button title={`Preview import of ${row.name}`} small variant="secondary" onPress={() => {
            action.clear(); setSource(localGroupSource(row, localUsers));
          }} />
        </Row>)}
      </Card>}
      {children}
      {create && <GroupDetailsForm kind={kind} busy={action.busy} error={action.error} close={() => setCreate(false)} save={details => {
        void action.run(() => service.create(details), groupId => { setCreate(false); openGroup(groupId, kind); });
      }} />}
      {source && <GroupImportForm source={source} friends={friends} accountEmail={email}
        busy={action.busy} error={action.error} close={() => setSource(undefined)} save={input => {
          void action.run(() => service.create(input.details, input), groupId => {
            setSource(undefined); openGroup(groupId, kind); setNotice("Collaborative copy ready.");
          });
        }} />}
    </View>
  );
}
