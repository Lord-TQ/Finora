# Finora 2.4.1 private Android build

Install this ARM64 APK as an update, keeping the previous app installed. Export a personal backup first. A private account is independent of the device ledger.

1. Open Friends and choose Create private account. Write down all 16 groups of the recovery code in order. The phone hides this screen when backgrounded. Keep the code offline and never send it to friends.
2. Connect. Exchange the FN1 invite from Share my invite with each friend, using a trusted channel. Compare the first and last 12 characters by voice. Each person must paste the other person's invite and choose a private nickname. A nickname is local to the account.
3. Open a friend's row for direct expenses. For a group or trip, everyone should first exchange invites with each other. Use Groups or Trips to create a space with up to 15 friends. Membership is fixed. Start a new space when membership changes. Do not send new records to the old space.
4. Enter expenses you paid. Choose equal or exact shares, using 0 for nonparticipants. Review all recipients before sharing. The whole room sees the complete breakdown and any UPI ID shared there. Cancel an incorrect entry and re-enter it. Only the recipient can confirm a reported payment. Requests are separate reminders. Cancel the request when finished.
5. Sync refreshes immediately. While open, the app also checks every 30 seconds. One pending write is kept as encrypted packets until delivered. Review the history before retrying a manual entry. Opening UPI is never proof of payment.
6. On a new phone choose Recover account. Enter the saved recovery code. This restores delivered shared history and contact labels. Transfer the local ledger separately with personal backup and restore.

## Privacy model

The Android build uses a separate relay. For a fresh dedicated project apply supabase/encrypted-mail.sql once instead of the legacy SQL migrations. Never run the old plaintext migration set against this project. Set EXPO_PUBLIC_FINORA_PRIVATE=1 and the two public Supabase variables from .env.example in an ignored .env.local file. No service key, email, password or SMTP provider is used. The iPhone Home Screen app does not implement this private mode.

A device generates 32 random bytes. SecureStore holds this recovery secret. HKDF-SHA256 derives independent mailbox and NaCl box secrets. Only the mailbox token goes to the relay over HTTPS. Its SHA-256 digest identifies the mailbox. The FN1 invite contains the routing address, public key and an error-detection checksum. Never exchange invites through an untrusted intermediary without verifying the code. The checksum does not verify identity.

Each destination receives an independently randomized NaCl box (X25519, XSalsa20, Poly1305) with sender, destination, audience and message ID authenticated inside. Self copies allow recovery. Clients reject unauthenticated payloads, invalid amounts, unauthorized confirmations and duplicate entries. The server handles routing, atomic append and retry uniqueness. The database role for app callers cannot select the private tables. The server can observe network addresses, pseudonymous routes, public keys, batch membership, sizes, sequence and timing. This is not anonymity. Personal AsyncStorage and exported personal backups keep their existing format and are not encrypted by this change.

## Limits and testing

No independent security audit. Static keys have no forward secrecy or remote device revocation. Losing the code and the last device makes recovery impossible. Compromise of the code exposes history and future deliveries. The relay can omit or reorder messages. A malicious participant can present inconsistent claims. Verify balances and payment details independently. The relay allows registration, has basic quotas and retains messages indefinitely. Before wider distribution review abuse protections, device rotation, retention, deletion, signing and real-device interactions. Screenshots and screen recording are blocked across the Android app.

Run npm test and npm run typecheck. For an authorized disposable project, node --env-file=.env.local --import tsx scripts/check-private.ts exercises the live relay, creating three synthetic mailboxes and encrypted fixtures. It never reads device data. Use two Android phones to check private invite exchange, a split, partial payment, recovery on another device and offline retry before relying on this build.
