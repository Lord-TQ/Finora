# Finora 2.4.0 release candidate

Finora keeps the personal dashboard, Expenses, Groups and Trips in one app. To share a personal transaction, open it, choose **Notify friends**, review the approved fields and split, and confirm. Group and trip expenses use the same shared ledger. Shared payments affect balances after the recipient confirms receipt. A payment request can hand a reviewed payment address and amount to a UPI app. The user can review failed sync operations and stale drafts in Settings.

## Data ownership

Personal expenses, budgets, goals, notes, recurring expenses, analytics and backup files remain under the existing on-device storage and export workflow. Finora stores only explicitly approved shared fields in the collaborative expense system. Android disables app backup and excludes the app database and SecureStore from data extraction. Native account tokens use SecureStore. The iPhone Home Screen edition stores its session, personal ledger, and queued operations in browser-origin storage. Browser or OS retention and device access rules still apply. Local spending alerts use generic wording on the lock screen. Shared expense notices are in-app.

## Collaborative database changes

| Migration suffix | Tables and server entry points |
| --- | --- |
| `004_expenses` | Shared expenses, participants, splits, events, notices, and operation references. `save_finora_shared_expense`, the authorized list and detail RPCs, and `respond_finora_shared_expense` implement publishing and revision checks. |
| `005_collaboration_signals` | Per-account change counters and transactional refresh triggers. RLS permits a verified account to read only its own counter. |
| `006_settlements` | Settlements, retained payer and participant identities, balance and breakdown queries, and pending, confirmation and cancellation RPCs. Only confirmed settlements affect balances. |
| `007_payment_requests` | Requests and audit events. `create_finora_payment_request` and `respond_finora_payment_request` enforce the two parties’ transitions and link one reported transfer to a settlement. |
| `008_shared_sync` | Transactional receipts for `apply_finora_shared_operation`. The dispatcher allowlists financial commands and delegates authorization and validation to the original RPCs. |
| `009_release_hardening` | Indexes for active pair balances and confirmed transfers, plus a scoped outside-group balance query. |

The expense is the parent of its participant, split, notice and activity records. A settlement holds the payer and recipient’s accounting IDs and may reference a collaborative group or trip. A reported payment request references its pending settlement. Client roles have no direct mutation rights over collaborative financial tables. The audit tests check anonymous access, pinned search paths, table grants, deleted accounts, and retention of the remaining participant’s valid balance.

The main app entry points are `App.tsx`, `src/SharedExpenses.tsx`, `src/SharedExpenseForm.tsx`, `src/SharedBalances.tsx`, `src/PaymentRequests.tsx`, and `src/SharedSyncPanel.tsx`. Queue and Realtime logic live in `src/sharedQueue.ts`, `src/sharedSync.ts`, and `src/supabase/sharedRealtime.ts`. The existing domain and settlement simulation remain available to the local ledger. The repeatable browser, database, and TypeScript suites are described in the [Supabase setup guide](SUPABASE.md).

## Verify before deployment

1. Link a disposable Supabase development project and apply all migrations in order. Use the client publishable key and project HTTPS URL. Configure the OTP templates and confirm the tables listed in the [Supabase setup guide](SUPABASE.md) appear in the Realtime publication.
2. Point `EXPO_PUBLIC_FINORA_INVITE_URL` at the intended HTTPS Home Screen build and verify account registration, sign-out, password recovery, invitations, shared expenses, two-account Realtime delivery, and revocation against that project.
3. Repeat the collaboration flow on Android and the installed iPhone Home Screen app. Test keyboard and screen-reader navigation, notifications, a real UPI handoff without relying on it as proof of payment, network loss, relaunch, and recovery of offline drafts.
4. Sign the Android production build with the approved release or upload keystore. Set `FINORA_ANDROID_PRODUCTION=1`, `FINORA_ANDROID_UPLOAD_STORE`, `FINORA_ANDROID_UPLOAD_STORE_PASSWORD`, `FINORA_ANDROID_UPLOAD_ALIAS`, and `FINORA_ANDROID_UPLOAD_KEY_PASSWORD` in the build environment. The local verification build uses test signing. An in-place update requires compatible signing with the existing installation. Verify the upgrade on a test device with a personal ledger backup available.
5. Obtain approval before publishing the APK or deploying the Home Screen site. Clear fixture settings from the build environment and Metro cache before a deployment build.

## Local verification results

TypeScript and 42 tests passed. The disposable PostgreSQL suite checked grants, RLS, deleted-account history, concurrent publishing, duplicate receipt confirmation, and account-scoped sync. A synthetic dataset used 320 friends, 24 groups, 6,000 shared expenses, 12,000 notices, and 300 Realtime signal-producing events. In one local run the shared expense page and outside-group balances took about 67 ms each, and the notice query took about 110 ms. Those are local database execution times.

Desktop and phone-sized Chromium tests ran the collaboration flow with mock Auth and REST, including keyboard focus, explicit publishing, queued writes across reload, account switching, and byte-for-byte ledger checks. Web, Home Screen, iOS bundle, and Android ARM64 release-variant builds succeeded. The Home Screen smoke test launched offline and saved and retained a test expense.

The Supabase Docker engine was unavailable. Live Realtime delivery, hosted Auth configuration, installed iPhone Home Screen behavior, Android device behavior, and the UPI handoff on a physical device have yet to be verified.

## Dependency audit

The production dependency audit reported 27 advisories on the Phase 3 baseline, including 3 critical. Compatible updates reduced that report to 8 advisories, comprising 2 high and 6 moderate, with no critical entries. The high entries are in the transitive packages `css-select` and `domutils`. The remaining findings need a staging review and upstream compatibility decision before release approval.

## Known limits

- Native UPI support depends on the device’s installed handler and platform behavior. The payer verifies the recipient address independently. Finora gets no bank callback and does not independently verify receipt.
- Queued financial writes sync in the foreground. Offline edits are queued only after explicit approval. Cloud financial views require fresh authorization. Friend and group management and invitation actions require connectivity.
- The Friends and Groups index queries return the active account’s complete collections. Search, expense history, notices, and payment histories use bounded queries. Outside-group settlement mutations share a database lock. Measure both index sizes and lock contention against hosted staging before a wider rollout.
- Shared notifications are in-app. There is no external push delivery or background sync guarantee.
