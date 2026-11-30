import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  History,
  Info,
  Link2,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { DocumentRevisionRecord, TWRDocument } from '../types';

interface TWRRepositoryViewProps {
  onOpenEquipment?: (equipmentId: string) => void;
}

function formatBytes(bytes?: number): string {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export const TWRRepositoryView: React.FC<TWRRepositoryViewProps> = ({ onOpenEquipment }) => {
  const { user, projects, selectedProjectId, triggerRefresh, broadcastRefresh } = useAuth();
  const { twrDocuments: liveTwrs, realtimeConnected } = useRealtime();

  const [twrs, setTwrs] = useState<TWRDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters synced with URL query params when navigated directly
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const [projectFilter, setProjectFilter] = useState<string>(
    initialParams.get('projectId') || (selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : 'All')
  );
  const [equipmentNameFilter, setEquipmentNameFilter] = useState<string>(initialParams.get('equipmentName') || 'All');
  const [equipmentTagFilter, setEquipmentTagFilter] = useState<string>(initialParams.get('equipmentTag') || 'All');
  const [atpFilter, setAtpFilter] = useState<string>(initialParams.get('atpCode') || 'All');
  const [statusFilter, setStatusFilter] = useState<string>(initialParams.get('approvalStatus') || 'All');
  const [searchQuery, setSearchQuery] = useState<string>(initialParams.get('search') || '');
  const [latestOnly, setLatestOnly] = useState<boolean>(false);

  // Pagination
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Modals
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{ doc: TWRDocument; blobUrl: string } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);

  const [detailsModal, setDetailsModal] = useState<{
    doc: TWRDocument;
    revisions: DocumentRevisionRecord[];
    loadingRevs: boolean;
  } | null>(null);

  const [replaceTarget, setReplaceTarget] = useState<TWRDocument | null>(null);
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replaceRefNo, setReplaceRefNo] = useState<string>('');
  const [replaceDocDate, setReplaceDocDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [replaceRemarks, setReplaceRemarks] = useState<string>('');
  const [replacing, setReplacing] = useState<boolean>(false);

  const [restoreConfirm, setRestoreConfirm] = useState<{
    twrDoc: TWRDocument;
    revisionNumber: number;
  } | null>(null);
  const [restoring, setRestoring] = useState<boolean>(false);

  useEffect(() => {
    if (liveTwrs !== undefined) {
      setTwrs(liveTwrs);
      setLoading(false);
    }
  }, [liveTwrs]);

  const loadTwrs = async () => {
    try {
      if (twrs.length === 0) setLoading(true);
      setError(null);
      const docs = await api.getTWRDocuments();
      if (!realtimeConnected || liveTwrs.length === 0) {
        setTwrs(docs);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load TWR cloud repository');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTwrs();
  }, [triggerRefresh]);

  const uniqueEquipmentNames = useMemo(() => {
    return Array.from(new Set(twrs.map((t) => t.equipmentName).filter(Boolean))).sort();
  }, [twrs]);

  const uniqueEquipmentTags = useMemo(() => {
    return Array.from(new Set(twrs.map((t) => t.equipmentTag).filter(Boolean))).sort();
  }, [twrs]);

  const uniqueAtpCodes = useMemo(() => {
    return Array.from(new Set(twrs.map((t) => t.atpCode).filter(Boolean) as string[])).sort();
  }, [twrs]);

  const filteredDocs = useMemo(() => {
    return twrs.filter((doc) => {
      if (projectFilter !== 'All' && doc.projectId !== projectFilter) return false;
      if (equipmentNameFilter !== 'All' && doc.equipmentName !== equipmentNameFilter) return false;
      if (equipmentTagFilter !== 'All' && doc.equipmentTag !== equipmentTagFilter) return false;
      if (atpFilter !== 'All' && (doc.atpCode || '') !== atpFilter) return false;
      if (statusFilter !== 'All' && doc.approvalStatus !== statusFilter) return false;
      if (latestOnly && doc.isLatestRevision === false) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (doc.originalFileName || '').toLowerCase().includes(q) ||
          (doc.twrReferenceNumber || '').toLowerCase().includes(q) ||
          (doc.equipmentTag || '').toLowerCase().includes(q) ||
          (doc.equipmentName || '').toLowerCase().includes(q) ||
          (doc.atpCode || '').toLowerCase().includes(q) ||
          (doc.atpName || '').toLowerCase().includes(q) ||
          (doc.projectName || '').toLowerCase().includes(q) ||
          (doc.uploadedByName || '').toLowerCase().includes(q) ||
          (doc.googleDriveFolderPath || doc.logicalFolderPath || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [twrs, projectFilter, equipmentNameFilter, equipmentTagFilter, atpFilter, statusFilter, latestOnly, searchQuery]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [projectFilter, equipmentNameFilter, equipmentTagFilter, atpFilter, statusFilter, latestOnly, searchQuery, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / pageSize));
  const paginatedDocs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredDocs.slice(start, start + pageSize);
  }, [filteredDocs, currentPage, pageSize]);

  const stats = useMemo(() => {
    const total = twrs.length;
    const latest = twrs.filter((t) => t.isLatestRevision !== false);
    const approved = latest.filter((t) => t.approvalStatus === 'Consultant Test — Passed').length;
    const pendingReview = latest.filter((t) => t.approvalStatus === 'Submitted for Consultant Review').length;
    const driveSynced = twrs.filter((t) => !!t.googleDriveFileId && !t.driveSyncPending).length;
    const returnedOrFailed = latest.filter(
      (t) =>
        t.approvalStatus === 'Consultant Test — Failed' ||
        t.approvalStatus === 'Returned for Correction' ||
        t.approvalStatus === 'Retest Required'
    ).length;
    return { total, latestCount: latest.length, approved, pendingReview, returnedOrFailed, driveSynced };
  }, [twrs]);

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setError('Clipboard access is unavailable in this browser context.');
    }
  };

  const handleCopyFilteredShareLink = () => {
    const params = new URLSearchParams();
    params.set('tab', 'twr-repository');
    if (projectFilter !== 'All') params.set('projectId', projectFilter);
    if (equipmentNameFilter !== 'All') params.set('equipmentName', equipmentNameFilter);
    if (equipmentTagFilter !== 'All') params.set('equipmentTag', equipmentTagFilter);
    if (atpFilter !== 'All') params.set('atpCode', atpFilter);
    if (statusFilter !== 'All') params.set('approvalStatus', statusFilter);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    const url = `${window.location.origin}/?${params.toString()}`;
    window.history.replaceState({}, '', `?${params.toString()}`);
    copyToClipboard(url, 'filtered-link');
  };

  const handlePreview = async (doc: TWRDocument) => {
    try {
      setLoadingPreviewId(doc.id);
      setError(null);
      const blob = await api.fetchTWRBlob(doc.id, 'preview');
      const blobUrl = URL.createObjectURL(blob);
      setPreviewModal({ doc, blobUrl });
    } catch (err: any) {
      setError(err.message || 'Failed to load TWR document preview');
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleDownload = async (doc: TWRDocument) => {
    try {
      setError(null);
      const blob = await api.fetchTWRBlob(doc.id, 'download');
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = doc.originalFileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err: any) {
      setError(err.message || 'Failed to download TWR document');
    }
  };

  const handlePrintPreview = () => {
    if (!previewModal) return;
    const win = window.open(previewModal.blobUrl, '_blank');
    if (win) {
      win.addEventListener('load', () => {
        try {
          win.print();
        } catch {
          // ignore
        }
      });
    }
  };

  const closePreview = () => {
    if (previewModal?.blobUrl) {
      URL.revokeObjectURL(previewModal.blobUrl);
    }
    setPreviewModal(null);
  };

  const openDetailsModal = async (doc: TWRDocument) => {
    setDetailsModal({ doc, revisions: [], loadingRevs: true });
    try {
      const details = await api.getTWRDetails(doc.id);
      setDetailsModal({ doc: details, revisions: details.revisions || [], loadingRevs: false });
    } catch (err: any) {
      setDetailsModal((prev) => (prev ? { ...prev, loadingRevs: false } : null));
      setError(err?.message || 'Failed to load TWR revision history');
    }
  };

  const openReplaceModal = (doc: TWRDocument) => {
    setReplaceTarget(doc);
    setReplaceFile(null);
    setReplaceRefNo(doc.twrReferenceNumber || '');
    setReplaceDocDate(doc.documentDate || new Date().toISOString().split('T')[0]);
    setReplaceRemarks('');
  };

  const handleConfirmReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceTarget || !replaceFile) return;
    setReplacing(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read replacement file'));
        reader.readAsDataURL(replaceFile);
      });

      const nextTwr = await api.replaceTWR(replaceTarget.id, {
        originalFileName: replaceFile.name,
        fileType: replaceFile.type || 'application/pdf',
        contentBase64: base64,
        twrReferenceNumber: replaceRefNo.trim() || undefined,
        documentDate: replaceDocDate || undefined,
        remarks: replaceRemarks.trim() || undefined,
      });

      setReplaceTarget(null);
      setSuccessMsg(`Uploaded Rev ${nextTwr.revisionNumber} (${nextTwr.originalFileName}) cleanly; prior revisions retained.`);
      broadcastRefresh();
      await loadTwrs();
    } catch (err: any) {
      setError(err?.message || 'Failed to replace TWR document');
    } finally {
      setReplacing(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!restoreConfirm) return;
    setRestoring(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.restoreTWRRevision(restoreConfirm.twrDoc.id, restoreConfirm.revisionNumber);
      setSuccessMsg(
        `Restored Rev ${restoreConfirm.revisionNumber} as new latest Rev ${res.revision.revisionNumber} (${res.document.originalFileName}).`
      );
      setRestoreConfirm(null);
      if (detailsModal) {
        await openDetailsModal(restoreConfirm.twrDoc);
      }
      broadcastRefresh();
      await loadTwrs();
    } catch (err: any) {
      setError(err?.message || 'Failed to restore TWR revision');
    } finally {
      setRestoring(false);
    }
  };

  const canModifyDoc = (doc: TWRDocument) =>
    user?.role === 'admin' || doc.uploadedByUserId === user?.id;

  return (
    <div className="space-y-6 pb-16">
      {/* Header & Summary */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-indigo-400">Google Drive &amp; Cloud TWR Archive</span>
              <span aria-hidden="true">·</span>
              <span>02 - TWR DOCUMENTS</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{stats.total} stored revisions</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-white tracking-tight">
              TWR Document Repository
            </h2>
            <p className="mt-0.5 text-xs text-slate-400 max-w-3xl">
              Organized under <span className="font-mono text-slate-300">T&amp;C MANAGEMENT SYSTEM / Project / 02 - TWR DOCUMENTS / Equipment Name / Equipment Tag / TWR Ref</span> with full revision history and Admin approval links.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyFilteredShareLink}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedKey === 'filtered-link' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Repository Link Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Copy Repository Link</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={loadTwrs}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Clean 5-column Summary Grid */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-slate-400">Active Consultant Units</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-white">{stats.latestCount}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-amber-400">Pending Approval</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-amber-300">{stats.pendingReview}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-emerald-400">Consultant Approved Pass</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-emerald-300">{stats.approved}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-rose-400">Failed / Returned / Retest</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-rose-300">{stats.returnedOrFailed}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-cyan-400">Google Drive Synced</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-cyan-300">
              {stats.driveSynced} <span className="text-xs font-normal text-slate-500">/ {stats.total}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search file name, TWR ref, equipment tag, ATP, or technician..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-400 focus:outline-none"
          >
            <option value="All">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={equipmentTagFilter}
            onChange={(e) => setEquipmentTagFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-400 focus:outline-none"
          >
            <option value="All">All Equipment Tags</option>
            {uniqueEquipmentTags.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>

          <select
            value={atpFilter}
            onChange={(e) => setAtpFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-400 focus:outline-none"
          >
            <option value="All">All ATP Stages</option>
            {uniqueAtpCodes.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-indigo-400 focus:outline-none"
          >
            <option value="All">All Approval Statuses</option>
            <option value="Uploaded — Pending Submission">Uploaded — Pending Submission</option>
            <option value="Submitted for Consultant Review">Submitted for Consultant Review</option>
            <option value="Consultant Test — Passed">Consultant Test — Passed</option>
            <option value="Consultant Test — Failed">Consultant Test — Failed</option>
            <option value="Returned for Correction">Returned for Correction</option>
            <option value="Retest Required">Retest Required</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={equipmentNameFilter}
              onChange={(e) => setEquipmentNameFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 focus:border-indigo-400 focus:outline-none"
            >
              <option value="All">All Equipment Names</option>
              {uniqueEquipmentNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={latestOnly}
                onChange={(e) => setLatestOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
              <span>Latest revision only</span>
            </label>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Per page:</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value) as 25 | 50 | 100)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>

            <span className="font-mono tabular-nums text-slate-400">
              Showing <strong className="text-white">{paginatedDocs.length}</strong> of {filteredDocs.length} matching ({twrs.length} total)
            </span>
          </div>
        </div>
      </div>

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-300">
          {successMsg}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Repository Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="flex h-56 items-center justify-center text-xs text-slate-400">
            <RefreshCw className="mr-2 h-5 w-5 animate-spin text-indigo-400" />
            <span>Loading TWR cloud archive...</span>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <FolderOpen className="h-10 w-10 text-slate-600 mb-3" />
            <h3 className="text-sm font-bold text-white">No TWR Documents Found</h3>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              {twrs.length === 0
                ? 'Consultant Test TWR documents uploaded by field technicians will automatically appear here in structured project folders.'
                : 'No TWR documents match the active filter criteria.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/80 font-mono text-[10px] uppercase text-slate-400">
                  <th className="px-3.5 py-3 font-semibold">File &amp; TWR Ref</th>
                  <th className="px-3.5 py-3 font-semibold">Project &amp; Equipment</th>
                  <th className="px-3.5 py-3 font-semibold">ATP Stage</th>
                  <th className="px-3.5 py-3 font-semibold">Technician &amp; Dates</th>
                  <th className="px-3.5 py-3 font-semibold">Size &amp; Drive Sync</th>
                  <th className="px-3.5 py-3 font-semibold">Approval Status</th>
                  <th className="px-3.5 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paginatedDocs.map((doc) => {
                  const folderPath = doc.googleDriveFolderPath || doc.logicalFolderPath;
                  const copyFolderKey = `folder-${doc.id}`;
                  const isSyncedToDrive = !!doc.googleDriveFileId && !doc.driveSyncPending;
                  const storedSize = doc.storedFileSize || doc.fileSizeBytes;
                  const origSize = doc.originalFileSize || storedSize;
                  return (
                    <tr key={doc.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-3.5 py-3 align-top max-w-[230px]">
                        <div className="flex items-start gap-2">
                          <FileText className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-white truncate" title={doc.originalFileName}>
                              {doc.originalFileName}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-400">
                              <span className="text-indigo-300 font-bold">Rev {doc.revisionNumber}</span>
                              <span>· {doc.isLatestRevision ? 'Latest' : 'Historical'}</span>
                              {doc.twrReferenceNumber && (
                                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                                  {doc.twrReferenceNumber}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] text-slate-500 font-mono truncate">
                              {doc.fileType}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="font-mono font-bold text-cyan-400">{doc.equipmentTag}</div>
                        <div className="text-slate-200 font-medium">{doc.equipmentName}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {doc.projectName}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="font-mono font-semibold text-white">
                          {doc.atpCode || 'ATP'}
                          {doc.atpSubType ? ` (${doc.atpSubType})` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {doc.atpName || doc.testType}
                        </div>
                        {doc.atpReference && (
                          <div className="text-[10px] font-mono text-slate-500">Ref: {doc.atpReference}</div>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="text-slate-200 font-medium">{doc.uploadedByName}</div>
                        {doc.documentDate && (
                          <div className="mt-0.5 font-mono tabular-nums text-[10px] text-slate-400">
                            Doc: {doc.documentDate}
                          </div>
                        )}
                        <div className="mt-0.5 font-mono tabular-nums text-[10px] text-slate-500">
                          Up: {new Date(doc.uploadedAt).toLocaleString()}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top max-w-[230px]">
                        <div className="font-mono tabular-nums text-white font-semibold">
                          {formatBytes(storedSize)}
                          {doc.compressionRatio && doc.compressionRatio > 0 ? (
                            <span className="ml-1 text-[10px] text-emerald-400">
                              (-{doc.compressionRatio}% from {formatBytes(origSize)})
                            </span>
                          ) : doc.compressionStatus === 'skipped-signed-pdf' ? (
                            <span className="ml-1 text-[10px] text-cyan-300">(Signed)</span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                          {isSyncedToDrive ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                              <Cloud className="h-3 w-3" />
                              Google Drive
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                              <CloudOff className="h-3 w-3" />
                              Cloud Cache (Sync Pending)
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(folderPath, copyFolderKey)}
                          className="mt-1 inline-flex items-center gap-1 text-[10px] text-indigo-400 hover:text-indigo-300 font-mono truncate max-w-full"
                          title={folderPath}
                        >
                          {copiedKey === copyFolderKey ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                              <span className="text-emerald-300">Path Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3 shrink-0" />
                              <span className="truncate">{folderPath}</span>
                            </>
                          )}
                        </button>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div
                          className={`text-xs font-semibold ${
                            doc.approvalStatus === 'Consultant Test — Passed'
                              ? 'text-emerald-400'
                              : doc.approvalStatus === 'Consultant Test — Failed' ||
                                doc.approvalStatus === 'Returned for Correction'
                              ? 'text-rose-400'
                              : doc.approvalStatus === 'Submitted for Consultant Review'
                              ? 'text-amber-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {doc.approvalStatus}
                        </div>
                        {doc.adminReviewerName && (
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            By {doc.adminReviewerName}
                            {doc.approvalDateTime
                              ? ` · ${new Date(doc.approvalDateTime).toLocaleDateString()}`
                              : ''}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-top text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePreview(doc)}
                            disabled={loadingPreviewId === doc.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap"
                          >
                            <Eye className="h-3 w-3 text-indigo-400" />
                            <span>{loadingPreviewId === doc.id ? 'Loading...' : 'Preview'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownload(doc)}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/80 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openDetailsModal(doc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap"
                          >
                            <History className="h-3 w-3 text-cyan-400" />
                            <span>Revisions</span>
                          </button>

                          {canModifyDoc(doc) && (
                            <button
                              type="button"
                              onClick={() => openReplaceModal(doc)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                            >
                              <Upload className="h-3 w-3" />
                              <span>Replace</span>
                            </button>
                          )}

                          {onOpenEquipment && (
                            <button
                              type="button"
                              onClick={() => onOpenEquipment(doc.equipmentId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20 whitespace-nowrap"
                            >
                              <ExternalLink className="h-3 w-3" />
                              <span>Equipment</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        {filteredDocs.length > pageSize && (
          <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Page {currentPage} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Preview Lightbox with Print */}
      {previewModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm"
          onClick={closePreview}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-white truncate">
                  {previewModal.doc.originalFileName} (Rev {previewModal.doc.revisionNumber})
                </h4>
                <p className="text-[11px] font-mono text-slate-400 truncate">
                  {previewModal.doc.googleDriveFolderPath || previewModal.doc.logicalFolderPath}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handlePrintPreview}
                  className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(previewModal.doc)}
                  className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-950 p-2 overflow-auto flex items-center justify-center">
              {previewModal.doc.fileType.startsWith('image/') ? (
                <img
                  src={previewModal.blobUrl}
                  alt={previewModal.doc.originalFileName}
                  className="max-h-full max-w-full object-contain"
                />
              ) : previewModal.doc.fileType === 'application/pdf' || previewModal.doc.originalFileName.toLowerCase().endsWith('.pdf') ? (
                <iframe
                  src={previewModal.blobUrl}
                  title={previewModal.doc.originalFileName}
                  className="h-full w-full rounded-lg bg-white"
                />
              ) : (
                <div className="text-center space-y-3 p-8">
                  <FileText className="mx-auto h-12 w-12 text-indigo-400" />
                  <p className="text-sm font-semibold text-white">{previewModal.doc.originalFileName}</p>
                  <p className="text-xs text-slate-400">
                    Browser inline preview is unavailable for this Office file format ({previewModal.doc.fileType}). Use Download to open locally.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDownload(previewModal.doc)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download File</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Details & Revision History Modal */}
      {detailsModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setDetailsModal(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Info className="h-4 w-4 text-cyan-400" />
                  <span>TWR Metadata &amp; Revision History</span>
                </h4>
                <p className="text-xs font-mono text-slate-400 mt-0.5">
                  {detailsModal.doc.equipmentTag} · {detailsModal.doc.originalFileName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailsModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div><span className="text-slate-400">Project:</span> <strong className="text-white">{detailsModal.doc.projectName}</strong></div>
                <div><span className="text-slate-400">TWR Ref:</span> <strong className="font-mono text-white">{detailsModal.doc.twrReferenceNumber || '—'}</strong></div>
                <div><span className="text-slate-400">Equipment:</span> <strong className="text-white">{detailsModal.doc.equipmentTag} · {detailsModal.doc.equipmentName}</strong></div>
                <div><span className="text-slate-400">ATP Stage:</span> <strong className="text-white">{detailsModal.doc.atpName || detailsModal.doc.atpCode || 'Consultant Test'}</strong></div>
                <div><span className="text-slate-400">Compression:</span> <strong className="text-emerald-400">{detailsModal.doc.compressionType || detailsModal.doc.compressionStatus || 'Standard'}</strong></div>
                <div><span className="text-slate-400">Google Drive ID:</span> <strong className="font-mono text-cyan-300">{detailsModal.doc.googleDriveFileId || 'Pending Sync'}</strong></div>
                <div className="sm:col-span-2">
                  <span className="text-slate-400">Folder Path:</span>{' '}
                  <span className="font-mono text-slate-200 break-all">
                    {detailsModal.doc.googleDriveFolderPath || detailsModal.doc.logicalFolderPath}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h5 className="font-bold uppercase tracking-wider text-slate-300 font-mono">
                    Revision Timeline ({detailsModal.revisions.length})
                  </h5>
                </div>

                {detailsModal.loadingRevs ? (
                  <div className="flex items-center gap-2 py-6 text-slate-400">
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>Loading revision history...</span>
                  </div>
                ) : detailsModal.revisions.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 text-slate-400">
                    Revision record active for Rev {detailsModal.doc.revisionNumber}.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detailsModal.revisions.map((rev) => (
                      <div
                        key={rev.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-indigo-300">Rev {rev.revisionNumber}</span>
                            {rev.isCurrentLatest && (
                              <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-700/40">
                                Current Latest
                              </span>
                            )}
                            <span className="font-mono text-white truncate">{rev.originalFileName}</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {rev.uploadedByName} · {new Date(rev.uploadedAt).toLocaleString()} ·{' '}
                            <span className="font-mono tabular-nums">{formatBytes(rev.storedFileSize)}</span>
                            {rev.compressionRatio > 0 ? ` (-${rev.compressionRatio}%)` : ''}
                          </div>
                          {rev.changeReason && (
                            <div className="text-[11px] text-slate-300">Note: {rev.changeReason}</div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownload({ ...detailsModal.doc, id: rev.documentId, originalFileName: rev.originalFileName })}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download</span>
                          </button>

                          {!rev.isCurrentLatest && canModifyDoc(detailsModal.doc) && (
                            <button
                              type="button"
                              onClick={() =>
                                setRestoreConfirm({
                                  twrDoc: detailsModal.doc,
                                  revisionNumber: rev.revisionNumber,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Restore</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Replace TWR Document Modal (Explicit Confirmation of Drive Revision Creation) */}
      {replaceTarget && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmReplace}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">Replace TWR Document (Create New Revision)</h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Replacing <span className="font-mono text-white">{replaceTarget.originalFileName}</span> (Rev {replaceTarget.revisionNumber})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplaceTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                This will upload a new compressed file to Google Drive as <strong>Rev {replaceTarget.revisionNumber + 1}</strong> and mark Rev {replaceTarget.revisionNumber} as historical without deleting prior audit records.
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">TWR Reference No.</label>
                <input
                  type="text"
                  value={replaceRefNo}
                  onChange={(e) => setReplaceRefNo(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Document Date</label>
                <input
                  type="date"
                  value={replaceDocDate}
                  onChange={(e) => setReplaceDocDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Select Replacement File *</label>
              <input
                type="file"
                required
                accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-300"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Revision Reason / Remarks</label>
              <input
                type="text"
                value={replaceRemarks}
                onChange={(e) => setReplaceRemarks(e.target.value)}
                placeholder="e.g. Updated witness signature sheet"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReplaceTarget(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={replacing || !replaceFile}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {replacing ? 'Uploading New Revision...' : 'Confirm & Upload New Revision'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Restore Revision Confirmation Modal */}
      {restoreConfirm && (
        <div className="fixed inset-0 z-70 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4">
            <h4 className="text-sm font-bold text-white">Confirm Restore of Historical Revision</h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will restore <strong>Rev {restoreConfirm.revisionNumber}</strong> of{' '}
              <span className="font-mono text-white">{restoreConfirm.twrDoc.originalFileName}</span> as the new latest revision in Google Drive &amp; Firestore while preserving all intermediate revisions.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreConfirm(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={handleExecuteRestore}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {restoring ? 'Restoring...' : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
