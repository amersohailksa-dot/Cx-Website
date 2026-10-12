import { initializeApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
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
  EquipmentItem,
  NotificationItem,
  Project,
  SystemSettings,
  TaskAssignment,
  TestExecution,
  User,
  UserSettings,
  canonicalTag,
  parseCASNumber,
} from '../src/types.js';

// Load Firebase configuration
const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));

export const firebaseApp = initializeApp(firebaseConfig);
export const firestore = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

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

      console.log(
        `[Firestore] Successfully loaded from Cloud Firestore: ${users.length} users, ${projects.length} projects, ${assignments.length} tasks, ${equipment.length} equipment units, ${Object.keys(userSettings).length} user settings.`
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
        await setDoc(doc(firestore, 'projects', p.id), p);
      }

      // 2. Save Buildings
      for (const b of state.buildings) {
        await setDoc(doc(firestore, 'buildings', b.id), b);
      }

      // 3. Save Users
      for (const u of state.users) {
        await setDoc(doc(firestore, 'users', u.id), u);
      }

      // 4. Save Credentials
      for (const [userId, hash] of Object.entries(state.userCredentials)) {
        await setDoc(doc(firestore, 'credentials', userId), { id: userId, passwordHash: hash });
      }

      // 5. Save Checklists
      for (const c of state.checklists) {
        await setDoc(doc(firestore, 'checklists', c.id), c);
      }

      // 6. Save Assignments (Tasks)
      for (const a of state.assignments) {
        await setDoc(doc(firestore, 'assignments', a.id), a);
      }

      // 7. Save Executions
      for (const e of state.executions) {
        await setDoc(doc(firestore, 'executions', e.id), e);
      }

      // 8. Save Approvals
      for (const app of state.approvals) {
        await setDoc(doc(firestore, 'approvals', app.id), app);
      }

      // 9. Save Notifications
      for (const n of state.notifications) {
        await setDoc(doc(firestore, 'notifications', n.id), n);
      }

      // 10. Save Audit Log
      for (const l of state.auditLog) {
        await setDoc(doc(firestore, 'auditLog', l.id), l);
      }

      // 11. Save System Settings
      if (state.systemSettings) {
        await setDoc(doc(firestore, 'systemSettings', 'global'), state.systemSettings);
      }

      // 12. Save User Settings
      for (const [userId, us] of Object.entries(state.userSettings)) {
        await setDoc(doc(firestore, 'userSettings', userId), us);
      }

      // 13. Save Equipment in Chunks
      await this.saveEquipmentChunks(state.equipment);

      // 14. Save CAS Activities in Chunks
      await this.saveCASChunks(state.casActivities);

      // 15. Set Initialized Flag
      await setDoc(doc(firestore, 'meta', 'init'), {
        initialized: true,
        version: '1.0',
        seededAt: new Date().toISOString(),
        projectCount: state.projects.length,
        userCount: state.users.length,
        taskCount: state.assignments.length,
        equipmentCount: state.equipment.length,
      });

      console.log('[Firestore] Cloud Firestore database successfully initialized and permanently persisted!');
    } catch (err) {
      console.error('[Firestore] Error seeding initial data:', err);
    }
  }

  // Equipment chunking
  public async saveEquipmentChunks(equipment: EquipmentItem[]): Promise<void> {
    try {
      const chunkCount = Math.ceil(equipment.length / EQUIPMENT_CHUNK_SIZE) || 1;
      for (let i = 0; i < chunkCount; i++) {
        const slice = equipment.slice(i * EQUIPMENT_CHUNK_SIZE, (i + 1) * EQUIPMENT_CHUNK_SIZE);
        await setDoc(doc(firestore, 'equipment', `chunk_${i}`), {
          chunkIndex: i,
          itemCount: slice.length,
          items: cleanForFirestore(slice),
          updatedAt: new Date().toISOString(),
        });
      }
      // Delete any leftover older chunks beyond chunkCount, or lingering individual docs
      const existing = await getDocs(collection(firestore, 'equipment'));
      for (const d of existing.docs) {
        if (d.id.startsWith('chunk_')) {
          const idx = parseInt(d.id.replace('chunk_', ''), 10);
          if (!isNaN(idx) && idx >= chunkCount) {
            await deleteDoc(d.ref);
          }
        } else {
          // Lingering individual doc - remove it to maintain single source of truth in chunks
          await deleteDoc(d.ref).catch(() => {});
        }
      }
    } catch (err) {
      console.error('[Firestore] Error saving equipment chunks:', err);
    }
  }

  // CAS Activities chunking
  public async saveCASChunks(activities: CASActivity[]): Promise<void> {
    try {
      const sorted = [...activities].sort((a, b) => {
        const numA = parseCASNumber(a.activityNumber);
        const numB = parseCASNumber(b.activityNumber);
        if (numA !== numB) return numA - numB;
        return (a.activityNumber || '').localeCompare(b.activityNumber || '');
      });
      const chunkCount = Math.ceil(sorted.length / CAS_CHUNK_SIZE) || 1;
      for (let i = 0; i < chunkCount; i++) {
        const slice = sorted.slice(i * CAS_CHUNK_SIZE, (i + 1) * CAS_CHUNK_SIZE);
        await setDoc(doc(firestore, 'casActivities', `chunk_${i}`), {
          chunkIndex: i,
          itemCount: slice.length,
          items: cleanForFirestore(slice),
          updatedAt: new Date().toISOString(),
        });
      }
      // Delete any leftover older chunks beyond chunkCount, and remove lingering individual docs
      const existing = await getDocs(collection(firestore, 'casActivities'));
      for (const d of existing.docs) {
        if (d.id.startsWith('chunk_')) {
          const idx = parseInt(d.id.replace('chunk_', ''), 10);
          if (!isNaN(idx) && idx >= chunkCount) {
            await deleteDoc(d.ref);
          }
        } else {
          // Lingering individual doc - remove it to maintain single source of truth in chunks
          await deleteDoc(d.ref).catch(() => {});
        }
      }
    } catch (err) {
      console.error('[Firestore] Error saving CAS chunks:', err);
    }
  }

  // Granular Real-time Mutation Handlers
  public async saveProject(project: Project): Promise<void> {
    try {
      await setDoc(doc(firestore, 'projects', project.id), project);
    } catch (err) {
      console.error('[Firestore] Error saving project:', err);
    }
  }

  public async deleteProject(projectId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'projects', projectId));
    } catch (err) {
      console.error('[Firestore] Error deleting project:', err);
    }
  }

  public async saveBuilding(building: BuildingArea): Promise<void> {
    try {
      await setDoc(doc(firestore, 'buildings', building.id), building);
    } catch (err) {
      console.error('[Firestore] Error saving building:', err);
    }
  }

  public async deleteBuilding(buildingId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'buildings', buildingId));
    } catch (err) {
      console.error('[Firestore] Error deleting building:', err);
    }
  }

  public async saveUser(user: User): Promise<void> {
    try {
      await setDoc(doc(firestore, 'users', user.id), user);
    } catch (err) {
      console.error('[Firestore] Error saving user:', err);
    }
  }

  public async deleteUser(userId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'users', userId));
    } catch (err) {
      console.error('[Firestore] Error deleting user:', err);
    }
  }

  public async saveCredential(userId: string, passwordHash: string): Promise<void> {
    try {
      await setDoc(doc(firestore, 'credentials', userId), { id: userId, passwordHash });
    } catch (err) {
      console.error('[Firestore] Error saving credentials:', err);
    }
  }

  public async deleteCredential(userId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'credentials', userId));
    } catch (err) {
      console.error('[Firestore] Error deleting credentials:', err);
    }
  }

  public async saveSession(token: string, session: { userId: string; createdAt: number }): Promise<void> {
    try {
      await setDoc(doc(firestore, 'sessions', token), session);
    } catch (err) {
      console.warn('[Firestore] Notice saving session:', err);
    }
  }

  public async deleteSession(token: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'sessions', token));
    } catch (err) {
      console.warn('[Firestore] Notice deleting session:', err);
    }
  }

  public async saveAssignment(asg: TaskAssignment): Promise<void> {
    try {
      await setDoc(doc(firestore, 'assignments', asg.id), cleanForFirestore(asg));
    } catch (err) {
      console.error('[Firestore] Error saving assignment:', err);
    }
  }

  public async deleteAssignment(assignmentId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'assignments', assignmentId));
    } catch (err) {
      console.error('[Firestore] Error deleting assignment:', err);
    }
  }

  public async saveCASActivity(cas: CASActivity): Promise<void> {
    try {
      await setDoc(doc(firestore, 'casActivities', cas.id), cleanForFirestore(cas));
    } catch (err) {
      console.error('[Firestore] Error saving CAS activity:', err);
    }
  }

  public async deleteCASActivity(casId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'casActivities', casId));
    } catch (err) {
      console.error('[Firestore] Error deleting CAS activity:', err);
    }
  }

  public async saveEquipment(eq: EquipmentItem): Promise<void> {
    try {
      await setDoc(doc(firestore, 'equipment', eq.id), cleanForFirestore(eq));
    } catch (err) {
      console.error('[Firestore] Error saving equipment item:', err);
    }
  }

  public async deleteEquipment(eqId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'equipment', eqId));
    } catch (err) {
      console.error('[Firestore] Error deleting equipment item:', err);
    }
  }

  public async saveExecution(exec: TestExecution): Promise<void> {
    try {
      await setDoc(doc(firestore, 'executions', exec.id), cleanForFirestore(exec));
    } catch (err) {
      console.error('[Firestore] Error saving test execution:', err);
    }
  }

  public async deleteExecution(executionId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'executions', executionId));
    } catch (err) {
      console.error('[Firestore] Error deleting test execution:', err);
    }
  }

  public async saveApproval(approval: AdminApproval): Promise<void> {
    try {
      await setDoc(doc(firestore, 'approvals', approval.id), cleanForFirestore(approval));
    } catch (err) {
      console.error('[Firestore] Error saving approval:', err);
    }
  }

  public async deleteApproval(approvalId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'approvals', approvalId));
    } catch (err) {
      console.error('[Firestore] Error deleting approval:', err);
    }
  }

  public async saveChecklist(checklist: Checklist): Promise<void> {
    try {
      await setDoc(doc(firestore, 'checklists', checklist.id), cleanForFirestore(checklist));
    } catch (err) {
      console.error('[Firestore] Error saving checklist:', err);
    }
  }

  public async deleteChecklist(checklistId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'checklists', checklistId));
    } catch (err) {
      console.error('[Firestore] Error deleting checklist:', err);
    }
  }

  public async saveUserSettings(userId: string, settings: UserSettings): Promise<void> {
    try {
      await setDoc(doc(firestore, 'userSettings', userId), cleanForFirestore(settings));
    } catch (err) {
      console.error('[Firestore] Error saving user settings:', err);
    }
  }

  public async saveSystemSettings(settings: SystemSettings): Promise<void> {
    try {
      await setDoc(doc(firestore, 'systemSettings', 'global'), cleanForFirestore(settings));
    } catch (err) {
      console.error('[Firestore] Error saving system settings:', err);
    }
  }

  public async saveNotification(notification: NotificationItem): Promise<void> {
    try {
      await setDoc(doc(firestore, 'notifications', notification.id), cleanForFirestore(notification));
    } catch (err) {
      console.error('[Firestore] Error saving notification:', err);
    }
  }

  public async deleteNotification(notificationId: string): Promise<void> {
    try {
      await deleteDoc(doc(firestore, 'notifications', notificationId));
    } catch (err) {
      console.error('[Firestore] Error deleting notification:', err);
    }
  }

  public async saveAuditLog(entry: AuditLogEntry): Promise<void> {
    try {
      await setDoc(doc(firestore, 'auditLog', entry.id), cleanForFirestore(entry));
    } catch (err) {
      console.error('[Firestore] Error saving audit log entry:', err);
    }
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
        await deleteDoc(d.ref);
      }

      // 2. Delete all executions docs
      const execSnap = await getDocs(collection(firestore, 'executions'));
      for (const d of execSnap.docs) {
        await deleteDoc(d.ref);
      }

      // 3. Delete all approvals docs
      const appSnap = await getDocs(collection(firestore, 'approvals'));
      for (const d of appSnap.docs) {
        await deleteDoc(d.ref);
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
          await deleteDoc(d.ref);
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
          await deleteDoc(d.ref);
        }
      }

      // Credentials: delete all non-admin credentials
      const credsSnap = await getDocs(collection(firestore, 'credentials'));
      for (const d of credsSnap.docs) {
        if (d.id !== adminUser.id) {
          await deleteDoc(d.ref);
        }
      }

      // Preserve clean admin user
      await setDoc(doc(firestore, 'users', adminUser.id), {
        ...adminUser,
        projectIds: [],
        primaryProjectId: '',
      });

      // Preserve admin credential
      await setDoc(doc(firestore, 'credentials', adminUser.id), {
        id: adminUser.id,
        passwordHash,
      });

      // Mark meta/init as initialized in clean zero state
      await setDoc(doc(firestore, 'meta', 'init'), {
        initialized: true,
        clean: true,
        version: '2.0',
        projectCount: 0,
        userCount: 1,
        taskCount: 0,
        equipmentCount: 0,
        casCount: 0,
        wipedAt: new Date().toISOString(),
      });

      console.log('[Firestore] Cloud Firestore successfully purged to clean zero state.');
    } catch (err) {
      console.error('[Firestore] Error wiping Firestore data:', err);
    }
  }
}

export const firestoreService = new FirestoreService();
