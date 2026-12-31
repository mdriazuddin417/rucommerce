# AiPraktor Security Specification

## 1. Data Invariants
1. Every document across `/users/{userId}`, `products`, `customers`, `conversations`, `messages`, `orders`, `kb`, `followups`, and `appointments` strictly belongs to `userId` (`ownerId == request.auth.uid`).
2. Cross-tenant reads and writes are impossible because every rule requires `isOwner(userId)` and `request.auth.token.email_verified == true` for writes.
3. All PII (`phone`, `address`, customer chat transcripts) is isolated under the authenticated merchant's private `/users/{userId}` subtree.
4. Every document ID matches `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
5. Every string enforces a strict `.size()` upper bound to prevent resource exhaustion.
6. Immutable fields (`ownerId`, `createdAt`) cannot change after document creation.
7. Terminal states on orders (`delivered`, `cancelled`) and appointments (`completed`, `cancelled`) lock further updates.
8. Messages subcollection uses a parent `get()` Master Gate check verifying the parent conversation exists and is owned by `request.auth.uid`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Cross-user read**: Authenticated user `alice` reads `/users/bob/orders`.
2. **Owner spoofing**: `alice` creates `/users/alice/orders/ord1` with `ownerId: "bob"`.
3. **Unverified email write**: Unverified account writes `/users/alice/products/p1`.
4. **Shadow field injection**: Create product containing ghost key `isAdmin: true`.
5. **Oversized string poisoning**: Create KB entry with `answer` > 1500 characters.
6. **ID poisoning**: Create order with ID containing spaces or > 128 chars.
7. **Immutable field tampering**: Update order changing `ownerId` or `createdAt`.
8. **Negative numeric poisoning**: Create product with `price: -500` or `stock: -10`.
9. **Terminal state bypass**: Update an order already in `status: "delivered"` to `"pending"`.
10. **Orphan message write**: Create message under non-existent `conversationId`.
11. **Invalid enum injection**: Create conversation with `channel: "telegram_unknown"`.
12. **Client-side blanket list**: Unauthenticated list query on `/users/alice/customers`.
