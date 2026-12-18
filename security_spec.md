# FleetBridge Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity Integrity**: Every user profile (`/users/{userId}`), driver profile (`/driver_profiles/{driverId}`), and verification request (`/user_verifications/{uid}`) must match `request.auth.uid`. Users cannot self-assign `role == 'admin'` or `verificationStatus == 'verified'`.
2. **Verified Gate**: Only verified users (`users/{uid}.verificationStatus == 'verified'`) or admins can read Level 1 ride requirements, access Level 2 passenger records, post ride requirements, or submit vehicle offers. Unauthenticated visitors cannot read any operational collections.
3. **Two-Level PII Isolation**: Individual passenger records live exclusively inside `/ride_requirements/{rideId}/passengers/{passengerId}` and are unreadable to unauthenticated or unverified accounts.
4. **Supervisor-Only Posting**: Drivers cannot create `ride_requirements` documents; only verified `supervisor` or `admin` accounts can publish requirements.
5. **Single Assignment & Terminal Locking**: Once a `ride_requirements/{rideId}` status reaches `completed` or `cancelled`, non-admin updates are blocked. Only the posting supervisor (or admin) can accept an offer or cancel their requirement.
6. **Provider-Scoped Offers**: Vehicle offers can only be read by the posting supervisor, the offering provider, or an admin. Only verified providers can submit offers, and they cannot mark their own offer `Accepted`.
7. **Notification & Audit Isolation**: Users can only list/read notifications where `recipientUid == request.auth.uid`, and can only update the `read` flag.

## 2. Adversarial "Dirty Dozen" Payloads Blocked by Rules
1. Unauthenticated read on `/ride_requirements` -> `PERMISSION_DENIED`
2. Unauthenticated read on `/ride_requirements/{rideId}/passengers` -> `PERMISSION_DENIED`
3. Unverified (`pending`) user reading `/ride_requirements/{rideId}/passengers` -> `PERMISSION_DENIED`
4. User creating `/users/{uid}` with `role: 'admin'` or `verificationStatus: 'verified'` -> `PERMISSION_DENIED`
5. User updating own `/users/{uid}` to change `verificationStatus` to `'verified'` -> `PERMISSION_DENIED`
6. User creating `/users/{uid}` with ghost field `isSuperUser: true` -> `PERMISSION_DENIED`
7. Driver attempting to create `/ride_requirements/{rideId}` -> `PERMISSION_DENIED`
8. Non-owner supervisor attempting to update another supervisor's `/ride_requirements/{rideId}` -> `PERMISSION_DENIED`
9. Provider attempting to set `status: 'Accepted'` when creating `/vehicle_offers/{offerId}` -> `PERMISSION_DENIED`
10. Unrelated user attempting to list `/notifications` without `recipientUid == request.auth.uid` -> `PERMISSION_DENIED`
11. User injecting >128 char document ID or 1MB string payload -> `PERMISSION_DENIED`
12. Client forging `createdAt` timestamp instead of `request.time` -> `PERMISSION_DENIED`
