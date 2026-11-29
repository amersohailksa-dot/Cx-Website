import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  FileUp,
  HardHat,
  MapPin,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { TaskAssignment } from '../types';

interface TeamDashboardProps {
  onOpenExecution: (assignmentId: string) => void;
  onViewDetails: (assignmentId: string) => void;
}

export const TeamDashboard: React.FC<TeamDashboardProps> = ({ onOpenExecution, onViewDetails }) => {
  const { user, triggerRefresh, broadcastRefresh } = useAuth();
  const { tasks: liveTasks, twrDocuments: liveTwrs, realtimeConnected } = useRealtime();
  const [tasks, setTasks] = useState<TaskAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<string>('All');
  const [stageFilter, setStageFilter] = useState<'All' | 'Internal' | 'Consultant'>('All');
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Real-time synchronization whenever Firestore snapshot fires
  useEffect(() => {
    if (liveTasks !== undefined) {
      const myTasks =
        user?.role === 'admin'
          ? liveTasks
          : liveTasks.filter((t) => t.assignedToUserId === user?.id);
      setTasks(myTasks);
      setLoading(false);
    }
  }, [liveTasks, user]);

  const loadTasks = async () => {
    try {
      if (tasks.length === 0 && (!liveTasks || liveTasks.length === 0)) setLoading(true);
      const data = await api.getAssignments({ projectId: 'All' });
      const myTasks =
        user?.role === 'admin'
          ? data
          : data.filter((t) => t.assignedToUserId === user?.id);
      setTasks(myTasks);
    } catch (err) {
      console.error('Failed to load assignments:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTasks();
  }, [triggerRefresh]);

  const [actionError, setActionError] = useState<string | null>(null);

  const handleAccept = async (id: string) => {
    try {
      setActionError(null);
      setActionLoading(id);
      await api.acceptAssignment(id);
      broadcastRefresh();
    } catch (err: any) {
      setActionError(err.message || 'Failed to accept task');
    } finally {
      setActionLoading(null);
    }
  };

  const handleStart = async (id: string) => {
    try {
      setActionError(null);
      setActionLoading(id);
      await api.startTest(id);
      broadcastRefresh();
      onOpenExecution(id);
    } catch (err: any) {
      setActionError(err.message || 'Failed to start test');
    } finally {
      setActionLoading(null);
    }
  };

  const todayStr = new Date().toISOString().split('T')[0];

  const filteredTasks = tasks.filter((t) => {
    const taskStage = t.testStage || 'Internal';
    if (stageFilter !== 'All' && taskStage !== stageFilter) return false;
    if (filterTab === 'All') return true;
    if (filterTab === 'Today') return t.scheduledDate === todayStr;
    if (filterTab === 'In Progress') return t.status === 'In Progress';
    if (filterTab === 'Submitted') return t.status === 'Submitted for Review';
    if (filterTab === 'Returned') return t.status === 'Returned for Correction';
    if (filterTab === 'Retests') return t.status === 'Retest Required' || t.status === 'Retest In Progress';
    if (filterTab === 'Completed') return t.status === 'Completed–Pass';
    return true;
  });

  const countToday = tasks.filter((t) => t.scheduledDate === todayStr).length;
  const countInProgress = tasks.filter((t) => t.status === 'In Progress').length;
  const countSubmitted = tasks.filter((t) => t.status === 'Submitted for Review').length;
  const countReturned = tasks.filter((t) => t.status === 'Returned for Correction').length;
  const countRetests = tasks.filter((t) => t.status === 'Retest Required' || t.status === 'Retest In Progress').length;
  const countCompleted = tasks.filter((t) => t.status === 'Completed–Pass').length;

  return (
    <div className="space-y-6 pb-16">
      {/* Welcome Header */}
      <div className="rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-900 via-slate-900 to-slate-950 p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center space-x-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-600/20 text-cyan-400 border border-cyan-500/30">
              <HardHat className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold text-white sm:text-lg">
                  Field Technician Console
                </h2>
                <span className="rounded bg-cyan-950 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 border border-cyan-800/40">
                  {user?.discipline} Discipline
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Logged in as <strong>{user?.fullName}</strong>. Real-time test assignments and digital checklists.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <span className="text-xs text-slate-400">Date:</span>
            <span className="font-mono text-xs font-semibold text-cyan-300 rounded bg-slate-800 px-2.5 py-1">
              {todayStr}
            </span>
          </div>
        </div>
      </div>

      {/* Quick Metrics Bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div
          onClick={() => setFilterTab('All')}
          className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
            filterTab === 'All' ? 'border-cyan-500 bg-cyan-950/20' : 'border-slate-800 bg-slate-900/70 hover:bg-slate-800/60'
          }`}
        >
          <div className="text-xs text-slate-400 font-medium">All Assigned</div>
          <div className="mt-1 font-mono text-xl font-bold text-white">{tasks.length}</div>
        </div>

        <div
          onClick={() => setFilterTab('Today')}
          className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
            filterTab === 'Today' ? 'border-cyan-500 bg-cyan-950/20' : 'border-slate-800 bg-slate-900/70 hover:bg-slate-800/60'
          }`}
        >
          <div className="text-xs text-slate-400 font-medium">Today's Tests</div>
          <div className="mt-1 font-mono text-xl font-bold text-cyan-300">{countToday}</div>
        </div>

        <div
          onClick={() => setFilterTab('In Progress')}
          className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
            filterTab === 'In Progress' ? 'border-cyan-500 bg-cyan-950/20' : 'border-slate-800 bg-slate-900/70 hover:bg-slate-800/60'
          }`}
        >
          <div className="text-xs text-slate-400 font-medium">In Progress</div>
          <div className="mt-1 font-mono text-xl font-bold text-blue-400">{countInProgress}</div>
        </div>

        <div
          onClick={() => setFilterTab('Submitted')}
          className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
            filterTab === 'Submitted' ? 'border-amber-500 bg-amber-950/20' : 'border-slate-800 bg-slate-900/70 hover:bg-slate-800/60'
          }`}
        >
          <div className="text-xs text-amber-400 font-medium">Submitted for Review</div>
          <div className="mt-1 font-mono text-xl font-bold text-amber-300">{countSubmitted}</div>
        </div>

        <div
          onClick={() => setFilterTab('Returned')}
          className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
            filterTab === 'Returned' ? 'border-red-500 bg-red-950/20' : 'border-slate-800 bg-slate-900/70 hover:bg-slate-800/60'
          }`}
        >
          <div className="text-xs text-red-400 font-medium">Returned for Correction</div>
          <div className="mt-1 font-mono text-xl font-bold text-red-300">{countReturned}</div>
        </div>

        <div
          onClick={() => setFilterTab('Completed')}
          className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
            filterTab === 'Completed' ? 'border-emerald-500 bg-emerald-950/20' : 'border-slate-800 bg-slate-900/70 hover:bg-slate-800/60'
          }`}
        >
          <div className="text-xs text-emerald-400 font-medium">Completed Pass</div>
          <div className="mt-1 font-mono text-xl font-bold text-emerald-300">{countCompleted}</div>
        </div>
      </div>

      {actionError && (
        <div className="flex items-center justify-between rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-2.5 text-xs text-red-200">
          <div className="flex items-center space-x-2">
            <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            onClick={() => setActionError(null)}
            className="text-[11px] font-semibold text-red-300 hover:text-white ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter Tabs Strip */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-800 pb-2">
        <div className="flex space-x-1.5 overflow-x-auto">
          {['All', 'Today', 'In Progress', 'Submitted', 'Returned', 'Retests', 'Completed'].map((tab) => (
            <button
              key={tab}
              id={`filter-task-${tab.toLowerCase().replace(' ', '-')}`}
              onClick={() => setFilterTab(tab)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${
                filterTab === tab
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex items-center space-x-1 shrink-0">
          {(['All', 'Internal', 'Consultant'] as const).map((stg) => (
            <button
              key={stg}
              onClick={() => setStageFilter(stg)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                stageFilter === stg
                  ? 'bg-slate-800 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 border border-transparent'
              }`}
            >
              {stg === 'All' ? 'All Stages' : stg === 'Internal' ? 'Stage 1: Internal' : 'Stage 2: Consultant'}
            </button>
          ))}
        </div>
      </div>

      {/* Tasks List */}
      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-12 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-slate-600" />
          <h3 className="mt-2 text-sm font-semibold text-slate-300">No tasks in this category</h3>
          <p className="mt-1 text-xs text-slate-500">
            All caught up or switch filters to view other assigned testing activities.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredTasks.map((task) => (
            <div
              key={task.id}
              className={`flex flex-col justify-between rounded-2xl border bg-slate-900/80 p-5 shadow-md transition-all hover:border-slate-700 ${
                task.priority === 'Critical'
                  ? 'border-red-900/40'
                  : task.status === 'Submitted for Review'
                  ? 'border-amber-900/30'
                  : 'border-slate-800'
              }`}
            >
              <div>
                {/* Header: Task Title, Tag & Priority */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-bold text-cyan-400 tracking-wide">
                        {task.equipmentTag || 'EQ-UNIT'}
                      </span>
                      <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-300 border border-cyan-800/40">
                        {task.atpCode} {task.atpSubType ? `• ${task.atpSubType}` : ''}
                      </span>
                      <span
                        className={`inline-flex items-center space-x-1 rounded px-2 py-0.5 text-[10px] font-semibold border ${
                          (task.testStage || 'Internal') === 'Consultant'
                            ? 'bg-cyan-500/15 text-cyan-200 border-cyan-500/40'
                            : 'bg-slate-800 text-slate-300 border-slate-700'
                        }`}
                      >
                        <ShieldCheck className="h-3 w-3 shrink-0" />
                        <span>{(task.testStage || 'Internal') === 'Consultant' ? 'Stage 2: Consultant Test' : 'Stage 1: Internal Test'}</span>
                      </span>
                    </div>
                    <h4 className="text-sm font-bold text-white mt-1 line-clamp-1">
                      {task.taskTitle && task.taskTitle !== 'undefined'
                        ? task.taskTitle
                        : `${task.equipmentTag} - ${task.atpCode} ${task.atpSubType ? `(${task.atpSubType})` : ''} Commissioning`}
                    </h4>
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">
                      {task.equipmentName}
                    </p>
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                      task.priority === 'Critical'
                        ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                        : task.priority === 'High'
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {task.priority}
                  </span>
                </div>

                {/* Attached Protocol & System */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center space-x-1 rounded-md bg-slate-800/90 px-2 py-1 text-[11px] text-slate-300 border border-slate-700/60">
                    <FileText className="h-3 w-3 text-cyan-400 shrink-0" />
                    <span className="truncate max-w-[200px]">
                      {task.checklistTitle && task.checklistTitle !== 'undefined'
                        ? task.checklistTitle
                        : `${task.atpCode} Commissioning Checklist`}
                    </span>
                  </div>
                  <span className="rounded-md bg-slate-800/60 px-2 py-1 text-[11px] text-slate-400 border border-slate-800">
                    {task.system}
                  </span>
                </div>

                {/* Location & Schedule info */}
                <div className="mt-3 space-y-1.5 text-xs text-slate-400 bg-slate-950/40 p-2.5 rounded-xl border border-slate-800/60">
                  <div className="flex items-center space-x-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                    <span className="truncate text-slate-300">{task.buildingName}</span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <Calendar className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                    <span>
                      {task.scheduledDate} at {task.scheduledTime} ({task.durationMinutes} mins)
                    </span>
                  </div>
                </div>

                {/* Prominent Task Description & Scope */}
                <div className="mt-3 rounded-xl border border-cyan-900/30 bg-cyan-950/20 p-2.5">
                  <div className="flex items-center space-x-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-400 font-mono mb-1">
                    <Sparkles className="h-3 w-3" />
                    <span>Task Description &amp; Directives</span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {task.instructions && task.instructions !== 'undefined' && task.instructions.trim() !== ''
                      ? task.instructions
                      : `Execute ${task.atpCode} verification per project IFC specifications and standard digital protocol. Record measured values and site photographic evidence.`}
                  </p>
                </div>

                {/* TWR Status Reminder for Stage 2 Consultant Tests */}
                {(task.testStage || 'Internal') === 'Consultant' && (() => {
                  const taskTwrs = (liveTwrs || []).filter(
                    (twr) =>
                      twr.assignmentId === task.id ||
                      (task.latestTwrDocumentId && twr.id === task.latestTwrDocumentId)
                  );
                  const latestTwr =
                    taskTwrs.find((twr) => twr.isLatestRevision !== false) ||
                    taskTwrs[0];

                  return (
                    <div
                      className={`mt-2.5 rounded-xl border p-2.5 text-xs ${
                        latestTwr
                          ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
                          : 'border-amber-500/35 bg-amber-950/20 text-amber-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center space-x-1.5 font-semibold text-[11px]">
                          <FileUp className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {latestTwr
                              ? `TWR — Consultant Test: Uploaded (Rev ${latestTwr.revisionNumber})`
                              : 'TWR Mandatory for Consultant Pass'}
                          </span>
                        </div>
                        {latestTwr && (
                          <span className="font-mono text-[10px] text-emerald-300 shrink-0">
                            {latestTwr.approvalStatus}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] opacity-85 truncate">
                        {latestTwr
                          ? latestTwr.originalFileName
                          : 'Upload signed/complete TWR document before submitting Consultant Pass.'}
                      </p>
                    </div>
                  );
                })()}

                {/* Prominent Admin Comment for Retest / Return */}
                {task.adminComment && (
                  <div className="mt-2.5 rounded-xl border border-red-500/40 bg-red-950/40 p-2.5 ring-1 ring-red-500/20">
                    <div className="flex items-center space-x-1.5 text-[10px] font-bold uppercase tracking-wider text-red-400 font-mono mb-1">
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      <span>Admin Reviewer Directive</span>
                    </div>
                    <p className="text-xs text-amber-200 leading-relaxed font-medium bg-black/30 p-2 rounded-lg border border-amber-500/20">
                      {task.adminComment}
                    </p>
                  </div>
                )}
              </div>

              {/* Status & Actions Footer */}
              <div className="mt-5 border-t border-slate-800/80 pt-3">
                <div className="flex items-center justify-between">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      task.status === 'Submitted for Review'
                        ? 'bg-amber-500/20 text-amber-300'
                        : task.status === 'In Progress'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : task.status === 'Completed–Pass'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : task.status === 'Returned for Correction'
                        ? 'bg-red-500/20 text-red-300 font-bold'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {task.status}
                  </span>

                  {/* Contextual Primary Action Button */}
                  {task.status === 'Assigned' && (
                    <button
                      id={`accept-btn-${task.id}`}
                      onClick={() => handleAccept(task.id)}
                      disabled={actionLoading === task.id}
                      className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 transition-all shadow-sm flex items-center space-x-1"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{actionLoading === task.id ? 'Accepting...' : 'Accept Task'}</span>
                    </button>
                  )}

                  {task.status === 'Accepted' && (
                    <button
                      id={`start-btn-${task.id}`}
                      onClick={() => handleStart(task.id)}
                      disabled={actionLoading === task.id}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-all shadow-sm flex items-center space-x-1"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Start Test</span>
                    </button>
                  )}

                  {(task.status === 'In Progress' || task.status === 'Retest In Progress' || task.status === 'Returned for Correction') && (
                    <button
                      id={`execute-btn-${task.id}`}
                      onClick={() => onOpenExecution(task.id)}
                      className="rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 transition-all flex items-center space-x-1"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      <span>{task.status === 'Returned for Correction' ? 'Revise Evidence' : 'Execute & Photos'}</span>
                    </button>
                  )}

                  {task.status === 'Submitted for Review' && (
                    <button
                      onClick={() => onViewDetails(task.id)}
                      className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-1 text-xs font-medium text-amber-300 hover:bg-amber-950/60 transition-all flex items-center space-x-1"
                    >
                      <FileCheck2 className="h-3.5 w-3.5" />
                      <span>Submitted (Locked)</span>
                    </button>
                  )}

                  {task.status === 'Completed–Pass' && (
                    <button
                      onClick={() => onViewDetails(task.id)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700 transition-all"
                    >
                      View Report
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
