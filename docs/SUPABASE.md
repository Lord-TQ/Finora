# Finora Supabase foundation

Settings → Online account is optional. The local dashboard opens and works offline without an account. Online accounts have their own email session, username, display name, and Finora ID. Registration, sign-in, sign-out, email verification, and password reset are supported. Shared expenses are available through explicit publishing or collaborative groups.

## Configure a local project

1. Install the Supabase CLI and start its container runtime. From the repository root, run `supabase start`. The checked-in configuration enables email confirmation and includes the local confirmation and recovery email templates.
2. Apply the migrations to your local stack with `supabase migration up --local`. Use `supabase status` to find your local API URL, publishable or anon key, and email inbox.
3. Set the two client variables in a Git-ignored `.env.local` file. For a default local web project, use:

   ```dotenv
   EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<local-publishable-or-anon-key>
   ```

4. Run `npm ci` and `npm run web`. In Settings, create an online account and enter the six-digit code from the local inbox. Test password recovery with the code from the recovery email.
5. To test a physical device, use an HTTPS Supabase development endpoint. A computer's loopback address is reachable only from that computer.

## Configure a hosted project

1. Link an authorized development or production Supabase project using `supabase link --project-ref <project-ref>`. Review and apply the committed migrations using `supabase db push`. Use a development project to exercise signup and recovery before applying it to production.
2. In Supabase Auth, enable email and password signup and email confirmation. Keep anonymous provider sign-in disabled. Set the email OTP length to six digits and a short expiry such as ten minutes. Configure deliverable production email through custom SMTP. Set the Site URL to the deployed Finora origin and path.
3. In the Auth email template editor, copy the corresponding subjects and HTML from `supabase/config.toml` and `supabase/templates/` into the **Confirm signup** and **Reset password** templates. Both bodies must use `{{ .Token }}` because Finora asks users to enter the code in the app. The local CLI config does not automatically configure the hosted dashboard.
4. Set the hosted HTTPS API URL and client publishable key in the build environment for both Android and the Home Screen edition. Expo inlines these values at build time. If you change them, clear Metro's cache and do a clean Android build. For web, use expo export with the --clear flag and the dist-ios-web output directory, then run scripts/prepare-pwa.cjs. Build the Home Screen edition using `npm run build:ios-web`; deploy `dist-ios-web` to the existing HTTPS site. Rebuild the Android release using the project's existing signing workflow. Builds with no Supabase configuration still support the offline dashboard.

Use only a publishable key or a legacy anon key in the app build. Keep privileged credentials out of all `EXPO_PUBLIC_*` variables. Review the signed-out, email-code, session-restoration, and two-account flows on the actual deployment before opening it to other users.

## Data and access rules

- Personal records are still read and written by `LocalShell` using `finora.device.v2`. Auth receives credentials and codes. The profile service sends only the account ID, display name, and username on profile creation, and only the name and username on editing. No cloud table or client API in this phase accepts personal finance data.
- Supabase sessions persist separately through SecureStore on native platforms and browser-local storage on the iPhone Home Screen edition. Signing out clears the online session and leaves the personal ledger on that device. The local ledger remains device-scoped when online accounts are switched.
- Authenticated users can select, insert, and update their own profile and optional private phone record. Owners are identified by `auth.uid()`. Anonymous database clients have no table grants. The account ID, Finora ID, and creation timestamp are immutable through the client, and neither table has a client delete policy. Account deletion in Auth cascades through the profile rows.
- Android OS backup is disabled for this app and its data extraction rules exclude databases and SecureStore from cloud backup and device transfer. User-initiated JSON export and restore provide the transfer workflow. The iPhone Home Screen app uses browser storage with the retention behavior of that browser.
- The existing Express server and Railway settings remain available for older clients. No legacy credentials, profiles, sessions, or financial records are migrated automatically.

## Friends and invitations

The Friends screen opens for a verified online account with a saved profile. Username search uses a case-insensitive prefix of at least three characters, with exact matches first and up to 20 results. Finora ID search matches the full ID, ignoring case. The client receives only display name, username, Finora ID, and optional avatar URL.

The migration `202612270002_social.sql` adds the following tables:

| Table | Purpose and client access |
| --- | --- |
| `friend_requests` | Pending, accepted, rejected, and cancelled requests. Only the sender and receiver can read a row. Only the receiver can accept or reject, and only the sender can cancel. |
| `friendships` | One canonical row per pair. Only participants can read or remove it. Removal marks the row inactive so both participants receive a Realtime update. |
| `friend_invitations` | Hashed codes, owner, expiration, and usage limits. Access is through authenticated functions. |
| `friend_invitation_redemptions` | One redemption per account and invitation. Access is through authenticated functions. |

All four tables use RLS. Anonymous clients have no table grants and cannot execute social functions. Authenticated clients have read-only, participant-scoped access to requests and friendships for Realtime. They cannot directly insert, update, or delete social rows. Database functions derive the acting account from `auth.uid()` and use a private helper schema. A partial unique index allows one pending request per pair. The send, resolve, and remove functions serialize changes for the pair. A reciprocal request accepts the existing request and creates one friendship. Removing a friendship leaves both users free to reconnect through a new request.

The migration registers requests and friendships with the Supabase Realtime publication. After applying it, confirm both tables appear under `supabase_realtime` in the dashboard. Realtime events trigger a fresh authorized fetch. A resumed or reconnected app also refreshes, with a periodic fallback while Friends is open. Social state lives in memory and is discarded when the screen closes or the account changes. Local financial data stays in the device ledger throughout.

Set `EXPO_PUBLIC_FINORA_INVITE_URL` to the deployed HTTPS Home Screen app URL for the build, including the installation subpath and trailing slash. The default is `https://lord-tq.github.io/Finora/`. The destination must serve a build with the invitation feature pointed at the same Supabase project. For local web testing, a localhost HTTP address also works. No separate Supabase Auth redirect is needed for invitation handling because account verification uses the existing email code flow.

From **Friends → Invitations**, create and share the invitation URL or its QR code. The code is carried in the URL fragment. Recipients can open the web app, sign in or register if needed, and explicitly use the invitation. Android users can also paste a link or code into Friends. Each invitation can create one connection request within seven days. The inviter receives a request from the recipient. If the inviter already sent a pending request, redeeming the invitation accepts it. Invitations confer no group membership or access to financial records.

## Collaborative groups and trips

Apply migration `202612270003_groups.sql` after the profiles and Friends migrations. Use `supabase migration up --local` locally or `supabase db push` after linking a hosted development project. Confirm that `groups` and `group_members` appear under the `supabase_realtime` publication alongside the Friends tables. Use the existing Supabase URL and client publishable key and the existing `EXPO_PUBLIC_FINORA_INVITE_URL` to point recipients to the HTTPS Phase 3 build. Build and serve it at that site before sharing links. The link token is carried in the URL fragment. It can be pasted into Groups or Trips, including on Android.

| Table | Purpose and client access |
| --- | --- |
| `groups` | Group or trip metadata, creator, revision and optional archive time. Active members can read it. Trips use local calendar dates. |
| `group_members` | One membership per account and group, with role and status. Active members can read other active membership rows. Users can always read their own membership status for removal updates. |
| `group_invitations` | Targeted invitations and hashed link codes. Verified recipients can see only a minimal invitation preview through an authenticated function. |
| `group_invitation_responses` | One recorded response per invitation and account. Access is through authenticated functions. |
| `group_imports` | Unique source fingerprint per importing account and its collaborative copy. Access is through authenticated functions. |

All five tables have RLS. The two Realtime tables are read-only for authenticated clients. Access requires a verified email and saved profile. Anonymous clients have no social table grants or function execution. Authenticated database functions derive the actor from `auth.uid()`, serialize edits, membership changes, and invitation usage with a group lock, and expose only approved profile fields. Stale detail edits fail the revision check.

- An **owner** can edit group or trip details, invite people, remove other members, assign admins, and transfer ownership. The owner transfers ownership before leaving a group with other members. If alone, leaving archives the group.
- An **admin** can edit, invite, and remove ordinary members. A **member** can see the group, members’ public profiles, and leave.
- Direct invitations are for current Finora friends. Links are for other verified accounts as well. Both expire in seven days and can be accepted once. Recipients review and accept or decline explicitly. Declining a personal invitation closes it. Declining a link leaves it available for another recipient. Removed and departed members require a new invitation.
- Realtime events trigger authorized queries for groups and members. Membership removal updates the affected account’s own status row without exposing other current records. The active screen also refreshes after resume or connectivity returns, with a periodic fallback. Invitations in the inbox refresh with the index. Switching accounts drops the previous screen’s data and channels.

### Import a group or trip from the device

Open its preview on the existing Groups or Trips page. Review the name, type, appearance, and dates. For each local contact, optionally choose the correct verified Finora friend. An unmatched contact stays on the device and can be invited later by link. Explicit confirmation creates the collaborative copy, makes your active verified account the owner, and sends pending invitations to the chosen accounts. A retry of the same import for the same account returns the existing copy. The original record, local contacts, private expenses, splits, and settlements remain in the device ledger. Online groups and trips store membership and context in this phase.

## Shared expenses and in-app notices

Apply `202612270004_expenses.sql` after the group migration. The migration creates shared expenses, participants, paise splits, activity events, per-recipient notification metadata, and account-scoped operation records. RLS is enabled on all six tables. Client roles have no direct table grants. Authenticated RPCs verify the active account and its current friends, group membership, or expense participation. Group details are readable by active members. Outside-group expenses are readable by their author and selected active participants. The author can edit and cancel. Cancellation retains the record and activity history.

Open a personal expense and choose **Notify friends**. Select participants and the payer, set the split, review the details, and confirm. The RPC accepts the approved title, category, date, amount, split method, payer, and individual paise shares. Local notes, payment method, contacts, and the raw personal expense ID remain on the device. A private, account-scoped operation reference prevents duplicate publication. The personal ledger is neither a source for shared balances nor updated when a shared record is edited or cancelled. The same form is available for direct shared expenses inside collaborative Groups and Trips.

Recipient notices appear in the existing Notifications panel after fetching from the server. A saved expense creates in-app notification metadata in the same database transaction. This phase has no push delivery or delivery receipts. Participants can acknowledge a revision without recording a payment. The app uses the existing largest-remainder calculator. The server independently checks scope, payer, distinct participants, every paise amount, the sum, and the deterministic equal split. Exact amounts and totals derived from percentage, weighted or itemized splits are shared as the final allocation.

Shared expense revisions reject stale edits. The open form retains the draft if a save fails. Reopen the latest shared expense to compare its details before reapplying a conflicting edit. Shared expenses and notifications use bounded reads. Only recipient-confirmed transfers affect shared balances.

## Realtime shared expense refresh

Apply `202612270005_collaboration_signals.sql` and verify `collaboration_signals` appears in the `supabase_realtime` publication. Each verified account can read its own signal row. The row contains the account ID and a change counter. Expense events update the counter for people who may need to refresh, including removed expense participants. A membership status change signals the affected account. Each screen reloads from its existing authorized RPC. It never reads amounts or permissions from the channel payload.

The screen unsubscribes on unmount or account change and refreshes after joining a channel, on app resume, when the browser comes back online, and periodically while open. Hosted Realtime delivery can be checked by observing an updated split and a removed member’s view across two test accounts.

## Shared balances and confirmed payments

Apply `202612270006_settlements.sql`. Group and trip balances sum each payer’s credit, participant charges, and confirmed transfers. Outside groups, credits and charges are netted within each pair. All amounts are integer paise. Group suggestions reuse Finora’s greedy settlement calculation and preserve net balances. The shared balances also expose expense contributions and separate payment history.

Recording a partial or full payment creates a pending record. It does not change balances until the recipient confirms receipt. The sender can cancel a pending record. Confirmation and cancellation are transactional and repeatable. Already confirmed transfers stay in the ledger, including after expense revisions. An upload retry uses the same operation key, and each pair has at most one pending payment in the same scope. The server checks outstanding balances again at confirmation. When a balance changes, the sender can cancel the pending record before recording the revised payment.

Membership changes require a zero outstanding balance and no pending payment for that member. Former members can view transfers involving their own account under **My payments from past groups**. That view does not grant access to group details. Expenses involving former members are retained and cannot be edited or cancelled. Profile deletion retains the accounting IDs and displays former accounts without contact information. The database serializes outside-group ledger mutations when they compete with confirmation. Group mutations use the existing group lock.

## Payment requests and the UPI handoff

Apply `202612270007_payment_requests.sql`. Users can request part or all of an outstanding shared balance. Requests and their audit events are RPC-only and visible to their two parties. The recipient can decline or accept. Unreported requests expire after seven days. After acceptance, a payer can report money sent. The request becomes payable against the ledger only when the payee confirms receipt. Disputed reports remain pending. Confirmed transfers are recorded once in the shared settlement history.

A verified Finora user may enter a UPI ID for an individual request. The payer must verify that address directly with the recipient and enter it before launching the UPI handler. Finora does not verify bank ownership, collect a PIN, or call a payment gateway. The app opens the platform’s UPI handler when available and displays the verified address and amount for a manual handoff otherwise. Finora records an initiation attempt separately from a payer report and recipient confirmation. No handoff callback is treated as proof of payment.

## Foreground shared sync

Apply `202612270008_shared_sync.sql`. Approved expense mutations, settlement changes, and payment request actions are written to a separate account-scoped queue before submission. The queue stores only the approved command, its stable operation ID, account, scope and revision fields, and retry metadata. PostgreSQL records a receipt in the same transaction. Replay uses the initiating account, preserves ordering within that account, and checks live permissions. Opening a UPI app always requires connectivity and is never replayed.

The app retries transient failures on foreground launch, resume, reconnect, and on an interval. Retries back off and pause after seven attempts. Permission failures and revision conflicts require review under **Settings → Shared sync**. A saved edit can be compared to the latest authorized server revision before it is explicitly reapplied. Signing out hides queued operations from the next account. The previous account’s refresh cache is cleared. Its pending operations stay on the device for that account to review when it signs in again.

For privacy, the durable cloud cache stores the time of the last authorized refresh. Financial snapshots are only held in the active account’s screen memory. This means cloud expense and balance views require a current connection to authorize access. Confirmed offline drafts can wait on the device, but previously seen group records are not offered as an offline ledger after access might have been revoked. Management and invitation actions still require a live connection. The personal ledger, its offline behavior, and its backup format are unchanged.

## Repeat the checks

`npm test` includes account lifecycle and outbound request assertions using the real Supabase SDK with a mock HTTP transport. To run the separate SQL test against a disposable local Supabase project, use the database URL shown by `supabase status`:

```powershell
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/profiles_rls.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/friends_rls.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/groups_rls.sql
$env:FINORA_TEST_DATABASE_URL = "<local database URL>"
node supabase/tests/friends_concurrency.cjs
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/shared_expenses.sql
node supabase/tests/shared_expense_concurrency.cjs
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/collaboration_signals.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/settlements.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/payment_requests.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/shared_sync.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/release_audit.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/release_performance.sql
```

Use a disposable database with all migrations applied and an administrator connection for fixture setup. The SQL files roll back their fixtures. The concurrency script uses two simultaneous database connections and cleans up its test accounts. The tests cover owner-only profiles, anonymous restrictions, three social identities, discovery, request transitions, duplicate and self-request prevention, pair concurrency, and invitation expiry and use limits. The Node suite also checks invitation URLs, per-account RPC authorization, public profile response shape, and Realtime subscription cleanup.

The group tests cover anonymous, unverified, member, admin, owner, unrelated, and removed identities. They verify invitation acceptance, refusal, expiry and exhaustion, revision checks, trip dates, import deduplication, and server-side denial of financial fields.

The optional browser test builds a disposable preview and mocks Supabase Auth and REST. It checks explicit import consent, original ledger preservation, trip editing, account switching, invitation acceptance, and offline personal expense entry:

```powershell
npm install --no-save --package-lock=false playwright
npx playwright install chromium
$env:EXPO_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321"
$env:EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_finora_test"
npx expo export --platform web --clear --output-dir artifacts/groups-browser
$env:FINORA_TEST_WEB_BUILD = "artifacts/groups-browser"
node tests/groups.browser.cjs
```

Run this preview with port 54321 free. Set `FINORA_TEST_DESKTOP=1` to repeat at desktop width, then clear the fixture variables before building for deployment.

For deployment verification, use separate accounts to test group and member updates, switches between accounts on a single device, and invitation links in the installed Home Screen build.
