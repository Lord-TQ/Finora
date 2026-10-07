# Finora

Finora is a personal and shared finance tracker built with Expo, React Native, Express, and SQLite.

## Features

- Password-based accounts and sessions
- Personal workspaces whose transactions are visible only to their owner
- Social workspaces with members and invitations
- Expenses, settlements, groups, friends, savings, and monthly expense summaries
- Savings split into mutual funds, online savings, and cash
- Removal controls for transactions, friends, groups, savings entries, workspace members, and workspaces
- Empty first-run state with no sample financial data
- Server-side validation, access control, persistence, and revision conflict handling
- Google web sign-in support when a Google OAuth client ID is configured

## Run the complete app

Install dependencies and start the backend and Expo frontend together:

```powershell
npm install
npm run dev
```

The backend listens on port `3001`. The Expo web app listens on port `8081` by default.

The production Android app connects to the hosted HTTPS API and does not require this computer to remain on. `npm run dev` is only for local development.

The checked-in `.env.example` documents every environment variable. The local `.env` is ignored by Git. Production APKs set `EXPO_PUBLIC_API_URL` to the hosted HTTPS API during the Android build.

## Google sign-in

Set `GOOGLE_CLIENT_ID` to a Google Web OAuth client ID before starting the app. Add the frontend origin to the OAuth client's authorized JavaScript origins. Native Android Google sign-in also requires an Android OAuth client configured with the app package and signing certificate.

## Android APK

The installable ARM64 release is generated at:

```text
release/Finora-v1.1.0-cloud-arm64.apk
```

Direct-install releases use the project's development key. Publishing to Google Play requires a private production signing key and production OAuth credentials.

## Checks

```powershell
npm run typecheck
npm test
npm run build:web
```
