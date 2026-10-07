# Finora — Personal Finance & Expense Splitting App

## App Overview
Build a cross-platform (iOS + Android) personal finance and expense-splitting app that helps users track personal spending, split bills with friends, manage group/trip expenses, and build savings habits — all wrapped in a clean, modern, beginner-friendly UI.

**Target platforms:** iOS and Android (use React Native or Flutter for a single codebase)
**Design philosophy:** Minimal, colorful-but-not-cluttered, card-based UI with smooth micro-interactions. Should feel closer to a premium fintech app (think Cred, Revolut, Splitwise) than a bare-bones utility.

---

## Core Features

### 1. Onboarding & Accounts
- Simple sign-up/login (email, Google, Apple)
- Ability to create/join a **household or friend group** using an invite link or QR code
- Each user has a profile (name, photo, default currency)
- Multi-user support: several people can be part of the same group and add expenses collaboratively

### 2. Home Dashboard
- Snapshot of: total monthly spend, amount owed to you, amount you owe, savings progress
- Quick-add floating action button (FAB) for new expense
- Recent transactions feed
- Spending breakdown chart (pie/donut by category, line/bar for trend over time)

### 3. Personal Expense Tracking
- Add any expense with: amount, category (auto-suggested icon), date, note, payment method
- **Recurring/subscription tracker** for the monthly-calculator ask — e.g. phone recharge, YT Music, Netflix, gym membership
  - Auto-reminds before renewal date
  - Auto-logs the expense on the due date
  - Shows a "Fixed Monthly Commitments" total separate from variable spending
- Category-wise monthly budgets with progress bars

### 4. Split With Friends
- Friends list (added via contacts, username, or invite link)
- "Add Expense" flow:
  1. Enter what the expense was for (e.g. "Dinner at XYZ")
  2. Enter total amount
  3. Tap friends involved from your list
  4. Choose split method: **Equal / Exact amounts / Percentage / Shares**
- **Creative itemized food-split mode** (since everyone eats different things):
  - Add each dish/item with its price
  - Assign each item to one or more people (tap avatars next to each item)
  - Shared items (like a starter or drinks) can be split evenly among selected people
  - App auto-calculates tax/tip/delivery fee proportionally across everyone based on their item subtotal
  - Live running total per person as items are added — feels like splitting a real receipt
- Option to scan/upload a receipt photo and manually map items (OCR optional stretch goal)

### 5. Groups
- Create persistent groups (roommates, family, friend circle)
- Shared expense pool with running balances per member
- Group-level "who owes whom" summary with a **debt simplification algorithm** (minimizes number of transactions needed to settle — e.g., instead of A→B, B→C, C→A, just settle A→C directly)

### 6. Trips Mode
- Create a "Trip" (name, dates, participants, default currency)
- Anyone in the trip can log an expense and mark who paid and who it's split between
- Handles the classic trip problem: different people paying at different times for different subsets of the group
- Running trip total + per-person "net position" (owes / is owed) updated live
- End-of-trip settlement screen showing the simplest way to settle all debts
- Multi-currency support with auto conversion for international trips

### 7. Savings Goals
- Create goals (e.g. "New Phone – ₹40,000 by Dec")
- Track progress with a visual (progress ring/bar)
- "If you save ₹X/week you'll hit this by [date]" projection calculator
- Optional round-up savings simulation (round up each expense, stash the difference into a goal)

### 8. Smart Notifications & Warnings
- Reminder when someone owes you or you owe someone (with a "settle now" quick action)
- Recurring subscription renewal alerts
- **Overspending warning**: if monthly spend in a category (or overall) crosses a set threshold or pace, push a gentle warning with a suggestion to slow down
- Weekly/monthly spend summary notification

### 9. Insights & Graphs
- Category-wise pie/donut chart
- Month-over-month trend line
- Group/trip-wise spend comparison bar chart
- "Top spending category" and "biggest one-time expense" callouts

### 10. Design & UX
- Full light mode and dark mode with smooth theme toggle
- Card-based layouts, soft shadows, rounded corners, consistent accent color per category
- Friendly empty states and micro-animations (e.g. confetti when a debt is settled or a savings goal is hit)
- Accessible font sizes and color contrast

---

## Extra Creative Feature Ideas
- **Settle-up via UPI/PayPal/Venmo deep link** — tap "Pay ₹250" and it opens the payment app pre-filled
- **Mood/emoji tagging** on expenses (e.g. 🍕 for cheat day spending) for a more human spending diary
- **Group leaderboard** (just for fun) — "who paid the most this trip" badge
- **Bill reminder digest** — one card each morning summarizing what's due today/this week
- **Voice-add expense** — "Add ₹300 for lunch split with Raj and Simran"
- **Shared shopping list → expense** conversion for group households
- **Export to CSV/PDF** for monthly statements

---

## Suggested Tech Stack
- **Frontend:** React Native (Expo) or Flutter — for single-codebase iOS + Android
- **Backend:** Firebase (Auth, Firestore, Cloud Functions) or Supabase for faster MVP build
- **State management:** Redux Toolkit / Zustand (React Native) or Riverpod/Bloc (Flutter)
- **Charts:** Victory Native / React Native SVG Charts, or fl_chart (Flutter)
- **Notifications:** Firebase Cloud Messaging
- **Auth:** Firebase Auth with Google/Apple sign-in

---

## Deliverable Ask
Please generate:
1. A full app architecture (screens, navigation flow, data models for User, Expense, Group, Trip, SavingsGoal)
2. Wireframes/UI mockups for: Home, Add Expense (itemized split), Group Detail, Trip Detail, Savings, Settings
3. The debt-simplification algorithm logic for group/trip settlements
4. A working MVP build plan broken into phases (Auth → Personal tracking → Split with friends → Groups → Trips → Savings → Notifications → Polish)
