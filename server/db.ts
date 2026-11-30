import fs from 'fs';
import path from 'path';
import {
  AdminApproval,
  ATPCode,
  ATPStageWorkflowState,
  ATPSubType,
  AuditLogEntry,
  BuildingArea,
  CASActivity,
  Checklist,
  ConsultantTestStatus,
  DashboardMetrics,
  Discipline,
  DisciplineType,
  DocumentAnalyticsSummary,
  DocumentCategory,
  DocumentRevisionRecord,
  DocumentSectionType,
  DriveConnectionStatus,
  DriveFolderRecord,
  EquipmentHistoryEntry,
  EquipmentItem,
  formatATPStageLabel,
  InternalTestStatus,
  NotificationItem,
  OverallEquipmentStatus,
  Project,
  ProjectDocument,
  StorageCompressionSettings,
  SystemSettings,
  TWRDocument,
  TaskAssignment,
  TaskStatus,
  TestExecution,
  TestStage,
  TestSubmissionRevision,
  User,
  UserRole,
  UserSettings,
  ThemeName,
} from '../src/types.js';
import {
  computeEquipmentATPStageWorkflowMap,
  getATPStageState,
} from '../src/utils/atpStageWorkflow.js';
import { hashPassword } from './crypto.js';
import { MEP_EQUIPMENT_LEGEND } from './mepLegend.js';
import { realtimeHub } from './realtime.js';
import { firestoreService } from './firestoreService.js';
import { buildLogicalTWRFilePath, twrStorageService } from './twrStorage.js';
import { DEFAULT_STORAGE_CONFIG, processFileWithSmartCompression } from './compressionService.js';
import {
  buildDriveFolderSegments,
  buildLogicalPathString,
  DESIGNATED_DRIVE_ACCOUNT,
  formatAtpDriveFolderName,
  googleDriveService,
} from './driveService.js';

export function normalizeTag(tag?: string): string {
  if (!tag) return '';
  return tag.trim().toUpperCase();
}

export function canonicalTag(tag?: string): string {
  if (!tag) return '';
  return tag.trim().toUpperCase().replace(/(\D+)0*(\d+)/g, '$1$2');
}

export function parseCASNumber(activityNumber?: string): number {
  if (!activityNumber) return Number.MAX_SAFE_INTEGER;
  const match = activityNumber.match(/\d+/);
  return match ? parseInt(match[0], 10) : Number.MAX_SAFE_INTEGER;
}

export function tagsMatch(tagA?: string, tagB?: string): boolean {
  if (!tagA || !tagB) return false;
  return canonicalTag(tagA) === canonicalTag(tagB);
}

interface DatabaseSchema {
  isInitialized?: boolean;
  isCleanZero?: boolean;
  pendingDeletedAssignmentIds?: string[];
  pendingDeletedProjectIds?: string[];
  pendingDeletedExecutionIds?: string[];
  pendingDeletedApprovalIds?: string[];
  pendingDeletedTwrIds?: string[];
  pendingDeletedSubmissionIds?: string[];
  pendingDeletedNotificationIds?: string[];
  pendingDeletedDocumentIds?: string[];
  pendingUpsertAssignmentIds?: string[];
  users: User[];
  userCredentials: Record<string, string>; // userId -> password_hash
  activeSessions?: Record<string, { userId: string; createdAt: number }>;
  userSettings?: Record<string, UserSettings>; // userId -> UserSettings
  systemSettings?: SystemSettings;
  projects: Project[];
  buildings: BuildingArea[];
  equipment: EquipmentItem[];
  casActivities: CASActivity[];
  checklists: Checklist[];
  assignments: TaskAssignment[];
  executions: TestExecution[];
  approvals: AdminApproval[];
  twrDocuments?: TWRDocument[];
  projectDocuments?: ProjectDocument[];
  documentRevisions?: DocumentRevisionRecord[];
  driveFolders?: DriveFolderRecord[];
  testSubmissions?: TestSubmissionRevision[];
  equipmentHistory?: EquipmentHistoryEntry[];
  notifications: NotificationItem[];
  auditLog: AuditLogEntry[];
}

const DATA_DIR = path.join(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'mep_database.json');
const BACKUP_FILE = path.join(DATA_DIR, 'mep_database.json.bak');

class DatabaseService {
  private db: DatabaseSchema = {
    isInitialized: true,
    pendingDeletedAssignmentIds: [],
    pendingDeletedProjectIds: [],
    pendingDeletedExecutionIds: [],
    pendingDeletedApprovalIds: [],
    pendingDeletedTwrIds: [],
    pendingDeletedSubmissionIds: [],
    pendingDeletedNotificationIds: [],
    pendingDeletedDocumentIds: [],
    pendingUpsertAssignmentIds: [],
    users: [],
    userCredentials: {},
    activeSessions: {},
    userSettings: {},
    projects: [],
    buildings: [],
    equipment: [],
    casActivities: [],
    checklists: [],
    assignments: [],
    executions: [],
    approvals: [],
    twrDocuments: [],
    projectDocuments: [],
    documentRevisions: [],
    driveFolders: [],
    testSubmissions: [],
    equipmentHistory: [],
    notifications: [],
    auditLog: [],
  };

  // In-memory active tokens for session authentication
  private activeSessions: Map<string, { userId: string; createdAt: number }> = new Map();
  private readyPromise: Promise<void>;

  constructor() {
    this.readyPromise = this.init();
  }

  public async waitForReady(): Promise<void> {
    await this.readyPromise;
  }

  private async init(): Promise<void> {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      let loaded = false;

      // Read local database file first as a reliable disk backup
      let localData: Partial<DatabaseSchema> | null = null;
      if (fs.existsSync(DB_FILE)) {
        try {
          const raw = fs.readFileSync(DB_FILE, 'utf-8');
          if (raw && raw.trim().length > 0) {
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
              localData = parsed;
              console.log(`[DB] Read local disk backup: ${localData!.users?.length} users, ${localData!.projects?.length || 0} projects, ${localData!.equipment?.length || 0} equipment.`);
            }
          }
        } catch (readErr) {
          console.error('[DB] Error reading main database file:', readErr);
        }
      }

      // 1. Check Google Cloud Firestore
      let firestoreData: Partial<DatabaseSchema> | null = null;
      try {
        console.log('[DB] Checking Cloud Firestore for persistent records...');
        const fsData = await firestoreService.loadFromFirestore();
        if (fsData && fsData.users && fsData.users.length > 0) {
          firestoreData = fsData;
        }
      } catch (firestoreErr) {
        console.warn('[DB] Notice loading from Cloud Firestore:', firestoreErr);
      }

      // Single Source of Truth with Durable Tombstone Reconciliation:
      // Respect local pending deletions/upserts that have not yet been flushed to Cloud Firestore
      if (firestoreData) {
        const deletedProjSet = new Set(localData?.pendingDeletedProjectIds || []);
        const deletedAsgSet = new Set(localData?.pendingDeletedAssignmentIds || []);
        const deletedExecSet = new Set(localData?.pendingDeletedExecutionIds || []);
        const deletedApprSet = new Set(localData?.pendingDeletedApprovalIds || []);
        const deletedTwrSet = new Set(localData?.pendingDeletedTwrIds || []);
        const deletedSubSet = new Set(localData?.pendingDeletedSubmissionIds || []);
        const deletedNotifSet = new Set(localData?.pendingDeletedNotificationIds || []);
        const deletedDocSet = new Set(localData?.pendingDeletedDocumentIds || []);
        const upsertAsgSet = new Set(localData?.pendingUpsertAssignmentIds || []);

        const filteredProjects = (firestoreData.projects || []).filter((p) => !deletedProjSet.has(p.id));
        const filteredBuildings = (firestoreData.buildings || []).filter((b) => !deletedProjSet.has(b.projectId));
        const filteredEquipment = (firestoreData.equipment || []).filter((e) => !deletedProjSet.has(e.projectId));
        const filteredCas = (firestoreData.casActivities || []).filter((c) => !deletedProjSet.has(c.projectId));

        // Merge assignments: start from Firestore minus deleted tombstones, then apply pending local upserts
        const asgMap = new Map<string, TaskAssignment>();
        for (const a of firestoreData.assignments || []) {
          if (!deletedAsgSet.has(a.id) && !deletedProjSet.has(a.projectId)) {
            asgMap.set(a.id, a);
          }
        }
        for (const localAsg of localData?.assignments || []) {
          if (upsertAsgSet.has(localAsg.id) && !deletedAsgSet.has(localAsg.id) && !deletedProjSet.has(localAsg.projectId)) {
            asgMap.set(localAsg.id, localAsg);
          }
        }
        const mergedAssignments = Array.from(asgMap.values());

        // Merge projectDocuments & documentRevisions (preserving any local entries not yet flushed when Firestore quota was paused)
        const docMap = new Map<string, ProjectDocument>();
        for (const d of firestoreData.projectDocuments || []) {
          if (!deletedDocSet.has(d.id) && !deletedProjSet.has(d.projectId)) {
            docMap.set(d.id, d);
          }
        }
        for (const d of localData?.projectDocuments || []) {
          if (!deletedDocSet.has(d.id) && !deletedProjSet.has(d.projectId) && !docMap.has(d.id)) {
            docMap.set(d.id, d);
          }
        }
        const revMap = new Map<string, DocumentRevisionRecord>();
        for (const r of firestoreData.documentRevisions || []) {
          revMap.set(r.id, r);
        }
        for (const r of localData?.documentRevisions || []) {
          if (!revMap.has(r.id)) revMap.set(r.id, r);
        }
        const folderMap = new Map<string, DriveFolderRecord>();
        for (const f of firestoreData.driveFolders || []) {
          folderMap.set(f.pathKey, f);
        }
        for (const f of localData?.driveFolders || []) {
          if (!folderMap.has(f.pathKey)) folderMap.set(f.pathKey, f);
        }

        this.db = {
          isInitialized: true,
          pendingDeletedAssignmentIds: Array.from(deletedAsgSet),
          pendingDeletedProjectIds: Array.from(deletedProjSet),
          pendingDeletedExecutionIds: Array.from(deletedExecSet),
          pendingDeletedApprovalIds: Array.from(deletedApprSet),
          pendingDeletedTwrIds: Array.from(deletedTwrSet),
          pendingDeletedSubmissionIds: Array.from(deletedSubSet),
          pendingDeletedNotificationIds: Array.from(deletedNotifSet),
          pendingDeletedDocumentIds: Array.from(deletedDocSet),
          pendingUpsertAssignmentIds: Array.from(upsertAsgSet).filter((id) => !deletedAsgSet.has(id)),
          users: firestoreData.users && firestoreData.users.length > 0 ? firestoreData.users : (localData?.users || []),
          userCredentials: { ...(localData?.userCredentials || {}), ...(firestoreData.userCredentials || {}) },
          userSettings: { ...(localData?.userSettings || {}), ...(firestoreData.userSettings || {}) },
          systemSettings: firestoreData.systemSettings || localData?.systemSettings,
          activeSessions: { ...(localData?.activeSessions || {}), ...(firestoreData.activeSessions || {}) },
          projects: filteredProjects,
          buildings: filteredBuildings,
          equipment: filteredEquipment,
          casActivities: filteredCas,
          checklists: (firestoreData.checklists && firestoreData.checklists.length > 0) ? firestoreData.checklists : (localData?.checklists || []),
          assignments: mergedAssignments,
          executions: (firestoreData.executions || []).filter(
            (e) => !deletedExecSet.has(e.id) && !deletedAsgSet.has(e.assignmentId)
          ),
          approvals: (firestoreData.approvals || []).filter(
            (ap) => !deletedApprSet.has(ap.id) && !deletedAsgSet.has(ap.assignmentId)
          ),
          twrDocuments: (firestoreData.twrDocuments || []).filter(
            (t) => !deletedTwrSet.has(t.id) && !deletedAsgSet.has(t.assignmentId) && !deletedProjSet.has(t.projectId)
          ),
          projectDocuments: Array.from(docMap.values()),
          documentRevisions: Array.from(revMap.values()),
          driveFolders: Array.from(folderMap.values()),
          testSubmissions: (firestoreData.testSubmissions || []).filter(
            (s) => !deletedSubSet.has(s.id) && !deletedAsgSet.has(s.assignmentId) && !deletedProjSet.has(s.projectId)
          ),
          equipmentHistory: (firestoreData.equipmentHistory || []).filter((h) => !deletedProjSet.has(h.projectId)),
          notifications: (firestoreData.notifications || []).filter(
            (n) => !deletedNotifSet.has(n.id) && (!n.assignmentId || !deletedAsgSet.has(n.assignmentId))
          ),
          auditLog: firestoreData.auditLog || [],
        };
        loaded = true;
        console.log(`[DB] Successfully loaded authoritative state from Cloud Firestore (with ${deletedAsgSet.size} delete tombstones): ${this.db.users.length} users, ${this.db.projects.length} projects, ${this.db.assignments.length} assignments, ${this.db.equipment.length} equipment, ${this.db.casActivities.length} CAS activities.`);
        this.persistLocalOnly();
      } else if (localData) {
        // Fallback to local disk ONLY when Cloud Firestore is offline or completely uninitialized
        this.db = {
          isInitialized: true,
          pendingDeletedDocumentIds: localData.pendingDeletedDocumentIds || [],
          users: localData.users || [],
          userCredentials: localData.userCredentials || {},
          userSettings: localData.userSettings || {},
          systemSettings: localData.systemSettings,
          activeSessions: localData.activeSessions || {},
          projects: localData.projects || [],
          buildings: localData.buildings || [],
          equipment: localData.equipment || [],
          casActivities: localData.casActivities || [],
          checklists: localData.checklists || [],
          assignments: localData.assignments || [],
          executions: localData.executions || [],
          approvals: localData.approvals || [],
          twrDocuments: localData.twrDocuments || [],
          projectDocuments: localData.projectDocuments || [],
          documentRevisions: localData.documentRevisions || [],
          driveFolders: localData.driveFolders || [],
          testSubmissions: localData.testSubmissions || [],
          equipmentHistory: localData.equipmentHistory || [],
          notifications: localData.notifications || [],
          auditLog: localData.auditLog || [],
        };
        loaded = true;
        console.log(`[DB] Loaded local disk fallback state: ${this.db.users.length} users, ${this.db.assignments.length} assignments.`);
      }

      // Ensure database is initialized with admin user if empty
      if (!this.db.users || this.db.users.length === 0) {
        console.log('[DB] No user accounts found. Initializing clean zero database with primary admin user...');
        this.seedInitialDatabase();
      }

      // Ensure collections are initialized as arrays/objects
      if (!this.db.projects) this.db.projects = [];
      if (!this.db.buildings) this.db.buildings = [];
      if (!this.db.equipment) this.db.equipment = [];
      if (!this.db.casActivities) this.db.casActivities = [];
      if (!this.db.assignments) this.db.assignments = [];
      if (!this.db.executions) this.db.executions = [];
      if (!this.db.approvals) this.db.approvals = [];
      if (!this.db.twrDocuments) this.db.twrDocuments = [];
      if (!this.db.projectDocuments) this.db.projectDocuments = [];
      if (!this.db.documentRevisions) this.db.documentRevisions = [];
      if (!this.db.driveFolders) this.db.driveFolders = [];
      if (!this.db.testSubmissions) this.db.testSubmissions = [];
      if (!this.db.equipmentHistory) this.db.equipmentHistory = [];
      if (!this.db.notifications) this.db.notifications = [];
      if (!this.db.auditLog) this.db.auditLog = [];
      if (!this.db.userSettings) this.db.userSettings = {};
      if (!this.db.activeSessions) this.db.activeSessions = {};
      if (!this.db.isInitialized) this.db.isInitialized = true;

      // Hydrate Google Drive folder registry cache and persist newly created Drive folders
      googleDriveService.hydrateFolders(this.db.driveFolders, (record) => {
        if (!this.db.driveFolders) this.db.driveFolders = [];
        const existingIdx = this.db.driveFolders.findIndex((f) => f.pathKey === record.pathKey);
        if (existingIdx >= 0) {
          this.db.driveFolders[existingIdx] = record;
        } else {
          this.db.driveFolders.push(record);
        }
        this.persistLocalOnly();
        firestoreService.saveDriveFolder(record).catch(() => {});
      });

      // Bidirectional theme synchronization across user records and userSettings
      for (const u of this.db.users) {
        if (u.theme && (!this.db.userSettings[u.id] || !this.db.userSettings[u.id].theme)) {
          this.getUserSettings(u.id).theme = u.theme;
        } else if (this.db.userSettings[u.id]?.theme && !u.theme) {
          u.theme = this.db.userSettings[u.id].theme;
        }
      }

      // Deduplicate equipment dictionary to ensure single clean unit in scope
      await this.deduplicateEquipment();

      // Deduplicate CAS activities to ensure single activity per phase per unit
      await this.deduplicateCASActivities();

      // Sanitize orphaned executions and approvals whose tasks were deleted
      await this.sanitizeOrphanedExecutionsAndApprovals();

      // Sanitize any orphaned CAS activities and synchronize equipment status with existing assignments
      await this.sanitizeOrphanedCASAndEquipment();

      this.persistLocalOnly();

      // Hydrate active sessions into in-memory cache
      for (const [token, session] of Object.entries(this.db.activeSessions || {})) {
        this.activeSessions.set(token, session);
      }

      // Attempt background reconciliation of any pending deletions/upserts to Firestore (non-blocking)
      this.reconcilePendingFirestoreMutations().catch(() => {});
    } catch (err) {
      console.error('[DB] Critical error in database init:', err);
    }
  }

  private addPendingId(
    key:
      | 'pendingDeletedAssignmentIds'
      | 'pendingDeletedProjectIds'
      | 'pendingDeletedExecutionIds'
      | 'pendingDeletedApprovalIds'
      | 'pendingDeletedTwrIds'
      | 'pendingDeletedSubmissionIds'
      | 'pendingDeletedNotificationIds'
      | 'pendingDeletedDocumentIds'
      | 'pendingUpsertAssignmentIds',
    id: string
  ) {
    if (!id) return;
    if (!this.db[key]) this.db[key] = [];
    if (!this.db[key]!.includes(id)) {
      this.db[key]!.push(id);
    }
  }

  private removePendingId(
    key:
      | 'pendingDeletedAssignmentIds'
      | 'pendingDeletedProjectIds'
      | 'pendingDeletedExecutionIds'
      | 'pendingDeletedApprovalIds'
      | 'pendingDeletedTwrIds'
      | 'pendingDeletedSubmissionIds'
      | 'pendingDeletedNotificationIds'
      | 'pendingDeletedDocumentIds'
      | 'pendingUpsertAssignmentIds',
    id: string
  ) {
    if (!id || !this.db[key]) return;
    this.db[key] = this.db[key]!.filter((item) => item !== id);
  }

  private async syncAssignmentToFirestore(asg: TaskAssignment): Promise<void> {
    this.removePendingId('pendingDeletedAssignmentIds', asg.id);
    this.addPendingId('pendingUpsertAssignmentIds', asg.id);
    this.persistLocalOnly();
    const ok = await firestoreService.saveAssignment(asg).catch(() => false);
    if (ok) {
      this.removePendingId('pendingUpsertAssignmentIds', asg.id);
      this.persistLocalOnly();
    }
  }

  public async reconcilePendingFirestoreMutations(): Promise<void> {
    if (firestoreService.isWriteQuotaPaused()) return;
    let changed = false;

    for (const id of [...(this.db.pendingDeletedAssignmentIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteAssignment(id)) {
        this.removePendingId('pendingDeletedAssignmentIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingDeletedProjectIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteProject(id)) {
        this.removePendingId('pendingDeletedProjectIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingDeletedExecutionIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteExecution(id)) {
        this.removePendingId('pendingDeletedExecutionIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingDeletedApprovalIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteApproval(id)) {
        this.removePendingId('pendingDeletedApprovalIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingDeletedTwrIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteTWRDocument(id)) {
        this.removePendingId('pendingDeletedTwrIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingDeletedSubmissionIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteTestSubmission(id)) {
        this.removePendingId('pendingDeletedSubmissionIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingDeletedNotificationIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteNotification(id)) {
        this.removePendingId('pendingDeletedNotificationIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingDeletedDocumentIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      if (await firestoreService.deleteProjectDocument(id)) {
        this.removePendingId('pendingDeletedDocumentIds', id);
        changed = true;
      }
    }
    for (const id of [...(this.db.pendingUpsertAssignmentIds || [])]) {
      if (firestoreService.isWriteQuotaPaused()) break;
      const asg = this.db.assignments.find((a) => a.id === id);
      if (!asg) {
        this.removePendingId('pendingUpsertAssignmentIds', id);
        changed = true;
        continue;
      }
      if (await firestoreService.saveAssignment(asg)) {
        this.removePendingId('pendingUpsertAssignmentIds', id);
        changed = true;
      }
    }

    if (changed) {
      this.persistLocalOnly();
    }
  }

  private repairAssignmentsAndNotifications() {
    let changed = false;

    // Ensure activeSessions map is hydrated from db
    if (!this.db.activeSessions) {
      this.db.activeSessions = {};
      changed = true;
    } else {
      for (const [token, session] of Object.entries(this.db.activeSessions)) {
        this.activeSessions.set(token, session);
      }
    }

    // Repair all assignments
    for (const asg of this.db.assignments) {
      const eq = this.db.equipment.find((e) => e.id === asg.equipmentId);
      const user = this.db.users.find((u) => u.id === asg.assignedToUserId);
      const chk = this.db.checklists.find((c) => c.id === asg.checklistId);

      if (!asg.equipmentTag || asg.equipmentTag === 'undefined' || asg.equipmentTag.trim() === '') {
        asg.equipmentTag = eq?.tag || 'MEP-EQ';
        changed = true;
      }
      if (!asg.equipmentName || asg.equipmentName === 'undefined' || asg.equipmentName.trim() === '') {
        asg.equipmentName = eq?.name || 'MEP Equipment Unit';
        changed = true;
      }
      if (!asg.assignedToName || asg.assignedToName === 'undefined' || asg.assignedToName.trim() === '') {
        asg.assignedToName = user?.fullName || 'Assigned Technician';
        changed = true;
      }
      if (!asg.checklistTitle || asg.checklistTitle === 'undefined' || asg.checklistTitle.trim() === '') {
        asg.checklistTitle = chk?.title || `${asg.atpCode} Commissioning Checklist`;
        changed = true;
      }
      if (!asg.taskTitle || asg.taskTitle === 'undefined' || asg.taskTitle.trim() === '') {
        asg.taskTitle = `${asg.equipmentTag} - ${asg.atpCode} Commissioning Test`;
        changed = true;
      }
      if (!asg.instructions || asg.instructions.trim() === '' || asg.instructions === 'undefined' || asg.instructions.includes('undefined')) {
        asg.instructions = `Perform complete ${asg.atpCode} field verification on ${asg.equipmentTag} (${asg.equipmentName}). Ensure compliance with engineering drawings, record measured operational parameters, verify all checklist criteria, and capture minimum 3 clear site photos.`;
        changed = true;
      }
      if (!asg.buildingName || asg.buildingName === 'undefined') {
        asg.buildingName = 'KAFD Building';
        changed = true;
      }
      if (!asg.projectName || asg.projectName === 'undefined') {
        asg.projectName = 'KAFD';
        changed = true;
      }
      if (!asg.status) {
        asg.status = 'Assigned';
        changed = true;
      }
    }

    // Enrich all equipment items with buildingName, floor, typeName, and atpPhases
    for (const eq of this.db.equipment) {
      if (!eq.buildingName || eq.buildingName === 'undefined') {
        eq.buildingName = 'KAFD Commercial Tower';
        changed = true;
      }
      if (!eq.floor || eq.floor === 'undefined') {
        const floorMatch = eq.location?.match(/(?:Level|Floor|Zone)\s*\d+/i);
        eq.floor = floorMatch ? floorMatch[0] : 'Level 2';
        changed = true;
      }
      if (!eq.typeName || eq.typeName === 'undefined') {
        eq.typeName = eq.name ? eq.name.replace(/\s*#\d+$/, '') : 'MEP Unit';
        changed = true;
      }
      if (!eq.atpPhases || eq.atpPhases.length === 0) {
        eq.atpPhases = ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
        changed = true;
      }
    }

    // Repair executions
    for (const exec of this.db.executions) {
      const asg = this.db.assignments.find((a) => a.id === exec.assignmentId);
      if (!exec.equipmentTag || exec.equipmentTag === 'undefined') {
        exec.equipmentTag = asg?.equipmentTag || 'MEP-EQ';
        changed = true;
      }
    }

    // Clean up notifications that had 'undefined'
    for (const n of this.db.notifications) {
      if (n.title.includes('undefined')) {
        n.title = n.title.replace(/undefined/g, 'AHU-001');
        changed = true;
      }
      if (n.message.includes('undefined')) {
        n.message = n.message.replace(/undefined/g, 'AHU-001');
        changed = true;
      }
    }

    if (changed) {
      this.persist();
    }
  }

  public async deduplicateEquipment(): Promise<void> {
    if (!this.db.equipment || this.db.equipment.length === 0) return;
    const seen = new Map<string, EquipmentItem>();
    const cleaned: EquipmentItem[] = [];
    for (const eq of this.db.equipment) {
      const key = `${eq.projectId || ''}::${(eq.tag || '').trim().toUpperCase()}`;
      if (!seen.has(key)) {
        seen.set(key, eq);
        cleaned.push(eq);
      } else {
        const existing = seen.get(key)!;
        if (eq.atpPhases && eq.atpPhases.length > 0) {
          existing.atpPhases = Array.from(new Set([...(existing.atpPhases || []), ...eq.atpPhases]));
        }
        if (eq.atpStatusMap) {
          existing.atpStatusMap = { ...(existing.atpStatusMap || {}), ...eq.atpStatusMap };
        }
      }
    }
    if (cleaned.length !== this.db.equipment.length) {
      console.log(`[DB] Deduplicated equipment list: removed ${this.db.equipment.length - cleaned.length} duplicate items (now ${cleaned.length} unique units).`);
      this.db.equipment = cleaned;
      this.persist();
      firestoreService.saveEquipmentChunks(this.db.equipment).catch(() => {});
    }
  }

  public async deduplicateCASActivities(): Promise<void> {
    if (!this.db.casActivities || this.db.casActivities.length === 0) return;
    const seen = new Map<string, CASActivity>();
    const cleaned: CASActivity[] = [];

    for (const cas of this.db.casActivities) {
      if (!cas || !cas.equipmentTag) continue;
      const tag = canonicalTag(cas.equipmentTag);
      const subType = cas.atpSubType || '';
      const idKey = cas.id;
      const logicalKey = `${cas.projectId || ''}::${tag}::${cas.atpCode}::${subType}`;

      if (!seen.has(idKey) && !seen.has(logicalKey)) {
        seen.set(idKey, cas);
        seen.set(logicalKey, cas);
        cleaned.push(cas);
      } else {
        const existing = seen.get(logicalKey) || seen.get(idKey)!;
        // Merge: if duplicate was active or non-planned while existing was Planned, carry over the active state
        if (cas.status !== 'Planned' && existing.status === 'Planned') {
          existing.status = cas.status;
          existing.activeAssignmentId = cas.activeAssignmentId;
        }
      }
    }

    // Sort CAS activities in strict numerical serial order
    cleaned.sort((a, b) => {
      const numA = parseCASNumber(a.activityNumber);
      const numB = parseCASNumber(b.activityNumber);
      if (numA !== numB) return numA - numB;
      return (a.activityNumber || '').localeCompare(b.activityNumber || '');
    });

    const isDifferent = cleaned.length !== this.db.casActivities.length || cleaned.some((c, i) => c.id !== this.db.casActivities[i]?.id);
    this.db.casActivities = cleaned;
    if (isDifferent) {
      this.persist();
      if (cleaned.length !== this.db.casActivities.length) {
        firestoreService.saveCASChunks(this.db.casActivities).catch(() => {});
      }
    }
  }

  public async sanitizeOrphanedExecutionsAndApprovals(): Promise<void> {
    const validAssignmentIds = new Set(this.db.assignments.map((a) => a.id));
    let changed = false;

    // 1. Sanitize executions whose assignment no longer exists
    const orphanedExecutions = this.db.executions.filter((e) => !validAssignmentIds.has(e.assignmentId));
    if (orphanedExecutions.length > 0) {
      console.log(`[DB Sanitization] Removing ${orphanedExecutions.length} orphaned test executions whose tasks were deleted.`);
      this.db.executions = this.db.executions.filter((e) => validAssignmentIds.has(e.assignmentId));
      for (const ex of orphanedExecutions) {
        firestoreService.deleteExecution(ex.id).catch(() => {});
        realtimeHub.broadcast('execution:deleted', { executionId: ex.id });
      }
      changed = true;
    }

    // 2. Sanitize approvals whose assignment no longer exists
    const orphanedApprovals = this.db.approvals.filter((ap) => !validAssignmentIds.has(ap.assignmentId));
    if (orphanedApprovals.length > 0) {
      console.log(`[DB Sanitization] Removing ${orphanedApprovals.length} orphaned admin approvals whose tasks were deleted.`);
      this.db.approvals = this.db.approvals.filter((ap) => validAssignmentIds.has(ap.assignmentId));
      for (const ap of orphanedApprovals) {
        firestoreService.deleteApproval(ap.id).catch(() => {});
        realtimeHub.broadcast('approval:deleted', { approvalId: ap.id });
      }
      changed = true;
    }

    if (changed) {
      this.persist();
    }
  }

  public async sanitizeOrphanedCASAndEquipment(): Promise<void> {
    if (!this.db.casActivities) return;
    let changed = false;
    let casChanged = false;

    // 1. Sanitize CAS Activities whose linked tasks were deleted or cancelled
    for (const cas of this.db.casActivities) {
      if (cas.status !== 'Planned') {
        const correspondingAsg = this.db.assignments.find(
          (a) =>
            a.status !== 'Cancelled' &&
            (a.id === cas.activeAssignmentId ||
              a.casActivityId === cas.id ||
              (tagsMatch(a.equipmentTag, cas.equipmentTag) &&
                a.atpCode === cas.atpCode &&
                (!a.projectId || !cas.projectId || a.projectId === cas.projectId)))
        );

        if (!correspondingAsg) {
          console.log(
            `[DB Sanitization] Resetting orphaned CAS Activity ${cas.activityNumber || cas.id} (${cas.equipmentTag} - ${cas.atpCode}) from "${cas.status}" back to "Planned"`
          );
          cas.status = 'Planned';
          cas.activeAssignmentId = undefined;
          changed = true;
          casChanged = true;
          firestoreService.saveCASActivity(cas).catch(() => {});
        }
      }
    }

    // 2. Recompute equipment status for all equipment units strictly based on non-cancelled assignments
    if (this.db.equipment && this.db.equipment.length > 0) {
      for (const eq of this.db.equipment) {
        const activeAsgs = this.db.assignments.filter(
          (a) =>
            (!eq.projectId || !a.projectId || a.projectId === eq.projectId) &&
            (a.equipmentId === eq.id || tagsMatch(a.equipmentTag, eq.tag)) &&
            a.status !== 'Cancelled'
        );

        const phases =
          eq.atpPhases && eq.atpPhases.length > 0
            ? eq.atpPhases
            : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
        eq.atpStatusMap = eq.atpStatusMap || {};
        let passedCount = 0;

        for (const p of phases) {
          const asgForPhase = activeAsgs.filter((a) => a.atpCode === p);
          const isPassed = asgForPhase.some((a) =>
            ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed', 'Completed'].includes(a.status)
          );
          const isFailed = asgForPhase.some((a) =>
            ['Failed', 'Returned for Correction', 'Approve–Fail'].includes(a.status)
          );
          const isTesting = asgForPhase.some((a) =>
            ['In Progress', 'Submitted for Review', 'Testing'].includes(a.status)
          );
          const isAssigned = asgForPhase.some((a) =>
            ['Assigned', 'Accepted'].includes(a.status)
          );

          const oldStatus = eq.atpStatusMap[p] || 'Planned';
          if (isPassed) {
            eq.atpStatusMap[p] = 'Passed';
            passedCount++;
          } else if (isFailed) {
            eq.atpStatusMap[p] = 'Failed';
          } else if (isTesting) {
            eq.atpStatusMap[p] = 'Testing';
          } else if (isAssigned) {
            eq.atpStatusMap[p] = 'Assigned';
          } else {
            eq.atpStatusMap[p] = 'Planned';
          }
          if (oldStatus !== eq.atpStatusMap[p]) changed = true;
        }

        eq.passedPhases = passedCount;
        eq.totalPhases = phases.length;
        eq.progressPercent = phases.length > 0 ? Math.round((passedCount / phases.length) * 100) : 0;

        const oldOverall = eq.status;
        if (Object.values(eq.atpStatusMap).includes('Failed')) {
          eq.status = 'Failed';
        } else if (Object.values(eq.atpStatusMap).includes('Testing')) {
          eq.status = 'Testing';
        } else if (passedCount > 0 && passedCount === phases.length) {
          eq.status = 'Passed';
        } else if (passedCount > 0) {
          eq.status = 'Testing';
        } else if (Object.values(eq.atpStatusMap).includes('Assigned')) {
          eq.status = 'Assigned';
        } else {
          eq.status = 'Planned';
        }
        if (oldOverall !== eq.status) changed = true;
      }
    }

    if (changed) {
      this.persist();
    }
  }

  public persistLocalOnly() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      const dataStr = JSON.stringify(this.db, null, 2);
      const tmp = `${DB_FILE}.tmp.${Date.now()}`;
      fs.writeFileSync(tmp, dataStr, 'utf-8');

      // Keep backup file of previously valid database before replacing
      if (fs.existsSync(DB_FILE)) {
        try {
          fs.copyFileSync(DB_FILE, BACKUP_FILE);
        } catch (copyErr) {
          // non-fatal backup copy notice
        }
      }

      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.error('[DB] Persist error:', err);
    }
  }

  public persist() {
    this.persistLocalOnly();
  }

  private seedInitialDatabase() {
    const now = new Date().toISOString();

    // 1. Primary Administrator ONLY: Amersohail
    const adminUser: User = {
      id: 'usr-admin-01',
      email: 'amersohail@mepcx.com',
      username: 'amersohail',
      fullName: 'Amersohail (Commissioning Manager)',
      role: 'admin',
      discipline: 'All',
      active: true,
      phone: '+971 50 123 4567',
      projectIds: [],
      primaryProjectId: '',
      createdAt: now,
    };

    this.db.users = [adminUser];
    this.db.userCredentials[adminUser.id] = hashPassword('Amersohail@2026');

    // 2. Clean Zero Slate: No projects, buildings, equipment, activities, or assignments
    this.db.projects = [];
    this.db.buildings = [];
    this.db.equipment = [];
    this.db.casActivities = [];
    this.db.assignments = [];
    this.db.executions = [];
    this.db.approvals = [];
    this.db.notifications = [];
    this.db.auditLog = [];
    this.db.isCleanZero = true;

    // 3. Seed standard commissioning checklists templates so checklists are ready when tasks are assigned
    this.seedStandardChecklists();
  }

  /**
   * Complete clean wipe of all projects, teams, ATP stages, equipment, and CAS data.
   * Everything is zeroed out, retaining only the primary administrator credentials.
   */
  public async wipeEverythingToCleanZero(adminUser?: User): Promise<{ success: boolean; message: string }> {
    console.log('[DB] Performing complete system wipe to clean zero state...');
    const now = new Date().toISOString();

    const admin: User = this.db.users.find((u) => u.role === 'admin') || {
      id: 'usr-admin-01',
      email: 'amersohail@mepcx.com',
      username: 'amersohail',
      fullName: 'Amersohail (Commissioning Manager)',
      role: 'admin',
      discipline: 'All',
      active: true,
      phone: '+971 50 123 4567',
      projectIds: [],
      primaryProjectId: '',
      createdAt: now,
    };
    admin.projectIds = [];
    admin.primaryProjectId = '';

    const adminHash = this.db.userCredentials[admin.id] || hashPassword('Amersohail@2026');

    this.db.users = [admin];
    this.db.userCredentials = { [admin.id]: adminHash };
    this.db.projects = [];
    this.db.buildings = [];
    this.db.equipment = [];
    this.db.casActivities = [];
    this.db.assignments = [];
    this.db.executions = [];
    this.db.approvals = [];
    this.db.notifications = [];
    this.db.auditLog = [];
    this.db.activeSessions = {};
    this.activeSessions.clear();
    this.db.isCleanZero = true;

    // Seed standard checklists templates if empty
    if (!this.db.checklists || this.db.checklists.length === 0) {
      this.seedStandardChecklists();
    }

    this.persistLocalOnly();

    // Wipe Cloud Firestore to clean zero state
    try {
      await firestoreService.wipeAllDataToZero(admin, adminHash);
    } catch (fsErr) {
      console.error('[DB] Error wiping Cloud Firestore:', fsErr);
    }

    realtimeHub.broadcast('system:sync', {
      type: 'clean_wipe',
      message: 'All projects, teams, equipment, and CAS data have been wiped to clean zero.',
    });

    console.log('[DB] System successfully reset to clean zero.');
    return { success: true, message: 'All projects, teams, and CAS sheets have been wiped to clean zero.' };
  }

  private seedStandardChecklists() {
    const now = new Date().toISOString();
    const checklists: Checklist[] = [
      {
        id: 'chk-atp-01',
        code: 'CHK-ATP01-GEN',
        title: 'ATP-01 Installation Acceptance Verification Checklist',
        discipline: 'Mechanical',
        atpCode: 'ATP-01',
        equipmentTypeName: 'General Mechanical & Electrical',
        revision: 'Rev 1.0',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-01-1',
            itemNo: 1,
            section: 'Physical Mounting & Alignment',
            description: 'Equipment installed on vibration isolators / inertia base per approved submittal',
            acceptanceCriteria: 'Firmly anchored, zero deflection beyond structural limits',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-01-2',
            itemNo: 2,
            section: 'Piping & Duct Connections',
            description: 'Flexible connectors installed, alignment verified, service clearance confirmed (min 900mm)',
            acceptanceCriteria: 'Unrestricted service access doors fully operable',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-01-3',
            itemNo: 3,
            section: 'Electrical Grounding & Power Termination',
            description: 'Verify bonding to main earthing busbar and measure continuity resistance',
            acceptanceCriteria: 'Earth bond resistance <= 0.5 Ohms',
            responseType: 'both',
            unit: 'Ohms',
            minValue: 0,
            maxValue: 0.5,
            required: true,
          },
          {
            id: 'it-01-4',
            itemNo: 4,
            section: 'Nameplate & Tag Verification',
            description: 'Equipment stainless steel engraved tag matches IFC drawings and schedule exactly',
            acceptanceCriteria: 'Clear, legible, riveted or brass-wire tagged',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-02',
        code: 'CHK-ATP02-PRECX',
        title: 'ATP-02 Pre-Commissioning Static Checks & Energization',
        discipline: 'Mechanical',
        atpCode: 'ATP-02',
        equipmentTypeName: 'Air Distribution & Pumps',
        revision: 'Rev 1.2',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-02-1',
            itemNo: 1,
            section: 'Pre-Start Mechanical Checks',
            description: 'Motor and fan bearings greased; impellers rotate freely by hand without rub or scrape',
            acceptanceCriteria: 'Smooth 360-degree free rotation',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-02-2',
            itemNo: 2,
            section: 'Electrical Insulation Resistance',
            description: 'Phase-to-Phase & Phase-to-Earth 1000V Megger Test prior to first energization',
            acceptanceCriteria: 'Insulation resistance > 50 Megohms',
            responseType: 'both',
            unit: 'MΩ',
            minValue: 50,
            maxValue: 9999,
            required: true,
          },
          {
            id: 'it-02-3',
            itemNo: 3,
            section: 'Rotation Direction',
            description: 'Bump test motor to verify correct rotation arrow on impeller casing',
            acceptanceCriteria: 'Rotates exactly in designated arrow direction',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-02-4',
            itemNo: 4,
            section: 'Safety Interlocks & Overload Protection',
            description: 'Verify thermal overload trip setting matches motor full load amps (FLA)',
            acceptanceCriteria: 'Trip set accurately to nameplate FLA',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-03-cx',
        code: 'CHK-ATP03-CX',
        title: 'ATP-03 Commissioning Functional Performance Test (Cx)',
        discipline: 'Mechanical',
        atpCode: 'ATP-03',
        atpSubType: 'Cx',
        equipmentTypeName: 'AHU, FCU & Ventilation',
        revision: 'Rev 2.0',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-03-cx-1',
            itemNo: 1,
            section: 'Operational Parameters',
            description: 'Continuous running for 4 hours; measure motor operating current on L1, L2, L3',
            acceptanceCriteria: 'Operating current within 95% of motor nameplate rated amps',
            responseType: 'both',
            unit: 'Amperes',
            minValue: 10,
            maxValue: 45,
            required: true,
          },
          {
            id: 'it-03-cx-2',
            itemNo: 2,
            section: 'Temperature Delta',
            description: 'Measure entering and leaving chilled water temperature across cooling coil',
            acceptanceCriteria: 'Temperature delta between 5.5°C and 7.2°C at design flow',
            responseType: 'both',
            unit: '°C',
            minValue: 5.5,
            maxValue: 7.5,
            required: true,
          },
          {
            id: 'it-03-cx-3',
            itemNo: 3,
            section: 'Vibration Analysis',
            description: 'Triaxial vibration velocity measurement on motor drive end and non-drive end',
            acceptanceCriteria: 'Overall RMS vibration <= 2.8 mm/s per ISO 10816-3',
            responseType: 'both',
            unit: 'mm/s',
            minValue: 0,
            maxValue: 2.8,
            required: true,
          },
          {
            id: 'it-03-cx-4',
            itemNo: 4,
            section: 'Controls & Modulating Actuators',
            description: 'Command cooling valve from 0% to 100% via DDC; verify stroke response time',
            acceptanceCriteria: 'Smooth full modulation without hunting or binding',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-03-tab',
        code: 'CHK-ATP03-TAB',
        title: 'ATP-03 Testing, Adjusting & Balancing Protocol (TAB)',
        discipline: 'Mechanical',
        atpCode: 'ATP-03',
        atpSubType: 'TAB',
        equipmentTypeName: 'Air Distribution & Hydronic Systems',
        revision: 'Rev 1.5',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-03-tab-1',
            itemNo: 1,
            section: 'Airflow Measurement',
            description: 'Traverse supply duct using calibrated pitot tube / hot-wire anemometer to determine total airflow',
            acceptanceCriteria: 'Measured airflow within -5% to +10% of design CFM/L/s',
            responseType: 'both',
            unit: 'CFM',
            minValue: 1800,
            maxValue: 2200,
            required: true,
          },
          {
            id: 'it-03-tab-2',
            itemNo: 2,
            section: 'External Static Pressure',
            description: 'Measure total external static pressure (ESP) across fan inlet and outlet',
            acceptanceCriteria: 'Static pressure within +/- 10% of design Pascals',
            responseType: 'both',
            unit: 'Pa',
            minValue: 250,
            maxValue: 380,
            required: true,
          },
          {
            id: 'it-03-tab-3',
            itemNo: 3,
            section: 'Hydronic Flow Rate',
            description: 'Measure differential pressure across calibrated double regulating valve (DRV)',
            acceptanceCriteria: 'Water flow rate balanced within +/- 10% of design GPM/L/s',
            responseType: 'both',
            unit: 'L/s',
            minValue: 4.5,
            maxValue: 5.5,
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-04',
        code: 'CHK-ATP04-INT',
        title: 'ATP-04 Sub-System Interface Verification (BMS, Fire, Power)',
        discipline: 'ICT',
        atpCode: 'ATP-04',
        equipmentTypeName: 'BMS, Fire Alarm, Electrical Panels',
        revision: 'Rev 1.1',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-04-1',
            itemNo: 1,
            section: 'BMS High-Level Interface (BACnet/Modbus)',
            description: 'Verify digital input status (Run/Trip/Auto) mirrors exact physical state in BMS graphics',
            acceptanceCriteria: 'Telemetry update received within 2 seconds',
            responseType: 'pass_fail_na',
            required: true,
          },
          {
            id: 'it-04-2',
            itemNo: 2,
            section: 'Fire Alarm Shut-Off Interlock',
            description: 'Trigger fire alarm monitor module; verify immediate hardwired stop signal to VFD/starter',
            acceptanceCriteria: 'Fan de-energizes within 3 seconds',
            responseType: 'both',
            unit: 'Seconds',
            minValue: 0,
            maxValue: 3,
            required: true,
          },
        ],
      },
      {
        id: 'chk-atp-05',
        code: 'CHK-ATP05-IST',
        title: 'ATP-05 Integrated Systems Testing & Cause & Effect Matrix',
        discipline: 'ICT',
        atpCode: 'ATP-05',
        equipmentTypeName: 'Life Safety, Smoke Control, Emergency Power',
        revision: 'Rev 2.1',
        archived: false,
        createdAt: now,
        items: [
          {
            id: 'it-05-1',
            itemNo: 1,
            section: 'Full Building Power Outage Simulation (Black-Building Test)',
            description: 'Open main incoming utility breaker; verify ATS signals generator start and transfers emergency bus',
            acceptanceCriteria: 'Emergency power online in <= 10 seconds per NFPA 110',
            responseType: 'both',
            unit: 'Seconds',
            minValue: 4,
            maxValue: 10,
            required: true,
          },
          {
            id: 'it-05-2',
            itemNo: 2,
            section: 'Smoke Control Zone Pressurization',
            description: 'Simulate fire alarm on Level 12; verify Staircase Pressurization Fan maintains positive pressure',
            acceptanceCriteria: 'Differential pressure between 50 Pa and 75 Pa with doors closed',
            responseType: 'both',
            unit: 'Pa',
            minValue: 50,
            maxValue: 75,
            required: true,
          },
          {
            id: 'it-05-3',
            itemNo: 3,
            section: 'Elevator Emergency Fireman Phase I & II Recall',
            description: 'Verify all passenger lifts recall to ground floor, doors open, and car enters fireman service',
            acceptanceCriteria: 'Recall executed per ASME A17.1 without trapping',
            responseType: 'pass_fail_na',
            required: true,
          },
        ],
      },
    ];

    this.db.checklists = checklists;
    for (const c of checklists) {
      firestoreService.saveChecklist(c).catch((err) => console.error('[Firestore] Error saving seeded checklist:', err));
    }
  }

  // ==========================================
  // Session & Authentication  // ==========================================
  // Session & Authentication
  // ==========================================
  public createSession(userId: string): string {
    const token = Math.random().toString(36).substring(2) + Date.now().toString(36) + Math.random().toString(36).substring(2);
    if (!this.db.activeSessions) this.db.activeSessions = {};
    const session = { userId, createdAt: Date.now() };
    this.db.activeSessions[token] = session;
    this.activeSessions.set(token, session);
    this.persist();
    firestoreService.saveSession(token, session).catch((err) => console.warn('[Firestore] Error saving session:', err));
    return token;
  }

  public getUserByToken(token: string): User | null {
    let session = this.activeSessions.get(token);
    if (!session && this.db.activeSessions && this.db.activeSessions[token]) {
      session = this.db.activeSessions[token];
      this.activeSessions.set(token, session);
    }
    if (!session) return null;
    const user = this.db.users.find((u) => u.id === session!.userId);
    if (!user || !user.active) return null;
    return user;
  }

  public destroySession(token: string) {
    this.activeSessions.delete(token);
    if (this.db.activeSessions && this.db.activeSessions[token]) {
      delete this.db.activeSessions[token];
      this.persist();
      firestoreService.deleteSession(token).catch((err) => console.warn('[Firestore] Error deleting session:', err));
    }
  }

  public getUserByEmailOrUsername(identifier: string): { user: User; passwordHash: string } | null {
    const clean = identifier.trim().toLowerCase();
    const user = this.db.users.find((u) => u.email.toLowerCase() === clean || u.username.toLowerCase() === clean);
    if (!user) return null;
    const passwordHash = this.db.userCredentials[user.id];
    return { user, passwordHash };
  }

  public registerAdminIfEmpty(user: Omit<User, 'id' | 'createdAt'>, rawPassword: string): User {
    const now = new Date().toISOString();
    const newUser: User = {
      ...user,
      id: `usr-${Date.now()}`,
      role: 'admin',
      active: true,
      createdAt: now,
    };
    this.db.users.push(newUser);
    this.db.userCredentials[newUser.id] = hashPassword(rawPassword);
    this.persist();
    return newUser;
  }

  // ==========================================
  // Team Management (Admin Only)
  // ==========================================
  public createTeamMember(
    adminUser: User,
    data: {
      fullName: string;
      username: string;
      email: string;
      password: string;
      discipline: DisciplineType | 'All';
      phone?: string;
      role?: UserRole;
      projectIds?: string[];
      primaryProjectId?: string;
      theme?: ThemeName;
    }
  ): User {
    // Check duplicate email or username
    const exists = this.db.users.some(
      (u) => u.email.toLowerCase() === data.email.toLowerCase() || u.username.toLowerCase() === data.username.toLowerCase()
    );
    if (exists) {
      throw new Error('A user with this username or email already exists.');
    }

    const assignedProjects = data.projectIds && data.projectIds.length > 0
      ? data.projectIds
      : data.primaryProjectId
      ? [data.primaryProjectId]
      : ['prj-01'];

    const now = new Date().toISOString();
    const newUser: User = {
      id: `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fullName: data.fullName,
      username: data.username.toLowerCase().trim(),
      email: data.email.toLowerCase().trim(),
      role: data.role || 'team_member',
      discipline: data.discipline,
      phone: data.phone,
      active: true,
      projectIds: assignedProjects,
      primaryProjectId: data.primaryProjectId || assignedProjects[0],
      theme: data.theme || 'slate',
      createdAt: now,
    };

    this.db.users.push(newUser);
    this.db.userCredentials[newUser.id] = hashPassword(data.password);

    if (!this.db.userSettings) this.db.userSettings = {};
    this.db.userSettings[newUser.id] = {
      userId: newUser.id,
      theme: newUser.theme || 'slate',
      compactMode: false,
      defaultProjectId: newUser.primaryProjectId || 'prj-01',
      defaultPriority: 'High',
      defaultDiscipline: newUser.discipline || 'All',
      autoRefreshSeconds: 30,
      tablePageSize: 25,
      notificationsEmail: true,
      notificationsTaskAssigned: true,
      notificationsReviewReady: true,
      notificationsOverdueAlerts: true,
      dateFormat: 'YYYY-MM-DD',
      timeZone: 'Asia/Riyadh (UTC+3)',
      signoffTitle: `${newUser.discipline || 'MEP'} Commissioning Specialist`,
      customNotes: '',
      updatedAt: now,
    };

    this.logAudit(adminUser, 'CREATE_USER', 'User', newUser.id, `Created team member @${newUser.username} (${newUser.fullName})`);
    this.persist();
    firestoreService.saveUser(newUser).catch((err) => console.error('[Firestore] Error saving user:', err));
    firestoreService.saveCredential(newUser.id, this.db.userCredentials[newUser.id]).catch((err) => console.error('[Firestore] Error saving credential:', err));
    firestoreService.saveUserSettings(newUser.id, this.db.userSettings[newUser.id]).catch((err) => console.error('[Firestore] Error saving new user settings:', err));
    realtimeHub.broadcast('user:created', { user: newUser });
    return newUser;
  }

  public updateUserStatus(adminUser: User, userId: string, active: boolean): User {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found');
    user.active = active;
    this.logAudit(adminUser, 'UPDATE_USER_STATUS', 'User', user.id, `Set status to ${active ? 'Active' : 'Inactive'}`);
    this.persist();
    firestoreService.saveUser(user).catch((err) => console.error('[Firestore] Error updating user status:', err));
    realtimeHub.broadcast('user:updated', { user });
    return user;
  }

  public updateTeamMember(
    adminUser: User,
    userId: string,
    data: {
      username?: string;
      fullName?: string;
      email?: string;
      phone?: string;
      discipline?: DisciplineType | 'All';
      role?: UserRole;
      projectIds?: string[];
      primaryProjectId?: string;
      theme?: ThemeName;
    }
  ): User {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found');

    if (data.username && data.username.toLowerCase().trim() !== user.username.toLowerCase()) {
      const newUsername = data.username.toLowerCase().trim();
      const duplicate = this.db.users.some((u) => u.id !== userId && u.username.toLowerCase() === newUsername);
      if (duplicate) throw new Error(`Username @${newUsername} is already taken.`);
      user.username = newUsername;
    }

    if (data.email && data.email.toLowerCase().trim() !== user.email.toLowerCase()) {
      const newEmail = data.email.toLowerCase().trim();
      const duplicate = this.db.users.some((u) => u.id !== userId && u.email.toLowerCase() === newEmail);
      if (duplicate) throw new Error(`Email ${newEmail} is already registered.`);
      user.email = newEmail;
    }

    if (data.fullName !== undefined) {
      user.fullName = data.fullName.trim();
      this.db.assignments.filter((a) => a.assignedToUserId === userId).forEach((a) => {
        a.assignedToName = user.fullName;
      });
    }

    if (data.phone !== undefined) user.phone = data.phone.trim();
    if (data.discipline !== undefined) user.discipline = data.discipline;
    if (data.role !== undefined) user.role = data.role;
    if (data.projectIds !== undefined) user.projectIds = data.projectIds;
    if (data.primaryProjectId !== undefined) user.primaryProjectId = data.primaryProjectId;
    if (data.theme !== undefined) {
      user.theme = data.theme;
      if (!this.db.userSettings) this.db.userSettings = {};
      if (!this.db.userSettings[userId]) {
        this.getUserSettings(userId);
      }
      this.db.userSettings[userId].theme = data.theme;
      this.db.userSettings[userId].updatedAt = new Date().toISOString();
      firestoreService.saveUserSettings(userId, this.db.userSettings[userId]).catch((err) => console.error('[Firestore] Error saving user settings for theme:', err));
    }

    this.logAudit(adminUser, 'UPDATE_USER', 'User', user.id, `Updated team member profile @${user.username} (${user.fullName})`);
    this.persist();
    firestoreService.saveUser(user).catch((err) => console.error('[Firestore] Error updating user profile:', err));
    realtimeHub.broadcast('user:updated', { user });
    return user;
  }

  public deleteTeamMember(adminUser: User, userId: string): boolean {
    if (userId === adminUser.id) {
      throw new Error('Cannot delete your own logged-in administrator account.');
    }
    const index = this.db.users.findIndex((u) => u.id === userId);
    if (index === -1) throw new Error('User not found');
    const user = this.db.users[index];

    this.db.users.splice(index, 1);
    delete this.db.userCredentials[userId];

    for (const [token, sess] of this.activeSessions.entries()) {
      if (sess.userId === userId) {
        this.activeSessions.delete(token);
      }
    }

    this.logAudit(adminUser, 'DELETE_USER', 'User', userId, `Removed team member @${user.username} (${user.fullName})`);
    this.persist();
    firestoreService.deleteUser(userId).catch((err) => console.error('[Firestore] Error deleting user:', err));
    firestoreService.deleteCredential(userId).catch((err) => console.error('[Firestore] Error deleting credential:', err));
    realtimeHub.broadcast('user:deleted', { userId });
    return true;
  }

  public resetUserPassword(adminUser: User, userId: string, newPassword: string): boolean {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found');
    this.db.userCredentials[user.id] = hashPassword(newPassword);
    this.logAudit(adminUser, 'RESET_PASSWORD', 'User', user.id, `Reset password for @${user.username}`);
    this.persist();
    firestoreService.saveCredential(user.id, this.db.userCredentials[user.id]).catch((err) => console.error('[Firestore] Error resetting password in Firestore:', err));
    return true;
  }

  public getUsers(projectId?: string): User[] {
    const targetProj = projectId && projectId !== 'All' ? projectId : (this.db.projects[0]?.id || 'prj-01');
    return this.db.users.filter((u) => {
      if (u.role === 'admin') return true;
      if (u.primaryProjectId === targetProj) return true;
      if (u.projectIds && u.projectIds.includes(targetProj)) return true;
      return false;
    });
  }

  // ==========================================
  // Metrics & Dashboard
  // ==========================================
  public getDashboardMetrics(projectId?: string): DashboardMetrics {
    const totalProjects = this.db.projects.filter((p) => !p.archived).length;
    const targetProj = projectId && projectId !== 'All' ? projectId : (this.db.projects[0]?.id || 'prj-01');
    let casList = this.db.casActivities.filter((c) => c.projectId === targetProj);
    let asgList = this.db.assignments.filter((a) => a.projectId === targetProj);

    const totalPlannedActivities = casList.length;

    const assigned = asgList.filter((a) => a.active && a.status === 'Assigned').length;
    const inProgress = asgList.filter((a) => a.active && a.status === 'In Progress').length;
    const submitted = asgList.filter((a) => a.active && a.status === 'Submitted for Review').length;

    // Only approved results move official approved figures!
    const approvedPass = casList.filter((c) => c.status === 'Approved Pass').length;
    const approvedFail = casList.filter((c) => c.status === 'Approved Fail').length;

    const pending = totalPlannedActivities - (approvedPass + approvedFail);
    const rescheduled = asgList.filter((a) => a.status === 'Rescheduled').length;
    const retestRequired = asgList.filter((a) => a.status === 'Retest Required').length;

    const todayStr = new Date().toISOString().split('T')[0];
    const todayTests = asgList.filter((a) => a.scheduledDate === todayStr).length;

    const overdue = asgList.filter(
      (a) => a.active && (a.status === 'Assigned' || a.status === 'In Progress') && a.scheduledDate < todayStr
    ).length;

    const criticalHigh = asgList.filter(
      (a) => a.active && (a.priority === 'Critical' || a.priority === 'High')
    ).length;

    const overallCompletionPercentage =
      totalPlannedActivities > 0 ? Math.round((approvedPass / totalPlannedActivities) * 1000) / 10 : 0;

    const disciplines: DisciplineType[] = ['Mechanical', 'Electrical', 'ICT'];
    const disciplineBreakdown = disciplines.map((disc) => {
      const activities = casList.filter((c) => c.discipline === disc);
      const total = activities.length;
      const pass = activities.filter((c) => c.status === 'Approved Pass').length;
      const fail = activities.filter((c) => c.status === 'Approved Fail').length;

      const asg = asgList.filter((a) => a.discipline === disc);
      const discAssigned = asg.filter((a) => a.active && a.status === 'Assigned').length;
      const discInProgress = asg.filter((a) => a.active && a.status === 'In Progress').length;
      const discSubmitted = asg.filter((a) => a.active && a.status === 'Submitted for Review').length;

      const pct = total > 0 ? Math.round((pass / total) * 1000) / 10 : 0;

      return {
        discipline: disc,
        totalActivities: total,
        assigned: discAssigned,
        inProgress: discInProgress,
        submitted: discSubmitted,
        approvedPass: pass,
        approvedFail: fail,
        completionPercentage: pct,
      };
    });

    // Compute unique-equipment two-stage commissioning workflow breakdown (prevents double-counting)
    const projectEquipment = this.getEquipment({ projectId: targetProj });
    const latestTwrDocs = (this.db.twrDocuments || []).filter(
      (t) => t.projectId === targetProj && t.isLatestRevision !== false
    );

    const workflowBreakdown = {
      totalEquipment: projectEquipment.length,
      internalAssigned: projectEquipment.filter((e) => e.internalTestStatus === 'Assigned').length,
      internalInProgress: projectEquipment.filter((e) => e.internalTestStatus === 'In Progress').length,
      internalPendingReview: projectEquipment.filter((e) => e.internalTestStatus === 'Submitted for Internal Review').length,
      internalPassed: projectEquipment.filter((e) => e.internalTestStatus === 'Internal Test — Passed').length,
      internalFailed: projectEquipment.filter((e) => e.internalTestStatus === 'Internal Test — Failed').length,
      internalReturnedOrRetest: projectEquipment.filter(
        (e) => e.internalTestStatus === 'Returned for Correction' || e.internalTestStatus === 'Retest Required'
      ).length,
      readyForConsultantInspection: projectEquipment.filter(
        (e) => e.consultantTestStatus === 'Ready for Inspection — Consultant'
      ).length,
      consultantAssigned: projectEquipment.filter((e) => e.consultantTestStatus === 'Assigned').length,
      consultantInProgress: projectEquipment.filter((e) => e.consultantTestStatus === 'In Progress').length,
      consultantPendingReview: projectEquipment.filter(
        (e) => e.consultantTestStatus === 'Submitted for Consultant Review'
      ).length,
      consultantPassed: projectEquipment.filter((e) => e.consultantTestStatus === 'Consultant Test — Passed').length,
      consultantFailed: projectEquipment.filter((e) => e.consultantTestStatus === 'Consultant Test — Failed').length,
      consultantReturnedOrRetest: projectEquipment.filter(
        (e) => e.consultantTestStatus === 'Returned for Correction' || e.consultantTestStatus === 'Retest Required'
      ).length,
      twrUploadedPendingApproval: latestTwrDocs.filter(
        (t) =>
          t.approvalStatus === 'Uploaded — Pending Submission' ||
          t.approvalStatus === 'Submitted for Consultant Review'
      ).length,
      twrApprovedCount: latestTwrDocs.filter((t) => t.approvalStatus === 'Consultant Test — Passed').length,
      fullyPassedAndClosed: projectEquipment.filter(
        (e) => e.overallCommissioningStatus === 'Fully Passed & Closed'
      ).length,
    };

    return {
      totalProjects,
      totalPlannedActivities,
      totalAssigned: assigned,
      totalInProgress: inProgress,
      totalSubmittedForReview: submitted,
      totalApprovedPass: approvedPass,
      totalApprovedFail: approvedFail,
      totalPending: pending,
      totalRescheduled: rescheduled,
      totalRetestRequired: retestRequired,
      totalOverdue: overdue,
      totalCriticalHigh: criticalHigh,
      todayTests,
      overallCompletionPercentage,
      disciplineBreakdown,
      workflowBreakdown,
    };
  }

  // ==========================================
  // Assignments (with Duplicate Prevention Partial Rule & Stage Isolation)
  // ==========================================
  public checkDuplicateActiveAssignment(
    projectId: string,
    equipmentId: string,
    atpCode: ATPCode,
    atpSubType: ATPSubType,
    casActivityId: string,
    testStage: TestStage = 'Internal'
  ): TaskAssignment | null {
    // Unique partial index on (project, equipment, atp, atp_subtype, cas_activity, testStage) for active assignments
    const existing = this.db.assignments.find(
      (a) =>
        a.active &&
        a.projectId === projectId &&
        a.equipmentId === equipmentId &&
        a.atpCode === atpCode &&
        a.atpSubType === atpSubType &&
        a.casActivityId === casActivityId &&
        (a.testStage || 'Internal') === testStage &&
        a.status !== 'Completed–Pass' &&
        a.status !== 'Cancelled'
    );
    return existing || null;
  }

  public createAssignment(
    user: User,
    rawPayload: Omit<TaskAssignment, 'id' | 'createdAt' | 'updatedAt' | 'active'> & {
      customChecklist?: {
        title: string;
        discipline: DisciplineType;
        atpCode: ATPCode;
        atpSubType?: ATPSubType;
        equipmentTypeName?: string;
        items: Array<{
          itemNumber: string;
          section: string;
          description: string;
          acceptanceCriteria: string;
          responseType: 'PassFail' | 'Measurement' | 'Both';
          unit?: string;
          minValue?: number;
          maxValue?: number;
          mandatory: boolean;
        }>;
      };
    }
  ): TaskAssignment {
    const { customChecklist, ...data } = rawPayload;

    // If a custom checklist was written by the admin, create it first
    if (customChecklist && customChecklist.title && customChecklist.items?.length > 0) {
      const createdChk = this.createChecklist(user, {
        title: customChecklist.title.trim(),
        code: `CHK-CUST-${Date.now().toString().slice(-4)}`,
        discipline: customChecklist.discipline || data.discipline || 'Mechanical',
        atpCode: customChecklist.atpCode || data.atpCode,
        atpSubType: customChecklist.atpSubType || data.atpSubType,
        equipmentTypeName: customChecklist.equipmentTypeName || 'MEP Equipment',
        revision: 'Rev 1.0 (Custom)',
        archived: false,
        items: customChecklist.items.map((it, idx) => ({
          id: `item-${Date.now()}-${idx + 1}`,
          itemNumber: it.itemNumber || `${idx + 1}.0`,
          section: it.section || 'Field Verification',
          description: it.description,
          acceptanceCriteria: it.acceptanceCriteria,
          responseType: it.responseType || 'PassFail',
          unit: it.unit,
          minValue: it.minValue,
          maxValue: it.maxValue,
          mandatory: it.mandatory !== false,
        })),
      });
      data.checklistId = createdChk.id;
      data.checklistTitle = createdChk.title;
    }

    // Enrich missing fields from database records
    const eq = this.db.equipment.find((e) => e.id === data.equipmentId);
    const assignedUser = this.db.users.find((u) => u.id === data.assignedToUserId);
    const prj = this.db.projects.find((p) => p.id === data.projectId) || this.db.projects[0];
    const bld = this.db.buildings.find((b) => b.id === (data.buildingId || eq?.buildingId)) || this.db.buildings[0];
    let chk = this.db.checklists.find((c) => c.id === data.checklistId);

    let cas = data.casActivityId ? this.db.casActivities.find((c) => c.id === data.casActivityId) : undefined;
    if (!cas && eq) {
      cas = this.db.casActivities.find(
        (c) =>
          c.equipmentId === eq.id &&
          c.atpCode === data.atpCode &&
          (c.atpSubType || null) === (data.atpSubType || null)
      );
    }
    if (!cas && data.equipmentTag) {
      cas = this.db.casActivities.find(
        (c) =>
          (!data.projectId || !c.projectId || c.projectId === data.projectId) &&
          tagsMatch(c.equipmentTag, data.equipmentTag) &&
          c.atpCode === data.atpCode &&
          (c.atpSubType || null) === (data.atpSubType || null)
      );
    }

    const equipmentTag = data.equipmentTag || eq?.tag || cas?.equipmentTag || 'EQ-UNIT';
    const equipmentName = data.equipmentName || eq?.name || cas?.equipmentName || 'MEP Equipment';
    const projectName = data.projectName || prj?.name || 'KAFD';
    const buildingName = data.buildingName || bld?.name || 'KAFD Building';
    const discipline = data.discipline || eq?.discipline || 'Mechanical';
    const system = data.system || eq?.system || 'General System';
    const assignedToName = data.assignedToName || assignedUser?.fullName || 'Assigned Technician';
    const checklistTitle = data.checklistTitle || chk?.title || `${data.atpCode} Commissioning Checklist`;
    const taskTitle = (data as any).taskTitle || `${equipmentTag} - ${data.atpCode} Commissioning Verification`;
    const instructions = data.instructions?.trim()
      ? data.instructions.trim()
      : `Perform ${data.atpCode} field verification and testing for ${equipmentTag} (${equipmentName}) as per commissioning method statements. Verify all checklist inspection points, record measured operational data, and upload clear site test photos.`;
    const casActivityId = data.casActivityId || cas?.id || `cas-${Date.now()}`;
    const testStage: TestStage = (data as any).testStage === 'Consultant' ? 'Consultant' : 'Internal';
    const resolvedProjectId = data.projectId || prj?.id || 'prj-01';

    // Stage gate validation: Consultant Test cannot be assigned unless THAT EXACT ATP stage's Internal Test is Admin Approved Pass
    let linkedInternalAssignmentId: string | undefined = (data as any).linkedInternalAssignmentId;
    if (testStage === 'Consultant') {
      const stageUnlock = this.getATPStageUnlockStatus(
        resolvedProjectId,
        data.equipmentId || equipmentTag,
        data.atpCode,
        data.atpSubType || null,
        equipmentTag
      );
      const stageState = stageUnlock.stageState;
      const stageLabel = formatATPStageLabel(data.atpCode, data.atpSubType);

      if (!stageState || !stageState.consultantUnlocked) {
        throw new Error(
          stageState?.consultantUnlockReason ||
            `Cannot assign Consultant Test for ${equipmentTag} (${stageLabel}): Internal Test for ${stageLabel} must first be submitted and Admin-Approved as PASS.`
        );
      }
      if (!linkedInternalAssignmentId) {
        linkedInternalAssignmentId = stageState.internalAssignmentId;
      }
    }

    // 1. Check duplicate active assignment (scoped by testStage)
    const duplicate = this.checkDuplicateActiveAssignment(
      resolvedProjectId,
      data.equipmentId,
      data.atpCode,
      data.atpSubType,
      casActivityId,
      testStage
    );

    if (duplicate) {
      throw new Error(
        `Active ${testStage} Test assignment already exists for ${equipmentTag} (${data.atpCode}${
          data.atpSubType ? ' - ' + data.atpSubType : ''
        }) assigned to ${duplicate.assignedToName} (Status: ${duplicate.status}). Duplicate active assignments are blocked.`
      );
    }

    const now = new Date().toISOString();

    // Check if admin provided a custom written checklist to attach
    if ((data as any).customChecklist && (data as any).customChecklist.title) {
      const cData = (data as any).customChecklist;
      const customChk: Checklist = {
        id: `chk-custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        code: `CHK-${data.atpCode}-${cData.discipline || discipline}-${Date.now().toString().slice(-4)}`,
        title: cData.title.trim(),
        discipline: cData.discipline || discipline,
        equipmentTypeName: cData.equipmentTypeName || equipmentName,
        atpCode: data.atpCode,
        atpSubType: data.atpSubType || undefined,
        revision: 'Rev 1.0 (Custom Protocol)',
        archived: false,
        items: (cData.items || []).map((it: any, idx: number) => ({
          id: it.id || `item-c-${Date.now()}-${idx + 1}`,
          order: idx + 1,
          description: it.description,
          acceptanceCriteria: it.acceptanceCriteria,
          responseType: it.responseType || 'boolean',
          unit: it.unit,
          minValue: it.minValue,
          maxValue: it.maxValue,
          mandatory: it.mandatory !== false,
        })),
        createdAt: now,
        createdByUserId: user.id,
        createdByName: user.fullName,
      };
      this.db.checklists.push(customChk);
      chk = customChk;
      this.logAudit(user, 'CREATE_CHECKLIST', 'Checklist', customChk.id, `Created custom checklist "${customChk.title}" attached to task`);
      firestoreService.saveChecklist(customChk).catch((err) => console.error('[Firestore] Error saving custom checklist:', err));
      realtimeHub.broadcast('checklist:created', { checklist: customChk });
    } else if (!chk && data.checklistId) {
      chk = this.db.checklists.find((c) => c.id === data.checklistId);
    }

    if (!chk) {
      chk = this.db.checklists.find((c) => c.atpCode === data.atpCode && c.discipline === discipline) ||
            this.db.checklists.find((c) => c.atpCode === data.atpCode) ||
            this.db.checklists[0];
    }

    const resolvedChecklistTitle = chk?.title || data.checklistTitle || `${data.atpCode} Commissioning Checklist`;
    const resolvedChecklistId = chk?.id || data.checklistId || '';

    const newAssignment: TaskAssignment = {
      ...data,
      id: `asg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      projectId: resolvedProjectId,
      projectName,
      buildingId: data.buildingId || bld?.id || 'bld-01',
      buildingName,
      discipline,
      system,
      equipmentId: data.equipmentId,
      equipmentTag,
      equipmentName,
      location: data.location || eq?.location || '',
      casActivityId,
      atpCode: data.atpCode,
      atpSubType: data.atpSubType || null,
      checklistId: resolvedChecklistId,
      checklistTitle: resolvedChecklistTitle,
      assignedToUserId: data.assignedToUserId,
      assignedToName,
      assignedByUserId: user.id,
      scheduledDate: data.scheduledDate,
      scheduledTime: data.scheduledTime,
      durationMinutes: Number(data.durationMinutes) || 120,
      priority: data.priority || 'Medium',
      instructions,
      taskTitle: (data as any).taskTitle || `${equipmentTag} - ${data.atpCode} [${testStage} Test]`,
      testStage,
      linkedInternalAssignmentId,
      submissionRevisionCount: 0,
      status: 'Assigned',
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    this.db.assignments.push(newAssignment);

    // Update CAS Activity status
    if (cas) {
      cas.status = 'Assigned';
      cas.activeAssignmentId = newAssignment.id;
      firestoreService.saveCASActivity(cas).catch(() => {});
      realtimeHub.broadcast('cas:updated', { cas });
    }

    // Recompute Equipment status and two-stage progression
    this.recomputeEquipmentStatus(newAssignment.equipmentId || newAssignment.equipmentTag, newAssignment.projectId);

    // Record Equipment History Entry
    this.recordEquipmentHistory({
      equipmentId: newAssignment.equipmentId,
      equipmentTag: newAssignment.equipmentTag,
      projectId: newAssignment.projectId,
      assignmentId: newAssignment.id,
      testStage,
      action: `${testStage} Test Assigned`,
      previousStatus: testStage === 'Consultant' ? 'Ready for Inspection — Consultant' : 'Not Started',
      newStatus: 'Assigned',
      performedByUserId: user.id,
      performedByName: user.fullName,
      performedByRole: user.role,
      remarks: `Assigned ${testStage} Test (${newAssignment.atpCode}) to ${assignedToName} for ${newAssignment.scheduledDate}`,
    });

    // Notify assigned team member with full, explicit instructions
    const notification: NotificationItem = {
      id: `nt-${Date.now()}`,
      userId: data.assignedToUserId,
      title: `New ${testStage} Test Assigned: ${equipmentTag} (${data.atpCode})`,
      message: `${user.fullName} assigned you "${newAssignment.taskTitle}". Scheduled for ${data.scheduledDate} at ${data.scheduledTime}. Priority: ${data.priority}.`,
      type: 'assignment',
      assignmentId: newAssignment.id,
      link: '/tasks',
      read: false,
      createdAt: now,
    };
    this.db.notifications.unshift(notification);
    firestoreService.saveNotification(notification).catch(() => {});

    this.logAudit(
      user,
      'CREATE_ASSIGNMENT',
      'TaskAssignment',
      newAssignment.id,
      `Assigned ${testStage} Test for ${equipmentTag} (${data.atpCode}) to ${assignedToName} with priority ${data.priority}`
    );

    this.persist();
    this.syncAssignmentToFirestore(newAssignment).catch(() => {});

    // Broadcast real-time event
    realtimeHub.broadcast('assignment:created', { assignment: newAssignment, notification });

    return newAssignment;
  }

  public updateAssignment(adminUser: User, assignmentId: string, updates: Partial<TaskAssignment>): TaskAssignment {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    const prevUserId = asg.assignedToUserId;
    const now = new Date().toISOString();

    if (updates.assignedToUserId && updates.assignedToUserId !== prevUserId) {
      const newTech = this.db.users.find((u) => u.id === updates.assignedToUserId);
      if (newTech) {
        asg.assignedToUserId = newTech.id;
        asg.assignedToName = newTech.fullName;

        // Notify new technician
        this.db.notifications.unshift({
          id: `nt-${Date.now()}-new`,
          userId: newTech.id,
          title: `Task Reassigned: ${asg.equipmentTag} (${asg.atpCode})`,
          message: `${adminUser.fullName} reassigned task "${asg.equipmentTag} (${asg.atpCode})" to you. Scheduled for ${updates.scheduledDate || asg.scheduledDate}.`,
          type: 'assignment',
          link: '/tasks',
          read: false,
          createdAt: now,
        });

        // Notify previous technician
        this.db.notifications.unshift({
          id: `nt-${Date.now()}-prev`,
          userId: prevUserId,
          title: `Task Reassigned: ${asg.equipmentTag} (${asg.atpCode})`,
          message: `Task ${asg.equipmentTag} (${asg.atpCode}) was reassigned to ${newTech.fullName} by ${adminUser.fullName}.`,
          type: 'assignment',
          link: '/tasks',
          read: false,
          createdAt: now,
        });
      }
    }

    if (updates.checklistId && updates.checklistId !== asg.checklistId) {
      const chk = this.db.checklists.find((c) => c.id === updates.checklistId);
      if (chk) {
        asg.checklistId = chk.id;
        asg.checklistTitle = chk.title;
      }
    }

    if (updates.scheduledDate) asg.scheduledDate = updates.scheduledDate;
    if (updates.scheduledTime) asg.scheduledTime = updates.scheduledTime;
    if (updates.durationMinutes) asg.durationMinutes = Number(updates.durationMinutes);
    if (updates.priority) asg.priority = updates.priority;
    if (updates.instructions !== undefined) asg.instructions = updates.instructions;
    if (updates.location !== undefined) asg.location = updates.location;
    if (updates.status) {
      asg.status = updates.status;
      if (updates.status === 'Cancelled') {
        asg.active = false;
        const eqTag = (asg.equipmentTag || '').trim().toUpperCase();
        const affectedCasList = this.db.casActivities.filter(
          (c) =>
            c.id === asg.casActivityId ||
            c.activeAssignmentId === asg.id ||
            ((c.equipmentTag || '').trim().toUpperCase() === eqTag &&
              c.atpCode === asg.atpCode &&
              (c.atpSubType || null) === (asg.atpSubType || null) &&
              (!asg.projectId || !c.projectId || c.projectId === asg.projectId))
        );

        for (const cas of affectedCasList) {
          const hasOtherAsg = this.db.assignments.some(
            (other) =>
              other.id !== asg.id &&
              other.status !== 'Cancelled' &&
              (other.casActivityId === cas.id ||
                other.id === cas.activeAssignmentId ||
                ((other.equipmentTag || '').trim().toUpperCase() === eqTag &&
                  other.atpCode === cas.atpCode &&
                  (other.atpSubType || null) === (cas.atpSubType || null) &&
                  (!other.projectId || !cas.projectId || other.projectId === cas.projectId)))
          );

          if (!hasOtherAsg) {
            cas.status = 'Planned';
            cas.activeAssignmentId = undefined;
            firestoreService.saveCASActivity(cas).catch(() => {});
            realtimeHub.broadcast('cas:updated', { cas });
          }
        }
      }
    }
    if (updates.taskTitle) asg.taskTitle = updates.taskTitle;

    asg.updatedAt = now;

    this.logAudit(
      adminUser,
      'UPDATE_ASSIGNMENT',
      'TaskAssignment',
      asg.id,
      `Updated assignment ${asg.equipmentTag} (${asg.atpCode}). Assigned to: ${asg.assignedToName}`
    );

    this.persist();
    this.syncAssignmentToFirestore(asg).catch(() => {});

    // Recompute equipment status and phase progression
    this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);

    realtimeHub.broadcast('assignment:updated', { assignment: asg });
    return asg;
  }

  public computeEquipmentATPStageWorkflowMap(eq: EquipmentItem): Record<string, ATPStageWorkflowState> {
    return computeEquipmentATPStageWorkflowMap(
      eq,
      this.db.assignments,
      this.db.approvals,
      this.db.twrDocuments || []
    );
  }

  public getATPStageUnlockStatus(
    projectId: string | undefined,
    equipmentIdOrTag: string,
    atpCode: ATPCode,
    atpSubType?: ATPSubType | null,
    fallbackTag?: string
  ): {
    equipment: EquipmentItem | null;
    stageMap: Record<string, ATPStageWorkflowState>;
    stageState: ATPStageWorkflowState | undefined;
  } {
    const targetTag = fallbackTag || equipmentIdOrTag;
    const eq =
      this.db.equipment.find(
        (e) =>
          (!projectId || !e.projectId || e.projectId === projectId) &&
          (e.id === equipmentIdOrTag || tagsMatch(e.tag, targetTag))
      ) ||
      this.db.equipment.find((e) => e.id === equipmentIdOrTag || tagsMatch(e.tag, targetTag)) ||
      null;

    const syntheticEq: EquipmentItem = eq || {
      id: equipmentIdOrTag,
      projectId: projectId || '',
      buildingId: '',
      equipmentTypeId: '',
      tag: targetTag,
      name: targetTag,
      serialNumber: '',
      discipline: 'Mechanical',
      system: '',
      location: '',
      status: 'Planned',
      atpPhases: ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'],
      createdAt: new Date().toISOString(),
    };

    const stageMap = this.computeEquipmentATPStageWorkflowMap(syntheticEq);
    const stageState = getATPStageState(stageMap, atpCode, atpSubType || null);
    return { equipment: eq, stageMap, stageState };
  }

  public computeEquipmentTwoStageStatus(eq: EquipmentItem): {
    internalTestStatus: InternalTestStatus;
    consultantTestStatus: ConsultantTestStatus;
    overallCommissioningStatus: OverallEquipmentStatus;
    latestTwrDocumentId?: string;
    latestTwrFileName?: string;
    latestTwrRevision?: number;
    atpStageWorkflowMap: Record<string, ATPStageWorkflowState>;
  } {
    const eqTag = (eq.tag || '').trim().toUpperCase();
    const eqAssignments = this.db.assignments
      .filter(
        (a) =>
          (!eq.projectId || !a.projectId || a.projectId === eq.projectId) &&
          (a.equipmentId === eq.id || (a.equipmentTag || '').trim().toUpperCase() === eqTag) &&
          a.status !== 'Cancelled'
      )
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());

    const atpStageWorkflowMap = this.computeEquipmentATPStageWorkflowMap(eq);
    const stages = Object.values(atpStageWorkflowMap);

    const internalAsgs = eqAssignments.filter((a) => (a.testStage || 'Internal') === 'Internal');
    const consultantAsgs = eqAssignments.filter((a) => a.testStage === 'Consultant');

    const isPassStatus = (s: string) =>
      ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed', 'Completed'].includes(s);

    let internalTestStatus: InternalTestStatus = 'Not Started';
    if (internalAsgs.length > 0) {
      const activeInternal = internalAsgs.filter((a) => a.active !== false);
      const hasSubmitted = activeInternal.some((a) => a.status === 'Submitted for Review');
      const hasReturned = activeInternal.some((a) => a.status === 'Returned for Correction');
      const hasRetestInProgress = activeInternal.some((a) => a.status === 'Retest In Progress');
      const hasInProgress = activeInternal.some((a) => a.status === 'In Progress');
      const hasAssigned = activeInternal.some(
        (a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled'
      );
      const hasAnyUnlocked = stages.some((s) => s.consultantUnlocked);
      const latestInternal = internalAsgs[0];

      if (hasSubmitted) {
        internalTestStatus = 'Submitted for Internal Review';
      } else if (hasReturned) {
        internalTestStatus = 'Returned for Correction';
      } else if (hasRetestInProgress) {
        internalTestStatus = 'Retest Required';
      } else if (hasInProgress) {
        internalTestStatus = 'In Progress';
      } else if (hasAssigned) {
        internalTestStatus = 'Assigned';
      } else if (hasAnyUnlocked) {
        internalTestStatus = 'Internal Test — Passed';
      } else if (latestInternal && latestInternal.status === 'Retest Required') {
        internalTestStatus = 'Retest Required';
      } else if (latestInternal && latestInternal.status === 'Failed') {
        internalTestStatus = 'Internal Test — Failed';
      } else if (internalAsgs.some((a) => a.status === 'Failed')) {
        internalTestStatus = 'Internal Test — Failed';
      }
    }

    const anyStageUnlocked = stages.some((s) => s.consultantUnlocked);
    const anyStageReadyForConsultant = stages.some(
      (s) => s.consultantUnlocked && s.consultantStatus === 'Ready for Inspection — Consultant'
    );

    let consultantTestStatus: ConsultantTestStatus = 'Not Ready';
    if (anyStageUnlocked || consultantAsgs.length > 0) {
      if (consultantAsgs.length === 0) {
        consultantTestStatus = anyStageUnlocked ? 'Ready for Inspection — Consultant' : 'Not Ready';
      } else {
        const activeConsultant = consultantAsgs.filter((a) => a.active !== false);
        const hasSubmitted = activeConsultant.some((a) => a.status === 'Submitted for Review');
        const hasReturned = activeConsultant.some((a) => a.status === 'Returned for Correction');
        const hasRetestInProgress = activeConsultant.some((a) => a.status === 'Retest In Progress');
        const hasInProgress = activeConsultant.some((a) => a.status === 'In Progress');
        const hasAssigned = activeConsultant.some(
          (a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled'
        );
        const hasAnyPassed = consultantAsgs.some((a) => isPassStatus(a.status));
        const latestConsultant = consultantAsgs[0];

        if (hasSubmitted) {
          consultantTestStatus = 'Submitted for Consultant Review';
        } else if (hasReturned) {
          consultantTestStatus = 'Returned for Correction';
        } else if (hasRetestInProgress) {
          consultantTestStatus = 'Retest Required';
        } else if (hasInProgress) {
          consultantTestStatus = 'In Progress';
        } else if (hasAssigned) {
          consultantTestStatus = 'Assigned';
        } else if (anyStageReadyForConsultant) {
          consultantTestStatus = 'Ready for Inspection — Consultant';
        } else if (hasAnyPassed || (latestConsultant && isPassStatus(latestConsultant.status))) {
          consultantTestStatus = 'Consultant Test — Passed';
        } else if (latestConsultant && latestConsultant.status === 'Retest Required') {
          consultantTestStatus = 'Retest Required';
        } else if (latestConsultant && latestConsultant.status === 'Failed') {
          consultantTestStatus = 'Consultant Test — Failed';
        } else if (anyStageUnlocked) {
          consultantTestStatus = 'Ready for Inspection — Consultant';
        }
      }
    }

    const phases =
      eq.atpPhases && eq.atpPhases.length > 0
        ? eq.atpPhases
        : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];

    const allRequiredPhasesConsultantPassed =
      phases.length > 0 &&
      phases.every((phase) => {
        if (phase === 'ATP-03') {
          const cx = atpStageWorkflowMap['ATP-03:Cx'];
          const tab = atpStageWorkflowMap['ATP-03:TAB'];
          const plain = atpStageWorkflowMap['ATP-03'];
          return (
            cx?.consultantStatus === 'Consultant Test — Passed' ||
            tab?.consultantStatus === 'Consultant Test — Passed' ||
            plain?.consultantStatus === 'Consultant Test — Passed'
          );
        }
        return atpStageWorkflowMap[phase]?.consultantStatus === 'Consultant Test — Passed';
      });

    let overallCommissioningStatus: OverallEquipmentStatus = 'Planned';
    if (allRequiredPhasesConsultantPassed && consultantTestStatus === 'Consultant Test — Passed') {
      overallCommissioningStatus = 'Fully Passed & Closed';
    } else if (
      internalTestStatus === 'Internal Test — Failed' ||
      consultantTestStatus === 'Consultant Test — Failed'
    ) {
      overallCommissioningStatus = 'Failed';
    } else if (
      consultantAsgs.length > 0 &&
      ['Assigned', 'In Progress', 'Submitted for Consultant Review', 'Returned for Correction', 'Retest Required'].includes(
        consultantTestStatus
      )
    ) {
      overallCommissioningStatus = 'Consultant Testing';
    } else if (anyStageReadyForConsultant) {
      overallCommissioningStatus = 'Ready for Inspection — Consultant';
    } else if (internalAsgs.length > 0) {
      overallCommissioningStatus = 'Internal Testing';
    }

    const eqTwrs = (this.db.twrDocuments || [])
      .filter(
        (t) =>
          (!eq.projectId || !t.projectId || t.projectId === eq.projectId) &&
          (t.equipmentId === eq.id || tagsMatch(t.equipmentTag, eq.tag))
      )
      .sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0));
    const latestTwr = eqTwrs[0];

    return {
      internalTestStatus,
      consultantTestStatus,
      overallCommissioningStatus,
      latestTwrDocumentId: latestTwr?.id,
      latestTwrFileName: latestTwr?.originalFileName,
      latestTwrRevision: latestTwr?.revisionNumber,
      atpStageWorkflowMap,
    };
  }

  // Recompute equipment status and phase progression strictly based on valid, non-cancelled assignments
  public recomputeEquipmentStatus(equipmentIdOrTag?: string, projectId?: string): EquipmentItem | null {
    if (!equipmentIdOrTag) return null;
    const searchTag = equipmentIdOrTag.trim().toUpperCase();
    const eq =
      this.db.equipment.find(
        (e) =>
          (e.id === equipmentIdOrTag || (e.tag || '').trim().toUpperCase() === searchTag) &&
          (!projectId || !e.projectId || e.projectId === projectId)
      ) ||
      this.db.equipment.find(
        (e) => e.id === equipmentIdOrTag || (e.tag || '').trim().toUpperCase() === searchTag
      );

    if (!eq) return null;

    const eqTag = (eq.tag || '').trim().toUpperCase();
    const activeAsgs = this.db.assignments.filter(
      (a) =>
        (!eq.projectId || !a.projectId || a.projectId === eq.projectId) &&
        (a.equipmentId === eq.id || (a.equipmentTag || '').trim().toUpperCase() === eqTag) &&
        a.status !== 'Cancelled'
    );

    const phases =
      eq.atpPhases && eq.atpPhases.length > 0
        ? eq.atpPhases
        : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
    eq.atpStatusMap = eq.atpStatusMap || {};
    let passedCount = 0;

    for (const p of phases) {
      const asgForPhase = activeAsgs.filter((a) => a.atpCode === p);
      const isPassed = asgForPhase.some((a) =>
        ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed', 'Completed'].includes(a.status)
      );
      const isFailed = asgForPhase.some((a) =>
        ['Failed', 'Returned for Correction', 'Approve–Fail'].includes(a.status)
      );
      const isTesting = asgForPhase.some((a) =>
        ['In Progress', 'Submitted for Review', 'Testing'].includes(a.status)
      );
      const isAssigned = asgForPhase.some((a) =>
        ['Assigned', 'Accepted'].includes(a.status)
      );

      if (isPassed) {
        eq.atpStatusMap[p] = 'Passed';
        passedCount++;
      } else if (isFailed) {
        eq.atpStatusMap[p] = 'Failed';
      } else if (isTesting) {
        eq.atpStatusMap[p] = 'Testing';
      } else if (isAssigned) {
        eq.atpStatusMap[p] = 'Assigned';
      } else {
        eq.atpStatusMap[p] = 'Planned';
      }
    }

    eq.passedPhases = passedCount;
    eq.totalPhases = phases.length;
    eq.progressPercent = phases.length > 0 ? Math.round((passedCount / phases.length) * 100) : 0;

    const twoStage = this.computeEquipmentTwoStageStatus(eq);
    eq.internalTestStatus = twoStage.internalTestStatus;
    eq.consultantTestStatus = twoStage.consultantTestStatus;
    eq.overallCommissioningStatus = twoStage.overallCommissioningStatus;
    eq.latestTwrDocumentId = twoStage.latestTwrDocumentId;
    eq.latestTwrFileName = twoStage.latestTwrFileName;
    eq.latestTwrRevision = twoStage.latestTwrRevision;
    eq.atpStageWorkflowMap = twoStage.atpStageWorkflowMap;

    // Overall Equipment Status rule:
    // Equipment CANNOT be marked overall 'Passed' until BOTH Internal Test AND Consultant Test are Admin Approved Pass!
    if (twoStage.overallCommissioningStatus === 'Fully Passed & Closed') {
      eq.status = 'Passed';
    } else if (twoStage.overallCommissioningStatus === 'Failed' || Object.values(eq.atpStatusMap).includes('Failed')) {
      eq.status = 'Failed';
    } else if (
      twoStage.overallCommissioningStatus === 'Ready for Inspection — Consultant' ||
      twoStage.overallCommissioningStatus === 'Consultant Testing' ||
      Object.values(eq.atpStatusMap).includes('Testing') ||
      passedCount > 0
    ) {
      eq.status = 'Testing';
    } else if (Object.values(eq.atpStatusMap).includes('Assigned')) {
      eq.status = 'Assigned';
    } else {
      eq.status = 'Planned';
    }

    this.persist();
    firestoreService.saveEquipment(eq).catch((err) => console.error('[Firestore] Error saving equipment on recompute:', err));
    realtimeHub.broadcast('equipment:updated', { equipment: eq });
    return eq;
  }

  public async deleteAssignment(adminUser: User, assignmentId: string): Promise<{ success: boolean; message: string }> {
    const idx = this.db.assignments.findIndex((a) => a.id === assignmentId);
    if (idx === -1) throw new Error('Assignment not found');
    const asg = this.db.assignments[idx];

    // Record durable delete tombstone immediately so deleted tasks can never resurrect on reload/restart
    this.removePendingId('pendingUpsertAssignmentIds', asg.id);
    this.addPendingId('pendingDeletedAssignmentIds', asg.id);

    // 1. Remove & tombstone any test executions, approvals, submissions, and TWRs for this assignment
    const toDeleteExecutions = this.db.executions.filter(
      (e) => e.assignmentId === asg.id || (tagsMatch(e.equipmentTag, asg.equipmentTag) && !this.db.assignments.some(other => other.id !== asg.id && other.id === e.assignmentId))
    );
    const toDeleteApprovals = this.db.approvals.filter(
      (ap) => ap.assignmentId === asg.id || ap.retestAssignmentId === asg.id
    );
    const toDeleteSubmissions = (this.db.testSubmissions || []).filter((s) => s.assignmentId === asg.id);
    const toDeleteTwrs = (this.db.twrDocuments || []).filter((t) => t.assignmentId === asg.id);

    for (const ex of toDeleteExecutions) this.addPendingId('pendingDeletedExecutionIds', ex.id);
    for (const ap of toDeleteApprovals) this.addPendingId('pendingDeletedApprovalIds', ap.id);
    for (const sub of toDeleteSubmissions) this.addPendingId('pendingDeletedSubmissionIds', sub.id);
    for (const twr of toDeleteTwrs) this.addPendingId('pendingDeletedTwrIds', twr.id);

    this.db.executions = this.db.executions.filter((e) => !toDeleteExecutions.some(d => d.id === e.id));
    this.db.approvals = this.db.approvals.filter((ap) => !toDeleteApprovals.some(d => d.id === ap.id));
    this.db.testSubmissions = (this.db.testSubmissions || []).filter((s) => s.assignmentId !== asg.id);
    this.db.twrDocuments = (this.db.twrDocuments || []).filter((t) => t.assignmentId !== asg.id);

    // 2. Remove & tombstone any notifications associated with this assignment
    const toDeleteNotifications = this.db.notifications.filter((n) => n.assignmentId === asg.id);
    for (const n of toDeleteNotifications) this.addPendingId('pendingDeletedNotificationIds', n.id);
    this.db.notifications = this.db.notifications.filter((n) => n.assignmentId !== asg.id);

    // 3. Remove assignment from database FIRST so remaining calculations are clean
    this.db.assignments.splice(idx, 1);

    // 4. Reset CAS activity status back to Planned for any CAS activities linked to this assignment or equipment+phase
    const affectedCasList = this.db.casActivities.filter(
      (c) =>
        c.id === asg.casActivityId ||
        c.activeAssignmentId === asg.id ||
        (tagsMatch(c.equipmentTag, asg.equipmentTag) &&
          c.atpCode === asg.atpCode &&
          (c.atpSubType || null) === (asg.atpSubType || null) &&
          (!asg.projectId || !c.projectId || c.projectId === asg.projectId))
    );

    const updatedCasList: CASActivity[] = [];
    for (const cas of affectedCasList) {
      const hasOtherAsg = this.db.assignments.some(
        (other) =>
          other.id !== asg.id &&
          other.status !== 'Cancelled' &&
          (other.casActivityId === cas.id ||
            other.id === cas.activeAssignmentId ||
            (tagsMatch(other.equipmentTag, cas.equipmentTag) &&
              other.atpCode === cas.atpCode &&
              (other.atpSubType || null) === (cas.atpSubType || null) &&
              (!other.projectId || !cas.projectId || other.projectId === cas.projectId)))
      );

      if (!hasOtherAsg) {
        cas.status = 'Planned';
        cas.activeAssignmentId = undefined;
        updatedCasList.push(cas);
      }
    }

    // 5. Recompute equipment status back to Planned for this phase and overall
    this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);

    this.recordEquipmentHistory({
      equipmentId: asg.equipmentId,
      equipmentTag: asg.equipmentTag,
      projectId: asg.projectId,
      assignmentId: asg.id,
      testStage: asg.testStage || 'Internal',
      action: `${asg.testStage || 'Internal'} Test Assignment Removed`,
      previousStatus: asg.status,
      newStatus: 'Planned',
      performedByUserId: adminUser.id,
      performedByName: adminUser.fullName,
      performedByRole: adminUser.role,
      remarks: `Removed assigned ${asg.testStage || 'Internal'} task (${asg.atpCode}) from active workflow.`,
    });

    // Notify technician of task removal
    const notification: NotificationItem = {
      id: `nt-${Date.now()}`,
      userId: asg.assignedToUserId,
      title: `Task Removed: ${asg.equipmentTag} (${asg.atpCode})`,
      message: `Assignment for ${asg.equipmentTag} (${asg.atpCode}) has been removed/cancelled by ${adminUser.fullName}.`,
      type: 'assignment',
      link: '/tasks',
      read: false,
      createdAt: new Date().toISOString(),
    };
    this.db.notifications.unshift(notification);

    this.logAudit(
      adminUser,
      'DELETE_ASSIGNMENT',
      'TaskAssignment',
      asg.id,
      `Removed assigned task ${asg.equipmentTag} (${asg.atpCode}) previously assigned to ${asg.assignedToName}`
    );

    this.persistLocalOnly();

    // Await Firestore deletions so Cloud Firestore stays consistent before responding;
    // any op returning false remains in pendingDeleted* until quota resets.
    if (await firestoreService.deleteAssignment(asg.id)) {
      this.removePendingId('pendingDeletedAssignmentIds', asg.id);
    }
    for (const ex of toDeleteExecutions) {
      if (await firestoreService.deleteExecution(ex.id)) {
        this.removePendingId('pendingDeletedExecutionIds', ex.id);
      }
      realtimeHub.broadcast('execution:deleted', { executionId: ex.id });
    }
    for (const ap of toDeleteApprovals) {
      if (await firestoreService.deleteApproval(ap.id)) {
        this.removePendingId('pendingDeletedApprovalIds', ap.id);
      }
      realtimeHub.broadcast('approval:deleted', { approvalId: ap.id });
    }
    for (const sub of toDeleteSubmissions) {
      if (await firestoreService.deleteTestSubmission(sub.id)) {
        this.removePendingId('pendingDeletedSubmissionIds', sub.id);
      }
    }
    for (const twr of toDeleteTwrs) {
      if (await firestoreService.deleteTWRDocument(twr.id)) {
        this.removePendingId('pendingDeletedTwrIds', twr.id);
      }
      await twrStorageService.deleteTWRBinary(twr.id).catch(() => {});
    }
    for (const n of toDeleteNotifications) {
      if (await firestoreService.deleteNotification(n.id)) {
        this.removePendingId('pendingDeletedNotificationIds', n.id);
      }
    }
    for (const cas of updatedCasList) {
      await firestoreService.saveCASActivity(cas).catch(() => false);
      realtimeHub.broadcast('cas:updated', { cas });
    }
    firestoreService.saveNotification(notification).catch(() => false);

    this.persistLocalOnly();

    // Broadcast real-time event
    realtimeHub.broadcast('assignment:deleted', { assignmentId: asg.id, assignedToUserId: asg.assignedToUserId });

    return { success: true, message: `Task for ${asg.equipmentTag} (${asg.atpCode}) has been successfully removed and moved back to Planned.` };
  }

  public resetAssignmentsToZero(adminUser?: User): { success: boolean; message: string } {
    console.log('[DB] Resetting all assignments, executions, and approvals to zero as fresh...');
    this.db.assignments = [];
    this.db.executions = [];
    this.db.approvals = [];

    // Reset all CAS activities to Planned and clear activeAssignmentId
    this.db.casActivities.forEach((cas) => {
      cas.status = 'Planned';
      cas.activeAssignmentId = undefined;
    });

    // Reset all equipment to Planned, 0 passed phases, 0 progress
    this.db.equipment.forEach((eq) => {
      eq.status = 'Planned';
      eq.passedPhases = 0;
      eq.progressPercent = 0;
      eq.atpStatusMap = {};
    });

    if (adminUser) {
      this.logAudit(adminUser, 'RESET_ASSIGNMENTS', 'TaskAssignment', 'all', 'Reset all task assignments to zero (fresh state).');
    }

    this.persist();

    // Clear Cloud Firestore collections
    firestoreService.clearAllAssignments().catch((err) => console.error('[Firestore] Error clearing assignments:', err));
    firestoreService.saveCASChunks(this.db.casActivities).catch((err) => console.error('[Firestore] Error saving CAS chunks:', err));
    firestoreService.saveEquipmentChunks(this.db.equipment).catch((err) => console.error('[Firestore] Error saving equipment chunks:', err));

    // Broadcast system sync
    realtimeHub.broadcast('system:sync', { message: 'All assignments reset to zero (fresh state).' });

    return { success: true, message: 'All assignments, executions, and approvals have been reset to zero.' };
  }

  public reassignAssignment(adminUser: User, assignmentId: string, newUserId: string, remarks?: string): TaskAssignment {
    return this.updateAssignment(adminUser, assignmentId, {
      assignedToUserId: newUserId,
      instructions: remarks ? undefined : undefined,
    });
  }

  // ==========================================
  // Team Member Execution Flow
  // ==========================================
  public acceptAssignment(user: User, assignmentId: string): TaskAssignment {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    if (user.role !== 'admin' && asg.assignedToUserId !== user.id) {
      throw new Error('Unauthorized to modify this assignment');
    }

    asg.status = 'Accepted';
    asg.updatedAt = new Date().toISOString();

    // Notify Admin
    this.notifyAdmin(
      'Task Accepted',
      `${user.fullName} accepted task ${asg.equipmentTag} (${asg.atpCode}).`,
      'assignment'
    );

    this.logAudit(user, 'ACCEPT_ASSIGNMENT', 'TaskAssignment', asg.id, `Accepted task ${asg.equipmentTag}`);
    this.persist();
    this.syncAssignmentToFirestore(asg).catch(() => {});

    realtimeHub.broadcast('assignment:updated', { assignment: asg });
    return asg;
  }

  public startTestExecution(user: User, assignmentId: string): { assignment: TaskAssignment; execution: TestExecution } {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    if (user.role !== 'admin' && asg.assignedToUserId !== user.id) {
      throw new Error('Unauthorized to start this test');
    }

    const stage: TestStage = asg.testStage || 'Internal';
    const prevStatus = asg.status;
    const now = new Date().toISOString();
    asg.status = 'In Progress';
    asg.updatedAt = now;

    // Update CAS Activity status
    const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
    if (cas) {
      cas.status = 'In Progress';
    }

    // Find or create draft execution
    let exec = this.db.executions.find((e) => e.assignmentId === assignmentId);
    if (!exec) {
      exec = {
        id: `exec-${Date.now()}`,
        assignmentId: asg.id,
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        userId: user.id,
        userName: user.fullName,
        startedAt: now,
        status: 'Draft',
        checklistResponses: [],
        generalRemarks: '',
        proposedResult: 'Pass',
        photos: [],
        documents: [],
        testStage: stage,
        testDate: now.split('T')[0],
        testTime: now.slice(11, 16),
      };
      this.db.executions.push(exec);
    }

    this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);
    if (prevStatus !== 'In Progress') {
      this.recordEquipmentHistory({
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        projectId: asg.projectId,
        assignmentId: asg.id,
        testStage: stage,
        action: `${stage} Test Started`,
        previousStatus: prevStatus,
        newStatus: 'In Progress',
        performedByUserId: user.id,
        performedByName: user.fullName,
        performedByRole: user.role,
        remarks: `Field execution started by ${user.fullName}`,
      });
    }

    this.logAudit(user, 'START_TEST', 'TestExecution', exec.id, `Started ${stage} testing ${asg.equipmentTag} (${asg.atpCode})`);
    this.persist();
    firestoreService.saveExecution(exec).catch((err) => console.error('[Firestore] Error saving execution:', err));
    this.syncAssignmentToFirestore(asg).catch(() => {});

    realtimeHub.broadcast('execution:started', { assignment: asg, execution: exec });
    return { assignment: asg, execution: exec };
  }

  public submitTestExecution(
    user: User,
    assignmentId: string,
    data: {
      checklistResponses: any[];
      measurementsSummary?: string;
      generalRemarks: string;
      proposedResult: 'Pass' | 'Fail' | 'Reschedule';
      photos: any[];
      documents: any[];
      complianceStatus?: 'Complied' | 'Pending';
      complianceNotes?: string;
      testDate?: string;
      testTime?: string;
      twrDocumentId?: string;
    }
  ): { assignment: TaskAssignment; execution: TestExecution; submissionRevision: TestSubmissionRevision } {
    const asg = this.db.assignments.find((a) => a.id === assignmentId);
    if (!asg) throw new Error('Assignment not found');

    if (user.role !== 'admin' && asg.assignedToUserId !== user.id) {
      throw new Error('Unauthorized');
    }

    const stage: TestStage = asg.testStage || 'Internal';

    // STRICT VALIDATION: Minimum 3 live site photos required by MEP commissioning spec!
    if (!data.photos || data.photos.length < 3) {
      throw new Error('Minimum of 3 site photos are required for submission as official commissioning evidence.');
    }

    const eqOnSubmit = this.db.equipment.find(
      (e) => (e.id === asg.equipmentId || tagsMatch(e.tag, asg.equipmentTag)) && (!asg.projectId || e.projectId === asg.projectId)
    );

    // Stage 2 Gate & Mandatory TWR Validation for Consultant Test (Strictly Per-ATP-Stage)
    let linkedTwr: TWRDocument | undefined;
    if (stage === 'Consultant') {
      const { stageState } = this.getATPStageUnlockStatus(
        asg.projectId,
        asg.equipmentId || asg.equipmentTag,
        asg.atpCode,
        asg.atpSubType || null,
        asg.equipmentTag
      );
      const stageLabel = formatATPStageLabel(asg.atpCode, asg.atpSubType);
      if (!stageState || !stageState.consultantUnlocked) {
        throw new Error(
          stageState?.consultantUnlockReason ||
            `Cannot submit Consultant Test for ${asg.equipmentTag} (${stageLabel}): Internal Test for ${stageLabel} must be Admin Approved as PASS first.`
        );
      }

      const candidateTwrId = data.twrDocumentId || asg.latestTwrDocumentId;
      linkedTwr = (this.db.twrDocuments || [])
        .filter(
          (t) =>
            (candidateTwrId && t.id === candidateTwrId) ||
            t.assignmentId === asg.id ||
            (t.projectId === asg.projectId &&
              (t.equipmentId === asg.equipmentId || tagsMatch(t.equipmentTag, asg.equipmentTag)) &&
              (!t.atpCode || t.atpCode === asg.atpCode) &&
              (!asg.atpSubType || !t.atpSubType || t.atpSubType === asg.atpSubType) &&
              t.isLatestRevision)
        )
        .sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0))[0];

      if (data.proposedResult === 'Pass' && !linkedTwr) {
        throw new Error(
          `TWR — Consultant Test document upload is mandatory before submitting ${stageLabel} Consultant Test as Pass.`
        );
      }
    }

    const now = new Date().toISOString();
    const testDate = data.testDate || now.split('T')[0];
    const testTime = data.testTime || now.slice(11, 16);
    const isResubmission =
      asg.status === 'Returned for Correction' ||
      asg.status === 'Retest In Progress' ||
      asg.status === 'Retest Required' ||
      !!asg.adminComment;

    const existingSubs = (this.db.testSubmissions || []).filter((s) => s.assignmentId === asg.id);
    const nextRevisionNumber = existingSubs.length + 1;

    let exec = this.db.executions.find((e) => e.assignmentId === assignmentId);
    if (!exec) {
      exec = {
        id: `exec-${Date.now()}`,
        assignmentId: asg.id,
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        userId: user.id,
        userName: user.fullName,
        startedAt: now,
        status: 'Submitted',
        checklistResponses: data.checklistResponses,
        measurementsSummary: data.measurementsSummary,
        generalRemarks: data.generalRemarks,
        proposedResult: data.proposedResult,
        photos: data.photos,
        documents: data.documents,
        testStage: stage,
        testDate,
        testTime,
        twrDocumentId: linkedTwr?.id,
        submissionRevisionNumber: nextRevisionNumber,
        submittedAt: now,
      };
      this.db.executions.push(exec);
    } else {
      exec.checklistResponses = data.checklistResponses;
      exec.measurementsSummary = data.measurementsSummary;
      exec.generalRemarks = data.generalRemarks;
      exec.proposedResult = data.proposedResult;
      exec.photos = data.photos;
      exec.documents = data.documents;
      exec.testStage = stage;
      exec.testDate = testDate;
      exec.testTime = testTime;
      exec.twrDocumentId = linkedTwr?.id || exec.twrDocumentId;
      exec.submissionRevisionNumber = nextRevisionNumber;
      exec.completedAt = now;
      exec.submittedAt = now;
      exec.status = 'Submitted';
    }

    if (isResubmission || data.complianceStatus) {
      asg.complianceStatus = data.complianceStatus || 'Complied';
      asg.compliedAt = now;
      if (data.complianceNotes) asg.complianceNotes = data.complianceNotes;
      exec.complianceStatus = asg.complianceStatus;
      exec.compliedAt = now;
      if (data.complianceNotes) exec.complianceNotes = data.complianceNotes;
    }

    // Create immutable revision snapshot (never overwrites previous submission records)
    const submissionRevision: TestSubmissionRevision = {
      id: `sub-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      testStage: stage,
      revisionNumber: nextRevisionNumber,
      assignmentId: asg.id,
      executionId: exec.id,
      equipmentId: asg.equipmentId,
      equipmentTag: asg.equipmentTag,
      projectId: asg.projectId,
      submittedByUserId: user.id,
      submittedByName: user.fullName,
      submittedAt: now,
      testDate,
      testTime,
      proposedResult: data.proposedResult,
      remarks: data.generalRemarks || '',
      measurementsSummary: data.measurementsSummary,
      checklistResponses: data.checklistResponses || [],
      photos: data.photos || [],
      documents: data.documents || [],
      twrDocumentId: linkedTwr?.id,
      twrFileName: linkedTwr?.originalFileName,
      twrRevisionNumber: linkedTwr?.revisionNumber,
      approvalStatus: 'Pending Review',
    };
    if (!this.db.testSubmissions) this.db.testSubmissions = [];
    this.db.testSubmissions.push(submissionRevision);
    firestoreService.saveTestSubmission(submissionRevision).catch(() => {});

    // Update TWR document status to Submitted for Consultant Review
    if (linkedTwr) {
      linkedTwr.consultantTestRecordId = exec.id;
      linkedTwr.approvalStatus = 'Submitted for Consultant Review';
      asg.latestTwrDocumentId = linkedTwr.id;
      firestoreService.saveTWRDocument(linkedTwr).catch(() => {});
      this.syncLinkedProjectDocumentStatus(linkedTwr);
      realtimeHub.broadcast('twr:updated', { twr: linkedTwr });
    }

    const prevStatus = asg.status;
    asg.status = 'Submitted for Review';
    asg.submissionRevisionCount = nextRevisionNumber;
    asg.updatedAt = now;

    // Update CAS Activity status
    const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
    if (cas) {
      cas.status = 'Submitted';
      firestoreService.saveCASActivity(cas).catch((err) => console.error('[Firestore] Error saving CAS on submit:', err));
    }

    this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);

    this.recordEquipmentHistory({
      equipmentId: asg.equipmentId,
      equipmentTag: asg.equipmentTag,
      projectId: asg.projectId,
      assignmentId: asg.id,
      testStage: stage,
      action: isResubmission ? `${stage} Test Resubmitted (Rev ${nextRevisionNumber})` : `${stage} Test Submitted`,
      previousStatus: prevStatus,
      newStatus: stage === 'Consultant' ? 'Submitted for Consultant Review' : 'Submitted for Internal Review',
      performedByUserId: user.id,
      performedByName: user.fullName,
      performedByRole: user.role,
      remarks: `${data.proposedResult}: ${data.generalRemarks || 'Submitted for Admin review'}`,
      twrDocumentId: linkedTwr?.id,
      twrFileName: linkedTwr?.originalFileName,
      twrRevisionNumber: linkedTwr?.revisionNumber,
      attachmentCount: (data.photos?.length || 0) + (data.documents?.length || 0) + (linkedTwr ? 1 : 0),
    });

    // Notify Administrator immediately
    const stageReviewLabel = stage === 'Consultant' ? 'Consultant Review' : 'Internal Review';
    if (isResubmission) {
      this.notifyAdmin(
        `${stage} Correction Resubmitted for ${stageReviewLabel}`,
        `${user.fullName} completed corrections (Rev ${nextRevisionNumber}) for ${asg.equipmentTag} (${asg.atpCode}). Proposed Result: ${data.proposedResult}.`,
        'submission',
        asg.id
      );
    } else {
      this.notifyAdmin(
        `New ${stage} Test Submitted for ${stageReviewLabel}`,
        `${user.fullName} submitted ${stage} Test evidence for ${asg.equipmentTag} (${asg.atpCode}) with ${data.photos.length} photos${linkedTwr ? ` and TWR (${linkedTwr.originalFileName})` : ''}. Proposed Result: ${data.proposedResult}.`,
        'submission',
        asg.id
      );
    }

    this.logAudit(
      user,
      'SUBMIT_TEST',
      'TestExecution',
      exec.id,
      `Submitted ${stage} Test ${asg.equipmentTag} (${asg.atpCode}) Rev ${nextRevisionNumber} with ${data.photos.length} photos. Proposed: ${data.proposedResult}`
    );

    this.persist();
    firestoreService.saveExecution(exec).catch((err) => console.error('[Firestore] Error saving submitted execution:', err));
    this.syncAssignmentToFirestore(asg).catch(() => {});

    realtimeHub.broadcast('execution:submitted', { assignment: asg, execution: exec, submissionRevision });
    return { assignment: asg, execution: exec, submissionRevision };
  }

  // ==========================================
  // Admin Approval Decisions (5 Choices across Internal & Consultant Stages)
  // 1. Approve–Pass
  // 2. Approve–Fail
  // 3. Return for Correction
  // 4. Request Retest
  // 5. Reschedule
  // ==========================================
  public decideApproval(
    adminUser: User,
    data: {
      assignmentId: string;
      decision: 'Approve–Pass' | 'Approve–Fail' | 'Reschedule' | 'Return for Correction' | 'Request Retest';
      remarks: string;
      failureReason?: string;
      correctiveAction?: string;
      createRetest?: boolean;
      newScheduledDate?: string;
      newScheduledTime?: string;
    }
  ): { approval: AdminApproval; assignment: TaskAssignment; retestAssignment?: TaskAssignment } {
    if (adminUser.role !== 'admin') {
      throw new Error('Only the Administrator can make approval decisions.');
    }

    const asg = this.db.assignments.find((a) => a.id === data.assignmentId);
    if (!asg) throw new Error('Assignment not found');

    const stage: TestStage = asg.testStage || 'Internal';
    const exec = this.db.executions.find((e) => e.assignmentId === data.assignmentId);
    const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
    const eq = this.db.equipment.find(
      (e) =>
        (e.id === asg.equipmentId || tagsMatch(e.tag, asg.equipmentTag)) &&
        (!asg.projectId || !e.projectId || e.projectId === asg.projectId)
    );

    // Find linked TWR document (if Consultant Test, scoped strictly to this ATP stage)
    let linkedTwr: TWRDocument | undefined;
    if (stage === 'Consultant') {
      linkedTwr = (this.db.twrDocuments || [])
        .filter(
          (t) =>
            (asg.latestTwrDocumentId && t.id === asg.latestTwrDocumentId) ||
            t.assignmentId === asg.id ||
            (eq &&
              t.projectId === asg.projectId &&
              (t.equipmentId === eq.id || tagsMatch(t.equipmentTag, asg.equipmentTag)) &&
              (!t.atpCode || t.atpCode === asg.atpCode) &&
              (!asg.atpSubType || !t.atpSubType || t.atpSubType === asg.atpSubType) &&
              t.isLatestRevision)
        )
        .sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0))[0];
    }

    const now = new Date().toISOString();
    let retestAssignment: TaskAssignment | undefined;

    const approval: AdminApproval = {
      id: `app-${Date.now()}`,
      executionId: exec?.id || 'n/a',
      assignmentId: asg.id,
      equipmentId: asg.equipmentId,
      adminUserId: adminUser.id,
      adminName: adminUser.fullName,
      testStage: stage,
      decision: data.decision,
      remarks: data.remarks,
      failureReason: data.failureReason,
      correctiveAction: data.correctiveAction,
      newScheduledDate: data.newScheduledDate,
      twrDocumentId: linkedTwr?.id,
      approvedAt: now,
    };

    // Locate latest pending TestSubmissionRevision for this assignment
    const latestSub = (this.db.testSubmissions || [])
      .filter((s) => s.assignmentId === asg.id)
      .sort((a, b) => b.revisionNumber - a.revisionNumber)[0];

    const prevStatus = asg.status;

    if (data.decision === 'Approve–Pass') {
      if (asg.status === 'Returned for Correction') {
        throw new Error('Cannot approve a task that is currently "Returned for Correction". The technician must first rectify the issue, record compliance, and resubmit to Admin.');
      }
      if (['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed'].includes(asg.status)) {
        throw new Error('This task has already been officially approved as PASS and completed. It cannot be approved again.');
      }
      if (stage === 'Consultant') {
        const { stageState } = this.getATPStageUnlockStatus(
          asg.projectId,
          asg.equipmentId || asg.equipmentTag,
          asg.atpCode,
          asg.atpSubType || null,
          asg.equipmentTag
        );
        const stageLabel = formatATPStageLabel(asg.atpCode, asg.atpSubType);
        if (!stageState || !stageState.consultantUnlocked) {
          throw new Error(
            stageState?.consultantUnlockReason ||
              `Cannot approve Consultant Test as Pass for ${stageLabel}: Internal Test for ${stageLabel} has not been Admin Approved as PASS.`
          );
        }
        if (!linkedTwr) {
          throw new Error('Cannot approve Consultant Test as Pass: Mandatory TWR — Consultant Test document has not been uploaded.');
        }
      }

      asg.status = 'Completed–Pass';
      asg.active = false;
      asg.updatedAt = now;

      if (cas) {
        cas.status = 'Approved Pass';
        cas.activeAssignmentId = undefined;
        firestoreService.saveCASActivity(cas).catch((err) => console.error('[Firestore] Error saving CAS on pass:', err));
      }
      if (exec) {
        exec.status = 'Approved';
        firestoreService.saveExecution(exec).catch((err) => console.error('[Firestore] Error saving exec on pass:', err));
      }
      if (latestSub) {
        latestSub.approvalStatus = 'Approved Pass';
        latestSub.adminDecision = data.decision;
        latestSub.adminReviewerId = adminUser.id;
        latestSub.adminReviewerName = adminUser.fullName;
        latestSub.adminRemarks = data.remarks;
        latestSub.reviewedAt = now;
        firestoreService.saveTestSubmission(latestSub).catch(() => {});
      }
      if (linkedTwr) {
        linkedTwr.approvalStatus = 'Consultant Test — Passed';
        linkedTwr.adminReviewerId = adminUser.id;
        linkedTwr.adminReviewerName = adminUser.fullName;
        linkedTwr.approvalDateTime = now;
        linkedTwr.remarks = data.remarks;
        firestoreService.saveTWRDocument(linkedTwr).catch(() => {});
        this.syncLinkedProjectDocumentStatus(linkedTwr);
        realtimeHub.broadcast('twr:updated', { twr: linkedTwr });
      }

      // Record approval BEFORE recomputing equipment stage workflow so approvalsByAsg reflects this approval!
      this.db.approvals.push(approval);

      // Recompute equipment two-stage status & per-ATP-stage unlock map
      const updatedEq = this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);
      const stageLabel = formatATPStageLabel(asg.atpCode, asg.atpSubType);
      const unlockedStage = updatedEq?.atpStageWorkflowMap
        ? getATPStageState(updatedEq.atpStageWorkflowMap, asg.atpCode, asg.atpSubType || null)
        : undefined;

      this.recordEquipmentHistory({
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        projectId: asg.projectId,
        assignmentId: asg.id,
        testStage: stage,
        action: `${stage} Test Approved — Pass (${stageLabel})`,
        previousStatus: prevStatus,
        newStatus: stage === 'Internal' ? 'Internal Test — Passed' : 'Consultant Test — Passed',
        performedByUserId: adminUser.id,
        performedByName: adminUser.fullName,
        performedByRole: adminUser.role,
        remarks: data.remarks || `${stage} Test (${stageLabel}) approved as PASS`,
        twrDocumentId: linkedTwr?.id,
        twrFileName: linkedTwr?.originalFileName,
        twrRevisionNumber: linkedTwr?.revisionNumber,
      });

      if (stage === 'Internal' && unlockedStage?.consultantUnlocked) {
        this.recordEquipmentHistory({
          equipmentId: asg.equipmentId,
          equipmentTag: asg.equipmentTag,
          projectId: asg.projectId,
          assignmentId: asg.id,
          testStage: 'Consultant',
          action: `Ready for Inspection — Consultant (${stageLabel})`,
          previousStatus: 'Not Ready',
          newStatus: 'Ready for Inspection — Consultant',
          performedByUserId: adminUser.id,
          performedByName: adminUser.fullName,
          performedByRole: adminUser.role,
          remarks: `Unlocked Consultant Testing ONLY for ${stageLabel} after Internal Test Admin Pass approval.`,
        });
      } else if (stage === 'Consultant' && updatedEq?.overallCommissioningStatus === 'Fully Passed & Closed') {
        this.recordEquipmentHistory({
          equipmentId: asg.equipmentId,
          equipmentTag: asg.equipmentTag,
          projectId: asg.projectId,
          assignmentId: asg.id,
          testStage: 'Consultant',
          action: 'Equipment Fully Passed & Closed',
          previousStatus: 'Consultant Testing',
          newStatus: 'Fully Passed & Closed',
          performedByUserId: adminUser.id,
          performedByName: adminUser.fullName,
          performedByRole: adminUser.role,
          remarks: 'All required ATP stages passed both Internal and Consultant Testing (with TWR).',
          twrDocumentId: linkedTwr?.id,
          twrFileName: linkedTwr?.originalFileName,
          twrRevisionNumber: linkedTwr?.revisionNumber,
        });
      }

      // Notify team member
      this.notifyUser(
        asg.assignedToUserId,
        `${stage} Test Approved: Pass`,
        `Your ${stage} Test for ${asg.equipmentTag} (${stageLabel}) has been Approved as PASS by ${adminUser.fullName}.${
          stage === 'Internal' ? ` Consultant Testing for ${stageLabel} is now unlocked.` : ''
        }`,
        'approval',
        asg.id
      );
    } else if (data.decision === 'Approve–Fail') {
      const comment = data.remarks?.trim()
        ? data.remarks.trim()
        : [data.failureReason, data.correctiveAction ? `Corrective Action: ${data.correctiveAction}` : '']
            .filter(Boolean)
            .join('. ');

      asg.status = 'Failed';
      asg.active = false;
      asg.updatedAt = now;
      asg.adminComment = comment;
      asg.adminFeedback = comment;
      asg.adminApprovalId = approval.id;
      asg.returnedAt = now;

      if (cas) {
        cas.status = 'Approved Fail';
        cas.activeAssignmentId = undefined;
        firestoreService.saveCASActivity(cas).catch((err) => console.error('[Firestore] Error saving CAS on fail:', err));
      }
      if (exec) {
        exec.status = 'Rejected';
        exec.adminComment = comment;
        exec.adminFeedback = comment;
        firestoreService.saveExecution(exec).catch((err) => console.error('[Firestore] Error saving exec on fail:', err));
      }
      if (latestSub) {
        latestSub.approvalStatus = 'Approved Fail';
        latestSub.adminDecision = data.decision;
        latestSub.adminReviewerId = adminUser.id;
        latestSub.adminReviewerName = adminUser.fullName;
        latestSub.adminRemarks = comment;
        latestSub.reviewedAt = now;
        firestoreService.saveTestSubmission(latestSub).catch(() => {});
      }
      if (linkedTwr) {
        linkedTwr.approvalStatus = 'Consultant Test — Failed';
        linkedTwr.adminReviewerId = adminUser.id;
        linkedTwr.adminReviewerName = adminUser.fullName;
        linkedTwr.approvalDateTime = now;
        linkedTwr.remarks = comment;
        firestoreService.saveTWRDocument(linkedTwr).catch(() => {});
        this.syncLinkedProjectDocumentStatus(linkedTwr);
        realtimeHub.broadcast('twr:updated', { twr: linkedTwr });
      }

      // If retest requested alongside Fail, create retest assignment preserving testStage & TWR history
      if (data.createRetest) {
        const retestDate = data.newScheduledDate || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];
        asg.status = 'Retest Required';

        retestAssignment = {
          id: `asg-retest-${Date.now()}`,
          projectId: asg.projectId,
          projectName: asg.projectName,
          buildingId: asg.buildingId,
          buildingName: asg.buildingName,
          discipline: asg.discipline,
          system: asg.system,
          equipmentId: asg.equipmentId,
          equipmentTag: asg.equipmentTag,
          equipmentName: asg.equipmentName,
          location: asg.location,
          casActivityId: asg.casActivityId,
          atpCode: asg.atpCode,
          atpSubType: asg.atpSubType,
          checklistId: asg.checklistId,
          checklistTitle: asg.checklistTitle,
          taskTitle: `${asg.equipmentTag} - ${asg.atpCode} [${stage} Retest]`,
          testStage: stage,
          linkedInternalAssignmentId: asg.linkedInternalAssignmentId,
          latestTwrDocumentId: asg.latestTwrDocumentId,
          assignedToUserId: asg.assignedToUserId,
          assignedToName: asg.assignedToName,
          assignedByUserId: adminUser.id,
          scheduledDate: retestDate,
          scheduledTime: data.newScheduledTime || asg.scheduledTime,
          durationMinutes: asg.durationMinutes,
          priority: 'Critical',
          instructions: `RETEST REQUIRED (${stage} Test): ${data.failureReason || comment}${data.correctiveAction ? ` | Corrective Action: ${data.correctiveAction}` : ''}`,
          adminComment: comment,
          adminFeedback: comment,
          adminApprovalId: approval.id,
          returnedAt: now,
          status: 'Retest In Progress',
          active: true,
          createdAt: now,
          updatedAt: now,
        };

        this.db.assignments.push(retestAssignment);
        if (cas) cas.activeAssignmentId = retestAssignment.id;
        approval.retestAssignmentId = retestAssignment.id;
      }

      this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);
      this.recordEquipmentHistory({
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        projectId: asg.projectId,
        assignmentId: asg.id,
        testStage: stage,
        action: `${stage} Test Approved — Fail`,
        previousStatus: prevStatus,
        newStatus: `${stage} Test — Failed`,
        performedByUserId: adminUser.id,
        performedByName: adminUser.fullName,
        performedByRole: adminUser.role,
        remarks: comment,
        twrDocumentId: linkedTwr?.id,
        twrFileName: linkedTwr?.originalFileName,
        twrRevisionNumber: linkedTwr?.revisionNumber,
      });

      this.notifyUser(
        asg.assignedToUserId,
        `${stage} Test Result: Failed${retestAssignment ? ' (Retest Required)' : ''}`,
        `${stage} Test for ${asg.equipmentTag} (${asg.atpCode}) was evaluated as FAIL. Reason: ${data.failureReason || comment}`,
        'approval',
        retestAssignment?.id || asg.id,
        comment,
        `nt-approval-${approval.id}`
      );
    } else if (data.decision === 'Request Retest') {
      if (['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed'].includes(asg.status)) {
        throw new Error('This task has already been officially approved as PASS and completed.');
      }
      const comment = data.remarks?.trim() || 'Retest requested by Administrator.';
      const retestDate = data.newScheduledDate || new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];

      asg.status = 'Retest Required';
      asg.active = false;
      asg.updatedAt = now;
      asg.adminComment = comment;
      asg.adminFeedback = comment;
      asg.adminApprovalId = approval.id;
      asg.returnedAt = now;

      if (latestSub) {
        latestSub.approvalStatus = 'Retest Requested';
        latestSub.adminDecision = data.decision;
        latestSub.adminReviewerId = adminUser.id;
        latestSub.adminReviewerName = adminUser.fullName;
        latestSub.adminRemarks = comment;
        latestSub.reviewedAt = now;
        firestoreService.saveTestSubmission(latestSub).catch(() => {});
      }
      if (linkedTwr) {
        linkedTwr.approvalStatus = 'Retest Required';
        linkedTwr.adminReviewerId = adminUser.id;
        linkedTwr.adminReviewerName = adminUser.fullName;
        linkedTwr.approvalDateTime = now;
        linkedTwr.remarks = comment;
        firestoreService.saveTWRDocument(linkedTwr).catch(() => {});
        this.syncLinkedProjectDocumentStatus(linkedTwr);
        realtimeHub.broadcast('twr:updated', { twr: linkedTwr });
      }
      if (exec) {
        exec.status = 'Rejected';
        exec.adminComment = comment;
        exec.adminFeedback = comment;
        firestoreService.saveExecution(exec).catch(() => {});
      }

      retestAssignment = {
        id: `asg-retest-${Date.now()}`,
        projectId: asg.projectId,
        projectName: asg.projectName,
        buildingId: asg.buildingId,
        buildingName: asg.buildingName,
        discipline: asg.discipline,
        system: asg.system,
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        equipmentName: asg.equipmentName,
        location: asg.location,
        casActivityId: asg.casActivityId,
        atpCode: asg.atpCode,
        atpSubType: asg.atpSubType,
        checklistId: asg.checklistId,
        checklistTitle: asg.checklistTitle,
        taskTitle: `${asg.equipmentTag} - ${asg.atpCode} [${stage} Retest]`,
        testStage: stage,
        linkedInternalAssignmentId: asg.linkedInternalAssignmentId,
        latestTwrDocumentId: asg.latestTwrDocumentId,
        assignedToUserId: asg.assignedToUserId,
        assignedToName: asg.assignedToName,
        assignedByUserId: adminUser.id,
        scheduledDate: retestDate,
        scheduledTime: data.newScheduledTime || asg.scheduledTime,
        durationMinutes: asg.durationMinutes,
        priority: 'High',
        instructions: `RETEST REQUIRED (${stage} Test): ${comment}`,
        adminComment: comment,
        adminFeedback: comment,
        adminApprovalId: approval.id,
        returnedAt: now,
        status: 'Retest In Progress',
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      this.db.assignments.push(retestAssignment);
      approval.retestAssignmentId = retestAssignment.id;

      if (cas) {
        cas.status = 'In Progress';
        cas.activeAssignmentId = retestAssignment.id;
        firestoreService.saveCASActivity(cas).catch(() => {});
      }

      this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);
      this.recordEquipmentHistory({
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        projectId: asg.projectId,
        assignmentId: asg.id,
        testStage: stage,
        action: `${stage} Test Retest Requested`,
        previousStatus: prevStatus,
        newStatus: 'Retest Required',
        performedByUserId: adminUser.id,
        performedByName: adminUser.fullName,
        performedByRole: adminUser.role,
        remarks: comment,
        twrDocumentId: linkedTwr?.id,
        twrFileName: linkedTwr?.originalFileName,
        twrRevisionNumber: linkedTwr?.revisionNumber,
      });

      this.notifyUser(
        asg.assignedToUserId,
        `${stage} Test: Retest Requested`,
        `Admin ${adminUser.fullName} requested a retest for ${asg.equipmentTag} (${asg.atpCode}). Remarks: ${comment}`,
        'retest',
        retestAssignment.id,
        comment,
        `nt-approval-${approval.id}`
      );
    } else if (data.decision === 'Reschedule') {
      if (asg.status === 'Returned for Correction') {
        throw new Error('Cannot reschedule a task that is currently "Returned for Correction". The technician must first rectify the issue, record compliance, and resubmit.');
      }
      if (['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed'].includes(asg.status)) {
        throw new Error('This task has already been officially approved as PASS and completed.');
      }

      asg.status = 'Rescheduled';
      if (data.newScheduledDate) {
        asg.scheduledDate = data.newScheduledDate;
      }
      if (data.newScheduledTime) {
        asg.scheduledTime = data.newScheduledTime;
      }
      asg.updatedAt = now;

      if (latestSub) {
        latestSub.approvalStatus = 'Rescheduled';
        latestSub.adminDecision = data.decision;
        latestSub.adminReviewerId = adminUser.id;
        latestSub.adminReviewerName = adminUser.fullName;
        latestSub.adminRemarks = data.remarks;
        latestSub.reviewedAt = now;
        firestoreService.saveTestSubmission(latestSub).catch(() => {});
      }

      this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);
      this.recordEquipmentHistory({
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        projectId: asg.projectId,
        assignmentId: asg.id,
        testStage: stage,
        action: `${stage} Test Rescheduled`,
        previousStatus: prevStatus,
        newStatus: 'Rescheduled',
        performedByUserId: adminUser.id,
        performedByName: adminUser.fullName,
        performedByRole: adminUser.role,
        remarks: `Rescheduled to ${asg.scheduledDate} ${asg.scheduledTime}. ${data.remarks || ''}`,
      });

      this.notifyUser(
        asg.assignedToUserId,
        `${stage} Test Rescheduled`,
        `${stage} Test for ${asg.equipmentTag} (${asg.atpCode}) has been rescheduled to ${asg.scheduledDate} at ${asg.scheduledTime}.`,
        'retest',
        asg.id,
        data.remarks,
        `nt-approval-${approval.id}`
      );
    } else if (data.decision === 'Return for Correction') {
      if (['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed'].includes(asg.status)) {
        throw new Error('This task has already been officially approved as PASS and completed. It cannot be returned for correction.');
      }

      const comment = data.remarks?.trim() || 'Evidence returned for correction and verification revisions.';
      asg.status = 'Returned for Correction';
      asg.updatedAt = now;
      asg.adminComment = comment;
      asg.adminFeedback = comment;
      asg.adminApprovalId = approval.id;
      asg.returnedAt = now;
      asg.complianceStatus = 'Pending';
      asg.compliedAt = undefined;
      asg.complianceNotes = undefined;

      if (cas) {
        cas.status = 'In Progress';
        firestoreService.saveCASActivity(cas).catch(() => {});
      }

      if (exec) {
        exec.status = 'Draft';
        exec.adminComment = comment;
        exec.adminFeedback = comment;
        exec.complianceStatus = 'Pending';
        exec.compliedAt = undefined;
        exec.complianceNotes = undefined;
        firestoreService.saveExecution(exec).catch((err) => console.error('[Firestore] Error saving exec on return:', err));
      }

      if (latestSub) {
        latestSub.approvalStatus = 'Returned for Correction';
        latestSub.adminDecision = data.decision;
        latestSub.adminReviewerId = adminUser.id;
        latestSub.adminReviewerName = adminUser.fullName;
        latestSub.adminRemarks = comment;
        latestSub.reviewedAt = now;
        firestoreService.saveTestSubmission(latestSub).catch(() => {});
      }

      if (linkedTwr) {
        linkedTwr.approvalStatus = 'Returned for Correction';
        linkedTwr.adminReviewerId = adminUser.id;
        linkedTwr.adminReviewerName = adminUser.fullName;
        linkedTwr.approvalDateTime = now;
        linkedTwr.remarks = comment;
        firestoreService.saveTWRDocument(linkedTwr).catch(() => {});
        this.syncLinkedProjectDocumentStatus(linkedTwr);
        realtimeHub.broadcast('twr:updated', { twr: linkedTwr });
      }

      this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);
      this.recordEquipmentHistory({
        equipmentId: asg.equipmentId,
        equipmentTag: asg.equipmentTag,
        projectId: asg.projectId,
        assignmentId: asg.id,
        testStage: stage,
        action: `${stage} Test Returned for Correction`,
        previousStatus: prevStatus,
        newStatus: 'Returned for Correction',
        performedByUserId: adminUser.id,
        performedByName: adminUser.fullName,
        performedByRole: adminUser.role,
        remarks: comment,
        twrDocumentId: linkedTwr?.id,
        twrFileName: linkedTwr?.originalFileName,
        twrRevisionNumber: linkedTwr?.revisionNumber,
      });

      this.notifyUser(
        asg.assignedToUserId,
        `${stage} Test Returned for Correction`,
        `Evidence for ${asg.equipmentTag} (${stage} Test) was returned for correction. Remarks: ${comment}`,
        'approval',
        asg.id,
        comment,
        `nt-approval-${approval.id}`
      );
    }

    if (!this.db.approvals.some((a) => a.id === approval.id)) {
      this.db.approvals.push(approval);
    }
    this.logAudit(
      adminUser,
      'APPROVE_DECISION',
      'AdminApproval',
      approval.id,
      `Decision (${stage}): ${data.decision} for ${asg.equipmentTag} (${asg.atpCode}). Remarks: ${data.remarks}`
    );

    this.persist();
    firestoreService.saveApproval(approval).catch((err) => console.error('[Firestore] Error saving approval:', err));
    this.syncAssignmentToFirestore(asg).catch(() => {});
    if (retestAssignment) {
      this.syncAssignmentToFirestore(retestAssignment).catch(() => {});
    }

    realtimeHub.broadcast('approval:decided', { approval, assignment: asg, retestAssignment });
    return { approval, assignment: asg, retestAssignment };
  }

  // ==========================================
  // Notifications Helper
  // ==========================================
  private notifyAdmin(title: string, message: string, type: NotificationItem['type'], assignmentId?: string) {
    const admins = this.db.users.filter((u) => u.role === 'admin' && u.active);
    const now = new Date().toISOString();
    for (const adm of admins) {
      const nt: NotificationItem = {
        id: `nt-${Date.now()}-${Math.floor(Math.random() * 100)}`,
        userId: adm.id,
        title,
        message,
        type,
        assignmentId,
        link: '/review',
        read: false,
        createdAt: now,
      };
      this.db.notifications.unshift(nt);
      firestoreService.saveNotification(nt).catch((err) => console.error('[Firestore] Error saving admin notification:', err));
    }
  }

  private notifyUser(
    userId: string,
    title: string,
    message: string,
    type: NotificationItem['type'],
    assignmentId?: string,
    comment?: string,
    customId?: string
  ) {
    const id = customId || `nt-${Date.now()}-${Math.floor(Math.random() * 100)}`;
    const nt: NotificationItem = {
      id,
      userId,
      title,
      message,
      type,
      link: '/tasks',
      assignmentId,
      comment,
      adminComment: comment,
      read: false,
      createdAt: new Date().toISOString(),
    };
    // Avoid duplicate notifications in memory
    const existingIdx = this.db.notifications.findIndex((n) => n.id === id);
    if (existingIdx !== -1) {
      this.db.notifications[existingIdx] = nt;
    } else {
      this.db.notifications.unshift(nt);
    }
    // Permanent persistence to Google Cloud Firestore
    firestoreService.saveNotification(nt).catch((err) => console.error('[Firestore] Error saving notification to Firestore:', err));
  }

  public getNotificationsForUser(userId: string): NotificationItem[] {
    return this.db.notifications.filter((n) => n.userId === userId).slice(0, 50);
  }

  public markNotificationAsRead(userId: string, notificationId: string): boolean {
    const item = this.db.notifications.find((n) => n.id === notificationId && n.userId === userId);
    if (item) {
      item.read = true;
      this.persist();
      return true;
    }
    return false;
  }

  public markAllNotificationsAsRead(userId: string): boolean {
    this.db.notifications.filter((n) => n.userId === userId).forEach((n) => (n.read = true));
    this.persist();
    return true;
  }

  public async deleteNotification(userId: string, notificationId: string): Promise<boolean> {
    const idx = this.db.notifications.findIndex(
      (n) => n.id === notificationId && (n.userId === userId || userId === 'usr-admin')
    );
    if (idx !== -1) {
      const n = this.db.notifications[idx];
      this.db.notifications.splice(idx, 1);
      this.persist();
      try {
        await firestoreService.deleteNotification(n.id);
      } catch (err) {
        console.error('[Firestore] Error deleting notification:', err);
      }
      return true;
    }
    return false;
  }

  // ==========================================
  // Queries & Project Management (Admin CRUD)
  // ==========================================
  public getProjects(): Project[] {
    return this.db.projects;
  }

  public createProject(
    adminUser: User,
    data: {
      name: string;
      code: string;
      description?: string;
      client?: string;
      location?: string;
      startDate?: string;
      targetCompletionDate?: string;
      leadCommissioningAgent?: string;
    }
  ): Project {
    const now = new Date().toISOString();
    const id = `prj-${Date.now()}`;
    const newProject: Project = {
      id,
      name: data.name.trim(),
      code: data.code.trim().toUpperCase(),
      description: data.description?.trim() || `${data.name.trim()} MEP Testing & Commissioning`,
      client: data.client?.trim() || 'Client',
      location: data.location?.trim() || 'Site Location',
      status: 'Active',
      archived: false,
      startDate: data.startDate || now.split('T')[0],
      targetCompletionDate: data.targetCompletionDate || '2026-12-31',
      leadCommissioningAgent: data.leadCommissioningAgent || adminUser.fullName,
      createdAt: now,
    };

    // Single building created for the project (single-building requirement)
    const singleBuilding: BuildingArea = {
      id: `bld-${Date.now()}`,
      projectId: newProject.id,
      name: `${newProject.name} Building`,
      code: `${newProject.code}-BLD`,
      floorCount: 1,
    };

    this.db.projects.push(newProject);
    this.db.buildings.push(singleBuilding);
    this.logAudit(adminUser, 'CREATE_PROJECT', 'Project', newProject.id, `Created project ${newProject.name} (${newProject.code})`);
    this.persist();
    firestoreService.saveProject(newProject).catch((err: any) => console.error('[Firestore] Error saving project:', err));
    firestoreService.saveBuilding(singleBuilding).catch((err: any) => console.error('[Firestore] Error saving building:', err));
    realtimeHub.broadcast('project:created', { project: newProject });
    return newProject;
  }

  public updateProject(
    adminUser: User,
    projectId: string,
    data: {
      name?: string;
      code?: string;
      description?: string;
      client?: string;
      location?: string;
      status?: 'Active' | 'On Hold' | 'Completed' | 'Archived';
      startDate?: string;
      targetCompletionDate?: string;
      leadCommissioningAgent?: string;
    }
  ): Project {
    const project = this.db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Project not found');

    if (data.name !== undefined) project.name = data.name.trim();
    if (data.code !== undefined) project.code = data.code.trim().toUpperCase();
    if (data.description !== undefined) project.description = data.description.trim();
    if (data.client !== undefined) project.client = data.client.trim();
    if (data.location !== undefined) project.location = data.location.trim();
    if (data.status !== undefined) project.status = data.status;
    if (data.startDate !== undefined) project.startDate = data.startDate;
    if (data.targetCompletionDate !== undefined) project.targetCompletionDate = data.targetCompletionDate;
    if (data.leadCommissioningAgent !== undefined) project.leadCommissioningAgent = data.leadCommissioningAgent;

    // Update single building name to match project
    if (data.name) {
      const bld = this.db.buildings.find((b) => b.projectId === projectId);
      if (bld) {
        bld.name = `${project.name} Building`;
        bld.code = `${project.code}-BLD`;
        firestoreService.saveBuilding(bld).catch((err: any) => console.error('[Firestore] Error updating building:', err));
      }
      this.db.assignments.filter((a) => a.projectId === projectId).forEach((a) => {
        a.projectName = project.name;
        if (bld) a.buildingName = bld.name;
        firestoreService.saveAssignment(a).catch((err: any) => console.error('[Firestore] Error updating assignment project:', err));
      });
      this.db.casActivities.filter((c) => c.projectId === projectId).forEach((c) => {
        if (bld) c.buildingName = bld.name;
      });
    }

    this.logAudit(adminUser, 'UPDATE_PROJECT', 'Project', project.id, `Updated project ${project.name} (${project.code})`);
    this.persist();
    firestoreService.saveProject(project).catch((err: any) => console.error('[Firestore] Error updating project:', err));
    realtimeHub.broadcast('project:updated', { project });
    return project;
  }

  public async deleteProject(adminUser: User, projectId: string): Promise<boolean> {
    const index = this.db.projects.findIndex((p) => p.id === projectId);
    if (index === -1) throw new Error('Project not found');
    const project = this.db.projects[index];

    const removedAsgIds = new Set(
      this.db.assignments.filter((a) => a.projectId === projectId).map((a) => a.id)
    );
    const removedEqIds = new Set(
      this.db.equipment.filter((e) => e.projectId === projectId).map((e) => e.id)
    );
    const removedExecIds = this.db.executions
      .filter((ex) => removedAsgIds.has(ex.assignmentId) || removedEqIds.has(ex.equipmentId))
      .map((ex) => ex.id);
    const removedApprIds = this.db.approvals
      .filter((ap) => removedAsgIds.has(ap.assignmentId) || removedEqIds.has(ap.equipmentId))
      .map((ap) => ap.id);
    const removedTwrs = (this.db.twrDocuments || []).filter((t) => t.projectId === projectId);
    const removedDocs = (this.db.projectDocuments || []).filter((d) => d.projectId === projectId);
    const removedDocIds = new Set(removedDocs.map((d) => d.id));
    const removedSubs = (this.db.testSubmissions || []).filter((s) => s.projectId === projectId);

    // Record durable tombstones for project and all child assignments/records
    this.addPendingId('pendingDeletedProjectIds', projectId);
    for (const asgId of removedAsgIds) {
      this.removePendingId('pendingUpsertAssignmentIds', asgId);
      this.addPendingId('pendingDeletedAssignmentIds', asgId);
    }
    for (const exId of removedExecIds) this.addPendingId('pendingDeletedExecutionIds', exId);
    for (const apId of removedApprIds) this.addPendingId('pendingDeletedApprovalIds', apId);
    for (const twr of removedTwrs) this.addPendingId('pendingDeletedTwrIds', twr.id);
    for (const docItem of removedDocs) this.addPendingId('pendingDeletedDocumentIds', docItem.id);
    for (const sub of removedSubs) this.addPendingId('pendingDeletedSubmissionIds', sub.id);

    // Remove project and all associated records
    this.db.projects.splice(index, 1);
    this.db.buildings = this.db.buildings.filter((b) => b.projectId !== projectId);
    this.db.equipment = this.db.equipment.filter((e) => e.projectId !== projectId);
    this.db.casActivities = this.db.casActivities.filter((c) => c.projectId !== projectId);
    this.db.assignments = this.db.assignments.filter((a) => a.projectId !== projectId);
    this.db.executions = this.db.executions.filter(
      (ex) => !removedAsgIds.has(ex.assignmentId) && !removedEqIds.has(ex.equipmentId)
    );
    this.db.approvals = this.db.approvals.filter(
      (ap) => !removedAsgIds.has(ap.assignmentId) && !removedEqIds.has(ap.equipmentId)
    );
    this.db.twrDocuments = (this.db.twrDocuments || []).filter((t) => t.projectId !== projectId);
    this.db.projectDocuments = (this.db.projectDocuments || []).filter((d) => d.projectId !== projectId);
    this.db.documentRevisions = (this.db.documentRevisions || []).filter(
      (r) => !removedDocIds.has(r.documentId) && !removedDocIds.has(r.documentGroupId)
    );
    this.db.driveFolders = (this.db.driveFolders || []).filter((f) => f.projectId !== projectId);
    this.db.testSubmissions = (this.db.testSubmissions || []).filter((s) => s.projectId !== projectId);
    this.db.equipmentHistory = (this.db.equipmentHistory || []).filter((h) => h.projectId !== projectId);

    this.logAudit(adminUser, 'DELETE_PROJECT', 'Project', projectId, `Deleted project ${project.name} (${project.code})`);
    this.persistLocalOnly();

    if (await firestoreService.deleteProject(projectId)) {
      this.removePendingId('pendingDeletedProjectIds', projectId);
    }
    for (const asgId of removedAsgIds) {
      if (await firestoreService.deleteAssignment(asgId)) {
        this.removePendingId('pendingDeletedAssignmentIds', asgId);
      }
    }
    for (const exId of removedExecIds) {
      if (await firestoreService.deleteExecution(exId)) {
        this.removePendingId('pendingDeletedExecutionIds', exId);
      }
    }
    for (const apId of removedApprIds) {
      if (await firestoreService.deleteApproval(apId)) {
        this.removePendingId('pendingDeletedApprovalIds', apId);
      }
    }
    for (const twr of removedTwrs) {
      if (await firestoreService.deleteTWRDocument(twr.id)) {
        this.removePendingId('pendingDeletedTwrIds', twr.id);
      }
      await twrStorageService.deleteTWRBinary(twr.id).catch(() => {});
    }
    for (const docItem of removedDocs) {
      if (await firestoreService.deleteProjectDocument(docItem.id)) {
        this.removePendingId('pendingDeletedDocumentIds', docItem.id);
      }
      await twrStorageService.deleteTWRBinary(docItem.twrDocumentId || docItem.id).catch(() => {});
    }
    for (const sub of removedSubs) {
      if (await firestoreService.deleteTestSubmission(sub.id)) {
        this.removePendingId('pendingDeletedSubmissionIds', sub.id);
      }
    }
    this.persistLocalOnly();
    firestoreService.saveEquipmentChunks(this.db.equipment).catch(() => {});
    firestoreService.saveCASChunks(this.db.casActivities).catch(() => {});
    realtimeHub.broadcast('project:deleted', { projectId });
    return true;
  }

  public getBuildings(projectId?: string): BuildingArea[] {
    if (projectId) return this.db.buildings.filter((b) => b.projectId === projectId);
    return this.db.buildings;
  }

  public getEquipment(query?: { projectId?: string; discipline?: string; search?: string }): EquipmentItem[] {
    const seen = new Map<string, EquipmentItem>();
    const uniqueList: EquipmentItem[] = [];
    for (const eq of this.db.equipment) {
      const key = `${eq.projectId || ''}::${(eq.tag || '').trim().toUpperCase()}`;
      if (!seen.has(key)) {
        seen.set(key, eq);
        uniqueList.push(eq);
      } else {
        const existing = seen.get(key)!;
        if (eq.atpPhases && eq.atpPhases.length > 0) {
          existing.atpPhases = Array.from(new Set([...(existing.atpPhases || []), ...eq.atpPhases]));
        }
        if (eq.atpStatusMap) {
          existing.atpStatusMap = { ...(existing.atpStatusMap || {}), ...eq.atpStatusMap };
        }
      }
    }

    let list = uniqueList;
    if (query?.projectId && query.projectId !== 'All') {
      list = list.filter((e) => e.projectId === query.projectId);
    }
    if (query?.discipline && query.discipline !== 'All') {
      list = list.filter((e) => e.discipline === query.discipline);
    }
    if (query?.search) {
      const s = query.search.toLowerCase();
      list = list.filter((e) => e.tag.toLowerCase().includes(s) || e.name.toLowerCase().includes(s));
    }

    const projectsMap = new Map(this.db.projects.map((p) => [p.id, p.name]));

    return list.map((eq) => {
      const eqTag = (eq.tag || '').trim().toUpperCase();
      const eqAssignments = this.db.assignments.filter(
        (a) =>
          (!eq.projectId || !a.projectId || a.projectId === eq.projectId) &&
          (a.equipmentId === eq.id || (a.equipmentTag || '').trim().toUpperCase() === eqTag) &&
          a.status !== 'Cancelled'
      );
      const phases = eq.atpPhases && eq.atpPhases.length > 0 ? eq.atpPhases : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];

      const atpStatusMap: Record<string, 'Passed' | 'Failed' | 'Testing' | 'Assigned' | 'Planned'> = {};
      let passedCount = 0;

      for (const p of phases) {
        const asgForPhase = eqAssignments.filter((a) => a.atpCode === p);
        const hasPassed = asgForPhase.some((a) =>
          ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed', 'Completed'].includes(a.status)
        );

        const hasFailed = asgForPhase.some((a) =>
          ['Failed', 'Returned for Correction', 'Approve–Fail'].includes(a.status)
        );

        const hasTesting = asgForPhase.some((a) =>
          ['In Progress', 'Submitted for Review', 'Testing'].includes(a.status)
        );

        const hasAssigned = asgForPhase.some((a) =>
          ['Assigned', 'Accepted'].includes(a.status)
        );

        if (hasPassed) {
          atpStatusMap[p] = 'Passed';
          passedCount++;
        } else if (hasFailed) {
          atpStatusMap[p] = 'Failed';
        } else if (hasTesting) {
          atpStatusMap[p] = 'Testing';
        } else if (hasAssigned) {
          atpStatusMap[p] = 'Assigned';
        } else {
          atpStatusMap[p] = 'Planned';
        }
      }

      const totalPhases = phases.length;
      const progressPercent = totalPhases > 0 ? Math.round((passedCount / totalPhases) * 100) : 0;

      const twoStage = this.computeEquipmentTwoStageStatus(eq);

      let currentStatus: 'Planned' | 'Assigned' | 'Testing' | 'Passed' | 'Failed' = 'Planned';
      if (twoStage.overallCommissioningStatus === 'Fully Passed & Closed') {
        currentStatus = 'Passed';
      } else if (twoStage.overallCommissioningStatus === 'Failed' || Object.values(atpStatusMap).includes('Failed')) {
        currentStatus = 'Failed';
      } else if (
        twoStage.overallCommissioningStatus === 'Ready for Inspection — Consultant' ||
        twoStage.overallCommissioningStatus === 'Consultant Testing' ||
        Object.values(atpStatusMap).includes('Testing') ||
        passedCount > 0
      ) {
        currentStatus = 'Testing';
      } else if (Object.values(atpStatusMap).includes('Assigned')) {
        currentStatus = 'Assigned';
      } else {
        currentStatus = 'Planned';
      }

      return {
        ...eq,
        projectName: eq.projectName || projectsMap.get(eq.projectId) || 'Project',
        atpPhases: phases,
        atpStatusMap,
        passedPhases: passedCount,
        totalPhases,
        progressPercent,
        status: currentStatus,
        internalTestStatus: twoStage.internalTestStatus,
        consultantTestStatus: twoStage.consultantTestStatus,
        overallCommissioningStatus: twoStage.overallCommissioningStatus,
        latestTwrDocumentId: twoStage.latestTwrDocumentId,
        latestTwrFileName: twoStage.latestTwrFileName,
        latestTwrRevision: twoStage.latestTwrRevision,
        atpStageWorkflowMap: twoStage.atpStageWorkflowMap,
      };
    });
  }

  public getEquipmentById(equipmentId: string): {
    equipment: EquipmentItem;
    cas: CASActivity[];
    assignments: TaskAssignment[];
    twrDocuments: TWRDocument[];
    testSubmissions: TestSubmissionRevision[];
    history: EquipmentHistoryEntry[];
  } | null {
    const enrichedList = this.getEquipment();
    const eq = enrichedList.find((e) => e.id === equipmentId) || this.db.equipment.find((e) => e.id === equipmentId);
    if (!eq) return null;
    const cas = this.db.casActivities.filter(
      (c) =>
        (!eq.projectId || !c.projectId || c.projectId === eq.projectId) &&
        (c.equipmentId === eq.id || tagsMatch(c.equipmentTag, eq.tag))
    );
    const assignments = this.db.assignments
      .filter(
        (a) =>
          (!eq.projectId || !a.projectId || a.projectId === eq.projectId) &&
          (a.equipmentId === eq.id || tagsMatch(a.equipmentTag, eq.tag))
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const twrDocuments = (this.db.twrDocuments || [])
      .filter(
        (t) =>
          (!eq.projectId || !t.projectId || t.projectId === eq.projectId) &&
          (t.equipmentId === eq.id || tagsMatch(t.equipmentTag, eq.tag))
      )
      .sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0));
    const testSubmissions = (this.db.testSubmissions || [])
      .filter(
        (s) =>
          (!eq.projectId || !s.projectId || s.projectId === eq.projectId) &&
          (s.equipmentId === eq.id || tagsMatch(s.equipmentTag, eq.tag))
      )
      .sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
    const history = this.getEquipmentHistory(eq.id, eq.tag, eq.projectId);
    return { equipment: eq, cas, assignments, twrDocuments, testSubmissions, history };
  }

  public getCASActivities(query?: {
    projectId?: string;
    discipline?: string;
    atpCode?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): { items: CASActivity[]; total: number } {
    const targetProj = query?.projectId && query.projectId !== 'All' ? query.projectId : (this.db.projects[0]?.id || 'prj-01');
    let list = this.db.casActivities.filter((c) => c.projectId === targetProj);
    if (query?.discipline && query.discipline !== 'All') {
      list = list.filter((c) => c.discipline === query.discipline);
    }
    if (query?.atpCode && query.atpCode !== 'All') {
      list = list.filter((c) => c.atpCode === query.atpCode);
    }
    if (query?.search) {
      const s = query.search.toLowerCase();
      list = list.filter((c) =>
        (c.activityNumber && c.activityNumber.toLowerCase().includes(s)) ||
        c.equipmentTag.toLowerCase().includes(s) ||
        c.equipmentName.toLowerCase().includes(s) ||
        (c.description && c.description.toLowerCase().includes(s))
      );
    }
    // Strict numerical sorting for CAS Master Schedule
    list.sort((a, b) => {
      const numA = parseCASNumber(a.activityNumber);
      const numB = parseCASNumber(b.activityNumber);
      if (numA !== numB) return numA - numB;
      return (a.activityNumber || '').localeCompare(b.activityNumber || '');
    });
    const total = list.length;
    const offset = query?.offset || 0;
    const limit = query?.limit || 100;
    return { items: list.slice(offset, offset + limit), total };
  }

  public getAssignments(user: User, filters?: { status?: string; discipline?: string; projectId?: string }): TaskAssignment[] {
    let list = [...this.db.assignments];

    if (filters?.projectId !== 'All') {
      const targetProj = filters?.projectId || user.primaryProjectId || this.db.projects[0]?.id;
      if (targetProj) {
        list = list.filter((a) => a.projectId === targetProj);
      }
    }

    // Team members see ONLY their own assigned work
    if (user.role !== 'admin') {
      list = list.filter((a) => a.assignedToUserId === user.id);
    }

    if (filters?.status && filters.status !== 'All') {
      list = list.filter((a) => a.status === filters.status);
    }
    if (filters?.discipline && filters.discipline !== 'All') {
      list = list.filter((a) => a.discipline === filters.discipline);
    }

    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getExecutions(user: User): TestExecution[] {
    if (user.role === 'admin') return [...this.db.executions];
    const allowedAsgIds = new Set(
      this.db.assignments.filter((a) => a.assignedToUserId === user.id).map((a) => a.id)
    );
    return this.db.executions.filter((e) => allowedAsgIds.has(e.assignmentId));
  }

  public getApprovals(user: User): AdminApproval[] {
    if (user.role === 'admin') return [...this.db.approvals];
    const allowedAsgIds = new Set(
      this.db.assignments.filter((a) => a.assignedToUserId === user.id).map((a) => a.id)
    );
    return this.db.approvals.filter(
      (ap) => allowedAsgIds.has(ap.assignmentId) || (ap.retestAssignmentId && allowedAsgIds.has(ap.retestAssignmentId))
    );
  }

  public getAssignmentById(id: string): {
    assignment: TaskAssignment;
    execution?: TestExecution;
    checklist?: Checklist;
    approval?: AdminApproval;
    twrDocuments: TWRDocument[];
    submissionRevisions: TestSubmissionRevision[];
    equipmentHistory: EquipmentHistoryEntry[];
  } | null {
    const asg = this.db.assignments.find((a) => a.id === id);
    if (!asg) return null;
    const exec = this.db.executions.find((e) => e.assignmentId === id);
    let chk = this.db.checklists.find((c) => c.id === asg.checklistId);
    if (!chk) {
      chk = this.db.checklists.find((c) => c.atpCode === asg.atpCode && c.discipline === asg.discipline) ||
            this.db.checklists.find((c) => c.atpCode === asg.atpCode) ||
            this.db.checklists[0];
    }
    const app = this.db.approvals
      .filter((a) => a.assignmentId === id || a.retestAssignmentId === id)
      .sort((a, b) => new Date(b.approvedAt).getTime() - new Date(a.approvedAt).getTime())[0];

    // Ensure adminComment on assignment matches approval remarks if not already set
    if (app && (!asg.adminComment || asg.adminComment.trim() === '')) {
      const comment = app.remarks || app.failureReason || '';
      if (comment) {
        asg.adminComment = comment;
        asg.adminFeedback = comment;
        asg.adminApprovalId = app.id;
      }
    }

    const twrDocuments = (this.db.twrDocuments || [])
      .filter(
        (t) =>
          t.assignmentId === id ||
          (asg.testStage === 'Consultant' &&
            t.projectId === asg.projectId &&
            (t.equipmentId === asg.equipmentId || tagsMatch(t.equipmentTag, asg.equipmentTag)) &&
            (!t.atpCode || t.atpCode === asg.atpCode) &&
            (!asg.atpSubType || !t.atpSubType || t.atpSubType === asg.atpSubType))
      )
      .sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0));

    const submissionRevisions = (this.db.testSubmissions || [])
      .filter((s) => s.assignmentId === id)
      .sort((a, b) => b.revisionNumber - a.revisionNumber);

    const equipmentHistory = this.getEquipmentHistory(asg.equipmentId, asg.equipmentTag, asg.projectId);

    return {
      assignment: asg,
      execution: exec,
      checklist: chk,
      approval: app,
      twrDocuments,
      submissionRevisions,
      equipmentHistory,
    };
  }

  // ==========================================
  // TWR Cloud Document Upload, Revisions & Equipment Audit History
  // ==========================================
  public recordEquipmentHistory(entry: Omit<EquipmentHistoryEntry, 'id' | 'timestamp'>): EquipmentHistoryEntry {
    const fullEntry: EquipmentHistoryEntry = {
      ...entry,
      id: `hist-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      timestamp: new Date().toISOString(),
    };
    if (!this.db.equipmentHistory) this.db.equipmentHistory = [];
    this.db.equipmentHistory.unshift(fullEntry);
    this.persistLocalOnly();
    firestoreService.saveEquipmentHistory(fullEntry).catch((err) => console.error('[Firestore] Error saving equipment history:', err));
    realtimeHub.broadcast('history:updated', { entry: fullEntry, equipmentId: fullEntry.equipmentId });
    return fullEntry;
  }

  public getEquipmentHistory(equipmentId: string, equipmentTag?: string, projectId?: string): EquipmentHistoryEntry[] {
    return (this.db.equipmentHistory || [])
      .filter(
        (h) =>
          (!projectId || !h.projectId || h.projectId === projectId) &&
          (h.equipmentId === equipmentId || (equipmentTag && tagsMatch(h.equipmentTag, equipmentTag)))
      )
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  public getTestSubmissions(filters?: { projectId?: string; equipmentId?: string; assignmentId?: string; testStage?: TestStage }): TestSubmissionRevision[] {
    let list = [...(this.db.testSubmissions || [])];
    if (filters?.projectId && filters.projectId !== 'All') {
      list = list.filter((s) => s.projectId === filters.projectId);
    }
    if (filters?.equipmentId) {
      list = list.filter((s) => s.equipmentId === filters.equipmentId);
    }
    if (filters?.assignmentId) {
      list = list.filter((s) => s.assignmentId === filters.assignmentId);
    }
    if (filters?.testStage) {
      list = list.filter((s) => s.testStage === filters.testStage);
    }
    return list.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  }

  private syncLinkedProjectDocumentStatus(twr: TWRDocument) {
    if (!this.db.projectDocuments) return;
    const linked = this.db.projectDocuments.find((d) => d.twrDocumentId === twr.id);
    if (linked) {
      linked.approvalStatus = twr.approvalStatus;
      linked.updatedAt = new Date().toISOString();
      firestoreService.saveProjectDocument(linked).catch(() => {});
      realtimeHub.broadcast('document:updated', { document: linked });
    }
  }

  public getTWRDocuments(filters?: {
    projectId?: string;
    equipmentName?: string;
    equipmentTag?: string;
    approvalStatus?: string;
    search?: string;
    latestOnly?: boolean;
  }): TWRDocument[] {
    let list = [...(this.db.twrDocuments || [])];
    if (filters?.projectId && filters.projectId !== 'All') {
      list = list.filter((t) => t.projectId === filters.projectId);
    }
    if (filters?.equipmentName && filters.equipmentName !== 'All') {
      const q = filters.equipmentName.toLowerCase();
      list = list.filter((t) => (t.equipmentName || '').toLowerCase().includes(q));
    }
    if (filters?.equipmentTag && filters.equipmentTag !== 'All') {
      const q = filters.equipmentTag.toLowerCase();
      list = list.filter((t) => (t.equipmentTag || '').toLowerCase().includes(q));
    }
    if (filters?.approvalStatus && filters.approvalStatus !== 'All') {
      list = list.filter((t) => t.approvalStatus === filters.approvalStatus);
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (t) =>
          (t.originalFileName || '').toLowerCase().includes(q) ||
          (t.equipmentTag || '').toLowerCase().includes(q) ||
          (t.equipmentName || '').toLowerCase().includes(q) ||
          (t.twrReferenceNumber || '').toLowerCase().includes(q) ||
          (t.atpCode || '').toLowerCase().includes(q) ||
          (t.uploadedByName || '').toLowerCase().includes(q)
      );
    }
    if (filters?.latestOnly) {
      list = list.filter((t) => t.isLatestRevision !== false);
    }
    return list.sort((a, b) => {
      const timeDiff = new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime();
      if (timeDiff !== 0) return timeDiff;
      return (b.revisionNumber || 0) - (a.revisionNumber || 0);
    });
  }

  public getTWRDocumentById(twrId: string): TWRDocument | null {
    return (this.db.twrDocuments || []).find((t) => t.id === twrId) || null;
  }

  private getAllowedProjectIdsForUser(user: User): Set<string> | null {
    if (user.role === 'admin') return null;
    const allowed = new Set(
      [user.primaryProjectId, ...(user.projectIds || [])].filter((id): id is string => Boolean(id))
    );
    return allowed.size > 0 ? allowed : null;
  }

  private validateUploadedFile(originalFileName: string, contentBase64: string, maxMb: number): { buffer: Buffer; safeExt: string } {
    const rawBase64 = (contentBase64 || '').replace(/^data:[^;]+;base64,/, '');
    if (!rawBase64) {
      throw new Error('Empty document file payload.');
    }
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length === 0) {
      throw new Error('Invalid or empty document binary.');
    }
    const maxBytes = Math.max(5, Math.min(100, maxMb || 25)) * 1024 * 1024;
    if (buffer.length > maxBytes) {
      throw new Error(`Document exceeds maximum allowed size of ${maxMb || 25} MB.`);
    }
    const allowedExt = /\.(pdf|doc|docx|xls|xlsx|xlsm|ppt|pptx|png|jpg|jpeg|webp|csv|txt)$/i;
    const match = (originalFileName || '').match(allowedExt);
    if (!match) {
      throw new Error(
        'Unsupported document format. Allowed: PDF, DOC, DOCX, XLS, XLSX, XLSM, PPT, PPTX, PNG, JPG, JPEG, WEBP, CSV, TXT.'
      );
    }
    return { buffer, safeExt: match[1].toLowerCase() };
  }

  public async uploadTWRDocument(
    user: User,
    payload: {
      assignmentId: string;
      originalFileName: string;
      fileType: string;
      contentBase64: string;
      remarks?: string;
      twrReferenceNumber?: string;
      documentDate?: string;
      replacesTwrId?: string;
    },
    explicitDriveToken?: string
  ): Promise<TWRDocument> {
    const asg = this.db.assignments.find((a) => a.id === payload.assignmentId);
    if (!asg) throw new Error('Consultant Test assignment not found.');

    if (user.role !== 'admin' && asg.assignedToUserId !== user.id) {
      throw new Error('Unauthorized to upload TWR for this assignment.');
    }

    if ((asg.testStage || 'Internal') !== 'Consultant') {
      throw new Error('TWR — Consultant Test documents can only be uploaded for Consultant Test assignments.');
    }

    const { stageState } = this.getATPStageUnlockStatus(
      asg.projectId,
      asg.equipmentId || asg.equipmentTag,
      asg.atpCode,
      asg.atpSubType || null,
      asg.equipmentTag
    );
    const stageLabel = formatATPStageLabel(asg.atpCode, asg.atpSubType);
    if (!stageState || !stageState.consultantUnlocked) {
      throw new Error(
        stageState?.consultantUnlockReason ||
          `Internal Test for ${stageLabel} must be Admin Approved as PASS before uploading a Consultant Test TWR.`
      );
    }

    const settings = this.getSystemSettings();
    const storageConfig = settings.storageConfig || DEFAULT_STORAGE_CONFIG;
    const { buffer, safeExt } = this.validateUploadedFile(
      payload.originalFileName,
      payload.contentBase64,
      storageConfig.maxUploadSizeMb
    );

    if (!this.db.twrDocuments) this.db.twrDocuments = [];
    if (!this.db.projectDocuments) this.db.projectDocuments = [];
    if (!this.db.documentRevisions) this.db.documentRevisions = [];

    const previousForStage = this.db.twrDocuments.filter(
      (t) =>
        t.projectId === asg.projectId &&
        (t.equipmentId === asg.equipmentId || tagsMatch(t.equipmentTag, asg.equipmentTag)) &&
        (!t.atpCode || t.atpCode === asg.atpCode) &&
        (!asg.atpSubType || !t.atpSubType || t.atpSubType === asg.atpSubType)
    );
    const maxRev = previousForStage.reduce((acc, cur) => Math.max(acc, cur.revisionNumber || 0), 0);
    const revisionNumber = maxRev + 1;
    const previousLatest =
      (payload.replacesTwrId && this.db.twrDocuments.find((t) => t.id === payload.replacesTwrId)) ||
      previousForStage.find((t) => t.isLatestRevision);

    const project = this.db.projects.find((p) => p.id === asg.projectId);
    const cas = this.db.casActivities.find((c) => c.id === asg.casActivityId);
    const twrId = `twr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const twrRef =
      payload.twrReferenceNumber?.trim() ||
      previousLatest?.twrReferenceNumber ||
      cas?.activityNumber ||
      `TWR-${asg.equipmentTag}-${asg.atpCode}`;
    const atpRef = asg.atpSubType ? `${asg.atpCode}-${asg.atpSubType}` : asg.atpCode;
    const atpName = cas?.phaseName || asg.checklistTitle || stageLabel;
    const documentDate = payload.documentDate || new Date().toISOString().split('T')[0];

    const compResult = await processFileWithSmartCompression({
      buffer,
      originalFileName: payload.originalFileName,
      mimeType: payload.fileType || 'application/pdf',
      config: storageConfig,
    });

    const { safeFileName } = buildLogicalTWRFilePath({
      projectName: asg.projectName,
      equipmentName: asg.equipmentName,
      equipmentTag: asg.equipmentTag,
      revisionNumber,
      originalFileName: payload.originalFileName,
    });

    const driveSegments = buildDriveFolderSegments({
      rootFolderName: storageConfig.googleDriveRootFolderName,
      projectCode: project?.code,
      projectName: project?.name || asg.projectName,
      sectionType: 'twr',
      technicianName: asg.assignedToName || user.fullName,
      testStage: 'Consultant',
      equipmentName: asg.equipmentName,
      equipmentTag: asg.equipmentTag,
      twrReferenceNumber: twrRef,
      atpName,
      atpReference: atpRef,
    });

    const storageResult = await twrStorageService.uploadDocumentBinary({
      docId: twrId,
      projectId: asg.projectId,
      segments: driveSegments,
      originalFileName: safeFileName,
      mimeType: compResult.mimeType,
      buffer: compResult.buffer,
      description: `TWR ${twrRef} Rev ${revisionNumber} for ${asg.equipmentTag} (${stageLabel})`,
      explicitDriveToken,
      storageConfig,
      legacyDir: true,
    });

    for (const prev of previousForStage) {
      if (prev.isLatestRevision) {
        prev.isLatestRevision = false;
        prev.supersededById = twrId;
        firestoreService.saveTWRDocument(prev).catch(() => {});
      }
    }

    const internalExec = this.db.executions.find(
      (e) =>
        e.equipmentId === asg.equipmentId &&
        (e.assignmentId === asg.linkedInternalAssignmentId ||
          e.assignmentId === stageState.internalAssignmentId)
    );
    const consultantExec = this.db.executions.find((e) => e.assignmentId === asg.id);

    const now = new Date().toISOString();
    const twrDoc: TWRDocument = {
      id: twrId,
      projectId: asg.projectId,
      projectCode: project?.code,
      projectName: project?.name || asg.projectName,
      buildingName: asg.buildingName,
      discipline: asg.discipline,
      system: asg.system,
      equipmentId: asg.equipmentId,
      equipmentName: asg.equipmentName,
      equipmentTag: asg.equipmentTag,
      atpCode: asg.atpCode,
      atpSubType: asg.atpSubType || null,
      atpName,
      atpReference: atpRef,
      twrReferenceNumber: twrRef,
      documentDate,
      testType: 'Consultant Test',
      assignmentId: asg.id,
      internalTestRecordId: internalExec?.id || asg.linkedInternalAssignmentId || stageState.internalAssignmentId,
      consultantTestRecordId: consultantExec?.id,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedAt: now,
      originalFileName: safeFileName,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      storageBackend: storageResult.storageBackend,
      fileType: compResult.mimeType,
      fileSizeBytes: compResult.storedFileSize,
      originalFileSize: compResult.originalFileSize,
      storedFileSize: compResult.storedFileSize,
      compressionApplied: compResult.compressionApplied,
      compressionType: compResult.compressionType,
      compressionRatio: compResult.compressionRatio,
      compressionStatus: compResult.compressionStatus,
      checksumSha256: compResult.checksumSha256,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      googleDriveAccountEmail: storageResult.googleDriveAccountEmail || storageConfig.googleDriveAccountEmail,
      driveSyncPending: storageResult.driveSyncPending,
      revisionNumber,
      isLatestRevision: true,
      replacesDocumentId: previousLatest?.id,
      approvalStatus: 'Uploaded — Pending Submission',
      remarks: payload.remarks,
    };

    // Mirror to unified ProjectDocument & Revision History
    const docId = `doc-${twrId}`;
    const docGroupId = `grp-twr-${asg.projectId}-${asg.equipmentId || canonicalTag(asg.equipmentTag)}-${asg.atpCode}-${asg.atpSubType || 'std'}`;

    for (const prevDoc of this.db.projectDocuments) {
      if (prevDoc.sectionType === 'twr' && previousForStage.some((p) => p.id === prevDoc.twrDocumentId) && prevDoc.isLatestRevision) {
        prevDoc.isLatestRevision = false;
        prevDoc.supersededById = docId;
        prevDoc.updatedAt = now;
        firestoreService.saveProjectDocument(prevDoc).catch(() => {});
      }
    }
    for (const prevRev of this.db.documentRevisions) {
      if (prevRev.documentGroupId === docGroupId && prevRev.isCurrentLatest) {
        prevRev.isCurrentLatest = false;
        firestoreService.saveDocumentRevision(prevRev).catch(() => {});
      }
    }

    const mirroredDoc: ProjectDocument = {
      id: docId,
      sectionType: 'twr',
      category: 'TWR Document',
      projectId: twrDoc.projectId,
      projectCode: twrDoc.projectCode,
      projectName: twrDoc.projectName,
      discipline: twrDoc.discipline,
      equipmentId: twrDoc.equipmentId,
      equipmentName: twrDoc.equipmentName,
      equipmentTag: twrDoc.equipmentTag,
      atpCode: twrDoc.atpCode,
      atpSubType: twrDoc.atpSubType,
      atpName,
      atpReference: atpRef,
      testStage: 'Consultant',
      assignmentId: asg.id,
      twrDocumentId: twrDoc.id,
      twrReferenceNumber: twrRef,
      documentDate,
      originalFileName: twrDoc.originalFileName,
      fileType: compResult.mimeType,
      fileExtension: safeExt,
      originalFileSize: compResult.originalFileSize,
      storedFileSize: compResult.storedFileSize,
      compressionApplied: compResult.compressionApplied,
      compressionType: compResult.compressionType,
      compressionRatio: compResult.compressionRatio,
      compressionStatus: compResult.compressionStatus,
      checksumSha256: compResult.checksumSha256,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      googleDriveAccountEmail: twrDoc.googleDriveAccountEmail,
      driveSyncPending: storageResult.driveSyncPending,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByRole: user.role,
      uploadedAt: now,
      updatedAt: now,
      revisionNumber,
      isLatestRevision: true,
      replacesDocumentId: previousLatest ? `doc-${previousLatest.id}` : undefined,
      approvalStatus: twrDoc.approvalStatus,
      remarks: payload.remarks,
    };

    const revRecord: DocumentRevisionRecord = {
      id: `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      documentGroupId: docGroupId,
      documentId: docId,
      revisionNumber,
      originalFileName: twrDoc.originalFileName,
      fileType: compResult.mimeType,
      originalFileSize: compResult.originalFileSize,
      storedFileSize: compResult.storedFileSize,
      compressionApplied: compResult.compressionApplied,
      compressionType: compResult.compressionType,
      compressionRatio: compResult.compressionRatio,
      compressionStatus: compResult.compressionStatus,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedAt: now,
      changeReason: payload.replacesTwrId ? `Replaced TWR Rev ${(previousLatest?.revisionNumber || revisionNumber - 1)}` : payload.remarks || 'Initial TWR Upload',
      isCurrentLatest: true,
    };

    this.db.twrDocuments.unshift(twrDoc);
    this.db.projectDocuments.unshift(mirroredDoc);
    this.db.documentRevisions.unshift(revRecord);
    asg.latestTwrDocumentId = twrDoc.id;
    asg.updatedAt = now;
    if (consultantExec) {
      consultantExec.twrDocumentId = twrDoc.id;
      firestoreService.saveExecution(consultantExec).catch(() => {});
    }

    this.recomputeEquipmentStatus(asg.equipmentId || asg.equipmentTag, asg.projectId);
    this.recordEquipmentHistory({
      equipmentId: asg.equipmentId,
      equipmentTag: asg.equipmentTag,
      projectId: asg.projectId,
      assignmentId: asg.id,
      testStage: 'Consultant',
      action: `TWR Document Uploaded (Rev ${revisionNumber})`,
      previousStatus: asg.status,
      newStatus: asg.status,
      performedByUserId: user.id,
      performedByName: user.fullName,
      performedByRole: user.role,
      remarks: `Uploaded ${safeFileName} (${(compResult.storedFileSize / 1024).toFixed(1)} KB, ${compResult.compressionType}) to ${storageResult.logicalFolderPath}`,
      twrDocumentId: twrDoc.id,
      twrFileName: twrDoc.originalFileName,
      twrRevisionNumber: revisionNumber,
      attachmentCount: 1,
    });

    this.logAudit(
      user,
      'UPLOAD_TWR',
      'TWRDocument',
      twrDoc.id,
      `Uploaded TWR Rev ${revisionNumber} (${safeFileName}, Ref: ${twrRef}) for ${asg.equipmentTag} -> ${storageResult.logicalFolderPath}`
    );

    this.persist();
    await firestoreService.saveTWRDocument(twrDoc);
    await firestoreService.saveProjectDocument(mirroredDoc);
    await firestoreService.saveDocumentRevision(revRecord);
    await this.syncAssignmentToFirestore(asg);

    realtimeHub.broadcast('twr:uploaded', { twr: twrDoc, assignment: asg });
    realtimeHub.broadcast('document:created', { document: mirroredDoc, revision: revRecord });
    return twrDoc;
  }

  public async replaceTWRDocument(
    user: User,
    twrId: string,
    payload: {
      originalFileName: string;
      fileType: string;
      contentBase64: string;
      remarks?: string;
      twrReferenceNumber?: string;
      documentDate?: string;
    },
    explicitDriveToken?: string
  ): Promise<TWRDocument> {
    const existingTwr = this.getTWRDocumentById(twrId);
    if (!existingTwr) throw new Error('TWR document not found.');
    if (user.role !== 'admin' && existingTwr.uploadedByUserId !== user.id) {
      const asg = this.db.assignments.find((a) => a.id === existingTwr.assignmentId);
      if (!asg || asg.assignedToUserId !== user.id) {
        throw new Error('Unauthorized to replace this TWR document.');
      }
    }
    return this.uploadTWRDocument(
      user,
      {
        assignmentId: existingTwr.assignmentId,
        originalFileName: payload.originalFileName,
        fileType: payload.fileType,
        contentBase64: payload.contentBase64,
        remarks: payload.remarks || `Replacement for Rev ${existingTwr.revisionNumber} (${existingTwr.originalFileName})`,
        twrReferenceNumber: payload.twrReferenceNumber || existingTwr.twrReferenceNumber,
        documentDate: payload.documentDate || existingTwr.documentDate,
        replacesTwrId: existingTwr.id,
      },
      explicitDriveToken
    );
  }

  // ==========================================
  // Unified Google Drive Document Center, Smart Compression & Revision Management
  // ==========================================
  public getProjectDocuments(
    user: User,
    filters?: {
      sectionType?: DocumentSectionType | 'All';
      category?: string;
      projectId?: string;
      discipline?: string;
      atpCode?: string;
      testStage?: string;
      equipmentTag?: string;
      uploadedBy?: string;
      search?: string;
      latestOnly?: boolean;
    }
  ): ProjectDocument[] {
    let list = [...(this.db.projectDocuments || [])].filter((d) => !d.deleted);

    const allowedProjects = this.getAllowedProjectIdsForUser(user);
    if (allowedProjects) {
      list = list.filter((d) => allowedProjects.has(d.projectId));
    }

    if (filters?.sectionType && filters.sectionType !== 'All') {
      list = list.filter((d) => d.sectionType === filters.sectionType);
    }
    if (filters?.category && filters.category !== 'All') {
      list = list.filter((d) => d.category === filters.category);
    }
    if (filters?.projectId && filters.projectId !== 'All') {
      list = list.filter((d) => d.projectId === filters.projectId);
    }
    if (filters?.discipline && filters.discipline !== 'All') {
      list = list.filter((d) => (d.discipline || '').toLowerCase() === filters.discipline!.toLowerCase());
    }
    if (filters?.atpCode && filters.atpCode !== 'All') {
      list = list.filter((d) => (d.atpCode || '').toLowerCase() === filters.atpCode!.toLowerCase());
    }
    if (filters?.testStage && filters.testStage !== 'All') {
      list = list.filter((d) => (d.testStage || '').toLowerCase() === filters.testStage!.toLowerCase());
    }
    if (filters?.equipmentTag && filters.equipmentTag !== 'All') {
      const q = filters.equipmentTag.toLowerCase();
      list = list.filter((d) => (d.equipmentTag || '').toLowerCase().includes(q));
    }
    if (filters?.uploadedBy && filters.uploadedBy !== 'All') {
      const q = filters.uploadedBy.toLowerCase();
      list = list.filter((d) => (d.uploadedByName || '').toLowerCase().includes(q));
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (d) =>
          (d.originalFileName || '').toLowerCase().includes(q) ||
          (d.equipmentTag || '').toLowerCase().includes(q) ||
          (d.equipmentName || '').toLowerCase().includes(q) ||
          (d.twrReferenceNumber || '').toLowerCase().includes(q) ||
          (d.atpCode || '').toLowerCase().includes(q) ||
          (d.category || '').toLowerCase().includes(q) ||
          (d.projectName || '').toLowerCase().includes(q) ||
          (d.uploadedByName || '').toLowerCase().includes(q) ||
          (d.googleDriveFolderPath || d.logicalFolderPath || '').toLowerCase().includes(q)
      );
    }
    if (filters?.latestOnly) {
      list = list.filter((d) => d.isLatestRevision !== false);
    }

    return list.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
  }

  public getProjectDocumentById(docId: string): ProjectDocument | null {
    return (this.db.projectDocuments || []).find((d) => d.id === docId && !d.deleted) || null;
  }

  public getDocumentRevisions(docIdOrGroupId: string): DocumentRevisionRecord[] {
    const targetRev = (this.db.documentRevisions || []).find(
      (r) => r.documentId === docIdOrGroupId || r.documentGroupId === docIdOrGroupId
    );
    const groupId = targetRev?.documentGroupId || docIdOrGroupId;
    return (this.db.documentRevisions || [])
      .filter((r) => r.documentGroupId === groupId)
      .sort((a, b) => b.revisionNumber - a.revisionNumber);
  }

  private resolveDocumentGroupId(docRec: ProjectDocument): string {
    const existingRev = (this.db.documentRevisions || []).find((r) => r.documentId === docRec.id);
    if (existingRev) return existingRev.documentGroupId;
    if (docRec.sectionType === 'twr') {
      return `grp-twr-${docRec.projectId}-${docRec.equipmentId || canonicalTag(docRec.equipmentTag)}-${docRec.atpCode || 'ATP'}-${docRec.atpSubType || 'std'}`;
    }
    return `grp-doc-${docRec.id}`;
  }

  public async uploadProjectDocument(
    user: User,
    payload: {
      sectionType: DocumentSectionType;
      category?: DocumentCategory;
      projectId: string;
      assignmentId?: string;
      equipmentId?: string;
      equipmentTag?: string;
      equipmentName?: string;
      discipline?: string;
      atpCode?: string;
      atpSubType?: ATPSubType;
      atpName?: string;
      atpReference?: string;
      testStage?: TestStage;
      twrReferenceNumber?: string;
      documentDate?: string;
      originalFileName: string;
      fileType: string;
      contentBase64: string;
      remarks?: string;
      tags?: string[];
    },
    explicitDriveToken?: string
  ): Promise<{ document: ProjectDocument; revision: DocumentRevisionRecord }> {
    const project = this.db.projects.find((p) => p.id === payload.projectId);
    if (!project) {
      throw new Error('Target project not found.');
    }

    const allowed = this.getAllowedProjectIdsForUser(user);
    if (allowed && !allowed.has(project.id)) {
      throw new Error('Access denied: you are not assigned to this project.');
    }

    const settings = this.getSystemSettings();
    const storageConfig = settings.storageConfig || DEFAULT_STORAGE_CONFIG;
    const { buffer, safeExt } = this.validateUploadedFile(
      payload.originalFileName,
      payload.contentBase64,
      storageConfig.maxUploadSizeMb
    );

    const asg = payload.assignmentId ? this.db.assignments.find((a) => a.id === payload.assignmentId) : undefined;
    const eq = payload.equipmentId
      ? this.db.equipment.find((e) => e.id === payload.equipmentId)
      : payload.equipmentTag
      ? this.db.equipment.find((e) => e.projectId === project.id && tagsMatch(e.tag, payload.equipmentTag))
      : undefined;

    const sectionType: DocumentSectionType = payload.sectionType || 'other_project';
    const category: DocumentCategory =
      payload.category ||
      (sectionType === 'site_testing'
        ? payload.fileType?.startsWith('image/')
          ? 'Site Testing Photo'
          : 'Site Testing Document'
        : sectionType === 'twr'
        ? 'TWR Document'
        : 'Other Project Document');

    const compResult = await processFileWithSmartCompression({
      buffer,
      originalFileName: payload.originalFileName,
      mimeType: payload.fileType || 'application/octet-stream',
      config: storageConfig,
    });

    const docId = `doc-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const groupId = `grp-${docId}`;
    const safeFileName = payload.originalFileName.replace(/[\\/:*?"<>|]/g, '_').trim() || `document.${safeExt}`;
    const testStage: TestStage | undefined = payload.testStage || asg?.testStage;
    const eqName = payload.equipmentName || eq?.name || asg?.equipmentName;
    const eqTag = payload.equipmentTag || eq?.tag || asg?.equipmentTag;
    const atpCode = payload.atpCode || asg?.atpCode;
    const atpSub = payload.atpSubType || asg?.atpSubType || null;
    const atpRef = payload.atpReference || (atpCode ? (atpSub ? `${atpCode}-${atpSub}` : atpCode) : undefined);
    const atpName = payload.atpName || (atpCode ? formatATPStageLabel(atpCode, atpSub) : undefined);

    const driveSegments = buildDriveFolderSegments({
      rootFolderName: storageConfig.googleDriveRootFolderName,
      projectCode: project.code,
      projectName: project.name,
      sectionType,
      technicianName: asg?.assignedToName || user.fullName,
      testStage: testStage || 'Internal',
      equipmentName: eqName,
      equipmentTag: eqTag,
      twrReferenceNumber: payload.twrReferenceNumber,
      atpName,
      atpReference: atpRef,
      otherCategoryFolder: sectionType === 'other_project' ? category : undefined,
    });

    const storageResult = await twrStorageService.uploadDocumentBinary({
      docId,
      projectId: project.id,
      segments: driveSegments,
      originalFileName: safeFileName,
      mimeType: compResult.mimeType,
      buffer: compResult.buffer,
      description: `${category} | Project: ${project.name}${eqTag ? ` | Eq: ${eqTag}` : ''}`,
      explicitDriveToken,
      storageConfig,
      legacyDir: false,
    });

    if (!this.db.projectDocuments) this.db.projectDocuments = [];
    if (!this.db.documentRevisions) this.db.documentRevisions = [];

    const now = new Date().toISOString();
    const document: ProjectDocument = {
      id: docId,
      sectionType,
      category,
      projectId: project.id,
      projectCode: project.code,
      projectName: project.name,
      discipline: payload.discipline || eq?.discipline || asg?.discipline,
      equipmentId: eq?.id || payload.equipmentId || asg?.equipmentId,
      equipmentName: eqName,
      equipmentTag: eqTag,
      atpCode,
      atpSubType: atpSub,
      atpName,
      atpReference: atpRef,
      testStage,
      assignmentId: asg?.id || payload.assignmentId,
      twrReferenceNumber: payload.twrReferenceNumber,
      documentDate: payload.documentDate || now.split('T')[0],
      originalFileName: safeFileName,
      fileType: compResult.mimeType,
      fileExtension: safeExt,
      originalFileSize: compResult.originalFileSize,
      storedFileSize: compResult.storedFileSize,
      compressionApplied: compResult.compressionApplied,
      compressionType: compResult.compressionType,
      compressionRatio: compResult.compressionRatio,
      compressionStatus: compResult.compressionStatus,
      imageDimensions: compResult.imageDimensions,
      checksumSha256: compResult.checksumSha256,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      googleDriveAccountEmail: storageResult.googleDriveAccountEmail || storageConfig.googleDriveAccountEmail,
      driveSyncPending: storageResult.driveSyncPending,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByRole: user.role,
      uploadedAt: now,
      updatedAt: now,
      revisionNumber: 1,
      isLatestRevision: true,
      remarks: payload.remarks,
      tags: payload.tags,
    };

    const revision: DocumentRevisionRecord = {
      id: `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      documentGroupId: groupId,
      documentId: docId,
      revisionNumber: 1,
      originalFileName: safeFileName,
      fileType: compResult.mimeType,
      originalFileSize: compResult.originalFileSize,
      storedFileSize: compResult.storedFileSize,
      compressionApplied: compResult.compressionApplied,
      compressionType: compResult.compressionType,
      compressionRatio: compResult.compressionRatio,
      compressionStatus: compResult.compressionStatus,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedAt: now,
      changeReason: payload.remarks || 'Initial Upload',
      isCurrentLatest: true,
    };

    this.db.projectDocuments.unshift(document);
    this.db.documentRevisions.unshift(revision);

    this.logAudit(
      user,
      'UPLOAD_DOCUMENT',
      'ProjectDocument',
      docId,
      `Uploaded ${category} (${safeFileName}) to ${storageResult.logicalFolderPath} [${compResult.compressionType}, ${compResult.compressionRatio}% saved]`
    );

    this.persist();
    firestoreService.saveProjectDocument(document).catch(() => {});
    firestoreService.saveDocumentRevision(revision).catch(() => {});
    realtimeHub.broadcast('document:created', { document, revision });
    return { document, revision };
  }

  public async replaceProjectDocument(
    user: User,
    docId: string,
    payload: {
      originalFileName: string;
      fileType: string;
      contentBase64: string;
      remarks?: string;
      documentDate?: string;
    },
    explicitDriveToken?: string
  ): Promise<{ document: ProjectDocument; revision: DocumentRevisionRecord }> {
    const existingDoc = this.getProjectDocumentById(docId);
    if (!existingDoc) throw new Error('Document not found.');

    if (existingDoc.sectionType === 'twr' && existingDoc.twrDocumentId) {
      const nextTwr = await this.replaceTWRDocument(
        user,
        existingDoc.twrDocumentId,
        {
          originalFileName: payload.originalFileName,
          fileType: payload.fileType,
          contentBase64: payload.contentBase64,
          remarks: payload.remarks,
          documentDate: payload.documentDate,
        },
        explicitDriveToken
      );
      const nextProjDoc = this.db.projectDocuments!.find((d) => d.twrDocumentId === nextTwr.id)!;
      const nextRev = this.db.documentRevisions!.find((r) => r.documentId === nextProjDoc.id)!;
      return { document: nextProjDoc, revision: nextRev };
    }

    const allowed = this.getAllowedProjectIdsForUser(user);
    if (allowed && !allowed.has(existingDoc.projectId)) {
      throw new Error('Access denied to replace this document.');
    }
    if (user.role !== 'admin' && existingDoc.uploadedByUserId !== user.id) {
      throw new Error('Only Administrators or the original uploader can replace this document.');
    }

    const settings = this.getSystemSettings();
    const storageConfig = settings.storageConfig || DEFAULT_STORAGE_CONFIG;
    const { buffer, safeExt } = this.validateUploadedFile(
      payload.originalFileName,
      payload.contentBase64,
      storageConfig.maxUploadSizeMb
    );

    const compResult = await processFileWithSmartCompression({
      buffer,
      originalFileName: payload.originalFileName,
      mimeType: payload.fileType || 'application/octet-stream',
      config: storageConfig,
    });

    const groupId = this.resolveDocumentGroupId(existingDoc);
    const groupRevs = this.getDocumentRevisions(groupId);
    const maxRev = groupRevs.reduce((acc, r) => Math.max(acc, r.revisionNumber), existingDoc.revisionNumber || 1);
    const nextRevNumber = maxRev + 1;

    const newDocId = `doc-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const safeFileName = payload.originalFileName.replace(/[\\/:*?"<>|]/g, '_').trim() || `document.${safeExt}`;
    const segments = (existingDoc.logicalFolderPath || '').split(' / ').filter(Boolean);
    const project = this.db.projects.find((p) => p.id === existingDoc.projectId);
    const driveSegments =
      segments.length > 0
        ? segments
        : buildDriveFolderSegments({
            rootFolderName: storageConfig.googleDriveRootFolderName,
            projectCode: project?.code,
            projectName: existingDoc.projectName,
            sectionType: existingDoc.sectionType,
            technicianName: existingDoc.uploadedByName,
            testStage: existingDoc.testStage,
            equipmentName: existingDoc.equipmentName,
            equipmentTag: existingDoc.equipmentTag,
            otherCategoryFolder: existingDoc.category,
          });

    const storageResult = await twrStorageService.uploadDocumentBinary({
      docId: newDocId,
      projectId: existingDoc.projectId,
      segments: driveSegments,
      originalFileName: safeFileName,
      mimeType: compResult.mimeType,
      buffer: compResult.buffer,
      description: `Rev ${nextRevNumber} replacement for ${existingDoc.originalFileName}`,
      explicitDriveToken,
      storageConfig,
      legacyDir: false,
    });

    const now = new Date().toISOString();
    // Preserve previous revision strictly intact
    for (const prevDoc of this.db.projectDocuments || []) {
      if (prevDoc.id === existingDoc.id || this.resolveDocumentGroupId(prevDoc) === groupId) {
        if (prevDoc.isLatestRevision) {
          prevDoc.isLatestRevision = false;
          prevDoc.supersededById = newDocId;
          prevDoc.updatedAt = now;
          firestoreService.saveProjectDocument(prevDoc).catch(() => {});
        }
      }
    }
    for (const r of this.db.documentRevisions || []) {
      if (r.documentGroupId === groupId && r.isCurrentLatest) {
        r.isCurrentLatest = false;
        firestoreService.saveDocumentRevision(r).catch(() => {});
      }
    }

    const nextDoc: ProjectDocument = {
      ...existingDoc,
      id: newDocId,
      originalFileName: safeFileName,
      fileType: compResult.mimeType,
      fileExtension: safeExt,
      originalFileSize: compResult.originalFileSize,
      storedFileSize: compResult.storedFileSize,
      compressionApplied: compResult.compressionApplied,
      compressionType: compResult.compressionType,
      compressionRatio: compResult.compressionRatio,
      compressionStatus: compResult.compressionStatus,
      imageDimensions: compResult.imageDimensions,
      checksumSha256: compResult.checksumSha256,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      googleDriveAccountEmail: storageResult.googleDriveAccountEmail || existingDoc.googleDriveAccountEmail,
      driveSyncPending: storageResult.driveSyncPending,
      documentDate: payload.documentDate || existingDoc.documentDate,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByRole: user.role,
      uploadedAt: now,
      updatedAt: now,
      revisionNumber: nextRevNumber,
      isLatestRevision: true,
      replacesDocumentId: existingDoc.id,
      supersededById: undefined,
      remarks: payload.remarks || `Replaced Rev ${existingDoc.revisionNumber}`,
    };

    const nextRev: DocumentRevisionRecord = {
      id: `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      documentGroupId: groupId,
      documentId: newDocId,
      revisionNumber: nextRevNumber,
      originalFileName: safeFileName,
      fileType: compResult.mimeType,
      originalFileSize: compResult.originalFileSize,
      storedFileSize: compResult.storedFileSize,
      compressionApplied: compResult.compressionApplied,
      compressionType: compResult.compressionType,
      compressionRatio: compResult.compressionRatio,
      compressionStatus: compResult.compressionStatus,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedAt: now,
      changeReason: payload.remarks || `Replaced Rev ${existingDoc.revisionNumber}`,
      isCurrentLatest: true,
    };

    this.db.projectDocuments!.unshift(nextDoc);
    this.db.documentRevisions!.unshift(nextRev);

    this.logAudit(
      user,
      'REPLACE_DOCUMENT',
      'ProjectDocument',
      newDocId,
      `Replaced ${existingDoc.originalFileName} (Rev ${existingDoc.revisionNumber}) with ${safeFileName} (Rev ${nextRevNumber}); previous revision preserved.`
    );

    this.persist();
    firestoreService.saveProjectDocument(nextDoc).catch(() => {});
    firestoreService.saveDocumentRevision(nextRev).catch(() => {});
    realtimeHub.broadcast('document:replaced', { previousDocId: existingDoc.id, document: nextDoc, revision: nextRev });
    return { document: nextDoc, revision: nextRev };
  }

  public async restoreProjectDocumentRevision(
    user: User,
    docId: string,
    targetRevisionNumber: number,
    explicitDriveToken?: string
  ): Promise<{ document: ProjectDocument; revision: DocumentRevisionRecord }> {
    const currentDoc = this.getProjectDocumentById(docId);
    if (!currentDoc) throw new Error('Document not found.');
    const allowed = this.getAllowedProjectIdsForUser(user);
    if (allowed && !allowed.has(currentDoc.projectId)) {
      throw new Error('Access denied.');
    }
    if (user.role !== 'admin' && currentDoc.uploadedByUserId !== user.id) {
      throw new Error('Only Administrators or the document uploader can restore a revision.');
    }

    const groupId = this.resolveDocumentGroupId(currentDoc);
    const revs = this.getDocumentRevisions(groupId);
    const targetRev = revs.find((r) => r.revisionNumber === targetRevisionNumber);
    if (!targetRev) {
      throw new Error(`Revision ${targetRevisionNumber} not found.`);
    }

    const targetDoc =
      this.db.projectDocuments?.find((d) => d.id === targetRev.documentId) ||
      ({
        id: targetRev.documentId,
        originalFileName: targetRev.originalFileName,
        storedFilePath: targetRev.storedFilePath,
        storageBackend: targetRev.storageBackend,
        googleDriveFileId: targetRev.googleDriveFileId,
      } as ProjectDocument);

    const buffer = await twrStorageService.readBinaryByMetadata(targetDoc, explicitDriveToken);
    if (!buffer) {
      throw new Error(`Unable to read stored binary for Rev ${targetRevisionNumber} (${targetRev.originalFileName}).`);
    }

    const settings = this.getSystemSettings();
    const storageConfig = settings.storageConfig || DEFAULT_STORAGE_CONFIG;
    const maxRev = revs.reduce((acc, r) => Math.max(acc, r.revisionNumber), currentDoc.revisionNumber || 1);
    const nextRevNumber = maxRev + 1;
    const newDocId = `doc-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const segments = (targetRev.logicalFolderPath || currentDoc.logicalFolderPath || '').split(' / ').filter(Boolean);

    const storageResult = await twrStorageService.uploadDocumentBinary({
      docId: newDocId,
      projectId: currentDoc.projectId,
      segments: segments.length > 0 ? segments : [storageConfig.googleDriveRootFolderName, currentDoc.projectName, '03 - OTHER PROJECT DOCUMENTS'],
      originalFileName: targetRev.originalFileName,
      mimeType: targetRev.fileType,
      buffer,
      description: `Restored from Rev ${targetRevisionNumber} as Rev ${nextRevNumber}`,
      explicitDriveToken,
      storageConfig,
      legacyDir: currentDoc.sectionType === 'twr',
    });

    const now = new Date().toISOString();
    for (const prevDoc of this.db.projectDocuments || []) {
      if (this.resolveDocumentGroupId(prevDoc) === groupId && prevDoc.isLatestRevision) {
        prevDoc.isLatestRevision = false;
        prevDoc.supersededById = newDocId;
        prevDoc.updatedAt = now;
        firestoreService.saveProjectDocument(prevDoc).catch(() => {});
      }
    }
    for (const r of this.db.documentRevisions || []) {
      if (r.documentGroupId === groupId && r.isCurrentLatest) {
        r.isCurrentLatest = false;
        firestoreService.saveDocumentRevision(r).catch(() => {});
      }
    }

    let restoredTwrId = currentDoc.twrDocumentId;
    if (currentDoc.sectionType === 'twr' && currentDoc.assignmentId) {
      const newTwrId = `twr-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      restoredTwrId = newTwrId;
      for (const t of this.db.twrDocuments || []) {
        if (
          t.projectId === currentDoc.projectId &&
          t.assignmentId === currentDoc.assignmentId &&
          t.isLatestRevision
        ) {
          t.isLatestRevision = false;
          t.supersededById = newTwrId;
          firestoreService.saveTWRDocument(t).catch(() => {});
        }
      }
      const prevTwr = this.db.twrDocuments?.find((t) => t.id === currentDoc.twrDocumentId);
      if (prevTwr) {
        const restoredTwr: TWRDocument = {
          ...prevTwr,
          id: newTwrId,
          originalFileName: targetRev.originalFileName,
          fileType: targetRev.fileType,
          fileSizeBytes: targetRev.storedFileSize,
          originalFileSize: targetRev.originalFileSize,
          storedFileSize: targetRev.storedFileSize,
          compressionApplied: targetRev.compressionApplied,
          compressionType: targetRev.compressionType,
          compressionRatio: targetRev.compressionRatio,
          compressionStatus: targetRev.compressionStatus,
          storageBackend: storageResult.storageBackend,
          storedFilePath: storageResult.storedFilePath,
          logicalFolderPath: storageResult.logicalFolderPath,
          googleDriveFileId: storageResult.googleDriveFileId,
          googleDriveFolderId: storageResult.googleDriveFolderId,
          googleDriveFolderPath: storageResult.googleDriveFolderPath,
          googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
          driveSyncPending: storageResult.driveSyncPending,
          uploadedByUserId: user.id,
          uploadedByName: user.fullName,
          uploadedAt: now,
          revisionNumber: nextRevNumber,
          isLatestRevision: true,
          replacesDocumentId: prevTwr.id,
          supersededById: undefined,
          remarks: `Restored from Rev ${targetRevisionNumber}`,
        };
        this.db.twrDocuments!.unshift(restoredTwr);
        const asg = this.db.assignments.find((a) => a.id === prevTwr.assignmentId);
        if (asg) {
          asg.latestTwrDocumentId = newTwrId;
          this.syncAssignmentToFirestore(asg).catch(() => {});
        }
        firestoreService.saveTWRDocument(restoredTwr).catch(() => {});
        realtimeHub.broadcast('twr:updated', { twr: restoredTwr });
      }
    }

    const restoredDoc: ProjectDocument = {
      ...currentDoc,
      id: newDocId,
      twrDocumentId: restoredTwrId,
      originalFileName: targetRev.originalFileName,
      fileType: targetRev.fileType,
      originalFileSize: targetRev.originalFileSize,
      storedFileSize: targetRev.storedFileSize,
      compressionApplied: targetRev.compressionApplied,
      compressionType: targetRev.compressionType,
      compressionRatio: targetRev.compressionRatio,
      compressionStatus: targetRev.compressionStatus,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      driveSyncPending: storageResult.driveSyncPending,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedByRole: user.role,
      uploadedAt: now,
      updatedAt: now,
      revisionNumber: nextRevNumber,
      isLatestRevision: true,
      replacesDocumentId: currentDoc.id,
      supersededById: undefined,
      remarks: `Restored from Rev ${targetRevisionNumber}`,
    };

    const restoredRevRecord: DocumentRevisionRecord = {
      id: `rev-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      documentGroupId: groupId,
      documentId: newDocId,
      revisionNumber: nextRevNumber,
      originalFileName: targetRev.originalFileName,
      fileType: targetRev.fileType,
      originalFileSize: targetRev.originalFileSize,
      storedFileSize: targetRev.storedFileSize,
      compressionApplied: targetRev.compressionApplied,
      compressionType: targetRev.compressionType,
      compressionRatio: targetRev.compressionRatio,
      compressionStatus: targetRev.compressionStatus,
      storageBackend: storageResult.storageBackend,
      storedFilePath: storageResult.storedFilePath,
      logicalFolderPath: storageResult.logicalFolderPath,
      googleDriveFileId: storageResult.googleDriveFileId,
      googleDriveFolderId: storageResult.googleDriveFolderId,
      googleDriveFolderPath: storageResult.googleDriveFolderPath,
      googleDriveWebViewLink: storageResult.googleDriveWebViewLink,
      uploadedByUserId: user.id,
      uploadedByName: user.fullName,
      uploadedAt: now,
      changeReason: `Restored from Rev ${targetRevisionNumber}`,
      restoredFromRevision: targetRevisionNumber,
      isCurrentLatest: true,
    };

    this.db.projectDocuments!.unshift(restoredDoc);
    this.db.documentRevisions!.unshift(restoredRevRecord);

    this.logAudit(
      user,
      'RESTORE_DOCUMENT_REVISION',
      'ProjectDocument',
      newDocId,
      `Restored ${targetRev.originalFileName} from Rev ${targetRevisionNumber} as Rev ${nextRevNumber}`
    );

    this.persist();
    firestoreService.saveProjectDocument(restoredDoc).catch(() => {});
    firestoreService.saveDocumentRevision(restoredRevRecord).catch(() => {});
    realtimeHub.broadcast('document:updated', { document: restoredDoc, revision: restoredRevRecord });
    return { document: restoredDoc, revision: restoredRevRecord };
  }

  public async deleteProjectDocument(
    adminUser: User,
    docId: string,
    explicitDriveToken?: string,
    trashDriveFile = true
  ): Promise<{ success: boolean; message: string }> {
    if (adminUser.role !== 'admin') {
      throw new Error('Only Administrators can delete project documents.');
    }
    const targetDoc = (this.db.projectDocuments || []).find((d) => d.id === docId);
    if (!targetDoc) throw new Error('Document not found.');
    const groupId = this.resolveDocumentGroupId(targetDoc);

    const docsToRemove = (this.db.projectDocuments || []).filter(
      (d) => d.id === docId || this.resolveDocumentGroupId(d) === groupId
    );
    const removedIds = new Set(docsToRemove.map((d) => d.id));

    this.db.projectDocuments = (this.db.projectDocuments || []).filter((d) => !removedIds.has(d.id));
    this.db.documentRevisions = (this.db.documentRevisions || []).filter(
      (r) => r.documentGroupId !== groupId && !removedIds.has(r.documentId)
    );

    for (const d of docsToRemove) {
      this.addPendingId('pendingDeletedDocumentIds', d.id);
      if (trashDriveFile && d.googleDriveFileId) {
        await googleDriveService.trashFile(d.googleDriveFileId, explicitDriveToken).catch(() => false);
      }
      await twrStorageService.deleteTWRBinary(d.twrDocumentId || d.id).catch(() => {});

      if (d.twrDocumentId && this.db.twrDocuments) {
        this.db.twrDocuments = this.db.twrDocuments.filter((t) => t.id !== d.twrDocumentId);
        this.addPendingId('pendingDeletedTwrIds', d.twrDocumentId);
        if (await firestoreService.deleteTWRDocument(d.twrDocumentId)) {
          this.removePendingId('pendingDeletedTwrIds', d.twrDocumentId);
        }
      }

      if (await firestoreService.deleteProjectDocument(d.id)) {
        this.removePendingId('pendingDeletedDocumentIds', d.id);
      }
    }

    this.logAudit(
      adminUser,
      'DELETE_DOCUMENT',
      'ProjectDocument',
      targetDoc.id,
      `Deleted ${targetDoc.category} (${targetDoc.originalFileName}) and ${docsToRemove.length} revision record(s) permanently.`
    );
    this.persistLocalOnly();
    realtimeHub.broadcast('document:deleted', { documentId: targetDoc.id, deletedIds: Array.from(removedIds) });
    return { success: true, message: `Deleted ${targetDoc.originalFileName} permanently.` };
  }

  public getDocumentAnalytics(user: User, projectId?: string): DocumentAnalyticsSummary {
    const docs = this.getProjectDocuments(user, { projectId });
    const allowedDocIds = new Set(docs.map((d) => d.id));
    const revs = (this.db.documentRevisions || []).filter((r) => allowedDocIds.has(r.documentId));

    let driveSyncedCount = 0;
    let pendingSyncCount = 0;
    let totalOriginalBytes = 0;
    let totalStoredBytes = 0;

    const bySection = {
      site_testing: { count: 0, originalBytes: 0, storedBytes: 0 },
      twr: { count: 0, originalBytes: 0, storedBytes: 0 },
      other_project: { count: 0, originalBytes: 0, storedBytes: 0 },
    };
    const projMap = new Map<string, { projectId: string; projectName: string; count: number; originalBytes: number; storedBytes: number; savedBytes: number }>();
    const catMap = new Map<string, { category: string; count: number; storedBytes: number }>();

    for (const d of docs) {
      const orig = d.originalFileSize || 0;
      const stored = d.storedFileSize || orig;
      totalOriginalBytes += orig;
      totalStoredBytes += stored;
      if (d.storageBackend === 'google-drive' && d.googleDriveFileId && !d.driveSyncPending) {
        driveSyncedCount++;
      } else {
        pendingSyncCount++;
      }

      const sec = bySection[d.sectionType] || bySection.other_project;
      sec.count++;
      sec.originalBytes += orig;
      sec.storedBytes += stored;

      const pEntry = projMap.get(d.projectId) || {
        projectId: d.projectId,
        projectName: d.projectName,
        count: 0,
        originalBytes: 0,
        storedBytes: 0,
        savedBytes: 0,
      };
      pEntry.count++;
      pEntry.originalBytes += orig;
      pEntry.storedBytes += stored;
      pEntry.savedBytes = Math.max(0, pEntry.originalBytes - pEntry.storedBytes);
      projMap.set(d.projectId, pEntry);

      const cEntry = catMap.get(d.category) || { category: d.category, count: 0, storedBytes: 0 };
      cEntry.count++;
      cEntry.storedBytes += stored;
      catMap.set(d.category, cEntry);
    }

    const totalSavedBytes = Math.max(0, totalOriginalBytes - totalStoredBytes);
    const averageSavingsPercent =
      totalOriginalBytes > 0 ? Math.round((totalSavedBytes / totalOriginalBytes) * 1000) / 10 : 0;

    return {
      totalDocuments: docs.length,
      totalRevisions: revs.length,
      driveSyncedCount,
      pendingSyncCount,
      totalOriginalBytes,
      totalStoredBytes,
      totalSavedBytes,
      averageSavingsPercent,
      bySection,
      byProject: Array.from(projMap.values()).sort((a, b) => b.count - a.count),
      byCategory: Array.from(catMap.values()).sort((a, b) => b.count - a.count),
    };
  }

  public async getDriveStatus(explicitDriveToken?: string): Promise<DriveConnectionStatus> {
    const config = this.getSystemSettings().storageConfig || DEFAULT_STORAGE_CONFIG;
    const docs = (this.db.projectDocuments || []).filter((d) => !d.deleted);
    const pendingSyncCount = docs.filter((d) => d.driveSyncPending || !d.googleDriveFileId).length;
    const totalDriveFiles = docs.filter((d) => !!d.googleDriveFileId && !d.driveSyncPending).length;

    return googleDriveService.verifyConnection({
      explicitToken: explicitDriveToken,
      config,
      pendingSyncCount,
      totalDriveFiles,
    });
  }

  public async initializeProjectDriveFolders(
    adminUser: User,
    projectId?: string,
    explicitDriveToken?: string
  ): Promise<{ initializedProjects: number; foldersCreated: number; paths: string[] }> {
    if (adminUser.role !== 'admin') {
      throw new Error('Only Administrators can initialize Google Drive project folders.');
    }
    const config = this.getSystemSettings().storageConfig || DEFAULT_STORAGE_CONFIG;
    const targetProjects = projectId
      ? this.db.projects.filter((p) => p.id === projectId)
      : this.db.projects.filter((p) => !p.archived);

    let foldersCreated = 0;
    const paths: string[] = [];

    for (const proj of targetProjects) {
      const baseSegments = [
        [config.googleDriveRootFolderName, `${proj.code ? `${proj.code} - ` : ''}${proj.name}`, '01 - SITE TESTING DOCUMENTS'],
        [config.googleDriveRootFolderName, `${proj.code ? `${proj.code} - ` : ''}${proj.name}`, '02 - TWR DOCUMENTS'],
        [config.googleDriveRootFolderName, `${proj.code ? `${proj.code} - ` : ''}${proj.name}`, '03 - OTHER PROJECT DOCUMENTS'],
      ];
      for (const segs of baseSegments) {
        const res = await googleDriveService.ensureFolderHierarchy({
          segments: segs,
          projectId: proj.id,
          explicitToken: explicitDriveToken,
          config,
        });
        foldersCreated += res.recordsCreated.length;
        paths.push(res.logicalPath);
      }
    }

    this.logAudit(
      adminUser,
      'INIT_DRIVE_FOLDERS',
      'GoogleDrive',
      projectId || 'all',
      `Initialized Google Drive folder structure across ${targetProjects.length} project(s) (${foldersCreated} new folders created).`
    );
    this.persist();
    return { initializedProjects: targetProjects.length, foldersCreated, paths };
  }

  public async syncPendingDocumentsToDrive(
    adminUser: User,
    explicitDriveToken?: string
  ): Promise<{ syncedCount: number; failedCount: number; remainingPending: number }> {
    if (adminUser.role !== 'admin') {
      throw new Error('Only Administrators can sync pending documents to Google Drive.');
    }
    const config = this.getSystemSettings().storageConfig || DEFAULT_STORAGE_CONFIG;
    const driveClient = googleDriveService.getDriveClient(explicitDriveToken);
    if (!driveClient) {
      throw new Error(
        `Google Drive is not connected for ${config.googleDriveAccountEmail || DESIGNATED_DRIVE_ACCOUNT}. Sign in with Google Drive first.`
      );
    }

    let syncedCount = 0;
    let failedCount = 0;

    const pendingDocs = (this.db.projectDocuments || []).filter(
      (d) => !d.deleted && (d.driveSyncPending || !d.googleDriveFileId)
    );

    for (const docRec of pendingDocs) {
      try {
        const buf = await twrStorageService.readProjectDocumentBinary(docRec, explicitDriveToken);
        if (!buf) {
          failedCount++;
          continue;
        }
        const segments = (docRec.logicalFolderPath || '').split(' / ').filter(Boolean);
        const project = this.db.projects.find((p) => p.id === docRec.projectId);
        const driveSegments =
          segments.length > 0
            ? segments
            : buildDriveFolderSegments({
                rootFolderName: config.googleDriveRootFolderName,
                projectCode: project?.code,
                projectName: docRec.projectName,
                sectionType: docRec.sectionType,
                technicianName: docRec.uploadedByName,
                testStage: docRec.testStage,
                equipmentName: docRec.equipmentName,
                equipmentTag: docRec.equipmentTag,
                twrReferenceNumber: docRec.twrReferenceNumber,
                atpName: docRec.atpName,
                atpReference: docRec.atpReference,
                otherCategoryFolder: docRec.category,
              });

        const driveRes = await googleDriveService.uploadFile({
          buffer: buf,
          fileName: docRec.originalFileName,
          mimeType: docRec.fileType || 'application/octet-stream',
          segments: driveSegments,
          projectId: docRec.projectId,
          description: docRec.remarks || docRec.category,
          explicitToken: explicitDriveToken,
          config,
        });

        docRec.storageBackend = 'google-drive';
        docRec.storedFilePath = `gdrive://${driveRes.googleDriveFileId}`;
        docRec.googleDriveFileId = driveRes.googleDriveFileId;
        docRec.googleDriveFolderId = driveRes.googleDriveFolderId;
        docRec.googleDriveFolderPath = driveRes.googleDriveFolderPath;
        docRec.googleDriveWebViewLink = driveRes.googleDriveWebViewLink;
        docRec.googleDriveAccountEmail = driveRes.accountEmail;
        docRec.driveSyncPending = false;
        docRec.updatedAt = new Date().toISOString();
        firestoreService.saveProjectDocument(docRec).catch(() => {});

        if (docRec.twrDocumentId && this.db.twrDocuments) {
          const twr = this.db.twrDocuments.find((t) => t.id === docRec.twrDocumentId);
          if (twr) {
            twr.storageBackend = 'google-drive';
            twr.storedFilePath = docRec.storedFilePath;
            twr.googleDriveFileId = driveRes.googleDriveFileId;
            twr.googleDriveFolderId = driveRes.googleDriveFolderId;
            twr.googleDriveFolderPath = driveRes.googleDriveFolderPath;
            twr.googleDriveWebViewLink = driveRes.googleDriveWebViewLink;
            twr.googleDriveAccountEmail = driveRes.accountEmail;
            twr.driveSyncPending = false;
            firestoreService.saveTWRDocument(twr).catch(() => {});
          }
        }

        const rev = this.db.documentRevisions?.find((r) => r.documentId === docRec.id);
        if (rev) {
          rev.storageBackend = 'google-drive';
          rev.storedFilePath = docRec.storedFilePath;
          rev.googleDriveFileId = driveRes.googleDriveFileId;
          rev.googleDriveFolderId = driveRes.googleDriveFolderId;
          rev.googleDriveFolderPath = driveRes.googleDriveFolderPath;
          rev.googleDriveWebViewLink = driveRes.googleDriveWebViewLink;
          firestoreService.saveDocumentRevision(rev).catch(() => {});
        }

        syncedCount++;
      } catch (err) {
        console.warn('[GoogleDriveSync] Failed syncing document', docRec.id, (err as Error).message);
        failedCount++;
      }
    }

    const remainingPending = (this.db.projectDocuments || []).filter(
      (d) => !d.deleted && (d.driveSyncPending || !d.googleDriveFileId)
    ).length;

    if (syncedCount > 0) {
      this.logAudit(
        adminUser,
        'SYNC_PENDING_DRIVE',
        'GoogleDrive',
        'batch',
        `Synced ${syncedCount} pending documents to Google Drive (${failedCount} failed, ${remainingPending} remaining).`
      );
      this.persist();
      realtimeHub.broadcast('system:sync', { type: 'drive_sync', syncedCount });
    }

    return { syncedCount, failedCount, remainingPending };
  }

  public getChecklists(): Checklist[] {
    return this.db.checklists;
  }

  public createChecklist(adminUser: User, chk: Omit<Checklist, 'id' | 'createdAt'>): Checklist {
    const newChk: Checklist = {
      ...chk,
      id: `chk-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    this.db.checklists.push(newChk);
    this.logAudit(adminUser, 'CREATE_CHECKLIST', 'Checklist', newChk.id, `Created ${newChk.title} (${newChk.revision})`);
    this.persist();
    firestoreService.saveChecklist(newChk).catch((err) => console.error('[Firestore] Error saving checklist:', err));
    realtimeHub.broadcast('checklist:created', { checklist: newChk });
    return newChk;
  }

  public updateChecklist(adminUser: User, checklistId: string, updates: Partial<Checklist>): Checklist {
    const chk = this.db.checklists.find((c) => c.id === checklistId);
    if (!chk) throw new Error('Checklist not found');

    if (updates.title) chk.title = updates.title.trim();
    if (updates.code) chk.code = updates.code.trim();
    if (updates.discipline) chk.discipline = updates.discipline;
    if (updates.atpCode) chk.atpCode = updates.atpCode;
    if (updates.atpSubType !== undefined) chk.atpSubType = updates.atpSubType;
    if (updates.equipmentTypeName) chk.equipmentTypeName = updates.equipmentTypeName.trim();
    if (updates.revision) chk.revision = updates.revision.trim();
    if (updates.items) chk.items = updates.items;
    if (updates.archived !== undefined) chk.archived = updates.archived;

    this.logAudit(adminUser, 'UPDATE_CHECKLIST', 'Checklist', chk.id, `Updated ${chk.title} (${chk.code})`);
    this.persist();
    firestoreService.saveChecklist(chk).catch((err) => console.error('[Firestore] Error updating checklist:', err));
    realtimeHub.broadcast('checklist:updated', { checklist: chk });
    return chk;
  }

  public deleteChecklist(adminUser: User, checklistId: string): { success: boolean; message: string } {
    const idx = this.db.checklists.findIndex((c) => c.id === checklistId);
    if (idx === -1) throw new Error('Checklist not found');
    const chk = this.db.checklists[idx];

    // Check if any active assignments are using this checklist
    const inUse = this.db.assignments.some(
      (a) => a.checklistId === checklistId && a.active && a.status !== 'Completed–Pass' && a.status !== 'Cancelled'
    );
    if (inUse) {
      throw new Error(
        `Cannot delete checklist "${chk.title}" because it is currently attached to active field tasks. Please complete or reassign those tasks first.`
      );
    }

    this.db.checklists.splice(idx, 1);
    this.logAudit(adminUser, 'DELETE_CHECKLIST', 'Checklist', checklistId, `Deleted ${chk.title} (${chk.code})`);
    this.persist();
    firestoreService.deleteChecklist(checklistId).catch((err) => console.error('[Firestore] Error deleting checklist:', err));
    realtimeHub.broadcast('checklist:deleted', { checklistId });
    return { success: true, message: `Checklist "${chk.title}" successfully removed.` };
  }

  public getAuditLog(limit = 100): AuditLogEntry[] {
    return this.db.auditLog.slice(0, limit);
  }

  public logAudit(user: User, action: string, entityType: string, entityId: string, details: string) {
    const entry: AuditLogEntry = {
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      userId: user.id,
      username: user.username,
      role: user.role,
      action,
      entityType,
      entityId,
      details,
      timestamp: new Date().toISOString(),
    };
    this.db.auditLog.unshift(entry);
  }

  // ==========================================
  // CAS Master Schedule CRUD & Equipment Sync
  // ==========================================
  public createCASActivity(
    adminUser: User,
    data: {
      projectId?: string;
      activityNumber?: string;
      equipmentTag: string;
      equipmentName: string;
      discipline: DisciplineType;
      system: string;
      buildingName?: string;
      atpCode: ATPCode;
      atpSubType?: ATPSubType;
      phaseName?: string;
      description?: string;
      plannedStartDate?: string;
      plannedFinishDate?: string;
      plannedDate?: string;
    }
  ): CASActivity {
    const now = new Date().toISOString();
    const projectId = data.projectId || this.db.projects[0]?.id || 'prj-01';
    const project = this.db.projects.find((p) => p.id === projectId);
    const tag = data.equipmentTag.trim().toUpperCase();
    const name = data.equipmentName.trim();

    // Check if equipment already exists in this project
    let eq = this.db.equipment.find(
      (e) => e.projectId === projectId && tagsMatch(e.tag, tag)
    );

    if (!eq) {
      // Auto-add to Equipment Dictionary as requested!
      eq = {
        id: `eq-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        projectId,
        projectName: project?.name || 'Current Project',
        buildingId: `bld-${Date.now()}`,
        equipmentTypeId: 'eq-type-custom',
        buildingName: data.buildingName || 'Building Zone 1',
        discipline: data.discipline,
        system: data.system,
        tag,
        name,
        serialNumber: `SN-2026-${tag}`,
        location: `${data.buildingName || 'Building Zone 1'}, Level 1`,
        status: 'Planned',
        atpPhases: [data.atpCode],
        createdAt: now,
      };
      this.db.equipment.unshift(eq);
      this.logAudit(adminUser, 'CREATE_EQUIPMENT', 'EquipmentItem', eq.id, `Created equipment unit ${tag} via CAS schedule`);
      realtimeHub.broadcast('equipment:created', { equipment: eq });
    } else {
      // Ensure ATP phase is listed
      if (!eq.atpPhases) eq.atpPhases = [];
      if (!eq.atpPhases.includes(data.atpCode)) {
        eq.atpPhases.push(data.atpCode);
        realtimeHub.broadcast('equipment:updated', { equipment: eq });
      }
    }

    // Duplicate prevention: check if CAS activity already exists for this equipment + atpCode in this project
    const existingCas = this.db.casActivities.find(
      (c) =>
        c.projectId === projectId &&
        tagsMatch(c.equipmentTag, tag) &&
        c.atpCode === data.atpCode &&
        (c.atpSubType || null) === (data.atpSubType || null)
    );

    if (existingCas) {
      if (data.plannedStartDate) existingCas.plannedStartDate = data.plannedStartDate;
      if (data.plannedFinishDate) existingCas.plannedFinishDate = data.plannedFinishDate;
      if (data.plannedDate) existingCas.plannedDate = data.plannedDate;
      if (data.description) existingCas.description = data.description;
      this.persist();
      firestoreService.saveCASActivity(existingCas).catch(() => {});
      realtimeHub.broadcast('cas:updated', { cas: existingCas });
      return existingCas;
    }

    // Generate Activity Number as CAS#<N>
    const nextNum = this.db.casActivities.length + 1;
    const actNumber = data.activityNumber?.trim() || `CAS#${nextNum}`;

    const newCas: CASActivity = {
      id: `cas-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      activityNumber: actNumber,
      projectId,
      equipmentId: eq.id,
      equipmentTag: tag,
      equipmentName: name,
      discipline: data.discipline,
      system: data.system,
      buildingName: data.buildingName || eq.buildingName || 'Building Zone 1',
      atpCode: data.atpCode,
      atpSubType: data.atpSubType || null,
      phaseName: data.phaseName || `${data.atpCode} Testing & Commissioning`,
      description: data.description || `${data.atpCode} verification for ${name} (${tag})`,
      plannedStartDate: data.plannedStartDate || data.plannedDate || '2026-10-01',
      plannedFinishDate: data.plannedFinishDate || data.plannedDate || '2026-10-05',
      plannedDate: data.plannedDate || data.plannedStartDate || '2026-10-01',
      status: 'Planned',
      createdAt: now,
    };

    this.db.casActivities.push(newCas);
    this.logAudit(
      adminUser,
      'CREATE_CAS',
      'CASActivity',
      newCas.id,
      `Created CAS activity ${newCas.activityNumber} for ${tag} (${data.atpCode})`
    );
    this.persist();
    firestoreService.saveCASActivity(newCas).catch((err) => console.error('[Firestore] Error saving CAS activity:', err));
    if (eq) {
      firestoreService.saveEquipment(eq).catch((err) => console.error('[Firestore] Error saving equipment:', err));
    }

    realtimeHub.broadcast('cas:created', { cas: newCas });
    return newCas;
  }

  public updateCASActivity(
    adminUser: User,
    id: string,
    data: {
      activityNumber?: string;
      equipmentTag?: string;
      equipmentName?: string;
      discipline?: DisciplineType;
      system?: string;
      buildingName?: string;
      atpCode?: ATPCode;
      atpSubType?: ATPSubType;
      phaseName?: string;
      description?: string;
      plannedStartDate?: string;
      plannedFinishDate?: string;
      plannedDate?: string;
      status?: CASActivity['status'];
    }
  ): CASActivity {
    const cas = this.db.casActivities.find((c) => c.id === id);
    if (!cas) throw new Error('CAS Activity not found');

    const oldTag = cas.equipmentTag;

    if (data.activityNumber) cas.activityNumber = data.activityNumber.trim();
    if (data.equipmentTag) cas.equipmentTag = data.equipmentTag.trim().toUpperCase();
    if (data.equipmentName) cas.equipmentName = data.equipmentName.trim();
    if (data.discipline) cas.discipline = data.discipline;
    if (data.system) cas.system = data.system;
    if (data.buildingName) cas.buildingName = data.buildingName;
    if (data.atpCode) cas.atpCode = data.atpCode;
    if (data.atpSubType !== undefined) cas.atpSubType = data.atpSubType;
    if (data.phaseName) cas.phaseName = data.phaseName;
    if (data.description) cas.description = data.description;
    if (data.plannedStartDate) cas.plannedStartDate = data.plannedStartDate;
    if (data.plannedFinishDate) cas.plannedFinishDate = data.plannedFinishDate;
    if (data.plannedDate) cas.plannedDate = data.plannedDate;
    if (data.status) cas.status = data.status;

    // Synchronize updates with Equipment Dictionary as requested!
    const eq = this.db.equipment.find(
      (e) => (e.id === cas.equipmentId || e.tag.toUpperCase() === oldTag.toUpperCase()) && e.projectId === cas.projectId
    );
    if (eq) {
      if (data.equipmentTag) eq.tag = data.equipmentTag.trim().toUpperCase();
      if (data.equipmentName) eq.name = data.equipmentName.trim();
      if (data.discipline) eq.discipline = data.discipline;
      if (data.system) eq.system = data.system;
      if (data.buildingName) eq.buildingName = data.buildingName;
      realtimeHub.broadcast('equipment:updated', { equipment: eq });
    }

    // Update any linked active task assignments
    const linkedAsgs = this.db.assignments.filter((a) => a.casActivityId === cas.id);
    for (const a of linkedAsgs) {
      if (data.equipmentTag) a.equipmentTag = data.equipmentTag.trim().toUpperCase();
      if (data.equipmentName) a.equipmentName = data.equipmentName.trim();
      if (data.discipline) a.discipline = data.discipline;
      if (data.atpCode) a.atpCode = data.atpCode;
      if (data.atpSubType !== undefined) a.atpSubType = data.atpSubType;
    }

    this.logAudit(adminUser, 'UPDATE_CAS', 'CASActivity', cas.id, `Updated CAS activity ${cas.activityNumber} (${cas.equipmentTag})`);
    this.persist();
    firestoreService.saveCASActivity(cas).catch((err) => console.error('[Firestore] Error updating CAS activity:', err));
    if (eq) {
      firestoreService.saveEquipment(eq).catch((err) => console.error('[Firestore] Error updating equipment:', err));
    }

    realtimeHub.broadcast('cas:updated', { cas });
    return cas;
  }

  public deleteCASActivity(adminUser: User, id: string): { success: boolean; message: string } {
    const idx = this.db.casActivities.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error('CAS Activity not found');
    const cas = this.db.casActivities[idx];

    // Remove any assignments linked to this CAS activity
    const linkedAsgs = this.db.assignments.filter((a) => a.casActivityId === id);
    for (const a of linkedAsgs) {
      try {
        this.deleteAssignment(adminUser, a.id);
      } catch (err) {
        // Continue cleanup
      }
    }

    const eqTag = cas.equipmentTag.toUpperCase();
    const projectId = cas.projectId;

    this.db.casActivities.splice(idx, 1);

    // Sync with Equipment Dictionary: Check if equipment has any remaining CAS activities
    const remainingCas = this.db.casActivities.filter(
      (c) => c.equipmentTag.toUpperCase() === eqTag && c.projectId === projectId
    );

    const eqIdx = this.db.equipment.findIndex(
      (e) => (e.id === cas.equipmentId || e.tag.toUpperCase() === eqTag) && e.projectId === projectId
    );

    if (eqIdx !== -1) {
      if (remainingCas.length === 0) {
        // If all CAS activities are deleted, remove from Equipment Dictionary
        const removedEq = this.db.equipment.splice(eqIdx, 1)[0];
        this.logAudit(adminUser, 'DELETE_EQUIPMENT', 'EquipmentItem', removedEq.id, `Removed ${removedEq.tag} as all CAS activities were deleted`);
        firestoreService.deleteEquipment(removedEq.id).catch((err) => console.error('[Firestore] Error deleting equipment:', err));
        realtimeHub.broadcast('equipment:deleted', { equipmentId: removedEq.id });
      } else {
        // Update remaining required phases on equipment
        const eq = this.db.equipment[eqIdx];
        eq.atpPhases = Array.from(new Set(remainingCas.map((c) => c.atpCode)));
        firestoreService.saveEquipment(eq).catch((err) => console.error('[Firestore] Error saving equipment:', err));
        realtimeHub.broadcast('equipment:updated', { equipment: eq });
      }
    }

    this.logAudit(adminUser, 'DELETE_CAS', 'CASActivity', cas.id, `Deleted CAS activity ${cas.activityNumber || cas.id} (${cas.equipmentTag})`);
    this.persist();
    firestoreService.deleteCASActivity(id).catch((err) => console.error('[Firestore] Error deleting CAS activity:', err));

    realtimeHub.broadcast('cas:deleted', { casId: id });
    return { success: true, message: `CAS activity ${cas.activityNumber || id} successfully deleted.` };
  }

  // Batch delete CAS activities (by list of IDs, entire project schedule, or filtered)
  public async deleteCASActivitiesBatch(
    adminUser: User,
    params: {
      ids?: string[];
      projectId?: string;
      deleteAllForProject?: boolean;
      discipline?: string;
      atpCode?: string;
    }
  ): Promise<{ success: boolean; deletedCount: number; message: string }> {
    let toDeleteIds: Set<string>;

    if (params.deleteAllForProject && params.projectId) {
      let list = this.db.casActivities.filter((c) => c.projectId === params.projectId);
      if (params.discipline && params.discipline !== 'All') {
        list = list.filter((c) => c.discipline === params.discipline);
      }
      if (params.atpCode && params.atpCode !== 'All') {
        list = list.filter((c) => c.atpCode === params.atpCode);
      }
      toDeleteIds = new Set(list.map((c) => c.id));
    } else if (params.ids && params.ids.length > 0) {
      toDeleteIds = new Set(params.ids);
    } else {
      return { success: false, deletedCount: 0, message: 'No CAS activities specified for deletion.' };
    }

    if (toDeleteIds.size === 0) {
      return { success: true, deletedCount: 0, message: 'No matching activities found to delete.' };
    }

    const count = toDeleteIds.size;
    const targetProj = params.projectId || this.db.casActivities.find((c) => toDeleteIds.has(c.id))?.projectId;

    // Remove linked assignments & record tombstones
    const removedLinkedAsgIds: string[] = [];
    this.db.assignments = this.db.assignments.filter((a) => {
      if (a.casActivityId && toDeleteIds.has(a.casActivityId)) {
        removedLinkedAsgIds.push(a.id);
        this.removePendingId('pendingUpsertAssignmentIds', a.id);
        this.addPendingId('pendingDeletedAssignmentIds', a.id);
        return false;
      }
      return true;
    });
    for (const asgId of removedLinkedAsgIds) {
      if (await firestoreService.deleteAssignment(asgId)) {
        this.removePendingId('pendingDeletedAssignmentIds', asgId);
      }
    }

    // Remove the activities
    this.db.casActivities = this.db.casActivities.filter((c) => !toDeleteIds.has(c.id));

    // Update equipment for the target project
    if (targetProj) {
      const remainingProjectCAS = this.db.casActivities.filter((c) => c.projectId === targetProj);
      if (remainingProjectCAS.length === 0 && params.deleteAllForProject && (!params.discipline || params.discipline === 'All') && (!params.atpCode || params.atpCode === 'All')) {
        // When entire project CAS schedule is wiped, also clear equipment for that project so new CAS sheet populates fresh
        this.db.equipment = this.db.equipment.filter((e) => e.projectId !== targetProj);
      } else {
        // Sync equipment phases with remaining CAS
        const eqInProj = this.db.equipment.filter((e) => e.projectId === targetProj);
        for (const eq of eqInProj) {
          const eqCas = remainingProjectCAS.filter((c) => c.equipmentTag.toUpperCase() === eq.tag.toUpperCase());
          if (eqCas.length === 0) {
            this.db.equipment = this.db.equipment.filter((e) => e.id !== eq.id);
          } else {
            eq.atpPhases = Array.from(new Set(eqCas.map((c) => c.atpCode)));
          }
        }
      }
    }

    this.logAudit(
      adminUser,
      'BATCH_DELETE_CAS',
      'CASActivity',
      'batch',
      `Deleted ${count} CAS activities${params.deleteAllForProject ? ` (all activities for project ${targetProj})` : ''}`
    );

    this.persist();

    // Cloud Firestore Sync
    try {
      await firestoreService.saveCASChunks(this.db.casActivities);
      await firestoreService.saveEquipmentChunks(this.db.equipment);
    } catch (fsErr) {
      console.error('[Firestore] Error saving after batch delete:', fsErr);
    }

    realtimeHub.broadcast('cas:batch_deleted', {
      count,
      projectId: targetProj,
      deleteAllForProject: !!params.deleteAllForProject,
    });
    realtimeHub.broadcast('system:sync', { timestamp: new Date().toISOString() });

    return {
      success: true,
      deletedCount: count,
      message: `Successfully deleted ${count} CAS activities.`,
    };
  }

  // Batch update CAS activities (e.g. bulk discipline, atpCode, planned dates, system, building)
  public async updateCASActivitiesBatch(
    adminUser: User,
    params: {
      ids: string[];
      updates: {
        discipline?: Discipline;
        atpCode?: ATPCode;
        system?: string;
        buildingName?: string;
        plannedStartDate?: string;
        plannedFinishDate?: string;
      };
    }
  ): Promise<{ success: boolean; updatedCount: number; message: string }> {
    if (!params.ids || params.ids.length === 0) {
      return { success: false, updatedCount: 0, message: 'No CAS activities selected for bulk update.' };
    }

    const idSet = new Set(params.ids);
    let count = 0;
    const affectedTags = new Set<string>();
    const affectedProjectIds = new Set<string>();

    for (const cas of this.db.casActivities) {
      if (idSet.has(cas.id)) {
        if (params.updates.discipline) cas.discipline = params.updates.discipline;
        if (params.updates.atpCode) cas.atpCode = params.updates.atpCode;
        if (params.updates.system !== undefined) cas.system = params.updates.system;
        if (params.updates.buildingName !== undefined) cas.buildingName = params.updates.buildingName;
        if (params.updates.plannedStartDate) cas.plannedStartDate = params.updates.plannedStartDate;
        if (params.updates.plannedFinishDate) cas.plannedFinishDate = params.updates.plannedFinishDate;
        cas.updatedAt = new Date().toISOString();

        affectedTags.add(cas.equipmentTag.toUpperCase());
        if (cas.projectId) affectedProjectIds.add(cas.projectId);
        count++;
      }
    }

    // Sync equipment if discipline or atpCode changed
    for (const eq of this.db.equipment) {
      if (affectedTags.has(eq.tag.toUpperCase())) {
        const matchingCas = this.db.casActivities.filter(
          (c) => c.equipmentTag.toUpperCase() === eq.tag.toUpperCase() && c.projectId === eq.projectId
        );
        if (matchingCas.length > 0) {
          eq.atpPhases = Array.from(new Set(matchingCas.map((c) => c.atpCode)));
          if (params.updates.discipline) {
            eq.discipline = params.updates.discipline;
          }
        }
      }
    }

    this.logAudit(
      adminUser,
      'BATCH_UPDATE_CAS',
      'CASActivity',
      'batch',
      `Bulk updated ${count} CAS activities.`
    );

    this.persist();

    try {
      await firestoreService.saveCASChunks(this.db.casActivities);
      await firestoreService.saveEquipmentChunks(this.db.equipment);
    } catch (fsErr) {
      console.error('[Firestore] Error saving after batch update:', fsErr);
    }

    realtimeHub.broadcast('cas:batch_updated', {
      count,
      ids: params.ids,
      updates: params.updates,
    });
    realtimeHub.broadcast('system:sync', { timestamp: new Date().toISOString() });

    return {
      success: true,
      updatedCount: count,
      message: `Successfully updated ${count} CAS activities.`,
    };
  }

  // Batch import CAS activities with duplicate detection & auto-equipment sync
  public async importCASActivities(
    adminUser: User,
    activities: Partial<CASActivity>[],
    targetProjectId?: string,
    replaceExisting?: boolean
  ): Promise<{ addedCount: number; duplicateCount: number; total: number }> {
    let addedCount = 0;
    let duplicateCount = 0;
    const now = new Date().toISOString();
    const defaultProjectId = targetProjectId || adminUser.primaryProjectId || (adminUser.projectIds && adminUser.projectIds[0]) || 'prj-01';

    if (replaceExisting) {
      console.log(`[DB] replaceExisting=true: Wiping previous CAS activities and equipment for project ${defaultProjectId}`);
      await this.deleteCASActivitiesBatch(adminUser, {
        projectId: defaultProjectId,
        deleteAllForProject: true,
      });
    }

    for (const raw of activities) {
      const eqTag = (raw.equipmentTag || '').trim().toUpperCase();
      if (!eqTag) continue;

      const actProjectId = targetProjectId || raw.projectId || defaultProjectId;
      const atpCode = (raw.atpCode || 'ATP-02') as ATPCode;
      const atpSubType = raw.atpSubType || null;

      // Duplicate detection within project
      const exists = this.db.casActivities.some(
        (c) =>
          c.projectId === actProjectId &&
          c.equipmentTag.toUpperCase() === eqTag &&
          c.atpCode === atpCode &&
          (c.atpSubType || null) === atpSubType
      );

      if (exists) {
        duplicateCount++;
      } else {
        const discipline = (raw.discipline || 'Mechanical') as DisciplineType;
        const system = raw.system || (discipline === 'Electrical' ? 'Electrical Distribution' : discipline === 'ICT' ? 'Building Management System' : 'HVAC Distribution');
        const buildingName = raw.buildingName || 'Main Building';
        const description = raw.description || `${atpCode}${atpSubType ? ' (' + atpSubType + ')' : ''} commissioning for ${eqTag}`;
        const plannedStartDate = raw.plannedStartDate || raw.plannedDate || now.split('T')[0];
        const plannedFinishDate = raw.plannedFinishDate || raw.plannedDate || new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0];

        // Ensure equipment exists in Equipment Dictionary for this project
        let eq = this.db.equipment.find(
          (e) => e.projectId === actProjectId && e.tag.toUpperCase() === eqTag
        );
        if (!eq) {
          eq = {
            id: `eq-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            projectId: actProjectId,
            projectName: this.db.projects.find((p) => p.id === actProjectId)?.name || 'Project',
            buildingId: this.db.buildings.find((b) => b.projectId === actProjectId)?.id || 'bld-01',
            buildingName,
            equipmentTypeId: 'eq-type-import',
            typeName: raw.equipmentName || eqTag,
            tag: eqTag,
            name: raw.equipmentName || eqTag,
            serialNumber: `SN-${eqTag}`,
            discipline,
            system,
            location: raw.buildingName || 'Facility Area',
            floor: 'Level 1',
            atpPhases: [atpCode],
            requiredPhases: [atpCode],
            status: 'Planned',
            atpStatusMap: { [atpCode]: 'Planned' },
            passedPhases: 0,
            totalPhases: 1,
            progressPercent: 0,
            createdAt: now,
          };
          this.db.equipment.push(eq);
          realtimeHub.broadcast('equipment:created', { equipment: eq });
        } else {
          if (discipline) eq.discipline = discipline;
          if (system) eq.system = system;
          if (buildingName) eq.buildingName = buildingName;
          if (raw.equipmentName) eq.name = raw.equipmentName;
          if (!eq.atpPhases) eq.atpPhases = [];
          if (!eq.atpPhases.includes(atpCode)) {
            eq.atpPhases.push(atpCode);
          }
          if (!eq.atpStatusMap) eq.atpStatusMap = {};
          if (!eq.atpStatusMap[atpCode]) eq.atpStatusMap[atpCode] = 'Planned';
          realtimeHub.broadcast('equipment:updated', { equipment: eq });
        }

        const newAct: CASActivity = {
          id: `cas-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
          projectId: actProjectId,
          equipmentId: eq.id,
          equipmentTag: eqTag,
          equipmentName: raw.equipmentName || eq.name || eqTag,
          discipline,
          system,
          buildingName,
          atpCode,
          atpSubType: atpSubType as any,
          phaseName: raw.phaseName || `${atpCode}${atpSubType ? ' (' + atpSubType + ')' : ''} Testing & Commissioning`,
          activityNumber: raw.activityNumber || `CAS#${this.db.casActivities.length + 1000}`,
          description,
          plannedStartDate,
          plannedFinishDate,
          plannedDate: plannedStartDate,
          status: 'Planned',
          createdAt: now,
        };
        this.db.casActivities.push(newAct);
        addedCount++;
      }
    }

    this.logAudit(
      adminUser,
      'IMPORT_CAS',
      'CASActivity',
      'batch',
      `Imported ${addedCount} activities into project ${defaultProjectId}, skipped ${duplicateCount} duplicates`
    );
    this.persist();

    // Persist directly to Google Cloud Firestore
    try {
      console.log(`[Firestore] Syncing ${this.db.casActivities.length} CAS activities and ${this.db.equipment.length} equipment items to Cloud Firestore...`);
      await firestoreService.saveCASChunks(this.db.casActivities);
      await firestoreService.saveEquipmentChunks(this.db.equipment);
      console.log('[Firestore] Permanent cloud saving complete.');
    } catch (fsErr) {
      console.error('[Firestore] Error saving imported activities to Cloud Firestore:', fsErr);
    }

    realtimeHub.broadcast('system:sync', { type: 'cas_import', addedCount, projectId: defaultProjectId });
    const projectTotal = this.db.casActivities.filter((c) => c.projectId === defaultProjectId).length;
    return { addedCount, duplicateCount, total: projectTotal };
  }

  // ==========================================
  // Persistent Settings (User & System Governance)
  // ==========================================
  public getUserSettings(userId: string): UserSettings {
    if (!this.db.userSettings) {
      this.db.userSettings = {};
    }
    const user = this.db.users.find((u) => u.id === userId);
    if (!this.db.userSettings[userId]) {
      // First-time baseline only if no configuration exists for this user
      const defaultProj = user?.primaryProjectId || (user?.projectIds && user.projectIds[0]) || 'prj-01';
      this.db.userSettings[userId] = {
        userId,
        theme: user?.theme || 'slate',
        compactMode: false,
        defaultProjectId: defaultProj,
        defaultPriority: 'High',
        defaultDiscipline: user?.discipline || 'All',
        autoRefreshSeconds: 30,
        tablePageSize: 25,
        notificationsEmail: true,
        notificationsTaskAssigned: true,
        notificationsReviewReady: true,
        notificationsOverdueAlerts: true,
        dateFormat: 'YYYY-MM-DD',
        timeZone: 'Asia/Riyadh (UTC+3)',
        signoffTitle: user?.role === 'admin' ? 'Lead Commissioning Authority' : `${user?.discipline || 'MEP'} Commissioning Specialist`,
        customNotes: '',
        updatedAt: new Date().toISOString(),
      };
      this.persist();
    }
    return this.db.userSettings[userId];
  }

  public updateUserSettings(userId: string, updates: Partial<UserSettings>): UserSettings {
    const current = this.getUserSettings(userId);
    const updated: UserSettings = {
      ...current,
      ...updates,
      userId,
      updatedAt: new Date().toISOString(),
    };
    this.db.userSettings![userId] = updated;

    // Synchronize linked profile attributes on User entity
    const user = this.db.users.find((u) => u.id === userId);
    if (user) {
      if (updates.theme && updates.theme !== user.theme) {
        user.theme = updates.theme;
        firestoreService.saveUser(user).catch((err) => console.error('[Firestore] Error syncing user theme to user record:', err));
        realtimeHub.broadcast('user:updated', { user });
      }
      if (updates.defaultDiscipline && updates.defaultDiscipline !== user.discipline) {
        user.discipline = updates.defaultDiscipline;
      }
      if (updates.defaultProjectId && (!user.projectIds || !user.projectIds.includes(updates.defaultProjectId))) {
        user.projectIds = Array.from(new Set([...(user.projectIds || []), updates.defaultProjectId]));
        user.primaryProjectId = updates.defaultProjectId;
      }
    }

    this.persist();
    firestoreService.saveUserSettings(userId, updated).catch((err) => console.error('[Firestore] Error saving user settings:', err));
    realtimeHub.broadcast('settings:user_updated', { userId, settings: updated });
    return updated;
  }

  public getSystemSettings(): SystemSettings {
    if (!this.db.systemSettings) {
      this.db.systemSettings = {
        companyName: 'MEP Commissioning Management Portal',
        portalTitle: 'Testing & Commissioning Operations System',
        leadCommissioningAgent: 'Amersohail',
        minPhotoEvidenceCount: 3,
        enforceMandatoryPhotos: true,
        defaultInspectionNoticeHours: 24,
        allowTechnicianSelfAssignment: true,
        requireWitnessSignoff: true,
        defaultLocation: 'KAFD Building',
        safetyNotice: 'All field testing personnel must wear certified PPE: hard hat, safety glasses, high-visibility vest, and steel-toe boots.',
        storageConfig: { ...DEFAULT_STORAGE_CONFIG },
        updatedAt: new Date().toISOString(),
      };
      this.persist();
      firestoreService.saveSystemSettings(this.db.systemSettings).catch((err) => console.error('[Firestore] Error saving initial system settings:', err));
    } else if (!this.db.systemSettings.storageConfig) {
      this.db.systemSettings.storageConfig = { ...DEFAULT_STORAGE_CONFIG };
    } else {
      this.db.systemSettings.storageConfig = {
        ...DEFAULT_STORAGE_CONFIG,
        ...this.db.systemSettings.storageConfig,
      };
    }
    return this.db.systemSettings;
  }

  public updateSystemSettings(adminUser: User, updates: Partial<SystemSettings>): SystemSettings {
    const current = this.getSystemSettings();
    const mergedStorageConfig: StorageCompressionSettings = {
      ...DEFAULT_STORAGE_CONFIG,
      ...(current.storageConfig || {}),
      ...(updates.storageConfig || {}),
    };
    const updated: SystemSettings = {
      ...current,
      ...updates,
      storageConfig: mergedStorageConfig,
      updatedAt: new Date().toISOString(),
    };
    this.db.systemSettings = updated;
    this.logAudit(adminUser, 'UPDATE_SYSTEM_SETTINGS', 'SystemSettings', 'global', 'Updated system-wide commissioning and Google Drive storage configuration');
    this.persist();
    firestoreService.saveSystemSettings(updated).catch((err) => console.error('[Firestore] Error saving system settings:', err));
    realtimeHub.broadcast('settings:system_updated', { settings: updated });
    return updated;
  }
}

export const dbService = new DatabaseService();
