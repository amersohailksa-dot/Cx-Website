import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  terminate,
  writeBatch,
} from 'firebase/firestore';
import fs from 'fs';
import path from 'path';
import {
  AdminApproval,
  AuditLogEntry,
  BuildingArea,
  CASActivity,
  Checklist,
  DocumentRevisionRecord,
  DriveFolderRecord,
  EquipmentHistoryEntry,
  EquipmentItem,
  NotificationItem,
  Project,
  ProjectDocument,
  SystemSettings,
  TWRDocument,
  TaskAssignment,
  TestExecution,
  TestSubmissionRevision,
  User,
  UserSettings,
  canonicalTag,
  parseCASNumber,
} from '../src/types.js';

// Load Firebase configuration
const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

export let firebaseApp = initializeApp(firebaseConfig);
export let firestore = firebaseConfig.firestoreDatabaseId
  ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
  : getFirestore(firebaseApp);

export interface FirestoreDatabaseState {
  users: User[];
  userCredentials: Record<string, string>;
  activeSessions: Record<string, { userId: string; createdAt: number }>;
  userSettings: Record<string, UserSettings>;
  systemSettings?: SystemSettings;
  projects: Project[];
  buildings: BuildingArea[];
  equipment: EquipmentItem[];
  casActivities: CASActivity[];
  checklists: Checklist[];
  assignments: TaskAssignment[];
  executions: TestExecution[];
  approvals: AdminApproval[];
  twrDocuments: TWRDocument[];
  projectDocuments?: ProjectDocument[];
  documentRevisions?: DocumentRevisionRecord[];
  driveFolders?: DriveFolderRecord[];
  testSubmissions: TestSubmissionRevision[];
  equipmentHistory: EquipmentHistoryEntry[];
  notifications: NotificationItem[];
  auditLog: AuditLogEntry[];
}

const EQUIPMENT_CHUNK_SIZE = 150;
const CAS_CHUNK_SIZE = 200;

function cleanForFirestore<T>(data: T): T {
  if (data === undefined || data === null) return data;
  return JSON.parse(JSON.stringify(data));
}

class FirestoreService {
  private writeQuotaExhaustedUntil = 0;
  private resettingPromise: Promise<void> | null = null;

  public isWriteQuotaPaused(): boolean {
    return Date.now() < this.writeQuotaExhaustedUntil;
  }

  private async resetFirestoreInstance(): Promise<void> {
    if (this.resettingPromise) return this.resettingPromise;
    this.resettingPromise = (async () => {
      try {
        const oldFs = firestore;
        const oldApp = firebaseApp;
        const nextApp = initializeApp(firebaseConfig, `mep-server-${Date.now()}`);
        const nextFs = firebaseConfig.firestoreDatabaseId
          ? getFirestore(nextApp, firebaseConfig.firestoreDatabaseId)
          : getFirestore(nextApp);
        firebaseApp = nextApp;
        firestore = nextFs;
        await terminate(oldFs).catch(() => {});
        await deleteApp(oldApp).catch(() => {});
      } catch (err) {
        console.warn('[Firestore] Notice resetting Firestore client:', err);
      } finally {
        this.resettingPromise = null;
      }
    })();
    return this.resettingPromise;
  }

  public async runSafeWrite(label: string, op: () => Promise<any>, timeoutMs = 3500): Promise<boolean> {
    if (this.isWriteQuotaPaused()) {
      return false;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const outcome = await Promise.race<'ok' | 'timeout'>([
        op().then(() => 'ok' as const),
        new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), timeoutMs);
        }),
      ]);
      if (outcome === 'timeout') {
        if (!this.isWriteQuotaPaused()) {
          console.warn(
            `[Firestore] Write timeout/quota backoff on "${label}". Halting queued SDK write retries for 15m; local durable storage remains active.`
          );
        }
        this.writeQuotaExhaustedUntil = Date.now() + 15 * 60_000;
        await this.resetFirestoreInstance();
        return false;
      }
      return true;
    } catch (err: any) {
      const msg = String(err?.code || err?.message || err);
      if (msg.includes('resource-exhausted') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Quota')) {
        if (!this.isWriteQuotaPaused()) {
          console.warn(
            `[Firestore] Free daily write quota exceeded on "${label}". Halting SDK write retries for 15m; local durable storage remains active.`
          );
        }
        this.writeQuotaExhaustedUntil = Date.now() + 15 * 60_000;
        await this.resetFirestoreInstance();
      } else {
        console.error(`[Firestore] Error in "${label}":`, err);
      }
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  public async safeSetDoc(refDoc: any, payload: any, label = 'setDoc'): Promise<boolean> {
    return this.runSafeWrite(label, () => setDoc(refDoc, payload));
  }

  public async safeDeleteDoc(refDoc: any, label = 'deleteDoc'): Promise<boolean> {
    return this.runSafeWrite(label, () => deleteDoc(refDoc));
  }

  /**
   * Check if Firestore has previously been initialized with persistent data
   */
  public async isInitialized(): Promise<boolean> {
    try {
      const initSnap = await getDoc(doc(firestore, 'meta', 'init'));
      if (initSnap.exists() && initSnap.data()?.initialized) {
        return true;
      }
      // Also check if any users, projects or checklists exist in Firestore
      const usersSnap = await getDocs(collection(firestore, 'users'));
      if (!usersSnap.empty) {
        return true;
      }
      const projSnap = await getDocs(collection(firestore, 'projects'));
      if (!projSnap.empty) {
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[Firestore] Notice checking initialization:', err);
      return false;
    }
  }

  /**
   * Load full database state from Cloud Firestore
   */
  public async loadFromFirestore(): Promise<FirestoreDatabaseState | null> {
    try {
      console.log('[Firestore] Hydrating database records from Cloud Firestore...');

      const isInit = await this.isInitialized();
      if (!isInit) {
        return null;
      }

      // 1. Projects
      const projectsSnap = await getDocs(collection(firestore, 'projects'));
      const projects: Project[] = [];
      projectsSnap.forEach((d) => projects.push(d.data() as Project));

      // 2. Users
      const usersSnap = await getDocs(collection(firestore, 'users'));
      const users: User[] = [];
      usersSnap.forEach((d) => users.push(d.data() as User));

      // 3. User Credentials
      const credsSnap = await getDocs(collection(firestore, 'credentials'));
      const userCredentials: Record<string, string> = {};
      credsSnap.forEach((d) => {
        const val = d.data();
        if (val.id && val.passwordHash) {
          userCredentials[val.id] = val.passwordHash;
        }
      });

      // 4. Active Sessions
      const sessionsSnap = await getDocs(collection(firestore, 'sessions'));
      const activeSessions: Record<string, { userId: string; createdAt: number }> = {};
      sessionsSnap.forEach((d) => {
        const val = d.data();
        if (d.id && val.userId) {
          activeSessions[d.id] = { userId: val.userId, createdAt: val.createdAt || Date.now() };
        }
      });

      // 5. User Settings
      const settingsSnap = await getDocs(collection(firestore, 'userSettings'));
      const userSettings: Record<string, UserSettings> = {};
      settingsSnap.forEach((d) => {
        const val = d.data() as UserSettings;
        if (val.userId) {
          userSettings[val.userId] = val;
        }
      });

      // 6. System Settings
      const sysSnap = await getDoc(doc(firestore, 'systemSettings', 'global'));
      let systemSettings: SystemSettings | undefined;
      if (sysSnap.exists()) {
        systemSettings = sysSnap.data() as SystemSettings;
      }

      // 7. Buildings
      const buildingsSnap = await getDocs(collection(firestore, 'buildings'));
      const buildings: BuildingArea[] = [];
      buildingsSnap.forEach((d) => buildings.push(d.data() as BuildingArea));

      // 8. Assignments (Tasks)
      const asgSnap = await getDocs(collection(firestore, 'assignments'));
      const assignments: TaskAssignment[] = [];
      asgSnap.forEach((d) => assignments.push(d.data() as TaskAssignment));

      // 9. Checklists
      const chkSnap = await getDocs(collection(firestore, 'checklists'));
      const checklists: Checklist[] = [];
      chkSnap.forEach((d) => checklists.push(d.data() as Checklist));

      // 10. Executions
      const execSnap = await getDocs(collection(firestore, 'executions'));
      const executions: TestExecution[] = [];
      execSnap.forEach((d) => executions.push(d.data() as TestExecution));

      // 11. Approvals
      const apprSnap = await getDocs(collection(firestore, 'approvals'));
      const approvals: AdminApproval[] = [];
      apprSnap.forEach((d) => approvals.push(d.data() as AdminApproval));

      // 12. Notifications
      const notifSnap = await getDocs(collection(firestore, 'notifications'));
      const notifications: NotificationItem[] = [];
      notifSnap.forEach((d) => notifications.push(d.data() as NotificationItem));

      // 13. Audit Log
      const auditSnap = await getDocs(collection(firestore, 'auditLog'));
      const auditLog: AuditLogEntry[] = [];
      auditSnap.forEach((d) => auditLog.push(d.data() as AuditLogEntry));

      // 14. Equipment (Read from chunks and deduplicate)
      const eqSnap = await getDocs(collection(firestore, 'equipment'));
      const eqMap = new Map<string, EquipmentItem>();
      eqSnap.forEach((d) => {
        const data = d.data();
        if (Array.isArray(data.items)) {
          for (const it of data.items) {
            if (it && (it.id || it.tag)) {
              const key = it.id || `${it.projectId || ''}__${(it.tag || '').toUpperCase()}`;
              eqMap.set(key, it as EquipmentItem);
            }
          }
        } else if (data.id && data.tag) {
          const key = data.id || `${data.projectId || ''}__${(data.tag || '').toUpperCase()}`;
          eqMap.set(key, data as EquipmentItem);
        }
      });
      const equipment = Array.from(eqMap.values());

      // 15. CAS Activities (Read from chunks and deduplicate strictly)
      const casSnap = await getDocs(collection(firestore, 'casActivities'));
      const casMap = new Map<string, CASActivity>();
      casSnap.forEach((d) => {
        const data = d.data();
        if (Array.isArray(data.items)) {
          for (const it of data.items) {
            if (it && it.id) {
              const tag = canonicalTag(it.equipmentTag);
              const subType = it.atpSubType || '';
              const logicalKey = `${it.projectId || ''}__${tag}__${it.atpCode}__${subType}`;
              if (!casMap.has(it.id) && !casMap.has(logicalKey)) {
                casMap.set(it.id, it as CASActivity);
                casMap.set(logicalKey, it as CASActivity);
              }
            }
          }
        } else if (data.id && data.activityNumber) {
          const it = data as CASActivity;
          const tag = canonicalTag(it.equipmentTag);
          const subType = it.atpSubType || '';
          const logicalKey = `${it.projectId || ''}__${tag}__${it.atpCode}__${subType}`;
          if (!casMap.has(it.id) && !casMap.has(logicalKey)) {
            casMap.set(it.id, it);
            casMap.set(logicalKey, it);
          }
        }
      });
      // Filter out duplicate map values
      const seenIds = new Set<string>();
      const casActivities: CASActivity[] = [];
      for (const item of casMap.values()) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          casActivities.push(item);
        }
      }

      // Strict numerical serial sorting
      casActivities.sort((a, b) => {
        const numA = parseCASNumber(a.activityNumber);
        const numB = parseCASNumber(b.activityNumber);
        if (numA !== numB) return numA - numB;
        return (a.activityNumber || '').localeCompare(b.activityNumber || '');
      });

      // 16. TWR Documents, Test Submission Revisions & Equipment History
      const twrDocuments: TWRDocument[] = [];
      const eqChunksSnap = await getDocs(collection(firestore, 'equipmentChunks'));
      eqChunksSnap.forEach((d) => {
        const data = d.data();
        if (data && data.recordType === 'TWRDocument' && data.id) {
          const { recordType, ...rest } = data;
          twrDocuments.push(rest as TWRDocument);
        }
      });

      const testSubmissions: TestSubmissionRevision[] = [];
      const equipmentHistory: EquipmentHistoryEntry[] = [];
      const casChunksSnap = await getDocs(collection(firestore, 'casChunks'));
      casChunksSnap.forEach((d) => {
        const data = d.data();
        if (data && data.recordType === 'TestSubmissionRevision' && data.id) {
          const { recordType, ...rest } = data;
          testSubmissions.push(rest as TestSubmissionRevision);
        } else if (data && data.recordType === 'EquipmentHistoryEntry' && data.id) {
          const { recordType, ...rest } = data;
          equipmentHistory.push(rest as EquipmentHistoryEntry);
        }
      });

      // 17. Project Documents, Revisions & Google Drive Folder Registry
      const projectDocuments: ProjectDocument[] = [];
      try {
        const projDocsSnap = await getDocs(collection(firestore, 'projectDocuments'));
        projDocsSnap.forEach((d) => projectDocuments.push(d.data() as ProjectDocument));
      } catch {}

      const documentRevisions: DocumentRevisionRecord[] = [];
      try {
        const revSnap = await getDocs(collection(firestore, 'documentRevisions'));
        revSnap.forEach((d) => documentRevisions.push(d.data() as DocumentRevisionRecord));
      } catch {}

      const driveFolders: DriveFolderRecord[] = [];
      try {
        const folderSnap = await getDocs(collection(firestore, 'driveFolders'));
        folderSnap.forEach((d) => driveFolders.push(d.data() as DriveFolderRecord));
      } catch {}

      console.log(
        `[Firestore] Successfully loaded from Cloud Firestore: ${users.length} users, ${projects.length} projects, ${assignments.length} tasks, ${equipment.length} equipment units, ${twrDocuments.length} TWR docs, ${projectDocuments.length} project docs, ${driveFolders.length} Drive folders.`
      );

      return {
        users,
        userCredentials,
        activeSessions,
        userSettings,
        systemSettings,
        projects,
        buildings,
        equipment,
        casActivities,
        checklists,
        assignments,
        executions,
        approvals,
        twrDocuments,
        projectDocuments,
        documentRevisions,
        driveFolders,
        testSubmissions,
        equipmentHistory,
        notifications,
        auditLog,
      };
    } catch (err) {
      console.error('[Firestore] Error loading database from Firestore:', err);
      return null;
    }
  }

  /**
   * Seed Cloud Firestore with baseline database on initial run
   */
  public async seedInitialData(state: FirestoreDatabaseState): Promise<void> {
    try {
      console.log('[Firestore] Initializing Cloud Firestore with complete persistent dataset...');

      // 1. Save Projects
      for (const p of state.projects) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'projects', p.id), cleanForFirestore(p), 'seedProject');
      }

      // 2. Save Buildings
      for (const b of state.buildings) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'buildings', b.id), cleanForFirestore(b), 'seedBuilding');
      }

      // 3. Save Users
      for (const u of state.users) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'users', u.id), cleanForFirestore(u), 'seedUser');
      }

      // 4. Save Credentials
      for (const [userId, hash] of Object.entries(state.userCredentials)) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'credentials', userId), { id: userId, passwordHash: hash }, 'seedCred');
      }

      // 5. Save Checklists
      for (const c of state.checklists) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'checklists', c.id), cleanForFirestore(c), 'seedChecklist');
      }

      // 6. Save Assignments (Tasks)
      for (const a of state.assignments) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'assignments', a.id), cleanForFirestore(a), 'seedAssignment');
      }

      // 7. Save Executions
      for (const e of state.executions) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'executions', e.id), cleanForFirestore(e), 'seedExecution');
      }

      // 8. Save Approvals
      for (const app of state.approvals) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'approvals', app.id), cleanForFirestore(app), 'seedApproval');
      }

      // 9. Save Notifications
      for (const n of state.notifications) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'notifications', n.id), cleanForFirestore(n), 'seedNotification');
      }

      // 10. Save Audit Log
      for (const l of state.auditLog) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'auditLog', l.id), cleanForFirestore(l), 'seedAuditLog');
      }

      // 11. Save System Settings
      if (state.systemSettings && !this.isWriteQuotaPaused()) {
        await this.safeSetDoc(doc(firestore, 'systemSettings', 'global'), cleanForFirestore(state.systemSettings), 'seedSysSettings');
      }

      // 12. Save User Settings
      for (const [userId, us] of Object.entries(state.userSettings)) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeSetDoc(doc(firestore, 'userSettings', userId), cleanForFirestore(us), 'seedUserSettings');
      }

      // 13. Save Equipment in Chunks
      await this.saveEquipmentChunks(state.equipment);

      // 14. Save CAS Activities in Chunks
      await this.saveCASChunks(state.casActivities);

      // 15. Set Initialized Flag
      await this.safeSetDoc(
        doc(firestore, 'meta', 'init'),
        {
          initialized: true,
          version: '1.0',
          seededAt: new Date().toISOString(),
          projectCount: state.projects.length,
          userCount: state.users.length,
          taskCount: state.assignments.length,
          equipmentCount: state.equipment.length,
        },
        'seedMetaInit'
      );

      console.log('[Firestore] Cloud Firestore database successfully initialized and permanently persisted!');
    } catch (err) {
      console.error('[Firestore] Error seeding initial data:', err);
    }
  }

  // Equipment chunking
  public async saveEquipmentChunks(equipment: EquipmentItem[]): Promise<void> {
    if (this.isWriteQuotaPaused()) return;
    try {
      const chunkCount = Math.ceil(equipment.length / EQUIPMENT_CHUNK_SIZE) || 1;
      for (let i = 0; i < chunkCount; i++) {
        if (this.isWriteQuotaPaused()) return;
        const slice = equipment.slice(i * EQUIPMENT_CHUNK_SIZE, (i + 1) * EQUIPMENT_CHUNK_SIZE);
        const ok = await this.safeSetDoc(
          doc(firestore, 'equipment', `chunk_${i}`),
          {
            chunkIndex: i,
            itemCount: slice.length,
            items: cleanForFirestore(slice),
            updatedAt: new Date().toISOString(),
          },
          `saveEquipmentChunks:${i}`
        );
        if (!ok) return;
      }
      // Delete any leftover older chunks beyond chunkCount, or lingering individual docs
      const existing = await getDocs(collection(firestore, 'equipment'));
      for (const d of existing.docs) {
        if (this.isWriteQuotaPaused()) return;
        if (d.id.startsWith('chunk_')) {
          const idx = parseInt(d.id.replace('chunk_', ''), 10);
          if (!isNaN(idx) && idx >= chunkCount) {
            await this.safeDeleteDoc(d.ref, `pruneEquipmentChunk:${d.id}`);
          }
        } else {
          await this.safeDeleteDoc(d.ref, `pruneEquipmentDoc:${d.id}`);
        }
      }
    } catch (err) {
      console.error('[Firestore] Error saving equipment chunks:', err);
    }
  }

  // CAS Activities chunking
  public async saveCASChunks(activities: CASActivity[]): Promise<void> {
    if (this.isWriteQuotaPaused()) return;
    try {
      const sorted = [...activities].sort((a, b) => {
        const numA = parseCASNumber(a.activityNumber);
        const numB = parseCASNumber(b.activityNumber);
        if (numA !== numB) return numA - numB;
        return (a.activityNumber || '').localeCompare(b.activityNumber || '');
      });
      const chunkCount = Math.ceil(sorted.length / CAS_CHUNK_SIZE) || 1;
      for (let i = 0; i < chunkCount; i++) {
        if (this.isWriteQuotaPaused()) return;
        const slice = sorted.slice(i * CAS_CHUNK_SIZE, (i + 1) * CAS_CHUNK_SIZE);
        const ok = await this.safeSetDoc(
          doc(firestore, 'casActivities', `chunk_${i}`),
          {
            chunkIndex: i,
            itemCount: slice.length,
            items: cleanForFirestore(slice),
            updatedAt: new Date().toISOString(),
          },
          `saveCASChunks:${i}`
        );
        if (!ok) return;
      }
      const existing = await getDocs(collection(firestore, 'casActivities'));
      for (const d of existing.docs) {
        if (this.isWriteQuotaPaused()) return;
        if (d.id.startsWith('chunk_')) {
          const idx = parseInt(d.id.replace('chunk_', ''), 10);
          if (!isNaN(idx) && idx >= chunkCount) {
            await this.safeDeleteDoc(d.ref, `pruneCASChunk:${d.id}`);
          }
        } else {
          await this.safeDeleteDoc(d.ref, `pruneCASDoc:${d.id}`);
        }
      }
    } catch (err) {
      console.error('[Firestore] Error saving CAS chunks:', err);
    }
  }

  // Granular Real-time Mutation Handlers
  public async saveProject(project: Project): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'projects', project.id), cleanForFirestore(project), 'saveProject');
  }

  public async deleteProject(projectId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'projects', projectId), 'deleteProject');
  }

  public async saveBuilding(building: BuildingArea): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'buildings', building.id), cleanForFirestore(building), 'saveBuilding');
  }

  public async deleteBuilding(buildingId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'buildings', buildingId), 'deleteBuilding');
  }

  public async saveUser(user: User): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'users', user.id), cleanForFirestore(user), 'saveUser');
  }

  public async deleteUser(userId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'users', userId), 'deleteUser');
  }

  public async saveCredential(userId: string, passwordHash: string): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'credentials', userId), { id: userId, passwordHash }, 'saveCredential');
  }

  public async deleteCredential(userId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'credentials', userId), 'deleteCredential');
  }

  public async saveSession(token: string, session: { userId: string; createdAt: number }): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'sessions', token), session, 'saveSession');
  }

  public async deleteSession(token: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'sessions', token), 'deleteSession');
  }

  public async saveAssignment(asg: TaskAssignment): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'assignments', asg.id), cleanForFirestore(asg), 'saveAssignment');
  }

  public async deleteAssignment(assignmentId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'assignments', assignmentId), 'deleteAssignment');
  }

  public async saveCASActivity(cas: CASActivity): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'casActivities', cas.id), cleanForFirestore(cas), 'saveCASActivity');
  }

  public async deleteCASActivity(casId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'casActivities', casId), 'deleteCASActivity');
  }

  public async saveEquipment(eq: EquipmentItem): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'equipment', eq.id), cleanForFirestore(eq), 'saveEquipment');
  }

  public async deleteEquipment(eqId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'equipment', eqId), 'deleteEquipment');
  }

  public async saveExecution(exec: TestExecution): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'executions', exec.id), cleanForFirestore(exec), 'saveExecution');
  }

  public async deleteExecution(executionId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'executions', executionId), 'deleteExecution');
  }

  public async saveApproval(approval: AdminApproval): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'approvals', approval.id), cleanForFirestore(approval), 'saveApproval');
  }

  public async deleteApproval(approvalId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'approvals', approvalId), 'deleteApproval');
  }

  public async saveChecklist(checklist: Checklist): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'checklists', checklist.id), cleanForFirestore(checklist), 'saveChecklist');
  }

  public async deleteChecklist(checklistId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'checklists', checklistId), 'deleteChecklist');
  }

  public async saveUserSettings(userId: string, settings: UserSettings): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'userSettings', userId), cleanForFirestore(settings), 'saveUserSettings');
  }

  public async saveSystemSettings(settings: SystemSettings): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'systemSettings', 'global'), cleanForFirestore(settings), 'saveSystemSettings');
  }

  public async saveNotification(notification: NotificationItem): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'notifications', notification.id), cleanForFirestore(notification), 'saveNotification');
  }

  public async deleteNotification(notificationId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'notifications', notificationId), 'deleteNotification');
  }

  public async saveAuditLog(entry: AuditLogEntry): Promise<boolean> {
    return this.safeSetDoc(doc(firestore, 'auditLog', entry.id), cleanForFirestore(entry), 'saveAuditLog');
  }

  public async saveTWRDocument(twr: TWRDocument): Promise<boolean> {
    return this.safeSetDoc(
      doc(firestore, 'equipmentChunks', `twrdoc_${twr.id}`),
      cleanForFirestore({ ...twr, recordType: 'TWRDocument' }),
      'saveTWRDocument'
    );
  }

  public async deleteTWRDocument(twrId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'equipmentChunks', `twrdoc_${twrId}`), 'deleteTWRDocument');
  }

  public async saveTestSubmission(sub: TestSubmissionRevision): Promise<boolean> {
    return this.safeSetDoc(
      doc(firestore, 'casChunks', `testsub_${sub.id}`),
      cleanForFirestore({ ...sub, recordType: 'TestSubmissionRevision' }),
      'saveTestSubmission'
    );
  }

  public async deleteTestSubmission(subId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'casChunks', `testsub_${subId}`), 'deleteTestSubmission');
  }

  public async saveEquipmentHistory(entry: EquipmentHistoryEntry): Promise<boolean> {
    return this.safeSetDoc(
      doc(firestore, 'casChunks', `eqhist_${entry.id}`),
      cleanForFirestore({ ...entry, recordType: 'EquipmentHistoryEntry' }),
      'saveEquipmentHistory'
    );
  }

  public async deleteEquipmentHistory(entryId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'casChunks', `eqhist_${entryId}`), 'deleteEquipmentHistory');
  }

  public async saveProjectDocument(docRec: ProjectDocument): Promise<boolean> {
    return this.safeSetDoc(
      doc(firestore, 'projectDocuments', docRec.id),
      cleanForFirestore(docRec),
      'saveProjectDocument'
    );
  }

  public async deleteProjectDocument(docId: string): Promise<boolean> {
    return this.safeDeleteDoc(doc(firestore, 'projectDocuments', docId), 'deleteProjectDocument');
  }

  public async saveDocumentRevision(rev: DocumentRevisionRecord): Promise<boolean> {
    return this.safeSetDoc(
      doc(firestore, 'documentRevisions', rev.id),
      cleanForFirestore(rev),
      'saveDocumentRevision'
    );
  }

  public async saveDriveFolder(folder: DriveFolderRecord): Promise<boolean> {
    return this.safeSetDoc(
      doc(firestore, 'driveFolders', folder.id),
      cleanForFirestore(folder),
      'saveDriveFolder'
    );
  }

  /**
   * Clears all assignments, executions, and approvals from Cloud Firestore (fresh state)
   */
  public async clearAllAssignments(): Promise<void> {
    try {
      console.log('[Firestore] Clearing all assignments, executions, and approvals to fresh zero state...');

      // 1. Delete all assignments docs
      const asgSnap = await getDocs(collection(firestore, 'assignments'));
      for (const d of asgSnap.docs) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeDeleteDoc(d.ref, `clearAsg:${d.id}`);
      }

      // 2. Delete all executions docs
      const execSnap = await getDocs(collection(firestore, 'executions'));
      for (const d of execSnap.docs) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeDeleteDoc(d.ref, `clearExec:${d.id}`);
      }

      // 3. Delete all approvals docs
      const appSnap = await getDocs(collection(firestore, 'approvals'));
      for (const d of appSnap.docs) {
        if (this.isWriteQuotaPaused()) return;
        await this.safeDeleteDoc(d.ref, `clearAppr:${d.id}`);
      }

      console.log('[Firestore] All assignments, executions, and approvals successfully cleared.');
    } catch (err) {
      console.error('[Firestore] Error clearing assignments from Firestore:', err);
    }
  }

  /**
   * Complete clean wipe: purges all projects, buildings, equipment, CAS activities,
   * assignments, executions, approvals, notifications, and non-admin users from Cloud Firestore.
   */
  public async wipeAllDataToZero(adminUser: User, passwordHash: string): Promise<void> {
    try {
      console.log('[Firestore] Purging all collections in Cloud Firestore to clean zero state...');

      const deleteCollectionDocs = async (collectionName: string) => {
        const snap = await getDocs(collection(firestore, collectionName));
        for (const d of snap.docs) {
          if (this.isWriteQuotaPaused()) return;
          await this.safeDeleteDoc(d.ref, `wipe:${collectionName}:${d.id}`);
        }
      };

      await Promise.all([
        deleteCollectionDocs('projects'),
        deleteCollectionDocs('buildings'),
        deleteCollectionDocs('equipment'),
        deleteCollectionDocs('casActivities'),
        deleteCollectionDocs('assignments'),
        deleteCollectionDocs('executions'),
        deleteCollectionDocs('approvals'),
        deleteCollectionDocs('notifications'),
        deleteCollectionDocs('auditLog'),
        deleteCollectionDocs('sessions'),
      ]);

      // Users: delete all non-admin users
      const usersSnap = await getDocs(collection(firestore, 'users'));
      for (const d of usersSnap.docs) {
        if (d.id !== adminUser.id) {
          if (this.isWriteQuotaPaused()) return;
          await this.safeDeleteDoc(d.ref, `wipeUser:${d.id}`);
        }
      }

      // Credentials: delete all non-admin credentials
      const credsSnap = await getDocs(collection(firestore, 'credentials'));
      for (const d of credsSnap.docs) {
        if (d.id !== adminUser.id) {
          if (this.isWriteQuotaPaused()) return;
          await this.safeDeleteDoc(d.ref, `wipeCred:${d.id}`);
        }
      }

      // Preserve clean admin user
      await this.safeSetDoc(
        doc(firestore, 'users', adminUser.id),
        cleanForFirestore({
          ...adminUser,
          projectIds: [],
          primaryProjectId: '',
        }),
        'wipeSeedAdmin'
      );

      // Preserve admin credential
      await this.safeSetDoc(
        doc(firestore, 'credentials', adminUser.id),
        {
          id: adminUser.id,
          passwordHash,
        },
        'wipeSeedAdminCred'
      );

      // Mark meta/init as initialized in clean zero state
      await this.safeSetDoc(
        doc(firestore, 'meta', 'init'),
        {
          initialized: true,
          clean: true,
          version: '2.0',
          projectCount: 0,
          userCount: 1,
          taskCount: 0,
          equipmentCount: 0,
          casCount: 0,
          wipedAt: new Date().toISOString(),
        },
        'wipeSeedMeta'
      );

      console.log('[Firestore] Cloud Firestore successfully purged to clean zero state.');
    } catch (err) {
      console.error('[Firestore] Error wiping Firestore data:', err);
    }
  }
}

export const firestoreService = new FirestoreService();
