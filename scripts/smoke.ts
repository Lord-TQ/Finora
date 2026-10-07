import { createRequire } from 'node:module';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createApi } from '../server/app';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

async function main() {
  const { app, db } = createApi({ disableLimits: true });
  const api = app.listen(0, '127.0.0.1'); await once(api, 'listening');
  const port = (api.address() as any).port;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors: string[] = [], artifacts = resolve('artifacts'); mkdirSync(artifacts, { recursive: true });
  async function context() { const c = await browser.newContext({ viewport: { width: 1512, height: 1080 } }); await c.route('http://localhost:3001/api/**', async (route: any) => { const url = route.request().url().replace('http://localhost:3001', `http://127.0.0.1:${port}`); const response = await route.fetch({ url }); await route.fulfill({ response }); }); return c; }
  const a = await context(), b = await context(), page = await a.newPage(), other = await b.newPage();
  for (const p of [page, other]) p.on('pageerror', (e: Error) => { errors.push(e.message); console.error(e.message); });
  async function nav(p: any, label: string) { await p.getByRole('button', { name: label, exact: true }).first().click(); }
  async function register(p: any, name: string, email: string) {
    await p.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 120000 });
    await nav(p, 'Create an account');
    await p.getByRole('textbox', { name: 'Full name', exact: true }).fill(name);
    await p.getByRole('textbox', { name: 'Email address', exact: true }).fill(email);
    await p.getByLabel('Password', { exact: true }).fill('Ui-test-password-123!');
    await nav(p, 'Create account');
    await p.getByText(`Hello, ${name}`).waitFor();
  }
  async function saved(p: any) { await p.getByText('Saving…', { exact: true }).waitFor({ state: 'hidden' }); }
  try {
    await page.goto('http://localhost:8081', { waitUntil: 'networkidle', timeout: 120000 });
    await page.getByText('Welcome to Finora', { exact: true }).waitFor();
    await page.screenshot({ path: resolve(artifacts, 'finora-login.png') });
    await register(page, 'Avery', 'avery@example.test');
    assert.equal(await page.getByText('A little inspiration:', { exact: false }).count(), 0);
    assert.equal(await page.getByText('Blue Tokai Coffee', { exact: true }).count(), 0);
    await page.getByText('Money Saved', { exact: true }).waitFor();
    await page.screenshot({ path: resolve(artifacts, 'finora-empty-dashboard.png') });
    await nav(page, 'Groups'); await nav(page, 'Add friend');
    await page.getByRole('textbox', { name: 'Friend’s name' }).fill('Private contact');
    await page.getByRole('button', { name: 'Add friend', exact: true }).last().click(); await saved(page);
    await page.getByText('Private contact', { exact: true }).waitFor();
    await nav(page, 'New group'); await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Private group');
    await nav(page, 'Private contact'); await nav(page, 'Create group'); await saved(page);
    await nav(page, 'Open Private group'); await nav(page, 'Remove group'); await nav(page, 'Confirm'); await saved(page);
    await page.getByRole('button', { name: 'Open Private group' }).waitFor({ state: 'hidden' });
    await nav(page, 'Remove Private contact'); await nav(page, 'Confirm'); await saved(page);
    await page.getByText('No contacts yet', { exact: true }).waitFor();
    await nav(page, 'Monthly Expenses'); await nav(page, 'Add monthly expense');
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Internet bill');
    await page.getByRole('textbox', { name: 'Monthly amount (₹)' }).fill('799');
    await nav(page, 'Save recurring bill'); await saved(page); await page.getByText('Internet bill', { exact: true }).first().waitFor();
    await nav(page, 'Remove Internet bill'); await nav(page, 'Confirm'); await saved(page);
    await nav(page, 'Savings');
    for (const [kind, name, amount] of [['Mutual funds', 'Index fund', '15000'], ['Online savings', 'Bank savings', '5000'], ['Cash savings', 'Cash wallet', '800']]) {
      await nav(page, 'Add savings'); await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
      await nav(page, kind); await page.getByRole('textbox', { name: kind === 'Mutual funds' ? 'Current fund value (₹)' : 'Current balance (₹)' }).fill(amount);
      await nav(page, 'Save savings record'); await saved(page); await page.getByText(name, { exact: true }).waitFor();
    }
    await page.screenshot({ path: resolve(artifacts, 'finora-savings-types.png') });
    await page.getByRole('button', { name: 'Update balance', exact: true }).first().click();
    await page.getByRole('textbox', { name: 'Amount (₹)' }).fill('0'); await nav(page, 'Save amount'); await saved(page);
    await page.getByRole('button', { name: 'Remove savings', exact: true }).first().click(); await nav(page, 'Confirm'); await saved(page);
    await page.getByText('Index fund', { exact: true }).waitFor({ state: 'hidden' });
    await nav(page, 'Expenses'); await nav(page, 'Add expense');
    await page.getByRole('textbox', { name: 'What was it for?' }).fill('Private-only purchase');
    await page.getByRole('textbox', { name: 'Total amount (₹)' }).fill('321.50'); await nav(page, 'Save expense'); await saved(page);
    await page.reload({ waitUntil: 'networkidle' }); await nav(page, 'Expenses'); await page.getByText('Private-only purchase', { exact: true }).waitFor();
    await nav(page, 'Social'); await page.getByRole('textbox', { name: 'Space name' }).fill('Roommates'); await nav(page, 'Create social space');
    await page.getByText('Hello, Avery').waitFor(); await nav(page, 'Groups'); await nav(page, 'Create invitation code');
    const inviteField = page.getByRole('textbox', { name: 'Invite code', exact: true }); await inviteField.waitFor(); const code = await inviteField.inputValue();
    await register(other, 'Morgan', 'morgan@example.test'); await nav(other, 'Social');
    await other.getByRole('textbox', { name: 'Invitation code', exact: true }).fill(code); await nav(other, 'Join social space'); await other.getByText('Hello, Morgan').waitFor();
    await nav(other, 'Expenses'); await nav(other, 'Add expense');
    await other.getByRole('textbox', { name: 'What was it for?' }).fill('Shared groceries');
    await other.getByRole('textbox', { name: 'Total amount (₹)' }).fill('100'); await nav(other, 'Save expense'); await saved(other);
    await nav(page, 'Expenses'); await page.getByText('Shared groceries', { exact: true }).waitFor({ timeout: 20000 });
    assert.equal(await page.getByText('Private-only purchase', { exact: true }).count(), 0);
    assert.equal(await other.getByText('Private-only purchase', { exact: true }).count(), 0);
    await nav(other, 'Personal'); await nav(other, 'Expenses'); assert.equal(await other.getByText('Private-only purchase', { exact: true }).count(), 0); assert.equal(await other.getByText('Shared groceries', { exact: true }).count(), 0);
    await nav(page, 'Groups'); await nav(page, 'Remove Morgan'); await nav(page, 'Confirm');
    await page.getByRole('button', { name: 'Remove Morgan', exact: true }).waitFor({ state: 'hidden' });
    await nav(page, 'Delete social space'); await nav(page, 'Confirm'); await page.getByText('Better together.', { exact: true }).waitFor();
    await nav(page, 'Personal'); await nav(page, 'My account');
    await page.getByRole('textbox', { name: 'Your name', exact: true }).fill('Avery Updated'); await nav(page, 'Save profile'); await page.getByText('Profile updated.', { exact: true }).waitFor(); await nav(page, 'Close dialog');
    await page.setViewportSize({ width: 390, height: 844 }); await nav(page, 'Monthly Expenses');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: resolve(artifacts, 'finora-monthly-mobile.png') });
    await nav(page, 'My account'); await nav(page, 'Sign out'); await page.getByText('Welcome to Finora', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: empty signup, private contact/group removal, monthly bills, three savings types, zero balance, deletion, persistence, private/social isolation, two-user shared edits, member removal, space deletion, account profile, mobile layout, logout.');
  } catch (e) { console.error((await page.locator('body').innerText()).slice(0, 6000)); await page.screenshot({ path: resolve(artifacts, 'test-failure.png') }); throw e; }
  finally { await browser.close(); api.close(); db.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });

