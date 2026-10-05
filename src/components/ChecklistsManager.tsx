import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  CheckSquare,
  Edit2,
  FileCheck,
  FileText,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { Checklist, ChecklistItem, Discipline } from '../types';

export const ChecklistsManager: React.FC = () => {
  const { user, broadcastRefresh, triggerRefresh } = useAuth();
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCl, setSelectedCl] = useState<Checklist | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDiscipline, setFilterDiscipline] = useState<string>('All');

  // New Checklist Form State
  const [showNewModal, setShowNewModal] = useState(false);
  const [title, setTitle] = useState('');
  const [discipline, setDiscipline] = useState<Discipline>('Mechanical');
  const [equipmentTypeName, setEquipmentTypeName] = useState('');
  const [atpCode, setAtpCode] = useState<'ATP-01' | 'ATP-02' | 'ATP-03' | 'ATP-04' | 'ATP-05'>('ATP-02');
  const [items, setItems] = useState<
    { description: string; acceptanceCriteria: string; responseType: 'boolean' | 'measurement' | 'both'; unit?: string; minValue?: number; maxValue?: number; mandatory: boolean }[]
  >([
    {
      description: 'Physical installation, levelling and anti-vibration mount integrity',
      acceptanceCriteria: 'Rigid base, isolator springs 25mm deflection, level within ±1mm',
      responseType: 'boolean',
      mandatory: true,
    },
    {
      description: 'Full-load running current and phase unbalance measurement',
      acceptanceCriteria: 'Running current under nameplate F.L.A. and voltage phase unbalance < 2%',
      responseType: 'both',
      unit: 'A',
      minValue: 0,
      maxValue: 120,
      mandatory: true,
    },
  ]);

  // Edit Checklist Form State
  const [showEditModal, setShowEditModal] = useState(false);
  const [editId, setEditId] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDiscipline, setEditDiscipline] = useState<Discipline>('Mechanical');
  const [editEquipmentTypeName, setEditEquipmentTypeName] = useState('');
  const [editAtpCode, setEditAtpCode] = useState<'ATP-01' | 'ATP-02' | 'ATP-03' | 'ATP-04' | 'ATP-05'>('ATP-02');
  const [editRevision, setEditRevision] = useState('1.0');
  const [editItems, setEditItems] = useState<
    { id: string; description: string; acceptanceCriteria: string; responseType: 'boolean' | 'measurement' | 'both'; unit?: string; minValue?: number; maxValue?: number; mandatory: boolean }[]
  >([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadChecklists = async () => {
    try {
      setLoading(true);
      const data = await api.getChecklists();
      setChecklists(data);
      if (data.length > 0) {
        if (!selectedCl) {
          setSelectedCl(data[0]);
        } else {
          const match = data.find((c) => c.id === selectedCl.id);
          setSelectedCl(match || data[0]);
        }
      }
    } catch (err) {
      console.error('Failed to load checklists:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChecklists();
  }, [triggerRefresh]);

  const filteredChecklists = checklists.filter((cl) => {
    if (filterDiscipline !== 'All' && cl.discipline !== filterDiscipline) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchTitle = cl.title?.toLowerCase().includes(q);
      const matchAtp = cl.atpCode?.toLowerCase().includes(q);
      const matchType = cl.equipmentTypeName?.toLowerCase().includes(q);
      return matchTitle || matchAtp || matchType;
    }
    return true;
  });

  const addItemRow = () => {
    setItems((prev) => [
      ...prev,
      {
        description: 'New verification item',
        acceptanceCriteria: 'Meets project technical specification & IFC drawings',
        responseType: 'boolean',
        mandatory: true,
      },
    ]);
  };

  const removeItemRow = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCreateChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !equipmentTypeName.trim()) {
      alert('Please fill out checklist title and equipment type.');
      return;
    }

    try {
      const formattedItems: ChecklistItem[] = items.map((it, idx) => ({
        id: `item-${Date.now()}-${idx}`,
        order: idx + 1,
        description: it.description,
        acceptanceCriteria: it.acceptanceCriteria,
        responseType: it.responseType,
        unit: it.unit,
        minValue: it.minValue,
        maxValue: it.maxValue,
        mandatory: it.mandatory,
      }));

      const newCl = await api.createChecklist({
        title,
        discipline,
        equipmentTypeName,
        atpCode,
        items: formattedItems,
      });

      broadcastRefresh();
      setShowNewModal(false);
      await loadChecklists();
      setSelectedCl(newCl);
    } catch (err: any) {
      alert(err.message || 'Failed to create checklist');
    }
  };

  const openEditModal = (cl: Checklist) => {
    setEditId(cl.id);
    setEditTitle(cl.title || '');
    setEditDiscipline((cl.discipline as Discipline) || 'Mechanical');
    setEditEquipmentTypeName(cl.equipmentTypeName || '');
    setEditAtpCode((cl.atpCode as any) || 'ATP-02');
    setEditRevision(cl.revision || '1.0');
    setEditItems(
      (cl.items || []).map((it, idx) => ({
        id: it.id || `item-${Date.now()}-${idx}`,
        description: it.description || '',
        acceptanceCriteria: it.acceptanceCriteria || '',
        responseType: (it.responseType as any) || 'boolean',
        unit: it.unit || '',
        minValue: it.minValue,
        maxValue: it.maxValue,
        mandatory: it.mandatory !== false,
      }))
    );
    setEditError(null);
    setShowEditModal(true);
  };

  const addEditItemRow = () => {
    setEditItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${prev.length}`,
        description: 'New verification item',
        acceptanceCriteria: 'Meets project technical specification & IFC drawings',
        responseType: 'boolean',
        mandatory: true,
      },
    ]);
  };

  const removeEditItemRow = (idx: number) => {
    setEditItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const moveEditItem = (idx: number, direction: 'up' | 'down') => {
    setEditItems((prev) => {
      const next = [...prev];
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= next.length) return prev;
      const temp = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = temp;
      return next;
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTitle.trim() || !editEquipmentTypeName.trim()) {
      setEditError('Please fill out checklist title and applicable equipment type.');
      return;
    }
    if (editItems.length === 0) {
      setEditError('Checklist must contain at least one criteria item.');
      return;
    }

    try {
      setSavingEdit(true);
      setEditError(null);
      const formattedItems: ChecklistItem[] = editItems.map((it, idx) => ({
        id: it.id || `item-${Date.now()}-${idx}`,
        order: idx + 1,
        description: it.description.trim(),
        acceptanceCriteria: it.acceptanceCriteria.trim(),
        responseType: it.responseType,
        unit: it.unit?.trim() || undefined,
        minValue: it.minValue !== undefined && it.minValue !== null && String(it.minValue).trim() !== '' ? Number(it.minValue) : undefined,
        maxValue: it.maxValue !== undefined && it.maxValue !== null && String(it.maxValue).trim() !== '' ? Number(it.maxValue) : undefined,
        mandatory: it.mandatory !== false,
      }));

      const updated = await api.updateChecklist(editId, {
        title: editTitle.trim(),
        discipline: editDiscipline,
        equipmentTypeName: editEquipmentTypeName.trim(),
        atpCode: editAtpCode,
        revision: editRevision.trim() || '1.0',
        items: formattedItems,
      });

      setChecklists((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setSelectedCl(updated);
      broadcastRefresh();
      setShowEditModal(false);
    } catch (err: any) {
      setEditError(err.message || 'Failed to update checklist protocol');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteChecklist = async () => {
    if (!selectedCl) return;
    try {
      setDeleting(true);
      await api.deleteChecklist(selectedCl.id);
      const remaining = checklists.filter((c) => c.id !== selectedCl.id);
      setChecklists(remaining);
      setSelectedCl(remaining[0] || null);
      setDeleteConfirmOpen(false);
      broadcastRefresh();
    } catch (err: any) {
      alert(err.message || 'Failed to delete checklist');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 pb-16">
      {/* Left Column: Checklists Registry */}
      <div className="lg:col-span-4 space-y-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Reference Checklists</h3>
              <p className="text-xs text-slate-400">
                {checklists.length} Commissioning Verification Protocols
              </p>
            </div>
            {user?.role === 'admin' && (
              <button
                onClick={() => setShowNewModal(true)}
                className="flex items-center space-x-1 rounded-lg bg-cyan-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-cyan-500 transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New Protocol</span>
              </button>
            )}
          </div>

          {/* Search & Discipline Filter */}
          <div className="mt-3 space-y-2 border-b border-slate-800/80 pb-3">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search protocol (e.g. ATP-01, AHU)..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5">
              {['All', 'Mechanical', 'Electrical', 'ICT'].map((d) => (
                <button
                  key={d}
                  onClick={() => setFilterDiscipline(d)}
                  className={`flex-1 rounded py-1 text-[11px] font-semibold transition ${
                    filterDiscipline === d ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {loading ? (
              <div className="flex h-36 items-center justify-center">
                <RefreshCw className="h-5 w-5 animate-spin text-cyan-400" />
              </div>
            ) : filteredChecklists.length === 0 ? (
              <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-6 text-center text-xs text-slate-500">
                No matching protocols found.
              </div>
            ) : (
              filteredChecklists.map((cl) => (
                <div
                  key={cl.id}
                  onClick={() => setSelectedCl(cl)}
                  className={`cursor-pointer rounded-xl border p-3 transition-all ${
                    selectedCl?.id === cl.id
                      ? 'border-cyan-500/80 bg-cyan-950/25 ring-1 ring-cyan-500/50'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-300 border border-cyan-800/40">
                      {cl.atpCode}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">Rev: {cl.revision}</span>
                  </div>
                  <h4 className="mt-1 text-xs font-semibold text-white line-clamp-1">{cl.title}</h4>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>{cl.discipline}</span>
                    <span>{cl.items?.length || 0} criteria items</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Checklist Inspection & Item Tolerances */}
      <div className="lg:col-span-8 space-y-4">
        {!selectedCl ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-12 text-center text-xs text-slate-500">
            Select a checklist from the list to view items, acceptance limits, and tolerance ranges.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-5">
            {/* Header info */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center space-x-2">
                  <span className="font-mono text-xs font-bold text-cyan-400">{selectedCl.atpCode}</span>
                  <span className="text-slate-600">•</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                    {selectedCl.discipline}
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                    Applicable: {selectedCl.equipmentTypeName}
                  </span>
                </div>
                <h3 className="mt-1 text-lg font-bold text-white tracking-tight">{selectedCl.title}</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Created by {selectedCl.createdByName || 'Admin'} on {new Date(selectedCl.createdAt).toLocaleDateString()}. Revision {selectedCl.revision}.
                </p>
              </div>

              {user?.role === 'admin' && (
                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    onClick={() => openEditModal(selectedCl)}
                    className="flex items-center space-x-1.5 rounded-lg bg-cyan-600/20 border border-cyan-500/40 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-600/30 hover:text-white transition"
                    title="Edit Protocol and Criteria Items"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    <span>Edit Protocol</span>
                  </button>

                  <button
                    onClick={() => setDeleteConfirmOpen(true)}
                    className="flex items-center space-x-1 rounded-lg bg-rose-950/40 border border-rose-800/40 px-2.5 py-1.5 text-xs font-semibold text-rose-400 hover:bg-rose-900/60 hover:text-rose-200 transition"
                    title="Delete Protocol"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Checklist Items Table */}
            <div>
              <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
                Protocol Criteria &amp; Measurement Thresholds ({(selectedCl.items || []).length} items)
              </h4>

              <div className="space-y-3">
                {(selectedCl.items || []).map((item, idx) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs space-y-2"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-start space-x-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-800 font-mono text-[10px] font-bold text-cyan-400">
                          {idx + 1}
                        </span>
                        <div>
                          <div className="font-semibold text-slate-200">{item.description}</div>
                          <div className="mt-0.5 text-slate-400">
                            <strong className="text-slate-300">Acceptance Criteria:</strong> {item.acceptanceCriteria}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          item.responseType === 'both'
                            ? 'bg-purple-950 text-purple-300'
                            : item.responseType === 'measurement'
                            ? 'bg-blue-950 text-blue-300'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {item.responseType}
                      </span>
                    </div>

                    {(item.unit || item.minValue !== undefined || item.maxValue !== undefined) && (
                      <div className="flex items-center space-x-3 rounded-lg bg-slate-900 px-3 py-1.5 font-mono text-[11px] text-cyan-400">
                        <span>Unit: <strong>{item.unit || 'N/A'}</strong></span>
                        {item.minValue !== undefined && <span>Min Limit: {item.minValue}</span>}
                        {item.maxValue !== undefined && <span>Max Limit: {item.maxValue}</span>}
                        <span className="text-emerald-400 font-semibold">Tolerances active</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* New Checklist Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <h3 className="text-base font-bold text-white">Create Digital Commissioning Checklist</h3>
              <button onClick={() => setShowNewModal(false)} className="rounded-lg p-1.5 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateChecklist} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Checklist Title:</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Air Handling Unit Pre-Commissioning Protocol"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Discipline:</label>
                  <select
                    value={discipline}
                    onChange={(e) => setDiscipline(e.target.value as Discipline)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="Mechanical">Mechanical</option>
                    <option value="Electrical">Electrical</option>
                    <option value="ICT">ICT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Target Equipment Type:</label>
                  <input
                    type="text"
                    value={equipmentTypeName}
                    onChange={(e) => setEquipmentTypeName(e.target.value)}
                    placeholder="e.g. AHU, CHILLER, MDB"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">ATP Code:</label>
                  <select
                    value={atpCode}
                    onChange={(e) => setAtpCode(e.target.value as any)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="ATP-01">ATP-01 (IAT)</option>
                    <option value="ATP-02">ATP-02 (Pre-Cx)</option>
                    <option value="ATP-03">ATP-03 (Cx/TAB)</option>
                    <option value="ATP-04">ATP-04 (Interface)</option>
                    <option value="ATP-05">ATP-05 (C&amp;E/IST)</option>
                  </select>
                </div>
              </div>

              {/* Items Builder */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold text-white uppercase tracking-wider font-mono">
                    Checklist Verification Items ({items.length})
                  </label>
                  <button
                    type="button"
                    onClick={addItemRow}
                    className="flex items-center space-x-1 rounded bg-slate-800 px-2 py-1 text-xs text-cyan-300 hover:bg-slate-700"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Item</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {items.map((it, idx) => (
                    <div key={idx} className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-cyan-400 font-bold">Item #{idx + 1}</span>
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeItemRow(idx)}
                            className="text-red-400 hover:text-red-300 text-[11px]"
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      <input
                        type="text"
                        value={it.description}
                        onChange={(e) => {
                          const updated = [...items];
                          updated[idx].description = e.target.value;
                          setItems(updated);
                        }}
                        placeholder="Description of item check..."
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                        required
                      />

                      <input
                        type="text"
                        value={it.acceptanceCriteria}
                        onChange={(e) => {
                          const updated = [...items];
                          updated[idx].acceptanceCriteria = e.target.value;
                          setItems(updated);
                        }}
                        placeholder="Specific acceptance criteria..."
                        className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                        required
                      />

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-0.5">Response Type:</label>
                          <select
                            value={it.responseType}
                            onChange={(e) => {
                              const updated = [...items];
                              updated[idx].responseType = e.target.value as any;
                              setItems(updated);
                            }}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                          >
                            <option value="boolean">Pass / Fail only</option>
                            <option value="measurement">Numeric Measurement</option>
                            <option value="both">Pass/Fail + Measurement</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] text-slate-400 block mb-0.5">Unit (e.g. °C, A, Pa):</label>
                          <input
                            type="text"
                            value={it.unit || ''}
                            onChange={(e) => {
                              const updated = [...items];
                              updated[idx].unit = e.target.value;
                              setItems(updated);
                            }}
                            placeholder="Unit"
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                          />
                        </div>
                        <div className="flex space-x-1">
                          <div>
                            <label className="text-[10px] text-slate-400 block mb-0.5">Min Limit:</label>
                            <input
                              type="number"
                              value={it.minValue !== undefined ? it.minValue : ''}
                              onChange={(e) => {
                                const updated = [...items];
                                updated[idx].minValue = e.target.value ? Number(e.target.value) : undefined;
                                setItems(updated);
                              }}
                              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block mb-0.5">Max Limit:</label>
                            <input
                              type="number"
                              value={it.maxValue !== undefined ? it.maxValue : ''}
                              onChange={(e) => {
                                const updated = [...items];
                                updated[idx].maxValue = e.target.value ? Number(e.target.value) : undefined;
                                setItems(updated);
                              }}
                              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-bold text-white hover:from-cyan-400 hover:to-blue-500"
                >
                  Save Checklist Protocol
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Checklist Modal (Admin Authority) */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center space-x-2">
                <Edit2 className="h-5 w-5 text-cyan-400" />
                <h3 className="text-base font-bold text-white">Edit Commissioning Protocol</h3>
              </div>
              <button
                onClick={() => setShowEditModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="mx-6 mt-4 flex items-start space-x-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Checklist Protocol Title *
                  </label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder="e.g. Air Handling Unit Installation & Pre-Commissioning Protocol"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Discipline *</label>
                  <select
                    value={editDiscipline}
                    onChange={(e) => setEditDiscipline(e.target.value as Discipline)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    <option value="Mechanical">Mechanical</option>
                    <option value="Electrical">Electrical</option>
                    <option value="ICT">ICT</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">ATP Stage Code *</label>
                  <select
                    value={editAtpCode}
                    onChange={(e) => setEditAtpCode(e.target.value as any)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
                  >
                    <option value="ATP-01">ATP-01 (Installation Acceptance - IAT)</option>
                    <option value="ATP-02">ATP-02 (Pre-Commissioning - Pre-Cx)</option>
                    <option value="ATP-03">ATP-03 (Commissioning &amp; TAB - Cx)</option>
                    <option value="ATP-04">ATP-04 (Interface Verification)</option>
                    <option value="ATP-05">ATP-05 (Cause &amp; Effect / IST)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Applicable Equipment Type *
                  </label>
                  <input
                    type="text"
                    value={editEquipmentTypeName}
                    onChange={(e) => setEditEquipmentTypeName(e.target.value)}
                    placeholder="e.g. Air Handling Unit (AHU), Transformer (TX)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Protocol Revision</label>
                  <input
                    type="text"
                    value={editRevision}
                    onChange={(e) => setEditRevision(e.target.value)}
                    placeholder="e.g. 1.0, 2.1, B"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
                  />
                </div>
              </div>

              {/* Items Section */}
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                    Protocol Criteria Items ({editItems.length})
                  </h4>
                  <button
                    type="button"
                    onClick={addEditItemRow}
                    className="flex items-center space-x-1 rounded bg-cyan-600/30 border border-cyan-500/40 px-2.5 py-1 text-xs font-semibold text-cyan-300 hover:bg-cyan-600 hover:text-white transition"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Item</span>
                  </button>
                </div>

                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {editItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="flex h-5 w-5 items-center justify-center rounded bg-slate-800 font-mono text-[10px] font-bold text-cyan-400">
                          {idx + 1}
                        </span>
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => moveEditItem(idx, 'up')}
                            disabled={idx === 0}
                            className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"
                            title="Move Up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveEditItem(idx, 'down')}
                            disabled={idx === editItems.length - 1}
                            className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"
                            title="Move Down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEditItemRow(idx)}
                            className="rounded p-1 text-rose-400 hover:bg-rose-950/40"
                            title="Remove Item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-slate-400 mb-0.5">Description *</label>
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, description: val } : it))
                              );
                            }}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                            placeholder="Verification parameter or inspection procedure"
                            required
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] text-slate-400 mb-0.5">Acceptance Criteria *</label>
                          <input
                            type="text"
                            value={item.acceptanceCriteria}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, acceptanceCriteria: val } : it))
                              );
                            }}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                            placeholder="Expected test outcome, IFC drawing tolerance or spec limits"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] text-slate-400 mb-0.5">Response Type</label>
                          <select
                            value={item.responseType}
                            onChange={(e) => {
                              const val = e.target.value as any;
                              setEditItems((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, responseType: val } : it))
                              );
                            }}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                          >
                            <option value="boolean">Pass / Fail (Visual &amp; Function)</option>
                            <option value="measurement">Quantitative Measurement Only</option>
                            <option value="both">Both (Measurement + Pass/Fail)</option>
                          </select>
                        </div>

                        <div className="flex items-center space-x-2 pt-4">
                          <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={item.mandatory}
                              onChange={(e) => {
                                const val = e.target.checked;
                                setEditItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, mandatory: val } : it))
                                );
                              }}
                              className="rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                            />
                            <span>Mandatory Criteria</span>
                          </label>
                        </div>

                        {(item.responseType === 'measurement' || item.responseType === 'both') && (
                          <div className="sm:col-span-2 grid grid-cols-3 gap-2 rounded-lg bg-slate-900/60 p-2.5 border border-slate-800">
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-0.5">Unit (e.g. A, V, CFM)</label>
                              <input
                                type="text"
                                value={item.unit || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditItems((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, unit: val } : it))
                                  );
                                }}
                                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white font-mono focus:border-cyan-500 focus:outline-none"
                                placeholder="A"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-0.5">Min Limit</label>
                              <input
                                type="number"
                                step="any"
                                value={item.minValue ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value === '' ? undefined : Number(e.target.value);
                                  setEditItems((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, minValue: val } : it))
                                  );
                                }}
                                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white font-mono focus:border-cyan-500 focus:outline-none"
                                placeholder="0"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-400 mb-0.5">Max Limit</label>
                              <input
                                type="number"
                                step="any"
                                value={item.maxValue ?? ''}
                                onChange={(e) => {
                                  const val = e.target.value === '' ? undefined : Number(e.target.value);
                                  setEditItems((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, maxValue: val } : it))
                                  );
                                }}
                                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white font-mono focus:border-cyan-500 focus:outline-none"
                                placeholder="100"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-bold text-white hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50"
                >
                  {savingEdit ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving Protocol...</span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Save Protocol Changes</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmOpen && selectedCl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center space-x-3 text-rose-400">
              <AlertTriangle className="h-6 w-6" />
              <h3 className="text-base font-bold text-white">Delete Protocol Template?</h3>
            </div>
            <p className="mt-3 text-xs text-slate-300 leading-relaxed">
              Are you sure you want to permanently remove <strong className="text-white">"{selectedCl.title}"</strong> ({selectedCl.atpCode})? This action cannot be undone.
            </p>
            <div className="mt-6 flex justify-end space-x-3">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteChecklist}
                disabled={deleting}
                className="flex items-center space-x-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {deleting ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Confirm Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
