import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  History,
  Link2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { TWRDocument } from '../types';

interface TWRRepositoryViewProps {
  onOpenEquipment?: (equipmentId: string) => void;
}

export const TWRRepositoryView: React.FC<TWRRepositoryViewProps> = ({ onOpenEquipment }) => {
  const { projects, selectedProjectId, triggerRefresh } = useAuth();
  const { twrDocuments: liveTwrs, realtimeConnected } = useRealtime();

  const [twrs, setTwrs] = useState<TWRDocument[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters synced with URL query params when navigated directly
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const [projectFilter, setProjectFilter] = useState<string>(
    initialParams.get('projectId') || (selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : 'All')
  );
  const [equipmentNameFilter, setEquipmentNameFilter] = useState<string>(initialParams.get('equipmentName') || 'All');
  const [equipmentTagFilter, setEquipmentTagFilter] = useState<string>(initialParams.get('equipmentTag') || 'All');
  const [statusFilter, setStatusFilter] = useState<string>(initialParams.get('approvalStatus') || 'All');
  const [searchQuery, setSearchQuery] = useState<string>(initialParams.get('search') || '');
  const [latestOnly, setLatestOnly] = useState<boolean>(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewModal, setPreviewModal] = useState<{ doc: TWRDocument; blobUrl: string } | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);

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

  const filteredDocs = useMemo(() => {
    return twrs.filter((doc) => {
      if (projectFilter !== 'All' && doc.projectId !== projectFilter) return false;
      if (equipmentNameFilter !== 'All' && doc.equipmentName !== equipmentNameFilter) return false;
      if (equipmentTagFilter !== 'All' && doc.equipmentTag !== equipmentTagFilter) return false;
      if (statusFilter !== 'All' && doc.approvalStatus !== statusFilter) return false;
      if (latestOnly && doc.isLatestRevision === false) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (doc.originalFileName || '').toLowerCase().includes(q) ||
          (doc.equipmentTag || '').toLowerCase().includes(q) ||
          (doc.equipmentName || '').toLowerCase().includes(q) ||
          (doc.projectName || '').toLowerCase().includes(q) ||
          (doc.uploadedByName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [twrs, projectFilter, equipmentNameFilter, equipmentTagFilter, statusFilter, latestOnly, searchQuery]);

  const stats = useMemo(() => {
    const total = twrs.length;
    const latest = twrs.filter((t) => t.isLatestRevision !== false);
    const approved = latest.filter((t) => t.approvalStatus === 'Consultant Test — Passed').length;
    const pendingReview = latest.filter((t) => t.approvalStatus === 'Submitted for Consultant Review').length;
    const returnedOrFailed = latest.filter(
      (t) =>
        t.approvalStatus === 'Consultant Test — Failed' ||
        t.approvalStatus === 'Returned for Correction' ||
        t.approvalStatus === 'Retest Required'
    ).length;
    return { total, latestCount: latest.length, approved, pendingReview, returnedOrFailed };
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

  const closePreview = () => {
    if (previewModal?.blobUrl) {
      URL.revokeObjectURL(previewModal.blobUrl);
    }
    setPreviewModal(null);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header & Summary */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-indigo-400">Cloud TWR Archive</span>
              <span aria-hidden="true">·</span>
              <span>Consultant Test Records</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{stats.total} stored revisions</span>
            </div>
            <h2 className="mt-1 text-xl font-bold text-white tracking-tight">
              TWR Document Repository
            </h2>
            <p className="mt-0.5 text-xs text-slate-400 max-w-2xl">
              Organized by Project / Equipment Name / Equipment Tag / Consultant Test. All uploaded revisions and Admin approval records remain permanently linked and authenticated.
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

        {/* Clean 4-column Summary Grid */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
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
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search TWR file name, equipment tag, or uploader..."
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
              <span>Show latest revision per unit only</span>
            </label>
          </div>

          <span className="font-mono tabular-nums text-slate-400">
            Showing <strong className="text-white">{filteredDocs.length}</strong> of {twrs.length} documents
          </span>
        </div>
      </div>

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
                <tr className="border-b border-slate-800 bg-slate-950/80 font-mono text-[11px] uppercase text-slate-400">
                  <th className="px-4 py-3 font-semibold">Project &amp; Equipment</th>
                  <th className="px-4 py-3 font-semibold">TWR Document</th>
                  <th className="px-4 py-3 font-semibold">Logical Cloud Folder</th>
                  <th className="px-4 py-3 font-semibold">Uploaded</th>
                  <th className="px-4 py-3 font-semibold">Approval Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredDocs.map((doc) => {
                  const copyFolderKey = `folder-${doc.id}`;
                  return (
                    <tr key={doc.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono font-bold text-cyan-400">{doc.equipmentTag}</div>
                        <div className="text-slate-200 font-medium">{doc.equipmentName}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {doc.projectName} · Consultant Test
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-indigo-400 shrink-0" />
                          <span className="font-mono font-semibold text-white">{doc.originalFileName}</span>
                        </div>
                        <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                          Rev {doc.revisionNumber} {doc.isLatestRevision ? '· Latest' : '· Historical'} ·{' '}
                          {(doc.fileSizeBytes / 1024).toFixed(1)} KB
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top max-w-xs">
                        <div className="font-mono text-[11px] text-slate-300 break-all">
                          {doc.logicalFolderPath}
                        </div>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(doc.logicalFolderPath, copyFolderKey)}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300 font-medium"
                        >
                          {copiedKey === copyFolderKey ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span className="text-emerald-300">Folder Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy Folder Ref</span>
                            </>
                          )}
                        </button>
                      </td>

                      <td className="px-4 py-3 align-top">
                        <div className="text-slate-200 font-medium">{doc.uploadedByName}</div>
                        <div className="mt-0.5 font-mono tabular-nums text-[11px] text-slate-400">
                          {new Date(doc.uploadedAt).toLocaleString()}
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">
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
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            By {doc.adminReviewerName}
                            {doc.approvalDateTime
                              ? ` · ${new Date(doc.approvalDateTime).toLocaleDateString()}`
                              : ''}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 align-top text-right">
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
      </div>

      {/* Preview Lightbox */}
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
                  {previewModal.doc.logicalFolderPath}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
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
              ) : (
                <iframe
                  src={previewModal.blobUrl}
                  title={previewModal.doc.originalFileName}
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
