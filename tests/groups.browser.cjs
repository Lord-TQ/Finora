const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { chromium } = require(process.env.FINORA_TEST_PLAYWRIGHT || "playwright");

const root = path.resolve(process.env.FINORA_TEST_WEB_BUILD || "dist");
const port = Number(process.env.FINORA_TEST_WEB_PORT || 54321);
const source = `http://127.0.0.1:${port}`;
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, source).pathname;
    const file = path.resolve(root, pathname === "/" ? "index.html" : `.${pathname}`);
    if (!file.startsWith(root + path.sep)) { response.writeHead(404).end(); return; }
    response.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : "text/html");
    response.end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
const token = data => Buffer.from(JSON.stringify(data)).toString("base64url");

(async () => {
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  const browser = await chromium.launch({ executablePath: process.env.FINORA_TEST_BROWSER, headless: true });
  try {
    const desktop = process.env.FINORA_TEST_DESKTOP === "1";
    const page = await browser.newPage({ viewport: desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 }, isMobile: !desktop });
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => console.error("Browser error", error));
    const sent = [];
    const groups = [];
    let published;
    let pendingPayment;
    const payee = randomUUID();
    const incomingRequest = { id: randomUUID(), self_requested: false, requester: "Verified Friend", recipient: "First account",
      amount: 15000, reason: "Dinner share", currency: "INR", state: "pending", upi: null,
      expires_at: "2030-01-01T00:00:00Z", created_at: "2026-12-27T12:00:00Z" };
    const imports = new Map();
    const friend = { username: "verified_friend", display_name: "Verified Friend", finora_id: "FN-VERIFIED-FRIEND", avatar_url: null };
    const inviteCode = "61b88936-5449-49ae-9a9a-79e68cb55e97";
    let linkedGroup;
    let aliceFetch;
    let pauseAlice = false;
    const accounts = new Map();
    const profiles = new Map();
    const sessions = new Map();
    await page.route(/\/(auth|rest)\/v1\//, async route => {
      const request = route.request();
      const url = new URL(request.url());
      let body = request.postDataJSON() ?? {};
      const key = (request.headers().authorization ?? "").replace(/^Bearer /i, "");
      const account = sessions.get(key);
      sent.push({ path: url.pathname, body });
      const respond = (json, status = 200) => route.fulfill({ json, status });
      if (url.pathname === "/auth/v1/signup") {
        const user = { id: "fixture-" + accounts.size, email: body.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
        accounts.set(body.email, user);
        return respond({ user });
      }
      if (url.pathname === "/auth/v1/verify") {
        const user = accounts.get(body.email);
        assert.equal(body.type, "email");
        assert.equal(body.token, "123456");
        assert.ok(user);
        const access_token = [token({ alg: "HS256" }), token({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 }), "fixture"].join(".");
        sessions.set(access_token, user);
        return respond({ user, access_token, refresh_token: "refresh-" + user.id, token_type: "bearer", expires_in: 3600 });
      }
      if (url.pathname === "/auth/v1/logout") {
        sessions.delete(key);
        return respond({});
      }
      if (url.pathname === "/rest/v1/profiles") {
        assert.ok(account);
        const profile = profiles.get(account.id);
        if (request.method() === "GET") return respond(profile ? [profile] : []);
        assert.equal(body.id, account.id);
        assert.deepEqual(Object.keys(body).sort(), ["display_name", "id", "username"]);
        const row = { display_name: body.display_name, username: body.username, finora_id: "FN-" + account.id };
        profiles.set(account.id, row);
        return respond(row);
      }
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        assert.ok(account);
        let command = url.pathname.split("/").at(-1);
        if(command==="apply_finora_shared_operation") {
          command=body.command;
          const operation=body.operation_id;
          body={...body.payload};
          if(command==="create_finora_settlement") body.operation=operation;
        }
        switch (command) {
          case "list_finora_connections":
            return respond({ friends: account.id === "fixture-0" ? [{ id: "a2057ca0-ab92-4a43-b91a-1a98a72a1095", person: friend }] : [], requests: [] });
          case "finora_payment_requests":
            return respond(account.id === "fixture-0" && !body.group_key ? [incomingRequest] : []);
          case "respond_finora_payment_request":
            assert.deepEqual(body, { request_key: incomingRequest.id, action: "accepted" });
            Object.assign(incomingRequest, { state: "accepted", upi: "payee@bank" });
            return respond(null);
          case "finora_shared_balances":
            assert.equal(body.group_key, null);
            return respond([{ id: payee, name: "Verified Friend", amount: -45000, self: false, payable: true }]);
          case "finora_settlement_history":
            return respond(pendingPayment ? [pendingPayment] : []);
          case "create_finora_settlement":
            assert.deepEqual({ ...body, operation: undefined }, { recipient: payee, payment_amount: 10000, group_key: null, operation: undefined });
            assert.match(body.operation,/^[a-f0-9]{64}$/);
            pendingPayment = { id: randomUUID(), sender: "First account", recipient: "Verified Friend", amount: 10000,
              status: "pending", created_at: "2026-12-27T12:00:00Z", resolved_at: null, self_sent: true, self_received: false };
            return respond(pendingPayment.id);
          case "list_finora_shared_expenses":
            return respond([]);
          case "finora_shared_expense_publication":
            return respond(published?.id ?? null);
          case "save_finora_shared_expense": {
            assert.equal(published, undefined);
            assert.deepEqual(body.details, { title: "Dinner", amount: 90000, category: "Food & drinks", spent_on: body.details.spent_on, split_method: "equal" });
            assert.deepEqual(body.shares.map(row => row.amount), [45000, 45000]);
            const ids = body.shares.map(row => row.finora_id);
            published = { ...body.details, id: randomUUID(), revision: 1, editable: true, unread: false, cancelled: false,
              payer: ids[0], payer_name: "First account", history: [], shares: body.shares.map((row, i) => ({ ...row,
                participant_id: randomUUID(), name: i ? "Verified Friend" : "First account", self: i === 0, acknowledged: false })) };
            return respond(published.id);
          }
          case "get_finora_shared_expense":
            assert.equal(body.expense_key, published.id);
            return respond(published);
          case "list_finora_groups": {
            if (account.id === "fixture-0" && pauseAlice) await new Promise(resolve => { aliceFetch = resolve; });
            return respond({ groups: groups.filter(group => group.access.has(account.id)).map(group => ({ ...group.row, role: group.access.get(account.id) })), invitations: [] });
          }
          case "list_finora_group_members": {
            const group = groups.find(group => group.row.id === body.group_key);
            assert.ok(group.access.has(account.id));
            return respond([...group.access.entries()].map(([id, role]) => {
              const profile = profiles.get(id);
              return { id: id === "fixture-0" ? "21227a48-db10-4b2e-a517-34adcb993c1f" : "4111a7ab-7bfc-4fe9-bf45-cbde9d1282c0", role,
                self: id === account.id, person: { ...profile, avatar_url: null } };
            }));
          }
          case "create_finora_group": {
            assert.deepEqual(Object.keys(body.payload).sort(), ["color", "description", "emoji", "end_date", "kind", "name", "start_date"]);
            if (body.import_key) {
              assert.match(body.import_key, /^[a-f0-9]{64}$/);
              assert.deepEqual(body.friend_codes, [friend.finora_id]);
              if (imports.has(body.import_key)) return respond(imports.get(body.import_key));
            }
            const id = randomUUID();
            groups.push({ row: { id, ...body.payload, revision: 1 }, access: new Map([[account.id, "owner"]]) });
            if (body.import_key) imports.set(body.import_key, id);
            return respond(id);
          }
          case "edit_finora_group": {
            const group = groups.find(group => group.row.id === body.group_key);
            assert.equal(group.access.get(account.id), "owner");
            assert.equal(body.expected_revision, group.row.revision);
            Object.assign(group.row, body.payload, { revision: group.row.revision + 1 });
            return respond(null);
          }
          case "create_finora_group_link":
            linkedGroup = groups.find(group => group.row.id === body.group_key);
            return respond(inviteCode);
          case "preview_finora_group_link":
            assert.equal(body.invite_code, inviteCode);
            return respond({ name: linkedGroup.row.name, kind: linkedGroup.row.kind, expires_at: "2027-01-15T00:00:00Z" });
          case "respond_finora_group_invitation":
            assert.equal(account.id, "fixture-1");
            assert.deepEqual(body, { invite_code: inviteCode, decision: "accepted" });
            linkedGroup.access.set(account.id, "member");
            return respond(linkedGroup.row.id);
        }
      }
      throw new Error("Unexpected request " + url.pathname);
    });

    const button = name => page.getByRole("button", { name, exact: true });
    const field = label => page.getByLabel(label, { exact: true });
    const open = async () => {
      await button("Open settings").click();
      await button("Manage online account").click();
    };
    async function register(email, displayName, username) {
      await button("Create an account").click();
      await field("Email address").fill(email);
      await field("Password").fill("generated-test-password");
      await button("Create account").click();
      await field("Email code").fill("123456");
      await button("Verify email").click();
      await field("Display name").fill(displayName);
      await field("Username").fill(username);
      await button("Save online profile").click();
      await page.getByText("Online profile saved.", { exact: true }).waitFor();
    }

    await page.goto(source);
    await button("Add expense").first().click();
    await field("What was it for?").fill("PRIVATE_LEDGER_SENTINEL");
    await field("Total amount (₹)").fill("120.23");
    await button("Save expense").click();
    await button("View expense PRIVATE_LEDGER_SENTINEL").first().waitFor();
    await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem("finora.device.v2"));
      state.users.push({ id: "private-contact-id", name: "Private Local Contact", initials: "PL", color: "#729d79" });
      state.users.push({ id: "unmatched-contact-id", name: "Unmatched Local Contact", initials: "UL", color: "#729d79" });
      state.groups.push({ id: "private-local-group-id", kind: "group", name: "Local group", emoji: "🏡", color: "#729d79",
        members: ["me", "private-contact-id", "unmatched-contact-id"] });
      localStorage.setItem("finora.device.v2", JSON.stringify(state));
    });
    await page.reload();
    await button("View expense PRIVATE_LEDGER_SENTINEL").first().waitFor();
    const before = await page.evaluate(() => localStorage.getItem("finora.device.v2"));
    assert.equal(sent.length, 0);

    await open();
    await register("a@example.test", "First account", "first_account");
    const text = value => page.getByText(value, { exact: true });
    const navigate = async label => {
      const close = button("Close dialog");
      if (await close.isVisible()) await close.click();
      await button(label).first().click();
    };
    await navigate("Overview");
    await button("View expense PRIVATE_LEDGER_SENTINEL").first().click();
    assert.equal(published, undefined);
    await button("Notify friends").click();
    await field("Shared title").fill("Dinner");
    if (desktop) {
      await field("Shared title").focus();
      await page.keyboard.press("Tab");
      assert.ok(await field("Shared total (₹)").evaluate(element => element === document.activeElement));
    }
    await field("Shared total (₹)").fill("900");
    await button("Verified Friend").click();
    await button("Review sharing").click();
    await text("Review what you’ll share").waitFor();
    assert.equal(published, undefined);
    await page.context().setOffline(true);
    await button("Confirm and share").click();
    await text("Saved on this device. Finora will retry when connected.").waitFor();
    assert.equal(published,undefined);
    await page.context().setOffline(false);
    await page.reload();
    await button("Open settings").click();
    await button("Review change").click();
    await button("Retry sync").click();
    await text("No queued changes.").waitFor();
    assert.ok(published);
    await navigate("Overview");
    await button("View expense PRIVATE_LEDGER_SENTINEL").first().click();
    await button("Notify friends").click();
    await text("Paid by First account · equal split").waitFor();
    await button("Close dialog").click();
    await button("Close dialog").click();
    await navigate("Expenses");
    await button("Outside groups").click();
    await button("View shared balances and payments").click();
    await button("Record payment to Verified Friend").click();
    await field("Payment amount (₹)").fill("100");
    await button("Record pending payment").click();
    await button("Cancel pending payment").waitFor();
    await text("You owe ₹450.00 · You are owed ₹0.00").waitFor();
    await button("View request from Verified Friend").click();
    await button("Accept payment request").click();
    await field("Verified recipient UPI ID").waitFor();
    assert.equal(await button("Open UPI app").isDisabled(), true);
    await button("Close dialog").click();
    const writes = () => sent.filter(entry => entry.path === "/rest/v1/rpc/create_finora_group");
    await navigate("Groups");
    await button("Open Local group").waitFor();
    assert.equal(writes().length, 0);
    await button("Preview import of Local group").click();
    await page.getByText("Unmatched Local Contact · Unmatched").waitFor();
    assert.equal(writes().length, 0);
    await button("Match Private Local Contact").click();
    await button("Verified Friend · @verified_friend").click();
    await button("Review sharing").click();
    await text("Confirm what you’ll share").waitFor();
    assert.equal(writes().length, 0);
    await button("Confirm and create collaborative copy").click();
    await button("Edit group").waitFor();
    assert.equal(writes().length, 1);
    await button("Back to groups").click();
    await button("Open Local group").waitFor();
    await button("Open collaborative Local group").waitFor();

    await navigate("Trips");
    await button("New trip").click();
    await field("Trip name").fill("Lonavala Shared");
    await field("Start date (YYYY-MM-DD)").fill("2026-12-26");
    await field("End date (YYYY-MM-DD)").fill("2026-12-28");
    await button("Create collaborative trip").click();
    await button("Edit trip").click();
    await field("Description (optional)").fill("December trip");
    await button("Save details").click();
    await text("December trip").waitFor();
    await button("Invite people").click();
    await button("Create group invitation link").click();
    await page.locator('svg[aria-label="Group invitation QR code"]').waitFor();

    pauseAlice = true;
    await open();
    await navigate("Groups");
    const until = Date.now() + 5000;
    while (!aliceFetch && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(aliceFetch);
    await open();
    await button("Sign out").click();
    await page.goto(source + "/#group_invite=" + inviteCode);
    await page.reload();
    await text("Finora group invitation").waitFor();
    await button("Open online account settings").click();
    await button("Manage online account").click();
    await register("b@example.test", "Second account", "second_account");
    await navigate("Groups");
    await field("Group or trip invitation link").waitFor();
    assert.equal(await button("Open collaborative Local group").count(), 0);
    aliceFetch();
    await button("Review invitation").click();
    await button("Accept invitation").click();
    await text("Your role: member").waitFor();
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(await button("Open collaborative Local group").count(), 0);
    assert.doesNotMatch(JSON.stringify(sent), /PRIVATE_LEDGER_SENTINEL|120\.23|12023|private-contact-id|private-local-group-id|Private Local Contact|Unmatched Local Contact|"expenses"|"settlements"/);
    assert.equal(await page.evaluate(() => localStorage.getItem("finora.device.v2")), before);
    await page.context().setOffline(true);
    await navigate("Overview");
    await button("Add expense").first().click();
    await field("What was it for?").fill("Offline dashboard expense");
    await field("Total amount (₹)").fill("42");
    await button("Save expense").click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("finora.device.v2")).expenses.some(expense => expense.title === "Offline dashboard expense"));
    console.log("Browser: explicit import, unmatched contacts, trip creation and editing, QR invitation and signed-out acceptance, stale-account isolation, byte-for-byte ledger preservation, and offline expense entry passed.");
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
