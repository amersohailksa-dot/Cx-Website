import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Info,
  MessageSquare,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import {
  AdminApproval,
  Attachment,
  Checklist,
  ChecklistItem,
  ChecklistResponseValue,
  TWRDocument,
  TaskAssignment,
  TestExecution,
  TestSubmissionRevision,
} from '../types';

interface TestExecutionModalProps {
  assignmentId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export const TestExecutionModal: React.FC<TestExecutionModalProps> = ({ assignmentId, onClose, onSuccess }) => {
  const { broadcastRefresh } = useAuth();
  const { approvals: liveApprovals, tasks: liveTasks, twrDocuments: liveTwrs, testSubmissions: liveSubmissions } = useRealtime();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [assignment, setAssignment] = useState<TaskAssignment | null>(null);
  const [checklist, setChecklist] = useState<Checklist | null>(null);
  const [execution, setExecution] = useState<TestExecution | null>(null);
  const [approval, setApproval] = useState<AdminApproval | null>(null);
  const [twrDocuments, setTwrDocuments] = useState<TWRDocument[]>([]);
  const [submissionRevisions, setSubmissionRevisions] = useState<TestSubmissionRevision[]>([]);

  // Form State
  const [responses, setResponses] = useState<Record<string, { result: 'Pass' | 'Fail' | 'N/A'; measuredValue?: string; remarks?: string }>>({});
  const [generalRemarks, setGeneralRemarks] = useState('');
  const [proposedResult, setProposedResult] = useState<'Pass' | 'Fail' | 'Reschedule'>('Pass');
  const [testDate, setTestDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [testTime, setTestTime] = useState<string>(() => new Date().toTimeString().slice(0, 5));
  const [photos, setPhotos] = useState<Attachment[]>([]);
  const [documents, setDocuments] = useState<Attachment[]>([]);
  const [complianceStatus, setComplianceStatus] = useState<'Complied' | 'Pending'>('Complied');
  const [complianceNotes, setComplianceNotes] = useState('');

  // TWR Upload & Preview State
  const [uploadingTwr, setUploadingTwr] = useState(false);
  const [twrRemarks, setTwrRemarks] = useState('');
  const [twrPreviewModal, setTwrPreviewModal] = useState<{
    doc: TWRDocument;
    blobUrl: string;
  } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);

  // Load Task, Checklist & Approval Details
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const data = await api.getAssignmentDetails(assignmentId);
        setAssignment(data.assignment);
        setExecution(data.execution || null);
        setApproval(data.approval || null);
        setTwrDocuments(data.twrDocuments || []);
        setSubmissionRevisions(data.submissionRevisions || []);
        if (data.execution?.testDate) setTestDate(data.execution.testDate);
        if (data.execution?.testTime) setTestTime(data.execution.testTime);

        let chk = data.checklist;
        if (!chk || !chk.items || chk.items.length === 0) {
          try {
            const allCls = await api.getChecklists();
            chk = allCls.find((c) => c.id === data.assignment.checklistId) ||
                  allCls.find((c) => c.atpCode === data.assignment.atpCode && c.discipline === data.assignment.discipline) ||
                  allCls.find((c) => c.atpCode === data.assignment.atpCode) ||
                  allCls[0];
          } catch (e) {
            console.warn('Fallback checklist lookup failed', e);
          }
        }

        // Guaranteed baseline checklist if not found
        if (!chk || !chk.items || chk.items.length === 0) {
          const atp = data.assignment.atpCode || 'ATP-01';
          chk = {
            id: `chk-auto-${data.assignment.id}`,
            code: `CHK-${atp}-SPEC`,
            title: `${atp} Verification Protocol for ${data.assignment.equipmentTag || 'Equipment'}`,
            atpCode: atp,
            discipline: data.assignment.discipline || 'Mechanical',
            equipmentTypeName: data.assignment.equipmentName || 'MEP Unit',
            revision: 'Rev 1.0',
            archived: false,
            createdAt: new Date().toISOString(),
            items: [
              {
                id: `item-${data.assignment.id}-1`,
                itemNumber: 1,
                description: 'Verify physical mounting, anchoring bolts, alignment, and vibration isolation',
                acceptanceCriteria: 'Rigid base connection, level within ±1mm, zero mechanical strain',
                responseType: 'pass_fail_na',
                mandatory: true,
              },
              {
                id: `item-${data.assignment.id}-2`,
                itemNumber: 2,
                description: 'Electrical termination torque, protective grounding, and insulation integrity',
                acceptanceCriteria: 'Torque per manufacturer specification, ground resistance < 1.0 ohm',
                responseType: 'pass_fail_na',
                mandatory: true,
              },
              {
                id: `item-${data.assignment.id}-3`,
                itemNumber: 3,
                description: 'Full-load running parameters and operational baseline measurements',
                acceptanceCriteria: 'Voltage phase balance within 2%, running current <= nameplate F.L.A.',
                responseType: 'both',
                unit: 'A / CFM / Bar',
                mandatory: true,
              },
              {
                id: `item-${data.assignment.id}-4`,
                itemNumber: 4,
                description: 'Controls interlock, safety trip, and BMS sensor feedback verification',
                acceptanceCriteria: 'Emergency shutoff functions correctly, status telemetry confirmed at BMS workstation',
                responseType: 'pass_fail_na',
                mandatory: true,
              },
            ],
          };
        }

        setChecklist(chk || null);

        // Pre-fill if draft or revision
        if (data.execution) {
          const respMap: Record<string, any> = {};
          data.execution.checklistResponses.forEach((r) => {
            respMap[r.itemId] = {
              result: r.result,
              measuredValue: r.measuredValue !== undefined ? String(r.measuredValue) : '',
              remarks: r.remarks || '',
            };
          });
          setResponses(respMap);
          setGeneralRemarks(data.execution.generalRemarks || '');
          setProposedResult(data.execution.proposedResult || 'Pass');
          setPhotos(data.execution.photos || []);
          setDocuments(data.execution.documents || []);
          if (data.assignment?.complianceStatus) {
            setComplianceStatus(data.assignment.complianceStatus as 'Complied' | 'Pending');
          }
          if (data.assignment?.complianceNotes) {
            setComplianceNotes(data.assignment.complianceNotes);
          }
        } else if (chk && chk.items) {
          // Initialize default answers
          const defaultMap: Record<string, any> = {};
          chk.items.forEach((item) => {
            defaultMap[item.id] = { result: 'Pass', measuredValue: '', remarks: '' };
          });
          setResponses(defaultMap);
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load task execution details');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [assignmentId]);

  // Sync with live approvals & tasks from RealtimeContext
  useEffect(() => {
    if (!assignmentId) return;

    if (liveTasks && liveTasks.length > 0) {
      const matchTask = liveTasks.find((t) => t.id === assignmentId);
      if (matchTask) {
        setAssignment((prev) => (prev ? { ...prev, ...matchTask } : matchTask));
      }
    }

    if (liveApprovals && liveApprovals.length > 0) {
      const matchAppr = liveApprovals.find(
        (a) => a.assignmentId === assignmentId || a.retestAssignmentId === assignmentId
      );
      if (matchAppr) {
        setApproval(matchAppr);
      }
    }

    if (liveTwrs && liveTwrs.length > 0) {
      const matchTwrs = liveTwrs.filter((t) => t.assignmentId === assignmentId);
      if (matchTwrs.length > 0) {
        setTwrDocuments(matchTwrs.sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0)));
      }
    }

    if (liveSubmissions && liveSubmissions.length > 0) {
      const matchSubs = liveSubmissions.filter((s) => s.assignmentId === assignmentId);
      if (matchSubs.length > 0) {
        setSubmissionRevisions(matchSubs.sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0)));
      }
    }
  }, [liveTasks, liveApprovals, liveTwrs, liveSubmissions, assignmentId]);

  const handleResponseChange = (itemId: string, field: 'result' | 'measuredValue' | 'remarks', value: any) => {
    setResponses((prev) => ({
      ...prev,
      [itemId]: {
        ...prev[itemId],
        [field]: value,
      },
    }));
  };

  const [compressing, setCompressing] = useState(false);

  // Client-side image compression helper to ensure fast, instant upload without latency or stuck payloads
  const compressImageFile = (file: File): Promise<{ url: string; size: number }> => {
    return new Promise((resolve) => {
      if (!file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (e) => resolve({ url: e.target?.result as string, size: file.size });
        reader.readAsDataURL(file);
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1280;
          const MAX_HEIGHT = 1280;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height = Math.round((height * MAX_WIDTH) / width);
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width = Math.round((width * MAX_HEIGHT) / height);
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            const size = Math.round((dataUrl.length * 3) / 4);
            resolve({ url: dataUrl, size });
          } else {
            resolve({ url: img.src, size: file.size });
          }
        };
        img.onerror = () => {
          resolve({ url: (reader.result as string) || '', size: file.size });
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  // Photo Upload Handler with automatic compression for fast submission
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setCompressing(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const { url, size } = await compressImageFile(file);
        const newPhoto: Attachment = {
          id: `ph-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          name: file.name,
          url,
          type: 'image/jpeg',
          sizeBytes: size,
          caption: `Site evidence photo #${photos.length + 1} for ${assignment?.equipmentTag}`,
          uploadedAt: new Date().toISOString(),
        };
        setPhotos((prev) => [...prev, newPhoto]);
      }
    } finally {
      setCompressing(false);
    }
  };

  // Simulated Camera Capture preset with realistic engineering site inspection photos
  const addSimulatedSitePhoto = (type: string) => {
    const samplePhotos = [
      {
        name: `${assignment?.equipmentTag || 'EQ'}_Physical_Mounting.jpg`,
        url: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=800&q=80',
        caption: 'Equipment base, spring isolators, and mechanical alignment inspected',
      },
      {
        name: `${assignment?.equipmentTag || 'EQ'}_Electrical_Measurement.jpg`,
        url: 'https://images.unsplash.com/photo-1581092335397-9583fe92d232?auto=format&fit=crop&w=800&q=80',
        caption: 'Electrical power termination, phase balance, and insulation resistance test',
      },
      {
        name: `${assignment?.equipmentTag || 'EQ'}_Nameplate_Verification.jpg`,
        url: 'https://images.unsplash.com/photo-1581092580497-e0d23cbdf1dc?auto=format&fit=crop&w=800&q=80',
        caption: 'Stainless steel engraved tag matching IFC drawings & CAS schedule',
      },
    ];

    const pick = samplePhotos[photos.length % samplePhotos.length];
    const newPhoto: Attachment = {
      id: `ph-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      name: pick.name,
      url: pick.url,
      type: 'image/jpeg',
      sizeBytes: 1024000,
      caption: pick.caption,
      uploadedAt: new Date().toISOString(),
    };
    setPhotos((prev) => [...prev, newPhoto]);
  };

  const handleRemovePhoto = (photoId: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const handlePhotoCaptionChange = (photoId: string, caption: string) => {
    setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, caption } : p)));
  };

  // Upload TWR — Consultant Test document
  const handleTwrFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingTwr(true);
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected TWR file'));
        reader.readAsDataURL(file);
      });

      const uploadedDoc = await api.uploadTWR({
        assignmentId,
        originalFileName: file.name,
        fileType: file.type || 'application/pdf',
        contentBase64: base64,
        remarks: twrRemarks.trim() || undefined,
      });

      setTwrDocuments((prev) => [
        uploadedDoc,
        ...prev.map((d) => ({ ...d, isLatestRevision: false })),
      ]);
      setTwrRemarks('');
      broadcastRefresh();
    } catch (err: any) {
      setError(err.message || 'Failed to upload TWR — Consultant Test document');
    } finally {
      setUploadingTwr(false);
      e.target.value = '';
    }
  };

  const handleOpenTwrPreview = async (twr: TWRDocument) => {
    try {
      setLoadingPreviewId(twr.id);
      const blob = await api.fetchTWRBlob(twr.id, 'preview');
      const blobUrl = URL.createObjectURL(blob);
      setTwrPreviewModal({ doc: twr, blobUrl });
    } catch (err: any) {
      setError(err.message || 'Failed to preview TWR document');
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
    } catch (err: any) {
      setError(err.message || 'Failed to download TWR document');
    }
  };

  const closeTwrPreview = () => {
    if (twrPreviewModal?.blobUrl) {
      URL.revokeObjectURL(twrPreviewModal.blobUrl);
    }
    setTwrPreviewModal(null);
  };

  const isConsultantStage = (assignment?.testStage || 'Internal') === 'Consultant';
  const latestTwrDoc =
    twrDocuments.find((d) => d.isLatestRevision) || twrDocuments[0] || null;

  // Submit test for review
  const handleSubmit = async () => {
    setError(null);

    // Validate minimum 3 photos
    if (photos.length < 3) {
      setError(`Minimum of 3 site photos are required as official commissioning evidence (Currently uploaded: ${photos.length}).`);
      return;
    }

    if (isConsultantStage && proposedResult === 'Pass' && !latestTwrDoc) {
      setError('TWR — Consultant Test attachment is mandatory before submitting Consultant Test as Pass.');
      return;
    }

    setSubmitting(true);
    try {
      const formattedResponses = Object.keys(responses).map((itemId) => ({
        itemId,
        result: responses[itemId].result || 'Pass',
        measuredValue: responses[itemId].measuredValue,
        remarks: responses[itemId].remarks,
      }));

      await api.submitTest(assignmentId, {
        checklistResponses: formattedResponses,
        generalRemarks,
        proposedResult,
        photos,
        documents,
        complianceStatus,
        complianceNotes,
        testDate,
        testTime,
        twrDocumentId: latestTwrDoc?.id,
      });

      broadcastRefresh();
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to submit test execution');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">
          Loading digital checklist &amp; test harness...
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6 backdrop-blur-sm">
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center space-x-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
              <Wrench className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-white">{assignment?.equipmentTag || 'EQ-UNIT'}</span>
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                    isConsultantStage
                      ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40'
                      : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  }`}
                >
                  {isConsultantStage ? 'Stage 2: Consultant Test' : 'Stage 1: Internal Test'}
                </span>
                <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-400 border border-cyan-800/40">
                  {assignment?.atpCode} {assignment?.atpSubType ? `• ${assignment.atpSubType}` : ''}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                  Priority: {assignment?.priority || 'Normal'}
                </span>
              </div>
              <h3 className="text-sm font-bold text-white mt-0.5">
                {assignment?.taskTitle && assignment?.taskTitle !== 'undefined'
                  ? assignment.taskTitle
                  : `${assignment?.equipmentTag} - ${assignment?.atpCode} Commissioning Verification`}
              </h3>
              <p className="text-xs text-slate-400">
                {assignment?.equipmentName} • {assignment?.buildingName}
                {assignment?.location && (
                  <span className="ml-1 text-cyan-300 font-medium">• Location: {assignment.location}</span>
                )}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body (Scrollable) */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <strong>Validation Notice:</strong> {error}
              </div>
            </div>
          )}

          {/* Dedicated Admin Review & Retesting Feedback Section */}
          {(assignment?.adminComment ||
            approval?.remarks ||
            approval?.failureReason ||
            assignment?.status === 'Returned for Correction' ||
            assignment?.status === 'Retest Required' ||
            assignment?.status === 'Retest In Progress') && (
            <div className="rounded-xl border border-red-500/50 bg-gradient-to-r from-red-950/60 via-slate-900/90 to-amber-950/50 p-4 shadow-lg ring-1 ring-red-500/30">
              <div className="flex items-center justify-between border-b border-red-500/30 pb-2 mb-3">
                <div className="flex items-center space-x-2 text-red-400">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
                  <span className="font-mono text-xs font-bold uppercase tracking-wider text-red-300">
                    Official Admin Review &amp; Retesting Directive
                  </span>
                </div>
                <span className="rounded bg-red-900/50 px-2 py-0.5 text-[10px] font-bold text-red-200 border border-red-700/60 uppercase">
                  {assignment?.status}
                </span>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-start space-x-2.5">
                  <MessageSquare className="h-4 w-4 text-amber-400 shrink-0 mt-1" />
                  <div className="flex-1">
                    <p className="text-xs font-bold text-white mb-1">
                      Admin Reviewer Comment / Return Reason:
                    </p>
                    <p className="text-xs text-amber-200 leading-relaxed bg-black/50 p-3 rounded-lg border border-amber-500/40 font-sans whitespace-pre-wrap selection:bg-amber-500 selection:text-black">
                      {assignment?.adminComment ||
                        approval?.remarks ||
                        approval?.failureReason ||
                        'Evidence was returned for correction. Please update the test criteria, attach required site photos, and resubmit for formal review.'}
                    </p>
                  </div>
                </div>

                {(approval?.failureReason || approval?.correctiveAction) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1 border-t border-red-500/20">
                    {approval.failureReason && (
                      <div className="rounded bg-black/40 p-2.5 border border-red-900/40">
                        <span className="text-red-400 font-semibold block mb-0.5 font-mono text-[10px] uppercase">
                          Identified Non-Compliance:
                        </span>
                        <span className="text-slate-200">{approval.failureReason}</span>
                      </div>
                    )}
                    {approval.correctiveAction && (
                      <div className="rounded bg-black/40 p-2.5 border border-emerald-900/40">
                        <span className="text-emerald-400 font-semibold block mb-0.5 font-mono text-[10px] uppercase">
                          Mandatory Corrective Action:
                        </span>
                        <span className="text-slate-200">{approval.correctiveAction}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between pt-1 text-[10px] font-mono text-slate-400">
                  <span>
                    Reviewed by:{' '}
                    <strong className="text-slate-200">
                      {approval?.adminName || 'Amersohail (Administrator)'}
                    </strong>
                  </span>
                  {(approval?.approvedAt || assignment?.returnedAt) && (
                    <span>
                      Directive timestamp:{' '}
                      {new Date(approval?.approvedAt || assignment?.returnedAt || '').toLocaleString()}
                    </span>
                  )}
                </div>

                {/* Requirement 5: Team Member Compliance Option */}
                <div className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-300 flex items-center space-x-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span>Team Member Correction Compliance:</span>
                    </span>
                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        id="compliance-yes-btn"
                        onClick={() => setComplianceStatus('Complied')}
                        className={`px-3 py-1 text-xs font-bold rounded-lg border transition-all ${
                          complianceStatus === 'Complied'
                            ? 'bg-emerald-600 text-white border-emerald-400 shadow-md ring-2 ring-emerald-400/50'
                            : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                      >
                        ✓ Yes / Complied
                      </button>
                      <button
                        type="button"
                        id="compliance-pending-btn"
                        onClick={() => setComplianceStatus('Pending')}
                        className={`px-3 py-1 text-xs font-bold rounded-lg border transition-all ${
                          complianceStatus === 'Pending'
                            ? 'bg-amber-600 text-white border-amber-400 shadow-md ring-2 ring-amber-400/50'
                            : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                      >
                        Pending
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-emerald-300 mb-1">
                      Action Taken to Comply with Admin Comment:
                    </label>
                    <input
                      type="text"
                      value={complianceNotes}
                      onChange={(e) => setComplianceNotes(e.target.value)}
                      placeholder="e.g. Corrected FCU actuator configuration, verified valve seating, and repeated full stroke test..."
                      className="w-full rounded-lg border border-emerald-900/60 bg-black/60 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Task Description & Scope Directives */}
          <div className="rounded-xl border border-cyan-500/30 bg-gradient-to-r from-cyan-950/40 via-slate-900/60 to-slate-900/80 p-4 shadow-sm">
            <div className="flex items-center space-x-2 text-cyan-400 mb-2">
              <Sparkles className="h-4 w-4 shrink-0" />
              <h4 className="text-xs font-bold uppercase tracking-wider font-mono">
                Admin Task Description &amp; Verification Scope
              </h4>
            </div>
            <p className="text-xs font-medium text-slate-200 leading-relaxed pl-6 border-l-2 border-cyan-500/40">
              {assignment?.instructions && assignment.instructions !== 'undefined' && assignment.instructions.trim() !== ''
                ? assignment.instructions
                : `Complete full ${assignment?.atpCode} field verification on ${assignment?.equipmentTag}. Measure electrical/mechanical limits and attach site photos.`}
            </p>
          </div>

          {/* Checklist Banner */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono text-cyan-400 uppercase tracking-wider font-semibold">
                  Attached Verification Protocol
                </span>
                <h4 className="text-sm font-semibold text-white">
                  {checklist?.title || assignment?.checklistTitle || 'Standard Commissioning Protocol'}
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Protocol Code: <span className="font-mono text-cyan-300">{checklist?.code || checklist?.atpCode || assignment?.atpCode}</span> • Revision: {checklist?.revision || 'Rev 1.0'} • Applicable to: {checklist?.equipmentTypeName || assignment?.discipline}
                </p>
              </div>
              <FileSpreadsheet className="h-6 w-6 text-slate-600" />
            </div>
          </div>

          {/* Section 1: Checklist Items */}
          <div>
            <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
              1. Verification Criteria &amp; Measurements
            </h4>

            <div className="space-y-3">
              {(checklist?.items || []).map((item, idx) => {
                const cur = responses[item.id] || { result: 'Pass', measuredValue: '', remarks: '' };
                const isMeasurementType =
                  item.responseType?.toLowerCase() === 'measurement' ||
                  item.responseType?.toLowerCase() === 'both' ||
                  item.responseType === 'Measurement' ||
                  item.responseType === 'Both';
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-3"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex items-start space-x-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-800 font-mono text-[10px] font-bold text-cyan-400">
                          {idx + 1}
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-slate-200">{item.description}</p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            <strong className="text-slate-300">Criteria:</strong> {item.acceptanceCriteria}
                          </p>
                        </div>
                      </div>

                      {/* Pass / Fail / N/A Toggle Buttons */}
                      <div className="flex items-center space-x-1 shrink-0 self-end sm:self-auto">
                        {(['Pass', 'Fail', 'N/A'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => handleResponseChange(item.id, 'result', opt)}
                            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                              cur.result === opt
                                ? opt === 'Pass'
                                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                                  : opt === 'Fail'
                                  ? 'bg-red-500 text-white shadow-sm'
                                  : 'bg-slate-700 text-white'
                                : 'bg-slate-900 text-slate-400 hover:bg-slate-800'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Measurement Input (if item requires numeric reading) */}
                    {isMeasurementType && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 p-2 text-xs">
                        <span className="text-slate-400 font-medium">Measured Value:</span>
                        <input
                          type="number"
                          step="any"
                          value={cur.measuredValue || ''}
                          onChange={(e) => handleResponseChange(item.id, 'measuredValue', e.target.value)}
                          placeholder={`Enter in ${item.unit || 'units'}`}
                          className="w-32 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                        />
                        <span className="font-mono text-cyan-400 font-semibold">{item.unit}</span>
                        {item.minValue !== undefined && item.maxValue !== undefined && (
                          <span className="text-[11px] text-slate-500 font-mono">
                            (Acceptable range: {item.minValue} to {item.maxValue} {item.unit})
                          </span>
                        )}
                      </div>
                    )}

                    {/* Remarks Input */}
                    <div>
                      <input
                        type="text"
                        value={cur.remarks || ''}
                        onChange={(e) => handleResponseChange(item.id, 'remarks', e.target.value)}
                        placeholder="Specific observations, instrument serial number, calibration details..."
                        className="w-full rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: Site Evidence Photos (MINIMUM 3 REQUIRED) */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  2. Live Site Photos &amp; Verification Evidence
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Commissioning standard requires a <strong>minimum of 3 site photos</strong> with clear captions.
                </p>
              </div>

              {/* Counter Badge */}
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold font-mono ${
                  photos.length >= 3
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                    : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                }`}
              >
                {photos.length} / 3 Photos Uploaded {photos.length >= 3 ? '✓' : '(Min 3 required)'}
              </span>
            </div>

            {/* Photo Upload Controls */}
            <div className="flex flex-wrap gap-2 mb-4">
              <label className="cursor-pointer flex items-center space-x-2 rounded-lg bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-500 transition-all shadow-sm">
                <Camera className="h-4 w-4" />
                <span>Device Camera / Upload Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => addSimulatedSitePhoto('inspection')}
                className="flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 hover:text-white transition-all"
              >
                <Plus className="h-3.5 w-3.5 text-cyan-400" />
                <span>Add Site Photo Asset</span>
              </button>
            </div>

            {/* Photos Preview Grid */}
            {photos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
                <ImageIcon className="mx-auto h-8 w-8 text-slate-600 mb-2" />
                No photos attached yet. Please attach at least 3 photos (e.g. mounting base, electrical connection, meter reading).
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {photos.map((photo, idx) => (
                  <div
                    key={photo.id}
                    className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/80 shadow-md"
                  >
                    <div className="relative h-40 w-full bg-slate-900">
                      <img
                        src={photo.url}
                        alt={photo.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(photo.id)}
                        className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-red-600/80 text-white hover:bg-red-500"
                        title="Delete photo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                        Photo #{idx + 1}
                      </span>
                    </div>

                    <div className="p-2.5">
                      <input
                        type="text"
                        value={photo.caption || ''}
                        onChange={(e) => handlePhotoCaptionChange(photo.id, e.target.value)}
                        placeholder="Add descriptive photo caption..."
                        className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 3: TWR — Consultant Test Cloud Attachment (Consultant Stage Only) */}
          {isConsultantStage && (
            <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/15 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                    <FileText className="h-4 w-4 text-indigo-400" />
                    <span>3. TWR — Consultant Test (Cloud Document Upload)</span>
                  </h4>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Upload the signed Test Witness Request (TWR) in PDF or supported document format. Stored in cloud archive under project &amp; equipment tag.
                  </p>
                </div>
                <span className="text-[11px] font-mono font-semibold text-indigo-300">
                  {latestTwrDoc
                    ? `Uploaded · Rev ${latestTwrDoc.revisionNumber}`
                    : 'Mandatory for Pass'}
                </span>
              </div>

              {!latestTwrDoc && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>TWR — Consultant Test attachment is mandatory before submitting Consultant Test as Pass.</strong>
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <input
                    type="text"
                    value={twrRemarks}
                    onChange={(e) => setTwrRemarks(e.target.value)}
                    placeholder="Optional TWR upload note (e.g. Signed by Consultant Witness Eng. Tariq)..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
                  />
                </div>
                <label className="cursor-pointer flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap">
                  {uploadingTwr ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>Uploading TWR...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>{latestTwrDoc ? 'Upload New TWR Rev' : 'Upload TWR — Consultant Test'}</span>
                    </>
                  )}
                  <input
                    id="twr-consultant-file-input"
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                    onChange={handleTwrFileUpload}
                    disabled={uploadingTwr}
                    className="hidden"
                  />
                </label>
              </div>

              {latestTwrDoc && (
                <div className="rounded-xl border border-indigo-500/30 bg-slate-950/80 p-3.5 space-y-2 text-xs">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-white truncate">
                          {latestTwrDoc.originalFileName}
                        </span>
                        <span className="text-[11px] font-mono text-indigo-300">
                          Rev {latestTwrDoc.revisionNumber}
                        </span>
                        <span className="text-[11px] text-emerald-400 font-semibold">
                          {latestTwrDoc.approvalStatus}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400 font-mono truncate">
                        Folder: {latestTwrDoc.logicalFolderPath}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        Uploaded by {latestTwrDoc.uploadedByName} · {new Date(latestTwrDoc.uploadedAt).toLocaleString()} ·{' '}
                        <span className="font-mono tabular-nums">{(latestTwrDoc.fileSizeBytes / 1024).toFixed(1)} KB</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenTwrPreview(latestTwrDoc)}
                        disabled={loadingPreviewId === latestTwrDoc.id}
                        className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5 text-indigo-400" />
                        <span>{loadingPreviewId === latestTwrDoc.id ? 'Loading...' : 'Preview'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadTwr(latestTwrDoc)}
                        className="flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-900/60 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>

                  {twrDocuments.length > 1 && (
                    <div className="pt-2 border-t border-slate-800 space-y-1">
                      <div className="text-[11px] font-semibold text-slate-400">
                        Prior TWR Revisions Preserved ({twrDocuments.length - 1}):
                      </div>
                      {twrDocuments.slice(1).map((oldTwr) => (
                        <div key={oldTwr.id} className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="truncate font-mono">
                            Rev {oldTwr.revisionNumber}: {oldTwr.originalFileName} ({oldTwr.approvalStatus})
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDownloadTwr(oldTwr)}
                            className="text-indigo-400 hover:text-indigo-300 font-semibold ml-2 shrink-0"
                          >
                            Download Rev {oldTwr.revisionNumber}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Section 4: Proposed Result, Test Date/Time & General Remarks */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-3">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
              {isConsultantStage ? '4.' : '3.'} Proposed Test Result, Date/Time &amp; Submission
            </h4>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Test Date:</label>
                <input
                  type="date"
                  value={testDate}
                  onChange={(e) => setTestDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white font-mono focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Test Time:</label>
                <input
                  type="time"
                  value={testTime}
                  onChange={(e) => setTestTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white font-mono focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-slate-300 font-semibold">Propose Outcome to Admin:</span>
              <div className="flex items-center space-x-2">
                <label className="flex items-center space-x-1.5 cursor-pointer rounded-lg bg-slate-900 px-3 py-1.5 border border-slate-700 hover:border-emerald-500">
                  <input
                    type="radio"
                    name="proposed"
                    checked={proposedResult === 'Pass'}
                    onChange={() => setProposedResult('Pass')}
                    className="text-emerald-500 focus:ring-0"
                  />
                  <span className="text-xs font-bold text-emerald-400">Propose PASS</span>
                </label>

                <label className="flex items-center space-x-1.5 cursor-pointer rounded-lg bg-slate-900 px-3 py-1.5 border border-slate-700 hover:border-red-500">
                  <input
                    type="radio"
                    name="proposed"
                    checked={proposedResult === 'Fail'}
                    onChange={() => setProposedResult('Fail')}
                    className="text-red-500 focus:ring-0"
                  />
                  <span className="text-xs font-bold text-red-400">Propose FAIL</span>
                </label>

                <label className="flex items-center space-x-1.5 cursor-pointer rounded-lg bg-slate-900 px-3 py-1.5 border border-slate-700 hover:border-amber-500">
                  <input
                    type="radio"
                    name="proposed"
                    checked={proposedResult === 'Reschedule'}
                    onChange={() => setProposedResult('Reschedule')}
                    className="text-amber-500 focus:ring-0"
                  />
                  <span className="text-xs font-bold text-amber-400">Request Reschedule</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Field Technician Summary Remarks:
              </label>
              <textarea
                rows={3}
                value={generalRemarks}
                onChange={(e) => setGeneralRemarks(e.target.value)}
                placeholder="Summary of performance, site ambient temperature, presence of witnesses/consultants..."
                className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <p className="text-[11px] text-slate-400">
              Note: Submitting as Pass places this {isConsultantStage ? 'Consultant' : 'Internal'} test into Admin Review — official equipment pass status updates only after Administrator approval.
            </p>
          </div>

          {/* Previous Submission Revisions Audit Trail (Never Overwritten) */}
          {submissionRevisions.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                <History className="h-4 w-4 text-cyan-400" />
                <span>Submission &amp; Revision Audit History ({submissionRevisions.length})</span>
              </div>
              <div className="space-y-2">
                {submissionRevisions.map((rev) => (
                  <div key={rev.id} className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-cyan-300">
                        Rev {rev.revisionNumber} · {rev.testStage} Test ({rev.proposedResult})
                      </span>
                      <span className="text-[11px] font-semibold text-slate-300">
                        {rev.approvalStatus}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Submitted by {rev.submittedByName} on {new Date(rev.submittedAt).toLocaleString()} (Test: {rev.testDate} {rev.testTime})
                      {rev.twrFileName ? ` · TWR: ${rev.twrFileName} (Rev ${rev.twrRevisionNumber || 1})` : ''}
                    </div>
                    {rev.remarks && <div className="text-[11px] text-slate-300">Tech Note: {rev.remarks}</div>}
                    {rev.adminRemarks && (
                      <div className="text-[11px] text-amber-300">
                        Admin ({rev.adminReviewerName || 'Reviewer'}): {rev.adminRemarks}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 px-6 py-4 bg-slate-950/60">
          <div className="text-xs text-slate-400">
            {photos.length < 3 ? (
              <span className="text-amber-400">Attach {3 - photos.length} more photo(s) to unlock submission</span>
            ) : isConsultantStage && proposedResult === 'Pass' && !latestTwrDoc ? (
              <span className="text-amber-400">Upload TWR — Consultant Test document before submitting Pass</span>
            ) : (
              <span className="text-emerald-400 font-semibold">Evidence package ready for admin review</span>
            )}
          </div>

          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>

            <button
              id="submit-test-for-review-btn"
              type="button"
              onClick={handleSubmit}
              disabled={submitting || photos.length < 3 || (isConsultantStage && proposedResult === 'Pass' && !latestTwrDoc)}
              className="flex items-center space-x-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-cyan-500/25 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 transition-all whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {submitting
                  ? 'Submitting for Review...'
                  : `Submit for ${isConsultantStage ? 'Consultant' : 'Internal'} Review`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Authenticated TWR Document Preview Lightbox */}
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
                  className="flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-950/60 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-900/60"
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
