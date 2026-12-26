# Finora Supabase foundation

Settings → Online account is optional. The local dashboard opens and works offline without an account. Online accounts have their own email session, username, display name, and Finora ID. Registration, sign-in, sign-out, email verification, and password reset are supported. Shared financial features are outside this phase.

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

Set `EXPO_PUBLIC_FINORA_INVITE_URL` to the deployed HTTPS Home Screen app URL for the build, including the installation subpath and trailing slash. The default is `https://lord-tq.github.io/Finora/`. The destination must serve a Phase 2 build pointed at the same Supabase project. For local web testing, a localhost HTTP address also works. No separate Supabase Auth redirect is needed for invitation handling because account verification uses the existing email code flow.

From **Friends → Invitations**, create and share the invitation URL or its QR code. The code is carried in the URL fragment. Recipients can open the web app, sign in or register if needed, and explicitly use the invitation. Android users can also paste a link or code into Friends. Each invitation can create one connection request within seven days. The inviter receives a request from the recipient. If the inviter already sent a pending request, redeeming the invitation accepts it. Invitations confer no group membership or access to financial records.

## Repeat the checks

`npm test` includes account lifecycle and outbound request assertions using the real Supabase SDK with a mock HTTP transport. To run the separate SQL test against a disposable local Supabase project, use the database URL shown by `supabase status`:

```powershell
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/profiles_rls.sql
psql "<local database URL>" -X -v ON_ERROR_STOP=1 -f supabase/tests/friends_rls.sql
$env:FINORA_TEST_DATABASE_URL = "<local database URL>"
node supabase/tests/friends_concurrency.cjs
```

Use a disposable database with both migrations applied and an administrator connection for fixture setup. Both SQL files roll back their fixtures. The concurrency script uses two simultaneous database connections and cleans up its test accounts. The tests cover owner-only profiles, anonymous restrictions, three social identities, discovery, request transitions, duplicate and self-request prevention, pair concurrency, and invitation expiry and use limits. The Node suite also checks invitation URLs, per-account RPC authorization, public profile response shape, and Realtime subscription cleanup.

For deployment verification, use two accounts to test incoming updates on separate devices, switch accounts on a single device, and open a shared invitation in the installed Home Screen build.
