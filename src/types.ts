export type UserRole = 'admin' | 'team_member';

export type DisciplineType = 'Mechanical' | 'Electrical' | 'ICT';
export type Discipline = DisciplineType;

export type ATPCode = 'ATP-01' | 'ATP-02' | 'ATP-03' | 'ATP-04' | 'ATP-05';
export type ATPSubType = 'Cx' | 'TAB' | null;

export type PriorityLevel = 'Critical' | 'High' | 'Medium' | 'Low';
export type Priority = PriorityLevel;

export type NavTab = string;

export type TaskStatus =
  | 'Assigned'
  | 'Accepted'
  | 'In Progress'
  | 'Submitted for Review'
  | 'Completed–Pass'
  | 'Failed'
  | 'Reschedule Requested'
  | 'Rescheduled'
  | 'Returned for Correction'
  | 'Retest Required'
  | 'Retest In Progress'
  | 'Overdue'
  | 'Cancelled'
  | 'Archived';

export type TestStage = 'Internal' | 'Consultant';

export type InternalTestStatus =
  | 'Not Started'
  | 'Assigned'
  | 'In Progress'
  | 'Submitted for Internal Review'
  | 'Internal Test — Passed'
  | 'Internal Test — Failed'
  | 'Returned for Correction'
  | 'Retest Required';

export type ConsultantTestStatus =
  | 'Not Ready'
  | 'Ready for Inspection — Consultant'
  | 'Assigned'
  | 'In Progress'
  | 'Submitted for Consultant Review'
  | 'Consultant Test — Passed'
  | 'Consultant Test — Failed'
  | 'Returned for Correction'
  | 'Retest Required';

export type OverallEquipmentStatus =
  | 'Planned'
  | 'Internal Testing'
  | 'Ready for Inspection — Consultant'
  | 'Consultant Testing'
  | 'Fully Passed & Closed'
  | 'Failed';

export interface User {
  id: string;
  email: string;
  username: string;
  fullName: string;
  role: UserRole;
  discipline: DisciplineType | 'All';
  active: boolean;
  phone?: string;
  projectIds?: string[];
  primaryProjectId?: string;
  theme?: ThemeName;
  createdAt: string;
}

export type ThemeName =
  | 'slate'
  | 'midnight'
  | 'emerald'
  | 'amber'
  | 'cobalt'
  | 'crimson'
  | 'titanium'
  | 'violet'
  | 'copper'
  | 'matrix'
  | 'nordic'
  | 'solar'
  | 'cyber'
  | 'desert'
  | 'ocean'
  | 'steel';

export interface UserSettings {
  userId: string;
  theme: ThemeName;
  compactMode: boolean;
  defaultProjectId: string;
  defaultPriority: PriorityLevel;
  defaultDiscipline: DisciplineType | 'All';
  autoRefreshSeconds: number;
  tablePageSize: number;
  notificationsEmail: boolean;
  notificationsTaskAssigned: boolean;
  notificationsReviewReady: boolean;
  notificationsOverdueAlerts: boolean;
  dateFormat: 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY';
  timeZone: string;
  signoffTitle: string;
  customNotes: string;
  updatedAt: string;
}

export type CompressionStatus =
  | 'compressed'
  | 'skipped-already-optimal'
  | 'skipped-larger-output'
  | 'skipped-signed-pdf'
  | 'skipped-office-preserved'
  | 'skipped-disabled'
  | 'fallback-original';

export interface StorageCompressionSettings {
  googleDriveAccountEmail: string;
  googleDriveRootFolderName: string;
  googleDriveMasterFolderId?: string;
  googleDriveSharedDriveId?: string;
  compressionEnabled: boolean;
  imageCompressionQuality: number;
  imageMaxDimension: number;
  pdfCompressionEnabled: boolean;
  preserveSignedPdfs: boolean;
  maxUploadSizeMb: number;
}

export interface SystemSettings {
  companyName: string;
  portalTitle: string;
  leadCommissioningAgent: string;
  minPhotoEvidenceCount: number;
  enforceMandatoryPhotos: boolean;
  defaultInspectionNoticeHours: number;
  allowTechnicianSelfAssignment: boolean;
  requireWitnessSignoff: boolean;
  defaultLocation: string;
  safetyNotice: string;
  storageConfig?: StorageCompressionSettings;
  updatedAt: string;
}

export interface Project {
  id: string;
  name: string;
  code: string;
  description: string;
  client: string;
  location: string;
  status: 'Active' | 'On Hold' | 'Completed' | 'Archived';
  archived: boolean;
  startDate: string;
  targetCompletionDate: string;
  leadCommissioningAgent?: string;
  createdAt: string;
}

export interface BuildingArea {
  id: string;
  projectId: string;
  name: string;
  code: string;
  floorCount?: number;
}

export interface EquipmentTypeDefinition {
  id: string;
  discipline: DisciplineType;
  subDiscipline: string;
  system: string;
  name: string;
  codePrefix: string;
  defaultQuantity: number;
  phases: string[]; // e.g. ["IAT", "Pre-Cx", "Cx, TAB", "Interface", "Cause & Effect / IST"]
}

export interface EquipmentItem {
  id: string;
  projectId: string;
  projectName?: string;
  buildingId: string;
  equipmentTypeId: string;
  typeName?: string;
  tag: string;
  name: string;
  serialNumber: string;
  discipline: DisciplineType;
  system: string;
  location: string;
  buildingName?: string;
  floor?: string;
  atpPhases?: string[];
  requiredPhases?: string[];
  status: 'Planned' | 'Assigned' | 'Testing' | 'Passed' | 'Failed';
  atpStatusMap?: Record<string, 'Passed' | 'Failed' | 'Testing' | 'Assigned' | 'Planned'>;
  passedPhases?: number;
  totalPhases?: number;
  progressPercent?: number;
  internalTestStatus?: InternalTestStatus;
  consultantTestStatus?: ConsultantTestStatus;
  overallCommissioningStatus?: OverallEquipmentStatus;
  latestTwrDocumentId?: string;
  latestTwrFileName?: string;
  latestTwrRevision?: number;
  atpStageWorkflowMap?: Record<string, ATPStageWorkflowState>;
  createdAt: string;
}

export interface ATPStageWorkflowState {
  stageKey: string;
  atpCode: ATPCode;
  atpSubType: ATPSubType;
  internalStatus: InternalTestStatus;
  internalAdminDecision?: AdminApproval['decision'] | 'Pending';
  internalAssignmentId?: string;
  internalApprovalId?: string;
  internalApprovedAt?: string;
  internalApprovedByName?: string;
  consultantUnlocked: boolean;
  consultantUnlockReason: string;
  consultantStatus: ConsultantTestStatus;
  consultantAdminDecision?: AdminApproval['decision'] | 'Pending';
  consultantAssignmentId?: string;
  latestTwrDocumentId?: string;
  latestTwrFileName?: string;
  latestTwrRevision?: number;
}

export interface CASActivity {
  id: string;
  projectId: string;
  equipmentId: string;
  equipmentTag: string;
  equipmentName: string;
  discipline: DisciplineType;
  system: string;
  buildingName: string;
  atpCode: ATPCode;
  atpSubType: ATPSubType;
  phaseName: string; // e.g., "Installation Acceptance", "Pre-Commissioning", "Cx", "TAB", "Interface", "IST"
  activityNumber?: string;
  description?: string;
  plannedStartDate?: string;
  plannedFinishDate?: string;
  plannedDurationDays?: number;
  plannedDate: string;
  status: 'Planned' | 'Assigned' | 'In Progress' | 'Submitted' | 'Approved Pass' | 'Approved Fail';
  activeAssignmentId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChecklistItem {
  id: string;
  itemNo?: number;
  itemNumber?: string | number;
  order?: number;
  section?: string;
  description: string;
  acceptanceCriteria: string;
  responseType:
    | 'pass_fail_na'
    | 'measurement'
    | 'both'
    | 'boolean'
    | 'PassFail'
    | 'Both'
    | 'Measurement'
    | 'Pass/Fail';
  unit?: string;
  minValue?: number;
  maxValue?: number;
  required?: boolean;
  mandatory?: boolean;
}

export interface Checklist {
  id: string;
  code: string;
  title: string;
  discipline: DisciplineType;
  atpCode: ATPCode;
  atpSubType?: ATPSubType;
  equipmentTypeName: string;
  revision: string;
  archived: boolean;
  items: ChecklistItem[];
  createdByName?: string;
  createdByUserId?: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  name: string;
  url: string;
  type: string;
  sizeBytes: number;
  caption?: string;
  uploadedAt: string;
  documentId?: string;
  googleDriveFileId?: string;
  googleDriveFolderId?: string;
  googleDriveFolderPath?: string;
  googleDriveWebViewLink?: string;
  originalFileSize?: number;
  storedFileSize?: number;
  compressionApplied?: boolean;
  compressionType?: string;
  compressionRatio?: number;
  compressionStatus?: CompressionStatus;
  imageDimensions?: { width: number; height: number };
}

export interface TaskAssignment {
  id: string;
  projectId: string;
  projectName: string;
  buildingId: string;
  buildingName: string;
  discipline: DisciplineType;
  system: string;
  equipmentId: string;
  equipmentTag: string;
  equipmentName: string;
  casActivityId: string;
  location?: string;
  atpCode: ATPCode;
  atpSubType: ATPSubType;
  taskTitle?: string;
  checklistId: string;
  checklistTitle: string;
  assignedToUserId: string;
  assignedToName: string;
  assignedByUserId: string;
  scheduledDate: string;
  scheduledTime: string;
  durationMinutes: number;
  priority: PriorityLevel;
  instructions: string;
  status: TaskStatus;
  active: boolean;
  adminComment?: string;
  adminFeedback?: string;
  adminApprovalId?: string;
  returnedAt?: string;
  complianceStatus?: 'Complied' | 'Pending';
  compliedAt?: string;
  complianceNotes?: string;
  attachments?: Attachment[];
  testStage?: TestStage;
  linkedInternalAssignmentId?: string;
  latestTwrDocumentId?: string;
  submissionRevisionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChecklistResponseValue {
  itemId: string;
  result: 'Pass' | 'Fail' | 'N/A';
  measuredValue?: number | string;
  remarks?: string;
}

export interface TestExecution {
  id: string;
  assignmentId: string;
  equipmentId: string;
  equipmentTag: string;
  userId: string;
  userName: string;
  startedAt: string;
  completedAt?: string;
  status: 'Draft' | 'Submitted' | 'Approved' | 'Rejected';
  checklistResponses: ChecklistResponseValue[];
  measurementsSummary?: string;
  generalRemarks: string;
  adminFeedback?: string;
  adminComment?: string;
  complianceStatus?: 'Complied' | 'Pending';
  compliedAt?: string;
  complianceNotes?: string;
  proposedResult: 'Pass' | 'Fail' | 'Reschedule';
  photos: Attachment[]; // Minimum 3 site photos required
  documents: Attachment[];
  testStage?: TestStage;
  testDate?: string;
  testTime?: string;
  twrDocumentId?: string;
  submissionRevisionNumber?: number;
  submittedAt?: string;
}

export interface AdminApproval {
  id: string;
  executionId: string;
  assignmentId: string;
  equipmentId: string;
  adminUserId: string;
  adminName: string;
  testStage?: TestStage;
  decision:
    | 'Approve–Pass'
    | 'Approve–Fail'
    | 'Reschedule'
    | 'Return for Correction'
    | 'Request Retest';
  remarks: string;
  failureReason?: string;
  correctiveAction?: string;
  retestAssignmentId?: string;
  newScheduledDate?: string;
  twrDocumentId?: string;
  approvedAt: string;
}

export interface TWRDocument {
  id: string;
  projectId: string;
  projectCode?: string;
  projectName: string;
  buildingName?: string;
  discipline: DisciplineType | string;
  system?: string;
  equipmentId: string;
  equipmentName: string;
  equipmentTag: string;
  atpCode?: ATPCode | string;
  atpSubType?: ATPSubType;
  atpName?: string;
  atpReference?: string;
  twrReferenceNumber?: string;
  documentDate?: string;
  testType: 'Consultant Test' | 'Internal Test';
  assignmentId: string;
  internalTestRecordId?: string;
  consultantTestRecordId?: string;
  uploadedByUserId: string;
  uploadedByName: string;
  uploadedAt: string;
  originalFileName: string;
  storedFilePath: string;
  logicalFolderPath: string;
  storageBackend: 'google-drive' | 'firebase-storage' | 'firestore-blob' | 'local-file';
  fileType: string;
  fileSizeBytes: number;
  originalFileSize?: number;
  storedFileSize?: number;
  compressionApplied?: boolean;
  compressionType?: string;
  compressionRatio?: number;
  compressionStatus?: CompressionStatus;
  checksumSha256?: string;
  googleDriveFileId?: string;
  googleDriveFolderId?: string;
  googleDriveFolderPath?: string;
  googleDriveWebViewLink?: string;
  googleDriveAccountEmail?: string;
  driveSyncPending?: boolean;
  revisionNumber: number;
  isLatestRevision: boolean;
  replacesDocumentId?: string;
  supersededById?: string;
  approvalStatus:
    | 'Uploaded — Pending Submission'
    | 'Submitted for Consultant Review'
    | 'Consultant Test — Passed'
    | 'Consultant Test — Failed'
    | 'Returned for Correction'
    | 'Retest Required';
  adminReviewerId?: string;
  adminReviewerName?: string;
  approvalDateTime?: string;
  remarks?: string;
}

export type DocumentSectionType = 'site_testing' | 'twr' | 'other_project';

export type DocumentCategory =
  | 'Site Testing Photo'
  | 'Site Testing Document'
  | 'TWR Document'
  | 'Commissioning Report'
  | 'Inspection Report'
  | 'Method Statement'
  | 'Calibration Certificate'
  | 'O&M Manual'
  | 'Test Certificate'
  | 'Handover Document'
  | 'Other Project Document';

export interface ProjectDocument {
  id: string;
  sectionType: DocumentSectionType;
  category: DocumentCategory;
  projectId: string;
  projectCode?: string;
  projectName: string;
  discipline?: DisciplineType | string;
  equipmentId?: string;
  equipmentName?: string;
  equipmentTag?: string;
  atpCode?: ATPCode | string;
  atpSubType?: ATPSubType;
  atpName?: string;
  atpReference?: string;
  testStage?: TestStage;
  assignmentId?: string;
  twrDocumentId?: string;
  twrReferenceNumber?: string;
  documentDate?: string;
  originalFileName: string;
  fileType: string;
  fileExtension?: string;
  originalFileSize: number;
  storedFileSize: number;
  compressionApplied: boolean;
  compressionType: string;
  compressionRatio: number;
  compressionStatus: CompressionStatus;
  imageDimensions?: { width: number; height: number };
  checksumSha256?: string;
  storageBackend: 'google-drive' | 'firebase-storage' | 'firestore-blob' | 'local-file';
  storedFilePath: string;
  logicalFolderPath: string;
  googleDriveFileId?: string;
  googleDriveFolderId?: string;
  googleDriveFolderPath?: string;
  googleDriveWebViewLink?: string;
  googleDriveAccountEmail?: string;
  driveSyncPending?: boolean;
  uploadedByUserId: string;
  uploadedByName: string;
  uploadedByRole?: UserRole;
  uploadedAt: string;
  updatedAt: string;
  revisionNumber: number;
  isLatestRevision: boolean;
  replacesDocumentId?: string;
  supersededById?: string;
  approvalStatus?: string;
  remarks?: string;
  tags?: string[];
  deleted?: boolean;
}

export interface DocumentRevisionRecord {
  id: string;
  documentGroupId: string;
  documentId: string;
  revisionNumber: number;
  originalFileName: string;
  fileType: string;
  originalFileSize: number;
  storedFileSize: number;
  compressionApplied: boolean;
  compressionType: string;
  compressionRatio: number;
  compressionStatus: CompressionStatus;
  storageBackend: 'google-drive' | 'firebase-storage' | 'firestore-blob' | 'local-file';
  storedFilePath: string;
  logicalFolderPath: string;
  googleDriveFileId?: string;
  googleDriveFolderId?: string;
  googleDriveFolderPath?: string;
  googleDriveWebViewLink?: string;
  uploadedByUserId: string;
  uploadedByName: string;
  uploadedAt: string;
  changeReason?: string;
  restoredFromRevision?: number;
  isCurrentLatest: boolean;
}

export interface DriveFolderRecord {
  id: string;
  pathKey: string;
  folderName: string;
  logicalPath: string;
  googleDriveFolderId: string;
  parentDriveFolderId?: string;
  projectId?: string;
  accountEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface DriveConnectionStatus {
  designatedAccount: string;
  connected: boolean;
  connectedEmail?: string;
  accountMatchesDesignated: boolean;
  authMode: 'service-account' | 'oauth-refresh-token' | 'user-oauth-token' | 'unconfigured';
  rootFolderName: string;
  rootFolderId?: string;
  pendingSyncCount: number;
  totalDriveFiles: number;
  quota?: {
    limitBytes?: number;
    usageBytes?: number;
    usageInDriveBytes?: number;
  };
  lastCheckedAt: string;
  error?: string;
}

export interface DocumentAnalyticsSummary {
  totalDocuments: number;
  totalRevisions: number;
  driveSyncedCount: number;
  pendingSyncCount: number;
  totalOriginalBytes: number;
  totalStoredBytes: number;
  totalSavedBytes: number;
  averageSavingsPercent: number;
  bySection: {
    site_testing: { count: number; originalBytes: number; storedBytes: number };
    twr: { count: number; originalBytes: number; storedBytes: number };
    other_project: { count: number; originalBytes: number; storedBytes: number };
  };
  byProject: {
    projectId: string;
    projectName: string;
    count: number;
    originalBytes: number;
    storedBytes: number;
    savedBytes: number;
  }[];
  byCategory: {
    category: string;
    count: number;
    storedBytes: number;
  }[];
}

export interface TestSubmissionRevision {
  id: string;
  testStage: TestStage;
  revisionNumber: number;
  assignmentId: string;
  executionId: string;
  equipmentId: string;
  equipmentTag: string;
  projectId: string;
  submittedByUserId: string;
  submittedByName: string;
  submittedAt: string;
  testDate: string;
  testTime: string;
  proposedResult: 'Pass' | 'Fail' | 'Reschedule';
  remarks: string;
  measurementsSummary?: string;
  checklistResponses: ChecklistResponseValue[];
  photos: Attachment[];
  documents: Attachment[];
  twrDocumentId?: string;
  twrFileName?: string;
  twrRevisionNumber?: number;
  approvalStatus:
    | 'Pending Review'
    | 'Approved Pass'
    | 'Approved Fail'
    | 'Returned for Correction'
    | 'Retest Requested'
    | 'Rescheduled';
  adminDecision?: string;
  adminReviewerId?: string;
  adminReviewerName?: string;
  adminRemarks?: string;
  reviewedAt?: string;
}

export interface EquipmentHistoryEntry {
  id: string;
  equipmentId: string;
  equipmentTag: string;
  projectId: string;
  assignmentId?: string;
  testStage?: TestStage;
  action: string;
  previousStatus?: string;
  newStatus?: string;
  performedByUserId: string;
  performedByName: string;
  performedByRole: UserRole | 'system';
  timestamp: string;
  remarks?: string;
  twrDocumentId?: string;
  twrFileName?: string;
  twrRevisionNumber?: number;
  attachmentCount?: number;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'assignment' | 'submission' | 'approval' | 'retest' | 'overdue' | 'system';
  link?: string;
  assignmentId?: string;
  comment?: string;
  adminComment?: string;
  read: boolean;
  createdAt: string;
}

export type Notification = NotificationItem;

export interface AuditLogEntry {
  id: string;
  userId: string;
  username: string;
  userUsername?: string;
  role: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  timestamp: string;
}

export interface DashboardMetrics {
  totalProjects: number;
  totalPlannedActivities: number;
  totalAssigned: number;
  totalInProgress: number;
  totalSubmittedForReview: number;
  totalApprovedPass: number;
  totalApprovedFail: number;
  totalPending: number;
  totalRescheduled: number;
  totalRetestRequired: number;
  totalOverdue: number;
  totalCriticalHigh: number;
  todayTests: number;
  overallCompletionPercentage: number;
  disciplineBreakdown: {
    discipline: DisciplineType;
    totalActivities: number;
    assigned: number;
    inProgress: number;
    submitted: number;
    approvedPass: number;
    approvedFail: number;
    completionPercentage: number;
  }[];
  workflowBreakdown?: {
    totalEquipment: number;
    internalAssigned: number;
    internalInProgress: number;
    internalPendingReview: number;
    internalPassed: number;
    internalFailed: number;
    internalReturnedOrRetest: number;
    readyForConsultantInspection: number;
    consultantAssigned: number;
    consultantInProgress: number;
    consultantPendingReview: number;
    consultantPassed: number;
    consultantFailed: number;
    consultantReturnedOrRetest: number;
    twrUploadedPendingApproval: number;
    twrApprovedCount: number;
    fullyPassedAndClosed: number;
  };
}

/**
 * Strips non-alphanumeric noise, upper-cases, and strips leading zeros from numbers
 * e.g. "FCU-001" -> "FCU-1", "FCU-01" -> "FCU-1", "AHU-010" -> "AHU-10"
 */
export function canonicalTag(tag?: string): string {
  if (!tag) return '';
  return tag.trim().toUpperCase().replace(/(\D+)0*(\d+)/g, '$1$2');
}

/**
 * Extracts numeric value from CAS number string for true numerical serial sorting
 * e.g. "CAS#1" -> 1, "CAS#61" -> 61, "CAS02" -> 2, "CAS66" -> 66
 */
export function parseCASNumber(activityNumber?: string): number {
  if (!activityNumber) return Number.MAX_SAFE_INTEGER;
  const match = activityNumber.match(/\d+/);
  return match ? parseInt(match[0], 10) : Number.MAX_SAFE_INTEGER;
}

export function buildATPStageKey(
  atpCode: ATPCode | string,
  atpSubType?: ATPSubType | string | null
): string {
  const code = String(atpCode || '').trim().toUpperCase();
  if (code === 'ATP-03' && (atpSubType === 'Cx' || atpSubType === 'TAB')) {
    return `${code}:${atpSubType}`;
  }
  return code;
}

export function formatATPStageLabel(
  atpCode: ATPCode | string,
  atpSubType?: ATPSubType | string | null
): string {
  const code = String(atpCode || '').trim().toUpperCase();
  if (code === 'ATP-03' && (atpSubType === 'Cx' || atpSubType === 'TAB')) {
    return `${code} (${atpSubType})`;
  }
  return code;
}


