# MEP T&C Portal — Firestore Security Specification (Phase 0)

## 1. Architecture Context & Data Invariants
- Application: MEP Testing & Commissioning Management System (React SPA + Express Backend + Cloud Firestore).
- All user-initiated reads/writes on `/projectDocuments`, `/documentRevisions`, `/driveFolders`, `/assignments`, `/twrDocuments`, etc., pass through Express API RBAC (`requireAuth`, `requireAdmin`) and server-side validation (`isValidId`, schema bounds, per-ATP-stage locking).
- Every Firestore document ID MUST match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters (`isValidId(id)`).
- Every document collection is explicitly declared with a default-deny catch-all (`match /{document=**} { allow read, write: if false; }`).
- Immutable logs (`auditLog`, `documentRevisions` historical records) cannot be deleted by clients.
- Data Invariants:
  1. A `ProjectDocument` cannot exist without a valid `id`, `sectionType` (`site_testing` | `twr` | `other_project`), `projectId`, `originalFileName` (<= 256 chars), `uploadedByUserId`, and `uploadedAt`.
  2. A `DocumentRevisionRecord` cannot exist without a valid `id`, `documentGroupId`, `documentId`, positive `revisionNumber`, and `originalFileName`.
  3. A `DriveFolderRecord` cannot exist without `id`, `pathKey`, `folderName`, `logicalPath`, `googleDriveFolderId`, and `accountEmail`.
  4. Document IDs containing slashes, whitespace, or exceeding 128 chars MUST be rejected (`isValidId`).
  5. Unspecified collections (`match /{document=**}`) MUST reject all reads and writes.

## 2. The "Dirty Dozen" Payloads (Adversarial Integrity & Identity Tests)
1. **Unlisted Collection Access**: Read/write `/secretAdminVault/doc1` -> Denied by global default-deny catch-all.
2. **Oversized Document ID Poisoning**: Write `/projectDocuments/` + 200-char ID -> Denied by `isValidId()`.
3. **Path Traversal / Invalid Char ID**: Write `/projectDocuments/doc$bad!id` -> Denied by `isValidId()`.
4. **Audit Log Tampering (Update)**: Attempt `update` on `/auditLog/log-1` -> Denied (`allow update, delete: if false`).
5. **Audit Log Tampering (Delete)**: Attempt `delete` on `/auditLog/log-1` -> Denied (`allow update, delete: if false`).
6. **Shadow Field Injection on `projectDocuments`**: Payload with unknown key `isAdminOverride: true` -> Rejected by schema key allowlist (`hasOnly`).
7. **Invalid Section Type**: `projectDocuments` create with `sectionType: "arbitrary"` -> Rejected by `isValidProjectDocument`.
8. **Type Poisoning on Revision Number**: `documentRevisions` create with `revisionNumber: "one"` -> Rejected by `data.revisionNumber is number`.
9. **Empty/Oversized File Name DoS**: `projectDocuments` with `originalFileName` length 0 or > 256 chars -> Rejected by string length guard.
10. **Negative File Size Spoofing**: `projectDocuments` with `storedFileSize: -50` -> Rejected by non-negative size check.
11. **Missing `documentGroupId` Orphan Revision**: `documentRevisions` missing `documentGroupId` -> Rejected by `keys().hasAll(...)`.
12. **Unbounded Tag Array Exhaustion**: `projectDocuments` with `tags` array of 100 items -> Rejected by `tags.size() <= 20`.
