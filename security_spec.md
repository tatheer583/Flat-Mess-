# Flat Mess Security Specification

## 1. Data Invariants
1. Every `/users/{userId}` document can only be read or written by the verified authenticated user whose `request.auth.uid == userId`.
2. Every `/flats/{flatId}` workspace must carry `ownerUid == request.auth.uid`, a non-empty `flatName` (`<= 80` chars), a positive numeric `monthlyBudgetLimit`, and bounded `flatmates` (`<= 8`) and `weeklyMenu` (`== 7`) lists.
3. Every subcollection document under `/flats/{flatId}/expenses/{expenseId}` and `/flats/{flatId}/chatMessages/{messageId}` must pass the Master Gate checking that the parent `/flats/{flatId}` document exists and belongs to `request.auth.uid`.
4. All document IDs (`userId`, `flatId`, `expenseId`, `messageId`) must satisfy `^[a-zA-Z0-9_-]+$` and length `<= 128`.
5. `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on updates.

## 2. Adversarial "Dirty Dozen" Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/flats/{flatId}` (`request.auth == null`).
2. Unverified email write (`request.auth.token.email_verified == false`).
3. Cross-user read/list on `/flats` (`resource.data.ownerUid != request.auth.uid`).
4. Cross-user PII read on `/users/{otherUid}`.
5. Identity spoofing on create (`ownerUid != request.auth.uid`).
6. Shadow/ghost field injection (`isAdmin: true` in payload, rejected by `keys().hasOnly(...)`).
7. Oversized ID injection (`flatId` of 1,500 chars, rejected by `isValidId()`).
8. Oversized expense description (`description.size() > 200`).
9. Negative or zero expense amount (`amount <= 0`).
10. Unbounded `splitBetweenIds` list (`splitBetweenIds.size() > 8` or `0`).
11. Mutating immutable `createdAt` or `ownerUid` on update.
12. Client-forged timestamp on create (`createdAt != request.time`).
