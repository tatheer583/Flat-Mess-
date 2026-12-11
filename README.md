# Ghareeb Khana Mess

**A private, shared home for Ghareeb Khana Mess — cooking rota, daily menu, shared expenses, real access & price tracking, and monthly settlements.**

Ghareeb Khana Mess keeps roommates in sync on who is cooking today, who is eating, what was spent, and who owes whom at the end of the month — backed by Firebase Authentication, single-admin access control, and real-time Cloud Firestore sync across phones and desktops.

---

## Core Features

- **Private Member Login (Username + Password)** — Every flatmate signs in with their own unique username and password via Firebase Authentication. Unauthenticated visitors cannot view any flat data.
- **Single-Admin Password-Locked Admin Panel** — Strictly **1 Admin** per flat (the flat owner). Even after signing in, opening the **Admin** tab requires re-entering the Admin password (auto-locks after 15 minutes). Inside the Admin Panel, only the Admin can:
  - Create unique username + strong auto-generated password accounts for each flatmate (with 1-click Copy or WhatsApp delivery).
  - View the **Full Real Usage & Click Tracker** (live Cloud Firestore analytics showing total logins, **Most Clicked Tabs** leaderboard, per-member login count / clicks / actions / favorite tab / last seen device, filterable chronological timeline of every action & price update `old → new`, and 1-click CSV export).
  - Rename the flat safely, export full JSON cloud backups, or run **Safe Merge** restores without deleting existing data.
  - Pause, restore, or remove member access, and lock/unlock group joins.
- **Smart Expense Tracking & Fair Splits** — Log expenses in seconds with 1-tap quick presets, automatic category detection, live per-person split preview, **Eating Today** headcount splits, 1-click **Repeat** for recurring buys, payer/month/category filters, and an audit trail (`Logged by`). Only the creator or the Flat Admin can edit or delete an entry.
- **Today Dashboard & Meal Attendance** — Shows today's cook, lunch & dinner, personal next-turn countdown, live balance, grocery count, 1-tap **Add Expense**, and **Who's Eating Today?** In/Out toggles.
- **Monthly Summary & Settlements** — Budget progress bar, per-person paid vs. fair share breakdown, minimum-transfer **Who Pays Whom** plan, 1-tap WhatsApp payment reminders, **Mark Paid** tracking (Cash / JazzCash / EasyPaisa / Bank), and RFC-4180 CSV export.
- **Shared Shopping List** — Any flatmate can add needed kitchen items, tick them off while shopping, and convert bought items into an expense in one click.
- **Menu, Rota & Recipes** — 7-day menu, rotating cook calendar with manual day-swap overrides, and step-by-step dish methods.
- **1-Tap WhatsApp Reminders** — Ready-made WhatsApp messages for today's cook (morning & afternoon), tomorrow's next cook heads-up, daily group update, and pending settlements. *(Messages open in WhatsApp with one tap — no third-party auto-messaging bot is required.)*
- **Mess Assistant & Backups** — Built-in assistant grounded in live menu/expenses (plus optional Gemini AI), JSON backup/restore, and PWA home-screen install.

---

## Security Architecture & Best Practices

Flat Mess enforces security at the database layer via [`firestore.rules`](./firestore.rules) — not just in the UI:

1. **Global Default-Deny** — All Firestore reads and writes are denied unless explicitly matched by an authenticated rule.
2. **Strict Single-Admin Rule** — `isFlatAdmin(flatId)` is locked exclusively to `ownerUid`. Non-owner accounts can only ever hold `role == 'member'`; no member can promote themselves or another user to Admin.
3. **Flat Isolation** — Members of one flat can never read or write another flat's workspace, expenses, groceries, or member directory.
4. **Password-Protected Admin Panel** — Admin actions verify the Admin's live Firebase credentials via re-authentication and clear any generated credential previews from memory on lock.
5. **Tamper-Proof Full Activity & Click Tracker** — Every member login, tab click, expense add/edit (with old → new price diff), delete, settlement, grocery item, meal attendance toggle, cook swap, reminder, assistant query, budget change, and admin action is permanently stored in Cloud Firestore (`/flats/{flatId}/activityLogs` is append-only with `allow update, delete: if false`, and `/flats/{flatId}/analytics/{memberUid}` restricts each member to atomic updates on their own counter doc only).
6. **Non-Destructive Future-Proof Data Protection** — All app data lives in Cloud Firestore independent of frontend deployments. New features only add **optional** fields (`schemaVersion`, `lastSeenAt`, `updatedByName`) and never overwrite existing records; backup restores use additive deduplicated merging (`mergeWorkspaceBackupInFirestore`) so existing expenses and settlements are never erased.
7. **Production Demo Safeguard** — Production builds block the bundled demo project so a live deployment can never accidentally run on demo credentials.

### Operational Security Checklist

- **Never commit secrets**: Keep `.env`, API keys, and any Firebase Admin SDK service-account JSON files out of Git (`.env*` is ignored in `.gitignore`).
- **Keep Admin credentials private**: Only the single Flat Admin should know the Admin password. Every flatmate gets their own unique login generated in the Admin Panel.
- **Lock joins once your flat is set up**: After creating accounts for all flatmates, toggle **Lock Joins** inside the Admin Panel so nobody can join via invite code.
- **Revoke access when a roommate leaves**: Pause or remove their account in the Admin Panel and rotate the invite passcode.

> Note: Firebase web config values (`apiKey`, `projectId`, `appId`) are public client identifiers by design; real access control is enforced by Firebase Authentication and [`firestore.rules`](./firestore.rules). See [`security_spec.md`](./security_spec.md) for full details.

---

## Technology

- React 19, TypeScript, Tailwind CSS, and Vite
- Firebase Authentication (Email/Password + optional Google) and Cloud Firestore with offline persistence
- Express local dev server (`server.ts`)
- GitHub Actions automated deployment to GitHub Pages

---

## Local Development

Requirements: **Node.js 22.12+** and **npm**.

```sh
npm install
npm run dev
```

Open [`http://localhost:3000`](http://localhost:3000) in your browser.

### Quality Checks

```sh
npm run lint   # TypeScript type-check
npm test       # Unit tests
npm run build  # Production bundle in dist/
```

---

## Firebase & Deployment Setup

See [`DEPLOYMENT.md`](./DEPLOYMENT.md) for the full step-by-step guide. In brief:

1. Create a Firebase project, enable **Email/Password** under **Authentication → Sign-in method**, and add your deployment domain under **Authentication → Settings → Authorized domains**.
2. Create a Cloud Firestore database and deploy [`firestore.rules`](./firestore.rules):
   ```sh
   npx firebase-tools deploy --only firestore:rules --project <YOUR_PROJECT_ID>
   ```
3. Supply your Firebase web config via `VITE_FIREBASE_*` environment variables (`.env` locally or **GitHub Settings → Secrets and variables → Actions → Variables**) or [`firebase-applet-config.json`](./firebase-applet-config.json).
4. Push to `main` to deploy automatically to GitHub Pages via [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml).

### Optional Server Variables (Local / Custom Backend Only)

Copy `.env.example` to `.env` only if running `server.ts` with optional AI features:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Optional Gemini AI for Mess Assistant (server-side only; never expose in frontend code). |
| `APP_URL` | Optional public base URL for links. |
