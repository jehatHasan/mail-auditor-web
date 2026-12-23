# Security Specification — مدقق البريد (Firestore Text-Only Cloud Sync)

## 1. Data Invariants
1. Every document under `/users/{userId}/...` belongs strictly to `userId` (`request.auth.uid == userId`).
2. `ownerId` MUST equal `request.auth.uid` on create and remain immutable on update.
3. No images or binary data (`imageUri` removed) are stored in Firestore; every string field has strict `.size()` caps.
4. `createdAt` (on sessions, groups, scans) and `updatedAt` (on sessions, resentParcels) MUST equal `request.time`.
5. `email_verified == true` is required for all write operations.
6. All document IDs (`userId`, `sessionId`, `groupId`, `itemId`, `scanId`, `parcelId`) match `^[a-zA-Z0-9_\-]+$` with max length 128.
7. Every subcollection (`groups`, `items`, `scans`) verifies parent `session` exists on create via `exists()` / `existsAfter()`.
8. `allow list` rules explicitly enforce `resource.data.ownerId == request.auth.uid` AND `request.auth.uid == userId`.
9. PII (`receiverPhone`, `address`, `seller`) is strictly isolated under `/users/{userId}/...` and never readable by other users.

## 2. The "Dirty Dozen" Attack Payloads (All MUST return PERMISSION_DENIED)
1. **Unauthenticated read/write** to `/users/u1/sessions/s1`.
2. **Unverified email write** (`email_verified: false`) attempting to create a session.
3. **Cross-user spoof**: User `u2` reading or writing `/users/u1/sessions/s1`.
4. **OwnerId spoofing**: User `u1` creating a session with `ownerId: "u2"`.
5. **Shadow field injection**: Creating a `ScanRecord` containing an extra `imageUri` or `isAdmin: true` field.
6. **ID Poisoning**: Creating a document with a 500-character or invalid-symbol document ID (`s1$bad!`).
7. **Forged timestamp**: Creating a session with `createdAt: "2020-01-01"` instead of `request.time`.
8. **Immutable field tampering**: Updating `ownerId` or `createdAt` on an existing session.
9. **Oversized text (Denial of Wallet)**: Writing a `ManifestItem.address` with 5,000 characters (exceeds 400).
10. **Invalid enum value**: Creating a `ScanRecord` with `status: "HACKED"`.
11. **Orphaned subcollection write**: Creating an item under a non-existent `sessionId`.
12. **Blanket list query**: User `u2` listing `/users/u1/resentParcels`.
