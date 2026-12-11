# Flat Mess Security Specification

## 1. Authentication & Group Access Invariants
1. **Mandatory Login Gate**: Unauthenticated visitors on the frontend see only the Member Login / Join Group screen. No flatmate PII, expenses, menu, or phone numbers are fetched or rendered before authentication.
2. **Server-Side Credential Verification**: Member passwords are never stored or checked in frontend code. Login names (e.g., `tatheer`) map deterministically to Firebase Auth Email/Password identities (or full emails) and are verified by Firebase Authentication.
3. **Private User Profiles (`/users/{userId}`)**: Readable and writable only when `request.auth.uid == userId`; listing is denied.
4. **Shared Group Membership (`/flats/{flatId}/members/{uid}`)**:
   - Listing `/flats` is denied to prevent flat enumeration.
   - Only users with an `active` membership doc under `/flats/{flatId}/members/{request.auth.uid}` can read or interact with `/flats/{flatId}` and its subcollections (`expenses`, `settlements`, `groceries`, `chatMessages`).
   - Joining a flat requires BOTH a valid `flatId` AND a matching `inviteCode` verified server-side against `/flats/{flatId}/meta/invite` while `allowJoin == true`.
   - `/flats/{flatId}/meta/invite` is readable and writable **only by flat Admins** (`isFlatAdmin(flatId)`). Admins can rotate the invite code or lock new joins (`allowJoin = false`) at any time.
5. **Single-Admin Role-Based Access Control (1 Owner Admin + Flat Members)**:
   - **Strictly One Admin**: Only the single flat owner (`ownerUid == request.auth.uid`) holds Admin privileges. No other member can be created with or promoted to `admin`.
   - **Single Admin** can update flat settings (`flatName`, `currency`, `monthlyBudgetLimit`, `rotaStartDate`, `flatmates`, `weeklyMenu`, `reminderConfig`), create unique member logins, revoke/remove members, rotate/lock invite passcodes, and moderate expenses/settlements/groceries.
   - **Members** can log expenses, edit/delete **only their own** expenses (`createdByUid == request.auth.uid`), swap cooks (`cookOverrides`), toggle daily meal attendance (`mealAttendance`), mark settlements paid, and collaborate on the shared grocery list.
   - Members **cannot** self-promote to `admin` or reactivate their own `revoked` status, and no one can demote or remove the flat `ownerUid`.
6. **Data Validation & Immutable Audit Fields**:
   - All document IDs satisfy `^[a-zA-Z0-9_-]+$` and length `<= 128`.
   - `createdAt` / `joinedAt` must equal `request.time` on create and are immutable on update.
   - `createdByUid` is bound to `request.auth.uid` on create and immutable on update.
   - Strict `keys().hasOnly(...)` allowlists block ghost/shadow field injection on every collection.

## 2. Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read or write to `/flats/{flatId}` or any subcollection (`request.auth == null`).
2. Signed-in non-member reading `/flats/{otherFlatId}` or listing `/flats`.
3. Non-member attempting to read `/flats/{flatId}/meta/invite`.
4. Joining `/flats/{flatId}/members/{uid}` with a wrong `inviteCode` or while `allowJoin == false`.
5. Joining with `role: 'admin'` via invite code (privilege escalation).
6. Regular member updating their own `role` to `'admin'` or updating `monthlyBudgetLimit` / `flatmates`.
7. Revoked member (`status == 'revoked'`) attempting to read or write any flat data.
8. Member editing or deleting another member's expense (`existing().createdByUid != request.auth.uid`).
9. Shadow/ghost field injection (`isAdmin: true`, rejected by `keys().hasOnly(...)`).
10. Invalid expense/settlement values (`amount <= 0`, `fromId == toId`, oversized description/ID, client-forged `createdAt`).
11. Tampering with `/flats/{flatId}/activityLogs/{logId}` or `/flats/{flatId}/analytics/{memberUid}` — activity logs are strictly append-only (`allow update, delete: if false`), and analytics docs allow each active member to update only their own usage/tab-click record (`request.auth.uid == memberUid`, `allow delete: if false`).
12. Destructive schema migrations — new Firestore fields (`schemaVersion`, `lastSeenAt`, `lastDevice`, `updatedAt`, `updatedByName`) must remain **optional** in `firestore.rules` so future app updates never break or erase existing flat data.
