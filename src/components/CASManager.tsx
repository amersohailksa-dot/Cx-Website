import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit2,
  FileSpreadsheet,
  Filter,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { ATPCode, CASActivity, Discipline, DisciplineType } from '../types';

export const CASManager: React.FC = () => {
  const { user, broadcastRefresh, triggerRefresh, selectedProjectId, projects } = useAuth();
  const [items, setItems] = useState<CASActivity[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const pageSize = 25;

  // Filters
  const [discipline, setDiscipline] = useState<string>('All');
  const [atpCode, setAtpCode] = useState<string>('All');
  const [search, setSearch] = useState<string>('');

  // Add/Edit Modal State
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingItem, setEditingItem] = useState<CASActivity | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form Fields
  const [formData, setFormData] = useState<{
    equipmentTag: string;
    equipmentName: string;
    discipline: DisciplineType;
    system: string;
    buildingName: string;
    atpCode: ATPCode;
    atpSubType: string;
    description: string;
    plannedStartDate: string;
    plannedFinishDate: string;
    projectId?: string;
  }>({
    equipmentTag: '',
    equipmentName: '',
    discipline: 'Mechanical',
    system: 'HVAC Air Handling',
    buildingName: 'KAFD Building',
    atpCode: 'ATP-02',
    atpSubType: '',
    description: '',
    plannedStartDate: new Date().toISOString().split('T')[0],
    plannedFinishDate: new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
    projectId: selectedProjectId !== 'All' ? selectedProjectId : 'prj-01',
  });

  // Delete Confirmation State
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<CASActivity | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Import Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [allParsedRows, setAllParsedRows] = useState<any[]>([]);
  const [importPreview, setImportPreview] = useState<any[]>([]);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importResult, setImportResult] = useState<{ addedCount: number; duplicateCount: number } | null>(null);
  const [goToPageInput, setGoToPageInput] = useState('');

  const currentProject = projects.find((p) => p.id === selectedProjectId);

  const loadCAS = async () => {
    try {
      setLoading(true);
      const res = await api.getCASActivities({
        projectId: selectedProjectId !== 'All' ? selectedProjectId : undefined,
        discipline: discipline !== 'All' ? discipline : undefined,
        atpCode: atpCode !== 'All' ? atpCode : undefined,
        search: search.trim() || undefined,
        limit: pageSize,
        offset: page * pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      console.error('Failed to load CAS schedule:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCAS();
  }, [page, discipline, atpCode, search, triggerRefresh, selectedProjectId]);

  const handleOpenCreateModal = () => {
    const defaultBuilding =
      selectedProjectId === 'prj-02'
        ? 'Metro Depot Control Center'
        : selectedProjectId === 'prj-03'
        ? 'Red Sea Central Pavilion'
        : 'KAFD Building';

    setFormData({
      equipmentTag: '',
      equipmentName: '',
      discipline: 'Mechanical',
      system: 'HVAC Air Handling',
      buildingName: defaultBuilding,
      atpCode: 'ATP-02',
      atpSubType: '',
      description: '',
      plannedStartDate: new Date().toISOString().split('T')[0],
      plannedFinishDate: new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
      projectId: selectedProjectId !== 'All' ? selectedProjectId : 'prj-01',
    });
    setFormError(null);
    setEditingItem(null);
    setModalMode('create');
  };

  const handleOpenEditModal = (item: CASActivity) => {
    setEditingItem(item);
    setFormData({
      equipmentTag: item.equipmentTag,
      equipmentName: item.equipmentName || item.equipmentTag,
      discipline: item.discipline as DisciplineType,
      system: item.system,
      buildingName: item.buildingName || 'KAFD Building',
      atpCode: item.atpCode,
      atpSubType: item.atpSubType || '',
      description: item.description || '',
      plannedStartDate: item.plannedStartDate || item.plannedDate || '',
      plannedFinishDate: item.plannedFinishDate || item.plannedDate || '',
      projectId: item.projectId || (selectedProjectId !== 'All' ? selectedProjectId : 'prj-01'),
    });
    setFormError(null);
    setModalMode('edit');
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.equipmentTag.trim()) {
      setFormError('Equipment tag is required.');
      return;
    }
    if (!formData.description.trim()) {
      setFormError('Activity description is required.');
      return;
    }

    try {
      setSubmitting(true);
      setFormError(null);

      if (modalMode === 'create') {
        await api.createCASActivity({
          ...formData,
          equipmentTag: formData.equipmentTag.trim().toUpperCase(),
          projectId: selectedProjectId !== 'All' ? selectedProjectId : formData.projectId || 'prj-01',
        });
      } else if (modalMode === 'edit' && editingItem) {
        await api.updateCASActivity(editingItem.id, {
          ...formData,
          equipmentTag: formData.equipmentTag.trim().toUpperCase(),
        });
      }

      setModalMode(null);
      setEditingItem(null);
      broadcastRefresh();
      loadCAS();
    } catch (err: any) {
      setFormError(err.message || 'Operation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirmItem) return;
    try {
      setDeleting(true);
      await api.deleteCASActivity(deleteConfirmItem.id);
      setDeleteConfirmItem(null);
      broadcastRefresh();
      loadCAS();
    } catch (err: any) {
      alert(err.message || 'Failed to delete CAS activity.');
    } finally {
      setDeleting(false);
    }
  };

  // Robust RFC-4180 CSV Parser
  const parseCSVRows = (text: string): string[][] => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentVal = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (inQuotes) {
        if (char === '"') {
          if (nextChar === '"') {
            currentVal += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentVal += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ',') {
          currentRow.push(currentVal.trim());
          currentVal = '';
        } else if (char === '\r') {
          // ignore CR
        } else if (char === '\n') {
          currentRow.push(currentVal.trim());
          if (currentRow.some((c) => c.length > 0)) {
            rows.push(currentRow);
          }
          currentRow = [];
          currentVal = '';
        } else {
          currentVal += char;
        }
      }
    }

    if (currentVal.length > 0 || currentRow.length > 0) {
      currentRow.push(currentVal.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
      }
    }

    return rows;
  };

  // Handle CSV/Excel File Select for Import
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFile(file);
    setImportResult(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      const rawRows = parseCSVRows(text);
      if (rawRows.length === 0) return;

      // Identify header column indexes
      const headerRow = rawRows[0];
      const colMap: Record<string, number> = {};
      headerRow.forEach((col, idx) => {
        const lower = col.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (lower.includes('activity')) colMap['activityNumber'] = idx;
        else if (lower.includes('tag') || lower === 'equipment' || lower === 'equipmenttag') colMap['equipmentTag'] = idx;
        else if (lower.includes('name') && (lower.includes('equip') || lower.includes('asset'))) colMap['equipmentName'] = idx;
        else if (lower.includes('desc')) colMap['description'] = idx;
        else if (lower.includes('disc')) colMap['discipline'] = idx;
        else if (lower.includes('system') || lower.includes('subsystem')) colMap['system'] = idx;
        else if (lower.includes('build') || lower.includes('location') || lower.includes('area')) colMap['buildingName'] = idx;
        else if (lower.includes('phase') || lower.includes('atp') || lower.includes('stage')) colMap['atpCode'] = idx;
        else if (lower.includes('start')) colMap['plannedStartDate'] = idx;
        else if (lower.includes('finish') || lower.includes('end')) colMap['plannedFinishDate'] = idx;
        else if (lower.includes('project')) colMap['projectId'] = idx;
      });

      const parsedRows: any[] = [];
      const defaultProjId = selectedProjectId !== 'All' ? selectedProjectId : 'prj-01';

      for (let i = 1; i < rawRows.length; i++) {
        const row = rawRows[i];
        if (row.length === 0 || !row.some((cell) => cell.trim().length > 0)) continue;

        // Map column values with fallbacks
        const eqTag = colMap['equipmentTag'] !== undefined ? row[colMap['equipmentTag']] : (row[1] || `EQ-${i}`);
        if (!eqTag || !eqTag.trim()) continue;

        const actNum = colMap['activityNumber'] !== undefined ? row[colMap['activityNumber']] : (row[0] || `CAS#${1000 + i}`);
        const eqName = colMap['equipmentName'] !== undefined ? row[colMap['equipmentName']] : (row[2] || eqTag);
        const desc = colMap['description'] !== undefined ? row[colMap['description']] : (row[3] || `${eqTag} Commissioning Activity`);
        const disc = colMap['discipline'] !== undefined ? row[colMap['discipline']] : (row[4] || 'Mechanical');
        const sys = colMap['system'] !== undefined ? row[colMap['system']] : (row[5] || 'MEP System');
        const bld = colMap['buildingName'] !== undefined ? row[colMap['buildingName']] : (row[6] || 'Main Building');
        const atp = colMap['atpCode'] !== undefined ? row[colMap['atpCode']] : (row[7] || 'ATP-02');
        const start = colMap['plannedStartDate'] !== undefined ? row[colMap['plannedStartDate']] : (row[8] || '2026-10-01');
        const finish = colMap['plannedFinishDate'] !== undefined ? row[colMap['plannedFinishDate']] : (row[9] || '2026-10-05');
        const prj = colMap['projectId'] !== undefined && row[colMap['projectId']] ? row[colMap['projectId']] : defaultProjId;

        parsedRows.push({
          activityNumber: actNum.trim(),
          equipmentTag: eqTag.trim().toUpperCase(),
          equipmentName: eqName.trim(),
          description: desc.trim(),
          discipline: disc.trim() || 'Mechanical',
          system: sys.trim() || 'MEP System',
          buildingName: bld.trim() || 'Main Building',
          atpCode: (atp.trim() || 'ATP-02') as any,
          plannedStartDate: start.trim() || '2026-10-01',
          plannedFinishDate: finish.trim() || '2026-10-05',
          projectId: prj.trim() || defaultProjId,
        });
      }

      setAllParsedRows(parsedRows);
      setImportPreview(parsedRows.slice(0, 15));
    };
    reader.readAsText(file);
  };

  const handleConfirmImport = async () => {
    if (allParsedRows.length === 0) return;
    try {
      setImporting(true);
      const res = await api.importCASActivities(allParsedRows);
      setImportResult(res);
      broadcastRefresh();
      loadCAS();
    } catch (err: any) {
      console.error('Import failed:', err);
      alert('Failed to import activities: ' + (err.message || 'Unknown error'));
    } finally {
      setImporting(false);
    }
  };

  const handleExportCSV = async () => {
    try {
      setExporting(true);
      // Fetch full set of activities matching current filters up to 10,000 items
      const res = await api.getCASActivities({
        projectId: selectedProjectId !== 'All' ? selectedProjectId : undefined,
        discipline: discipline !== 'All' ? discipline : undefined,
        atpCode: atpCode !== 'All' ? atpCode : undefined,
        search: search.trim() || undefined,
        limit: 10000,
        offset: 0,
      });

      const exportList = res.items.length > 0 ? res.items : items;
      if (exportList.length === 0) {
        alert('No CAS activities available to export.');
        return;
      }

      const headers = 'Activity Number,Equipment Tag,Equipment Name,Description,Discipline,System,Building,Phase,Start Date,Finish Date,Status,Project ID\n';
      const rows = exportList
        .map(
          (it) =>
            `"${it.activityNumber || ''}","${it.equipmentTag}","${(it.equipmentName || it.equipmentTag).replace(/"/g, '""')}","${(it.description || '').replace(/"/g, '""')}","${it.discipline}","${(it.system || '').replace(/"/g, '""')}","${(it.buildingName || '').replace(/"/g, '""')}","${it.atpCode}","${it.plannedStartDate || ''}","${it.plannedFinishDate || ''}","${it.status || 'Planned'}","${it.projectId || ''}"`
        )
        .join('\n');

      const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const projLabel = currentProject ? currentProject.code : 'All_Projects';
      link.download = `MEP_CAS_Master_Schedule_${projLabel}_${new Date().toISOString().split('T')[0]}.csv`;
      link.click();
    } catch (err: any) {
      console.error('Export failed:', err);
      alert('Failed to export schedule: ' + (err.message || 'Unknown error'));
    } finally {
      setExporting(false);
    }
  };

  const handleJumpToPage = () => {
    const p = parseInt(goToPageInput, 10);
    const maxPages = Math.ceil(total / pageSize);
    if (!isNaN(p) && p >= 1 && p <= maxPages) {
      setPage(p - 1);
      setGoToPageInput('');
    }
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="space-y-4 pb-16">
      {/* Header & Metrics */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase">Baseline Master Schedule</span>
              <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-800/40">
                {total.toLocaleString()} Activities
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                Project: {selectedProjectId === 'All' ? 'All Projects' : currentProject?.name || 'KAFD'}
              </span>
            </div>
            <h2 className="text-lg font-bold text-white tracking-tight sm:text-xl">
              Commissioning Activity Schedule (CAS)
            </h2>
            <p className="text-xs text-slate-400">
              Contractual baseline activities (CAS#1...) mapped to equipment dictionary and ATP phases with auto-sync.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user?.role === 'admin' && (
              <button
                id="add-cas-activity-btn"
                onClick={handleOpenCreateModal}
                className="flex items-center space-x-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-emerald-600/20 hover:bg-emerald-500 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add CAS Activity</span>
              </button>
            )}

            <button
              onClick={handleExportCSV}
              disabled={exporting}
              className="flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
            >
              <Download className={`h-3.5 w-3.5 ${exporting ? 'animate-bounce text-cyan-400' : ''}`} />
              <span>{exporting ? 'Exporting All...' : 'Export CSV'}</span>
            </button>

            {user?.role === 'admin' && (
              <button
                id="import-excel-cas-btn"
                onClick={() => {
                  setShowImportModal(true);
                  setImportResult(null);
                  setImportPreview([]);
                }}
                className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Excel / CSV Import</span>
              </button>
            )}
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search by Activity # (CAS#...), Tag, or Description..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <select
              value={discipline}
              onChange={(e) => {
                setDiscipline(e.target.value);
                setPage(0);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="All">All Disciplines</option>
              <option value="Mechanical">Mechanical</option>
              <option value="Electrical">Electrical</option>
              <option value="Plumbing">Plumbing</option>
              <option value="Fire Fighting">Fire Fighting</option>
              <option value="ICT">ICT</option>
              <option value="ELV">ELV</option>
              <option value="BMS">BMS</option>
            </select>
          </div>

          <div>
            <select
              value={atpCode}
              onChange={(e) => {
                setAtpCode(e.target.value);
                setPage(0);
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="All">All ATP Phases</option>
              <option value="ATP-01">ATP-01 (IAT)</option>
              <option value="ATP-02">ATP-02 (Pre-Cx)</option>
              <option value="ATP-03">ATP-03 (Cx / TAB)</option>
              <option value="ATP-04">ATP-04 (Interface)</option>
              <option value="ATP-05">ATP-05 (C&amp;E / IST)</option>
            </select>
          </div>
        </div>
      </div>

      {/* CAS Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 shadow-sm">
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            No commissioning activities match the current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 font-mono text-[11px] uppercase text-slate-400">
                  <th className="px-4 py-3 font-semibold">Activity #</th>
                  <th className="px-4 py-3 font-semibold">Equipment Tag</th>
                  <th className="px-4 py-3 font-semibold">Description</th>
                  <th className="px-4 py-3 font-semibold">Discipline</th>
                  <th className="px-4 py-3 font-semibold">Phase / ATP</th>
                  <th className="px-4 py-3 font-semibold">Planned Dates</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {user?.role === 'admin' && <th className="px-4 py-3 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {items.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-cyan-300 whitespace-nowrap">
                      {row.activityNumber}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-white whitespace-nowrap">
                      {row.equipmentTag}
                    </td>
                    <td className="px-4 py-3 text-slate-200 max-w-xs truncate">{row.description}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                          row.discipline === 'Mechanical'
                            ? 'bg-blue-950 text-blue-300'
                            : row.discipline === 'Electrical'
                            ? 'bg-amber-950 text-amber-300'
                            : 'bg-emerald-950 text-emerald-300'
                        }`}
                      >
                        {row.discipline}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-200">
                        {row.atpCode} {row.atpSubType ? `• ${row.atpSubType}` : ''}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {row.plannedStartDate} → {row.plannedFinishDate}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                          row.status === 'Approved Pass'
                            ? 'bg-emerald-950 text-emerald-400'
                            : row.status === 'In Progress'
                            ? 'bg-cyan-950 text-cyan-400'
                            : row.status === 'Assigned'
                            ? 'bg-blue-950 text-blue-400'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {row.status}
                      </span>
                    </td>
                    {user?.role === 'admin' && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end space-x-1">
                          <button
                            onClick={() => handleOpenEditModal(row)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-400 transition-colors"
                            title="Edit CAS Activity"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => setDeleteConfirmItem(row)}
                            className="rounded p-1 text-slate-400 hover:bg-red-950/40 hover:text-red-400 transition-colors"
                            title="Delete CAS Activity"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Bar */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/60 px-4 py-3 text-xs text-slate-400">
          <div>
            Showing <strong className="text-white">{page * pageSize + 1}</strong> to{' '}
            <strong className="text-white">{Math.min((page + 1) * pageSize, total)}</strong> of{' '}
            <strong className="text-white">{total.toLocaleString()}</strong> activities
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="flex items-center space-x-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous</span>
            </button>
            <span className="font-mono text-slate-300">
              Page {page + 1} / {totalPages || 1}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="flex items-center space-x-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>

            {/* Direct Page Number Input */}
            <div className="flex items-center space-x-1.5 pl-3 border-l border-slate-800">
              <span className="text-[11px] text-slate-400">Go to page:</span>
              <input
                type="number"
                min={1}
                max={totalPages || 1}
                value={goToPageInput}
                onChange={(e) => setGoToPageInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleJumpToPage();
                  }
                }}
                placeholder={String(page + 1)}
                className="w-14 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-center font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleJumpToPage}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-slate-700 hover:text-white transition-colors"
              >
                Go
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Manual Add / Edit Modal */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center space-x-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-400">
                  {modalMode === 'create' ? <Plus className="h-4 w-4" /> : <Edit2 className="h-4 w-4" />}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {modalMode === 'create' ? 'Add Commissioning Activity (CAS)' : `Edit ${editingItem?.activityNumber}`}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Changes will automatically reflect in the Equipment Dictionary.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalMode(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal}>
              <div className="max-h-[75vh] overflow-y-auto p-6 space-y-4">
                {formError && (
                  <div className="flex items-center space-x-2 rounded-lg bg-red-950/50 border border-red-800 p-3 text-xs text-red-300">
                    <AlertCircle className="h-4 w-4 flex-shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Equipment Tag <span className="text-red-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. AHU-001, TR-001"
                      value={formData.equipmentTag}
                      onChange={(e) => setFormData({ ...formData, equipmentTag: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Equipment Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Air Handling Unit #001"
                      value={formData.equipmentName}
                      onChange={(e) => setFormData({ ...formData, equipmentName: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Discipline</label>
                    <select
                      value={formData.discipline}
                      onChange={(e) => setFormData({ ...formData, discipline: e.target.value as DisciplineType })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    >
                      <option value="Mechanical">Mechanical</option>
                      <option value="Electrical">Electrical</option>
                      <option value="Plumbing">Plumbing</option>
                      <option value="Fire Fighting">Fire Fighting</option>
                      <option value="ICT">ICT</option>
                      <option value="ELV">ELV</option>
                      <option value="BMS">BMS</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">System</label>
                    <input
                      type="text"
                      placeholder="e.g. HVAC, Emergency Power"
                      value={formData.system}
                      onChange={(e) => setFormData({ ...formData, system: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">ATP Phase</label>
                    <select
                      value={formData.atpCode}
                      onChange={(e) => setFormData({ ...formData, atpCode: e.target.value as ATPCode })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white focus:border-cyan-500 focus:outline-none"
                    >
                      <option value="ATP-01">ATP-01: Installation Acceptance (IAT)</option>
                      <option value="ATP-02">ATP-02: Pre-Commissioning (Pre-Cx)</option>
                      <option value="ATP-03">ATP-03: Commissioning &amp; TAB</option>
                      <option value="ATP-04">ATP-04: Interface Testing</option>
                      <option value="ATP-05">ATP-05: Cause &amp; Effect / IST</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Building / Location</label>
                    <input
                      type="text"
                      placeholder="e.g. KAFD Building, Zone 1"
                      value={formData.buildingName}
                      onChange={(e) => setFormData({ ...formData, buildingName: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Activity Description <span className="text-red-400">*</span>
                  </label>
                  <textarea
                    required
                    rows={2}
                    placeholder="Describe testing scope, test protocol references, or requirements..."
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Planned Start Date</label>
                    <input
                      type="date"
                      value={formData.plannedStartDate}
                      onChange={(e) => setFormData({ ...formData, plannedStartDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Planned Finish Date</label>
                    <input
                      type="date"
                      value={formData.plannedFinishDate}
                      onChange={(e) => setFormData({ ...formData, plannedFinishDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end space-x-3 border-t border-slate-800 px-6 py-4 bg-slate-950/60">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex items-center space-x-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-cyan-500/25 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{submitting ? 'Saving...' : modalMode === 'create' ? 'Add CAS Activity' : 'Update Activity'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-red-900/60 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center space-x-3 text-red-400">
              <AlertCircle className="h-6 w-6 flex-shrink-0" />
              <h3 className="text-sm font-bold text-white">Delete CAS Activity?</h3>
            </div>
            <p className="mt-3 text-xs text-slate-300">
              Are you sure you want to delete <strong className="text-cyan-300 font-mono">{deleteConfirmItem.activityNumber}</strong> ({deleteConfirmItem.equipmentTag})?
            </p>
            <p className="mt-2 text-[11px] text-slate-400">
              Note: If no other CAS activities remain for this equipment tag, the equipment will also be automatically removed from the Equipment Dictionary.
            </p>
            <div className="mt-6 flex items-center justify-end space-x-3">
              <button
                type="button"
                onClick={() => setDeleteConfirmItem(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel / CSV Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center space-x-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-400">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Import CAS Master Schedule</h3>
                  <p className="text-[11px] text-slate-400">Upload CSV or Excel file containing baseline activities.</p>
                </div>
              </div>
              <button
                onClick={() => setShowImportModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[70vh] overflow-y-auto p-6 space-y-4">
              {/* Drop Area */}
              <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-slate-950/60 p-6 text-center">
                <Upload className="h-8 w-8 text-cyan-400 mb-2" />
                <p className="text-xs font-semibold text-slate-200">Drag &amp; drop CSV/Excel here, or browse</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Supports columns: Activity Number, Description, Discipline, Equipment Tag, Phase, Start Date, Finish Date
                </p>
                <label className="mt-3 cursor-pointer rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-cyan-400 hover:bg-slate-700 border border-slate-700">
                  <span>Browse File</span>
                  <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileChange} className="hidden" />
                </label>
                {importFile && (
                  <p className="mt-2 text-xs text-slate-300 font-mono font-medium">{importFile.name}</p>
                )}
              </div>

              {/* Import Result Feedback */}
              {importResult && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-300">
                  <div className="flex items-center space-x-2 font-bold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span>Import Completed Successfully</span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-300">
                    Added: <strong className="text-emerald-400">{importResult.addedCount}</strong> activities • Duplicate
                    Skipped: <strong className="text-amber-400">{importResult.duplicateCount}</strong>
                  </div>
                </div>
              )}

              {/* Preview Table */}
              {importPreview.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                      Previewing first {importPreview.length} of {allParsedRows.length} Parsed Activities
                    </h4>
                    <span className="rounded bg-cyan-950 px-2 py-0.5 text-[10px] font-mono text-cyan-300 border border-cyan-800/40">
                      Total Ready: {allParsedRows.length}
                    </span>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                    <table className="w-full text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-slate-800 font-mono text-slate-400">
                          <th className="pb-1 font-semibold">Activity #</th>
                          <th className="pb-1 font-semibold">Tag</th>
                          <th className="pb-1 font-semibold">Discipline</th>
                          <th className="pb-1 font-semibold">Phase</th>
                          <th className="pb-1 font-semibold">Planned Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/40 text-slate-300">
                        {importPreview.map((r, i) => (
                          <tr key={i}>
                            <td className="py-1 font-mono text-cyan-300">{r.activityNumber}</td>
                            <td className="py-1 font-mono text-white">{r.equipmentTag}</td>
                            <td className="py-1">{r.discipline}</td>
                            <td className="py-1 font-mono">{r.atpCode}</td>
                            <td className="py-1 font-mono text-slate-400">{r.plannedStartDate}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end space-x-3 border-t border-slate-800 px-6 py-4 bg-slate-950/60">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="button"
                id="confirm-cas-import-btn"
                onClick={handleConfirmImport}
                disabled={importing || allParsedRows.length === 0}
                className="flex items-center space-x-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-cyan-500/25 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{importing ? 'Importing Activities...' : `Confirm Import (${allParsedRows.length} Activities)`}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
