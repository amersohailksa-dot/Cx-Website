# Firestore Security Specification & TDD Test Harness

## 1. Data Invariants
1. **Valid Entity Identity**: Every document must maintain an ID corresponding to standard identifier patterns (`^[a-zA-Z0-9_\\-]+$`) with a maximum length of 128 characters.
2. **Task Assignment Invariant**: Every `TaskAssignment` must reference a valid `projectId` and valid `assignedToUserId`.
3. **Execution Integrity**: Every `TestExecution` must be linked to a valid `assignmentId` and valid `technicianUserId`.
4. **Approval Integrity**: An `AdminApproval` must contain a valid `assignmentId` and approved/rejected decision from authorized personnel.
5. **Settings Isolation**: A `UserSettings` document ID must match the target `userId` so that users configure their own individual settings.
6. **Immutable Historical Audit**: `AuditLogEntry` records cannot be updated or deleted once created.
7. **System Meta Protection**: `meta` and `systemSettings` can only be configured by authorized administrative operations.

---

## 2. The "Dirty Dozen" Malicious Payloads

1. **Payload 1 (ID Poisoning Attack)**:
   - Collection: `/assignments`
   - Document ID: `../malicious/path/../../junk` (Contains path traversal sequences)
   - Expected Result: `PERMISSION_DENIED`
2. **Payload 2 (Denial of Wallet - 2MB String in Instructions)**:
   - Collection: `/assignments`
   - Data: `{ "instructions": "<2MB string of repeating chars>" }`
   - Expected Result: `PERMISSION_DENIED`
3. **Payload 3 (Orphaned Task Write without Project ID)**:
   - Collection: `/assignments`
   - Data: `{ "equipmentTag": "AHU-01", "assignedToUserId": "usr-tech-01" }` (Missing required `projectId`)
   - Expected Result: `PERMISSION_DENIED`
4. **Payload 4 (Ghost Field Injection / Shadow Update)**:
   - Collection: `/users`
   - Data: `{ "role": "admin", "isSuperRootBypass": true }`
   - Expected Result: `PERMISSION_DENIED`
5. **Payload 5 (Identity Spoofing - Impersonating Admin on Task Creation)**:
   - Collection: `/assignments`
   - Data: `{ "assignedByUserId": "usr-admin-01" }` without admin authorization
   - Expected Result: `PERMISSION_DENIED`
6. **Payload 6 (Terminal State Bypass on Approved Assignment)**:
   - Collection: `/assignments`
   - Data: Attempt to regress status from `Approved` to `Assigned`
   - Expected Result: `PERMISSION_DENIED`
7. **Payload 7 (Audit Log Tampering - Deletion Attack)**:
   - Collection: `/auditLog`
   - Operation: `delete`
   - Expected Result: `PERMISSION_DENIED`
8. **Payload 8 (Audit Log Modification - Overwrite Attack)**:
   - Collection: `/auditLog`
   - Operation: `update`
   - Expected Result: `PERMISSION_DENIED`
9. **Payload 9 (Cross-User Settings Hijack)**:
   - Collection: `/userSettings/usr-admin-01`
   - Operation: Update attempt by non-owner technician
   - Expected Result: `PERMISSION_DENIED`
10. **Payload 10 (Type Poisoning - Boolean in Place of Project Name)**:
    - Collection: `/projects`
    - Data: `{ "name": true }`
    - Expected Result: `PERMISSION_DENIED`
11. **Payload 11 (Credential Leak / Unauthorized Public Read)**:
    - Collection: `/credentials`
    - Operation: Public or unauthorized client `get` or `list`
    - Expected Result: `PERMISSION_DENIED`
12. **Payload 12 (Negative or Invalid Quantities / Corrupted Status)**:
    - Collection: `/assignments`
    - Data: `{ "status": "UNKNOWN_RANDOM_STATE" }`
    - Expected Result: `PERMISSION_DENIED`

---

## 3. Test Runner
Refer to `firestore.rules.test.ts` for automated security validation of the rules.
