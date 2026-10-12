import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit2,
  FileCheck,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  ListPlus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { ATPCode, CASActivity, Discipline, DisciplineType } from '../types';
import * as XLSX from 'xlsx';

const parseCASNumber = (actNum?: string): number => {
  if (!actNum) return 999999;
  const match = actNum.match(/\d+/);
  return match ? parseInt(match[0], 10) : 999999;
};

export const CASManager: React.FC = () => {
  const { user, broadcastRefresh, triggerRefresh, selectedProjectId, projects } = useAuth();
  const { casActivities: liveCAS, tasks: liveTasks, equipment: liveEquipment, realtimeConnected } = useRealtime();
  const [items, setItems] = useState<CASActivity[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const pageSize = 25;

  // View Mode: 'table' or 'gap-analysis'
  const [activeViewMode, setActiveViewMode] = useState<'table' | 'gap-analysis'>('table');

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
    buildingName: 'Main Building',
    atpCode: 'ATP-02',
    atpSubType: '',
    description: '',
    plannedStartDate: new Date().toISOString().split('T')[0],
    plannedFinishDate: new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
    projectId: selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || ''),
  });

  // Delete Confirmation State
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<CASActivity | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Coverage Gap Selection & Dismissal State
  const [selectedGapKeys, setSelectedGapKeys] = useState<Set<string>>(new Set());
  const [dismissedGapKeys, setDismissedGapKeys] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('mep_dismissed_gap_keys');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [gapActionSuccess, setGapActionSuccess] = useState<string | null>(null);

  const saveDismissedGapKeys = (newSet: Set<string>) => {
    setDismissedGapKeys(newSet);
    try {
      localStorage.setItem('mep_dismissed_gap_keys', JSON.stringify(Array.from(newSet)));
    } catch {
      // non-fatal
    }
  };

  // Import Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [allParsedRows, setAllParsedRows] = useState<any[]>([]);
  const [importPreview, setImportPreview] = useState<any[]>([]);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [importResult, setImportResult] = useState<{ addedCount: number; duplicateCount: number } | null>(null);
  const [goToPageInput, setGoToPageInput] = useState('');

  // CAS Table Selection & Batch Actions
  const [selectedTableIds, setSelectedTableIds] = useState<Set<string>>(new Set());
  const [isBatchDeleting, setIsBatchDeleting] = useState<boolean>(false);
  const [showBatchDeleteConfirm, setShowBatchDeleteConfirm] = useState<boolean>(false);
  const [showClearProjectModal, setShowClearProjectModal] = useState<boolean>(false);
  const [clearingProjectCAS, setClearingProjectCAS] = useState<boolean>(false);
  const [replaceExistingOnImport, setReplaceExistingOnImport] = useState<boolean>(false);
  const [casActionNotice, setCasActionNotice] = useState<string | null>(null);

  // Master CAS Sheet Manager Modal State
  const [showSheetManagerModal, setShowSheetManagerModal] = useState<boolean>(false);
  const [sheetManagerTab, setSheetManagerTab] = useState<'replace' | 'remove' | 'edit' | 'add'>('replace');

  // Sheet Manager - Replace Sub-state
  const [replaceScope, setReplaceScope] = useState<'all' | 'selected' | 'discipline' | 'phase' | 'append'>('all');
  const [replaceDiscipline, setReplaceDiscipline] = useState<string>('Mechanical');
  const [replacePhase, setReplacePhase] = useState<string>('ATP-02');
  const [replaceExecuting, setReplaceExecuting] = useState<boolean>(false);

  // Sheet Manager - Delete Sub-state
  const [deleteScope, setDeleteScope] = useState<'all' | 'selected' | 'discipline' | 'phase'>('all');
  const [deleteTargetDiscipline, setDeleteTargetDiscipline] = useState<string>('Mechanical');
  const [deleteTargetPhase, setDeleteTargetPhase] = useState<string>('ATP-02');
  const [deleteExecuting, setDeleteExecuting] = useState<boolean>(false);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState<boolean>(false);

  // Sheet Manager - Bulk Edit Sub-state
  const [bulkEditScope, setBulkEditScope] = useState<'selected' | 'all'>('selected');
  const [bulkDiscipline, setBulkDiscipline] = useState<string>('no_change');
  const [bulkAtpCode, setBulkAtpCode] = useState<string>('no_change');
  const [bulkStartDate, setBulkStartDate] = useState<string>('');
  const [bulkFinishDate, setBulkFinishDate] = useState<string>('');
  const [bulkBuilding, setBulkBuilding] = useState<string>('');
  const [bulkSystem, setBulkSystem] = useState<string>('');
  const [bulkEditExecuting, setBulkEditExecuting] = useState<boolean>(false);

  const currentProject = projects.find((p) => p.id === selectedProjectId);

  const toggleSelectTableRow = (id: string) => {
    setSelectedTableIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllCurrentPage = () => {
    setSelectedTableIds((prev) => {
      const next = new Set(prev);
      const allSelected = items.length > 0 && items.every((i) => next.has(i.id));
      if (allSelected) {
        items.forEach((i) => next.delete(i.id));
      } else {
        items.forEach((i) => next.add(i.id));
      }
      return next;
    });
  };

  const selectAllMatchingInProject = () => {
    if (!liveCAS) return;
    const targetProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
    let matched = liveCAS.filter((c) => !targetProjId || c.projectId === targetProjId);
    if (discipline !== 'All') {
      matched = matched.filter((c) => {
        if (discipline === 'ICT') return c.discipline === 'ICT' || (c.discipline as any) === 'ICT & Life Safety' || (c.discipline as any) === 'ELV';
        return c.discipline === discipline;
      });
    }
    if (atpCode !== 'All') {
      matched = matched.filter((c) => c.atpCode === atpCode);
    }
    if (search.trim()) {
      const s = search.toLowerCase();
      matched = matched.filter((c) =>
        (c.equipmentTag || '').toLowerCase().includes(s) ||
        (c.equipmentName || '').toLowerCase().includes(s) ||
        (c.description || '').toLowerCase().includes(s) ||
        (c.activityNumber || '').toLowerCase().includes(s)
      );
    }
    setSelectedTableIds(new Set(matched.map((c) => c.id)));
  };

  const handleBatchDeleteSelected = async () => {
    if (selectedTableIds.size === 0) return;
    try {
      setIsBatchDeleting(true);
      const res = await api.batchDeleteCASActivities({ ids: Array.from(selectedTableIds) });
      setSelectedTableIds(new Set());
      setShowBatchDeleteConfirm(false);
      setCasActionNotice(res.message || `Deleted activities successfully.`);
      setTimeout(() => setCasActionNotice(null), 4000);
      broadcastRefresh();
      await loadCAS();
    } catch (err: any) {
      alert('Failed to delete selected CAS activities: ' + (err.message || 'Unknown error'));
    } finally {
      setIsBatchDeleting(false);
    }
  };

  const handleWipeProjectCAS = async () => {
    const targetProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
    if (!targetProjId) {
      alert('No project selected to clear.');
      return;
    }
    try {
      setClearingProjectCAS(true);
      const res = await api.batchDeleteCASActivities({ projectId: targetProjId, deleteAllForProject: true });
      setShowClearProjectModal(false);
      setSelectedTableIds(new Set());
      setCasActionNotice(`Successfully cleared all CAS activities for ${currentProject?.name || 'project'}. You can now upload your new CAS sheet.`);
      setTimeout(() => setCasActionNotice(null), 5000);
      broadcastRefresh();
      await loadCAS();
    } catch (err: any) {
      alert('Failed to clear CAS schedule: ' + (err.message || 'Unknown error'));
    } finally {
      setClearingProjectCAS(false);
    }
  };

  // Master Sheet Manager Handlers
  const handleExecuteSheetReplacement = async () => {
    if (allParsedRows.length === 0) {
      alert('Please select and upload a valid CSV or Excel CAS sheet first.');
      return;
    }
    const targetProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
    if (!targetProjId) {
      alert('Please select a project first.');
      return;
    }

    try {
      setReplaceExecuting(true);
      let wipeSummary = '';

      if (replaceScope === 'all') {
        const res = await api.importCASActivities(allParsedRows, targetProjId, true);
        wipeSummary = `Cleanly replaced entire CAS schedule for ${currentProject?.name || 'project'}. Added ${res.addedCount} activities.`;
      } else if (replaceScope === 'selected') {
        if (selectedTableIds.size === 0) {
          alert('You chose "Replace Selected", but no activities are currently selected in the table. Please select items first.');
          setReplaceExecuting(false);
          return;
        }
        await api.batchDeleteCASActivities({ ids: Array.from(selectedTableIds) });
        const res = await api.importCASActivities(allParsedRows, targetProjId, false);
        wipeSummary = `Deleted ${selectedTableIds.size} selected activities and imported ${res.addedCount} new activities.`;
        setSelectedTableIds(new Set());
      } else if (replaceScope === 'discipline') {
        await api.batchDeleteCASActivities({ projectId: targetProjId, deleteAllForProject: true, discipline: replaceDiscipline });
        const res = await api.importCASActivities(allParsedRows, targetProjId, false);
        wipeSummary = `Replaced ${replaceDiscipline} activities. Added ${res.addedCount} activities from new sheet.`;
      } else if (replaceScope === 'phase') {
        await api.batchDeleteCASActivities({ projectId: targetProjId, deleteAllForProject: true, atpCode: replacePhase });
        const res = await api.importCASActivities(allParsedRows, targetProjId, false);
        wipeSummary = `Replaced ${replacePhase} activities. Added ${res.addedCount} activities from new sheet.`;
      } else if (replaceScope === 'append') {
        const res = await api.importCASActivities(allParsedRows, targetProjId, false);
        wipeSummary = `Appended ${res.addedCount} new activities (${res.duplicateCount} duplicates skipped).`;
      }

      setCasActionNotice(wipeSummary);
      setTimeout(() => setCasActionNotice(null), 5000);
      setShowSheetManagerModal(false);
      setImportFile(null);
      setAllParsedRows([]);
      setImportPreview([]);
      broadcastRefresh();
      await loadCAS();
    } catch (err: any) {
      alert('Replacement failed: ' + (err.message || 'Unknown error'));
    } finally {
      setReplaceExecuting(false);
    }
  };

  const handleExecuteSheetDelete = async () => {
    const targetProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
    if (!targetProjId) {
      alert('Please select a project first.');
      return;
    }

    try {
      setDeleteExecuting(true);
      let resMessage = '';

      if (deleteScope === 'all') {
        const res = await api.batchDeleteCASActivities({ projectId: targetProjId, deleteAllForProject: true });
        resMessage = `Successfully wiped all CAS activities for ${currentProject?.name || 'project'}.`;
        setSelectedTableIds(new Set());
      } else if (deleteScope === 'selected') {
        if (selectedTableIds.size === 0) {
          alert('No activities currently selected. Please check items in the table below to delete.');
          setDeleteExecuting(false);
          return;
        }
        const res = await api.batchDeleteCASActivities({ ids: Array.from(selectedTableIds) });
        resMessage = `Deleted ${selectedTableIds.size} selected activities.`;
        setSelectedTableIds(new Set());
      } else if (deleteScope === 'discipline') {
        const res = await api.batchDeleteCASActivities({ projectId: targetProjId, deleteAllForProject: true, discipline: deleteTargetDiscipline });
        resMessage = `Deleted all ${deleteTargetDiscipline} activities (${res.deletedCount || 0}).`;
      } else if (deleteScope === 'phase') {
        const res = await api.batchDeleteCASActivities({ projectId: targetProjId, deleteAllForProject: true, atpCode: deleteTargetPhase });
        resMessage = `Deleted all ${deleteTargetPhase} activities (${res.deletedCount || 0}).`;
      }

      setCasActionNotice(resMessage);
      setTimeout(() => setCasActionNotice(null), 5000);
      setShowSheetManagerModal(false);
      setDeleteConfirmChecked(false);
      broadcastRefresh();
      await loadCAS();
    } catch (err: any) {
      alert('Failed to delete activities: ' + (err.message || 'Unknown error'));
    } finally {
      setDeleteExecuting(false);
    }
  };

  const handleExecuteBulkEdit = async () => {
    const targetProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
    let targetIds: string[] = [];

    if (bulkEditScope === 'selected') {
      if (selectedTableIds.size === 0) {
        alert('No activities currently selected. Please select items or change scope to "All in project".');
        return;
      }
      targetIds = Array.from(selectedTableIds);
    } else {
      if (!liveCAS) return;
      const matched = liveCAS.filter((c) => !targetProjId || c.projectId === targetProjId);
      targetIds = matched.map((c) => c.id);
    }

    if (targetIds.length === 0) {
      alert('No target activities found to update.');
      return;
    }

    const updates: any = {};
    if (bulkDiscipline !== 'no_change') updates.discipline = bulkDiscipline;
    if (bulkAtpCode !== 'no_change') updates.atpCode = bulkAtpCode;
    if (bulkStartDate.trim()) updates.plannedStartDate = bulkStartDate.trim();
    if (bulkFinishDate.trim()) updates.plannedFinishDate = bulkFinishDate.trim();
    if (bulkBuilding.trim()) updates.buildingName = bulkBuilding.trim();
    if (bulkSystem.trim()) updates.system = bulkSystem.trim();

    if (Object.keys(updates).length === 0) {
      alert('Please specify at least one field to update.');
      return;
    }

    try {
      setBulkEditExecuting(true);
      const res = await api.batchUpdateCASActivities({ ids: targetIds, updates });
      setCasActionNotice(res.message || `Updated ${res.updatedCount || targetIds.length} activities.`);
      setTimeout(() => setCasActionNotice(null), 5000);
      setShowSheetManagerModal(false);
      broadcastRefresh();
      await loadCAS();
    } catch (err: any) {
      alert('Failed to update activities: ' + (err.message || 'Unknown error'));
    } finally {
      setBulkEditExecuting(false);
    }
  };

  // Real-time synchronization when liveCAS updates
  useEffect(() => {
    if (liveCAS) {
      let filtered = selectedProjectId && selectedProjectId !== 'All'
        ? liveCAS.filter((c) => c.projectId === selectedProjectId)
        : liveCAS;

      if (discipline !== 'All') {
        filtered = filtered.filter((c) => {
          if (discipline === 'ICT') {
            return c.discipline === 'ICT' || (c.discipline as any) === 'ICT & Life Safety' || (c.discipline as any) === 'ELV';
          }
          return c.discipline === discipline;
        });
      }

      if (atpCode !== 'All') {
        filtered = filtered.filter((c) => c.atpCode === atpCode);
      }

      if (search.trim()) {
        const s = search.toLowerCase();
        filtered = filtered.filter(
          (c) =>
            (c.equipmentTag || '').toLowerCase().includes(s) ||
            (c.equipmentName || '').toLowerCase().includes(s) ||
            (c.description || '').toLowerCase().includes(s) ||
            (c.activityNumber || '').toLowerCase().includes(s)
        );
      }

      // Strict numerical serial sorting for CAS Master Schedule
      filtered.sort((a, b) => {
        const numA = parseCASNumber(a.activityNumber);
        const numB = parseCASNumber(b.activityNumber);
        if (numA !== numB) return numA - numB;
        return (a.activityNumber || '').localeCompare(b.activityNumber || '');
      });

      setTotal(filtered.length);
      setItems(filtered.slice(page * pageSize, (page + 1) * pageSize));
      setLoading(false);
    }
  }, [liveCAS, selectedProjectId, discipline, atpCode, search, page, pageSize]);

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

  const handleOpenCreateModal = (prefill?: Partial<typeof formData>) => {
    setFormData({
      equipmentTag: prefill?.equipmentTag || '',
      equipmentName: prefill?.equipmentName || '',
      discipline: prefill?.discipline || 'Mechanical',
      system: prefill?.system || 'HVAC Air Handling',
      buildingName: prefill?.buildingName || 'Main Building',
      atpCode: prefill?.atpCode || 'ATP-02',
      atpSubType: prefill?.atpSubType || '',
      description: prefill?.description || '',
      plannedStartDate: prefill?.plannedStartDate || new Date().toISOString().split('T')[0],
      plannedFinishDate: prefill?.plannedFinishDate || new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
      projectId: selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || ''),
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
      buildingName: item.buildingName || 'Main Building',
      atpCode: item.atpCode,
      atpSubType: item.atpSubType || '',
      description: item.description || '',
      plannedStartDate: item.plannedStartDate || item.plannedDate || '',
      plannedFinishDate: item.plannedFinishDate || item.plannedDate || '',
      projectId: item.projectId || (selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '')),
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

      const targetProject = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (formData.projectId || projects[0]?.id || '');

      if (modalMode === 'create') {
        await api.createCASActivity({
          ...formData,
          equipmentTag: formData.equipmentTag.trim().toUpperCase(),
          projectId: targetProject,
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

  // Universal Excel (.xlsx, .xls) and CSV Parser using SheetJS
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFile(file);
    setImportResult(null);
    setFormError(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array', cellDates: true });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rawRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1, defval: '' });

        if (!rawRows || rawRows.length < 2) {
          setFormError('The selected spreadsheet contains no data rows.');
          return;
        }

        // Helper: Date format converter
        const formatCellDate = (val: any): string => {
          if (!val) return '';
          if (val instanceof Date) {
            return isNaN(val.getTime()) ? '' : val.toISOString().split('T')[0];
          }
          if (typeof val === 'number') {
            const jsDate = new Date(Math.round((val - 25569) * 86400 * 1000));
            return isNaN(jsDate.getTime()) ? '' : jsDate.toISOString().split('T')[0];
          }
          const str = String(val).trim();
          const parsed = new Date(str);
          return isNaN(parsed.getTime()) ? str : parsed.toISOString().split('T')[0];
        };

        // Scan first 10 rows to locate header row
        let headerIndex = -1;
        for (let r = 0; r < Math.min(rawRows.length, 10); r++) {
          const rowStr = rawRows[r].map((c) => String(c).trim().toLowerCase()).join(' ');
          if (
            rowStr.includes('tag') ||
            rowStr.includes('equip') ||
            rowStr.includes('activity') ||
            rowStr.includes('atp') ||
            rowStr.includes('phase') ||
            rowStr.includes('disc')
          ) {
            headerIndex = r;
            break;
          }
        }
        if (headerIndex === -1) headerIndex = 0;

        const headerRow = rawRows[headerIndex].map((c) => String(c).trim());
        const colMap: Record<string, number> = {};

        headerRow.forEach((col, idx) => {
          const lower = col.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (
            lower.includes('activityno') ||
            lower.includes('activitynum') ||
            lower.includes('casno') ||
            lower.includes('casnum') ||
            lower === 'activity' ||
            lower === 'cas'
          ) {
            colMap['activityNumber'] = idx;
          } else if (
            lower.includes('equipmenttag') ||
            lower.includes('eqtag') ||
            lower === 'tag' ||
            lower === 'equipment' ||
            lower === 'assetid'
          ) {
            colMap['equipmentTag'] = idx;
          } else if (
            lower.includes('equipmentname') ||
            lower.includes('eqname') ||
            lower.includes('assetname') ||
            lower === 'itemname' ||
            lower === 'equipmentdescription'
          ) {
            colMap['equipmentName'] = idx;
          } else if (lower.includes('desc') || lower.includes('scope')) {
            colMap['description'] = idx;
          } else if (lower.includes('disc') || lower.includes('trade')) {
            colMap['discipline'] = idx;
          } else if (lower.includes('subsystem') || lower.includes('system') || lower.includes('service')) {
            colMap['system'] = idx;
          } else if (
            lower.includes('building') ||
            lower.includes('location') ||
            lower.includes('area') ||
            lower.includes('zone')
          ) {
            colMap['buildingName'] = idx;
          } else if (
            lower.includes('atpcode') ||
            lower.includes('phase') ||
            lower.includes('atp') ||
            lower.includes('stage')
          ) {
            colMap['atpCode'] = idx;
          } else if (lower.includes('subtype') || lower.includes('type') || lower.includes('cxtab')) {
            colMap['atpSubType'] = idx;
          } else if (lower.includes('start') || lower.includes('plannedstart')) {
            colMap['plannedStartDate'] = idx;
          } else if (lower.includes('finish') || lower.includes('end') || lower.includes('plannedfinish')) {
            colMap['plannedFinishDate'] = idx;
          } else if (lower.includes('proj') || lower.includes('projectid')) {
            colMap['projectId'] = idx;
          }
        });

        const parsedRows: any[] = [];
        const targetProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');

        for (let i = headerIndex + 1; i < rawRows.length; i++) {
          const row = rawRows[i];
          if (!row || row.length === 0 || !row.some((cell) => String(cell).trim().length > 0)) continue;

          let eqTag = colMap['equipmentTag'] !== undefined ? String(row[colMap['equipmentTag']]).trim() : '';
          if (!eqTag && row[1]) eqTag = String(row[1]).trim();
          if (!eqTag) continue;

          let actNum = colMap['activityNumber'] !== undefined ? String(row[colMap['activityNumber']]).trim() : '';
          if (!actNum) actNum = `CAS#${1000 + i}`;

          let eqName = colMap['equipmentName'] !== undefined ? String(row[colMap['equipmentName']]).trim() : '';
          if (!eqName) eqName = eqTag;

          let desc = colMap['description'] !== undefined ? String(row[colMap['description']]).trim() : '';
          if (!desc) desc = `${eqTag} Commissioning Activity`;

          let disc = colMap['discipline'] !== undefined ? String(row[colMap['discipline']]).trim() : '';
          if (/mech|hvac|plumb|drain|pipe/i.test(disc)) disc = 'Mechanical';
          else if (/elec|power|switch|light|trans/i.test(disc)) disc = 'Electrical';
          else if (/ict|life|safety|fire|fa|elv|bms|telecom|network|cctv|sec/i.test(disc)) disc = 'ICT';
          else disc = 'Mechanical';

          let sys = colMap['system'] !== undefined ? String(row[colMap['system']]).trim() : '';
          if (!sys) sys = disc === 'Electrical' ? 'Electrical Distribution' : disc === 'ICT' ? 'Building Management System' : 'HVAC Distribution';

          let bld = colMap['buildingName'] !== undefined ? String(row[colMap['buildingName']]).trim() : '';
          if (!bld) bld = 'Main Building';

          let atpRaw = colMap['atpCode'] !== undefined ? String(row[colMap['atpCode']]).trim() : '';
          let atpCode: ATPCode = 'ATP-02';
          if (/01|iat|install/i.test(atpRaw)) atpCode = 'ATP-01';
          else if (/02|pre-?cx|static/i.test(atpRaw)) atpCode = 'ATP-02';
          else if (/03|func|tab|cx/i.test(atpRaw)) atpCode = 'ATP-03';
          else if (/04|inter|system/i.test(atpRaw)) atpCode = 'ATP-04';
          else if (/05|ist|cause/i.test(atpRaw)) atpCode = 'ATP-05';

          let subType = colMap['atpSubType'] !== undefined ? String(row[colMap['atpSubType']]).trim() : '';
          // Smart subtype detection for Cx / TAB (specifically for ATP-03 / ATS)
          if (!subType) {
            const combined = `${atpRaw} ${desc} ${actNum}`.toUpperCase();
            if (combined.includes('TAB') || combined.includes('BALANCING') || combined.includes('ADJUSTING')) {
              subType = 'TAB';
            } else if (combined.includes('CX') || combined.includes('FUNCTIONAL')) {
              subType = 'Cx';
            }
          }

          let start = colMap['plannedStartDate'] !== undefined ? formatCellDate(row[colMap['plannedStartDate']]) : '';
          if (!start) start = new Date().toISOString().split('T')[0];

          let finish = colMap['plannedFinishDate'] !== undefined ? formatCellDate(row[colMap['plannedFinishDate']]) : '';
          if (!finish) finish = new Date(Date.now() + 86400000 * 5).toISOString().split('T')[0];

          parsedRows.push({
            activityNumber: actNum,
            equipmentTag: eqTag.toUpperCase(),
            equipmentName: eqName,
            description: desc,
            discipline: disc as any,
            system: sys,
            buildingName: bld,
            atpCode,
            atpSubType: subType || null,
            plannedStartDate: start,
            plannedFinishDate: finish,
            projectId: targetProjId,
          });
        }

        setAllParsedRows(parsedRows);
        setImportPreview(parsedRows.slice(0, 15));
      } catch (parseErr: any) {
        console.error('Failed to parse file:', parseErr);
        setFormError('Failed to parse Excel/CSV spreadsheet: ' + (parseErr.message || 'Unknown parsing error'));
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleConfirmImport = async () => {
    if (allParsedRows.length === 0) return;
    try {
      setImporting(true);
      const targetProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
      const res = await api.importCASActivities(allParsedRows, targetProjId, replaceExistingOnImport);
      setImportResult(res);
      broadcastRefresh();
      await loadCAS();
    } catch (err: any) {
      console.error('Import failed:', err);
      setFormError('Failed to import activities: ' + (err.message || 'Unknown error'));
    } finally {
      setImporting(false);
    }
  };

  // Real-time Enriched CSV Export incorporating live task status & execution results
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
        setFormError('No CAS activities available to export.');
        return;
      }

      // Map with real-time tasks to enrich with live field execution status
      const headers = [
        'Activity Number',
        'Equipment Tag',
        'Equipment Name',
        'Description',
        'Discipline',
        'System',
        'Building / Location',
        'ATP Phase',
        'Planned Start',
        'Planned Finish',
        'Live Commissioning Status',
        'Assigned Technician',
        'Scheduled Execution Date',
        'Live Realtime Sync Time',
        'Project ID',
      ].join(',') + '\n';

      const rows = exportList
        .map((it) => {
          // Lookup active task in liveTasks
          const activeTask = liveTasks.find(
            (t) => t.casActivityId === it.id || (t.equipmentTag?.toUpperCase() === it.equipmentTag.toUpperCase() && t.atpCode === it.atpCode)
          );

          const liveStatus = activeTask ? activeTask.status : (it.status || 'Planned');
          const techName = activeTask ? activeTask.assignedToName : 'Unassigned';
          const schedDate = activeTask ? `${activeTask.scheduledDate} ${activeTask.scheduledTime || ''}`.trim() : 'Not Scheduled';
          const syncTimestamp = new Date().toISOString();

          return [
            `"${it.activityNumber || ''}"`,
            `"${it.equipmentTag}"`,
            `"${(it.equipmentName || it.equipmentTag).replace(/"/g, '""')}"`,
            `"${(it.description || '').replace(/"/g, '""')}"`,
            `"${it.discipline}"`,
            `"${(it.system || '').replace(/"/g, '""')}"`,
            `"${(it.buildingName || '').replace(/"/g, '""')}"`,
            `"${it.atpCode}${it.atpSubType ? ' (' + it.atpSubType + ')' : ''}"`,
            `"${it.plannedStartDate || ''}"`,
            `"${it.plannedFinishDate || ''}"`,
            `"${liveStatus}"`,
            `"${techName.replace(/"/g, '""')}"`,
            `"${schedDate}"`,
            `"${syncTimestamp}"`,
            `"${it.projectId || ''}"`,
          ].join(',');
        })
        .join('\n');

      // Prepend UTF-8 BOM for perfect Microsoft Excel Unicode rendering
      const blob = new Blob(['\uFEFF' + headers + rows], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const projLabel = currentProject ? currentProject.code : 'All_Projects';
      link.download = `MEP_CAS_Master_Schedule_Live_${projLabel}_${new Date().toISOString().split('T')[0]}.csv`;
      link.click();
    } catch (err: any) {
      console.error('Export failed:', err);
      setFormError('Failed to export schedule: ' + (err.message || 'Unknown error'));
    } finally {
      setExporting(false);
    }
  };

  // Gap Analysis: calculate which equipment are missing CAS commissioning activities
  const coverageGaps = useMemo(() => {
    const projEq = selectedProjectId && selectedProjectId !== 'All'
      ? liveEquipment.filter((e) => e.projectId === selectedProjectId)
      : liveEquipment;

    const projCAS = selectedProjectId && selectedProjectId !== 'All'
      ? (liveCAS.length > 0 ? liveCAS.filter((c) => c.projectId === selectedProjectId) : items)
      : (liveCAS.length > 0 ? liveCAS : items);

    const missingATP01: any[] = [];
    const missingATP02: any[] = [];
    const missingATP03: any[] = [];
    const missingATP04: any[] = [];
    const missingATP05: any[] = [];
    const zeroActivities: any[] = [];

    projEq.forEach((eq) => {
      const eqActivities = projCAS.filter((c) => c.equipmentTag.toUpperCase() === eq.tag.toUpperCase());
      if (eqActivities.length === 0) {
        zeroActivities.push(eq);
      }
      if (
        !eqActivities.some((c) => c.atpCode === 'ATP-01') &&
        !dismissedGapKeys.has(`ATP-01:${eq.id}`) &&
        !dismissedGapKeys.has(`ATP-01:${eq.tag}`)
      ) {
        missingATP01.push(eq);
      }
      if (
        !eqActivities.some((c) => c.atpCode === 'ATP-02') &&
        !dismissedGapKeys.has(`ATP-02:${eq.id}`) &&
        !dismissedGapKeys.has(`ATP-02:${eq.tag}`)
      ) {
        missingATP02.push(eq);
      }
      if (
        !eqActivities.some((c) => c.atpCode === 'ATP-03') &&
        !dismissedGapKeys.has(`ATP-03:${eq.id}`) &&
        !dismissedGapKeys.has(`ATP-03:${eq.tag}`)
      ) {
        missingATP03.push(eq);
      }
      if (
        !eqActivities.some((c) => c.atpCode === 'ATP-04') &&
        !dismissedGapKeys.has(`ATP-04:${eq.id}`) &&
        !dismissedGapKeys.has(`ATP-04:${eq.tag}`)
      ) {
        missingATP04.push(eq);
      }
      if (
        !eqActivities.some((c) => c.atpCode === 'ATP-05') &&
        !dismissedGapKeys.has(`ATP-05:${eq.id}`) &&
        !dismissedGapKeys.has(`ATP-05:${eq.tag}`)
      ) {
        missingATP05.push(eq);
      }
    });

    return {
      totalEquipment: projEq.length,
      missingATP01,
      missingATP02,
      missingATP03,
      missingATP04,
      missingATP05,
      zeroActivities,
    };
  }, [liveEquipment, liveCAS, items, selectedProjectId, dismissedGapKeys]);

  const toggleGapSelect = (key: string) => {
    setSelectedGapKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllGapsAcrossAllPhases = () => {
    const allKeys: string[] = [];
    coverageGaps.missingATP01.forEach((eq: any) => allKeys.push(`ATP-01:${eq.id}`));
    coverageGaps.missingATP02.forEach((eq: any) => allKeys.push(`ATP-02:${eq.id}`));
    coverageGaps.missingATP03.forEach((eq: any) => allKeys.push(`ATP-03:${eq.id}`));
    coverageGaps.missingATP04.forEach((eq: any) => allKeys.push(`ATP-04:${eq.id}`));
    coverageGaps.missingATP05.forEach((eq: any) => allKeys.push(`ATP-05:${eq.id}`));

    setSelectedGapKeys((prev) => {
      const allSelected = allKeys.length > 0 && allKeys.every((k) => prev.has(k));
      if (allSelected) {
        return new Set();
      } else {
        return new Set(allKeys);
      }
    });
  };

  const selectAllGapsForPhase = (atpCode: string, eqList: any[]) => {
    setSelectedGapKeys((prev) => {
      const next = new Set(prev);
      const allSelected = eqList.every((eq) => next.has(`${atpCode}:${eq.id}`));
      if (allSelected) {
        eqList.forEach((eq) => next.delete(`${atpCode}:${eq.id}`));
      } else {
        eqList.forEach((eq) => next.add(`${atpCode}:${eq.id}`));
      }
      return next;
    });
  };

  const handleBatchAddGaps = async () => {
    if (selectedGapKeys.size === 0) return;
    try {
      setSubmitting(true);
      setGapActionSuccess(null);
      const targetProject =
        selectedProjectId && selectedProjectId !== 'All'
          ? selectedProjectId
          : (projects[0]?.id || 'prj-01');

      const itemsToAdd: any[] = [];
      const now = new Date().toISOString().split('T')[0];
      const finish = new Date(Date.now() + 86400000 * 5).toISOString().split('T')[0];

      selectedGapKeys.forEach((key) => {
        const [atpCode, eqId] = key.split(':');
        const eq = liveEquipment.find((e) => e.id === eqId || e.tag === eqId);
        if (eq) {
          itemsToAdd.push({
            equipmentTag: eq.tag,
            equipmentName: eq.name || eq.tag,
            discipline: eq.discipline || 'Mechanical',
            system: eq.system || 'General System',
            buildingName: eq.buildingName || 'Main Building',
            atpCode,
            description: `${atpCode} commissioning verification for ${eq.tag} (${eq.name || eq.tag})`,
            plannedStartDate: now,
            plannedFinishDate: finish,
            plannedDate: now,
            projectId: targetProject,
          });
        }
      });

      if (itemsToAdd.length > 0) {
        await api.importCASActivities(itemsToAdd, targetProject);
        broadcastRefresh();
        setSelectedGapKeys(new Set());
        setGapActionSuccess(`Successfully added ${itemsToAdd.length} activities directly into CAS Schedule!`);
        setTimeout(() => setGapActionSuccess(null), 4000);
        await loadCAS();
      }
    } catch (err: any) {
      alert('Failed to add selected gaps: ' + (err.message || 'Unknown error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBatchRemoveGaps = () => {
    if (selectedGapKeys.size === 0) return;
    const count = selectedGapKeys.size;
    const next = new Set(dismissedGapKeys);
    selectedGapKeys.forEach((key) => next.add(key));
    saveDismissedGapKeys(next);
    setSelectedGapKeys(new Set());
    setGapActionSuccess(`Dismissed ${count} items from Coverage Gap analysis.`);
    setTimeout(() => setGapActionSuccess(null), 4000);
  };

  const handleSingleRemoveGap = (atpCode: string, eqId: string) => {
    const next = new Set(dismissedGapKeys);
    next.add(`${atpCode}:${eqId}`);
    saveDismissedGapKeys(next);
    setSelectedGapKeys((prev) => {
      const copy = new Set(prev);
      copy.delete(`${atpCode}:${eqId}`);
      return copy;
    });
  };

  const handleResetDismissedGaps = () => {
    saveDismissedGapKeys(new Set());
    setGapActionSuccess('Restored all previously dismissed coverage gaps.');
    setTimeout(() => setGapActionSuccess(null), 4000);
  };

  // Pre-Addition Audit for Manual Modal: calculates what needs to be added before adding
  const preAdditionAudit = useMemo(() => {
    const missing: string[] = [];
    const tagTrimmed = formData.equipmentTag.trim();
    if (!tagTrimmed) {
      missing.push('Equipment Tag');
    }
    if (!formData.description.trim()) {
      missing.push('Activity Description');
    }
    if (!formData.system.trim()) {
      missing.push('System Designation');
    }
    if (!formData.buildingName.trim()) {
      missing.push('Building / Location');
    }
    if (formData.plannedFinishDate < formData.plannedStartDate) {
      missing.push('Valid Finish Date (must be >= Start Date)');
    }

    // Check duplicate (including atpSubType for ATP-03 e.g. Cx and TAB)
    const activeProjectCAS = selectedProjectId && selectedProjectId !== 'All'
      ? liveCAS.filter((c) => c.projectId === selectedProjectId)
      : liveCAS;
    const isDuplicate = activeProjectCAS.some(
      (c) =>
        c.equipmentTag.toUpperCase() === tagTrimmed.toUpperCase() &&
        c.atpCode === formData.atpCode &&
        (c.atpSubType || null) === (formData.atpSubType || null) &&
        (!editingItem || c.id !== editingItem.id)
    );

    const existsInDict = liveEquipment.some((e) => e.tag.toUpperCase() === tagTrimmed.toUpperCase());

    return {
      missing,
      isReady: missing.length === 0,
      isDuplicate,
      existsInDict,
    };
  }, [formData, liveCAS, liveEquipment, selectedProjectId, editingItem]);

  // Pre-Addition Audit for Import: calculates what needs to be added across parsed rows
  const importAudit = useMemo(() => {
    if (allParsedRows.length === 0) return null;

    let missingTagCount = 0;
    let missingDescCount = 0;
    let missingDateCount = 0;
    let duplicateCount = 0;
    let newEqCount = 0;

    const activeProjId = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : (projects[0]?.id || '');
    const existingTags = new Set(liveEquipment.filter(e => !activeProjId || e.projectId === activeProjId).map((e) => e.tag.toUpperCase()));
    const existingCASKeys = new Set(
      liveCAS.filter(c => !activeProjId || c.projectId === activeProjId).map((c) => `${c.projectId || ''}_${c.equipmentTag.toUpperCase()}_${c.atpCode}_${c.atpSubType || ''}`)
    );

    const seenInBatch = new Set<string>();

    allParsedRows.forEach((row) => {
      const tag = (row.equipmentTag || '').trim().toUpperCase();
      if (!tag) missingTagCount++;
      if (!row.description || !row.description.trim()) missingDescCount++;
      if (!row.plannedStartDate || !row.plannedFinishDate) missingDateCount++;

      const key = `${row.projectId || activeProjId}_${tag}_${row.atpCode || 'ATP-02'}_${row.atpSubType || ''}`;
      if (existingCASKeys.has(key) || seenInBatch.has(key)) {
        duplicateCount++;
      } else {
        seenInBatch.add(key);
      }

      if (tag && !existingTags.has(tag)) {
        newEqCount++;
      }
    });

    const readyCount = allParsedRows.length - missingTagCount;

    return {
      totalRows: allParsedRows.length,
      readyCount,
      missingTagCount,
      missingDescCount,
      missingDateCount,
      duplicateCount,
      newEqCount,
      hasIssues: missingTagCount > 0 || missingDateCount > 0,
    };
  }, [allParsedRows, liveEquipment, liveCAS, selectedProjectId, projects]);

  // 1-Click Auto-Fill for Import
  const handleAutoFillImport = () => {
    const today = new Date().toISOString().split('T')[0];
    const defaultFinish = new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0];

    const fixed = allParsedRows.map((row, idx) => ({
      ...row,
      activityNumber: row.activityNumber || `CAS#${1000 + idx + 1}`,
      buildingName: row.buildingName || 'Main Building',
      plannedStartDate: row.plannedStartDate || today,
      plannedFinishDate: row.plannedFinishDate || defaultFinish,
      description: row.description || `${row.equipmentTag || 'Equipment'} Commissioning Activity`,
    }));

    setAllParsedRows(fixed);
    setImportPreview(fixed.slice(0, 15));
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
                Project: {currentProject?.name || (projects.length === 0 ? 'No Active Projects' : 'All Projects')}
              </span>
              {realtimeConnected && (
                <span className="flex items-center space-x-1 rounded bg-emerald-950 px-2 py-0.5 font-mono text-[10px] text-emerald-300 border border-emerald-800/40">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping"></span>
                  <span>Live Sync</span>
                </span>
              )}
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
                onClick={() => handleOpenCreateModal()}
                className="flex items-center space-x-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-emerald-600/20 hover:bg-emerald-500 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add CAS Activity</span>
              </button>
            )}

            <button
              onClick={() => setShowExportModal(true)}
              className="flex items-center space-x-1.5 rounded-lg border border-cyan-700/60 bg-cyan-950/60 px-3 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-900/60 transition shadow-sm"
              title="Preview formatted real-time CAS master sheet with live field status"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-cyan-400" />
              <span>Real-Time Sheet Preview</span>
            </button>

            <button
              onClick={handleExportCSV}
              disabled={exporting}
              className="flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              title="Export live real-time CAS dataset with field status to CSV"
            >
              <Download className={`h-3.5 w-3.5 ${exporting ? 'animate-bounce text-cyan-400' : 'text-cyan-400'}`} />
              <span>{exporting ? 'Exporting...' : 'Export Real-Time CSV'}</span>
            </button>

            {user?.role === 'admin' && (
              <>
                <button
                  type="button"
                  id="manage-cas-sheet-master-btn"
                  onClick={() => {
                    setShowSheetManagerModal(true);
                    setSheetManagerTab('replace');
                  }}
                  className="flex items-center space-x-1.5 rounded-lg border border-purple-500/60 bg-gradient-to-r from-purple-950 via-indigo-950 to-slate-900 px-3.5 py-2 text-xs font-bold text-purple-200 hover:from-purple-900 hover:to-indigo-900 hover:text-white transition-all shadow-md shadow-purple-950/40 ring-1 ring-purple-500/30"
                  title="Master option for Admin to Edit, Add, Remove, or Replace CAS Sheet with Updated Revisions"
                >
                  <Layers className="h-3.5 w-3.5 text-purple-400" />
                  <span>Edit / Add / Remove / Replace CAS Sheet</span>
                </button>

                <button
                  type="button"
                  id="clear-replace-cas-btn"
                  onClick={() => setShowClearProjectModal(true)}
                  className="flex items-center space-x-1.5 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs font-bold text-red-300 hover:bg-red-900/50 hover:text-white transition shadow-sm"
                  title="Clear all CAS activities for the selected project to replace with updated sheet"
                >
                  <Trash2 className="h-3.5 w-3.5 text-red-400" />
                  <span>Clear / Replace CAS Sheet</span>
                </button>

                <button
                  id="import-excel-cas-btn"
                  onClick={() => {
                    setShowImportModal(true);
                    setImportResult(null);
                    setImportPreview([]);
                    setAllParsedRows([]);
                    setImportFile(null);
                  }}
                  className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Excel / CSV Import</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* View Mode Switcher: CAS Baseline Table vs Coverage Gap Analysis */}
        <div className="mt-4 flex flex-wrap items-center justify-between border-t border-slate-800/80 pt-3 gap-2">
          <div className="flex items-center space-x-1 rounded-xl bg-slate-950 p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => setActiveViewMode('table')}
              className={`flex items-center space-x-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeViewMode === 'table'
                  ? 'bg-slate-800 text-cyan-400 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>CAS Baseline Schedule</span>
              <span className="ml-1 rounded bg-slate-900 px-1.5 py-0.2 font-mono text-[10px] text-slate-300">
                {total}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewMode('gap-analysis')}
              className={`flex items-center space-x-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeViewMode === 'gap-analysis'
                  ? 'bg-amber-950/60 text-amber-300 border border-amber-800/50 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span>Coverage Gap Analysis (What Needs To Be Added)</span>
              {(coverageGaps.missingATP01.length > 0 || coverageGaps.missingATP02.length > 0 || coverageGaps.missingATP03.length > 0) && (
                <span className="ml-1 rounded bg-amber-900/60 px-1.5 py-0.2 font-mono text-[10px] text-amber-200">
                  {coverageGaps.missingATP01.length + coverageGaps.missingATP02.length + coverageGaps.missingATP03.length} gaps
                </span>
              )}
            </button>
          </div>

          <div className="text-[11px] text-slate-400">
            {activeViewMode === 'gap-analysis'
              ? 'Identifies equipment units missing required commissioning phases before adding items'
              : 'Live synchronized master commissioning activity baseline'}
          </div>
        </div>

        {/* Filter Toolbar (Only in table view) */}
        {activeViewMode === 'table' && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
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
                <option value="ICT">ICT</option>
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
        )}
      </div>

      {/* Action Notification Feedback */}
      {casActionNotice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-4 py-2.5 text-xs text-emerald-300 shadow-md">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>{casActionNotice}</span>
          </div>
          <button onClick={() => setCasActionNotice(null)} className="text-emerald-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Sticky Batch Selection Bar for CAS Schedule Table */}
      {selectedTableIds.size > 0 && activeViewMode === 'table' && (
        <div className="sticky top-20 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-purple-500/60 bg-slate-900/95 p-3.5 shadow-2xl backdrop-blur-md ring-2 ring-purple-500/30">
          <div className="flex items-center space-x-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-purple-600 font-mono text-xs font-bold text-white">
              {selectedTableIds.size}
            </span>
            <span className="text-xs font-bold text-white">
              CAS activities selected
            </span>
            {total > selectedTableIds.size && (
              <button
                type="button"
                onClick={selectAllMatchingInProject}
                className="text-[11px] text-cyan-400 hover:text-cyan-300 underline font-medium ml-2"
              >
                Select all {total} in {currentProject?.name || 'project'}
              </button>
            )}
          </div>

          <div className="flex items-center space-x-2">
            {user?.role === 'admin' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowSheetManagerModal(true);
                    setSheetManagerTab('edit');
                    setBulkEditScope('selected');
                  }}
                  className="flex items-center space-x-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-md hover:bg-indigo-500 transition"
                  title="Bulk edit discipline, dates, or phase for selected activities"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>Bulk Edit ({selectedTableIds.size})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowSheetManagerModal(true);
                    setSheetManagerTab('replace');
                    setReplaceScope('selected');
                  }}
                  className="flex items-center space-x-1.5 rounded-lg bg-purple-700 px-3 py-1.5 text-xs font-bold text-white shadow-md hover:bg-purple-600 transition"
                  title="Replace selected activities with a new uploaded sheet"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Replace with New Sheet</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowBatchDeleteConfirm(true)}
                  disabled={isBatchDeleting}
                  className="flex items-center space-x-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white shadow-md hover:bg-red-500 transition disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isBatchDeleting ? 'Deleting...' : `Delete Selected (${selectedTableIds.size})`}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setSelectedTableIds(new Set())}
              className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
            >
              Deselect All
            </button>
          </div>
        </div>
      )}

      {/* Coverage Gap Analysis View: Show what needs to be added before adding */}
      {activeViewMode === 'gap-analysis' && (
        <div className="space-y-4">
          {/* Notification Feedback */}
          {gapActionSuccess && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-300 shadow-md">
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span>{gapActionSuccess}</span>
              </div>
              <button onClick={() => setGapActionSuccess(null)} className="text-emerald-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Sticky Batch Selection Action Bar */}
          {selectedGapKeys.size > 0 && (
            <div className="sticky top-20 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-500/60 bg-slate-900/95 p-3.5 shadow-2xl backdrop-blur-md ring-2 ring-cyan-500/30">
              <div className="flex items-center space-x-2.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan-500 font-mono text-xs font-bold text-slate-950">
                  {selectedGapKeys.size}
                </span>
                <span className="text-xs font-bold text-white">
                  Gap activities selected
                </span>
              </div>

              <div className="flex items-center space-x-2">
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={handleBatchAddGaps}
                    disabled={submitting}
                    className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-md hover:from-emerald-400 hover:to-teal-500 transition-all disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{submitting ? 'Adding...' : `Add Selected to CAS (${selectedGapKeys.size})`}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleBatchRemoveGaps}
                  className="flex items-center space-x-1.5 rounded-lg bg-rose-950/60 border border-rose-800/40 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-900/80 hover:text-white transition-all"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Remove / Dismiss ({selectedGapKeys.size})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedGapKeys(new Set())}
                  className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
                >
                  Deselect All
                </button>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-amber-900/40 bg-amber-950/20 p-5 shadow-lg">
            <div className="flex items-start justify-between">
              <div className="flex items-start space-x-3">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <h3 className="text-sm font-bold text-white">
                    CAS Schedule Readiness &amp; Coverage Gap Analysis (What Needs To Be Added)
                  </h3>
                  <p className="mt-1 text-xs text-slate-300">
                    Select missing activities to batch-add them directly into the CAS baseline, or remove/dismiss items that do not require testing.
                  </p>

                  {/* Gap Metric Tiles */}
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
                      <div className="text-[11px] font-medium text-slate-400">Total Equipment</div>
                      <div className="mt-1 text-lg font-bold text-white">{coverageGaps.totalEquipment}</div>
                      <div className="text-[10px] text-slate-500">In {currentProject?.name || 'Project'}</div>
                    </div>
                    <div className="rounded-xl border border-blue-900/30 bg-blue-950/30 p-3">
                      <div className="text-[11px] font-medium text-blue-400">Missing ATP-01 (IAT)</div>
                      <div className="mt-1 text-lg font-bold text-blue-300">{coverageGaps.missingATP01.length}</div>
                      <div className="text-[10px] text-blue-400/80">Installation Acceptance</div>
                    </div>
                    <div className="rounded-xl border border-cyan-900/30 bg-cyan-950/30 p-3">
                      <div className="text-[11px] font-medium text-cyan-400">Missing ATP-02 (Pre-Cx)</div>
                      <div className="mt-1 text-lg font-bold text-cyan-300">{coverageGaps.missingATP02.length}</div>
                      <div className="text-[10px] text-cyan-400/80">Pre-commissioning</div>
                    </div>
                    <div className="rounded-xl border border-amber-900/30 bg-amber-950/30 p-3">
                      <div className="text-[11px] font-medium text-amber-400">Missing ATP-03 (Cx / TAB)</div>
                      <div className="mt-1 text-lg font-bold text-amber-300">{coverageGaps.missingATP03.length}</div>
                      <div className="text-[10px] text-amber-400/80">Functional test</div>
                    </div>
                    <div className="rounded-xl border border-purple-900/30 bg-purple-950/30 p-3">
                      <div className="text-[11px] font-medium text-purple-400">Missing ATP-04 (Interface)</div>
                      <div className="mt-1 text-lg font-bold text-purple-300">{coverageGaps.missingATP04.length}</div>
                      <div className="text-[10px] text-purple-400/80">Interlocks / FA</div>
                    </div>
                    <div className="rounded-xl border border-rose-900/30 bg-rose-950/30 p-3">
                      <div className="text-[11px] font-medium text-rose-400">Missing ATP-05 (IST)</div>
                      <div className="mt-1 text-lg font-bold text-rose-300">{coverageGaps.missingATP05.length}</div>
                      <div className="text-[10px] text-rose-400/80">Integrated Systems</div>
                    </div>
                  </div>

                  {/* Quick Global Selection Bar */}
                  <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-amber-900/30 pt-3">
                    <button
                      type="button"
                      onClick={selectAllGapsAcrossAllPhases}
                      className="inline-flex items-center space-x-1.5 rounded-lg bg-cyan-600/30 border border-cyan-500/40 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-600 hover:text-white transition"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      <span>
                        {selectedGapKeys.size > 0 &&
                        selectedGapKeys.size ===
                          coverageGaps.missingATP01.length +
                            coverageGaps.missingATP02.length +
                            coverageGaps.missingATP03.length +
                            coverageGaps.missingATP04.length +
                            coverageGaps.missingATP05.length
                          ? 'Deselect All Gaps'
                          : 'Select All Gaps Across All Phases'}
                      </span>
                    </button>

                    {selectedGapKeys.size > 0 && (
                      <span className="font-mono text-xs font-bold text-white bg-slate-900 px-2.5 py-1 rounded border border-slate-700">
                        {selectedGapKeys.size} gap item(s) selected
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {dismissedGapKeys.size > 0 && (
                <button
                  type="button"
                  onClick={handleResetDismissedGaps}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white"
                  title="Restore dismissed gaps to the analysis"
                >
                  Restore {dismissedGapKeys.size} dismissed
                </button>
              )}
            </div>
          </div>

          {/* Missing Activities Action Lists */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {/* Missing ATP-01 */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2">
                  <span className="rounded bg-blue-950 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-300 border border-blue-800/40">
                    ATP-01
                  </span>
                  <h4 className="text-xs font-bold text-white">Needs Installation Acceptance</h4>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-mono text-slate-400">{coverageGaps.missingATP01.length} units</span>
                  {coverageGaps.missingATP01.length > 0 && (
                    <button
                      type="button"
                      onClick={() => selectAllGapsForPhase('ATP-01', coverageGaps.missingATP01)}
                      className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 underline"
                    >
                      {coverageGaps.missingATP01.every((eq) => selectedGapKeys.has(`ATP-01:${eq.id}`)) ? 'Clear' : 'Select All'}
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Equipment units lacking static installation verification and seismic anchoring signoff.
              </p>
              <div className="mt-3 flex-1 overflow-y-auto max-h-96 space-y-2 pr-1">
                {coverageGaps.missingATP01.length === 0 ? (
                  <div className="p-4 text-center text-xs text-emerald-400 font-medium">
                    ✓ All equipment units have ATP-01 scheduled!
                  </div>
                ) : (
                  coverageGaps.missingATP01.map((eq) => {
                    const key = `ATP-01:${eq.id}`;
                    const isSelected = selectedGapKeys.has(key);
                    return (
                      <div
                        key={eq.id}
                        className={`flex items-center justify-between rounded-xl border p-2.5 transition-all ${
                          isSelected
                            ? 'border-cyan-500/80 bg-cyan-950/30'
                            : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleGapSelect(key)}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                          />
                          <div>
                            <div className="font-mono text-xs font-bold text-white">{eq.tag}</div>
                            <div className="text-[10px] text-slate-400 truncate max-w-[130px]">{eq.name}</div>
                            <div className="text-[9px] text-slate-500 font-mono">{eq.discipline} • {eq.buildingName || 'Main Building'}</div>
                          </div>
                        </div>
                        <div className="flex items-center space-x-1">
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenCreateModal({
                                  equipmentTag: eq.tag,
                                  equipmentName: eq.name,
                                  discipline: eq.discipline,
                                  system: eq.system,
                                  buildingName: eq.buildingName || 'Main Building',
                                  atpCode: 'ATP-01',
                                  description: `ATP-01 Installation Acceptance verification for ${eq.tag} (${eq.name})`,
                                })
                              }
                              className="flex items-center space-x-0.5 rounded bg-blue-600/30 px-1.5 py-1 text-[10px] font-bold text-blue-300 hover:bg-blue-600 hover:text-white border border-blue-500/40 transition"
                              title="Add to CAS schedule"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Add</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSingleRemoveGap('ATP-01', eq.id)}
                            className="rounded p-1 text-slate-500 hover:bg-rose-950/40 hover:text-rose-400 transition"
                            title="Remove / dismiss from gap analysis"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Missing ATP-02 */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2">
                  <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-300 border border-cyan-800/40">
                    ATP-02
                  </span>
                  <h4 className="text-xs font-bold text-white">Needs Pre-Commissioning</h4>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-mono text-slate-400">{coverageGaps.missingATP02.length} units</span>
                  {coverageGaps.missingATP02.length > 0 && (
                    <button
                      type="button"
                      onClick={() => selectAllGapsForPhase('ATP-02', coverageGaps.missingATP02)}
                      className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 underline"
                    >
                      {coverageGaps.missingATP02.every((eq) => selectedGapKeys.has(`ATP-02:${eq.id}`)) ? 'Clear' : 'Select All'}
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Equipment units lacking static electrical isolation, motor meggering, and rotation checks.
              </p>
              <div className="mt-3 flex-1 overflow-y-auto max-h-96 space-y-2 pr-1">
                {coverageGaps.missingATP02.length === 0 ? (
                  <div className="p-4 text-center text-xs text-emerald-400 font-medium">
                    ✓ All equipment units have ATP-02 scheduled!
                  </div>
                ) : (
                  coverageGaps.missingATP02.map((eq) => {
                    const key = `ATP-02:${eq.id}`;
                    const isSelected = selectedGapKeys.has(key);
                    return (
                      <div
                        key={eq.id}
                        className={`flex items-center justify-between rounded-xl border p-2.5 transition-all ${
                          isSelected
                            ? 'border-cyan-500/80 bg-cyan-950/30'
                            : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleGapSelect(key)}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                          />
                          <div>
                            <div className="font-mono text-xs font-bold text-white">{eq.tag}</div>
                            <div className="text-[10px] text-slate-400 truncate max-w-[130px]">{eq.name}</div>
                            <div className="text-[9px] text-slate-500 font-mono">{eq.discipline} • {eq.buildingName || 'Main Building'}</div>
                          </div>
                        </div>
                        <div className="flex items-center space-x-1">
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenCreateModal({
                                  equipmentTag: eq.tag,
                                  equipmentName: eq.name,
                                  discipline: eq.discipline,
                                  system: eq.system,
                                  buildingName: eq.buildingName || 'Main Building',
                                  atpCode: 'ATP-02',
                                  description: `ATP-02 Pre-Commissioning static checks and motor rotation for ${eq.tag}`,
                                })
                              }
                              className="flex items-center space-x-0.5 rounded bg-cyan-600/30 px-1.5 py-1 text-[10px] font-bold text-cyan-300 hover:bg-cyan-600 hover:text-white border border-cyan-500/40 transition"
                              title="Add to CAS schedule"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Add</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSingleRemoveGap('ATP-02', eq.id)}
                            className="rounded p-1 text-slate-500 hover:bg-rose-950/40 hover:text-rose-400 transition"
                            title="Remove / dismiss from gap analysis"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Missing ATP-03 */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2">
                  <span className="rounded bg-amber-950 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300 border border-amber-800/40">
                    ATP-03
                  </span>
                  <h4 className="text-xs font-bold text-white">Needs Functional Testing / TAB</h4>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-mono text-slate-400">{coverageGaps.missingATP03.length} units</span>
                  {coverageGaps.missingATP03.length > 0 && (
                    <button
                      type="button"
                      onClick={() => selectAllGapsForPhase('ATP-03', coverageGaps.missingATP03)}
                      className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 underline"
                    >
                      {coverageGaps.missingATP03.every((eq) => selectedGapKeys.has(`ATP-03:${eq.id}`)) ? 'Clear' : 'Select All'}
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Dynamic functional performance testing, airflow/water balancing, and delta-T verification.
              </p>
              <div className="mt-3 flex-1 overflow-y-auto max-h-96 space-y-2 pr-1">
                {coverageGaps.missingATP03.length === 0 ? (
                  <div className="p-4 text-center text-xs text-emerald-400 font-medium">
                    ✓ All equipment units have ATP-03 scheduled!
                  </div>
                ) : (
                  coverageGaps.missingATP03.map((eq) => {
                    const key = `ATP-03:${eq.id}`;
                    const isSelected = selectedGapKeys.has(key);
                    return (
                      <div
                        key={eq.id}
                        className={`flex items-center justify-between rounded-xl border p-2.5 transition-all ${
                          isSelected
                            ? 'border-cyan-500/80 bg-cyan-950/30'
                            : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleGapSelect(key)}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                          />
                          <div>
                            <div className="font-mono text-xs font-bold text-white">{eq.tag}</div>
                            <div className="text-[10px] text-slate-400 truncate max-w-[130px]">{eq.name}</div>
                            <div className="text-[9px] text-slate-500 font-mono">{eq.discipline} • {eq.buildingName || 'Main Building'}</div>
                          </div>
                        </div>
                        <div className="flex items-center space-x-1">
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenCreateModal({
                                  equipmentTag: eq.tag,
                                  equipmentName: eq.name,
                                  discipline: eq.discipline,
                                  system: eq.system,
                                  buildingName: eq.buildingName || 'Main Building',
                                  atpCode: 'ATP-03',
                                  description: `ATP-03 Functional Performance Testing & TAB for ${eq.tag}`,
                                })
                              }
                              className="flex items-center space-x-0.5 rounded bg-amber-600/30 px-1.5 py-1 text-[10px] font-bold text-amber-300 hover:bg-amber-600 hover:text-white border border-amber-500/40 transition"
                              title="Add to CAS schedule"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Add</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSingleRemoveGap('ATP-03', eq.id)}
                            className="rounded p-1 text-slate-500 hover:bg-rose-950/40 hover:text-rose-400 transition"
                            title="Remove / dismiss from gap analysis"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Missing ATP-04 */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2">
                  <span className="rounded bg-purple-950 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-300 border border-purple-800/40">
                    ATP-04
                  </span>
                  <h4 className="text-xs font-bold text-white">Needs Interface Verification</h4>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-mono text-slate-400">{coverageGaps.missingATP04.length} units</span>
                  {coverageGaps.missingATP04.length > 0 && (
                    <button
                      type="button"
                      onClick={() => selectAllGapsForPhase('ATP-04', coverageGaps.missingATP04)}
                      className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 underline"
                    >
                      {coverageGaps.missingATP04.every((eq: any) => selectedGapKeys.has(`ATP-04:${eq.id}`)) ? 'Clear' : 'Select All'}
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Interlocks with Fire Alarm, BMS, Emergency Power, and security systems.
              </p>
              <div className="mt-3 flex-1 overflow-y-auto max-h-96 space-y-2 pr-1">
                {coverageGaps.missingATP04.length === 0 ? (
                  <div className="p-4 text-center text-xs text-emerald-400 font-medium">
                    ✓ All equipment units have ATP-04 scheduled!
                  </div>
                ) : (
                  coverageGaps.missingATP04.map((eq: any) => {
                    const key = `ATP-04:${eq.id}`;
                    const isSelected = selectedGapKeys.has(key);
                    return (
                      <div
                        key={eq.id}
                        className={`flex items-center justify-between rounded-xl border p-2.5 transition-all ${
                          isSelected
                            ? 'border-cyan-500/80 bg-cyan-950/30'
                            : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleGapSelect(key)}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                          />
                          <div>
                            <div className="font-mono text-xs font-bold text-white">{eq.tag}</div>
                            <div className="text-[10px] text-slate-400 truncate max-w-[130px]">{eq.name}</div>
                            <div className="text-[9px] text-slate-500 font-mono">{eq.discipline} • {eq.buildingName || 'Main Building'}</div>
                          </div>
                        </div>
                        <div className="flex items-center space-x-1">
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenCreateModal({
                                  equipmentTag: eq.tag,
                                  equipmentName: eq.name,
                                  discipline: eq.discipline,
                                  system: eq.system,
                                  buildingName: eq.buildingName || 'Main Building',
                                  atpCode: 'ATP-04',
                                  description: `ATP-04 Interface & Interlock Testing for ${eq.tag}`,
                                })
                              }
                              className="flex items-center space-x-0.5 rounded bg-purple-600/30 px-1.5 py-1 text-[10px] font-bold text-purple-300 hover:bg-purple-600 hover:text-white border border-purple-500/40 transition"
                              title="Add to CAS schedule"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Add</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSingleRemoveGap('ATP-04', eq.id)}
                            className="rounded p-1 text-slate-500 hover:bg-rose-950/40 hover:text-rose-400 transition"
                            title="Remove / dismiss from gap analysis"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Missing ATP-05 */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-sm flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2">
                  <span className="rounded bg-rose-950 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300 border border-rose-800/40">
                    ATP-05
                  </span>
                  <h4 className="text-xs font-bold text-white">Needs Cause &amp; Effect / IST</h4>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-[10px] font-mono text-slate-400">{coverageGaps.missingATP05.length} units</span>
                  {coverageGaps.missingATP05.length > 0 && (
                    <button
                      type="button"
                      onClick={() => selectAllGapsForPhase('ATP-05', coverageGaps.missingATP05)}
                      className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 underline"
                    >
                      {coverageGaps.missingATP05.every((eq: any) => selectedGapKeys.has(`ATP-05:${eq.id}`)) ? 'Clear' : 'Select All'}
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Integrated Systems Testing (IST), black-building power failure, smoke evacuation matrix.
              </p>
              <div className="mt-3 flex-1 overflow-y-auto max-h-96 space-y-2 pr-1">
                {coverageGaps.missingATP05.length === 0 ? (
                  <div className="p-4 text-center text-xs text-emerald-400 font-medium">
                    ✓ All equipment units have ATP-05 scheduled!
                  </div>
                ) : (
                  coverageGaps.missingATP05.map((eq: any) => {
                    const key = `ATP-05:${eq.id}`;
                    const isSelected = selectedGapKeys.has(key);
                    return (
                      <div
                        key={eq.id}
                        className={`flex items-center justify-between rounded-xl border p-2.5 transition-all ${
                          isSelected
                            ? 'border-cyan-500/80 bg-cyan-950/30'
                            : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleGapSelect(key)}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                          />
                          <div>
                            <div className="font-mono text-xs font-bold text-white">{eq.tag}</div>
                            <div className="text-[10px] text-slate-400 truncate max-w-[130px]">{eq.name}</div>
                            <div className="text-[9px] text-slate-500 font-mono">{eq.discipline} • {eq.buildingName || 'Main Building'}</div>
                          </div>
                        </div>
                        <div className="flex items-center space-x-1">
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenCreateModal({
                                  equipmentTag: eq.tag,
                                  equipmentName: eq.name,
                                  discipline: eq.discipline,
                                  system: eq.system,
                                  buildingName: eq.buildingName || 'Main Building',
                                  atpCode: 'ATP-05',
                                  description: `ATP-05 Integrated Systems Testing (IST) for ${eq.tag}`,
                                })
                              }
                              className="flex items-center space-x-0.5 rounded bg-rose-600/30 px-1.5 py-1 text-[10px] font-bold text-rose-300 hover:bg-rose-600 hover:text-white border border-rose-500/40 transition"
                              title="Add to CAS schedule"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Add</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSingleRemoveGap('ATP-05', eq.id)}
                            className="rounded p-1 text-slate-500 hover:bg-rose-950/40 hover:text-rose-400 transition"
                            title="Remove / dismiss from gap analysis"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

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
                  {user?.role === 'admin' && (
                    <th className="px-3 py-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={items.length > 0 && items.every((i) => selectedTableIds.has(i.id))}
                        onChange={toggleSelectAllCurrentPage}
                        className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500 cursor-pointer"
                        title="Select / Deselect all on current page"
                      />
                    </th>
                  )}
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
                  <tr
                    key={row.id}
                    className={`hover:bg-slate-800/40 transition-colors ${
                      selectedTableIds.has(row.id) ? 'bg-cyan-950/20' : ''
                    }`}
                  >
                    {user?.role === 'admin' && (
                      <td className="px-3 py-3 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedTableIds.has(row.id)}
                          onChange={() => toggleSelectTableRow(row.id)}
                          className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500 cursor-pointer"
                        />
                      </td>
                    )}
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

                {/* Pre-Addition Audit & Readiness Inspector */}
                <div
                  className={`rounded-xl border p-4 text-xs transition-all ${
                    preAdditionAudit.isReady && !preAdditionAudit.isDuplicate
                      ? 'border-emerald-800/60 bg-emerald-950/30 text-emerald-200'
                      : preAdditionAudit.isDuplicate
                      ? 'border-amber-800/60 bg-amber-950/40 text-amber-200'
                      : 'border-cyan-800/60 bg-cyan-950/30 text-cyan-200'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold mb-2">
                    <div className="flex items-center space-x-2">
                      {preAdditionAudit.isReady && !preAdditionAudit.isDuplicate ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 flex-shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0" />
                      )}
                      <span className="uppercase tracking-wider font-mono text-[11px] text-white">
                        Pre-Addition Audit: What Needs to Be Added
                      </span>
                    </div>
                    <span
                      className={`rounded px-2.5 py-0.5 text-[10px] font-mono font-semibold ${
                        preAdditionAudit.isReady && !preAdditionAudit.isDuplicate
                          ? 'bg-emerald-900/80 text-emerald-300 border border-emerald-700/50'
                          : 'bg-amber-900/80 text-amber-200 border border-amber-700/50'
                      }`}
                    >
                      {preAdditionAudit.isReady && !preAdditionAudit.isDuplicate
                        ? '✓ All Items Complete'
                        : `${preAdditionAudit.missing.length} Item${preAdditionAudit.missing.length === 1 ? '' : 's'} Missing`}
                    </span>
                  </div>

                  {preAdditionAudit.missing.length > 0 ? (
                    <div className="space-y-1.5 mt-2">
                      <p className="text-[11px] text-amber-300/90 font-medium">
                        The following required fields must be added before saving to the live baseline schedule:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px]">
                        {preAdditionAudit.missing.map((req, idx) => (
                          <div
                            key={idx}
                            className="flex items-center space-x-1.5 text-amber-200 bg-amber-950/50 px-2.5 py-1 rounded-lg border border-amber-800/40"
                          >
                            <span className="text-red-400 font-bold">✗</span>
                            <span>{req}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-emerald-300 space-y-1 mt-1">
                      <p className="flex items-center space-x-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>All mandatory CAS baseline fields are complete and verified.</span>
                      </p>
                      {preAdditionAudit.existsInDict ? (
                        <p className="text-emerald-400/90 font-mono text-[10px]">
                          ✓ Equipment Tag <strong className="text-white">{formData.equipmentTag}</strong> is already recognized in the Equipment Dictionary.
                        </p>
                      ) : (
                        <p className="text-cyan-300/95 font-mono text-[10px] flex items-center space-x-1">
                          <Sparkles className="h-3 w-3 text-cyan-400" />
                          <span>Equipment Tag <strong className="text-white">{formData.equipmentTag}</strong> is new and will be auto-registered in Cloud Firestore.</span>
                        </p>
                      )}
                    </div>
                  )}

                  {preAdditionAudit.isDuplicate && (
                    <div className="mt-2.5 rounded-lg bg-amber-900/40 p-2.5 text-[11px] text-amber-200 border border-amber-700/50 flex items-start space-x-2">
                      <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
                      <div>
                        <strong>Duplicate Warning:</strong> Activity for{' '}
                        <span className="font-mono font-bold text-white">{formData.equipmentTag}</span> under phase{' '}
                        <span className="font-mono font-bold text-white">{formData.atpCode}</span> already exists in this project schedule.
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-300">
                        Equipment Tag <span className="text-red-400">*</span>
                      </label>
                      {/* Equipment Tag Quick Picker */}
                      {liveEquipment.length > 0 && (
                        <select
                          className="bg-slate-900 text-[10px] text-cyan-400 border border-slate-700 rounded px-1.5 py-0.5 focus:outline-none"
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val) {
                              const found = liveEquipment.find((eq) => eq.tag === val);
                              if (found) {
                                setFormData((prev) => ({
                                  ...prev,
                                  equipmentTag: found.tag,
                                  equipmentName: found.name,
                                  discipline: found.discipline as DisciplineType,
                                  system: found.system,
                                  buildingName: found.buildingName || prev.buildingName,
                                  description: prev.description || `${prev.atpCode} testing for ${found.tag} (${found.name})`,
                                }));
                              }
                            }
                          }}
                          value=""
                        >
                          <option value="">Quick Pick Equipment...</option>
                          {liveEquipment.slice(0, 40).map((eq) => (
                            <option key={eq.id} value={eq.tag}>
                              {eq.tag} - {eq.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="e.g. AHU-001, TR-001"
                      value={formData.equipmentTag}
                      onChange={(e) => setFormData({ ...formData, equipmentTag: e.target.value.toUpperCase() })}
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
                      <option value="ICT">ICT</option>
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
                      placeholder="e.g. Main Plant, Level 1"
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

              {/* Replace / Overwrite Existing CAS Schedule Toggle */}
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3.5">
                <label className="flex items-start space-x-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceExistingOnImport}
                    onChange={(e) => setReplaceExistingOnImport(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-500 bg-slate-900 text-amber-500 focus:ring-amber-500 cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-bold text-amber-300">
                      Wipe and Replace existing CAS Schedule for this project
                    </span>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Check this if an updated CAS sheet has been issued. All existing CAS activities and auto-synced equipment for{' '}
                      <strong className="text-white">{currentProject?.name || 'this project'}</strong> will be cleanly deleted first, and replaced entirely by this new sheet.
                    </p>
                  </div>
                </label>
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

              {/* Pre-Addition Audit & Readiness Inspector for Import */}
              {importAudit && (
                <div className="rounded-xl border border-cyan-800/60 bg-cyan-950/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Sparkles className="h-4 w-4 text-cyan-400" />
                      <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                        Pre-Addition Audit: What Needs to Be Added
                      </h4>
                    </div>
                    <span className="rounded bg-slate-900 px-2.5 py-0.5 text-[10px] font-mono text-cyan-300 border border-slate-700">
                      {importAudit.readyCount} of {importAudit.totalRows} Activities Ready
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="rounded-lg bg-slate-900/80 p-2.5 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase font-mono">Total Activities</div>
                      <div className="text-sm font-bold text-white font-mono">{importAudit.totalRows}</div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 p-2.5 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase font-mono">Ready to Add</div>
                      <div className="text-sm font-bold text-emerald-400 font-mono">{importAudit.readyCount}</div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 p-2.5 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase font-mono">Auto-New Eq</div>
                      <div className="text-sm font-bold text-cyan-400 font-mono">+{importAudit.newEqCount}</div>
                    </div>
                    <div className="rounded-lg bg-slate-900/80 p-2.5 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase font-mono">Duplicates Skipped</div>
                      <div className="text-sm font-bold text-amber-400 font-mono">{importAudit.duplicateCount}</div>
                    </div>
                  </div>

                  {importAudit.hasIssues ? (
                    <div className="rounded-lg bg-amber-950/50 border border-amber-800/60 p-3 text-xs text-amber-200 space-y-2">
                      <div className="font-semibold text-amber-300 flex items-center space-x-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                        <span>Items requiring completion before adding:</span>
                      </div>
                      <ul className="space-y-1 text-[11px] list-disc list-inside text-amber-200/90 font-mono">
                        {importAudit.missingTagCount > 0 && (
                          <li>
                            <strong>{importAudit.missingTagCount}</strong> row(s) missing mandatory Equipment Tag.
                          </li>
                        )}
                        {importAudit.missingDateCount > 0 && (
                          <li>
                            <strong>{importAudit.missingDateCount}</strong> row(s) missing Planned Start/Finish dates.
                          </li>
                        )}
                        {importAudit.missingDescCount > 0 && (
                          <li>
                            <strong>{importAudit.missingDescCount}</strong> row(s) missing description.
                          </li>
                        )}
                      </ul>
                      <div className="pt-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-amber-800/40">
                        <span className="text-[10px] text-slate-300">
                          Auto-populate missing finish dates and descriptions with project defaults:
                        </span>
                        <button
                          type="button"
                          onClick={handleAutoFillImport}
                          className="flex items-center space-x-1 rounded-lg bg-cyan-600 px-3 py-1 text-xs font-bold text-white hover:bg-cyan-500 shadow transition self-start sm:self-auto"
                        >
                          <Zap className="h-3 w-3" />
                          <span>Auto-Fill Missing Defaults</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg bg-emerald-950/40 border border-emerald-800/60 p-2.5 text-xs text-emerald-300 flex items-center justify-between">
                      <div className="flex items-center space-x-1.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        <span>All rows pass validation and are ready to be added to the live schedule!</span>
                      </div>
                      <span className="text-[10px] font-mono text-emerald-400 uppercase font-semibold">100% Ready</span>
                    </div>
                  )}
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
                          <th className="pb-1 font-semibold text-right">Readiness</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/40 text-slate-300">
                        {importPreview.map((r, i) => {
                          const tagOk = Boolean(r.equipmentTag && r.equipmentTag.trim());
                          const dateOk = Boolean(r.plannedStartDate && r.plannedFinishDate);
                          return (
                            <tr key={i}>
                              <td className="py-1 font-mono text-cyan-300">{r.activityNumber}</td>
                              <td className="py-1 font-mono text-white">{r.equipmentTag || '—'}</td>
                              <td className="py-1">{r.discipline}</td>
                              <td className="py-1 font-mono">{r.atpCode}</td>
                              <td className="py-1 font-mono text-slate-400">{r.plannedStartDate}</td>
                              <td className="py-1 text-right font-mono">
                                {tagOk && dateOk ? (
                                  <span className="text-emerald-400 font-bold">✓ Ready</span>
                                ) : !tagOk ? (
                                  <span className="text-red-400 font-bold">✗ Missing Tag</span>
                                ) : (
                                  <span className="text-amber-400 font-bold">⚠️ Missing Date</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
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

      {/* Live Real-Time CAS Sheet Preview & Export Modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-md">
          <div className="relative flex max-h-[92vh] w-full max-w-6xl flex-col rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4 bg-slate-950/80">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-base font-bold text-white">Commissioning Activity Schedule (CAS) - Live Master Sheet</h3>
                    <span className="flex items-center space-x-1 rounded bg-emerald-950 px-2 py-0.5 text-[10px] font-mono text-emerald-300 border border-emerald-800/40">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                      <span>Real-Time Sync Active</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Project: {currentProject?.name || (projects.length === 0 ? 'No Active Projects' : 'All Projects')} • {total.toLocaleString()} Contractual Activities with Live Execution Telemetry
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
                  title="Print this sheet or save to PDF"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-300" />
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  disabled={exporting}
                  className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-1.5 text-xs font-bold text-white shadow hover:from-cyan-400 hover:to-blue-500 transition disabled:opacity-50"
                >
                  <Download className={`h-3.5 w-3.5 ${exporting ? 'animate-bounce' : ''}`} />
                  <span>{exporting ? 'Exporting...' : 'Export CSV (Excel)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowExportModal(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Live Status Summary Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 border-b border-slate-800 bg-slate-950/40 p-3 text-center">
              <div className="rounded-lg bg-slate-900/60 p-2 border border-slate-800">
                <div className="text-[10px] text-slate-400 uppercase font-mono">Total Baseline</div>
                <div className="text-base font-bold text-white font-mono">{total.toLocaleString()}</div>
              </div>
              <div className="rounded-lg bg-blue-950/40 p-2 border border-blue-900/40">
                <div className="text-[10px] text-blue-400 uppercase font-mono">Assigned</div>
                <div className="text-base font-bold text-blue-300 font-mono">
                  {liveTasks.filter((t) => t.status === 'Assigned').length}
                </div>
              </div>
              <div className="rounded-lg bg-cyan-950/40 p-2 border border-cyan-900/40">
                <div className="text-[10px] text-cyan-400 uppercase font-mono">In Progress</div>
                <div className="text-base font-bold text-cyan-300 font-mono">
                  {liveTasks.filter((t) => t.status === 'In Progress').length}
                </div>
              </div>
              <div className="rounded-lg bg-purple-950/40 p-2 border border-purple-900/40">
                <div className="text-[10px] text-purple-400 uppercase font-mono">Submitted Review</div>
                <div className="text-base font-bold text-purple-300 font-mono">
                  {liveTasks.filter((t) => t.status === 'Submitted for Review').length}
                </div>
              </div>
              <div className="rounded-lg bg-emerald-950/40 p-2 border border-emerald-900/40">
                <div className="text-[10px] text-emerald-400 uppercase font-mono">Approved Pass</div>
                <div className="text-base font-bold text-emerald-300 font-mono">
                  {liveTasks.filter((t) => t.status === 'Completed–Pass').length}
                </div>
              </div>
              <div className="rounded-lg bg-red-950/40 p-2 border border-red-900/40">
                <div className="text-[10px] text-red-400 uppercase font-mono">Failed / Retest</div>
                <div className="text-base font-bold text-red-300 font-mono">
                  {liveTasks.filter((t) => t.status === 'Failed' || t.status === 'Retest Required').length}
                </div>
              </div>
            </div>

            {/* Live Table Scroll Container */}
            <div className="flex-1 overflow-auto p-4">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-900 z-10">
                  <tr className="border-b border-slate-700 font-mono text-[11px] uppercase text-slate-400 bg-slate-950/90">
                    <th className="px-3 py-2 font-semibold">Activity #</th>
                    <th className="px-3 py-2 font-semibold">Equipment Tag</th>
                    <th className="px-3 py-2 font-semibold">Equipment Name</th>
                    <th className="px-3 py-2 font-semibold">Discipline</th>
                    <th className="px-3 py-2 font-semibold">ATP Phase</th>
                    <th className="px-3 py-2 font-semibold">Planned Dates</th>
                    <th className="px-3 py-2 font-semibold">Live Field Status</th>
                    <th className="px-3 py-2 font-semibold">Assigned Tech</th>
                    <th className="px-3 py-2 font-semibold">Scheduled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {items.map((row) => {
                    const activeTask = liveTasks.find(
                      (t) =>
                        t.casActivityId === row.id ||
                        (t.equipmentTag?.toUpperCase() === row.equipmentTag?.toUpperCase() && t.atpCode === row.atpCode)
                    );
                    const liveStatus = activeTask ? activeTask.status : row.status || 'Planned';
                    const tech = activeTask?.assignedToName || 'Unassigned';
                    const sched = activeTask ? `${activeTask.scheduledDate} ${activeTask.scheduledTime || ''}`.trim() : '—';

                    return (
                      <tr key={row.id} className="hover:bg-slate-800/50 transition">
                        <td className="px-3 py-2 font-mono font-bold text-cyan-300 whitespace-nowrap">
                          {row.activityNumber}
                        </td>
                        <td className="px-3 py-2 font-mono font-bold text-white whitespace-nowrap">
                          {row.equipmentTag}
                        </td>
                        <td className="px-3 py-2 text-slate-300 truncate max-w-xs">{row.equipmentName || row.description}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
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
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-200 whitespace-nowrap">
                          {row.atpCode}
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-slate-400 whitespace-nowrap">
                          {row.plannedStartDate} → {row.plannedFinishDate}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              liveStatus === 'Completed–Pass' || liveStatus === 'Approved Pass'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/50'
                                : liveStatus === 'In Progress'
                                ? 'bg-cyan-950 text-cyan-300 border border-cyan-800/50'
                                : liveStatus === 'Submitted for Review'
                                ? 'bg-purple-950 text-purple-300 border border-purple-800/50'
                                : liveStatus === 'Failed' || liveStatus === 'Retest Required'
                                ? 'bg-red-950 text-red-300 border border-red-800/50'
                                : liveStatus === 'Assigned'
                                ? 'bg-blue-950 text-blue-300 border border-blue-800/50'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {liveStatus}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-300 text-[11px] whitespace-nowrap">{tech}</td>
                        <td className="px-3 py-2 font-mono text-[10px] text-slate-400 whitespace-nowrap">{sched}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-slate-800 px-6 py-3 bg-slate-950/60 text-xs text-slate-400">
              <div className="flex items-center space-x-2">
                <span>Displaying {items.length} of {total.toLocaleString()} activities.</span>
                <span className="font-mono text-[10px] text-cyan-400">All data synchronized in real-time via Cloud Firestore.</span>
              </div>
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Delete Selected Items Confirmation Modal */}
      {showBatchDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center space-x-3 text-red-400">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h3 className="text-base font-bold text-white">Delete Selected CAS Activities?</h3>
            </div>
            <p className="mt-3 text-xs text-slate-300 leading-relaxed">
              You are about to delete <strong className="text-white">{selectedTableIds.size}</strong> selected commissioning activities from the master schedule. Associated unexecuted assignments will also be removed.
            </p>
            <div className="mt-6 flex justify-end space-x-3">
              <button
                type="button"
                onClick={() => setShowBatchDeleteConfirm(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBatchDeleteSelected}
                disabled={isBatchDeleting}
                className="flex items-center space-x-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {isBatchDeleting ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Confirm Delete ({selectedTableIds.size})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear / Replace All Project CAS Modal */}
      {showClearProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-2xl border border-red-500/50 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="flex items-center space-x-3 text-red-400">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/20 text-red-400 border border-red-500/30">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Wipe &amp; Replace CAS Schedule</h3>
                <p className="text-xs text-red-300">
                  Target Project: {currentProject?.name || 'Active Project'}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-red-900/50 bg-red-950/20 p-4 text-xs text-slate-300 space-y-2">
              <p className="font-semibold text-white">
                Use this option when an updated CAS sheet has been issued and needs to completely replace the previous schedule.
              </p>
              <ul className="list-disc list-inside space-y-1 text-slate-400 text-[11px]">
                <li>All <strong className="text-white">{total.toLocaleString()}</strong> current CAS activities for this project will be deleted.</li>
                <li>Equipment dictionary items and unexecuted tasks for this project will be refreshed.</li>
                <li>You can then immediately upload your new revised CAS Excel/CSV sheet without duplicate activities or stale tags.</li>
              </ul>
            </div>

            <div className="flex justify-end space-x-3 pt-2">
              <button
                type="button"
                onClick={() => setShowClearProjectModal(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleWipeProjectCAS}
                disabled={clearingProjectCAS}
                className="flex items-center space-x-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50 shadow-lg shadow-red-600/30"
              >
                {clearingProjectCAS ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Clearing Schedule...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Yes, Wipe &amp; Clear All CAS Activities</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Master CAS Sheet Manager Modal (Edit / Add / Remove / Replace) */}
      {showSheetManagerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 backdrop-blur-md">
          <div className="relative flex max-h-[94vh] w-full max-w-5xl flex-col rounded-2xl border border-purple-500/50 bg-slate-900 shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4 bg-slate-950/80">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-400 border border-purple-500/30">
                  <Layers className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-base font-bold text-white">CAS Sheet Management Center</h3>
                    <span className="rounded bg-purple-950 px-2 py-0.5 text-[10px] font-mono text-purple-300 border border-purple-800/40">
                      Admin Control
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Project: <strong className="text-white">{currentProject?.name || 'All Projects'}</strong> • Total CAS Baseline: <strong className="text-cyan-300 font-mono">{total.toLocaleString()}</strong> activities
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSheetManagerModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center space-x-1 border-b border-slate-800 bg-slate-950/50 px-6 pt-3">
              <button
                type="button"
                onClick={() => setSheetManagerTab('replace')}
                className={`flex items-center space-x-2 border-b-2 px-4 py-2.5 text-xs font-bold transition-all ${
                  sheetManagerTab === 'replace'
                    ? 'border-purple-500 text-purple-300 bg-purple-950/20'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <RefreshCw className="h-3.5 w-3.5 text-purple-400" />
                <span>Replace with Updated CAS Sheet</span>
              </button>

              <button
                type="button"
                onClick={() => setSheetManagerTab('remove')}
                className={`flex items-center space-x-2 border-b-2 px-4 py-2.5 text-xs font-bold transition-all ${
                  sheetManagerTab === 'remove'
                    ? 'border-red-500 text-red-300 bg-red-950/20'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5 text-red-400" />
                <span>Remove / Delete CAS Activities</span>
              </button>

              <button
                type="button"
                onClick={() => setSheetManagerTab('edit')}
                className={`flex items-center space-x-2 border-b-2 px-4 py-2.5 text-xs font-bold transition-all ${
                  sheetManagerTab === 'edit'
                    ? 'border-indigo-500 text-indigo-300 bg-indigo-950/20'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Edit2 className="h-3.5 w-3.5 text-indigo-400" />
                <span>Bulk Edit CAS Activities</span>
              </button>

              <button
                type="button"
                onClick={() => setSheetManagerTab('add')}
                className={`flex items-center space-x-2 border-b-2 px-4 py-2.5 text-xs font-bold transition-all ${
                  sheetManagerTab === 'add'
                    ? 'border-emerald-500 text-emerald-300 bg-emerald-950/20'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Plus className="h-3.5 w-3.5 text-emerald-400" />
                <span>Add Activities to CAS</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* TAB 1: REPLACE WITH UPDATED CAS SHEET */}
              {sheetManagerTab === 'replace' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-purple-900/50 bg-purple-950/20 p-4 text-xs text-slate-300">
                    <p className="font-semibold text-purple-200">
                      If an updated contractual CAS sheet has been issued, use this option to delete the existing activities and replace them with the new sheet.
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      You can choose whether to replace all activities in the project, replace only selected activities, or filter by discipline/phase.
                    </p>
                  </div>

                  {/* File Upload Drop Zone */}
                  <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-purple-500/40 bg-slate-950/60 p-5 text-center">
                    <Upload className="h-7 w-7 text-purple-400 mb-2" />
                    <p className="text-xs font-semibold text-slate-200">Upload New Updated CAS Excel / CSV Sheet</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Supports .xlsx, .xls, and .csv formats with automatic column header detection
                    </p>
                    <label className="mt-3 cursor-pointer rounded-lg bg-purple-950/80 px-4 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-900 border border-purple-700/60 transition shadow">
                      <span>Browse New Sheet</span>
                      <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileChange} className="hidden" />
                    </label>
                    {importFile && (
                      <div className="mt-2 flex items-center space-x-2 text-xs text-cyan-300 font-mono font-medium">
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        <span>{importFile.name}</span>
                        <span className="rounded bg-cyan-950 px-2 py-0.5 text-[10px] text-cyan-300 border border-cyan-800/40">
                          {allParsedRows.length} activities parsed
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Pre-Addition Audit Metrics */}
                  {importAudit && (
                    <div className="rounded-xl border border-cyan-800/60 bg-cyan-950/30 p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-cyan-300 flex items-center space-x-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                          <span>New Sheet Readiness Audit:</span>
                        </span>
                        <span className="font-mono text-[10px] text-emerald-400 font-bold">
                          {importAudit.readyCount} of {importAudit.totalRows} activities ready
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                        <div className="bg-slate-900 p-2 rounded border border-slate-800">
                          <span className="text-slate-400 block text-[10px]">Total in Sheet:</span>
                          <span className="text-white font-bold">{importAudit.totalRows}</span>
                        </div>
                        <div className="bg-slate-900 p-2 rounded border border-slate-800">
                          <span className="text-slate-400 block text-[10px]">Ready to Import:</span>
                          <span className="text-emerald-400 font-bold">{importAudit.readyCount}</span>
                        </div>
                        <div className="bg-slate-900 p-2 rounded border border-slate-800">
                          <span className="text-slate-400 block text-[10px]">New Equipment:</span>
                          <span className="text-cyan-400 font-bold">+{importAudit.newEqCount}</span>
                        </div>
                        <div className="bg-slate-900 p-2 rounded border border-slate-800">
                          <span className="text-slate-400 block text-[10px]">Duplicates:</span>
                          <span className="text-amber-400 font-bold">{importAudit.duplicateCount}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Replacement & Deletion Selection Options */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
                    <label className="block text-xs font-bold text-white uppercase tracking-wider font-mono">
                      Choose Replacement &amp; Deletion Scope:
                    </label>

                    <div className="space-y-2.5">
                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-purple-900/40 bg-purple-950/10 hover:bg-purple-950/20 transition">
                        <input
                          type="radio"
                          name="replaceScope"
                          value="all"
                          checked={replaceScope === 'all'}
                          onChange={() => setReplaceScope('all')}
                          className="mt-0.5 h-4 w-4 text-purple-600 focus:ring-purple-500 cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-bold text-purple-200">
                            Complete Replacement (Wipe all {total} existing CAS activities in {currentProject?.name || 'project'})
                          </span>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Recommended when a new master CAS revision is issued. Deletes all old activities and regenerates the equipment dictionary strictly from the new sheet.
                          </p>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-slate-800 bg-slate-900/50 hover:bg-slate-800/40 transition">
                        <input
                          type="radio"
                          name="replaceScope"
                          value="selected"
                          checked={replaceScope === 'selected'}
                          onChange={() => setReplaceScope('selected')}
                          className="mt-0.5 h-4 w-4 text-purple-600 focus:ring-purple-500 cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-bold text-white">
                            Selective Replacement: Delete only the {selectedTableIds.size} selected activities
                          </span>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Only deletes the specific activities currently checked in the selection list, then adds rows from the new sheet.
                          </p>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-slate-800 bg-slate-900/50 hover:bg-slate-800/40 transition">
                        <input
                          type="radio"
                          name="replaceScope"
                          value="discipline"
                          checked={replaceScope === 'discipline'}
                          onChange={() => setReplaceScope('discipline')}
                          className="mt-0.5 h-4 w-4 text-purple-600 focus:ring-purple-500 cursor-pointer"
                        />
                        <div className="flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-white">
                              Discipline Replacement: Wipe only
                            </span>
                            <select
                              value={replaceDiscipline}
                              onChange={(e) => {
                                setReplaceDiscipline(e.target.value);
                                setReplaceScope('discipline');
                              }}
                              className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-white"
                            >
                              <option value="Mechanical">Mechanical</option>
                              <option value="Electrical">Electrical</option>
                              <option value="ICT">ICT</option>
                            </select>
                            <span className="text-xs text-slate-300">activities before adding new sheet</span>
                          </div>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-slate-800 bg-slate-900/50 hover:bg-slate-800/40 transition">
                        <input
                          type="radio"
                          name="replaceScope"
                          value="phase"
                          checked={replaceScope === 'phase'}
                          onChange={() => setReplaceScope('phase')}
                          className="mt-0.5 h-4 w-4 text-purple-600 focus:ring-purple-500 cursor-pointer"
                        />
                        <div className="flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-white">
                              Phase Replacement: Wipe only
                            </span>
                            <select
                              value={replacePhase}
                              onChange={(e) => {
                                setReplacePhase(e.target.value);
                                setReplaceScope('phase');
                              }}
                              className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-white"
                            >
                              <option value="ATP-01">ATP-01 (IAT)</option>
                              <option value="ATP-02">ATP-02 (Pre-Cx)</option>
                              <option value="ATP-03">ATP-03 (Cx / TAB)</option>
                              <option value="ATP-04">ATP-04 (Interface)</option>
                              <option value="ATP-05">ATP-05 (IST / C&amp;E)</option>
                            </select>
                            <span className="text-xs text-slate-300">activities before adding new sheet</span>
                          </div>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-slate-800 bg-slate-900/50 hover:bg-slate-800/40 transition">
                        <input
                          type="radio"
                          name="replaceScope"
                          value="append"
                          checked={replaceScope === 'append'}
                          onChange={() => setReplaceScope('append')}
                          className="mt-0.5 h-4 w-4 text-purple-600 focus:ring-purple-500 cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-bold text-white">
                            Append &amp; Merge (Do not delete existing activities)
                          </span>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Retains all current activities and only adds new unique items from the uploaded file.
                          </p>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Action Button */}
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleExecuteSheetReplacement}
                      disabled={replaceExecuting || allParsedRows.length === 0}
                      className="flex items-center space-x-2 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-purple-600/30 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 transition"
                    >
                      {replaceExecuting ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          <span>Replacing CAS Schedule...</span>
                        </>
                      ) : (
                        <>
                          <Layers className="h-4 w-4" />
                          <span>Execute CAS Sheet Replacement ({allParsedRows.length} Activities)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: REMOVE / DELETE ACTIVITIES */}
              {sheetManagerTab === 'remove' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-red-900/50 bg-red-950/20 p-4 text-xs text-slate-300">
                    <p className="font-semibold text-red-300">
                      Permanently delete commissioning activities from this project.
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Choose to delete all activities, delete specifically selected rows, or delete by trade discipline or ATP phase.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
                    <label className="block text-xs font-bold text-white uppercase tracking-wider font-mono">
                      Choose Deletion Scope:
                    </label>

                    <div className="space-y-2.5">
                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-red-900/40 bg-red-950/20 hover:bg-red-950/30 transition">
                        <input
                          type="radio"
                          name="deleteScope"
                          value="all"
                          checked={deleteScope === 'all'}
                          onChange={() => setDeleteScope('all')}
                          className="mt-0.5 h-4 w-4 text-red-600 focus:ring-red-500 cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-bold text-red-200">
                            Wipe ALL CAS Activities in {currentProject?.name || 'project'} ({total} activities)
                          </span>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Completely cleans the CAS schedule and equipment dictionary for this project so a new sheet can be uploaded.
                          </p>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-slate-800 bg-slate-900/50 hover:bg-slate-800/40 transition">
                        <input
                          type="radio"
                          name="deleteScope"
                          value="selected"
                          checked={deleteScope === 'selected'}
                          onChange={() => setDeleteScope('selected')}
                          className="mt-0.5 h-4 w-4 text-red-600 focus:ring-red-500 cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-bold text-white">
                            Delete Selected Activities ({selectedTableIds.size} currently checked)
                          </span>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Only deletes the activities that are selected using the checkboxes below.
                          </p>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-slate-800 bg-slate-900/50 hover:bg-slate-800/40 transition">
                        <input
                          type="radio"
                          name="deleteScope"
                          value="discipline"
                          checked={deleteScope === 'discipline'}
                          onChange={() => setDeleteScope('discipline')}
                          className="mt-0.5 h-4 w-4 text-red-600 focus:ring-red-500 cursor-pointer"
                        />
                        <div className="flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-white">Delete all activities in discipline:</span>
                            <select
                              value={deleteTargetDiscipline}
                              onChange={(e) => {
                                setDeleteTargetDiscipline(e.target.value);
                                setDeleteScope('discipline');
                              }}
                              className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-white"
                            >
                              <option value="Mechanical">Mechanical</option>
                              <option value="Electrical">Electrical</option>
                              <option value="ICT">ICT</option>
                            </select>
                          </div>
                        </div>
                      </label>

                      <label className="flex items-start space-x-3 cursor-pointer rounded-lg p-2.5 border border-slate-800 bg-slate-900/50 hover:bg-slate-800/40 transition">
                        <input
                          type="radio"
                          name="deleteScope"
                          value="phase"
                          checked={deleteScope === 'phase'}
                          onChange={() => setDeleteScope('phase')}
                          className="mt-0.5 h-4 w-4 text-red-600 focus:ring-red-500 cursor-pointer"
                        />
                        <div className="flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-white">Delete all activities in ATP Phase:</span>
                            <select
                              value={deleteTargetPhase}
                              onChange={(e) => {
                                setDeleteTargetPhase(e.target.value);
                                setDeleteScope('phase');
                              }}
                              className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-xs text-white"
                            >
                              <option value="ATP-01">ATP-01 (IAT)</option>
                              <option value="ATP-02">ATP-02 (Pre-Cx)</option>
                              <option value="ATP-03">ATP-03 (Cx / TAB)</option>
                              <option value="ATP-04">ATP-04 (Interface)</option>
                              <option value="ATP-05">ATP-05 (IST / C&amp;E)</option>
                            </select>
                          </div>
                        </div>
                      </label>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 pt-2">
                    <input
                      type="checkbox"
                      id="confirm-delete-checkbox"
                      checked={deleteConfirmChecked}
                      onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
                      className="h-4 w-4 rounded border-red-500 bg-slate-950 text-red-600 focus:ring-red-500 cursor-pointer"
                    />
                    <label htmlFor="confirm-delete-checkbox" className="text-xs text-slate-300 cursor-pointer">
                      I understand that deleting these activities will permanently remove them from the schedule and update the equipment dictionary.
                    </label>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleExecuteSheetDelete}
                      disabled={deleteExecuting || !deleteConfirmChecked}
                      className="flex items-center space-x-2 rounded-lg bg-red-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-red-600/30 hover:bg-red-500 disabled:opacity-50 transition"
                    >
                      {deleteExecuting ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          <span>Deleting Activities...</span>
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-4 w-4" />
                          <span>Confirm &amp; Delete CAS Activities</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: BULK EDIT ACTIVITIES */}
              {sheetManagerTab === 'edit' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-indigo-900/50 bg-indigo-950/20 p-4 text-xs text-slate-300">
                    <p className="font-semibold text-indigo-300">
                      Bulk Edit CAS Activities
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Apply changes across multiple activities at once (e.g. adjust planned dates, change discipline, or update system).
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-4">
                    <div className="flex items-center space-x-4">
                      <span className="text-xs font-bold text-white font-mono uppercase">Apply Edits To:</span>
                      <label className="flex items-center space-x-2 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="radio"
                          name="bulkEditScope"
                          value="selected"
                          checked={bulkEditScope === 'selected'}
                          onChange={() => setBulkEditScope('selected')}
                          className="text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span>Selected Activities ({selectedTableIds.size})</span>
                      </label>
                      <label className="flex items-center space-x-2 text-xs text-slate-200 cursor-pointer">
                        <input
                          type="radio"
                          name="bulkEditScope"
                          value="all"
                          checked={bulkEditScope === 'all'}
                          onChange={() => setBulkEditScope('all')}
                          className="text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span>All Activities in Project ({total})</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          Discipline (Trade)
                        </label>
                        <select
                          value={bulkDiscipline}
                          onChange={(e) => setBulkDiscipline(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="no_change">— No Change —</option>
                          <option value="Mechanical">Mechanical</option>
                          <option value="Electrical">Electrical</option>
                          <option value="ICT">ICT</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          ATP Testing Phase
                        </label>
                        <select
                          value={bulkAtpCode}
                          onChange={(e) => setBulkAtpCode(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="no_change">— No Change —</option>
                          <option value="ATP-01">ATP-01 (Installation Acceptance)</option>
                          <option value="ATP-02">ATP-02 (Pre-Commissioning)</option>
                          <option value="ATP-03">ATP-03 (Commissioning &amp; TAB)</option>
                          <option value="ATP-04">ATP-04 (Interface Testing)</option>
                          <option value="ATP-05">ATP-05 (Integrated Systems / IST)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          Planned Start Date (Optional)
                        </label>
                        <input
                          type="date"
                          value={bulkStartDate}
                          onChange={(e) => setBulkStartDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          Planned Finish Date (Optional)
                        </label>
                        <input
                          type="date"
                          value={bulkFinishDate}
                          onChange={(e) => setBulkFinishDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          Building / Location (Optional)
                        </label>
                        <input
                          type="text"
                          placeholder="Leave blank to keep existing"
                          value={bulkBuilding}
                          onChange={(e) => setBulkBuilding(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                          System / Service (Optional)
                        </label>
                        <input
                          type="text"
                          placeholder="Leave blank to keep existing"
                          value={bulkSystem}
                          onChange={(e) => setBulkSystem(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleExecuteBulkEdit}
                      disabled={bulkEditExecuting}
                      className="flex items-center space-x-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-500 disabled:opacity-50 transition"
                    >
                      {bulkEditExecuting ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          <span>Applying Edits...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          <span>Apply Bulk Updates ({bulkEditScope === 'selected' ? selectedTableIds.size : total} Activities)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 4: ADD NEW ACTIVITIES */}
              {sheetManagerTab === 'add' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-emerald-900/50 bg-emerald-950/20 p-4 text-xs text-slate-300">
                    <p className="font-semibold text-emerald-300">
                      Add Activities to Commissioning Activity Schedule
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Select your preferred method to expand the CAS baseline.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950 p-4 hover:border-emerald-500/50 transition">
                      <div>
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 mb-3">
                          <Plus className="h-5 w-5" />
                        </div>
                        <h4 className="text-sm font-bold text-white">Single Activity Entry</h4>
                        <p className="mt-1 text-xs text-slate-400">
                          Create an individual CAS baseline task with custom tag, dates, phase, and description.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSheetManagerModal(false);
                          handleOpenCreateModal();
                        }}
                        className="mt-4 flex items-center justify-center space-x-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 transition"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Single Activity</span>
                      </button>
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950 p-4 hover:border-cyan-500/50 transition">
                      <div>
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-400 mb-3">
                          <Upload className="h-5 w-5" />
                        </div>
                        <h4 className="text-sm font-bold text-white">Excel / CSV Batch Import</h4>
                        <p className="mt-1 text-xs text-slate-400">
                          Upload spreadsheet containing dozens or hundreds of commissioning activities.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSheetManagerModal(false);
                          setShowImportModal(true);
                          setImportResult(null);
                          setImportPreview([]);
                          setAllParsedRows([]);
                          setImportFile(null);
                        }}
                        className="mt-4 flex items-center justify-center space-x-1.5 rounded-lg bg-cyan-600 px-3 py-2 text-xs font-bold text-white hover:bg-cyan-500 transition"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Launch Excel Import</span>
                      </button>
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950 p-4 hover:border-amber-500/50 transition">
                      <div>
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400 mb-3">
                          <Sparkles className="h-5 w-5" />
                        </div>
                        <h4 className="text-sm font-bold text-white">Coverage Gap Resolution</h4>
                        <p className="mt-1 text-xs text-slate-400">
                          Automatically detect equipment missing required ATP phases and batch-add them with 1 click.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSheetManagerModal(false);
                          setActiveViewMode('gap-analysis');
                        }}
                        className="mt-4 flex items-center justify-center space-x-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-500 transition"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Open Gap Analysis</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Quick Interactive Selection List (Available across tabs so admin can toggle checkboxes) */}
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="flex items-center space-x-2">
                    <CheckSquare className="h-4 w-4 text-cyan-400" />
                    <h4 className="text-xs font-bold text-white font-mono uppercase tracking-wider">
                      Interactive Activity Selection ({selectedTableIds.size} selected)
                    </h4>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={selectAllMatchingInProject}
                      className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-slate-700 transition"
                    >
                      Select All Filtered ({total})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTableIds(new Set())}
                      className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-400 hover:bg-slate-700 hover:text-white transition"
                    >
                      Clear Selection
                    </button>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-800/80 bg-slate-900/60">
                  <table className="w-full text-left text-[11px]">
                    <thead className="sticky top-0 bg-slate-950 font-mono text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-2 px-3 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={items.length > 0 && items.every((i) => selectedTableIds.has(i.id))}
                            onChange={toggleSelectAllCurrentPage}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500 cursor-pointer"
                          />
                        </th>
                        <th className="py-2 px-3 font-semibold">Activity #</th>
                        <th className="py-2 px-3 font-semibold">Tag</th>
                        <th className="py-2 px-3 font-semibold">Description</th>
                        <th className="py-2 px-3 font-semibold">Discipline</th>
                        <th className="py-2 px-3 font-semibold">Phase</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50 text-slate-300">
                      {items.map((row) => (
                        <tr
                          key={row.id}
                          onClick={() => toggleSelectTableRow(row.id)}
                          className={`cursor-pointer hover:bg-slate-800/50 transition ${
                            selectedTableIds.has(row.id) ? 'bg-purple-950/20' : ''
                          }`}
                        >
                          <td className="py-1.5 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedTableIds.has(row.id)}
                              onChange={() => toggleSelectTableRow(row.id)}
                              className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500 cursor-pointer"
                            />
                          </td>
                          <td className="py-1.5 px-3 font-mono font-bold text-cyan-300">{row.activityNumber}</td>
                          <td className="py-1.5 px-3 font-mono text-white font-semibold">{row.equipmentTag}</td>
                          <td className="py-1.5 px-3 truncate max-w-xs">{row.description}</td>
                          <td className="py-1.5 px-3 whitespace-nowrap">
                            <span className="rounded px-1.5 py-0.5 text-[9px] font-semibold bg-slate-800 text-slate-300">
                              {row.discipline}
                            </span>
                          </td>
                          <td className="py-1.5 px-3 font-mono text-slate-400 whitespace-nowrap">{row.atpCode}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between border-t border-slate-800 px-6 py-3 bg-slate-950/80 text-xs text-slate-400">
              <span>{selectedTableIds.size} of {total} activities selected</span>
              <button
                type="button"
                onClick={() => setShowSheetManagerModal(false)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
