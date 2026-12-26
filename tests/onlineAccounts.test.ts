import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createAccountService } from "../src/supabase/accounts";
import { publicSupabaseConfig } from "../src/supabase/publicConfig";

const url = "http://127.0.0.1:54321";
const key = "sb_publishable_finora_test";
const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");

test("Supabase accepts public config and rejects privileged keys and remote cleartext", () => {
  const legacyKey = (role: string) => [encode({ typ: "JWT" }), encode({ role }), "test"].join(".");
  assert.deepEqual(publicSupabaseConfig(url, key), { url, key });
  assert.equal(publicSupabaseConfig("https://finora.supabase.co", legacyKey("anon"))?.key, legacyKey("anon"));
  assert.equal(publicSupabaseConfig(url, legacyKey("service_role")), null);
  assert.equal(publicSupabaseConfig(url, "sb_secret_test"), null);
  assert.equal(publicSupabaseConfig("http://finora.supabase.co", key), null);
  assert.equal(publicSupabaseConfig(url + "?secret=value", key), null);
  assert.equal(publicSupabaseConfig(undefined, key), null);
});

type Account = { id: string; email: string; password: string; verified: boolean };
type RequestRecord = { resource: string; query: string; method: string; body: Record<string, unknown> };
function authFixture() {
  const accounts = new Map<string, Account>();
  const tokens = new Map<string, Account>();
  const profiles = new Map<string, { display_name: string; username: string; finora_id: string }>();
  const recovery = new Set<string>();
  const requests: RequestRecord[] = [];
  const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
    status, headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" },
  });
  const user = ({ id, email, verified }: Account) => ({
    id, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {},
    created_at: "2026-12-27T00:00:00Z", ...(verified ? { email_confirmed_at: "2026-12-27T00:00:00Z" } : {}),
  });
  function session(account: Account) {
    const access_token = [encode({ alg: "HS256", typ: "JWT" }),
      encode({ sub: account.id, exp: Math.floor(Date.now() / 1000) + 3600, serial: tokens.size }), "fixture"].join(".");
    tokens.set(access_token, account);
    return { access_token, refresh_token: "refresh-" + account.id, token_type: "bearer", expires_in: 3600, user: user(account) };
  }

  const fetchMock: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const target = new URL(request.url);
    const resource = target.pathname;
    const body = (request.method === "GET" ? {} : await request.json().catch(() => ({}))) as Record<string, unknown>;
    const email = body.email as string;
    const found = accounts.get(email);
    const token = request.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
    const actor = tokens.get(token);
    requests.push({ resource, query: target.search, method: request.method, body });
    switch (resource) {
      case "/auth/v1/signup": {
        const account = { id: "account-" + (accounts.size + 1), email, password: body.password as string, verified: false };
        accounts.set(email, account);
        return response({ user: user(account) });
      }
      case "/auth/v1/token":
        if (!found || found.password !== body.password) return response({ code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
        if (!found.verified) return response({ code: "email_not_confirmed", msg: "Email not confirmed" }, 400);
        return response(session(found));
      case "/auth/v1/resend":
        assert.equal(body.type, "signup");
        return response({});
      case "/auth/v1/recover":
        if (found) recovery.add(email);
        return response({});
      case "/auth/v1/verify":
        if (!found || (body.type === "email" ? body.token !== "123456"
          : body.type !== "recovery" || body.token !== "654321" || !recovery.delete(email))) {
          return response({ code: "otp_expired", msg: "Invalid or expired code" }, 400);
        }
        found.verified = true;
        return response(session(found));
      case "/auth/v1/user":
        assert.ok(actor);
        actor.password = body.password as string;
        return response({ user: user(actor) });
      case "/auth/v1/logout":
        assert.equal(target.searchParams.get("scope"), "local");
        tokens.delete(token);
        return response({});
      case "/rest/v1/profiles": {
        assert.ok(actor);
        if (request.method === "GET") {
          const profile = target.searchParams.get("id") === "eq." + actor.id ? profiles.get(actor.id) : undefined;
          return response(profile ? [profile] : []);
        }
        assert.ok(request.method === "POST" ? body.id === actor.id : target.searchParams.get("id") === "eq." + actor.id);
        const profile = { display_name: body.display_name as string, username: body.username as string, finora_id: "FN-" + actor.id };
        profiles.set(actor.id, profile);
        return response(profile);
      }
      default:
        throw new Error("Unexpected network request " + resource);
    }
  };
  return { fetchMock, requests };
}

test("online account lifecycle isolates profiles and sends only authentication and profile fields", async () => {
  const fixture = authFixture();
  const ledgerKey = "finora.device.v2";
  const privateLedger = JSON.stringify({ expenses: [{ title: "PRIVATE_LEDGER_SENTINEL", amount: 12345 }], budgets: { Home: 678 } });
  const persisted = new Map([[ledgerKey, privateLedger]]);
  const readKeys: string[] = [], writeKeys: string[] = [];
  const storage = {
    getItem(key: string) { readKeys.push(key); return persisted.get(key) ?? null; },
    setItem(key: string, value: string) { writeKeys.push(key); persisted.set(key, value); },
    removeItem(key: string) { writeKeys.push(key); persisted.delete(key); },
  };
  const createService = () => createAccountService(createClient(url, key, {
    global: { fetch: fixture.fetchMock },
    auth: { storage, storageKey: "finora-test-session", detectSessionInUrl: false, autoRefreshToken: false, flowType: "pkce" },
  }));
  const a = "a@example.test", b = "b@example.test";
  const service = createService();
  assert.equal(await service.restoreSession(), null);
  assert.equal(await service.register(a, "test-password-a"), null);
  await assert.rejects(service.signIn(a, "test-password-a"), { code: "email_not_confirmed" });
  await service.sendVerificationCode(a);
  await assert.rejects(service.verifyCode(a, "000000", "email"), { code: "otp_expired" });
  const aSession = await service.verifyCode(a, "123456", "email");
  const aId = aSession.user.id;
  assert.equal(await service.readProfile(aId), null);
  await service.saveProfile(aId, " A Example ", "A_USER", false);
  await service.saveProfile(aId, "A Changed", "a_user", true);

  const restored = createService();
  assert.equal((await restored.restoreSession())?.user.id, aId);
  assert.equal((await restored.readProfile(aId))?.display_name, "A Changed");
  await restored.signOut();
  assert.equal(await restored.restoreSession(), null);
  const aLogin = await restored.signIn(a, "test-password-a");
  assert.equal(aLogin.user.id, aId);
  await restored.signOut();

  await restored.register(b, "test-password-b");
  const bId = (await restored.verifyCode(b, "123456", "email")).user.id;
  await restored.saveProfile(bId, "B Example", "b_user", false);
  assert.notEqual(bId, aId);
  assert.equal((await restored.restoreSession())?.user.id, bId);
  assert.equal(await restored.readProfile(aId), null);
  assert.equal((await restored.readProfile(bId))?.username, "b_user");
  await restored.signOut();

  await restored.requestPasswordReset(a);
  await assert.rejects(restored.verifyCode(a, "123456", "recovery"), { code: "otp_expired" });
  assert.equal((await restored.verifyCode(a, "654321", "recovery")).user.id, aId);
  await restored.updatePassword("replacement-password");
  await restored.signOut();
  await assert.rejects(restored.signIn(a, "test-password-a"), { code: "invalid_credentials" });
  assert.equal((await restored.signIn(a, "replacement-password")).user.id, aId);
  await restored.signOut();

  assert.equal(persisted.get(ledgerKey), privateLedger);
  assert.ok([...readKeys, ...writeKeys].every(key => key !== ledgerKey));
  assert.ok(fixture.requests.every(request => request.resource.startsWith("/auth/v1/") || request.resource === "/rest/v1/profiles"));
  for (const { resource, body } of fixture.requests.filter(request => request.resource === "/rest/v1/profiles")) {
    assert.ok(Object.keys(body).every(field => ["id", "display_name", "username"].includes(field)), resource);
  }
  assert.doesNotMatch(JSON.stringify(fixture.requests), /PRIVATE_LEDGER_SENTINEL|"expenses"|"budgets"|"settlements"/);
});
