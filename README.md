# Flat Mess

**A shared home for your flat's menu, cooking rota, expenses, and reminders.**

Flat Mess helps roommates stay in sync about who's cooking, what's on the
menu, and how shared costs add up. It combines a daily dashboard with a
rotating cook schedule, expense splitting, monthly settlements, and optional
AI and WhatsApp integrations.

## Features

- **Secure member login & shared group sync** — Mandatory Member Login Name + Password gate powered by Firebase Authentication and invite-protected Cloud Firestore rules. Every flatmate gets their own password, joins via a secret Group Invite Passcode, and stays in real-time sync with Admin/Member roles and join-lock controls.
- **Today dashboard & meal attendance** — See today's cook, lunch and dinner, kitchen duties, personal next-turn countdown, and live "Who's Eating Today?" In/Out headcount toggles.
- **Menu and rota** — Plan a seven-day menu, follow the rotating cook schedule, and handle date-specific cook changes.
- **Shared expenses & audit trail** — Record and categorize purchases, split among all or only members eating today, see who logged each entry, and restrict edits/deletes to the Flat Admin or creator.
- **Monthly summaries, settlement tracking & CSV export** — Review spending, budget progress, per-person balances, minimum-transfer settlements, mark transfers as Paid (Cash / JazzCash / EasyPaisa / Bank), and export monthly RFC-4180 CSV reports.
- **Shared grocery & supplies list** — Live pantry checklist where any member adds needed items, ticks them off while shopping, and converts bought items into an expense in one click.
- **Reminders** — Prepare or schedule cooking-day messages, with optional
  WhatsApp Cloud API delivery.
- **Mess Assistant** — Instant built-in assistant grounded in your live menu,
  recipes, and expenses, plus optional Gemini 2.5 AI via `.env` or a browser-local key.
- **Multi-device sign-in & sync** — Sign in with Google to synchronize one shared
  flat workspace across phones and desktops in real time via Cloud Firestore with
  offline persistence.
- **Backup, restore & PWA install** — Export/import validated JSON flat backups
  and install Flat Mess to your phone's home screen.
- **Dish guidance** — Browse cooking methods and step-by-step recipes for
  dishes in the menu.

## Technology

- React 19, TypeScript, and Vite
- Express server for the app API and local development
- Firebase Authentication and Cloud Firestore for signed-in workspaces
- Optional Google Gemini and WhatsApp Cloud API integrations

## Requirements

- Node.js 22.12 or newer
- npm

## Get started

Install dependencies and start the app:

```sh
npm install
npm run dev
```

Open the local address printed in the terminal (usually
[`http://localhost:3000`](http://localhost:3000)).

The menu, rota, expenses, and local API work without AI or WhatsApp credentials.
The server saves local data under `.data/`; signed-in workspace data is
synchronized with Firebase.

## Configuration

### Firebase (Member Login, Shared Group Sync & Security Rules)

See [`DEPLOYMENT.md`](./DEPLOYMENT.md) for the complete 5-step setup guide for connecting your own Firebase project and GitHub Pages deployment.

Firebase config is read from `VITE_FIREBASE_*` environment variables (in `.env` or GitHub Actions Variables) with fallback to [`firebase-applet-config.json`](./firebase-applet-config.json):

1. Enable **Email/Password** (and optionally **Google**) under **Firebase Console → Authentication → Sign-in method**.
2. Create a Cloud Firestore database and publish [`firestore.rules`](./firestore.rules).
3. Add your deployment hostname (e.g. `tatheer583.github.io`) under **Authentication → Settings → Authorized domains**.

Firebase web configuration identifies the project; enforce access with
Authentication and Firestore Security Rules. Never put service-account
credentials or other private server secrets in frontend files.

### Optional integrations

Copy `.env.example` to `.env` if you want to configure integrations locally.
For PowerShell:

```powershell
Copy-Item .env.example .env
```

For macOS/Linux:

```sh
cp .env.example .env
```

Set these only when you need the related feature:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Enables the Mess Assistant. Keep the key in the server-side `.env` file or deployment secret manager. |
| `WHATSAPP_ACCESS_TOKEN` | Optional WhatsApp Business Cloud API token for direct reminders. |
| `WHATSAPP_PHONE_NUMBER_ID` | Phone number ID associated with the WhatsApp token. |
| `APP_URL` | Optional public URL for the deployed app. |

Never commit `.env` or paste private API credentials into client-side code.

## Development

```sh
npm run dev
npm run lint
npm test
npm run build
```

- `npm run dev` starts the Express API and Vite development server.
- `npm run lint` runs the TypeScript check.
- `npm test` runs the unit test suite.
- `npm run build` creates the production frontend in `dist/`.
- `npm start` serves the production build when `NODE_ENV=production`.

## Production

Build the project, then start the server with Node.js 22.12 or newer:

```sh
npm run build
npm start
```

Set `NODE_ENV=production` and configure any required integration variables in
your hosting provider's environment or secret manager. Persist `.data/` if you
use the local server store; signed-in cloud workspaces require Firebase to be
configured and accessible.

### GitHub Pages (Static Deployment)

Push to `main` to deploy automatically via [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml):

1. In GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. In Firebase Console (**Authentication → Settings → Authorized domains**), add your GitHub Pages hostname (e.g. `tatheer583.github.io`) so Google Sign-In and live multi-device Firestore sync work across all flatmates' phones.
3. Optional: set a repository variable `VITE_API_BASE_URL` pointing to a hosted `server.ts` instance if you also want server-side Gemini AI and WhatsApp Cloud API delivery on GitHub Pages.
