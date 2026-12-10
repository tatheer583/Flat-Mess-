# Flat Mess — Production Firebase Integration & Deployment Guide

Follow this checklist to connect your own **production Firebase project** so every flatmate logs in securely with their own **Login Name & Password**, shares one real-time flat workspace, and stays isolated from every other group.

> **Important Production Safeguard:** Flat Mess blocks sign-in and group creation in production builds (`npm run build`) if the app is still pointing to the bundled demo project (`gen-lang-client-0437245916`) or has incomplete `VITE_FIREBASE_*` variables. Demo configuration can never silently masquerade as production.

---

## 1. Create Your Custom Firebase Project
1. Open [Firebase Console](https://console.firebase.google.com/) and click **Add project** (e.g. `flat-4b-mess-prod`).
2. Inside the project overview, click **Add app → Web (`</>`)**, register an app name (e.g. `flat-mess-web`), and copy the Firebase SDK config object:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `storageBucket`
   - `messagingSenderId`
   - `appId`

> Note: Firebase Web config values are **public project identifiers** (not private secrets). Never put Firebase Admin SDK service-account private keys or server secrets (`GEMINI_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `API_ADMIN_TOKEN`) into any `VITE_*` variable or frontend file.

---

## 2. Configure Firebase Authentication
1. In Firebase Console, open **Build → Authentication → Get started**.
2. Open the **Sign-in method** tab:
   - Enable **Email/Password** *(required for Member Login Name + Password)*.
   - Optional: Enable **Google** if you also want "Continue with Google".
3. Open **Authentication → Settings → Authorized domains** and verify these hostnames are listed:
   - `localhost` (for local development)
   - `tatheer583.github.io` (or your custom domain for GitHub Pages)

---

## 3. Create Cloud Firestore & Publish Security Rules
1. Open **Build → Firestore Database → Create database**.
2. Choose your nearest region (e.g. `asia-south1` / `me-central1` / `europe-west1`) and start in **Production mode** (default deny).
3. Leave the database ID as `(default)` (or note your custom named database ID for `VITE_FIREBASE_DATABASE_ID`).
4. Publish [`firestore.rules`](./firestore.rules) using **either** method:
   - **Firebase Console**: Open **Firestore Database → Rules**, paste the entire contents of [`firestore.rules`](./firestore.rules), and click **Publish**.
   - **Firebase CLI**:
     ```sh
     firebase login
     firebase use <your-project-id>
     firebase deploy --only firestore:rules
     ```

### What [`firestore.rules`](./firestore.rules) Enforces Server-Side
| Collection Path | Read Access | Write Access |
| --- | --- | --- |
| `/users/{uid}` | Own profile only (`list` denied) | Own profile only; immutable `uid`/`createdAt`, server `updatedAt` |
| `/flats/{flatId}` | Active member of `flatId` only (`list` denied — strict group isolation) | Admin: all flat settings; Member: `cookOverrides` & `mealAttendance` only; Delete: Owner only |
| `/flats/{flatId}/meta/invite` | Admin of `flatId` only (`list` denied) | Admin of `flatId` only (stores `inviteCode` & `allowJoin`) |
| `/flats/{flatId}/members/{uid}` | Active members of `flatId` (or own doc) | Create via owner bootstrap OR matching `inviteCode` while `allowJoin == true`; Update: Admin (owner protected) or self (`displayName`/`flatmateId` & scrubbing `inviteCode`); Delete: Admin (owner protected) |
| `/flats/{flatId}/expenses/{id}` | Active members of `flatId` | Create: active member; Update/Delete: Admin or creator (`createdByUid`) |
| `/flats/{flatId}/settlements/{id}` | Active members of `flatId` | Create: active member; Update: denied; Delete: Admin or creator |
| `/flats/{flatId}/groceries/{id}` | Active members of `flatId` | Create/Update: active member; Delete: Admin, creator, or bought item |
| `/flats/{flatId}/chatMessages/{id}` | Active members of `flatId` | Create: active member; Update: denied; Delete: Admin or creator |

---

## 4. Connect Your Firebase Project

### A. Local Development (`.env`, gitignored)
Copy `.env.example` to `.env` (never commit `.env`) and fill in your 4 required + optional Firebase Web variables:

```env
VITE_FIREBASE_API_KEY="AIza..."
VITE_FIREBASE_AUTH_DOMAIN="your-project.firebaseapp.com"
VITE_FIREBASE_PROJECT_ID="your-project"
VITE_FIREBASE_STORAGE_BUCKET="your-project.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="1234567890"
VITE_FIREBASE_APP_ID="1:1234567890:web:abcdef123456"
# Leave blank when using Firestore's default "(default)" database:
VITE_FIREBASE_DATABASE_ID=""
# Optional custom domain suffix for short login names (default: members.flatmess.app)
VITE_AUTH_EMAIL_DOMAIN="members.flatmess.app"
```

Restart `npm run dev` and open `http://localhost:3000`. The amber **"Demo Firebase Mode"** notice should disappear immediately.

### B. GitHub Pages Production Deployment (Recommended: GitHub Actions Variables)
1. Open your GitHub repository → **Settings → Secrets and variables → Actions → Variables** tab.
2. Add these repository variables:
   - `VITE_FIREBASE_API_KEY` *(required)*
   - `VITE_FIREBASE_AUTH_DOMAIN` *(required)*
   - `VITE_FIREBASE_PROJECT_ID` *(required)*
   - `VITE_FIREBASE_APP_ID` *(required)*
   - `VITE_FIREBASE_STORAGE_BUCKET` *(recommended)*
   - `VITE_FIREBASE_MESSAGING_SENDER_ID` *(recommended)*
   - `VITE_FIREBASE_DATABASE_ID` *(only if using a non-default named Firestore database)*
   - `VITE_AUTH_EMAIL_DOMAIN` *(optional; defaults to `members.flatmess.app`)*
3. Verify **Settings → Pages → Source** is set to **GitHub Actions**.
4. Push to `main` (or trigger **Deploy Flat Mess to GitHub Pages** via `workflow_dispatch`). [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml) runs `npm run lint`, `npm test`, `npm run build`, and deploys `dist/`.

*(Alternative: replace [`firebase-applet-config.json`](./firebase-applet-config.json) with your Firebase Web config and set `"firestoreDatabaseId": ""`. Note that `VITE_FIREBASE_*` variables always take priority over `firebase-applet-config.json` when all 4 required env vars are set.)*

---

## 5. Production Verification Checklist (Before Inviting Flatmates)
1. **Confirm custom project active**: Open the app → verify there is **no** red/amber Demo banner on the Login page. After signing in, open **Group → Cloud Sync & Firebase Project** and confirm:
   - **Project ID** matches your custom Firebase project
   - **Firestore DB** shows `(default)` (or your intended named DB)
   - **Environment** shows **Custom Firebase Project**
   - Status badge shows **Live**
2. **Create your flat (Admin)**: Tap **Create Flat**, choose your **Flat Group ID** (e.g. `flat-4b-mess`), Admin Login Name (e.g. `tatheer`), and strong password (8+ chars, letters + numbers).
3. **Test member onboarding & isolation**:
   - Open **Group → Group Invite & Join Lock** → copy the WhatsApp invite.
   - In an incognito window, join using the **Group ID + Invite Passcode** with a test member login name.
   - Verify the member sees real-time updates (expenses, attendance, groceries) immediately and **cannot** edit budget/menu/other members' expenses or see the Invite Passcode.
4. **Test offline & reconnect**: Toggle browser DevTools → Network → Offline, log an expense or toggle meal attendance, then go back Online — verify the header status transitions `Live → Offline → Syncing → Live` and syncs across tabs/devices.
5. **Lock new joins once everyone is onboarded**: In **Group → Group Invite & Join Lock**, click **Lock New Joins** (and optionally **Rotate Passcode**) so no outsider can ever join even with an old invite message.
