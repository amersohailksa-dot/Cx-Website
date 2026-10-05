import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit2,
  FolderKanban,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import { Project } from '../types';

export const ProjectsManager: React.FC = () => {
  const { user: currentUser, broadcastRefresh } = useAuth();
  const { projects: liveProjects, equipment: liveEquipment } = useRealtime();
  const isAdmin = currentUser?.role === 'admin';

  const [projects, setProjects] = useState<Project[]>([]);
  const [buildings, setBuildings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Live real-time sync when snapshot triggers
  useEffect(() => {
    if (liveProjects) {
      setProjects(liveProjects);
      setLoading(false);
    }
  }, [liveProjects]);

  // Add Project Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addCode, setAddCode] = useState('');
  const [addDesc, setAddDesc] = useState('');
  const [addClient, setAddClient] = useState('');
  const [addLocation, setAddLocation] = useState('Riyadh, Saudi Arabia');
  const [addLead, setAddLead] = useState(currentUser?.fullName || 'Amersohail (Lead CxA)');
  const [addBuildingName, setAddBuildingName] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Edit / Rename Project Modal
  const [editProj, setEditProj] = useState<Project | null>(null);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editClient, setEditClient] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editLead, setEditLead] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Project Confirmation Modal
  const [deleteProj, setDeleteProj] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [p, b] = await Promise.all([api.getProjects(), api.getBuildings()]);
      setProjects(p);
      setBuildings(b);
    } catch (err) {
      console.error('Failed to load project hierarchy:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);

    if (!addName.trim() || !addCode.trim()) {
      setAddError('Project Name and Project Code are required.');
      return;
    }

    setCreating(true);
    try {
      await api.createProject({
        name: addName.trim(),
        code: addCode.trim().toUpperCase(),
        description: addDesc.trim() || 'MEP Commissioning & Verification Project',
        client: addClient.trim() || 'Client Representative',
        location: addLocation.trim() || 'Saudi Arabia',
        leadCommissioningAgent: addLead.trim(),
        buildingName: addBuildingName.trim() || `${addName.trim()} Building`,
      });

      broadcastRefresh();
      setShowAddModal(false);
      setAddName('');
      setAddCode('');
      setAddDesc('');
      setAddClient('');
      setAddBuildingName('');
      await loadData();
    } catch (err: any) {
      setAddError(err.message || 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (p: Project) => {
    setEditProj(p);
    setEditName(p.name);
    setEditCode(p.code);
    setEditDesc(p.description);
    setEditClient(p.client);
    setEditLocation(p.location || 'Riyadh, Saudi Arabia');
    setEditLead(p.leadCommissioningAgent || '');
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editProj) return;
    setEditError(null);

    if (!editName.trim() || !editCode.trim()) {
      setEditError('Project Name and Code cannot be empty.');
      return;
    }

    setSavingEdit(true);
    try {
      await api.updateProject(editProj.id, {
        name: editName.trim(),
        code: editCode.trim().toUpperCase(),
        description: editDesc.trim(),
        client: editClient.trim(),
        location: editLocation.trim(),
        leadCommissioningAgent: editLead.trim(),
      });

      broadcastRefresh();
      setEditProj(null);
      await loadData();
    } catch (err: any) {
      setEditError(err.message || 'Failed to update project');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteSubmit = async () => {
    if (!deleteProj) return;
    setDeleteError(null);
    setDeleting(true);

    try {
      await api.deleteProject(deleteProj.id);
      broadcastRefresh();
      setDeleteProj(null);
      await loadData();
    } catch (err: any) {
      setDeleteError(err.message || 'Failed to delete project');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase">Projects Management</span>
              <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-800/40">
                Admin Exclusive Authority
              </span>
            </div>
            <h2 className="text-xl font-bold text-white tracking-tight sm:text-2xl mt-1">
              Multi-Project &amp; Building Commissioning
            </h2>
            <p className="text-xs text-slate-400">
              Admin has full authority to add, rename, edit, or remove projects. Each project is configured as an integrated single-building structure.
            </p>
          </div>

          {isAdmin && (
            <div className="flex items-center space-x-2">
              <button
                id="open-add-project-btn"
                onClick={() => {
                  setShowAddModal(true);
                  setAddError(null);
                }}
                className="flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 transition-all"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add New Project</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50">
          <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
        </div>
      ) : (
        <div className="space-y-5">
          {projects.map((proj) => {
            const projectBuildings = buildings.filter((b) => b.projectId === proj.id || !b.projectId);
            const rawProjEquipment = (liveEquipment || []).filter((e) => e.projectId === proj.id || (!e.projectId && projects.length === 1));
            const seenTags = new Set<string>();
            const projEquipment: typeof rawProjEquipment = [];
            for (const eq of rawProjEquipment) {
              const k = (eq.tag || '').trim().toUpperCase() || eq.id;
              if (k && !seenTags.has(k)) {
                seenTags.add(k);
                projEquipment.push(eq);
              }
            }
            const mechEquipment = projEquipment.filter((e) => e.discipline === 'Mechanical');
            const elecEquipment = projEquipment.filter((e) => e.discipline === 'Electrical');
            const ictEquipment = projEquipment.filter(
              (e) => e.discipline === 'ICT' || (e.discipline as any) === 'ICT & Life Safety' || (e.discipline as any) === 'ELV'
            );

            const mechCount = mechEquipment.length;
            const elecCount = elecEquipment.length;
            const ictCount = ictEquipment.length;
            const totalUnits = projEquipment.length;

            const mechSystems = Array.from(new Set(mechEquipment.map((e) => e.system || e.name).filter(Boolean))).slice(0, 4);
            const elecSystems = Array.from(new Set(elecEquipment.map((e) => e.system || e.name).filter(Boolean))).slice(0, 4);
            const ictSystems = Array.from(new Set(ictEquipment.map((e) => e.system || e.name).filter(Boolean))).slice(0, 4);

            return (
              <div
                key={proj.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-sm space-y-6"
              >
                {/* Project Header Bar */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-800 pb-5">
                  <div className="space-y-1.5">
                    <div className="flex items-center space-x-3">
                      <h3 className="text-xl font-bold text-white tracking-tight">{proj.name}</h3>
                      <span className="font-mono text-xs font-bold text-cyan-400 rounded-md bg-cyan-950 px-2.5 py-0.5 border border-cyan-800/40">
                        {proj.code}
                      </span>
                      <span className="text-[11px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/40 rounded px-2 py-0.5">
                        Active Commissioning
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">{proj.description}</p>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400 pt-1 font-mono">
                      <span>Client: <strong className="text-slate-200">{proj.client}</strong></span>
                      <span>•</span>
                      <span>Lead CxA: <strong className="text-cyan-300">{proj.leadCommissioningAgent}</strong></span>
                      <span>•</span>
                      <span className="flex items-center space-x-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        <span>{proj.location || 'Saudi Arabia'}</span>
                      </span>
                    </div>
                  </div>

                  {/* Admin Action Controls */}
                  {isAdmin && (
                    <div className="flex items-center space-x-2 shrink-0">
                      <button
                        onClick={() => openEditModal(proj)}
                        className="flex items-center space-x-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 hover:text-white border border-slate-700"
                        title="Rename or edit project details"
                      >
                        <Edit2 className="h-3.5 w-3.5 text-cyan-400" />
                        <span>Rename / Edit</span>
                      </button>

                      {projects.length > 1 && (
                        <button
                          onClick={() => {
                            setDeleteProj(proj);
                            setDeleteError(null);
                          }}
                          className="flex items-center space-x-1.5 rounded-lg bg-red-950/40 px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-900/60 hover:text-red-200 border border-red-800/30"
                          title="Delete project"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Single Building Structure Section */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono flex items-center space-x-2">
                      <Building2 className="h-4 w-4 text-cyan-400" />
                      <span>Single-Building Facility Structure</span>
                    </h4>
                    <span className="text-[11px] font-mono text-slate-400 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                      No separate buildings • Single consolidated facility
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {projectBuildings.map((b) => (
                      <div
                        key={b.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2 hover:border-slate-700 transition-all"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2">
                            <Building2 className="h-4 w-4 text-cyan-400" />
                            <h5 className="text-sm font-bold text-white">{b.name}</h5>
                          </div>
                          <span className="font-mono text-xs font-bold text-cyan-400 rounded bg-cyan-950 px-2 py-0.5 border border-cyan-800/40">
                            {b.code}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-400 border-t border-slate-800/60 pt-2">
                          <span>Facility Scope: <strong className="text-slate-200">{b.floors}</strong></span>
                          <span>Commissioning Zone: <strong className="text-cyan-300">All Levels</strong></span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Disciplines & Systems Breakdown */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                      Commissioning Disciplines &amp; Equipment Allocation
                    </h4>
                    <span className="text-xs font-mono font-bold text-cyan-400 bg-cyan-950/80 px-2.5 py-0.5 rounded border border-cyan-800/40">
                      Total: {totalUnits} Units in Scope
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {/* Mechanical */}
                    <div className="rounded-xl border border-blue-900/40 bg-blue-950/10 p-4 space-y-2">
                      <div className="flex items-center justify-between border-b border-blue-900/40 pb-2">
                        <span className="font-bold text-xs text-blue-300">Mechanical Systems</span>
                        <span className="text-[10px] font-mono text-blue-400 font-bold">{mechCount} units</span>
                      </div>
                      {mechCount === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-1">No mechanical units registered yet.</p>
                      ) : (
                        <ul className="text-xs text-slate-300 space-y-1">
                          {mechSystems.map((s, idx) => (
                            <li key={idx} className="truncate">• {s}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* Electrical */}
                    <div className="rounded-xl border border-amber-900/40 bg-amber-950/10 p-4 space-y-2">
                      <div className="flex items-center justify-between border-b border-amber-900/40 pb-2">
                        <span className="font-bold text-xs text-amber-300">Electrical Systems</span>
                        <span className="text-[10px] font-mono text-amber-400 font-bold">{elecCount} units</span>
                      </div>
                      {elecCount === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-1">No electrical units registered yet.</p>
                      ) : (
                        <ul className="text-xs text-slate-300 space-y-1">
                          {elecSystems.map((s, idx) => (
                            <li key={idx} className="truncate">• {s}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* ICT */}
                    <div className="rounded-xl border border-emerald-900/40 bg-emerald-950/10 p-4 space-y-2">
                      <div className="flex items-center justify-between border-b border-emerald-900/40 pb-2">
                        <span className="font-bold text-xs text-emerald-300">ICT Systems</span>
                        <span className="text-[10px] font-mono text-emerald-400 font-bold">{ictCount} units</span>
                      </div>
                      {ictCount === 0 ? (
                        <p className="text-[11px] text-slate-500 italic py-1">No ICT units registered yet.</p>
                      ) : (
                        <ul className="text-xs text-slate-300 space-y-1">
                          {ictSystems.map((s, idx) => (
                            <li key={idx} className="truncate">• {s}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Project Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <FolderKanban className="h-4 w-4 text-cyan-400" />
                <span>Add New Project</span>
              </h3>
              <button onClick={() => setShowAddModal(false)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {addError && (
              <div className="mt-3 flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <span>{addError}</span>
              </div>
            )}

            <form onSubmit={handleAddSubmit} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Project Name *</label>
                  <input
                    type="text"
                    value={addName}
                    onChange={(e) => setAddName(e.target.value)}
                    placeholder="e.g. KAFD Tower 4"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Project Code *</label>
                  <input
                    type="text"
                    value={addCode}
                    onChange={(e) => setAddCode(e.target.value.toUpperCase())}
                    placeholder="e.g. KAFD-04"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Project Description</label>
                <textarea
                  value={addDesc}
                  onChange={(e) => setAddDesc(e.target.value)}
                  placeholder="Summary of MEP commissioning scope, systems, and client requirements..."
                  rows={2}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Client / Owner</label>
                  <input
                    type="text"
                    value={addClient}
                    onChange={(e) => setAddClient(e.target.value)}
                    placeholder="e.g. KAFD Development Authority"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Lead Cx Agent</label>
                  <input
                    type="text"
                    value={addLead}
                    onChange={(e) => setAddLead(e.target.value)}
                    placeholder="e.g. Amersohail (Lead CxA)"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Project Location</label>
                  <input
                    type="text"
                    value={addLocation}
                    onChange={(e) => setAddLocation(e.target.value)}
                    placeholder="e.g. Riyadh, Saudi Arabia"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Consolidated Building Name</label>
                  <input
                    type="text"
                    value={addBuildingName}
                    onChange={(e) => setAddBuildingName(e.target.value)}
                    placeholder="e.g. KAFD Main Building"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-bold text-white hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename / Edit Project Modal */}
      {editProj && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center space-x-2">
                <Edit2 className="h-4 w-4 text-cyan-400" />
                <span>Rename &amp; Edit Project Details</span>
              </h3>
              <button onClick={() => setEditProj(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="mt-3 flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Project Name (Rename):
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-lg border border-cyan-500/50 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Project Code:</label>
                  <input
                    type="text"
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none font-mono"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Description:</label>
                <textarea
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Client / Owner:</label>
                  <input
                    type="text"
                    value={editClient}
                    onChange={(e) => setEditClient(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Lead Cx Agent:</label>
                  <input
                    type="text"
                    value={editLead}
                    onChange={(e) => setEditLead(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Location:</label>
                <input
                  type="text"
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end space-x-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditProj(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-bold text-white hover:bg-cyan-500 disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Project Modal */}
      {deleteProj && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-sm rounded-2xl border border-red-500/30 bg-slate-900 shadow-2xl p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center space-x-2">
                <Trash2 className="h-4 w-4 text-red-400" />
                <span>Delete Project</span>
              </h3>
              <button onClick={() => setDeleteProj(null)} className="rounded-lg p-1 text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            {deleteError && (
              <div className="mt-3 flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                <span>{deleteError}</span>
              </div>
            )}

            <p className="mt-4 text-xs text-slate-300 leading-relaxed">
              Are you sure you want to permanently remove project <strong className="text-white">{deleteProj.name}</strong> ({deleteProj.code})?
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              All linked building scopes and project definitions will be erased.
            </p>

            <div className="mt-5 flex justify-end space-x-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => setDeleteProj(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteSubmit}
                disabled={deleting}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-50"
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
