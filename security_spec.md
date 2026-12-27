# Security Specification & Payload-First Invariants

## Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read, created, updated, or deleted by its verified owner (`request.auth.uid == userId` and `email_verified == true`).
2. `UserProfile.ownerId` and `UserProfile.createdAt` are immutable after creation; timestamps must match `request.time`.
3. No API keys, raw secrets, or credentials may be stored in Firestore documents; only search preferences (`defaultEngine`, `defaultRegion`, `safeSearch`, `theme`) are persisted.
4. A `Bookmark` document at `/users/{userId}/bookmarks/{bookmarkId}` cannot exist without an existing parent `/users/{userId}` document (Master Gate) and strict owner match.
5. A `SavedSearch` document at `/users/{userId}/searches/{searchId}` cannot exist without an existing parent `/users/{userId}` document (Master Gate) and strict owner match.
6. All document IDs (`userId`, `bookmarkId`, `searchId`) must match `^[a-zA-Z0-9_\\-]+$` and have length `<= 128`.
7. All strings enforce explicit `.size()` bounds matching `firebase-blueprint.json`, and all URLs must start with `https://` or `http://`.

## Dirty Dozen Payloads (Must All Yield `PERMISSION_DENIED`)
1. Unauthenticated read on `/users/uid1`.
2. Unverified email user (`email_verified: false`) writing `/users/uid1`.
3. User `uid2` reading `/users/uid1` (PII email isolation check).
4. User `uid1` creating `/users/uid1` with `ownerId: "uid2"` (identity spoofing).
5. User `uid1` creating `/users/uid1` with extra ghost field `isAdmin: true` (shadow field).
6. User `uid1` updating `/users/uid1` with modified `createdAt` or `ownerId` (immortal field tampering).
7. User `uid1` updating `/users/uid1` with `defaultEngine: "invalid"` (enum/value poisoning).
8. User `uid1` creating bookmark with 1500-char `title` (boundary overflow).
9. User `uid1` creating bookmark with `url: "javascript:alert(1)"` (unsafe URL scheme).
10. User `uid1` creating bookmark or search when `/users/uid1` parent doc does not exist (orphan write).
11. User `uid1` injecting junk document ID with spaces/slashes/length > 128 (ID poisoning).
12. User `uid2` listing `/users/uid1/bookmarks` or `/users/uid1/searches` (cross-tenant list scraping).
