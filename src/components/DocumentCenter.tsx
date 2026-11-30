import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  Image as ImageIcon,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import {
  ATPCode,
  DocumentAnalyticsSummary,
  DocumentCategory,
  DocumentRevisionRecord,
  DocumentSectionType,
  ProjectDocument,
} from '../types';

const OTHER_PROJECT_CATEGORIES: DocumentCategory[] = [
  'Commissioning Report',
  'Inspection Report',
  'Method Statement',
  'Calibration Certificate',
  'O&M Manual',
  'Test Certificate',
  'Handover Document',
  'Other Project Document',
];

function formatBytes(bytes?: number): string {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function sectionDisplayLabel(sec: DocumentSectionType): string {
  if (sec === 'site_testing') return '01 - Site Testing';
  if (sec === 'twr') return '02 - TWR Document';
  return '03 - Other Project';
}

export const DocumentCenter: React.FC = () => {
  const { user, projects, selectedProjectId, broadcastRefresh, triggerRefresh } = useAuth();
  const { projectDocuments: liveDocs, equipment } = useRealtime();

  const [docs, setDocs] = useState<ProjectDocument[]>([]);
  const [analytics, setAnalytics] = useState<DocumentAnalyticsSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [sectionFilter, setSectionFilter] = useState<DocumentSectionType | 'All'>('All');
  const [projectFilter, setProjectFilter] = useState<string>(
    selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : 'All'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('All');
  const [atpFilter, setAtpFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [latestOnly, setLatestOnly] = useState<boolean>(false);
  const [showAnalyticsPanel, setShowAnalyticsPanel] = useState<boolean>(false);

  // Pagination
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Upload Other Project Document Modal
  const [uploadOpen, setUploadOpen] = useState<boolean>(false);
  const [uploadProjectId, setUploadProjectId] = useState<string>(
    selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : projects[0]?.id || 'prj-01'
  );
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('Commissioning Report');
  const [uploadDiscipline, setUploadDiscipline] = useState<string>('');
  const [uploadEquipmentTag, setUploadEquipmentTag] = useState<string>('');
  const [uploadDocDate, setUploadDocDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [uploadRemarks, setUploadRemarks] = useState<string>('');
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState<boolean>(false);

  // Preview, Revisions, Replace, Restore, Delete Modals
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{ doc: ProjectDocument; blobUrl: string } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);

  const [revisionsModal, setRevisionsModal] = useState<{
    doc: ProjectDocument;
    revisions: DocumentRevisionRecord[];
    loading: boolean;
  } | null>(null);

  const [replaceTarget, setReplaceTarget] = useState<ProjectDocument | null>(null);
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replaceDocDate, setReplaceDocDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [replaceRemarks, setReplaceRemarks] = useState<string>('');
  const [replacing, setReplacing] = useState<boolean>(false);

  const [restoreConfirm, setRestoreConfirm] = useState<{
    doc: ProjectDocument;
    revisionNumber: number;
  } | null>(null);
  const [restoring, setRestoring] = useState<boolean>(false);

  const [deleteConfirm, setDeleteConfirm] = useState<ProjectDocument | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  useEffect(() => {
    if (liveDocs) {
      setDocs(liveDocs);
      setLoading(false);
    }
  }, [liveDocs]);

  const loadCenterData = async () => {
    try {
      if (docs.length === 0) setLoading(true);
      const [allDocs, summary] = await Promise.all([
        api.getDocuments(),
        api.getDocumentAnalytics(projectFilter !== 'All' ? projectFilter : undefined),
      ]);
      setDocs(allDocs);
      setAnalytics(summary);
    } catch (err: any) {
      setError(err?.message || 'Failed to load Document Center');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCenterData();
  }, [triggerRefresh, projectFilter, liveDocs?.length]);

  useEffect(() => {
    if (selectedProjectId && selectedProjectId !== 'All') {
      setUploadProjectId(selectedProjectId);
    } else if (projects[0]?.id && !uploadProjectId) {
      setUploadProjectId(projects[0].id);
    }
  }, [selectedProjectId, projects]);

  const uniqueCategories = useMemo(() => {
    return Array.from(new Set(docs.map((d) => d.category).filter(Boolean))).sort();
  }, [docs]);

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => {
      if (sectionFilter !== 'All' && d.sectionType !== sectionFilter) return false;
      if (projectFilter !== 'All' && d.projectId !== projectFilter) return false;
      if (categoryFilter !== 'All' && d.category !== categoryFilter) return false;
      if (disciplineFilter !== 'All' && (d.discipline || '').toLowerCase() !== disciplineFilter.toLowerCase()) return false;
      if (atpFilter !== 'All' && (d.atpCode || '').toLowerCase() !== atpFilter.toLowerCase()) return false;
      if (latestOnly && d.isLatestRevision === false) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (d.originalFileName || '').toLowerCase().includes(q) ||
          (d.category || '').toLowerCase().includes(q) ||
          (d.projectName || '').toLowerCase().includes(q) ||
          (d.equipmentTag || '').toLowerCase().includes(q) ||
          (d.equipmentName || '').toLowerCase().includes(q) ||
          (d.twrReferenceNumber || '').toLowerCase().includes(q) ||
          (d.uploadedByName || '').toLowerCase().includes(q) ||
          (d.googleDriveFolderPath || d.logicalFolderPath || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [docs, sectionFilter, projectFilter, categoryFilter, disciplineFilter, atpFilter, latestOnly, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [sectionFilter, projectFilter, categoryFilter, disciplineFilter, atpFilter, latestOnly, searchQuery, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / pageSize));
  const paginatedDocs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredDocs.slice(start, start + pageSize);
  }, [filteredDocs, currentPage, pageSize]);

  const copyPath = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 2000);
    } catch {
      setError('Clipboard unavailable.');
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadFiles.length === 0) return;
    setUploading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      let uploadedCount = 0;
      const matchedEq = uploadEquipmentTag.trim()
        ? equipment.find(
            (eq) =>
              eq.projectId === uploadProjectId &&
              eq.tag.trim().toUpperCase() === uploadEquipmentTag.trim().toUpperCase()
          )
        : undefined;

      for (const file of uploadFiles) {
        const contentBase64: string = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
          reader.readAsDataURL(file);
        });

        await api.uploadDocument({
          sectionType: 'other_project',
          category: uploadCategory,
          projectId: uploadProjectId,
          discipline: uploadDiscipline || matchedEq?.discipline || undefined,
          equipmentId: matchedEq?.id,
          equipmentTag: matchedEq?.tag || (uploadEquipmentTag.trim() ? uploadEquipmentTag.trim().toUpperCase() : undefined),
          equipmentName: matchedEq?.name,
          documentDate: uploadDocDate || undefined,
          originalFileName: file.name,
          fileType: file.type || 'application/octet-stream',
          contentBase64,
          remarks: uploadRemarks.trim() || undefined,
        });
        uploadedCount++;
      }

      setUploadOpen(false);
      setUploadFiles([]);
      setUploadRemarks('');
      setUploadEquipmentTag('');
      setSuccessMsg(`Uploaded ${uploadedCount} file(s) to 03 - OTHER PROJECT DOCUMENTS / ${uploadCategory}.`);
      broadcastRefresh();
      await loadCenterData();
    } catch (err: any) {
      setError(err?.message || 'Document upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (doc: ProjectDocument) => {
    try {
      setLoadingPreviewId(doc.id);
      setError(null);
      const blob = await api.fetchDocumentBlob(doc.id, 'preview');
      const blobUrl = URL.createObjectURL(blob);
      setPreviewModal({ doc, blobUrl });
    } catch (err: any) {
      setError(err?.message || 'Failed to load document preview');
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleDownload = async (doc: ProjectDocument, overrideId?: string, overrideName?: string) => {
    try {
      setError(null);
      const blob = await api.fetchDocumentBlob(overrideId || doc.id, 'download');
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = overrideName || doc.originalFileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err: any) {
      setError(err?.message || 'Failed to download document');
    }
  };

  const closePreview = () => {
    if (previewModal?.blobUrl) URL.revokeObjectURL(previewModal.blobUrl);
    setPreviewModal(null);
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

  const openRevisionsModal = async (doc: ProjectDocument) => {
    setRevisionsModal({ doc, revisions: [], loading: true });
    try {
      const details = await api.getDocumentDetails(doc.id);
      setRevisionsModal({ doc: details.document, revisions: details.revisions || [], loading: false });
    } catch (err: any) {
      setRevisionsModal((prev) => (prev ? { ...prev, loading: false } : null));
      setError(err?.message || 'Failed to load document revision history');
    }
  };

  const handleReplaceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceTarget || !replaceFile) return;
    setReplacing(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const contentBase64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read replacement file'));
        reader.readAsDataURL(replaceFile);
      });
      const res = await api.replaceDocument(replaceTarget.id, {
        originalFileName: replaceFile.name,
        fileType: replaceFile.type || 'application/octet-stream',
        contentBase64,
        documentDate: replaceDocDate || undefined,
        remarks: replaceRemarks.trim() || undefined,
      });
      setReplaceTarget(null);
      setReplaceFile(null);
      setSuccessMsg(`Created Rev ${res.revision.revisionNumber} (${res.document.originalFileName}); prior revisions retained.`);
      broadcastRefresh();
      await loadCenterData();
    } catch (err: any) {
      setError(err?.message || 'Failed to replace document');
    } finally {
      setReplacing(false);
    }
  };

  const handleRestoreExecute = async () => {
    if (!restoreConfirm) return;
    setRestoring(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.restoreDocumentRevision(restoreConfirm.doc.id, restoreConfirm.revisionNumber);
      setSuccessMsg(
        `Restored Rev ${restoreConfirm.revisionNumber} as latest Rev ${res.revision.revisionNumber} (${res.document.originalFileName}).`
      );
      const targetDoc = restoreConfirm.doc;
      setRestoreConfirm(null);
      if (revisionsModal) {
        await openRevisionsModal(targetDoc);
      }
      broadcastRefresh();
      await loadCenterData();
    } catch (err: any) {
      setError(err?.message || 'Failed to restore revision');
    } finally {
      setRestoring(false);
    }
  };

  const handleDeleteExecute = async () => {
    if (!deleteConfirm) return;
    setDeleting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.deleteDocument(deleteConfirm.id, true);
      setSuccessMsg(res.message);
      setDeleteConfirm(null);
      broadcastRefresh();
      await loadCenterData();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete document');
    } finally {
      setDeleting(false);
    }
  };

  const canModifyDoc = (doc: ProjectDocument) =>
    user?.role === 'admin' || doc.uploadedByUserId === user?.id;

  const totalOrig = analytics?.totalOriginalBytes ?? docs.reduce((s, d) => s + (d.originalFileSize || 0), 0);
  const totalStored = analytics?.totalStoredBytes ?? docs.reduce((s, d) => s + (d.storedFileSize || 0), 0);
  const totalSaved = Math.max(0, totalOrig - totalStored);
  const savingsPct = totalOrig > 0 ? Math.round((totalSaved / totalOrig) * 1000) / 10 : 0;
  const syncedCount = analytics?.driveSyncedCount ?? docs.filter((d) => !!d.googleDriveFileId && !d.driveSyncPending).length;
  const pendingCount = analytics?.pendingSyncCount ?? docs.length - syncedCount;

  return (
    <div className="space-y-6 pb-16">
      {/* Header & Storage Analytics KPIs */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-cyan-400">Google Drive Root: T&amp;C MANAGEMENT SYSTEM</span>
              <span aria-hidden="true">·</span>
              <span>tac.cmsdoc@gmail.com</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-white tracking-tight">
              Document Center &amp; Cloud Storage Analytics
            </h2>
            <p className="mt-0.5 text-xs text-slate-400 max-w-3xl">
              Centralized archive across Site Testing Photos &amp; Docs, TWR Consultant Reports, and Other Project Documents with automatic smart compression and full revision tracking.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAnalyticsPanel((v) => !v)}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap"
            >
              <BarChart3 className="h-3.5 w-3.5 text-cyan-400" />
              <span>{showAnalyticsPanel ? 'Hide Breakdown' : 'Storage Breakdown'}</span>
            </button>

            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Project Document</span>
            </button>

            <button
              type="button"
              onClick={loadCenterData}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Clean 4-Card KPI Strip (Zero Pills, Tabular Nums) */}
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-slate-400">Stored Documents &amp; Photos</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-white">
              {analytics?.totalDocuments ?? docs.length}
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-[10px] text-slate-500">
              {analytics?.totalRevisions ?? docs.length} immutable revision records
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-cyan-400">Google Drive Sync</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-cyan-300">
              {syncedCount} <span className="text-xs font-normal text-slate-500">synced</span>
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-[10px] text-slate-400">
              {pendingCount} in local/Firestore cache pending Drive auth
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-slate-300">Compressed Cloud Footprint</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-white">
              {formatBytes(totalStored)}
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-[10px] text-slate-500">
              Original upload volume: {formatBytes(totalOrig)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="text-[11px] font-medium text-emerald-400">Smart Compression Savings</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-emerald-300">
              {formatBytes(totalSaved)}
            </div>
            <div className="mt-0.5 font-mono tabular-nums text-[10px] text-emerald-500">
              {savingsPct}% average space reduction
            </div>
          </div>
        </div>

        {/* Optional Storage Breakdown Panel */}
        {showAnalyticsPanel && analytics && (
          <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 lg:grid-cols-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 font-mono mb-2">
                By Folder Section
              </h4>
              <div className="space-y-2 text-xs">
                {[
                  { label: '01 - SITE TESTING DOCUMENTS', data: analytics.bySection.site_testing },
                  { label: '02 - TWR DOCUMENTS', data: analytics.bySection.twr },
                  { label: '03 - OTHER PROJECT DOCUMENTS', data: analytics.bySection.other_project },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                    <span className="font-mono text-slate-200">{row.label}</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      <strong className="text-white">{row.data.count}</strong> files · {formatBytes(row.data.storedBytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 font-mono mb-2">
                By Project
              </h4>
              <div className="space-y-2 text-xs max-h-40 overflow-y-auto pr-1">
                {analytics.byProject.length === 0 ? (
                  <div className="text-slate-500 py-4">No uploaded documents recorded yet.</div>
                ) : (
                  analytics.byProject.map((p) => (
                    <div key={p.projectId} className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                      <span className="text-slate-200 truncate mr-2">{p.projectName}</span>
                      <span className="font-mono tabular-nums text-slate-400 shrink-0">
                        <strong className="text-white">{p.count}</strong> · {formatBytes(p.storedBytes)}{' '}
                        <span className="text-emerald-400">(-{formatBytes(p.savedBytes)})</span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'All', label: `All Folders (${docs.length})` },
          {
            id: 'site_testing',
            label: `01 - Site Testing (${docs.filter((d) => d.sectionType === 'site_testing').length})`,
          },
          {
            id: 'twr',
            label: `02 - TWR Documents (${docs.filter((d) => d.sectionType === 'twr').length})`,
          },
          {
            id: 'other_project',
            label: `03 - Other Project Documents (${docs.filter((d) => d.sectionType === 'other_project').length})`,
          },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSectionFilter(tab.id as any)}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
              sectionFilter === tab.id
                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 shadow-sm'
                : 'border border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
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
              placeholder="Search filename, equipment tag, TWR ref, category, or folder path..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="All">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="All">All Categories</option>
            {uniqueCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="All">All Disciplines</option>
            <option value="Mechanical">Mechanical</option>
            <option value="Electrical">Electrical</option>
            <option value="ICT">ICT</option>
          </select>

          <select
            value={atpFilter}
            onChange={(e) => setAtpFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="All">All ATP Stages</option>
            {(['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'] as ATPCode[]).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={latestOnly}
              onChange={(e) => setLatestOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-950 text-cyan-500"
            />
            <span>Show latest revisions only</span>
          </label>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Rows:</span>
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
              Showing <strong className="text-white">{paginatedDocs.length}</strong> of {filteredDocs.length} matching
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

      {/* Documents Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="flex h-56 items-center justify-center text-xs text-slate-400">
            <RefreshCw className="mr-2 h-5 w-5 animate-spin text-cyan-400" />
            <span>Loading Document Center...</span>
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <FolderOpen className="h-10 w-10 text-slate-600 mb-3" />
            <h3 className="text-sm font-bold text-white">No Documents Found</h3>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Upload site testing evidence photos, TWR consultant reports, or project commissioning manuals using Upload Project Document above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/80 font-mono text-[10px] uppercase text-slate-400">
                  <th className="px-3.5 py-3 font-semibold">Document &amp; Category</th>
                  <th className="px-3.5 py-3 font-semibold">Project &amp; Equipment / ATP</th>
                  <th className="px-3.5 py-3 font-semibold">Google Drive Folder Path</th>
                  <th className="px-3.5 py-3 font-semibold">Uploaded By &amp; Dates</th>
                  <th className="px-3.5 py-3 font-semibold">Size &amp; Sync</th>
                  <th className="px-3.5 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paginatedDocs.map((doc) => {
                  const isImage = doc.fileType?.startsWith('image/');
                  const isSheet = doc.originalFileName?.match(/\.(xls|xlsx|csv)$/i);
                  const folderPath = doc.googleDriveFolderPath || doc.logicalFolderPath;
                  const copyKey = `doc-path-${doc.id}`;
                  const synced = !!doc.googleDriveFileId && !doc.driveSyncPending;
                  return (
                    <tr key={doc.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-3.5 py-3 align-top max-w-[240px]">
                        <div className="flex items-start gap-2">
                          {isImage ? (
                            <ImageIcon className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
                          ) : isSheet ? (
                            <FileSpreadsheet className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <FileText className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-white truncate" title={doc.originalFileName}>
                              {doc.originalFileName}
                            </div>
                            <div className="mt-0.5 text-[11px] text-cyan-300 font-medium">
                              {doc.category}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                              Rev {doc.revisionNumber} {doc.isLatestRevision ? '· Latest' : '· Historical'}
                              {doc.twrReferenceNumber ? ` · ${doc.twrReferenceNumber}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="text-slate-200 font-medium">{doc.projectName}</div>
                        {doc.equipmentTag ? (
                          <div className="mt-0.5 font-mono text-[11px] text-cyan-400 font-bold">
                            {doc.equipmentTag} {doc.equipmentName ? `· ${doc.equipmentName}` : ''}
                          </div>
                        ) : (
                          <div className="mt-0.5 text-[11px] text-slate-500">Project-wide</div>
                        )}
                        {doc.atpCode && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                            {doc.atpCode}
                            {doc.atpSubType ? ` (${doc.atpSubType})` : ''}
                            {doc.testStage ? ` · ${doc.testStage} Test` : ''}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-3 align-top max-w-[240px]">
                        <div className="text-[10px] font-semibold text-indigo-300 mb-0.5">
                          {sectionDisplayLabel(doc.sectionType)}
                        </div>
                        <div className="font-mono text-[10px] text-slate-300 break-all line-clamp-2" title={folderPath}>
                          {folderPath}
                        </div>
                        <button
                          type="button"
                          onClick={() => copyPath(folderPath, copyKey)}
                          className="mt-1 inline-flex items-center gap-1 text-[10px] text-cyan-400 hover:text-cyan-300"
                        >
                          {copiedKey === copyKey ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-300">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy Path</span>
                            </>
                          )}
                        </button>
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

                      <td className="px-3.5 py-3 align-top">
                        <div className="font-mono tabular-nums text-white font-semibold">
                          {formatBytes(doc.storedFileSize)}
                        </div>
                        {doc.compressionRatio > 0 ? (
                          <div className="font-mono tabular-nums text-[10px] text-emerald-400">
                            Saved {doc.compressionRatio}% (was {formatBytes(doc.originalFileSize)})
                          </div>
                        ) : (
                          <div className="font-mono text-[10px] text-slate-500">
                            {doc.compressionStatus === 'skipped-signed-pdf'
                              ? 'Signed PDF preserved'
                              : doc.compressionStatus === 'skipped-office-preserved'
                              ? 'Office preserved'
                              : 'Optimal size'}
                          </div>
                        )}
                        <div className="mt-1 flex items-center gap-1 text-[10px]">
                          {synced ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                              <Cloud className="h-3 w-3" />
                              Google Drive
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                              <CloudOff className="h-3 w-3" />
                              Cloud Cache
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePreview(doc)}
                            disabled={loadingPreviewId === doc.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                          >
                            <Eye className="h-3 w-3 text-cyan-400" />
                            <span>{loadingPreviewId === doc.id ? '...' : 'Preview'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownload(doc)}
                            className="inline-flex items-center gap-1 rounded-lg bg-cyan-600/80 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openRevisionsModal(doc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                          >
                            <History className="h-3 w-3 text-indigo-400" />
                            <span>History</span>
                          </button>

                          {canModifyDoc(doc) && (
                            <button
                              type="button"
                              onClick={() => {
                                setReplaceTarget(doc);
                                setReplaceFile(null);
                                setReplaceDocDate(doc.documentDate || new Date().toISOString().split('T')[0]);
                                setReplaceRemarks('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                            >
                              <Upload className="h-3 w-3" />
                              <span>Replace</span>
                            </button>
                          )}

                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirm(doc)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-950/40 px-2 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-900/50"
                              title="Admin Delete"
                            >
                              <Trash2 className="h-3 w-3" />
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

      {/* Upload Other Project Document Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">Upload Other Project Document</h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Automatically archived to <span className="font-mono text-cyan-300">03 - OTHER PROJECT DOCUMENTS / {uploadCategory}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Project *</label>
                <select
                  required
                  value={uploadProjectId}
                  onChange={(e) => setUploadProjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Document Category *</label>
                <select
                  required
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value as DocumentCategory)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {OTHER_PROJECT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Discipline (Optional)</label>
                <select
                  value={uploadDiscipline}
                  onChange={(e) => setUploadDiscipline(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="">General / All Disciplines</option>
                  <option value="Mechanical">Mechanical</option>
                  <option value="Electrical">Electrical</option>
                  <option value="ICT">ICT</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Equipment Tag (Optional)</label>
                <input
                  type="text"
                  value={uploadEquipmentTag}
                  onChange={(e) => setUploadEquipmentTag(e.target.value)}
                  placeholder="e.g. AHU-01"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Document Date</label>
                <input
                  type="date"
                  value={uploadDocDate}
                  onChange={(e) => setUploadDocDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Remarks / Notes</label>
                <input
                  type="text"
                  value={uploadRemarks}
                  onChange={(e) => setUploadRemarks(e.target.value)}
                  placeholder="Optional reference notes"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Select Files (PDF, Images, Word, Excel) *
              </label>
              <input
                type="file"
                required
                multiple
                accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                onChange={(e) => setUploadFiles(Array.from(e.target.files || []))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-300"
              />
              {uploadFiles.length > 0 && (
                <div className="mt-1 text-[11px] font-mono text-cyan-300">
                  Selected {uploadFiles.length} file(s) · Smart Compression enabled
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || uploadFiles.length === 0}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {uploading ? 'Compressing & Uploading...' : 'Upload to Google Drive'}
              </button>
            </div>
          </form>
        </div>
      )}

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
                  className="flex items-center gap-1 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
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
              {previewModal.doc.fileType?.startsWith('image/') ? (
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
                  <FileText className="mx-auto h-12 w-12 text-cyan-400" />
                  <p className="text-sm font-semibold text-white">{previewModal.doc.originalFileName}</p>
                  <p className="text-xs text-slate-400">
                    Browser inline preview is unavailable for this Office file format ({previewModal.doc.fileType}). Use Download to open locally.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDownload(previewModal.doc)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500"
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

      {/* Revision History Modal */}
      {revisionsModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setRevisionsModal(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div>
                <h4 className="text-sm font-bold text-white">Document Revision History</h4>
                <p className="text-xs font-mono text-slate-400 truncate">
                  {revisionsModal.doc.originalFileName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevisionsModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-2.5 text-xs">
              {revisionsModal.loading ? (
                <div className="flex items-center gap-2 py-8 text-slate-400">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Loading revisions...</span>
                </div>
              ) : (
                revisionsModal.revisions.map((rev) => (
                  <div
                    key={rev.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-cyan-300">Rev {rev.revisionNumber}</span>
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
                      {rev.changeReason && <div className="text-[11px] text-slate-300">Note: {rev.changeReason}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownload(revisionsModal.doc, rev.documentId, rev.originalFileName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        <Download className="h-3 w-3" />
                        <span>Download</span>
                      </button>
                      {!rev.isCurrentLatest && canModifyDoc(revisionsModal.doc) && (
                        <button
                          type="button"
                          onClick={() => setRestoreConfirm({ doc: revisionsModal.doc, revisionNumber: rev.revisionNumber })}
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Restore</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Replace Document Modal (Explicit Confirmation) */}
      {replaceTarget && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleReplaceSubmit}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">Replace Document (Create New Revision)</h4>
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
                This will upload a new compressed file to Google Drive as <strong>Rev {replaceTarget.revisionNumber + 1}</strong> and retain Rev {replaceTarget.revisionNumber} in revision history.
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Replacement File *</label>
              <input
                type="file"
                required
                accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-slate-300"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Document Date</label>
                <input
                  type="date"
                  value={replaceDocDate}
                  onChange={(e) => setReplaceDocDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Change Reason</label>
                <input
                  type="text"
                  value={replaceRemarks}
                  onChange={(e) => setReplaceRemarks(e.target.value)}
                  placeholder="Optional reason for update"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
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
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {replacing ? 'Uploading...' : 'Confirm & Upload Revision'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {restoreConfirm && (
        <div className="fixed inset-0 z-70 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4">
            <h4 className="text-sm font-bold text-white">Confirm Restore of Historical Revision</h4>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will restore <strong>Rev {restoreConfirm.revisionNumber}</strong> of{' '}
              <span className="font-mono text-white">{restoreConfirm.doc.originalFileName}</span> as the new latest file in Google Drive &amp; Firestore while retaining all history.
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
                onClick={handleRestoreExecute}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                {restoring ? 'Restoring...' : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Delete Confirmation Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-70 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/20 text-red-400">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">Confirm Permanent Document Delete</h4>
                <p className="text-xs text-slate-400 font-mono truncate">{deleteConfirm.originalFileName}</p>
              </div>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will permanently remove this document record from Firestore and move the linked Google Drive file (if synced) to Trash. Historical revision records remain immutable in audit history.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteExecute}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
