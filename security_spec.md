# Firestore Security Spec

## Data Invariants
1. Every document inside `/users/{userId}/...` belongs strictly to `userId` (`ownerId == request.auth.uid`), and writes require `request.auth.token.email_verified == true`.
2. Unauthenticated callers cannot read or write any document.
3. Document IDs must match `^[a-zA-Z0-9_\-]+$` with length `<= 128`.
4. `ownerId` and `createdAt` are immutable after creation; timestamps must equal `request.time`.
5. `orders` reaching terminal states (`completed`, `cancelled`) cannot be modified by non-admin clients.
6. `auditLogs` are append-only (no update/delete by non-admin clients).
7. All `allow list` queries evaluate `resource.data.ownerId == request.auth.uid` on the server.
8. Arrays (`orders.items`) are strictly bounded (`size() <= 50`) and type-checked.

## Dirty Dozen Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Identity Spoof**: Creating `/users/alice/customers/c1` with `ownerId: "bob"` while signed in as `alice`.
2. **Shadow Field Injection**: Creating a customer with extra field `isAdmin: true`.
3. **Unverified Admin Email Spoof**: Request with `email: "mr.amrahmovsumov@gmail.com"` and `email_verified: false`.
4. **Cross-Tenant PII Read**: `bob` calling `get` or `list` on `/users/alice/customers`.
5. **ID Poisoning**: Creating a document with ID exceeding 128 chars or containing `$`/`..`.
6. **Client Timestamp Tampering**: Creating a record with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
7. **Immutable Field Overwrite**: Updating `ownerId` or `createdAt` on an existing deal.
8. **Terminal State Bypass**: Non-admin updating an `order` whose existing `status` is `"completed"`.
9. **Audit Tampering**: Non-admin attempting `update` or `delete` on `/users/alice/auditLogs/aud1`.
10. **Unbounded Array Bomb**: Creating an `order` with 51+ line items.
11. **Value Poisoning**: Updating `deal.value` to a string or `customer.fullName` to a 500-char string.
12. **Blanket Unscoped List**: Querying `/users/alice/orders` without verifying owner match on `resource.data`.
