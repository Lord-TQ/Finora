# Finora architecture

## Runtime and ownership

React Native supplies the UI on iOS/Android; React Native Web renders the same components in a browser. Expo owns bundling. A versioned application state holds normalized users, groups, expenses, savings goals, subscriptions, budgets, and settlement entries. React state drives the UI; AsyncStorage saves each accepted ledger change to `finora.device.v2` after successful hydration. Load failures do not overwrite existing storage. Save failures are visible in the UI.

The offline edition is a single-device workspace. Every financial amount is an integer number of paise. User input accepts no more than two decimal places. Dates are local calendar strings (`YYYY-MM-DD`), avoiding UTC date shifts.

## Screens and navigation

Desktop uses persistent sidebar navigation; narrow screens use a horizontally scrollable bottom navigation bar. Each primary page has a dedicated body. Expense creation, setup, details, confirmations, month selection, and goal contributions use dismissible modal sheets.

```text
Overview
 ├─ Add Expense → equal / exact / percentage / shares / itemized
 ├─ Recent Transaction → Detail → Delete confirmation
 ├─ Group Card → Group Detail → Settlement confirmation → History / Undo
 ├─ Savings → Goal contribution
 └─ Notifications → daily spending alerts / money reminders / budget and bill status
Expenses → search / categories / month / CSV / outside-group transactions and balances
Groups → collaborative groups / invitations / local group details and settlements
Trips → collaborative trips with dates / invitations / local trip details and settlements
Friends → search / incoming and sent requests / profiles / invitations
Savings → create goal / progress / weekly projection / contributions
Insights → weekly chart / category chart / budgets / spending callouts
Settings → local profile / optional online account / theme / full ledger backup and restore / reset
```

## UI layouts

The running app is the interactive mockup. The desktop overview has a financial summary led by Today’s Spend, a main column for the spending chart, transactions and groups, and a secondary column for category spending, savings goals and upcoming bills. On narrow screens these sections stack, preserving reading order.

The itemized expense sheet has named receipt items, per-item prices and people chips, proportional fees, and a live per-person total. Group and trip details place shared spending and suggested settlements before their transaction and settlement histories. Savings uses a summary plus goal cards; Settings separates profile, appearance, and data controls.

## Models

| Model | Key fields |
| --- | --- |
| User | id, name, initials, avatar color |
| Profile | name, email (local only) |
| Expense | id, title, amount in paise, category, date, payer, per-user shares, optional group ID, note, payment method |
| Group | id, name, kind=group, member IDs, emoji, color |
| Trip | Group with kind=trip, start date and end date; INR ledger |
| SavingsGoal | id, name, target, saved, target date, emoji, color |
| Settlement | id, group ID, payer, recipient, amount, recorded date |
| Subscription | id, name, monthly amount, category, next due date |
| Budget | category → monthly limit in paise |

## Group and trip settlements

1. Credit each expense payer with the full amount.
2. Debit each participant by their allocated share.
3. Add recorded transfers to the sender's net position and subtract them from the recipient's.
4. Split positions into creditors and debtors; sort by outstanding amount.
5. Transfer the smaller of the current creditor/debtor amounts, then advance exhausted entries.

Net positions always sum to zero. Each transfer clears at least one position, so a non-empty ledger requires at most `n − 1` transfers among `n` non-zero members. This greedy algorithm eliminates circular debts and reduces transfers; it does **not** guarantee the globally smallest possible number of transfers for every input. Settlements remain group-specific. An expense can be deleted without deleting already-recorded real-world payments; the balances then update accordingly.

Outside groups, Finora tracks balances between each pair of people. Opposite-direction shares and recorded payments offset each other, and the balance details list each contribution.

Split allocation uses the largest-remainder method: floor each exact proportional share, then distribute remaining paise in order of fractional remainder. Itemized fees use the already-allocated item subtotals as their weights.

## Online identity and friends

Supabase Auth, account profiles, and social connections form an optional online workspace. The Friends screen uses account-scoped memory and authenticated database functions. Request and friendship Realtime events refresh those views. The on-device finance ledger uses its original AsyncStorage key and format. The legacy Express server remains available to its existing clients. See [Supabase setup and access rules](SUPABASE.md) for the schema, policies, and verification commands.

## Collaborative groups and trips

The existing Groups and Trips pages share one online membership model. With a verified online account and profile, creating a group or trip creates a collaborative record. A trip uses the same model with required start and end dates. Existing local group and trip details, currency in INR, expenses, and settlements continue through the original routines.

The ledger identity `me` and local contacts are meaningful within the device only. New cloud membership uses Supabase account UUIDs verified by the server. The creator becomes the owner. Other accounts join by accepting a direct or link invitation. The owner can designate admins and transfer ownership. A direct invitation requires a current Finora friendship.

The import preview projects local metadata and lets the user explicitly choose Finora friends to invite. The cloud receives approved group details, those friends’ Finora IDs, and a scoped duplicate-prevention fingerprint. The original local records and their financial data stay in AsyncStorage. Online group state is held in the active account’s screen, with authorized refreshes driven by Realtime and a fallback while the screen is open.

## Shared expense publishing

The existing expense details can publish a reviewed set of fields to selected friends. Collaborative group and trip expenses use the same separate Supabase model and integer-paise split engine. Shared notices remain in-app and acknowledgements record a review. Account-scoped Realtime signals invalidate currently open shared expense, balance, and notification views. Shared balances combine charges, payer credits, and recipient-confirmed transfers in integer paise. Historical payments preserve their original parties. A balance-based payment request can hand off a reviewed address to a UPI app. The payer report and recipient confirmation are separate audited actions. The local ledger and its analytics keep their existing storage and calculation path.

## Foreground shared synchronization

Confirmed financial writes enter a separate account-scoped queue. A transactional server receipt deduplicates retries. Conflicts remain on the device for explicit review. Cached refresh metadata is separate from the personal storage key. Shared financial details are fetched only through authorized online reads.

## Production roadmap

1. **Accounts:** account deletion and potential consent-based Google and Apple sign-in.
2. **Tracking:** improve local expense editing and attachment storage. Personal finance data stays on the device.
3. **Shared splitting:** verify membership server-side, use explicit shared-expense records, enforce ledger invariants in transactions, and track access to the shared ledger.
4. **Groups:** add group notification preferences and decide how outstanding shared balances affect membership changes when shared expenses are introduced.
5. **Trips:** currency-specific ledgers, an exchange-rate provider, historical rate timestamps, original amounts, and explicit conversion/rounding rules. Never revalue an existing expense silently.
6. **Savings:** contribution/withdrawal history, goal editing/archival, optional round-up simulation, and richer forecasts.
7. **Notifications:** server-side recurring jobs with stable idempotency keys, push token registration, timezone-aware reminders, quiet hours, and opt-out controls. Keep notification wording private on lock screens.
8. **Polish and release:** native-device QA, screen-reader and keyboard audits, crash reporting, end-to-end cloud tests, receipt uploads/OCR, signed builds, privacy policy, and store submissions.

## Important boundaries

The UI records settlements; it never claims to execute a payment. All displayed sample data is labeled. Shared financial editing, background billing, and automatic exchange rates remain future work.
