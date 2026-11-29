import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Filter,
  Layers,
  MapPin,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  User as UserIcon,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import {
  ATPCode,
  Checklist,
  Discipline,
  Priority,
  TaskAssignment,
  TaskStatus,
  User,
} from '../types';

interface TaskAssignmentsManagerProps {
  onOpenAssignModal: () => void;
  onOpenExecution?: (assignmentId: string) => void;
  onNavigateToReview?: () => void;
}

export const TaskAssignmentsManager: React.FC<TaskAssignmentsManagerProps> = ({
  onOpenAssignModal,
  onOpenExecution,
  onNavigateToReview,
}) => {
  const { user, triggerRefresh, broadcastRefresh } = useAuth();
  const { tasks: liveTasks, teamMembers: liveUsers, twrDocuments: liveTwrs, refreshAll } = useRealtime();
  const [tasks, setTasks] = useState<TaskAssignment[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('All');
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [priorityFilter, setPriorityFilter] = useState<string>('All');

  // Modals state
  const [editingTask, setEditingTask] = useState<TaskAssignment | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [deletingTaskTag, setDeletingTaskTag] = useState<string>('');
  const [previewChecklist, setPreviewChecklist] = useState<Checklist | null>(null);
  const [previewChecklistLoading, setPreviewChecklistLoading] = useState<boolean>(false);
  const [allChecklists, setAllChecklists] = useState<Checklist[]>([]);
  const [activeUsers, setActiveUsers] = useState<User[]>([]);
  const [actionLoading, setActionLoading] = useState<boolean>(false);

  // Instant reactive synchronization from Firestore real-time snapshot
  useEffect(() => {
    if (liveTasks !== undefined) {
      setTasks(liveTasks);
      setLoading(false);
    }
  }, [liveTasks]);

  useEffect(() => {
    if (liveUsers) {
      setActiveUsers(liveUsers.filter((u) => u.active !== false));
    }
  }, [liveUsers]);

  const loadAssignments = async () => {
    try {
      if (tasks.length === 0 && (!liveTasks || liveTasks.length === 0)) setLoading(true);
      setError(null);
      const [asgList, chkList, userList] = await Promise.all([
        api.getAssignments({ projectId: 'All' }),
        api.getChecklists(),
        api.getUsers(),
      ]);
      setTasks(asgList);
      setAllChecklists(chkList);
      setActiveUsers(userList.filter((u) => u.active));
    } catch (err: any) {
      console.error('Failed to load assignments:', err);
      setError(err.message || 'Failed to load task assignments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssignments();
  }, [triggerRefresh]);

  // Handle Delete / Remove Task
  const handleConfirmDelete = async () => {
    if (!deletingTaskId) return;
    const targetId = deletingTaskId;
    try {
      setActionLoading(true);
      setTasks((prev) => prev.filter((t) => t.id !== targetId));
      await api.deleteAssignment(targetId);
      setDeletingTaskId(null);
      await refreshAll();
      broadcastRefresh();
      await loadAssignments();
    } catch (err: any) {
      setError(err.message || 'Failed to remove task');
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Preview Checklist
  const handleOpenChecklistPreview = async (checklistId: string) => {
    try {
      setPreviewChecklistLoading(true);
      const found = allChecklists.find((c) => c.id === checklistId);
      if (found) {
        setPreviewChecklist(found);
      } else {
        const list = await api.getChecklists();
        setAllChecklists(list);
        const match = list.find((c) => c.id === checklistId);
        if (match) setPreviewChecklist(match);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setPreviewChecklistLoading(false);
    }
  };

  // Filter tasks
  const filteredTasks = tasks.filter((t) => {
    const matchesSearch =
      searchQuery === '' ||
      (t.equipmentTag || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.equipmentName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.assignedToName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.taskTitle || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.atpCode || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (t.instructions || '').toLowerCase().includes(searchQuery.toLowerCase());

    const matchesDisc = disciplineFilter === 'All' || t.discipline === disciplineFilter;
    const matchesStage = stageFilter === 'All' || (t.testStage || 'Internal') === stageFilter;
    const matchesStatus = statusFilter === 'All' || t.status === statusFilter;
    const matchesPriority = priorityFilter === 'All' || t.priority === priorityFilter;

    return matchesSearch && matchesDisc && matchesStage && matchesStatus && matchesPriority;
  });

  // Metrics
  const countAssigned = tasks.filter((t) => t.status === 'Assigned' || t.status === 'Accepted').length;
  const countInProgress = tasks.filter((t) => t.status === 'In Progress').length;
  const countSubmitted = tasks.filter((t) => t.status === 'Submitted for Review').length;
  const countCompleted = tasks.filter((t) => t.status === 'Completed–Pass').length;
  const countIssues = tasks.filter(
    (t) => t.status === 'Retest Required' || t.status === 'Returned for Correction' || t.status === 'Failed'
  ).length;

  return (
    <div className="space-y-6">
      {/* Top Banner & Action Header */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="rounded-md bg-cyan-500/10 px-2.5 py-0.5 text-xs font-semibold text-cyan-400 border border-cyan-500/20">
                Admin Task Management
              </span>
              <span className="text-xs text-slate-400">• Project KAFD</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-white tracking-tight">
              Commissioning Task Assignments & Field Control
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Assign, edit, track, reassign, and remove field tasks. Changes and cancellations sync to technicians in real time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => loadAssignments()}
              className="flex items-center space-x-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700 hover:text-white transition"
              title="Refresh Tasks"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              onClick={onOpenAssignModal}
              className="flex items-center space-x-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 transition"
            >
              <Plus className="h-4 w-4" />
              <span>Assign New Test</span>
            </button>
          </div>
        </div>

        {/* Metrics Row */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] font-medium text-slate-400">Total Active</div>
            <div className="mt-1 text-lg font-bold text-white">{tasks.length}</div>
          </div>
          <div className="rounded-xl border border-cyan-900/30 bg-cyan-950/20 p-3">
            <div className="text-[11px] font-medium text-cyan-400">Pending Start</div>
            <div className="mt-1 text-lg font-bold text-cyan-300">{countAssigned}</div>
          </div>
          <div className="rounded-xl border border-blue-900/30 bg-blue-950/20 p-3">
            <div className="text-[11px] font-medium text-blue-400">In Field Progress</div>
            <div className="mt-1 text-lg font-bold text-blue-300">{countInProgress}</div>
          </div>
          <div className="rounded-xl border border-amber-900/30 bg-amber-950/20 p-3">
            <div className="text-[11px] font-medium text-amber-400">Review Pending</div>
            <div className="mt-1 text-lg font-bold text-amber-300">{countSubmitted}</div>
          </div>
          <div className="rounded-xl border border-emerald-900/30 bg-emerald-950/20 p-3">
            <div className="text-[11px] font-medium text-emerald-400">Completed Pass</div>
            <div className="mt-1 text-lg font-bold text-emerald-300">{countCompleted}</div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by equipment tag (e.g. AHU-001), technician name, task title, ATP code..."
            className="w-full rounded-xl border border-slate-700/80 bg-slate-950 pl-10 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Discipline */}
          <select
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
            className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-300 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All">All Disciplines</option>
            <option value="Mechanical">Mechanical</option>
            <option value="Electrical">Electrical</option>
            <option value="ICT">ICT</option>
          </select>

          {/* Test Stage */}
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
            className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-300 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All">All Stages</option>
            <option value="Internal">Stage 1: Internal Test</option>
            <option value="Consultant">Stage 2: Consultant Test</option>
          </select>

          {/* Status */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-300 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All">All Statuses</option>
            <option value="Assigned">Assigned</option>
            <option value="Accepted">Accepted</option>
            <option value="In Progress">In Progress</option>
            <option value="Submitted for Review">Submitted for Review</option>
            <option value="Completed–Pass">Completed–Pass</option>
            <option value="Returned for Correction">Returned for Correction</option>
            <option value="Retest Required">Retest Required</option>
            <option value="Failed">Failed</option>
          </select>

          {/* Priority */}
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-xl border border-slate-700/80 bg-slate-950 px-3 py-2 text-xs text-slate-300 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All">All Priorities</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
        </div>
      </div>

      {/* Task Cards Grid */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16 text-slate-400">
          <RefreshCw className="h-8 w-8 animate-spin text-cyan-400 mb-3" />
          <p className="text-sm font-medium">Loading field task assignments...</p>
        </div>
      ) : filteredTasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/40 py-16 text-center">
          <FileCheck2 className="h-12 w-12 text-slate-600 mb-3" />
          <h3 className="text-base font-bold text-white">No Task Assignments Found</h3>
          <p className="mt-1 max-w-sm text-xs text-slate-400">
            {searchQuery || disciplineFilter !== 'All' || statusFilter !== 'All'
              ? 'No tasks match the active filters. Try clearing your search filters.'
              : 'There are currently no active field testing assignments. Click below to assign a test to your team.'}
          </p>
          <button
            onClick={onOpenAssignModal}
            className="mt-4 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 transition"
          >
            Assign First Test
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredTasks.map((task) => {
            const displayTag = task.equipmentTag && task.equipmentTag !== 'undefined' ? task.equipmentTag : 'MEP Equipment';
            const displayName = task.equipmentName && task.equipmentName !== 'undefined' ? task.equipmentName : 'Equipment Unit';
            const displayTitle = task.taskTitle && task.taskTitle !== 'undefined' ? task.taskTitle : `${displayTag} - ${task.atpCode} Testing`;
            const stage = task.testStage || 'Internal';
            const linkedTwr =
              (liveTwrs || []).find((w) => w.id === task.latestTwrDocumentId) ||
              (liveTwrs || []).find((w) => w.assignmentId === task.id && w.isLatestRevision);

            return (
              <div
                key={task.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-lg hover:border-slate-700 transition"
              >
                <div>
                  {/* Card Header: Tag, ATP, Status */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-bold text-white tracking-wide">
                          {displayTag}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            stage === 'Consultant'
                              ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                              : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                          }`}
                        >
                          {stage} Test
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {task.discipline} · <span className="font-mono text-cyan-400">{task.atpCode} {task.atpSubType ? `(${task.atpSubType})` : ''}</span>
                        </span>
                      </div>
                      <h4 className="mt-1 text-xs font-semibold text-slate-300">
                        {displayName}
                      </h4>
                      {stage === 'Consultant' && (
                        <div className="mt-1 text-[11px] text-slate-400">
                          TWR Document:{' '}
                          {linkedTwr ? (
                            <span className="text-emerald-400 font-medium">
                              {linkedTwr.originalFileName} (Rev {linkedTwr.revisionNumber})
                            </span>
                          ) : (
                            <span className="text-amber-400">Not Uploaded Yet</span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end space-y-1">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          task.priority === 'Critical'
                            ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                            : task.priority === 'High'
                            ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {task.priority}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          task.status === 'Submitted for Review'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : task.status === 'In Progress'
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                            : task.status === 'Completed–Pass'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : task.status === 'Returned for Correction' || task.status === 'Failed'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                        }`}
                      >
                        {task.status}
                      </span>
                    </div>
                  </div>

                  {/* Task Title */}
                  <div className="mt-3 rounded-lg bg-slate-950/70 border border-slate-800/80 px-3 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Task Scope
                    </div>
                    <div className="text-xs font-semibold text-white mt-0.5">
                      {displayTitle}
                    </div>
                  </div>

                  {/* Assigned Technician & Location */}
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                    <div className="flex items-center space-x-2 rounded-lg bg-slate-950/40 p-2 border border-slate-800/50">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-400 shrink-0">
                        <UserCheck className="h-3.5 w-3.5" />
                      </div>
                      <div className="overflow-hidden">
                        <div className="text-[10px] text-slate-400">Assigned Technician</div>
                        <div className="font-semibold text-slate-200 truncate">
                          {task.assignedToName || 'Unassigned'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 rounded-lg bg-slate-950/40 p-2 border border-slate-800/50">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800 text-slate-400 shrink-0">
                        <Calendar className="h-3.5 w-3.5" />
                      </div>
                      <div className="overflow-hidden">
                        <div className="text-[10px] text-slate-400">Schedule</div>
                        <div className="font-semibold text-slate-200 truncate">
                          {task.scheduledDate} at {task.scheduledTime} ({task.durationMinutes}m)
                        </div>
                      </div>
                    </div>

                    {task.location && (
                      <div className="col-span-1 sm:col-span-2 flex items-center space-x-2 rounded-lg bg-slate-950/40 p-2 border border-slate-800/50">
                        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-400 shrink-0">
                          <MapPin className="h-3.5 w-3.5" />
                        </div>
                        <div className="overflow-hidden">
                          <div className="text-[10px] text-slate-400">Equipment Location</div>
                          <div className="font-semibold text-cyan-300 truncate">
                            {task.location}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Attached Checklist Bar */}
                  <div className="mt-2.5 flex items-center justify-between rounded-lg border border-cyan-900/30 bg-cyan-950/20 px-3 py-2 text-xs text-cyan-300">
                    <div className="flex items-center space-x-2 overflow-hidden">
                      <CheckSquare className="h-4 w-4 text-cyan-400 shrink-0" />
                      <span className="truncate font-medium">
                        {task.checklistTitle || `${task.atpCode} Standard Protocol`}
                      </span>
                    </div>
                    {task.checklistId && (
                      <button
                        onClick={() => handleOpenChecklistPreview(task.checklistId)}
                        className="ml-2 flex items-center space-x-1 rounded px-2 py-0.5 text-[11px] font-semibold text-cyan-400 hover:bg-cyan-900/40 shrink-0"
                      >
                        <Eye className="h-3 w-3" />
                        <span>Inspect</span>
                      </button>
                    )}
                  </div>

                  {/* Task Instructions / Description Preview */}
                  <div className="mt-2.5 rounded-lg border border-slate-800/80 bg-slate-950/60 p-3 text-xs">
                    <div className="flex items-center space-x-1.5 text-slate-400 font-semibold mb-1">
                      <FileText className="h-3.5 w-3.5 text-cyan-400" />
                      <span>Technician Instructions:</span>
                    </div>
                    <p className="text-slate-300 leading-relaxed line-clamp-3">
                      {task.instructions || 'Perform functional testing as per project specifications.'}
                    </p>
                  </div>
                </div>

                {/* Admin Management Action Bar */}
                <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3">
                  <div className="text-[11px] text-slate-500">
                    ID: <span className="font-mono">{task.id}</span>
                  </div>

                  <div className="flex items-center space-x-2">
                    {/* If submitted, allow quick jump to Review */}
                    {task.status === 'Submitted for Review' && onNavigateToReview && (
                      <button
                        onClick={onNavigateToReview}
                        className="flex items-center space-x-1 rounded-lg bg-amber-600/20 border border-amber-500/30 px-2.5 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-600/30 transition"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Review Submission</span>
                      </button>
                    )}

                    {/* Edit Task Button */}
                    <button
                      onClick={() => setEditingTask(task)}
                      className="flex items-center space-x-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 hover:text-white transition"
                      title="Edit Technician, Date, Priority, Checklist or Instructions"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-cyan-400" />
                      <span>Edit Task</span>
                    </button>

                    {/* Remove / Delete Task Button */}
                    <button
                      onClick={() => {
                        setDeletingTaskId(task.id);
                        setDeletingTaskTag(`${displayTag} (${task.atpCode})`);
                      }}
                      className="flex items-center space-x-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/20 transition"
                      title="Delete / Remove Task Assignment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================= */}
      {/* EDIT TASK MODAL */}
      {/* ========================================================= */}
      {editingTask && (
        <EditTaskModal
          task={editingTask}
          users={activeUsers}
          checklists={allChecklists}
          onClose={() => setEditingTask(null)}
          onSuccess={() => {
            setEditingTask(null);
            broadcastRefresh();
            loadAssignments();
          }}
        />
      )}

      {/* ========================================================= */}
      {/* CONFIRM DELETE MODAL */}
      {/* ========================================================= */}
      {deletingTaskId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center space-x-3 text-red-400">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/20 border border-red-500/30">
                <Trash2 className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-white">Remove Task Assignment?</h3>
            </div>

            <p className="mt-3 text-xs text-slate-300 leading-relaxed">
              Are you sure you want to remove the task for{' '}
              <strong className="text-white">{deletingTaskTag}</strong>?
            </p>
            <div className="mt-2.5 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-400 space-y-1">
              <p>• The technician will be notified in real time that this task was cancelled.</p>
              <p>• Linked equipment and CAS status will reset to <strong className="text-slate-300">Planned</strong>.</p>
              <p>• Any draft execution evidence will be cleaned up.</p>
            </div>

            <div className="mt-5 flex items-center justify-end space-x-2">
              <button
                onClick={() => setDeletingTaskId(null)}
                disabled={actionLoading}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={actionLoading}
                className="flex items-center space-x-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 transition shadow-lg shadow-red-600/30"
              >
                {actionLoading && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                <span>Yes, Remove Task</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* CHECKLIST INSPECT / PREVIEW MODAL */}
      {/* ========================================================= */}
      {previewChecklist && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center space-x-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                  <CheckSquare className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">{previewChecklist.title}</h3>
                  <p className="text-xs text-slate-400">
                    {previewChecklist.code} • {previewChecklist.revision} • {previewChecklist.items.length} Verification Points
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPreviewChecklist(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-3">
              {previewChecklist.items.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-cyan-400">
                      Item {item.itemNumber}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                      {item.responseType} {item.unit ? `(${item.unit})` : ''}
                    </span>
                  </div>
                  <p className="font-medium text-white">{item.description}</p>
                  <div className="text-[11px] text-slate-400">
                    <strong className="text-slate-300">Acceptance Criteria:</strong>{' '}
                    {item.acceptanceCriteria}
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-800 px-6 py-3 text-right">
              <button
                onClick={() => setPreviewChecklist(null)}
                className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:bg-slate-700"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// =========================================================
// SUB-COMPONENT: EDIT TASK MODAL
// =========================================================
interface EditTaskModalProps {
  task: TaskAssignment;
  users: User[];
  checklists: Checklist[];
  onClose: () => void;
  onSuccess: () => void;
}

const EditTaskModal: React.FC<EditTaskModalProps> = ({
  task,
  users,
  checklists,
  onClose,
  onSuccess,
}) => {
  const [assignedToUserId, setAssignedToUserId] = useState<string>(task.assignedToUserId);
  const [scheduledDate, setScheduledDate] = useState<string>(task.scheduledDate);
  const [scheduledTime, setScheduledTime] = useState<string>(task.scheduledTime);
  const [durationMinutes, setDurationMinutes] = useState<number>(task.durationMinutes || 90);
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [checklistId, setChecklistId] = useState<string>(task.checklistId || '');
  const [instructions, setInstructions] = useState<string>(task.instructions || '');
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError(null);
      await api.updateAssignment(task.id, {
        assignedToUserId,
        scheduledDate,
        scheduledTime,
        durationMinutes: Number(durationMinutes),
        priority,
        checklistId: checklistId || undefined,
        instructions,
        status,
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to update task');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="relative flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center space-x-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
              <Edit3 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Edit Task Assignment</h3>
              <p className="text-xs text-slate-400 font-mono">
                {task.equipmentTag} • {task.atpCode}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="flex items-center space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Technician Reassignment */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Assign to Technician:
            </label>
            <select
              value={assignedToUserId}
              onChange={(e) => setAssignedToUserId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName} ({u.role === 'admin' ? 'Admin' : `${u.discipline} Tech`})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500">
              Changing technician will automatically notify both the previous and new member.
            </p>
          </div>

          {/* Schedule & Duration */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Date:</label>
              <input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Time:</label>
              <input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Duration (min):</label>
              <input
                type="number"
                min="15"
                step="15"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Priority & Status */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Priority:</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Task Status:</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              >
                <option value="Assigned">Assigned</option>
                <option value="Accepted">Accepted</option>
                <option value="In Progress">In Progress</option>
                <option value="Submitted for Review">Submitted for Review</option>
                <option value="Returned for Correction">Returned for Correction</option>
                <option value="Retest Required">Retest Required</option>
                <option value="Completed–Pass">Completed–Pass</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {/* Attached Checklist */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Attached Checklist Protocol:
            </label>
            <select
              value={checklistId}
              onChange={(e) => setChecklistId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="">-- Keep current checklist ({task.checklistTitle}) --</option>
              {checklists.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.code} - {c.atpCode})
                </option>
              ))}
            </select>
          </div>

          {/* Instructions */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              Field Task Instructions & Description:
            </label>
            <textarea
              rows={4}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Detailed instructions for field verification..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center space-x-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 transition"
            >
              {loading && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              <span>Save Changes</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
