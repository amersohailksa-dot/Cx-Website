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
} from '../types';
import { computeEquipmentATPStageWorkflowMap } from '../utils/atpStageWorkflow';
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
  twrDocuments: TWRDocument[];
  projectDocuments: ProjectDocument[];
  testSubmissions: TestSubmissionRevision[];
  equipmentHistory: EquipmentHistoryEntry[];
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
  const [twrDocuments, setTwrDocuments] = useState<TWRDocument[]>([]);
  const [projectDocuments, setProjectDocuments] = useState<ProjectDocument[]>([]);
  const [testSubmissions, setTestSubmissions] = useState<TestSubmissionRevision[]>([]);
  const [equipmentHistory, setEquipmentHistory] = useState<EquipmentHistoryEntry[]>([]);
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

    const filteredEquipment =
      selectedProjectId && selectedProjectId !== 'All'
        ? equipment.filter((e) => e.projectId === selectedProjectId)
        : equipment;

    const filteredTwrs =
      selectedProjectId && selectedProjectId !== 'All'
        ? twrDocuments.filter((t) => t.projectId === selectedProjectId && t.isLatestRevision !== false)
        : twrDocuments.filter((t) => t.isLatestRevision !== false);

    // Derive authoritative per-equipment status live from tasks if equipment doc doesn't yet reflect latest task update
    const isPassStatus = (s: string) =>
      ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed', 'Completed'].includes(s);

    let internalAssigned = 0;
    let internalInProgress = 0;
    let internalPendingReview = 0;
    let internalPassed = 0;
    let internalFailed = 0;
    let internalReturnedOrRetest = 0;
    let readyForConsultantInspection = 0;
    let consultantAssigned = 0;
    let consultantInProgress = 0;
    let consultantPendingReview = 0;
    let consultantPassed = 0;
    let consultantFailed = 0;
    let consultantReturnedOrRetest = 0;
    let fullyPassedAndClosed = 0;

    for (const eq of filteredEquipment) {
      const stageMap = computeEquipmentATPStageWorkflowMap(eq, filteredTasks, approvals, filteredTwrs);
      const stages = Object.values(stageMap);
      const eqTagUpper = (eq.tag || '').trim().toUpperCase();
      const eqAsgs = filteredTasks.filter(
        (a) =>
          a.status !== 'Cancelled' &&
          (a.equipmentId === eq.id || (a.equipmentTag || '').trim().toUpperCase() === eqTagUpper)
      );
      const intAsgs = eqAsgs.filter((a) => (a.testStage || 'Internal') === 'Internal');
      const conAsgs = eqAsgs.filter((a) => a.testStage === 'Consultant');

      const activeInt = intAsgs.filter((a) => a.active !== false);
      const anyStageUnlocked = stages.some((s) => s.consultantUnlocked);
      const anyStageReadyForConsultant = stages.some(
        (s) => s.consultantUnlocked && s.consultantStatus === 'Ready for Inspection — Consultant'
      );

      let intStatus = eq.internalTestStatus || 'Not Started';
      if (intAsgs.length > 0) {
        if (activeInt.some((a) => a.status === 'Submitted for Review')) intStatus = 'Submitted for Internal Review';
        else if (activeInt.some((a) => a.status === 'Returned for Correction')) intStatus = 'Returned for Correction';
        else if (activeInt.some((a) => a.status === 'Retest In Progress')) intStatus = 'Retest Required';
        else if (activeInt.some((a) => a.status === 'In Progress')) intStatus = 'In Progress';
        else if (activeInt.some((a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled')) intStatus = 'Assigned';
        else if (anyStageUnlocked) intStatus = 'Internal Test — Passed';
        else if (intAsgs.some((a) => a.status === 'Retest Required')) intStatus = 'Retest Required';
        else if (intAsgs.some((a) => a.status === 'Failed')) intStatus = 'Internal Test — Failed';
      }

      const activeCon = conAsgs.filter((a) => a.active !== false);
      let conStatus = eq.consultantTestStatus || 'Not Ready';
      if (anyStageUnlocked || conAsgs.length > 0) {
        if (conAsgs.length === 0) {
          conStatus = anyStageUnlocked ? 'Ready for Inspection — Consultant' : 'Not Ready';
        } else if (activeCon.some((a) => a.status === 'Submitted for Review')) conStatus = 'Submitted for Consultant Review';
        else if (activeCon.some((a) => a.status === 'Returned for Correction')) conStatus = 'Returned for Correction';
        else if (activeCon.some((a) => a.status === 'Retest In Progress')) conStatus = 'Retest Required';
        else if (activeCon.some((a) => a.status === 'In Progress')) conStatus = 'In Progress';
        else if (activeCon.some((a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled')) conStatus = 'Assigned';
        else if (anyStageReadyForConsultant) conStatus = 'Ready for Inspection — Consultant';
        else if (conAsgs.some((a) => isPassStatus(a.status))) conStatus = 'Consultant Test — Passed';
        else if (conAsgs.some((a) => a.status === 'Retest Required')) conStatus = 'Retest Required';
        else if (conAsgs.some((a) => a.status === 'Failed')) conStatus = 'Consultant Test — Failed';
        else if (anyStageUnlocked) conStatus = 'Ready for Inspection — Consultant';
      } else {
        conStatus = 'Not Ready';
      }

      if (intStatus === 'Assigned') internalAssigned++;
      else if (intStatus === 'In Progress') internalInProgress++;
      else if (intStatus === 'Submitted for Internal Review') internalPendingReview++;
      else if (intStatus === 'Internal Test — Passed') internalPassed++;
      else if (intStatus === 'Internal Test — Failed') internalFailed++;
      else if (intStatus === 'Returned for Correction' || intStatus === 'Retest Required') internalReturnedOrRetest++;

      if (conStatus === 'Ready for Inspection — Consultant') readyForConsultantInspection++;
      else if (conStatus === 'Assigned') consultantAssigned++;
      else if (conStatus === 'In Progress') consultantInProgress++;
      else if (conStatus === 'Submitted for Consultant Review') consultantPendingReview++;
      else if (conStatus === 'Consultant Test — Passed') consultantPassed++;
      else if (conStatus === 'Consultant Test — Failed') consultantFailed++;
      else if (conStatus === 'Returned for Correction' || conStatus === 'Retest Required') consultantReturnedOrRetest++;

      const phases = eq.atpPhases && eq.atpPhases.length > 0 ? eq.atpPhases : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
      const allRequiredPassed =
        phases.length > 0 &&
        phases.every((p) =>
          p === 'ATP-03'
            ? stageMap['ATP-03:Cx']?.consultantStatus === 'Consultant Test — Passed' ||
              stageMap['ATP-03:TAB']?.consultantStatus === 'Consultant Test — Passed' ||
              stageMap['ATP-03']?.consultantStatus === 'Consultant Test — Passed'
            : stageMap[p]?.consultantStatus === 'Consultant Test — Passed'
        );
      if (allRequiredPassed && conStatus === 'Consultant Test — Passed') {
        fullyPassedAndClosed++;
      }
    }

    const twrUploadedPendingApproval = filteredTwrs.filter(
      (t) =>
        t.approvalStatus === 'Uploaded — Pending Submission' ||
        t.approvalStatus === 'Submitted for Consultant Review'
    ).length;
    const twrApprovedCount = filteredTwrs.filter((t) => t.approvalStatus === 'Consultant Test — Passed').length;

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
      workflowBreakdown: {
        totalEquipment: filteredEquipment.length,
        internalAssigned,
        internalInProgress,
        internalPendingReview,
        internalPassed,
        internalFailed,
        internalReturnedOrRetest,
        readyForConsultantInspection,
        consultantAssigned,
        consultantInProgress,
        consultantPendingReview,
        consultantPassed,
        consultantFailed,
        consultantReturnedOrRetest,
        twrUploadedPendingApproval,
        twrApprovedCount,
        fullyPassedAndClosed,
      },
    };
  }, [tasks, projects, selectedProjectId, casActivities, equipment, twrDocuments]);

  // Authoritative HTTP + SSE + Firestore change-trigger synchronization
  const refreshInFlightRef = React.useRef<boolean>(false);
  const refreshQueuedRef = React.useRef<boolean>(false);
  const refreshTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshAll = async () => {
    if (!user) return;
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    try {
      const [p, u, a, eq, casRes, chkList, twrs, projDocs, subs, execs, apprs, notifs, sysSet] = await Promise.all([
        api.getProjects().catch(() => null),
        api.getUsers().catch(() => null),
        api.getAssignments({ projectId: 'All' }).catch(() => null),
        api.getEquipment().catch(() => null),
        api.getCASActivities({ projectId: 'All', limit: 25000 }).catch(() => null),
        api.getChecklists().catch(() => null),
        api.getTWRDocuments().catch(() => null),
        api.getDocuments().catch(() => null),
        api.getTestSubmissions().catch(() => null),
        api.getExecutions().catch(() => null),
        api.getApprovals().catch(() => null),
        api.getNotifications().catch(() => null),
        api.getSystemSettings().catch(() => null),
      ]);

      if (Array.isArray(p)) setProjects(p);
      if (Array.isArray(u)) setTeamMembers(u);
      if (Array.isArray(a)) {
        const sortedTasks = [...a].sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || ''));
        setTasks(sortedTasks);
      }
      if (Array.isArray(eq)) {
        const eqMap = new Map<string, EquipmentItem>();
        eq.forEach((item: EquipmentItem) => {
          const key = `${item.projectId || ''}__${(item.tag || '').trim().toUpperCase()}`;
          if (!eqMap.has(key)) eqMap.set(key, item);
        });
        setEquipment(Array.from(eqMap.values()));
      }
      if (casRes && Array.isArray(casRes.items)) {
        setCasActivities(casRes.items);
        setTotalCASCount(casRes.total ?? casRes.items.length);
      }
      if (Array.isArray(chkList)) setChecklists(chkList);
      if (Array.isArray(twrs)) {
        setTwrDocuments([...twrs].sort((x, y) => (y.uploadedAt || '').localeCompare(x.uploadedAt || '')));
      }
      if (Array.isArray(projDocs)) {
        setProjectDocuments([...projDocs].sort((x, y) => (y.uploadedAt || '').localeCompare(x.uploadedAt || '')));
      }
      if (Array.isArray(subs)) {
        setTestSubmissions([...subs].sort((x, y) => (y.submittedAt || '').localeCompare(x.submittedAt || '')));
      }
      if (Array.isArray(execs)) setExecutions(execs);
      if (Array.isArray(apprs)) setApprovals(apprs);
      if (Array.isArray(notifs)) {
        setNotifications([...notifs].sort((x, y) => (y.createdAt || '').localeCompare(x.createdAt || '')));
      }
      if (sysSet) setSystemSettings(sysSet);

      setRealtimeConnected(true);
      setLastSyncTime(new Date());
      setLoadingRealtime(false);
    } catch (err) {
      console.error('Refresh all error:', err);
    } finally {
      refreshInFlightRef.current = false;
      if (refreshQueuedRef.current) {
        refreshQueuedRef.current = false;
        refreshAll();
      }
    }
  };

  const scheduleRefreshAll = () => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      refreshAll();
    }, 120);
  };

  // Set up real-time synchronization only when user is authenticated
  useEffect(() => {
    if (!user) {
      setRealtimeConnected(false);
      setTasks([]);
      setProjects([]);
      setTeamMembers([]);
      setNotifications([]);
      setCasActivities([]);
      setEquipment([]);
      setExecutions([]);
      setApprovals([]);
      setChecklists([]);
      setTwrDocuments([]);
      setProjectDocuments([]);
      setTestSubmissions([]);
      setEquipmentHistory([]);
      setTotalCASCount(0);
      setLoadingRealtime(false);
      return;
    }

    setLoadingRealtime(true);
    // Hydrate immediately from authoritative backend API
    refreshAll();

    const unsubs: (() => void)[] = [];

    // Lightweight Firestore change-trigger listeners (skip initial snapshot so stale Firestore
    // records can never overwrite authoritative backend state or resurrect deleted tasks)
    try {
      let initialAsgSnapshot = true;
      const unsubAssignments = onSnapshot(
        collection(db, 'assignments'),
        () => {
          if (initialAsgSnapshot) {
            initialAsgSnapshot = false;
            return;
          }
          scheduleRefreshAll();
        },
        (error) => {
          console.warn('[Firestore Realtime] assignments listener notice:', error.message);
          try {
            handleFirestoreError(error, OperationType.GET, 'assignments');
          } catch {
            // caught
          }
        }
      );
      unsubs.push(unsubAssignments);

      let initialSysSnapshot = true;
      const unsubSys = onSnapshot(
        doc(db, 'systemSettings', 'global'),
        () => {
          if (initialSysSnapshot) {
            initialSysSnapshot = false;
            return;
          }
          scheduleRefreshAll();
        },
        (error) => {
          console.warn('[Firestore Realtime] systemSettings listener notice:', error.message);
        }
      );
      unsubs.push(unsubSys);
    } catch (err) {
      console.warn('[Firestore Realtime] Listener setup notice:', err);
    }

    // Primary real-time channel: SSE server event stream for instant authoritative updates
    let sseSource: EventSource | null = null;
    try {
      sseSource = new EventSource('/api/realtime');
      sseSource.onopen = () => {
        setRealtimeConnected(true);
      };
      sseSource.addEventListener('mep_event', (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed && parsed.type) {
            scheduleRefreshAll();
            broadcastRefresh();
            setLastSyncTime(new Date());
          }
        } catch {
          // non-fatal
        }
      });
      sseSource.onerror = () => {
        // SSE auto-reconnects
      };
    } catch {
      // SSE optional fallback
    }

    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      unsubs.forEach((unsub) => {
        try {
          unsub();
        } catch {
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
  }, [user?.id]);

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
        twrDocuments,
        projectDocuments,
        testSubmissions,
        equipmentHistory,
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
