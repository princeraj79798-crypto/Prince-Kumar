# PRINCE LIFE — Firestore Security Specification

## 1. Data Invariants
1. Every document write requires a verified Firebase Auth user (`request.auth != null && request.auth.token.email_verified == true`).
2. Administrator identity (`isAdmin()`) is derived strictly from the bootstrapped verified email (`princeraj7979871606@gmail.com`) or existence of `/admins/{request.auth.uid}`. Never trust client-provided role fields or custom claims.
3. All `list` queries enforce server-side scoping (`isAdmin()` or `resource.data.createdBy == request.auth.uid` / `linkedUid == request.auth.uid`). No blanket `isSignedIn()` reads exist.
4. `users/{uid}` contains PII and restricts `get` strictly to `isOwner(uid) || isAdmin()`, with `list` restricted strictly to `isAdmin()`.
5. Non-admin users cannot self-assign `role: "admin"` during profile creation or escalate their own role on update.
6. Every document ID passes `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars) on single-document operations (`get`, `create`, `update`, `delete`).
7. All `create` operations enforce exact key allowlists (`hasAll` + `hasOnly`), type guards, numeric bounds, and `createdAt == request.time` & `updatedAt == request.time`.
8. All `update` operations wrap logic in `isValid[Entity](incoming())`, enforce immutable `createdBy` / `createdAt`, and allowlist changed fields with `affectedKeys().hasOnly(...)`.
9. Every policy creation validates that `category` is strictly one of the 8 approved PRINCE LIFE product categories and that `premiumAmount >= 0` and `sumAssured >= 0`.
10. Every payment record enforces `amount > 0` and valid status enum (`Paid`, `Pending`, `Overdue`).

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated read of `/customers/{id}`.
2. Verified agent attempting to set `role: "admin"` when creating `/users/{uid}`.
3. Verified agent attempting to update their own `/users/{uid}` with `{"role": "admin"}`.
4. Unverified email matching `princeraj7979871606@gmail.com` attempting admin read on `/admins/{uid}`.
5. Shadow update injecting `{"isVerified": true}` into `/customers/{id}`.
6. Creating a `/policies/{id}` with an invalid category `"Space Insurance"`.
7. Creating a `/policies/{id}` with negative `premiumAmount: -500`.
8. Creating a `/customers/{id}` with a 2KB document ID or string exceeding `maxLength`.
9. Non-admin agent attempting `list` on `/customers` without scoping `createdBy == request.auth.uid`.
10. Creating a `/payments/{id}` with `createdBy` spoofed to another user's UID.
11. Updating a `/policies/{id}` and mutating immutable `createdAt` or `createdBy`.
12. Non-admin attempting to delete an `/agents/{id}` document they do not own or modify `/settings/prince_life_config`.
