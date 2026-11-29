import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { DashboardMetrics, TaskAssignment } from '../types';

interface AdminDashboardProps {
  onNavigate: (tab: string) => void;
  onOpenAssignModal: () => void;
  onSelectAssignmentForReview: (assignmentId: string) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onNavigate,
  onOpenAssignModal,
  onSelectAssignmentForReview,
}) => {
  const { triggerRefresh, selectedProjectId, projects } = useAuth();
  const { tasks: liveTasks, metrics: liveMetrics, equipment: liveEquipment, twrDocuments: liveTwrs, realtimeConnected } = useRealtime();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recentAssignments, setRecentAssignments] = useState<TaskAssignment[]>([]);
  const [loading, setLoading] = useState(false);

  // Synchronize immediately when real-time snapshot fires
  useEffect(() => {
    if (liveTasks) {
      const filtered =
        selectedProjectId && selectedProjectId !== 'All'
          ? liveTasks.filter((t) => t.projectId === selectedProjectId)
          : liveTasks;
      setRecentAssignments(filtered.slice(0, 8));
      setLoading(false);
    }
  }, [liveTasks, selectedProjectId]);

  useEffect(() => {
    if (liveMetrics) {
      setMetrics(liveMetrics);
      setLoading(false);
    }
  }, [liveMetrics]);

  const loadData = async () => {
    try {
      if (!liveMetrics && !metrics) setLoading(true);
      const [m, asgs] = await Promise.all([
        api.getDashboardMetrics(selectedProjectId !== 'All' ? selectedProjectId : undefined),
        api.getAssignments(),
      ]);
      if (!liveMetrics) setMetrics(m);
      if (!realtimeConnected) {
        const filtered =
          selectedProjectId && selectedProjectId !== 'All'
            ? asgs.filter((t) => t.projectId === selectedProjectId)
            : asgs;
        setRecentAssignments(filtered.slice(0, 8));
      }
    } catch (err) {
      console.error('Failed to load dashboard metrics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [triggerRefresh, selectedProjectId]);

  const currentProjectName = projects.find((p) => p.id === selectedProjectId)?.name || (projects.length === 0 ? 'No Active Projects' : 'All Projects');

  const m: DashboardMetrics = liveMetrics || metrics || {
    totalProjects: projects.length,
    totalPlannedActivities: 0,
    totalAssigned: liveTasks.filter((a) => a.active !== false && a.status === 'Assigned').length,
    totalInProgress: liveTasks.filter((a) => a.active !== false && a.status === 'In Progress').length,
    totalSubmittedForReview: liveTasks.filter((a) => a.active !== false && a.status === 'Submitted for Review').length,
    totalApprovedPass: liveTasks.filter((a) => a.status === 'Completed–Pass').length,
    totalApprovedFail: liveTasks.filter((a) => a.status === 'Failed').length,
    totalPending: 0,
    totalRescheduled: liveTasks.filter((a) => a.status === 'Rescheduled').length,
    totalRetestRequired: liveTasks.filter((a) => a.status === 'Retest Required').length,
    totalOverdue: 0,
    totalCriticalHigh: liveTasks.filter((a) => (a.priority === 'Critical' || a.priority === 'High') && a.status !== 'Completed–Pass').length,
    todayTests: 0,
    overallCompletionPercentage: 0,
    disciplineBreakdown: [
      { discipline: 'Mechanical', totalActivities: 0, assigned: 0, inProgress: 0, submitted: 0, approvedPass: 0, approvedFail: 0, completionPercentage: 0 },
      { discipline: 'Electrical', totalActivities: 0, assigned: 0, inProgress: 0, submitted: 0, approvedPass: 0, approvedFail: 0, completionPercentage: 0 },
      { discipline: 'ICT', totalActivities: 0, assigned: 0, inProgress: 0, submitted: 0, approvedPass: 0, approvedFail: 0, completionPercentage: 0 },
    ],
  };

  return (
    <div className="space-y-6 pb-12">
      {projects.length === 0 && (
        <div className="rounded-2xl border border-cyan-500/30 bg-cyan-950/20 p-5 shadow-lg backdrop-blur-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <span className="inline-flex items-center rounded-md bg-cyan-500/20 px-2 py-0.5 text-xs font-mono font-bold text-cyan-300 border border-cyan-500/40">
                ✨ Clean Zero Slate Initialized
              </span>
              <h3 className="mt-1.5 text-base font-bold text-white">No Projects Active Yet</h3>
              <p className="text-xs text-slate-300 mt-0.5">
                All mock and demo data have been completely removed. Initialize your scope by creating your project, then upload your CAS Master Schedule.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onNavigate('projects')}
                className="flex items-center space-x-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-cyan-600/30 hover:bg-cyan-500 transition-colors"
              >
                <PlusCircle className="h-4 w-4" />
                <span>Create First Project</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Welcome & Quick Actions Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center space-x-2">
            <span className="inline-flex items-center rounded-md bg-cyan-950 px-2.5 py-0.5 text-xs font-semibold text-cyan-400 border border-cyan-800/40">
              Project: {currentProjectName}
            </span>
            <span className="flex items-center space-x-1 rounded bg-emerald-950/60 px-2 py-0.5 text-[10px] font-mono text-emerald-300 border border-emerald-800/40">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
              <span>Firestore Live Snapshot Sync</span>
            </span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-white tracking-tight sm:text-2xl">
            Commissioning Command &amp; Approvals
          </h2>
          <p className="text-xs text-slate-400">
            Real-time status of {liveEquipment?.length || 0} equipment units and {m.totalPlannedActivities.toLocaleString()} planned commissioning activities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {m.totalSubmittedForReview > 0 && (
            <button
              id="dash-jump-review-btn"
              onClick={() => onNavigate('review')}
              className="flex items-center space-x-1.5 rounded-lg bg-amber-500/20 px-3 py-2 text-xs font-semibold text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition-all shadow-sm"
            >
              <FileCheck2 className="h-4 w-4 text-amber-400" />
              <span>Review Submissions ({m.totalSubmittedForReview})</span>
            </button>
          )}

          <button
            id="dash-assign-test-btn"
            onClick={onOpenAssignModal}
            className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 transition-all"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Assign Test</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Metrics Grid with Deep Linking */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* Planned CAS Activities - Links to CAS Sheet */}
        <div
          onClick={() => onNavigate('cas')}
          className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm hover:border-cyan-500/50 hover:bg-slate-800/90 transition-all group"
          title="Click to view CAS Master Schedule"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 group-hover:text-cyan-300 transition-colors">Planned CAS</span>
            <FileSpreadsheet className="h-4 w-4 text-slate-400 group-hover:text-cyan-400 transition-colors" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tracking-tight">
            {m.totalPlannedActivities.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 group-hover:text-cyan-400 transition-colors">
            <span>Master baseline sheet</span>
            <ArrowUpRight className="h-3 w-3" />
          </div>
        </div>

        {/* Submitted for Review - Links to Approvals */}
        <div
          onClick={() => onNavigate('review')}
          className="cursor-pointer rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 shadow-sm hover:border-amber-500/60 hover:bg-amber-950/40 transition-all group"
          title="Click to review pending test submissions"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-400">Submitted for Review</span>
            <FileCheck2 className="h-4 w-4 text-amber-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-amber-300 tracking-tight">
            {m.totalSubmittedForReview}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-amber-400/80 group-hover:text-amber-300">
            <span>Awaiting review</span>
            <ArrowUpRight className="h-3 w-3" />
          </div>
        </div>

        {/* In Progress - Links to Task Queue */}
        <div
          onClick={() => onNavigate('assign')}
          className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm hover:border-cyan-500/50 hover:bg-slate-800/90 transition-all group"
          title="Click to view tasks currently in progress"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 group-hover:text-cyan-300 transition-colors">In Progress</span>
            <Clock className="h-4 w-4 text-cyan-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-cyan-300 tracking-tight">
            {m.totalInProgress}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 group-hover:text-cyan-400 transition-colors">
            <span>Active site execution</span>
            <ArrowUpRight className="h-3 w-3" />
          </div>
        </div>

        {/* Approved Pass - Links to Equipment Dictionary */}
        <div
          onClick={() => onNavigate('equipment')}
          className="cursor-pointer rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 shadow-sm hover:border-emerald-500/60 hover:bg-emerald-950/40 transition-all group"
          title="Click to view completed equipment units"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-400">Approved Pass</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-300 tracking-tight">
            {m.totalApprovedPass}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-emerald-500/80 group-hover:text-emerald-400">
            <span>Official signed-off</span>
            <ArrowUpRight className="h-3 w-3" />
          </div>
        </div>

        {/* Retest / Failed - Links to Task Queue */}
        <div
          onClick={() => onNavigate('assign')}
          className="cursor-pointer rounded-xl border border-red-500/35 bg-red-950/20 p-4 shadow-sm hover:border-red-500/60 hover:bg-red-950/40 transition-all group"
          title="Click to view items requiring re-testing"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-red-400">Retests &amp; Failed</span>
            <AlertCircle className="h-4 w-4 text-red-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-red-300 tracking-tight">
            {m.totalRetestRequired + m.totalApprovedFail}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-red-400/80 group-hover:text-red-300">
            <span>Action required</span>
            <ArrowUpRight className="h-3 w-3" />
          </div>
        </div>

        {/* Overall Completion - Links to Equipment Dictionary Real-Time Progress */}
        <div
          onClick={() => onNavigate('equipment')}
          className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm hover:border-cyan-500/50 hover:bg-slate-800/90 transition-all group"
          title="Click to view real-time equipment progress dictionary"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 group-hover:text-cyan-300 transition-colors">Overall T&amp;C Progress</span>
            <TrendingUp className="h-4 w-4 text-emerald-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tracking-tight">
            {m.overallCompletionPercentage}%
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-cyan-500 to-emerald-500 rounded-full transition-all"
              style={{ width: `${Math.max(m.overallCompletionPercentage, 3)}%` }}
            ></div>
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 group-hover:text-cyan-400 transition-colors">
            <span>Live Dictionary</span>
            <ArrowUpRight className="h-2.5 w-2.5" />
          </div>
        </div>
      </div>

      {/* Secondary Operational Counts Strip with Deep Links */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div
          onClick={() => onNavigate('schedule')}
          className="cursor-pointer flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5 hover:border-cyan-500/50 hover:bg-slate-800/80 transition-all group"
          title="Click to view Scheduled Tests in Calendar"
        >
          <div className="text-xs text-slate-400 group-hover:text-cyan-300 transition-colors">Today's Tests Scheduled</div>
          <div className="flex items-center space-x-1">
            <span className="font-mono text-sm font-bold text-white">{m.todayTests}</span>
            <ArrowUpRight className="h-3 w-3 text-slate-500 group-hover:text-cyan-400 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
        <div
          onClick={() => onNavigate('assign')}
          className="cursor-pointer flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5 hover:border-amber-500/50 hover:bg-slate-800/80 transition-all group"
          title="Click to view Critical/High priority tests"
        >
          <div className="text-xs text-slate-400 group-hover:text-amber-300 transition-colors">Critical / High Priority</div>
          <div className="flex items-center space-x-1">
            <span className="font-mono text-sm font-bold text-amber-400">{m.totalCriticalHigh}</span>
            <ArrowUpRight className="h-3 w-3 text-slate-500 group-hover:text-amber-400 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
        <div
          onClick={() => onNavigate('assign')}
          className="cursor-pointer flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5 hover:border-red-500/50 hover:bg-slate-800/80 transition-all group"
          title="Click to view Overdue tests"
        >
          <div className="text-xs text-slate-400 group-hover:text-red-300 transition-colors">Overdue Tests</div>
          <div className="flex items-center space-x-1">
            <span className="font-mono text-sm font-bold text-red-400">{m.totalOverdue}</span>
            <ArrowUpRight className="h-3 w-3 text-slate-500 group-hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
        <div
          onClick={() => onNavigate('cas')}
          className="cursor-pointer flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5 hover:border-cyan-500/50 hover:bg-slate-800/80 transition-all group"
          title="Click to view Pending Baseline activities"
        >
          <div className="text-xs text-slate-400 group-hover:text-cyan-300 transition-colors">Pending Baseline</div>
          <div className="flex items-center space-x-1">
            <span className="font-mono text-sm font-bold text-slate-300">{m.totalPending.toLocaleString()}</span>
            <ArrowUpRight className="h-3 w-3 text-slate-500 group-hover:text-cyan-400 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
      </div>

      {/* Two-Stage Commissioning & TWR Cloud Workflow Strip */}
      {(() => {
        const wf = m.workflowBreakdown || {
          totalEquipment: liveEquipment?.length || 0,
          internalAssigned: 0,
          internalInProgress: 0,
          internalPendingReview: 0,
          internalPassed: 0,
          internalFailed: 0,
          internalReturnedOrRetest: 0,
          readyForConsultantInspection: 0,
          consultantAssigned: 0,
          consultantInProgress: 0,
          consultantPendingReview: 0,
          consultantPassed: 0,
          consultantFailed: 0,
          consultantReturnedOrRetest: 0,
          twrUploadedPendingApproval: (liveTwrs || []).filter(
            (t) =>
              t.isLatestRevision !== false &&
              (t.approvalStatus === 'Uploaded — Pending Submission' ||
                t.approvalStatus === 'Submitted for Consultant Review')
          ).length,
          twrApprovedCount: (liveTwrs || []).filter(
            (t) => t.isLatestRevision !== false && t.approvalStatus === 'Consultant Test — Passed'
          ).length,
          fullyPassedAndClosed: 0,
        };

        return (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="flex items-center space-x-2">
                  <ShieldCheck className="h-4 w-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Two-Stage Commissioning &amp; TWR Workflow Status
                  </h3>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Live unique-equipment progression across Stage 1 (Internal Test) and Stage 2 (Consultant Test &amp; Cloud TWR).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onNavigate('twr-repository')}
                  className="whitespace-nowrap shrink-0 flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:border-cyan-500/40 hover:bg-slate-800 transition-colors"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Open TWR Repository</span>
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div
                onClick={() => onNavigate('review')}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 hover:border-amber-500/40 hover:bg-slate-900 transition-all group"
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Stage 1: Internal Review</span>
                  <ArrowUpRight className="h-3 w-3 text-slate-500 group-hover:text-amber-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-amber-300">
                  {wf.internalPendingReview}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Passed: <span className="font-mono text-slate-300">{wf.internalPassed}</span> • Active:{' '}
                  <span className="font-mono text-slate-300">{wf.internalAssigned + wf.internalInProgress}</span>
                </div>
              </div>

              <div
                onClick={() => onNavigate('equipment')}
                className="cursor-pointer rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3.5 hover:border-cyan-400/60 hover:bg-cyan-950/35 transition-all group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-cyan-300">
                  <span>Ready for Consultant</span>
                  <ArrowUpRight className="h-3 w-3 text-cyan-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-cyan-200">
                  {wf.readyForConsultantInspection}
                </div>
                <div className="mt-1 text-[11px] text-cyan-400/80">
                  Internal passed, Stage 2 unlocked
                </div>
              </div>

              <div
                onClick={() => onNavigate('review')}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 hover:border-amber-500/40 hover:bg-slate-900 transition-all group"
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Stage 2: Consultant Review</span>
                  <ArrowUpRight className="h-3 w-3 text-slate-500 group-hover:text-amber-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-amber-300">
                  {wf.consultantPendingReview}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  In execution:{' '}
                  <span className="font-mono text-slate-300">{wf.consultantAssigned + wf.consultantInProgress}</span>
                </div>
              </div>

              <div
                onClick={() => onNavigate('twr-repository')}
                className="cursor-pointer rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 hover:border-cyan-500/40 hover:bg-slate-900 transition-all group"
              >
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>TWR Pending Approval</span>
                  <ArrowUpRight className="h-3 w-3 text-slate-500 group-hover:text-cyan-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-white">
                  {wf.twrUploadedPendingApproval}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Approved TWRs: <span className="font-mono text-emerald-400">{wf.twrApprovedCount}</span>
                </div>
              </div>

              <div
                onClick={() => onNavigate('equipment')}
                className="cursor-pointer rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-3.5 hover:border-emerald-400/60 hover:bg-emerald-950/35 transition-all group"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-400">
                  <span>Fully Passed &amp; Closed</span>
                  <ArrowUpRight className="h-3 w-3 text-emerald-400" />
                </div>
                <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-emerald-300">
                  {wf.fullyPassedAndClosed}
                </div>
                <div className="mt-1 text-[11px] text-emerald-400/80">
                  of <span className="font-mono">{wf.totalEquipment.toLocaleString()}</span> units closed
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Per-Discipline Breakdown Table (Mandated by Prompt) */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Discipline Commissioning Matrix</h3>
            <p className="text-xs text-slate-400">
              Live tracking breakdown across Mechanical, Electrical, and ICT systems.
            </p>
          </div>
          <button
            onClick={() => onNavigate('cas')}
            className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 flex items-center space-x-1"
          >
            <span>View All CAS Activities</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px] uppercase">
                <th className="pb-3 font-semibold">Discipline</th>
                <th className="pb-3 font-semibold">Planned CAS</th>
                <th className="pb-3 font-semibold">Assigned</th>
                <th className="pb-3 font-semibold">In Progress</th>
                <th className="pb-3 font-semibold text-amber-400">Submitted</th>
                <th className="pb-3 font-semibold text-emerald-400">Approved Pass</th>
                <th className="pb-3 font-semibold text-red-400">Approved Fail</th>
                <th className="pb-3 font-semibold">Progress Bar</th>
                <th className="pb-3 font-semibold text-right">% Done</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {m.disciplineBreakdown.map((row) => (
                <tr
                  key={row.discipline}
                  onClick={() => onNavigate('cas')}
                  className="cursor-pointer hover:bg-slate-800/60 transition-colors group"
                  title={`Click to view ${row.discipline} activities in CAS Master Schedule`}
                >
                  <td className="py-3 font-semibold text-slate-200">
                    <div className="flex items-center space-x-2">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          row.discipline === 'Mechanical'
                            ? 'bg-blue-400'
                            : row.discipline === 'Electrical'
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                        }`}
                      ></span>
                      <span className="group-hover:text-cyan-400 transition-colors font-bold">{row.discipline}</span>
                      <ArrowUpRight className="h-3 w-3 text-cyan-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  </td>
                  <td className="py-3 font-mono text-slate-300">{row.totalActivities.toLocaleString()}</td>
                  <td className="py-3 font-mono text-slate-300">{row.assigned}</td>
                  <td className="py-3 font-mono text-cyan-400">{row.inProgress}</td>
                  <td className="py-3 font-mono font-semibold text-amber-400">{row.submitted}</td>
                  <td className="py-3 font-mono font-semibold text-emerald-400">{row.approvedPass}</td>
                  <td className="py-3 font-mono text-red-400">{row.approvedFail}</td>
                  <td className="py-3 w-48">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          row.discipline === 'Mechanical'
                            ? 'bg-blue-500'
                            : row.discipline === 'Electrical'
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.max(row.completionPercentage, 2)}%` }}
                      ></div>
                    </div>
                  </td>
                  <td className="py-3 font-mono text-right font-bold text-slate-200">{row.completionPercentage}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Commissioning Assignments Feed */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Active Test Execution Queue</h3>
            <p className="text-xs text-slate-400">
              Live status of site tests, field submissions, and pending approvals. Click any item to view details.
            </p>
          </div>
          <button
            onClick={() => onNavigate('schedule')}
            className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 flex items-center space-x-1"
          >
            <span>Open Calendar Schedule</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>

        <div className="mt-3 divide-y divide-slate-800/60">
          {recentAssignments.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">No active test assignments yet.</div>
          ) : (
            recentAssignments.map((asg) => (
              <div
                key={asg.id}
                onClick={() => onSelectAssignmentForReview(asg.id)}
                className="cursor-pointer flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-800/50 px-2 rounded-lg transition-colors group"
                title="Click to open execution details"
              >
                <div className="flex items-start space-x-3">
                  <div className="mt-1 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300 font-mono text-xs font-bold group-hover:bg-cyan-500/20 group-hover:text-cyan-300 transition-colors">
                    {asg.atpCode.replace('ATP-', '')}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white group-hover:text-cyan-300 transition-colors">{asg.equipmentTag}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-xs text-slate-300">{asg.equipmentName}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-cyan-400">
                        {asg.atpCode} {asg.atpSubType ? `(${asg.atpSubType})` : ''}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold border ${
                          (asg.testStage || 'Internal') === 'Consultant'
                            ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/30'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        {(asg.testStage || 'Internal') === 'Consultant' ? 'Stage 2: Consultant' : 'Stage 1: Internal'}
                      </span>
                      {asg.latestTwrDocumentId && (
                        <span className="rounded bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300 border border-emerald-500/30">
                          TWR Uploaded
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center space-x-3 text-[11px] text-slate-400">
                      <span>Assigned to: <strong className="text-slate-300">{asg.assignedToName}</strong></span>
                      <span>Scheduled: {asg.scheduledDate} {asg.scheduledTime}</span>
                      <span className="font-medium text-slate-400">{asg.buildingName}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-2 self-end sm:self-center">
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      asg.status === 'Submitted for Review'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : asg.status === 'In Progress'
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : asg.status === 'Completed–Pass'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : asg.status === 'Failed' || asg.status === 'Retest Required'
                        ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {asg.status}
                  </span>

                  {asg.status === 'Submitted for Review' ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectAssignmentForReview(asg.id);
                      }}
                      className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-all flex items-center space-x-1 shadow-sm"
                    >
                      <FileCheck2 className="h-3.5 w-3.5" />
                      <span>Review</span>
                    </button>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectAssignmentForReview(asg.id);
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-1 text-xs text-slate-300 hover:bg-slate-700 transition-all flex items-center space-x-1"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Details</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
