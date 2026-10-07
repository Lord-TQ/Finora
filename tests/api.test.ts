import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi } from '../server/app';
import { emptyState, removeDemoData } from '../src/empty';
import { createState } from './fixtures';

test('accounts, private isolation, shared memberships, ledger validation, and session security', async t => {
  const { app, db } = createApi({ disableLimits: true });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  t.after(() => { server.close(); db.close(); });
  async function call(path: string, method = 'GET', body?: unknown, token = '', extra: Record<string, string> = {}) {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-Finora-Client': 'native', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, data: await res.json() as any, headers: res.headers };
  }
  const a = await call('/auth/register', 'POST', { name: 'Account A', email: 'a@example.test', password: 'first-test-password-123!' });
  const b = await call('/auth/register', 'POST', { name: 'Account B', email: 'b@example.test', password: 'second-test-password-123!' });
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  const ta = a.data.token, tb = b.data.token;
  const privateA = (await call('/workspaces', 'GET', undefined, ta)).data.workspaces[0];
  await t.test('no dummy values and unauthorized accounts cannot access private workspaces', async () => {
    const saved = await call(`/workspaces/${privateA.id}`, 'GET', undefined, ta);
    assert.equal(saved.data.state.expenses.length, 0); assert.equal(saved.data.state.goals.length, 0); assert.equal(saved.data.state.users.length, 1);
    assert.ok(Object.values(saved.data.state.budgets).every(v => v === 0));
    assert.equal((await call(`/workspaces/${privateA.id}`, 'GET', undefined, tb)).status, 404);
    assert.equal((await call('/workspaces')).status, 401);
  });
  await t.test('passwords are hashed; bad logins and duplicate accounts are rejected', async () => {
    const row = db.prepare('SELECT password_hash,salt FROM accounts WHERE id=?').get(a.data.user.id) as any;
    assert.equal(row.password_hash.length, 128); assert.notEqual(row.password_hash, 'first-test-password-123!');
    assert.equal((await call('/auth/login', 'POST', { email: 'a@example.test', password: 'wrong-password' })).status, 401);
    assert.equal((await call('/auth/register', 'POST', { name: 'Duplicate', email: 'a@example.test', password: 'first-test-password-123!' })).status, 409);
    assert.equal((await call('/auth/register', 'POST', { name: 'Short', email: 'short@example.test', password: '123' })).status, 400);
  });
  await t.test('browser session cookie is HttpOnly and the token is never returned to web JavaScript', async () => {
    const web = await call('/auth/login', 'POST', { email: 'a@example.test', password: 'first-test-password-123!' }, '', { 'X-Finora-Client': 'web', Origin: 'http://localhost:8081' });
    assert.equal(web.status, 200); assert.equal(web.data.token, undefined); const cookie = web.headers.get('set-cookie')!;
    assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Lax/i);
    assert.equal((await call('/auth/me', 'GET', undefined, '', { Cookie: cookie.split(';')[0] })).status, 200);
    assert.equal((await call('/auth/login', 'POST', {}, '', { Origin: 'https://evil.example' })).status, 403);
  });
  const shared = (await call('/workspaces', 'POST', { name: 'Shared space' }, ta)).data.workspace;
  await t.test('social access requires an invitation; old invitation codes can be revoked', async () => {
    assert.equal((await call(`/workspaces/${shared.id}`, 'GET', undefined, tb)).status, 404);
    const invite = await call(`/workspaces/${shared.id}/invite`, 'POST', {}, ta);
    assert.equal((await call('/workspaces/join', 'POST', { code: invite.data.code }, tb)).status, 200);
    const joined = await call(`/workspaces/${shared.id}`, 'GET', undefined, tb);
    assert.equal(joined.data.state.users.length, 2);
    assert.equal((await call(`/workspaces/${shared.id}/invite`, 'POST', {}, tb)).status, 403);
    await call(`/workspaces/${shared.id}/invite`, 'DELETE', {}, ta);
    assert.equal((await call('/workspaces/join', 'POST', { code: invite.data.code }, tb)).status, 404);
  });
  await t.test('shared expenses persist for both users and concurrent overwrites are rejected', async () => {
    const current = (await call(`/workspaces/${shared.id}`, 'GET', undefined, ta)).data;
    current.state.expenses.push({ id: 'dinner', title: 'Shared dinner', amount: 10000, category: 'Food & drinks', date: '2026-09-10', paidBy: a.data.user.id, splits: [{ userId: a.data.user.id, amount: 5000 }, { userId: b.data.user.id, amount: 5000 }], note: '', method: 'UPI' });
    const write = await call(`/workspaces/${shared.id}`, 'PUT', { revision: current.workspace.revision, state: current.state }, ta);
    assert.equal(write.status, 200);
    assert.equal((await call(`/workspaces/${shared.id}`, 'GET', undefined, tb)).data.state.expenses[0].title, 'Shared dinner');
    assert.equal((await call(`/workspaces/${shared.id}`, 'PUT', { revision: current.workspace.revision, state: current.state }, tb)).status, 409);
    assert.equal((await call(`/workspaces/${shared.id}/members/${b.data.user.id}`, 'DELETE', {}, ta)).status, 409);
  });
  await t.test('server rejects inconsistent money, invalid member changes, and private savings in social data', async () => {
    const current = (await call(`/workspaces/${shared.id}`, 'GET', undefined, ta)).data;
    const bad = structuredClone(current.state); bad.expenses[0].amount = 9999;
    assert.equal((await call(`/workspaces/${shared.id}`, 'PUT', { revision: current.workspace.revision, state: bad }, ta)).status, 400);
    const changed = structuredClone(current.state); changed.users[1].name = 'Impersonation';
    assert.equal((await call(`/workspaces/${shared.id}`, 'PUT', { revision: current.workspace.revision, state: changed }, ta)).status, 403);
    const leak = structuredClone(current.state); leak.goals = [{ id: 'cash', name: 'Savings', saved: 100, target: 0, date: '', emoji: '💵', color: '#ddeeff', kind: 'cash' }];
    assert.equal((await call(`/workspaces/${shared.id}`, 'PUT', { revision: current.workspace.revision, state: leak }, ta)).status, 400);
  });
  await t.test('removed members lose API access and historical identities are preserved', async () => {
    const current = (await call(`/workspaces/${shared.id}`, 'GET', undefined, ta)).data;
    current.state.expenses.push({ id: 'payment', title: 'Settlement', amount: 5000, category: 'Other', date: '2026-09-10', paidBy: b.data.user.id, splits: [{ userId: a.data.user.id, amount: 5000 }], note: '', method: 'Settlement' });
    assert.equal((await call(`/workspaces/${shared.id}`, 'PUT', { revision: current.workspace.revision, state: current.state }, ta)).status, 200);
    assert.equal((await call(`/workspaces/${shared.id}/members/${b.data.user.id}`, 'DELETE', {}, ta)).status, 200);
    assert.equal((await call(`/workspaces/${shared.id}`, 'GET', undefined, tb)).status, 404);
    assert.equal((await call(`/workspaces/${shared.id}`, 'GET', undefined, ta)).data.state.users.find((u: any) => u.id === b.data.user.id).archived, true);
  });
  await t.test('Google cannot be bypassed when not configured; logout invalidates sessions', async () => {
    assert.equal((await call('/auth/google', 'POST', { credential: 'not-a-google-token' })).status, 503);
    await call('/auth/logout', 'POST', {}, tb);
    assert.equal((await call('/auth/me', 'GET', undefined, tb)).status, 401);
  });
});

test('persistent database survives restart without creating sample records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finora-api-test-')), path = join(dir, 'test.sqlite');
  try { const first = createApi({ dbPath: path }); first.db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?,?,?)').run('test-account', 'persist@example.test', 'Persist', null, null, 'google-test-only', Date.now()); first.db.close(); const second = createApi({ dbPath: path }); assert.equal((second.db.prepare('SELECT name FROM accounts').get() as any).name, 'Persist'); assert.equal((second.db.prepare('SELECT count(*) as n FROM workspaces').get() as any).n, 0); second.db.close(); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('legacy cleanup removes samples while retaining real user additions', () => {
  const old = createState(); old.expenses.push({ id: 'real-entry', title: 'My real transaction', amount: 50000, category: 'Other', date: '2026-09-10', paidBy: 'me', splits: [{ userId: 'me', amount: 50000 }], note: '', method: 'Cash' });
  const cleaned = removeDemoData(old); assert.equal(cleaned.sample, false); assert.equal(cleaned.expenses.length, 1); assert.equal(cleaned.expenses[0].id, 'real-entry'); assert.equal(cleaned.goals.length, 0); assert.deepEqual(emptyState().expenses, []);
});
