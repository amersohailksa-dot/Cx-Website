import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  HelpCircle,
  Lock,
  Maximize2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  User,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { AdminApproval, Attachment, Checklist, TaskAssignment, TestExecution } from '../types';

interface ReviewApprovalsViewProps {
  initialAssignmentId?: string | null;
  onClearInitialId?: () => void;
}

export const ReviewApprovalsView: React.FC<ReviewApprovalsViewProps> = ({
  initialAssignmentId,
  onClearInitialId,
}) => {
  const { broadcastRefresh, triggerRefresh } = useAuth();
  const { tasks: liveTasks } = useRealtime();
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [assignments, setAssignments] = useState<TaskAssignment[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialAssignmentId || null);

  // Synchronize instantly from real-time snapshot
  useEffect(() => {
    if (liveTasks) {
      setAssignments(liveTasks);
      if (liveTasks.length === 0) {
        setSelectedId(null);
        setDetail(null);
      } else if (!selectedId || !liveTasks.some((a) => a.id === selectedId)) {
        const submitted = liveTasks.find((a) => a.status === 'Submitted for Review');
        setSelectedId(submitted ? submitted.id : liveTasks[0].id);
      }
    }
  }, [liveTasks]);

  // Selected Detail
  const [detail, setDetail] = useState<{
    assignment: TaskAssignment;
    execution?: TestExecution;
    checklist?: Checklist;
    approval?: AdminApproval;
  } | null>(null);

  // Decision Form State
  const [decision, setDecision] = useState<'Approve–Pass' | 'Approve–Fail' | 'Reschedule' | 'Return for Correction'>('Approve–Pass');
  const [remarks, setRemarks] = useState('');
  const [failureReason, setFailureReason] = useState('');
  const [correctiveAction, setCorrectiveAction] = useState('');
  const [createRetest, setCreateRetest] = useState(true);
  const [newScheduledDate, setNewScheduledDate] = useState('');
  const [newScheduledTime, setNewScheduledTime] = useState('09:00');
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [decisionSuccess, setDecisionSuccess] = useState<string | null>(null);

  // Photo Lightbox
  const [previewPhoto, setPreviewPhoto] = useState<Attachment | null>(null);

  const loadSubmissions = async (preferredId?: string) => {
    try {
      setLoadingList(true);
      const all = await api.getAssignments();
      setAssignments(all);

      const targetId = preferredId || selectedId;
      if (targetId && all.some((a) => a.id === targetId)) {
        setSelectedId(targetId);
      } else {
        const submitted = all.find((a) => a.status === 'Submitted for Review');
        if (submitted) {
          setSelectedId(submitted.id);
        } else if (all.length > 0) {
          setSelectedId(all[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to load assignments for review:', err);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadSubmissions();
  }, [triggerRefresh]);

  useEffect(() => {
    if (initialAssignmentId) {
      setSelectedId(initialAssignmentId);
      loadSubmissions(initialAssignmentId);
    }
  }, [initialAssignmentId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }

    const loadDetail = async () => {
      try {
        setLoadingDetail(true);
        const data = await api.getAssignmentDetails(selectedId);
        setDetail(data);
        setRemarks('');
        setFailureReason('');
        setCorrectiveAction('');
        setDecisionSuccess(null);
        if (data.assignment?.status === 'Returned for Correction') {
          setDecision('Return for Correction');
        } else {
          setDecision('Approve–Pass');
        }
      } catch (err) {
        console.error('Failed to load assignment detail:', err);
      } finally {
        setLoadingDetail(false);
      }
    };

    loadDetail();
  }, [selectedId, triggerRefresh]);

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;

    if (decision === 'Approve–Fail' && !failureReason.trim()) {
      alert('Please specify the Failure Description.');
      return;
    }

    if (decision === 'Return for Correction' && !remarks.trim()) {
      alert('Please enter remarks explaining what needs to be corrected by the technician.');
      return;
    }

    if (decision === 'Reschedule' && !newScheduledDate) {
      alert('Please choose the new scheduled date.');
      return;
    }

    setSubmittingDecision(true);
    try {
      const res = await api.decideApproval({
        assignmentId: selectedId,
        decision,
        remarks: remarks || `Decision recorded as ${decision}`,
        failureReason,
        correctiveAction,
        createRetest,
        newScheduledDate,
        newScheduledTime,
      });

      setDecisionSuccess(`Decision [${decision}] recorded successfully.`);
      broadcastRefresh();
      await loadSubmissions();

      // reload current detail
      const refreshed = await api.getAssignmentDetails(selectedId);
      setDetail(refreshed);
    } catch (err: any) {
      alert(err.message || 'Failed to record approval decision');
    } finally {
      setSubmittingDecision(false);
    }
  };

  const pendingSubmissions = assignments.filter((a) => a.status === 'Submitted for Review');
  const otherAssignments = assignments.filter((a) => a.status !== 'Submitted for Review');

  const currentStatus = detail?.assignment?.status;
  const isApprovedPass = ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed'].includes(currentStatus || '');
  const isReturnedForCorrection = currentStatus === 'Returned for Correction';

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 pb-16">
      {/* Left Column: Submissions Queue List */}
      <div className="lg:col-span-4 space-y-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Review &amp; Approvals</h3>
              <p className="text-xs text-slate-400">
                {pendingSubmissions.length} test(s) awaiting your formal decision.
              </p>
            </div>
            <button
              onClick={() => loadSubmissions()}
              className="rounded-lg p-1 text-slate-400 hover:text-white"
              title="Refresh queue"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 space-y-2">
            {/* Pending Section */}
            <div className="text-[11px] font-bold text-amber-400 uppercase tracking-wider font-mono px-1">
              Awaiting Review ({pendingSubmissions.length})
            </div>

            {pendingSubmissions.length === 0 ? (
              <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-4 text-center text-xs text-slate-500">
                No tests pending review right now.
              </div>
            ) : (
              pendingSubmissions.map((asg) => (
                <div
                  key={asg.id}
                  onClick={() => setSelectedId(asg.id)}
                  className={`cursor-pointer rounded-xl border p-3 transition-all ${
                    selectedId === asg.id
                      ? 'border-amber-500/80 bg-amber-950/25 ring-1 ring-amber-500/50'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-white">{asg.equipmentTag}</span>
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-500/40">
                      Needs Decision
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-300 line-clamp-1">{asg.equipmentName}</div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{asg.atpCode}</span>
                    <span className="font-medium text-slate-300">{asg.assignedToName}</span>
                  </div>
                </div>
              ))
            )}

            {/* Other Test Records */}
            <div className="pt-3 text-[11px] font-bold text-slate-400 uppercase tracking-wider font-mono px-1">
              All Commissioning Records ({otherAssignments.length})
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {otherAssignments.map((asg) => (
                <div
                  key={asg.id}
                  onClick={() => setSelectedId(asg.id)}
                  className={`cursor-pointer rounded-lg border p-2.5 transition-all text-xs ${
                    selectedId === asg.id
                      ? 'border-cyan-500/80 bg-cyan-950/25'
                      : 'border-slate-800/60 bg-slate-950/40 hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-200">{asg.equipmentTag}</span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                        asg.status === 'Completed–Pass'
                          ? 'bg-emerald-950 text-emerald-400'
                          : asg.status === 'In Progress'
                          ? 'bg-blue-950 text-blue-400'
                          : asg.status === 'Retest Required' || asg.status === 'Failed'
                          ? 'bg-red-950 text-red-400'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {asg.status}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                    {asg.atpCode} • {asg.assignedToName}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Submission Details, Photos, & Decision Console */}
      <div className="lg:col-span-8 space-y-4">
        {loadingDetail ? (
          <div className="flex h-96 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/80">
            <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
          </div>
        ) : !detail ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-12 text-center text-xs text-slate-400">
            Select a test assignment from the queue to inspect field evidence and make a decision.
          </div>
        ) : (
          <>
            {/* Header Card */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="font-mono text-lg font-bold text-white">{detail.assignment.equipmentTag}</span>
                    <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-xs font-bold text-cyan-400 border border-cyan-800/40">
                      {detail.assignment.atpCode} {detail.assignment.atpSubType ? `• ${detail.assignment.atpSubType}` : ''}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        detail.assignment.status === 'Submitted for Review'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : detail.assignment.status === 'Completed–Pass'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : detail.assignment.status === 'Returned for Correction'
                          ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                          : detail.assignment.status === 'Failed'
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {detail.assignment.status}
                    </span>
                  </div>
                  <h3 className="text-xs text-slate-300 mt-1">
                    {detail.assignment.equipmentName} • {detail.assignment.system}
                  </h3>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span>Building: <strong className="text-slate-200">{detail.assignment.buildingName}</strong></span>
                    <span>Technician: <strong className="text-cyan-300">{detail.assignment.assignedToName}</strong></span>
                    <span>Scheduled: {detail.assignment.scheduledDate} {detail.assignment.scheduledTime}</span>
                  </div>
                </div>

                {detail.execution && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
                    <div className="text-slate-400 font-medium">Technician Proposes:</div>
                    <div className="mt-1 font-mono text-sm font-bold text-cyan-300">
                      {detail.execution.proposedResult.toUpperCase()}
                    </div>
                    {detail.execution.completedAt && detail.execution.startedAt && (
                      <div className="mt-1 text-[11px] text-slate-500 flex items-center space-x-1">
                        <Clock className="h-3 w-3" />
                        <span>Submitted {new Date(detail.execution.completedAt).toLocaleTimeString()}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Requirement 4 & 6: Persistent Admin Correction Comment and Compliance Box */}
              {(detail.assignment.adminComment || detail.assignment.complianceStatus) && (
                <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-amber-500/20 pb-2">
                    <div className="flex items-center space-x-2 text-amber-400 font-semibold text-xs">
                      <MessageSquare className="h-4 w-4" />
                      <span>Admin Correction Directive &amp; Compliance Audit</span>
                    </div>
                    {detail.assignment.complianceStatus && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                          detail.assignment.complianceStatus === 'Complied'
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-700/60'
                            : 'bg-amber-950 text-amber-300 border-amber-700/60'
                        }`}
                      >
                        Technician Compliance: {detail.assignment.complianceStatus}
                      </span>
                    )}
                  </div>

                  {detail.assignment.adminComment && (
                    <div className="text-xs">
                      <span className="font-semibold text-amber-300 block mb-1">
                        Admin Return Comment:
                      </span>
                      <p className="bg-black/50 p-2.5 rounded-lg border border-amber-900/50 text-slate-200 leading-relaxed font-sans whitespace-pre-wrap">
                        {detail.assignment.adminComment}
                      </p>
                    </div>
                  )}

                  {detail.assignment.complianceNotes && (
                    <div className="text-xs">
                      <span className="font-semibold text-emerald-400 block mb-1">
                        Technician Rectification Notes:
                      </span>
                      <p className="bg-black/50 p-2.5 rounded-lg border border-emerald-900/50 text-slate-200 leading-relaxed font-sans whitespace-pre-wrap">
                        {detail.assignment.complianceNotes}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Checklist Responses & Measurements */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4">
              <div className="border-b border-slate-800 pb-3">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  1. Digital Checklist &amp; Tolerances
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Protocol: {detail.checklist?.title || 'Commissioning Verification Protocol'}
                </p>
              </div>

              {!detail.execution || detail.execution.checklistResponses.length === 0 ? (
                <p className="text-xs text-slate-500 italic">No checklist responses recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {detail.checklist?.items.map((item, idx) => {
                    const resp = detail.execution?.checklistResponses.find((r) => r.itemId === item.id);
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex items-start space-x-2">
                            <span className="font-mono text-slate-500 font-bold">{idx + 1}.</span>
                            <div>
                              <span className="font-medium text-slate-200">{item.description}</span>
                              <div className="text-[11px] text-slate-400 mt-0.5">
                                Criteria: {item.acceptanceCriteria}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                              resp?.result === 'Pass'
                                ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/40'
                                : resp?.result === 'Fail'
                                ? 'bg-red-950 text-red-400 border border-red-800/40'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {resp?.result || 'Pending'}
                          </span>
                        </div>

                        {resp?.measuredValue && (
                          <div className="flex items-center space-x-2 rounded bg-slate-900 px-2 py-1 font-mono text-[11px]">
                            <span className="text-slate-400">Measured:</span>
                            <span className="font-bold text-cyan-300">
                              {resp.measuredValue} {item.unit}
                            </span>
                            {item.minValue !== undefined && item.maxValue !== undefined && (
                              <span className="text-slate-500">
                                (Limits: {item.minValue} - {item.maxValue} {item.unit})
                              </span>
                            )}
                          </div>
                        )}

                        {resp?.remarks && (
                          <div className="text-[11px] text-slate-400 italic">
                            Tech note: "{resp.remarks}"
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {detail.execution?.generalRemarks && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
                  <div className="font-semibold text-slate-300">Technician General Remarks:</div>
                  <p className="mt-1 text-slate-300">{detail.execution.generalRemarks}</p>
                </div>
              )}
            </div>

            {/* Photos Viewer (Minimum 3 Photos Verification) */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                    2. Site Evidence Photos ({detail.execution?.photos.length || 0} attached)
                  </h4>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Click any photo to enlarge in full-resolution lightbox with caption and metadata.
                  </p>
                </div>

                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-mono font-semibold ${
                    (detail.execution?.photos.length || 0) >= 3
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/40'
                      : 'bg-amber-950 text-amber-400 border border-amber-800/40'
                  }`}
                >
                  {(detail.execution?.photos.length || 0) >= 3 ? '✓ 3+ Photos Verified' : 'Under 3 photos'}
                </span>
              </div>

              {!detail.execution || detail.execution.photos.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
                  No site photos uploaded for this execution.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {detail.execution.photos.map((photo, idx) => (
                    <div
                      key={photo.id}
                      onClick={() => setPreviewPhoto(photo)}
                      className="group cursor-pointer overflow-hidden rounded-xl border border-slate-800 bg-slate-950 transition-all hover:border-cyan-500 shadow-md"
                    >
                      <div className="relative h-44 w-full bg-slate-900">
                        <img
                          src={photo.url}
                          alt={photo.caption || photo.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <Maximize2 className="h-6 w-6 text-white drop-shadow-md" />
                        </div>
                        <span className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                          Photo #{idx + 1}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <p className="text-xs font-medium text-slate-200 line-clamp-2">
                          {photo.caption || photo.name}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Admin Decision Console (Amersohail Approval Panel) */}
            <div className="rounded-2xl border border-cyan-900/50 bg-gradient-to-b from-slate-900 to-slate-950 p-5 shadow-xl space-y-4">
              <div className="border-b border-slate-800 pb-3">
                <div className="flex items-center space-x-2">
                  <FileCheck2 className="h-5 w-5 text-cyan-400" />
                  <h4 className="text-sm font-bold text-white">
                    Administrator Final Commissioning Decision
                  </h4>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Amersohail approval gate: results stay out of official figures until you decide.
                </p>
              </div>

              {decisionSuccess && (
                <div className="flex items-center space-x-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>{decisionSuccess}</span>
                </div>
              )}

              {/* Decision Form or Locked Notice */}
              {isApprovedPass ? (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-5 text-center space-y-3">
                  <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <div>
                    <h5 className="text-sm font-bold text-white">Officially Approved &amp; Completed</h5>
                    <p className="text-xs text-slate-300 mt-1 max-w-md mx-auto">
                      This task has been officially approved as PASS and recorded in the permanent commissioning registry. No further approval actions, reschedulings, or duplicate submissions are allowed.
                    </p>
                  </div>
                  <div className="inline-flex items-center space-x-1.5 rounded-lg bg-emerald-950 px-3 py-1 text-xs font-mono font-bold text-emerald-400 border border-emerald-800">
                    <Lock className="h-3.5 w-3.5" />
                    <span>LOCKED • COMPLETED COMMISSIONING RECORD</span>
                  </div>
                </div>
              ) : isReturnedForCorrection ? (
                <div className="rounded-xl border border-orange-500/40 bg-orange-950/20 p-5 space-y-4">
                  <div className="flex items-start space-x-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500/20 text-orange-400 border border-orange-500/30 shrink-0">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div>
                      <h5 className="text-sm font-bold text-white">Task Returned to Technician for Correction</h5>
                      <p className="text-xs text-orange-200 mt-1 leading-relaxed">
                        This task was returned to <strong className="text-white">{detail.assignment.assignedToName}</strong> for field correction. Under the commissioning state machine, Admin cannot accept or approve this task as PASS until the team member completes the rectification, records compliance, and resubmits.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg bg-black/60 p-3 border border-orange-500/30 text-xs">
                    <span className="font-semibold text-orange-400 block mb-1">Active Admin Return Comment:</span>
                    <p className="text-slate-200 italic font-sans whitespace-pre-wrap">
                      "{detail.assignment.adminComment || 'Evidence returned for correction and verification revisions.'}"
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-orange-500/20 text-xs text-orange-300">
                    <span className="flex items-center space-x-1.5">
                      <Clock className="h-4 w-4" />
                      <span>Awaiting technician rectification &amp; resubmission</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      Approval locked until resubmitted
                    </span>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleDecisionSubmit} className="space-y-4">
                  {/* 4 Decision Tabs */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-2">
                      Select Official Commissioning Action:
                    </label>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {/* Option 1: Approve-Pass */}
                      <button
                        type="button"
                        id="decision-approve-pass-btn"
                        onClick={() => setDecision('Approve–Pass')}
                        className={`flex flex-col items-center justify-center rounded-xl border p-3 transition-all ${
                          decision === 'Approve–Pass'
                            ? 'border-emerald-500 bg-emerald-950/40 text-emerald-300 shadow-md'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <CheckCircle2 className="h-5 w-5 mb-1" />
                        <span className="text-xs font-bold">Approve–Pass</span>
                        <span className="text-[10px] text-slate-400 mt-0.5">Updates Progress</span>
                      </button>

                      {/* Option 2: Approve-Fail */}
                      <button
                        type="button"
                        id="decision-approve-fail-btn"
                        onClick={() => setDecision('Approve–Fail')}
                        className={`flex flex-col items-center justify-center rounded-xl border p-3 transition-all ${
                          decision === 'Approve–Fail'
                            ? 'border-red-500 bg-red-950/40 text-red-300 shadow-md'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <XCircle className="h-5 w-5 mb-1" />
                        <span className="text-xs font-bold">Approve–Fail</span>
                        <span className="text-[10px] text-slate-400 mt-0.5">Discrepancy / Retest</span>
                      </button>

                      {/* Option 3: Reschedule */}
                      <button
                        type="button"
                        id="decision-reschedule-btn"
                        onClick={() => setDecision('Reschedule')}
                        className={`flex flex-col items-center justify-center rounded-xl border p-3 transition-all ${
                          decision === 'Reschedule'
                            ? 'border-amber-500 bg-amber-950/40 text-amber-300 shadow-md'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <Calendar className="h-5 w-5 mb-1" />
                        <span className="text-xs font-bold">Reschedule</span>
                        <span className="text-[10px] text-slate-400 mt-0.5">Set New Date</span>
                      </button>

                      {/* Option 4: Return for Correction */}
                      <button
                        type="button"
                        id="decision-return-correction-btn"
                        onClick={() => setDecision('Return for Correction')}
                        className={`flex flex-col items-center justify-center rounded-xl border p-3 transition-all ${
                          decision === 'Return for Correction'
                            ? 'border-blue-500 bg-blue-950/40 text-blue-300 shadow-md'
                            : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                        }`}
                      >
                        <RotateCcw className="h-5 w-5 mb-1" />
                        <span className="text-xs font-bold">Return Correction</span>
                        <span className="text-[10px] text-slate-400 mt-0.5">Back to Tech</span>
                      </button>
                    </div>
                  </div>

                  {/* Conditional Fields: Approve-Fail */}
                  {decision === 'Approve–Fail' && (
                    <div className="rounded-xl border border-red-900/40 bg-red-950/20 p-4 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-red-300 mb-1">
                          Failure Description / Non-Conformance Details:
                        </label>
                        <textarea
                          rows={2}
                          value={failureReason}
                          onChange={(e) => setFailureReason(e.target.value)}
                          placeholder="e.g. Earth resistance measured 1.25 Ω which exceeds 0.5 Ω maximum allowed specification..."
                          className="w-full rounded-lg border border-red-900/50 bg-slate-950 p-2.5 text-xs text-white placeholder-slate-500 focus:border-red-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-red-300 mb-1">
                          Mandatory Corrective Action Required by Contractor:
                        </label>
                        <textarea
                          rows={2}
                          value={correctiveAction}
                          onChange={(e) => setCorrectiveAction(e.target.value)}
                          placeholder="e.g. Drive supplementary copper ground rod, re-terminate bonding strap, and notify commissioning team..."
                          className="w-full rounded-lg border border-red-900/50 bg-slate-950 p-2.5 text-xs text-white placeholder-slate-500 focus:border-red-500 focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center space-x-2 pt-1">
                        <input
                          type="checkbox"
                          id="create-retest-checkbox"
                          checked={createRetest}
                          onChange={(e) => setCreateRetest(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-700 text-red-600 focus:ring-0"
                        />
                        <label htmlFor="create-retest-checkbox" className="text-xs font-medium text-slate-200">
                          Automatically create Retest Assignment in queue for this technician
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Conditional Fields: Reschedule */}
                  {decision === 'Reschedule' && (
                    <div className="rounded-xl border border-amber-900/40 bg-amber-950/20 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-amber-300 mb-1">
                          New Scheduled Date:
                        </label>
                        <input
                          type="date"
                          value={newScheduledDate}
                          onChange={(e) => setNewScheduledDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-amber-300 mb-1">
                          Scheduled Time:
                        </label>
                        <input
                          type="time"
                          value={newScheduledTime}
                          onChange={(e) => setNewScheduledTime(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {/* Remarks Field (Always Available) */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Administrator Official Sign-Off Remarks:
                    </label>
                    <textarea
                      rows={2}
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                      placeholder="Official comments for the audit log and client commissioning report..."
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      id="submit-admin-decision-btn"
                      disabled={submittingDecision}
                      className="flex items-center space-x-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-6 py-2.5 text-xs font-bold text-white shadow-lg shadow-cyan-500/25 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 transition-all"
                    >
                      <FileCheck2 className="h-4 w-4" />
                      <span>{submittingDecision ? 'Processing Official Decision...' : `Confirm & Execute [${decision}]`}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </>
        )}
      </div>

      {/* Photo Full-Size Preview Lightbox */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-md"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-slate-800 bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.caption || previewPhoto.name}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain mx-auto"
              />
              <button
                onClick={() => setPreviewPhoto(null)}
                className="absolute top-3 right-3 rounded-full bg-black/70 p-2 text-white hover:bg-black"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="border-t border-slate-800 p-4 bg-slate-950">
              <h5 className="text-sm font-semibold text-white">{previewPhoto.caption || previewPhoto.name}</h5>
              <div className="mt-1 flex items-center space-x-3 text-xs text-slate-400">
                <span>File: {previewPhoto.name}</span>
                <span>Type: {previewPhoto.type}</span>
                <span>Uploaded: {previewPhoto.uploadedAt ? new Date(previewPhoto.uploadedAt).toLocaleString() : 'N/A'}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
