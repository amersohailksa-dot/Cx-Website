import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../services/firebase';
import { useAuth } from './AuthContext';
import {
  AdminApproval,
  CASActivity,
  Checklist,
  DashboardMetrics,
  DisciplineType,
  EquipmentItem,
  NotificationItem,
  Project,
  SystemSettings,
  TaskAssignment,
  TestExecution,
  User,
} from '../types';
import { api } from '../services/api';

interface RealtimeContextType {
  // Real-time collections
  tasks: TaskAssignment[];
  projects: Project[];
  teamMembers: User[];
  notifications: NotificationItem[];
  systemSettings: SystemSettings | null;
  metrics: DashboardMetrics | null;
  casActivities: CASActivity[];
  equipment: EquipmentItem[];
  executions: TestExecution[];
  approvals: AdminApproval[];
  checklists: Checklist[];
  totalCASCount: number;

  // Connection & Activity
  realtimeConnected: boolean;
  lastSyncTime: Date | null;
  loadingRealtime: boolean;

  // Helpers
  refreshAll: () => Promise<void>;
}

const RealtimeContext = createContext<RealtimeContextType | undefined>(undefined);

export const RealtimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, selectedProjectId, broadcastRefresh } = useAuth();

  const [tasks, setTasks] = useState<TaskAssignment[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [teamMembers, setTeamMembers] = useState<User[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(null);
  const [casActivities, setCasActivities] = useState<CASActivity[]>([]);
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [executions, setExecutions] = useState<TestExecution[]>([]);
  const [approvals, setApprovals] = useState<AdminApproval[]>([]);
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [totalCASCount, setTotalCASCount] = useState<number>(0);

  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [loadingRealtime, setLoadingRealtime] = useState<boolean>(true);

  // Compute live dashboard metrics from tasks & projects in real time
  const metrics = useMemo<DashboardMetrics>(() => {
    const filteredTasks =
      selectedProjectId && selectedProjectId !== 'All'
        ? tasks.filter((t) => t.projectId === selectedProjectId)
        : tasks;

    const filteredCAS =
      selectedProjectId && selectedProjectId !== 'All'
        ? casActivities.filter((c) => c.projectId === selectedProjectId)
        : casActivities;

    const totalProjects = projects.filter((p) => !p.archived).length;
    const todayStr = new Date().toISOString().split('T')[0];

    const totalAssigned = filteredTasks.filter((a) => a.active !== false && a.status === 'Assigned').length;
    const totalInProgress = filteredTasks.filter((a) => a.active !== false && a.status === 'In Progress').length;
    const totalSubmittedForReview = filteredTasks.filter(
      (a) => a.active !== false && a.status === 'Submitted for Review'
    ).length;
    const totalApprovedPass = filteredTasks.filter(
      (a) => a.status === 'Completed–Pass'
    ).length;
    const totalApprovedFail = filteredTasks.filter(
      (a) => a.status === 'Failed'
    ).length;
    const totalRescheduled = filteredTasks.filter(
      (a) => a.status === 'Rescheduled' || a.status === 'Reschedule Requested'
    ).length;
    const totalRetestRequired = filteredTasks.filter(
      (a) => a.status === 'Retest Required' || a.status === 'Retest In Progress'
    ).length;
    const todayTests = filteredTasks.filter((a) => a.scheduledDate === todayStr).length;
    const totalOverdue = filteredTasks.filter(
      (a) =>
        a.active !== false &&
        (a.status === 'Assigned' || a.status === 'In Progress') &&
        a.scheduledDate < todayStr
    ).length;
    const totalCriticalHigh = filteredTasks.filter(
      (a) => (a.priority === 'Critical' || a.priority === 'High') && a.status !== 'Completed–Pass'
    ).length;

    const totalPlannedActivities = Math.max(filteredCAS.length, filteredTasks.length);
    const totalPending = Math.max(0, totalPlannedActivities - (totalApprovedPass + totalApprovedFail));
    const overallCompletionPercentage =
      totalPlannedActivities > 0
        ? Math.round((totalApprovedPass / totalPlannedActivities) * 1000) / 10
        : 0;

    // Discipline breakdown: strictly Mechanical, Electrical, ICT & Life Safety
    const disciplines: DisciplineType[] = ['Mechanical', 'Electrical', 'ICT'];
    const disciplineBreakdown = disciplines.map((disc) => {
      const isDiscMatch = (itemDisc: string) => {
        if (disc === 'ICT') {
          return itemDisc === 'ICT' || itemDisc === 'ICT & Life Safety' || itemDisc === 'ELV';
        }
        return itemDisc === disc;
      };

      const discTasks = filteredTasks.filter((t) => isDiscMatch(t.discipline));
      const discCAS = filteredCAS.filter((c) => isDiscMatch(c.discipline));
      const totalActivities = Math.max(discCAS.length, discTasks.length);

      const passed = discTasks.filter((t) => t.status === 'Completed–Pass').length;
      const failed = discTasks.filter((t) => t.status === 'Failed').length;
      const assigned = discTasks.filter((t) => t.status === 'Assigned').length;
      const inProgress = discTasks.filter((t) => t.status === 'In Progress').length;
      const submitted = discTasks.filter((t) => t.status === 'Submitted for Review').length;
      return {
        discipline: disc,
        totalActivities,
        assigned,
        inProgress,
        submitted,
        approvedPass: passed,
        approvedFail: failed,
        completionPercentage: totalActivities > 0 ? Math.round((passed / totalActivities) * 100) : 0,
      };
    });

    return {
      totalProjects,
      totalPlannedActivities,
      totalAssigned,
      totalInProgress,
      totalSubmittedForReview,
      totalApprovedPass,
      totalApprovedFail,
      totalPending,
      totalRescheduled,
      totalRetestRequired,
      totalOverdue,
      totalCriticalHigh,
      todayTests,
      overallCompletionPercentage,
      disciplineBreakdown,
    };
  }, [tasks, projects, selectedProjectId, casActivities]);

  // Set up real-time listeners only when user is authenticated
  useEffect(() => {
    if (!user) {
      setRealtimeConnected(false);
      return;
    }

    const unsubs: (() => void)[] = [];

    try {
      // 1. Live Task Assignments (Tasks)
      const assignmentsPath = 'assignments';
      const unsubAssignments = onSnapshot(
        collection(db, assignmentsPath),
        (snapshot) => {
          const list: TaskAssignment[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as TaskAssignment;
            if (data.id) list.push(data);
          });
          // Sort with newest on top
          list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setTasks(list);
          setRealtimeConnected(true);
          setLastSyncTime(new Date());
          broadcastRefresh();
        },
        (error) => {
          console.warn('[Firestore Realtime] assignments listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, assignmentsPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubAssignments);

      // 2. Live Projects
      const projectsPath = 'projects';
      const unsubProjects = onSnapshot(
        collection(db, projectsPath),
        (snapshot) => {
          const list: Project[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Project;
            if (data.id) list.push(data);
          });
          setProjects(list);
          setLastSyncTime(new Date());
          broadcastRefresh();
        },
        (error) => {
          console.warn('[Firestore Realtime] projects listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, projectsPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubProjects);

      // 3. Live Team Members (Users)
      const usersPath = 'users';
      const unsubUsers = onSnapshot(
        collection(db, usersPath),
        (snapshot) => {
          const list: User[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as User;
            if (data.id) list.push(data);
          });
          setTeamMembers(list);
          setLastSyncTime(new Date());
          broadcastRefresh();
        },
        (error) => {
          console.warn('[Firestore Realtime] users listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, usersPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubUsers);

      // 4. Live Notifications
      const notifsPath = 'notifications';
      const unsubNotifs = onSnapshot(
        collection(db, notifsPath),
        (snapshot) => {
          const list: NotificationItem[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as NotificationItem;
            // Only include notifications for current user or admin
            if (data.userId === user.id || (user.role === 'admin' && data.type?.includes('admin'))) {
              list.push(data);
            }
          });
          list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setNotifications(list);
          setLastSyncTime(new Date());
        },
        (error) => {
          console.warn('[Firestore Realtime] notifications listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, notifsPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubNotifs);

      // 5. Live System Settings
      const sysSettingsPath = 'systemSettings';
      const unsubSys = onSnapshot(
        doc(db, sysSettingsPath, 'global'),
        (snapshot) => {
          if (snapshot.exists()) {
            setSystemSettings(snapshot.data() as SystemSettings);
            setLastSyncTime(new Date());
          }
        },
        (error) => {
          console.warn('[Firestore Realtime] systemSettings listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, sysSettingsPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubSys);

      // 6. Live CAS Activities (Chunked / Individual docs)
      const casPath = 'casActivities';
      const unsubCAS = onSnapshot(
        collection(db, casPath),
        (snapshot) => {
          const casMap = new Map<string, CASActivity>();
          // 1. Chunks first
          snapshot.forEach((d) => {
            const data = d.data();
            if (Array.isArray(data.items)) {
              for (const it of data.items) {
                if (it && it.id) {
                  casMap.set(it.id, it as CASActivity);
                }
              }
            }
          });
          // 2. Individual documents override chunks
          snapshot.forEach((d) => {
            const data = d.data();
            if (!Array.isArray(data.items) && (data.id || d.id)) {
              const id = data.id || d.id;
              const incoming = { ...data, id } as CASActivity;
              casMap.set(id, incoming);
              // Also sync matching chunk entry if it had a different id format
              if (incoming.equipmentTag && incoming.atpCode) {
                const normTag = incoming.equipmentTag.trim().toUpperCase();
                for (const [key, existing] of casMap.entries()) {
                  if (
                    key !== id &&
                    (existing.equipmentTag || '').trim().toUpperCase() === normTag &&
                    existing.atpCode === incoming.atpCode &&
                    (!incoming.projectId || !existing.projectId || incoming.projectId === existing.projectId)
                  ) {
                    casMap.set(key, { ...existing, status: incoming.status, activeAssignmentId: incoming.activeAssignmentId });
                  }
                }
              }
            }
          });
          // Deduplicate by logical key: (projectId, equipmentTag, atpCode, atpSubType)
          const uniqueCASMap = new Map<string, CASActivity>();
          for (const item of casMap.values()) {
            if (!item || !item.equipmentTag) continue;
            const tag = item.equipmentTag.trim().toUpperCase();
            const subType = item.atpSubType || '';
            const logicalKey = `${item.projectId || ''}__${tag}__${item.atpCode}__${subType}`;

            if (!uniqueCASMap.has(logicalKey)) {
              uniqueCASMap.set(logicalKey, item);
            } else {
              // Prefer non-planned or active record if duplicate exists
              const existing = uniqueCASMap.get(logicalKey)!;
              if (item.status !== 'Planned' && existing.status === 'Planned') {
                uniqueCASMap.set(logicalKey, item);
              }
            }
          }
          const allCAS = Array.from(uniqueCASMap.values());
          setCasActivities(allCAS);
          setTotalCASCount(allCAS.length);
          setLastSyncTime(new Date());
        },
        (error) => {
          console.warn('[Firestore Realtime] CAS listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, casPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubCAS);

      // 7. Live Equipment (Deduplicated strictly by unique equipment identity)
      const eqPath = 'equipment';
      const unsubEquipment = onSnapshot(
        collection(db, eqPath),
        (snapshot) => {
          const eqMap = new Map<string, EquipmentItem>();
          // 1. Chunks first
          snapshot.forEach((d) => {
            const data = d.data();
            if (Array.isArray(data.items)) {
              for (const it of data.items) {
                if (it && (it.tag || it.id)) {
                  const key = (it.tag || '').trim().toUpperCase() || it.id;
                  eqMap.set(key, it as EquipmentItem);
                }
              }
            }
          });
          // 2. Individual documents override chunks
          snapshot.forEach((d) => {
            const data = d.data();
            if (!Array.isArray(data.items) && (data.tag || data.id)) {
              const key = (data.tag || '').trim().toUpperCase() || data.id;
              eqMap.set(key, { ...data, id: data.id || d.id } as EquipmentItem);
            }
          });
          const allEq = Array.from(eqMap.values());
          setEquipment(allEq);
          setLastSyncTime(new Date());
        },
        (error) => {
          console.warn('[Firestore Realtime] Equipment listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, eqPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubEquipment);

      // 8. Live Executions
      const execPath = 'executions';
      const unsubExecutions = onSnapshot(
        collection(db, execPath),
        (snapshot) => {
          const allExecs: TestExecution[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as TestExecution;
            if (data.id) allExecs.push(data);
          });
          setExecutions(allExecs);
          setLastSyncTime(new Date());
        },
        (error) => {
          console.warn('[Firestore Realtime] Executions listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, execPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubExecutions);

      // 9. Live Approvals
      const apprPath = 'approvals';
      const unsubApprovals = onSnapshot(
        collection(db, apprPath),
        (snapshot) => {
          const allApprs: AdminApproval[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as AdminApproval;
            if (data.id) allApprs.push(data);
          });
          setApprovals(allApprs);
          setLastSyncTime(new Date());
        },
        (error) => {
          console.warn('[Firestore Realtime] Approvals listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, apprPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubApprovals);

      // 10. Live Checklists
      const chkPath = 'checklists';
      const unsubChecklists = onSnapshot(
        collection(db, chkPath),
        (snapshot) => {
          const allChks: Checklist[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Checklist;
            if (data.id) allChks.push(data);
          });
          allChks.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setChecklists(allChks);
          setLastSyncTime(new Date());
        },
        (error) => {
          console.warn('[Firestore Realtime] Checklists listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, chkPath);
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubChecklists);

      setLoadingRealtime(false);
    } catch (err) {
      console.error('[Firestore Realtime] Fatal listener error:', err);
      setRealtimeConnected(false);
    }

    // Dual-channel real-time bridge: Also connect to SSE server event stream for instant pushes
    let sseSource: EventSource | null = null;
    try {
      sseSource = new EventSource('/api/realtime');
      sseSource.addEventListener('mep_event', (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed && parsed.type) {
            broadcastRefresh();
            setLastSyncTime(new Date());
          }
        } catch (e) {
          // non-fatal
        }
      });
      sseSource.onerror = () => {
        // SSE auto-reconnects
      };
    } catch (e) {
      // SSE optional fallback
    }

    return () => {
      unsubs.forEach((unsub) => {
        try {
          unsub();
        } catch (e) {
          // ignore cleanup errors
        }
      });
      if (sseSource) {
        try {
          sseSource.close();
        } catch {
          // ignore
        }
      }
    };
  }, [user]);

  // Initial HTTP baseline hydration
  const refreshAll = async () => {
    try {
      const [p, u, a, eq, chkList] = await Promise.all([
        api.getProjects().catch(() => []),
        api.getUsers().catch(() => []),
        api.getAssignments().catch(() => []),
        api.getEquipment().catch(() => []),
        api.getChecklists().catch(() => []),
      ]);
      setProjects(p);
      setTeamMembers(u);
      setTasks(a);
      // Deduplicate equipment baseline
      const eqMap = new Map<string, EquipmentItem>();
      (eq || []).forEach((item: EquipmentItem) => {
        const key = `${item.projectId || ''}__${(item.tag || '').trim().toUpperCase()}`;
        if (!eqMap.has(key)) eqMap.set(key, item);
      });
      setEquipment(Array.from(eqMap.values()));
      if (Array.isArray(chkList) && chkList.length > 0) {
        setChecklists(chkList);
      }
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('Refresh all error:', err);
    }
  };

  return (
    <RealtimeContext.Provider
      value={{
        tasks,
        projects,
        teamMembers,
        notifications,
        systemSettings,
        metrics,
        casActivities,
        equipment,
        executions,
        approvals,
        checklists,
        totalCASCount,
        realtimeConnected,
        lastSyncTime,
        loadingRealtime,
        refreshAll,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  );
};

export const useRealtime = () => {
  const context = useContext(RealtimeContext);
  if (!context) {
    throw new Error('useRealtime must be used within a RealtimeProvider');
  }
  return context;
};
