# Finora 2.4.0 development

The collaborative release candidate is on the feature branch. See the [release and verification guide](docs/RELEASE-2.4.0.md).

Finora is a local-first finance tracker built with Expo and React Native. The personal ledger opens directly and works offline. Optional Supabase accounts enable collaboration without a laptop backend.

Track expenses, friends, shared expense splits, groups and trips, settlements, savings, budgets, and monthly subscriptions. Recurring expenses are brought up to date when the app opens or resumes. Device contacts remain private. Verified accounts can add online friends and collaborate in Groups and Trips.

## Using the Android app

The previous offline Android release is available from [GitHub Releases](https://github.com/Lord-TQ/Finora/releases/tag/v2.3.1) for ARM64 Android phones. Open the profile to set your optional name and email. Your ledger is saved automatically. Share a full JSON backup from your profile, and restore a backup by pasting its JSON into the restore field. Keep a copy outside the app in case you uninstall it, clear app data, or replace your phone.

The legacy Express server is still in the repository for accessing older account data. It is not needed by the device app. Older server-based accounts and shared invitations are not used by the offline edition.

## Using Finora on iPhone

### Home Screen edition (no Apple Developer membership required)

Run `npm run build:ios-web` to generate `dist-ios-web`. Serve that directory from an HTTPS static host, preserving its files and directory structure. Open the address in Safari, choose Share and Add to Home Screen, and enable Open as Web App if offered. Launch the installed icon while online once so the offline files are cached. Subsequent launches and ledger operations work offline. Your ledger is stored on the device in website storage. Export regular JSON backups because iOS may clear website data.

### Native iOS edition

Run `npm run build:ios-bundle` to validate the native iOS JavaScript export. For an installable device build, use the `ios-device` EAS profile with Apple Developer signing and a registered iPhone. `npx eas-cli@latest build --platform ios --profile ios-device` builds a standalone release. The `ios-simulator` profile is available for macOS simulator testing. The native bundle by itself is not an IPA.

## Updating Finora

Install the signed Android APK over your existing Finora app to keep your ledger. It uses the same application ID, original signing key and ledger storage key. For the Home Screen web edition, open the same HTTPS address while online, then close and reopen after the service worker updates. Keep a copy of your JSON backup before an update.

The Overview shows today's personal spending, independent of the selected monthly reporting period. Tap Today's Spend to view today's transactions. Local notifications include one money reminder per day plus at most two spending alerts (₹250, more than ₹300, and more than ₹500, with ₹300 prioritized). Allow system notifications on Android. Money reminders are scheduled for around 10 AM. The offline web edition displays reminders in the app when it is open.

Under **Expenses → Outside groups**, you can view your transactions with others and transactions between other people. Tap an amount owed to see the shares and payments behind it. Group and trip balances include a breakdown of their suggested payments.

## Optional online accounts

See [Supabase setup](docs/SUPABASE.md) for local and hosted configuration.

## Development

```powershell
npm ci
npm run web
npm run typecheck
npm test
```

The web preview uses its own browser-local storage. Build a standalone Android release with the Android SDK and Java configured. A fresh clone also needs a local `android/app/debug.keystore`. Use the same signing key as the previous installation when building an in-place update.

```powershell
cd android
.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```
