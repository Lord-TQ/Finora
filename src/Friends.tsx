import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Platform, Share, View } from "react-native";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { Avatar, Button, Card, Chip, Empty, Field, Row, SectionTitle, Sheet, T } from "./ui";
import { InvitationQr } from "./InvitationQr";
import { createAccountService } from "./supabase/accounts";
import { getSupabaseClient, onlineAccountConfigured } from "./supabase/client";
import { Connections, createFriendsService, Person } from "./supabase/friends";
import { friendInviteUrl, readFriendInvite } from "./supabase/friendInvitations";

const sections = ["Friends", "Search", "Incoming", "Sent", "Invitations"] as const;
type Section = typeof sections[number];
type Entry = Connections["friends"][number] | Connections["requests"][number];
type Selection = { section: Exclude<Section, "Invitations">; person: Person; id?: string };
const outcomeText = {
  pending: "Friend request sent.", accepted: "You’re now connected.",
  already_pending: "A request is already pending.", already_friends: "You’re already friends.",
  already_redeemed: "You’ve already used this invitation.",
};
const warning = (error: unknown) => error instanceof Error ? error.message : "Could not reach Finora. Try again.";

export function launchFriendInvite() {
  return Platform.OS === "web" && typeof window !== "undefined" ? readFriendInvite(window.location.href) : null;
}

export function Friends({ openAccount }: { openAccount: () => void }) {
  const client = onlineAccountConfigured ? getSupabaseClient() : undefined;
  return client ? <AccountFriends client={client} openAccount={openAccount} /> : (
    <Card><Empty title="Friends is unavailable" description="This build needs an online account configuration." /></Card>
  );
}

function AccountFriends({ client, openAccount }: { client: SupabaseClient; openAccount: () => void }) {
  const [session, setSession] = useState<Session | null>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [invite, setInvite] = useState(launchFriendInvite);

  useEffect(() => {
    const service = createAccountService(client);
    let alive = true;
    let changed = false;
    const unsubscribe = service.onSessionChange(next => {
      changed = true;
      if (alive) setSession(next);
    });
    void service.restoreSession().then(next => {
      if (alive && !changed) setSession(next);
    }).catch(reason => {
      if (alive && !changed) {
        setError(warning(reason));
        setSession(null);
      }
    });
    const refresh = (status: string) => {
      if (status === "active") void client.auth.startAutoRefresh();
      else void client.auth.stopAutoRefresh();
    };
    const native = Platform.OS !== "web";
    if (native) refresh(AppState.currentState);
    const listener = native ? AppState.addEventListener("change", refresh) : undefined;
    return () => {
      alive = false;
      unsubscribe();
      listener?.remove();
      if (native) void client.auth.stopAutoRefresh();
    };
  }, [client, attempt]);

  if (session === undefined) return <Card><T muted>Connecting to your online account…</T></Card>;
  if (!session) return (
    <Card style={{ gap: 12 }}>
      <SectionTitle title={invite ? "Finora friend invitation" : "Connect with friends"} />
      <T muted>{invite ? "Sign in or create an account, then return here to use the invitation." : "Set up your online profile to find people and send friend requests."}</T>
      {!!error && <T accessibilityRole="alert">{error}</T>}
      {!!error && <Button title="Retry" variant="secondary" onPress={() => { setError(""); setSession(undefined); setAttempt(n => n + 1); }} />}
      <Button title="Open online account settings" onPress={openAccount} />
    </Card>
  );
  return <FriendWorkspace key={session.user.id} client={client} session={session}
    openAccount={openAccount} invite={invite} onInviteUsed={() => {
      setInvite(null);
      if (Platform.OS !== "web") return;
      const url = new URL(window.location.href);
      if (url.searchParams.has("invite")) url.searchParams.delete("invite");
      if (new URLSearchParams(url.hash.slice(1)).has("invite")) url.hash = "";
      window.history.replaceState(window.history.state, "", url);
    }} />;
}

function FriendWorkspace({ client, session, openAccount, invite, onInviteUsed }: {
  client: SupabaseClient; session: Session; openAccount: () => void; invite: string | null; onInviteUsed: () => void;
}) {
  const { access_token: accessToken, user: { id } } = session;
  const service = useMemo(() => createFriendsService(client, id, accessToken), [client, id, accessToken]);
  const [section, setSection] = useState<Section>(invite ? "Invitations" : "Friends");
  const [connections, setConnections] = useState<Connections | null>(null);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [listError, setListError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [working, setWorking] = useState(false);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [inviteInput, setInviteInput] = useState(invite ?? "");
  const [shareUrl, setShareUrl] = useState("");
  const workingRef = useRef(false);
  const mounted = useRef(false);
  const readVersion = useRef(0);
  const refresh = useCallback(async () => {
    const revision = ++readVersion.current;
    try {
      const snapshot = await service.list();
      if (revision !== readVersion.current) return;
      setConnections(snapshot);
      setListError("");
    } catch (reason) {
      if (revision === readVersion.current) setListError(warning(reason));
    }
  }, [service]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => void refresh(), 180);
    };
    void refresh();
    const unsubscribe = service.subscribe(schedule);
    const resumed = AppState.addEventListener("change", state => { if (state === "active") schedule(); });
    if (Platform.OS === "web") window.addEventListener("online", schedule);
    const retry = setInterval(schedule, 45_000);
    return () => {
      readVersion.current++;
      clearInterval(retry);
      if (pending) clearTimeout(pending);
      unsubscribe();
      resumed.remove();
      if (Platform.OS === "web") window.removeEventListener("online", schedule);
    };
  }, [refresh, service]);

  useEffect(() => {
    setResults([]);
    setSearchError("");
    const query = search.trim();
    if (section !== "Search" || query.length < 3) {
      setSearching(false);
      return;
    }
    let current = true;
    setSearching(true);
    const timer = setTimeout(() => {
      void service.search(query).then(rows => {
        if (current) setResults(rows);
      }).catch(reason => {
        if (current) setSearchError(warning(reason));
      }).finally(() => { if (current) setSearching(false); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [search, section, service]);

  async function perform(action: () => Promise<string>, close = false) {
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    setActionError("");
    setNotice("");
    try {
      const message = await action();
      if (!mounted.current) return;
      setNotice(message);
      if (close) setSelected(null);
      await refresh();
    } catch (reason) {
      if (!mounted.current) return;
      setActionError(warning(reason));
      await refresh();
    } finally {
      workingRef.current = false;
      if (mounted.current) setWorking(false);
    }
  }

  function show(selection: Selection) {
    setActionError("");
    setConfirmRemoval(false);
    setSelected(selection);
  }

  const activeRequests = connections?.requests ?? [];
  const rows: Entry[] = section === "Friends" ? connections?.friends ?? []
    : section === "Incoming" || section === "Sent" ? activeRequests.filter(r => r.direction === section.toLowerCase()) : [];
  const friends = useMemo(() => new Set(connections?.friends.map(f => f.person.finora_id)), [connections]);
  const canShare = Platform.OS !== "web" || typeof navigator.share === "function";

  return (
    <View style={{ gap: 16 }}>
      <Row style={{ flexWrap: "wrap" }}>
        {sections.map(tab => <Chip key={tab} label={tab} selected={section === tab} onPress={() => {
          setSection(tab); setNotice(""); setActionError("");
        }} />)}
      </Row>
      {!!notice && <T accessibilityLiveRegion="polite">{notice}</T>}
      {!selected && !!actionError && <T accessibilityRole="alert">{actionError}</T>}
      {!!listError && <Card style={{ gap: 10 }}>
        <T accessibilityRole="alert">{listError}</T>
        <Row style={{ flexWrap: "wrap" }}>
          <Button title="Refresh connections" small variant="secondary" onPress={() => void refresh()} />
          <Button title="Open online account settings" small variant="ghost" onPress={openAccount} />
        </Row>
      </Card>}
      {section === "Search" ? (
        <Card style={{ gap: 12 }}>
          <Field label="Username or Finora ID" value={search} onChangeText={setSearch} placeholder="Enter at least 3 characters" />
          {searching && <T muted>Searching…</T>}
          {!!searchError && <T accessibilityRole="alert">{searchError}</T>}
          {!searching && !searchError && search.trim().length >= 3 && results.length === 0 && <T muted>No matching people.</T>}
          {results.map(person => <PersonRow key={person.finora_id} person={person}
            subtitle={friends.has(person.finora_id) ? "Already friends" : undefined} open={() => show({ section: "Search", person })} />)}
        </Card>
      ) : section === "Invitations" ? (
        <Card style={{ gap: 12 }}>
          <SectionTitle title="Invite a friend" />
          <T muted>Each invitation can be used once within seven days.</T>
          <Button title="Create invitation link" disabled={working} onPress={() => void perform(async () => {
            const newUrl = friendInviteUrl(await service.invite());
            setShareUrl(newUrl);
            return "Invitation ready to share.";
          })} />
          {!!shareUrl && <>
            <InvitationQr url={shareUrl} />
            <T selectable>{shareUrl}</T>
            {canShare && <Button title="Share invitation" variant="secondary" onPress={() => void (async () => {
              try {
                if (Platform.OS === "web") await navigator.share({ title: "Connect with me on Finora", url: shareUrl });
                else await Share.share({ message: shareUrl });
              } catch (reason) {
                if (!(reason instanceof Error && reason.name === "AbortError")) {
                  setActionError("Could not open sharing. Select the link to copy it.");
                }
              }
            })()} />}
          </>}
          <SectionTitle title="Use an invitation" />
          <Field label="Invitation link or code" value={inviteInput} onChangeText={setInviteInput} />
          <Button title="Use invitation" variant="secondary" disabled={working || !inviteInput.trim()} onPress={() => void perform(async () => {
            const code = readFriendInvite(inviteInput);
            if (!code) throw new Error("Enter a valid invitation link or code.");
            const outcome = await service.redeem(code);
            if (mounted.current) {
              setInviteInput("");
              onInviteUsed();
            }
            return outcomeText[outcome];
          })} />
        </Card>
      ) : (
        <Card style={{ gap: 12 }}>
          <SectionTitle title={section === "Friends" ? "Your friends" : section === "Incoming" ? "Incoming requests" : "Sent requests"} />
          {!connections && !listError && <T muted>Loading connections…</T>}
          {!!connections && !rows.length && <T muted>{section === "Friends" ? "Search by username or Finora ID to connect." : "No pending requests."}</T>}
          {rows.map(row => <PersonRow key={row.id} person={row.person}
            open={() => show({ section, id: row.id, person: row.person })} />)}
        </Card>
      )}
      {selected && (
        <Sheet title={selected.person.display_name} subtitle={"@" + selected.person.username}
          onClose={() => { if (!working) { setSelected(null); setActionError(""); } }}>
          <T selectable>Finora ID {selected.person.finora_id}</T>
          {!!actionError && <T accessibilityRole="alert">{actionError}</T>}
          {selected.section === "Search" && (friends.has(selected.person.finora_id) ? <T muted>Already friends</T> :
            <Button title="Send friend request" disabled={working} onPress={() => void perform(async () =>
              outcomeText[await service.send(selected.person.finora_id)], true)} />)}
          {selected.section === "Incoming" && selected.id && <>
            <Button title="Accept request" disabled={working} onPress={() => void perform(async () => {
              await service.resolve(selected.id!, "accepted"); return "Friend request accepted.";
            }, true)} />
            <Button title="Reject request" variant="secondary" disabled={working} onPress={() => void perform(async () => {
              await service.resolve(selected.id!, "rejected"); return "Friend request rejected.";
            }, true)} />
          </>}
          {selected.section === "Sent" && selected.id &&
            <Button title="Cancel request" variant="secondary" disabled={working} onPress={() => void perform(async () => {
              await service.resolve(selected.id!, "cancelled"); return "Friend request cancelled.";
            }, true)} />}
          {selected.section === "Friends" && selected.id && (confirmRemoval ? <>
            <T>Remove {selected.person.display_name} from your friends?</T>
            <Button title="Confirm removal" disabled={working} onPress={() => void perform(async () => {
              await service.remove(selected.id!); return "Friend removed.";
            }, true)} />
            <Button title="Keep friend" variant="ghost" disabled={working} onPress={() => setConfirmRemoval(false)} />
          </> : <Button title="Remove friend" variant="secondary" onPress={() => setConfirmRemoval(true)} />)}
        </Sheet>
      )}
    </View>
  );
}

function PersonRow({ person, open, subtitle }: { person: Person; open: () => void; subtitle?: string }) {
  const initials = person.display_name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
  return (
    <Row style={{ flexWrap: "wrap" }}>
      <Avatar initials={initials} color="#e4e7d6" />
      <View style={{ flex: 1, minWidth: 125 }}>
        <T>{person.display_name}</T>
        <T muted>{subtitle ?? "@" + person.username}</T>
      </View>
      <Button title={"View " + person.display_name} small variant="ghost" onPress={open} />
    </Row>
  );
}
