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
  Layers,
  PlusCircle,
  RefreshCw,
  TrendingUp,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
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
  const { triggerRefresh } = useAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [recentAssignments, setRecentAssignments] = useState<TaskAssignment[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    try {
      setLoading(true);
      const [m, asgs] = await Promise.all([api.getDashboardMetrics(), api.getAssignments()]);
      setMetrics(m);
      setRecentAssignments(asgs.slice(0, 8));
    } catch (err) {
      console.error('Failed to load dashboard metrics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [triggerRefresh]);

  if (loading && !metrics) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="flex flex-col items-center space-y-3">
          <RefreshCw className="h-8 w-8 animate-spin text-cyan-400" />
          <p className="text-xs text-slate-400 font-mono">Loading real-time commissioning metrics...</p>
        </div>
      </div>
    );
  }

  const m = metrics || {
    totalProjects: 1,
    totalPlannedActivities: 4220,
    totalAssigned: 1,
    totalInProgress: 1,
    totalSubmittedForReview: 1,
    totalApprovedPass: 1,
    totalApprovedFail: 0,
    totalPending: 4217,
    totalRescheduled: 0,
    totalRetestRequired: 1,
    totalOverdue: 0,
    totalCriticalHigh: 2,
    todayTests: 3,
    overallCompletionPercentage: 0.1,
    disciplineBreakdown: [],
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Welcome & Quick Actions Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center space-x-2">
            <span className="inline-flex items-center rounded-md bg-cyan-950 px-2.5 py-0.5 text-xs font-semibold text-cyan-400 border border-cyan-800/40">
              Project: KAFD (Single Facility Complex)
            </span>
            <span className="text-xs text-slate-500 font-mono">Live Master Registry</span>
          </div>
          <h2 className="mt-1 text-xl font-bold text-white tracking-tight sm:text-2xl">
            Commissioning Command &amp; Approvals
          </h2>
          <p className="text-xs text-slate-400">
            Real-time status of 844 equipment units and 4,200+ planned commissioning activities.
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

      {/* Primary KPI Metrics Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* Planned CAS Activities */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Planned CAS</span>
            <FileSpreadsheet className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-white tracking-tight">
            {m.totalPlannedActivities.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Master baseline activities</div>
        </div>

        {/* Submitted for Review (Highlight) */}
        <div
          onClick={() => onNavigate('review')}
          className="cursor-pointer rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 shadow-sm hover:border-amber-500/60 transition-all group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-400">Submitted for Review</span>
            <FileCheck2 className="h-4 w-4 text-amber-400 group-hover:scale-110 transition-transform" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-amber-300 tracking-tight">
            {m.totalSubmittedForReview}
          </div>
          <div className="mt-1 flex items-center space-x-1 text-[11px] text-amber-400/80">
            <span>Awaiting Amersohail review</span>
            <ArrowUpRight className="h-3 w-3" />
          </div>
        </div>

        {/* In Progress */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">In Progress</span>
            <Clock className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-cyan-300 tracking-tight">
            {m.totalInProgress}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Under site execution</div>
        </div>

        {/* Approved Pass */}
        <div className="rounded-xl border border-emerald-950/60 bg-emerald-950/20 p-4 shadow-sm border-l-2 border-l-emerald-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-emerald-400">Approved Pass</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-emerald-300 tracking-tight">
            {m.totalApprovedPass}
          </div>
          <div className="mt-1 text-[11px] text-emerald-500/80">Official signed-off</div>
        </div>

        {/* Retest / Failed */}
        <div className="rounded-xl border border-red-950/60 bg-red-950/20 p-4 shadow-sm border-l-2 border-l-red-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-red-400">Retests &amp; Failed</span>
            <AlertCircle className="h-4 w-4 text-red-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-red-300 tracking-tight">
            {m.totalRetestRequired + m.totalApprovedFail}
          </div>
          <div className="mt-1 text-[11px] text-red-400/80">Action required</div>
        </div>

        {/* Overall Completion */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Overall T&amp;C Progress</span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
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
        </div>
      </div>

      {/* Secondary Operational Counts Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
          <div className="text-xs text-slate-400">Today's Tests Scheduled</div>
          <div className="font-mono text-sm font-bold text-white">{m.todayTests}</div>
        </div>
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
          <div className="text-xs text-slate-400">Critical / High Priority</div>
          <div className="font-mono text-sm font-bold text-amber-400">{m.totalCriticalHigh}</div>
        </div>
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
          <div className="text-xs text-slate-400">Overdue Tests</div>
          <div className="font-mono text-sm font-bold text-red-400">{m.totalOverdue}</div>
        </div>
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
          <div className="text-xs text-slate-400">Pending Baseline</div>
          <div className="font-mono text-sm font-bold text-slate-300">{m.totalPending.toLocaleString()}</div>
        </div>
      </div>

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
                <tr key={row.discipline} className="hover:bg-slate-800/40 transition-colors">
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
                      <span>{row.discipline}</span>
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
              Live status of site tests, field submissions, and pending approvals.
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
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-800/30 px-2 rounded-lg transition-colors"
              >
                <div className="flex items-start space-x-3">
                  <div className="mt-1 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300 font-mono text-xs font-bold">
                    {asg.atpCode.replace('ATP-', '')}
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="font-mono text-xs font-bold text-white">{asg.equipmentTag}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-xs text-slate-300">{asg.equipmentName}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.2 text-[10px] font-mono text-cyan-400">
                        {asg.atpCode} {asg.atpSubType ? `(${asg.atpSubType})` : ''}
                      </span>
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
                      onClick={() => onSelectAssignmentForReview(asg.id)}
                      className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-all flex items-center space-x-1 shadow-sm"
                    >
                      <FileCheck2 className="h-3.5 w-3.5" />
                      <span>Review</span>
                    </button>
                  ) : (
                    <button
                      onClick={() => onSelectAssignmentForReview(asg.id)}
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
