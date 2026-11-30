import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDownUp,
  BarChart2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  History,
  Layers,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Unlock,
  Wrench,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import {
  ATPCode,
  ATPSubType,
  CASActivity,
  ConsultantTestStatus,
  Discipline,
  EquipmentHistoryEntry,
  EquipmentItem,
  InternalTestStatus,
  OverallEquipmentStatus,
  TWRDocument,
  TaskAssignment,
  TestStage,
  TestSubmissionRevision,
} from '../types';
import { computeEquipmentATPStageWorkflowMap } from '../utils/atpStageWorkflow';

interface EquipmentViewerProps {
  initialEquipmentId?: string | null;
  onClearInitialEquipment?: () => void;
  onAssignEquipment?: (
    equipmentId: string,
    testStage?: TestStage,
    atpCode?: ATPCode,
    atpSubType?: ATPSubType
  ) => void;
}

export const EquipmentViewer: React.FC<EquipmentViewerProps> = ({
  initialEquipmentId,
  onClearInitialEquipment,
  onAssignEquipment,
}) => {
  const { selectedProjectId, projects, triggerRefresh } = useAuth();
  const {
    equipment: liveEquipment,
    tasks: liveTasks,
    casActivities: liveCAS,
    twrDocuments: liveTwrs,
    approvals: liveApprovals,
    realtimeConnected,
    lastSyncTime,
  } = useRealtime();

  const [equipmentList, setEquipmentList] = useState<EquipmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Search
  const [search, setSearch] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('All');
  const [systemFilter, setSystemFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [progressFilter, setProgressFilter] = useState<string>('All'); // 'All' | 'zero' | 'in_progress' | 'completed'
  const [sortBy, setSortBy] = useState<string>('tag'); // 'tag' | 'progress_desc' | 'progress_asc' | 'discipline'
  const [displayLimit, setDisplayLimit] = useState<number>(100);

  // Selected Equipment Drawer
  const [selectedEqId, setSelectedEqId] = useState<string | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<{
    equipment: EquipmentItem;
    cas: CASActivity[];
    assignments: TaskAssignment[];
    twrDocuments?: TWRDocument[];
    testSubmissions?: TestSubmissionRevision[];
    history?: EquipmentHistoryEntry[];
  } | null>(null);
  const [loadingDrawer, setLoadingDrawer] = useState(false);
  const [twrPreviewModal, setTwrPreviewModal] = useState<{ doc: TWRDocument; blobUrl: string } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);

  const activeProject = projects.find((p) => p.id === selectedProjectId) || {
    id: selectedProjectId || '',
    name: projects.length === 0 ? 'No Active Projects' : 'All Projects',
  };

  const loadEquipment = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getEquipment({
        projectId: selectedProjectId !== 'All' ? selectedProjectId : undefined,
        discipline: disciplineFilter !== 'All' ? disciplineFilter : undefined,
        search: search.trim() ? search.trim() : undefined,
      });
      setEquipmentList(data);
    } catch (err: any) {
      console.error('Failed to load equipment:', err);
      setError(err.message || 'Failed to load equipment list');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEquipment();
  }, [selectedProjectId, disciplineFilter, search, triggerRefresh]);

  // Synchronize base list when liveEquipment arrives (unconditional to sync empty array)
  useEffect(() => {
    if (liveEquipment) {
      setEquipmentList(liveEquipment);
      setLoading(false);
    }
  }, [liveEquipment]);

  // Helper to normalize discipline strings dynamically from CAS sheet
  const normalizeDiscipline = (disc?: string): 'Mechanical' | 'Electrical' | 'ICT' => {
    if (!disc) return 'Mechanical';
    const d = disc.toLowerCase();
    if (d.includes('mech') || d.includes('hvac') || d.includes('plumb') || d.includes('drain')) return 'Mechanical';
    if (d.includes('elec') || d.includes('power') || d.includes('switch') || d.includes('light')) return 'Electrical';
    if (
      d.includes('ict') ||
      d.includes('life') ||
      d.includes('safety') ||
      d.includes('fire') ||
      d.includes('elv') ||
      d.includes('bms') ||
      d.includes('telecom') ||
      d.includes('network') ||
      d.includes('cctv')
    ) {
      return 'ICT';
    }
    return 'Mechanical';
  };

  // Real-time enrichment: dynamically recalculate progress % and phase statuses from live Firestore tasks and CAS
  const enrichedEquipment = useMemo(() => {
    const rawList = liveEquipment || equipmentList;
    const projFiltered =
      selectedProjectId && selectedProjectId !== 'All'
        ? rawList.filter((e) => e.projectId === selectedProjectId)
        : rawList;

    // Deduplicate equipment strictly by unique equipment tag so each unit is counted exactly once
    const dedupedList: EquipmentItem[] = [];
    const seenKeys = new Set<string>();
    for (const item of projFiltered) {
      const tagKey = (item.tag || '').trim().toUpperCase();
      const key = tagKey || item.id;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        dedupedList.push(item);
      }
    }

    return dedupedList.map((eq) => {
      const phases =
        eq.atpPhases && eq.atpPhases.length > 0
          ? eq.atpPhases
          : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
      const totalPhases = phases.length;

      // Real-time task assignments for this equipment (isolated to project, non-cancelled)
      const eqTag = (eq.tag || '').trim().toUpperCase();
      const eqTasks = (liveTasks || []).filter(
        (t) =>
          (!eq.projectId || !t.projectId || t.projectId === eq.projectId) &&
          (t.equipmentId === eq.id || (t.equipmentTag || '').trim().toUpperCase() === eqTag) &&
          t.status !== 'Cancelled'
      );

      // Real-time CAS activities for this equipment (isolated to project)
      const eqCAS = (liveCAS || []).filter(
        (c) =>
          (!eq.projectId || !c.projectId || c.projectId === eq.projectId) &&
          (c.equipmentId === eq.id || (c.equipmentTag || '').trim().toUpperCase() === eqTag)
      );

      const atpStatusMap: Record<string, 'Passed' | 'Failed' | 'Testing' | 'Assigned' | 'Planned'> = {};
      let passedCount = 0;

      for (const p of phases) {
        const matchingTasks = eqTasks.filter((t) => t.atpCode === p);
        const matchingCAS = eqCAS.filter((c) => c.atpCode === p);

        const hasPassedTask = matchingTasks.some(
          (t) =>
            ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed', 'Completed'].includes(t.status) ||
            ((t as any).adminApproval && ['Approve–Pass', 'Approved', 'Pass'].includes((t as any).adminApproval.decision))
        );
        const hasPassedCAS = matchingCAS.some((c) =>
          ['Approved Pass', 'Completed–Pass', 'Completed - Pass', 'Passed', 'Completed'].includes(c.status)
        );

        const hasFailedTask = matchingTasks.some(
          (t) =>
            ['Failed', 'Returned for Correction', 'Approve–Fail'].includes(t.status) ||
            ((t as any).adminApproval && ['Approve–Fail', 'Failed'].includes((t as any).adminApproval.decision))
        );
        const hasFailedCAS = matchingCAS.some((c) => ['Approved Fail', 'Failed'].includes(c.status));

        const hasTestingTask = matchingTasks.some((t) =>
          ['In Progress', 'Submitted for Review', 'Testing'].includes(t.status)
        );
        const hasTestingCAS = matchingCAS.some((c) => ['In Progress', 'Submitted'].includes(c.status));

        const hasAssignedTask = matchingTasks.some((t) => ['Assigned', 'Accepted'].includes(t.status));
        const hasAssignedCAS = matchingCAS.some((c) => c.status === 'Assigned');

        if (hasPassedTask || hasPassedCAS) {
          atpStatusMap[p] = 'Passed';
          passedCount++;
        } else if (hasFailedTask || hasFailedCAS) {
          atpStatusMap[p] = 'Failed';
        } else if (hasTestingTask || hasTestingCAS) {
          atpStatusMap[p] = 'Testing';
        } else if (hasAssignedTask || hasAssignedCAS) {
          atpStatusMap[p] = 'Assigned';
        } else {
          // If task was removed or cancelled and no active testing exists, strictly Planned!
          atpStatusMap[p] = 'Planned';
        }
      }

      // Dynamic real-time progress percentage (0 to 100%)
      const progressPercent = totalPhases > 0 ? Math.round((passedCount / totalPhases) * 100) : 0;

      let currentStatus: 'Planned' | 'Assigned' | 'Testing' | 'Passed' | 'Failed' = 'Planned';
      if (Object.values(atpStatusMap).includes('Failed')) {
        currentStatus = 'Failed';
      } else if (Object.values(atpStatusMap).includes('Testing')) {
        currentStatus = 'Testing';
      } else if (passedCount > 0 && passedCount === totalPhases) {
        currentStatus = 'Passed';
      } else if (passedCount > 0) {
        currentStatus = 'Testing';
      } else if (Object.values(atpStatusMap).includes('Assigned')) {
        currentStatus = 'Assigned';
      } else {
        currentStatus = 'Planned';
      }

      // Compute live per-ATP-stage workflow map and aggregate summaries
      const stageMap = computeEquipmentATPStageWorkflowMap(
        eq,
        liveTasks || [],
        liveApprovals || [],
        liveTwrs || []
      );
      const stageList = Object.values(stageMap);
      const internalTasks = eqTasks.filter((t) => (t.testStage || 'Internal') === 'Internal');
      const consultantTasks = eqTasks.filter((t) => t.testStage === 'Consultant');

      const anyStageUnlocked = stageList.some((s) => s.consultantUnlocked);
      const anyStageReadyForConsultant = stageList.some(
        (s) => s.consultantUnlocked && s.consultantStatus === 'Ready for Inspection — Consultant'
      );

      let internalTestStatus: InternalTestStatus = eq.internalTestStatus || 'Not Started';
      if (internalTasks.some((t) => t.status === 'Submitted for Review')) {
        internalTestStatus = 'Submitted for Internal Review';
      } else if (internalTasks.some((t) => t.status === 'In Progress' || t.status === 'Retest In Progress')) {
        internalTestStatus = 'In Progress';
      } else if (internalTasks.some((t) => t.status === 'Returned for Correction')) {
        internalTestStatus = 'Returned for Correction';
      } else if (internalTasks.some((t) => t.status === 'Retest Required')) {
        internalTestStatus = 'Retest Required';
      } else if (internalTasks.some((t) => t.status === 'Failed')) {
        internalTestStatus = 'Internal Test — Failed';
      } else if (internalTasks.some((t) => t.status === 'Assigned' || t.status === 'Accepted')) {
        internalTestStatus = 'Assigned';
      } else if (anyStageUnlocked) {
        internalTestStatus = 'Internal Test — Passed';
      } else if (internalTasks.length === 0) {
        internalTestStatus = 'Not Started';
      }

      let consultantTestStatus: ConsultantTestStatus = 'Not Ready';
      if (anyStageUnlocked || consultantTasks.length > 0) {
        if (consultantTasks.some((t) => t.status === 'Submitted for Review')) {
          consultantTestStatus = 'Submitted for Consultant Review';
        } else if (consultantTasks.some((t) => t.status === 'In Progress' || t.status === 'Retest In Progress')) {
          consultantTestStatus = 'In Progress';
        } else if (consultantTasks.some((t) => t.status === 'Returned for Correction')) {
          consultantTestStatus = 'Returned for Correction';
        } else if (consultantTasks.some((t) => t.status === 'Retest Required')) {
          consultantTestStatus = 'Retest Required';
        } else if (consultantTasks.some((t) => t.status === 'Failed')) {
          consultantTestStatus = 'Consultant Test — Failed';
        } else if (consultantTasks.some((t) => t.status === 'Assigned' || t.status === 'Accepted')) {
          consultantTestStatus = 'Assigned';
        } else if (anyStageReadyForConsultant) {
          consultantTestStatus = 'Ready for Inspection — Consultant';
        } else if (consultantTasks.some((t) => t.status === 'Completed–Pass')) {
          consultantTestStatus = 'Consultant Test — Passed';
        } else if (anyStageUnlocked) {
          consultantTestStatus = 'Ready for Inspection — Consultant';
        }
      }

      const allRequiredPhasesPassedConsultant =
        phases.length > 0 &&
        phases.every((p) =>
          p === 'ATP-03'
            ? stageMap['ATP-03:Cx']?.consultantStatus === 'Consultant Test — Passed' ||
              stageMap['ATP-03:TAB']?.consultantStatus === 'Consultant Test — Passed' ||
              stageMap['ATP-03']?.consultantStatus === 'Consultant Test — Passed'
            : stageMap[p]?.consultantStatus === 'Consultant Test — Passed'
        );

      let overallCommissioningStatus: OverallEquipmentStatus = eq.overallCommissioningStatus || 'Planned';
      if (allRequiredPhasesPassedConsultant && consultantTestStatus === 'Consultant Test — Passed') {
        overallCommissioningStatus = 'Fully Passed & Closed';
        currentStatus = 'Passed';
      } else if (
        internalTestStatus === 'Internal Test — Failed' ||
        consultantTestStatus === 'Consultant Test — Failed'
      ) {
        overallCommissioningStatus = 'Failed';
      } else if (
        consultantTasks.length > 0 &&
        ['Assigned', 'In Progress', 'Submitted for Consultant Review', 'Returned for Correction', 'Retest Required'].includes(
          consultantTestStatus
        )
      ) {
        overallCommissioningStatus = 'Consultant Testing';
      } else if (anyStageReadyForConsultant) {
        overallCommissioningStatus = 'Ready for Inspection — Consultant';
      } else if (internalTasks.length > 0 || internalTestStatus !== 'Not Started') {
        overallCommissioningStatus = 'Internal Testing';
      } else {
        overallCommissioningStatus = 'Planned';
      }

      const eqTwrs = (liveTwrs || []).filter(
        (tw) =>
          (!eq.projectId || !tw.projectId || tw.projectId === eq.projectId) &&
          (tw.equipmentId === eq.id || (tw.equipmentTag || '').trim().toUpperCase() === eqTag)
      );
      const latestTwr = eqTwrs.find((tw) => tw.isLatestRevision) || eqTwrs[0];

      return {
        ...eq,
        atpPhases: phases,
        atpStatusMap,
        atpStageWorkflowMap: stageMap,
        passedPhases: passedCount,
        totalPhases,
        progressPercent,
        status: currentStatus,
        internalTestStatus,
        consultantTestStatus,
        overallCommissioningStatus,
        latestTwrDocumentId: latestTwr?.id || eq.latestTwrDocumentId,
        latestTwrFileName: latestTwr?.originalFileName || eq.latestTwrFileName,
        latestTwrRevision: latestTwr?.revisionNumber || eq.latestTwrRevision,
      };
    });
  }, [liveEquipment, equipmentList, liveTasks, liveCAS, liveTwrs, liveApprovals, selectedProjectId]);

  // High-Level Real-Time Progress Metrics
  const metrics = useMemo(() => {
    const total = enrichedEquipment.length;
    const passed = enrichedEquipment.filter(
      (e) => e.status === 'Passed' || e.progressPercent === 100
    ).length;
    const testing = enrichedEquipment.filter(
      (e) => e.status === 'Testing' && e.progressPercent < 100
    ).length;
    const failed = enrichedEquipment.filter((e) => e.status === 'Failed').length;
    const freshPlanned = enrichedEquipment.filter(
      (e) => e.status === 'Planned' && e.progressPercent === 0
    ).length;

    // Total ATP milestones across scope
    const totalAllPhases = enrichedEquipment.reduce((acc, e) => acc + (e.totalPhases || 5), 0);
    const totalPassedPhases = enrichedEquipment.reduce((acc, e) => acc + (e.passedPhases || 0), 0);
    const overallProgressPercent =
      totalAllPhases > 0 ? Math.round((totalPassedPhases / totalAllPhases) * 100) : 0;

    // Discipline breakdowns
    const mech = enrichedEquipment.filter((e) => normalizeDiscipline(e.discipline) === 'Mechanical');
    const mechPassed = mech.reduce((acc, e) => acc + (e.passedPhases || 0), 0);
    const mechTotal = mech.reduce((acc, e) => acc + (e.totalPhases || 5), 0);
    const mechPercent = mechTotal > 0 ? Math.round((mechPassed / mechTotal) * 100) : 0;

    const elec = enrichedEquipment.filter((e) => normalizeDiscipline(e.discipline) === 'Electrical');
    const elecPassed = elec.reduce((acc, e) => acc + (e.passedPhases || 0), 0);
    const elecTotal = elec.reduce((acc, e) => acc + (e.totalPhases || 5), 0);
    const elecPercent = elecTotal > 0 ? Math.round((elecPassed / elecTotal) * 100) : 0;

    const ict = enrichedEquipment.filter((e) => normalizeDiscipline(e.discipline) === 'ICT');
    const ictPassed = ict.reduce((acc, e) => acc + (e.passedPhases || 0), 0);
    const ictTotal = ict.reduce((acc, e) => acc + (e.totalPhases || 5), 0);
    const ictPercent = ictTotal > 0 ? Math.round((ictPassed / ictTotal) * 100) : 0;

    return {
      total,
      passed,
      testing,
      failed,
      freshPlanned,
      totalAllPhases,
      totalPassedPhases,
      overallProgressPercent,
      mech: { count: mech.length, percent: mechPercent, passed: mechPassed, total: mechTotal },
      elec: { count: elec.length, percent: elecPercent, passed: elecPassed, total: elecTotal },
      ict: { count: ict.length, percent: ictPercent, passed: ictPassed, total: ictTotal },
    };
  }, [enrichedEquipment]);

  // Unique systems for filtering
  const systems = Array.from(new Set(enrichedEquipment.map((e) => e.system))).filter(Boolean);

  const handleDisciplineChange = (d: string) => {
    setDisciplineFilter(d);
    setSystemFilter('All');
    setDisplayLimit(100);
  };

  const openDrawer = async (eqId: string) => {
    setSelectedEqId(eqId);
    try {
      setLoadingDrawer(true);
      const res = await api.getEquipmentDetails(eqId);

      // Enforce the latest live enriched progress & two-stage status onto the drawer item
      const liveItem = enrichedEquipment.find((e) => e.id === eqId);
      if (liveItem && res) {
        res.equipment = {
          ...res.equipment,
          progressPercent: liveItem.progressPercent,
          passedPhases: liveItem.passedPhases,
          totalPhases: liveItem.totalPhases,
          status: liveItem.status,
          atpStatusMap: liveItem.atpStatusMap,
          internalTestStatus: liveItem.internalTestStatus,
          consultantTestStatus: liveItem.consultantTestStatus,
          overallCommissioningStatus: liveItem.overallCommissioningStatus,
        };
      }
      setSelectedDetails(res);
    } catch (err) {
      console.error('Failed to load equipment details:', err);
    } finally {
      setLoadingDrawer(false);
    }
  };

  useEffect(() => {
    if (initialEquipmentId) {
      openDrawer(initialEquipmentId);
      onClearInitialEquipment?.();
    }
  }, [initialEquipmentId]);

  const handleOpenTwrPreview = async (twr: TWRDocument) => {
    try {
      setLoadingPreviewId(twr.id);
      const blob = await api.fetchTWRBlob(twr.id, 'preview');
      const blobUrl = URL.createObjectURL(blob);
      setTwrPreviewModal({ doc: twr, blobUrl });
    } catch (err) {
      console.error('Failed to preview TWR:', err);
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleDownloadTwr = async (twr: TWRDocument) => {
    try {
      const blob = await api.fetchTWRBlob(twr.id, 'download');
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = twr.originalFileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err) {
      console.error('Failed to download TWR:', err);
    }
  };

  const closeTwrPreview = () => {
    if (twrPreviewModal?.blobUrl) {
      URL.revokeObjectURL(twrPreviewModal.blobUrl);
    }
    setTwrPreviewModal(null);
  };

  const closeDrawer = () => {
    setSelectedEqId(null);
    setSelectedDetails(null);
  };

  // Filtered and Sorted Equipment
  const filteredEquipment = useMemo(() => {
    return enrichedEquipment
      .filter((e) => {
        if (disciplineFilter !== 'All' && normalizeDiscipline(e.discipline) !== disciplineFilter) return false;
        if (systemFilter !== 'All' && e.system !== systemFilter) return false;
        if (statusFilter !== 'All' && e.status !== statusFilter) return false;
        if (progressFilter === 'zero' && e.progressPercent !== 0) return false;
        if (progressFilter === 'in_progress' && (e.progressPercent === 0 || e.progressPercent === 100))
          return false;
        if (progressFilter === 'completed' && e.progressPercent !== 100) return false;
        if (search.trim()) {
          const s = search.toLowerCase();
          return (
            e.tag.toLowerCase().includes(s) ||
            e.name.toLowerCase().includes(s) ||
            (e.buildingName || '').toLowerCase().includes(s)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'progress_desc') return b.progressPercent - a.progressPercent;
        if (sortBy === 'progress_asc') return a.progressPercent - b.progressPercent;
        if (sortBy === 'discipline') return a.discipline.localeCompare(b.discipline);
        return a.tag.localeCompare(b.tag);
      });
  }, [enrichedEquipment, disciplineFilter, systemFilter, statusFilter, progressFilter, search, sortBy]);

  return (
    <div className="space-y-5 pb-16">
      {/* ========================================================= */}
      {/* REAL-TIME PROGRESS OVERVIEW & KPI DASHBOARD BANNER */}
      {/* ========================================================= */}
      <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-950 p-5 shadow-xl">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase tracking-wider">
                Equipment Dictionary
              </span>
              <span className="rounded bg-cyan-950/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 border border-cyan-800/40">
                {activeProject.name}
              </span>
              <span className="rounded bg-slate-800/90 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                {metrics.total} Units in Scope
              </span>
              <div className="flex items-center space-x-1.5 rounded-full bg-emerald-950/60 border border-emerald-500/40 px-2.5 py-0.5 text-[10px] font-medium text-emerald-300">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span>Live Real-Time Sync</span>
              </div>
            </div>

            <h2 className="mt-1 text-xl font-bold text-white tracking-tight sm:text-2xl flex items-center gap-2">
              <span>Equipment Commissioning Progress</span>
              <span className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 px-3 py-0.5 font-mono text-base font-bold text-cyan-400">
                {metrics.overallProgressPercent}% Real-Time Total
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
              Live real-time progress percentage calculated per equipment unit from field testing executions and CAS milestones. Updates instantly across all screens the second any activity or test status changes.
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => {
                loadEquipment();
              }}
              className="flex items-center space-x-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700 hover:text-white transition"
              title="Refresh Equipment Dictionary"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Real-Time Progress KPI Cards */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
          {/* Main Overall Progress Card */}
          <div className="col-span-2 sm:col-span-2 lg:col-span-2 rounded-xl border border-cyan-500/30 bg-gradient-to-r from-cyan-950/50 to-blue-950/40 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase font-mono text-cyan-300 flex items-center gap-1.5">
                <Activity className="h-4 w-4 text-cyan-400" />
                <span>Overall Real-Time Progress</span>
              </span>
              <span className="font-mono text-2xl font-black text-cyan-300">
                {metrics.overallProgressPercent}%
              </span>
            </div>

            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  metrics.overallProgressPercent === 100
                    ? 'bg-emerald-500'
                    : metrics.overallProgressPercent > 0
                    ? 'bg-gradient-to-r from-cyan-500 to-blue-500'
                    : 'bg-slate-700'
                }`}
                style={{ width: `${Math.max(metrics.overallProgressPercent, 2)}%` }}
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span>{metrics.totalPassedPhases} of {metrics.totalAllPhases} ATP Phases Passed</span>
              <span>
                {metrics.freshPlanned === metrics.total ? (
                  <span className="text-amber-400 font-semibold">✨ Fresh State (0 Assignments)</span>
                ) : (
                  <span>{metrics.passed} Units 100% Complete</span>
                )}
              </span>
            </div>
          </div>

          {/* Discipline: Mechanical */}
          <div className="rounded-xl border border-blue-900/40 bg-blue-950/20 p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-blue-300 uppercase font-mono">Mechanical</span>
              <span className="font-mono text-sm font-bold text-blue-400">{metrics.mech.percent}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-500"
                style={{ width: `${metrics.mech.percent}%` }}
              />
            </div>
            <div className="mt-1 text-[10px] text-slate-400 font-mono">
              {metrics.mech.passed}/{metrics.mech.total} ATPs ({metrics.mech.count} Units)
            </div>
          </div>

          {/* Discipline: Electrical */}
          <div className="rounded-xl border border-amber-900/40 bg-amber-950/20 p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-300 uppercase font-mono">Electrical</span>
              <span className="font-mono text-sm font-bold text-amber-400">{metrics.elec.percent}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-amber-500 transition-all duration-500"
                style={{ width: `${metrics.elec.percent}%` }}
              />
            </div>
            <div className="mt-1 text-[10px] text-slate-400 font-mono">
              {metrics.elec.passed}/{metrics.elec.total} ATPs ({metrics.elec.count} Units)
            </div>
          </div>

          {/* Discipline: ICT */}
          <div className="rounded-xl border border-emerald-900/40 bg-emerald-950/20 p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-300 uppercase font-mono">ICT</span>
              <span className="font-mono text-sm font-bold text-emerald-400">{metrics.ict.percent}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${metrics.ict.percent}%` }}
              />
            </div>
            <div className="mt-1 text-[10px] text-slate-400 font-mono">
              {metrics.ict.passed}/{metrics.ict.total} ATPs ({metrics.ict.count} Units)
            </div>
          </div>
        </div>

        {/* Status Count Pills */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800/80 text-xs">
          <span className="text-slate-400 font-mono text-[11px]">Lifecycle Breakdown:</span>
          <span className="inline-flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1 text-slate-300 font-mono">
            <span>Planned / Fresh (0%):</span>
            <strong className="text-white">{metrics.freshPlanned}</strong>
          </span>
          <span className="inline-flex items-center space-x-1.5 rounded-lg border border-amber-600/40 bg-amber-950/30 px-2.5 py-1 text-amber-300 font-mono">
            <span>In Testing / Execution:</span>
            <strong className="text-amber-200">{metrics.testing}</strong>
          </span>
          <span className="inline-flex items-center space-x-1.5 rounded-lg border border-emerald-600/40 bg-emerald-950/30 px-2.5 py-1 text-emerald-300 font-mono">
            <span>Fully Passed (100%):</span>
            <strong className="text-emerald-200">{metrics.passed}</strong>
          </span>
          {metrics.failed > 0 && (
            <span className="inline-flex items-center space-x-1.5 rounded-lg border border-rose-600/40 bg-rose-950/30 px-2.5 py-1 text-rose-300 font-mono">
              <span>Failed / Corrective:</span>
              <strong className="text-rose-200">{metrics.failed}</strong>
            </span>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* SEARCH, PROGRESS FILTER, AND SORT CONTROLS */}
      {/* ========================================================= */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {/* Search by Tag or Name */}
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tag (e.g. AHU-001, FCU, CHILLER, PUMP)..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {/* Discipline Selector */}
          <div className="flex rounded-xl border border-slate-700 bg-slate-950 p-1">
            {['All', 'Mechanical', 'Electrical', 'ICT'].map((d) => (
              <button
                key={d}
                onClick={() => handleDisciplineChange(d)}
                className={`flex-1 rounded-lg py-1 px-2 text-xs font-semibold transition-all whitespace-nowrap ${
                  disciplineFilter === d
                    ? 'bg-cyan-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          {/* Real-Time Progress % Filter */}
          <div>
            <select
              value={progressFilter}
              onChange={(e) => setProgressFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
            >
              <option value="All">All Progress Percentages</option>
              <option value="zero">0% (Fresh / Not Started)</option>
              <option value="in_progress">1% - 99% (In Progress)</option>
              <option value="completed">100% (Fully Passed)</option>
            </select>
          </div>

          {/* Sort By Selector */}
          <div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
            >
              <option value="tag">Sort: Tag (A → Z)</option>
              <option value="progress_desc">Sort: Progress % (High → Low)</option>
              <option value="progress_asc">Sort: Progress % (Low → High)</option>
              <option value="discipline">Sort: Discipline</option>
            </select>
          </div>
        </div>

        {/* Secondary Filter Row: System & Overall Status */}
        <div className="mt-3 flex flex-wrap items-center gap-3 pt-3 border-t border-slate-800/80">
          <div className="flex items-center space-x-2 text-xs text-slate-400 font-mono">
            <Filter className="h-3.5 w-3.5" />
            <span>Refine By:</span>
          </div>

          <div className="w-48">
            <select
              value={systemFilter}
              onChange={(e) => setSystemFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="All">All Systems ({systems.length})</option>
              {systems.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="w-44">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="All">All Statuses</option>
              <option value="Planned">Planned (Fresh)</option>
              <option value="Testing">Testing / In Progress</option>
              <option value="Passed">Passed (Complete)</option>
              <option value="Failed">Failed / Corrective</option>
            </select>
          </div>

          <span className="ml-auto text-xs text-slate-400 font-mono">
            Showing <strong className="text-white">{filteredEquipment.length}</strong> of{' '}
            <strong className="text-slate-300">{metrics.total}</strong> units
          </span>
        </div>
      </div>

      {/* ========================================================= */}
      {/* EQUIPMENT TABLE WITH REAL-TIME PROGRESS PERCENTAGE */}
      {/* ========================================================= */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <div className="flex flex-col items-center space-y-2">
              <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
              <span className="text-xs font-mono text-slate-400">Loading equipment dictionary...</span>
            </div>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-red-400 flex flex-col items-center justify-center">
            <AlertCircle className="h-6 w-6 mb-2 text-red-400" />
            <span>{error}</span>
          </div>
        ) : filteredEquipment.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 space-y-2">
            <Layers className="h-8 w-8 mx-auto text-slate-600" />
            <p className="font-semibold text-slate-400">No equipment units match the selected filters in {activeProject.name}.</p>
            <p className="text-[11px] text-slate-500">Try adjusting your search query, progress percentage, or discipline filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/80 font-mono text-[11px] uppercase text-slate-400">
                  <th className="px-4 py-3 font-semibold">Equipment Tag</th>
                  <th className="px-4 py-3 font-semibold">Equipment Name</th>
                  <th className="px-4 py-3 font-semibold">Discipline</th>
                  <th className="px-4 py-3 font-semibold">System</th>
                  <th className="px-4 py-3 font-semibold">Location</th>
                  <th className="px-4 py-3 font-semibold text-center">Real-Time Progress %</th>
                  <th className="px-4 py-3 font-semibold">Internal / Consultant Stages</th>
                  <th className="px-4 py-3 font-semibold">Overall Status</th>
                  <th className="px-4 py-3 font-semibold">ATP Protocol Progression</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredEquipment.slice(0, displayLimit).map((eq) => {
                  const phases = eq.atpPhases || ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
                  const progress = eq.progressPercent ?? 0;
                  const passed = eq.passedPhases ?? 0;
                  const total = eq.totalPhases ?? phases.length;

                  return (
                    <tr
                      key={eq.id}
                      onClick={() => openDrawer(eq.id)}
                      className="cursor-pointer hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-white">
                        <span className="text-cyan-400">{eq.tag}</span>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-200">{eq.name}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            eq.discipline === 'Mechanical'
                              ? 'bg-blue-950 text-blue-300 border border-blue-800/40'
                              : eq.discipline === 'Electrical'
                              ? 'bg-amber-950 text-amber-300 border border-amber-800/40'
                              : 'bg-emerald-950 text-emerald-300 border border-emerald-800/40'
                          }`}
                        >
                          {eq.discipline}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{eq.system}</td>
                      <td className="px-4 py-3 text-slate-400 font-mono text-[11px]">
                        {eq.buildingName && eq.buildingName !== 'KAFD Building' && eq.buildingName !== 'Building'
                          ? eq.buildingName
                          : activeProject?.name && activeProject.name !== 'All Projects'
                          ? `${activeProject.name} Building`
                          : 'Main Building'} • {eq.floor || 'Level 1'}
                      </td>

                      {/* REAL-TIME PROGRESS PERCENTAGE COLUMN */}
                      <td className="px-4 py-3">
                        <div className="w-36 space-y-1.5 mx-auto">
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span
                              className={`inline-flex items-center space-x-1 font-bold ${
                                progress === 100
                                  ? 'text-emerald-400'
                                  : progress > 0
                                  ? 'text-cyan-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              <span>{progress}%</span>
                              {progress === 100 && (
                                <CheckCircle2 className="h-3 w-3 text-emerald-400 inline" />
                              )}
                              {progress === 0 && (
                                <span className="text-[9px] font-normal text-slate-500 font-sans">(Fresh)</span>
                              )}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {passed}/{total} ATPs
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800 border border-slate-800">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                progress === 100
                                  ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50'
                                  : progress > 0
                                  ? 'bg-gradient-to-r from-cyan-500 to-blue-500'
                                  : 'bg-slate-700'
                              }`}
                              style={{ width: `${Math.max(progress, 0)}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Two-Stage Internal / Consultant Status */}
                      <td className="px-4 py-3">
                        <div className="space-y-1 text-[11px]">
                          <div>
                            <span className="text-slate-400">Internal: </span>
                            <span
                              className={`font-semibold ${
                                eq.internalTestStatus === 'Internal Test — Passed'
                                  ? 'text-emerald-400'
                                  : eq.internalTestStatus === 'Internal Test — Failed'
                                  ? 'text-rose-400'
                                  : eq.internalTestStatus === 'Submitted for Internal Review'
                                  ? 'text-amber-300'
                                  : 'text-slate-300'
                              }`}
                            >
                              {eq.internalTestStatus || 'Not Started'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Consultant: </span>
                            <span
                              className={`font-semibold ${
                                eq.consultantTestStatus === 'Consultant Test — Passed'
                                  ? 'text-emerald-400'
                                  : eq.consultantTestStatus === 'Ready for Inspection — Consultant'
                                  ? 'text-indigo-300'
                                  : eq.consultantTestStatus === 'Submitted for Consultant Review'
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                              }`}
                            >
                              {eq.consultantTestStatus || 'Not Ready'}
                            </span>
                          </div>
                          {eq.latestTwrFileName && (
                            <div className="font-mono text-[10px] text-indigo-300 truncate max-w-[180px]">
                              TWR: {eq.latestTwrFileName} (Rev {eq.latestTwrRevision || 1})
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Overall Status */}
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider font-mono border ${
                            eq.overallCommissioningStatus === 'Fully Passed & Closed' || eq.status === 'Passed'
                              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50'
                              : eq.overallCommissioningStatus === 'Ready for Inspection — Consultant'
                              ? 'bg-indigo-950/80 text-indigo-300 border-indigo-500/50'
                              : eq.status === 'Failed'
                              ? 'bg-rose-950/80 text-rose-300 border-rose-500/50'
                              : eq.status === 'Testing'
                              ? 'bg-amber-950/80 text-amber-300 border-amber-500/50'
                              : eq.status === 'Assigned'
                              ? 'bg-blue-950/80 text-blue-300 border-blue-500/50'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {eq.overallCommissioningStatus || eq.status || 'Planned'}
                        </span>
                      </td>

                      {/* ATP Phases breakdown */}
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {phases.map((phase) => {
                            const phaseStatus = eq.atpStatusMap?.[phase] || 'Planned';
                            const colorClass =
                              phaseStatus === 'Passed'
                                ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shadow-sm'
                                : phaseStatus === 'Failed'
                                ? 'bg-rose-950/80 text-rose-300 border border-rose-500/50 shadow-sm'
                                : phaseStatus === 'Testing'
                                ? 'bg-amber-950/80 text-amber-300 border border-amber-500/50'
                                : phaseStatus === 'Assigned'
                                ? 'bg-blue-950/80 text-blue-300 border border-blue-500/50'
                                : 'bg-slate-800/80 text-slate-400 border border-slate-700/60';

                            return (
                              <span
                                key={phase}
                                title={`${phase}: ${phaseStatus}`}
                                className={`flex items-center space-x-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${colorClass}`}
                              >
                                <span>{phase}</span>
                                {phaseStatus === 'Passed' && (
                                  <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400 inline" />
                                )}
                                {phaseStatus === 'Failed' && (
                                  <XCircle className="h-2.5 w-2.5 text-rose-400 inline" />
                                )}
                                {phaseStatus === 'Testing' && (
                                  <Clock className="h-2.5 w-2.5 text-amber-400 inline" />
                                )}
                                {phaseStatus === 'Assigned' && (
                                  <Zap className="h-2.5 w-2.5 text-blue-400 inline" />
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end space-x-1.5">
                          {onAssignEquipment && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onAssignEquipment(eq.id);
                              }}
                              className="rounded-lg bg-cyan-600/30 border border-cyan-500/40 px-2 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-600/50 transition"
                              title="Assign testing activity for this equipment"
                            >
                              Assign
                            </button>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openDrawer(eq.id);
                            }}
                            className="rounded-lg bg-slate-800 border border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-300 hover:bg-slate-700 hover:text-white transition"
                          >
                            Details
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {filteredEquipment.length > displayLimit && (
              <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/60 p-4">
                <span className="text-xs text-slate-400 font-mono">
                  Showing {Math.min(displayLimit, filteredEquipment.length)} of {filteredEquipment.length} equipment units
                </span>
                <button
                  onClick={() => setDisplayLimit((prev) => prev + 100)}
                  className="rounded-lg border border-cyan-500/40 bg-cyan-950/60 px-4 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-900/80 transition-colors"
                >
                  Load Next 100 Units
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* EQUIPMENT DETAILS & REAL-TIME PROGRESS DRAWER */}
      {/* ========================================================= */}
      {selectedEqId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="h-full w-full max-w-xl bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                  <Wrench className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="font-mono text-base font-bold text-white">
                      {selectedDetails?.equipment.tag}
                    </h3>
                    <span className="rounded bg-cyan-950 border border-cyan-800/40 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-300">
                      {selectedDetails?.equipment.progressPercent ?? 0}% Complete
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    {selectedDetails?.equipment.name} • {selectedDetails?.equipment.discipline}
                  </p>
                </div>
              </div>

              <button onClick={closeDrawer} className="rounded-lg p-1.5 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {loadingDrawer ? (
                <div className="flex h-64 items-center justify-center">
                  <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
                </div>
              ) : selectedDetails ? (
                <>
                  {/* Real-Time Commissioning Progress Card */}
                  <div className="rounded-xl border border-cyan-500/30 bg-gradient-to-br from-cyan-950/40 to-slate-950 p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase font-mono text-cyan-300 flex items-center gap-1.5">
                        <Activity className="h-4 w-4 text-cyan-400" />
                        <span>Live Commissioning Progress</span>
                      </span>
                      <span className="font-mono text-xl font-black text-cyan-300">
                        {selectedDetails.equipment.progressPercent ?? 0}%
                      </span>
                    </div>

                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          (selectedDetails.equipment.progressPercent ?? 0) === 100
                            ? 'bg-emerald-500 shadow-sm shadow-emerald-500/50'
                            : (selectedDetails.equipment.progressPercent ?? 0) > 0
                            ? 'bg-gradient-to-r from-cyan-500 to-blue-500'
                            : 'bg-slate-700'
                        }`}
                        style={{ width: `${Math.max(selectedDetails.equipment.progressPercent ?? 0, 0)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between font-mono text-[11px] text-slate-400">
                      <span>
                        {selectedDetails.equipment.passedPhases ?? 0} of{' '}
                        {selectedDetails.equipment.totalPhases ?? selectedDetails.equipment.atpPhases?.length ?? 5} Phases Passed
                      </span>
                      <span
                        className={`font-bold ${
                          selectedDetails.equipment.status === 'Passed'
                            ? 'text-emerald-400'
                            : selectedDetails.equipment.status === 'Testing'
                            ? 'text-amber-400'
                            : selectedDetails.equipment.status === 'Failed'
                            ? 'text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        Status: {selectedDetails.equipment.status || 'Planned'}
                      </span>
                    </div>
                  </div>

                  {/* Metadata Specs Card */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">Project:</span>
                        <p className="font-medium text-slate-200">
                          {selectedDetails.equipment.projectName || activeProject.name}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">Location:</span>
                        <p className="font-medium text-slate-200">
                          {selectedDetails.equipment.buildingName} ({selectedDetails.equipment.floor})
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">System:</span>
                        <p className="font-medium text-slate-200">{selectedDetails.equipment.system}</p>
                      </div>
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">Discipline:</span>
                        <p className="font-medium text-slate-200">{selectedDetails.equipment.discipline}</p>
                      </div>
                    </div>
                  </div>

                  {/* Two-Stage Per-ATP Approval Summary */}
                  {(() => {
                    const liveStageMap = computeEquipmentATPStageWorkflowMap(
                      selectedDetails.equipment,
                      selectedDetails.assignments,
                      liveApprovals || [],
                      selectedDetails.twrDocuments || []
                    );
                    const stageMap = {
                      ...(selectedDetails.equipment.atpStageWorkflowMap || {}),
                      ...liveStageMap,
                    };
                    const allStages = Object.values(stageMap);
                    const unlockedCount = allStages.filter((s) => s.consultantUnlocked).length;
                    const consultantPassedCount = allStages.filter(
                      (s) => s.consultantStatus === 'Consultant Test — Passed'
                    ).length;

                    return (
                      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                          <span className="font-mono text-xs font-bold uppercase text-white">
                            Per-ATP Stage Unlocking Summary
                          </span>
                          <span className="font-mono text-[11px] font-bold text-cyan-300">
                            {unlockedCount} of {allStages.length} Stages Consultant-Unlocked
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <div className="text-[11px] text-slate-400">Stage 1 · Internal Testing</div>
                            <div className="mt-1 font-semibold text-white">
                              {selectedDetails.equipment.internalTestStatus || 'Not Started'}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                            <div className="text-[11px] text-slate-400">Stage 2 · Consultant Testing</div>
                            <div className="mt-1 font-semibold text-indigo-300">
                              {consultantPassedCount > 0
                                ? `${consultantPassedCount} ATP Stage(s) Consultant Passed`
                                : unlockedCount > 0
                                ? `${unlockedCount} ATP Stage(s) Ready`
                                : 'All ATP Stages Locked'}
                            </div>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Each ATP stage unlocks individually for Consultant Testing only after that exact ATP stage passes Internal testing and receives Administrator approval. Use the per-stage controls below.
                        </p>
                      </div>
                    );
                  })()}

                  {/* TWR — Consultant Test Revisions */}
                  {selectedDetails.twrDocuments && selectedDetails.twrDocuments.length > 0 && (
                    <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/15 p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between border-b border-indigo-500/20 pb-2">
                        <span className="font-mono text-xs font-bold uppercase text-indigo-300 flex items-center gap-1.5">
                          <FileText className="h-4 w-4" />
                          <span>TWR — Consultant Test Revisions ({selectedDetails.twrDocuments.length})</span>
                        </span>
                      </div>
                      <div className="space-y-2">
                        {selectedDetails.twrDocuments.map((twr) => (
                          <div
                            key={twr.id}
                            className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-white truncate">
                                Rev {twr.revisionNumber}: {twr.originalFileName}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {twr.approvalStatus} · By {twr.uploadedByName} · {new Date(twr.uploadedAt).toLocaleString()}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleOpenTwrPreview(twr)}
                                disabled={loadingPreviewId === twr.id}
                                className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                              >
                                <Eye className="h-3 w-3 text-indigo-400" />
                                <span>{loadingPreviewId === twr.id ? '...' : 'Preview'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadTwr(twr)}
                                className="flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
                              >
                                <Download className="h-3 w-3" />
                                <span>Download</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Independent Per-ATP Stage Workflow Progression */}
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
                      Individual ATP Stage Commissioning Workflow
                    </h4>
                    <div className="space-y-2.5">
                      {(() => {
                        const liveStageMap = computeEquipmentATPStageWorkflowMap(
                          selectedDetails.equipment,
                          selectedDetails.assignments,
                          liveApprovals || [],
                          selectedDetails.twrDocuments || []
                        );
                        const stageMap = {
                          ...(selectedDetails.equipment.atpStageWorkflowMap || {}),
                          ...liveStageMap,
                        };
                        const stageRows = Object.values(stageMap);

                        return stageRows.map((st) => {
                          const label =
                            st.atpCode === 'ATP-01'
                              ? 'Installation Acceptance (IAT)'
                              : st.atpCode === 'ATP-02'
                              ? 'Pre-Commissioning Static Checks'
                              : st.atpCode === 'ATP-03' && st.atpSubType === 'TAB'
                              ? 'Testing, Adjusting & Balancing (TAB)'
                              : st.atpCode === 'ATP-03'
                              ? 'Functional Performance Testing (Cx)'
                              : st.atpCode === 'ATP-04'
                              ? 'Inter-System Interface Verification'
                              : 'Cause & Effect / Integrated Systems';

                          const stageBadge = st.atpSubType ? `${st.atpCode} · ${st.atpSubType}` : st.atpCode;
                          const canAssignInternal =
                            !st.consultantUnlocked &&
                            !['Assigned', 'In Progress', 'Submitted for Internal Review', 'Returned for Correction'].includes(
                              st.internalStatus
                            );
                          const canAssignConsultant =
                            st.consultantUnlocked &&
                            st.consultantStatus === 'Ready for Inspection — Consultant';

                          return (
                            <div
                              key={st.stageKey}
                              className={`rounded-xl border p-3.5 text-xs space-y-2.5 ${
                                st.consultantStatus === 'Consultant Test — Passed'
                                  ? 'border-emerald-500/40 bg-emerald-950/20'
                                  : st.consultantUnlocked
                                  ? 'border-indigo-500/40 bg-indigo-950/15'
                                  : st.internalStatus === 'Internal Test — Failed' ||
                                    st.internalStatus === 'Returned for Correction'
                                  ? 'border-rose-500/40 bg-rose-950/15'
                                  : 'border-slate-800 bg-slate-950/40'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="rounded px-2 py-0.5 font-mono text-[11px] font-bold border bg-slate-900 text-cyan-300 border-slate-700 whitespace-nowrap">
                                    {stageBadge}
                                  </span>
                                  <span className="font-semibold text-slate-200 truncate">{label}</span>
                                </div>
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold border whitespace-nowrap ${
                                    st.consultantStatus === 'Consultant Test — Passed'
                                      ? 'bg-emerald-950 text-emerald-300 border-emerald-500/40'
                                      : st.consultantUnlocked
                                      ? 'bg-indigo-950 text-indigo-300 border-indigo-500/40'
                                      : 'bg-slate-900 text-slate-400 border-slate-700'
                                  }`}
                                >
                                  {st.consultantUnlocked ? (
                                    <Unlock className="h-3 w-3 text-emerald-400" />
                                  ) : (
                                    <Lock className="h-3 w-3 text-amber-400" />
                                  )}
                                  <span>
                                    {st.consultantStatus === 'Consultant Test — Passed'
                                      ? 'Consultant Passed'
                                      : st.consultantUnlocked
                                      ? 'Consultant Unlocked'
                                      : 'Consultant Locked'}
                                  </span>
                                </span>
                              </div>

                              <div className="grid grid-cols-3 gap-2 text-[11px]">
                                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2.5 py-1.5">
                                  <div className="text-slate-500">Internal Test</div>
                                  <div className="font-semibold text-slate-200 truncate">{st.internalStatus}</div>
                                </div>
                                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2.5 py-1.5">
                                  <div className="text-slate-500">Admin Approval</div>
                                  <div className="font-semibold text-slate-200 truncate">
                                    {st.internalAdminDecision || 'Pending'}
                                  </div>
                                </div>
                                <div className="rounded-lg bg-slate-900/70 border border-slate-800 px-2.5 py-1.5">
                                  <div className="text-slate-500">Consultant Test</div>
                                  <div
                                    className={`font-semibold truncate ${
                                      st.consultantUnlocked ? 'text-indigo-300' : 'text-amber-300'
                                    }`}
                                  >
                                    {st.consultantUnlocked ? st.consultantStatus : 'Locked'}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <span className="text-[11px] text-slate-400">{st.consultantUnlockReason}</span>
                                {onAssignEquipment && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {canAssignInternal && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onAssignEquipment(
                                            selectedDetails.equipment.id,
                                            'Internal',
                                            st.atpCode,
                                            st.atpSubType
                                          )
                                        }
                                        className="rounded-lg border border-cyan-500/40 bg-cyan-950/60 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-900/60 whitespace-nowrap"
                                      >
                                        Assign Internal
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={!canAssignConsultant}
                                      onClick={() =>
                                        onAssignEquipment(
                                          selectedDetails.equipment.id,
                                          'Consultant',
                                          st.atpCode,
                                          st.atpSubType
                                        )
                                      }
                                      title={st.consultantUnlockReason}
                                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                                        canAssignConsultant
                                          ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                                          : 'border border-slate-800 bg-slate-900 text-slate-500 cursor-not-allowed'
                                      }`}
                                    >
                                      {st.consultantStatus === 'Consultant Test — Passed'
                                        ? 'Consultant Passed'
                                        : st.consultantUnlocked
                                        ? st.consultantStatus === 'Ready for Inspection — Consultant'
                                          ? 'Assign Consultant'
                                          : 'Consultant Active'
                                        : 'Consultant Locked'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>

                  {/* Planned CAS Baseline Activities */}
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
                      Planned CAS Baseline Schedule ({selectedDetails.cas.length} activities)
                    </h4>
                    <div className="space-y-2">
                      {selectedDetails.cas.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-cyan-300">{c.activityNumber}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                                c.status === 'Approved Pass'
                                  ? 'bg-emerald-950 text-emerald-400'
                                  : c.status === 'Approved Fail'
                                  ? 'bg-rose-950 text-rose-400'
                                  : c.status === 'In Progress' || c.status === 'Assigned' || c.status === 'Submitted'
                                  ? 'bg-amber-950 text-amber-400'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {c.status}
                            </span>
                          </div>
                          <p className="text-slate-300 font-medium">{c.phaseName}</p>
                          <div className="flex items-center space-x-4 text-[11px] text-slate-400 font-mono">
                            <span>Planned: {c.plannedDate}</span>
                            <span>ATP: {c.atpCode}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Executed Tests & Assignments */}
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
                      Test Assignments &amp; Historical Approvals ({selectedDetails.assignments.length})
                    </h4>
                    {selectedDetails.assignments.length === 0 ? (
                      <p className="text-xs text-slate-500 italic bg-slate-950/40 p-3 rounded-xl border border-slate-800">
                        No field tests assigned for this unit yet. (Fresh State)
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {selectedDetails.assignments.map((asg) => (
                          <div
                            key={asg.id}
                            className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-white">{asg.atpCode}</span>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                  asg.status === 'Completed–Pass'
                                    ? 'bg-emerald-950 text-emerald-300'
                                    : asg.status === 'Submitted for Review'
                                    ? 'bg-amber-950 text-amber-300'
                                    : asg.status === 'Failed'
                                    ? 'bg-rose-950 text-rose-300'
                                    : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {asg.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Technician: <strong>{asg.assignedToName}</strong> • Date: {asg.scheduledDate}
                            </div>
                            {asg.instructions && (
                              <div className="text-[11px] text-slate-400 italic bg-slate-900/60 p-2 rounded">
                                "{asg.instructions}"
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Equipment History & Audit Trail */}
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3 flex items-center gap-1.5">
                      <History className="h-4 w-4 text-cyan-400" />
                      <span>Equipment History &amp; Audit Trail ({selectedDetails.history?.length || 0})</span>
                    </h4>
                    {!selectedDetails.history || selectedDetails.history.length === 0 ? (
                      <p className="text-xs text-slate-500 italic bg-slate-950/40 p-3 rounded-xl border border-slate-800">
                        No stage transition or approval events logged for this equipment yet.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {selectedDetails.history.map((entry) => (
                          <div
                            key={entry.id}
                            className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-white">
                                {entry.action}
                                {entry.testStage ? ` (${entry.testStage})` : ''}
                              </span>
                              <span className="font-mono tabular-nums text-[10px] text-slate-400">
                                {new Date(entry.timestamp).toLocaleString()}
                              </span>
                            </div>
                            {(entry.previousStatus || entry.newStatus) && (
                              <div className="text-[11px] font-mono text-cyan-300">
                                {entry.previousStatus || '—'} → {entry.newStatus || '—'}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-400">
                              By {entry.performedByName} ({entry.performedByRole})
                              {entry.twrFileName ? ` · TWR: ${entry.twrFileName} (Rev ${entry.twrRevisionNumber || 1})` : ''}
                            </div>
                            {entry.remarks && <p className="text-[11px] text-slate-300">{entry.remarks}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>

            {/* Drawer Footer */}
            <div className="border-t border-slate-800 p-4 bg-slate-950/80 flex justify-end">
              <button
                onClick={closeDrawer}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Authenticated TWR Preview Lightbox */}
      {twrPreviewModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          onClick={closeTwrPreview}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-white truncate">
                  {twrPreviewModal.doc.originalFileName} (Rev {twrPreviewModal.doc.revisionNumber})
                </h4>
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  {twrPreviewModal.doc.logicalFolderPath}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadTwr(twrPreviewModal.doc)}
                  className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={closeTwrPreview}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-950 p-2 overflow-auto flex items-center justify-center">
              {twrPreviewModal.doc.fileType.startsWith('image/') ? (
                <img
                  src={twrPreviewModal.blobUrl}
                  alt={twrPreviewModal.doc.originalFileName}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <iframe
                  src={twrPreviewModal.blobUrl}
                  title={twrPreviewModal.doc.originalFileName}
                  className="h-full w-full rounded-lg bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
