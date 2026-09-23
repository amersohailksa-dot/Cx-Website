import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  Filter,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { CASActivity, Discipline, EquipmentItem, TaskAssignment } from '../types';

interface EquipmentViewerProps {
  onAssignEquipment?: (equipmentId: string) => void;
}

export const EquipmentViewer: React.FC<EquipmentViewerProps> = ({ onAssignEquipment }) => {
  const { selectedProjectId, projects, triggerRefresh } = useAuth();
  const [equipmentList, setEquipmentList] = useState<EquipmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('All');
  const [systemFilter, setSystemFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [displayLimit, setDisplayLimit] = useState<number>(100);

  // Selected Equipment Drawer
  const [selectedEqId, setSelectedEqId] = useState<string | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<{
    equipment: EquipmentItem;
    cas: CASActivity[];
    assignments: TaskAssignment[];
  } | null>(null);
  const [loadingDrawer, setLoadingDrawer] = useState(false);

  const activeProject = projects.find((p) => p.id === selectedProjectId) || {
    id: selectedProjectId,
    name: selectedProjectId === 'prj-02' ? 'Riyadh Metro Line 3 Depot' : selectedProjectId === 'prj-03' ? 'Red Sea Luxury Resort' : 'KAFD',
  };

  const loadEquipment = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.getEquipment({
        projectId: selectedProjectId !== 'All' ? selectedProjectId : undefined,
        discipline: disciplineFilter !== 'All' ? disciplineFilter : undefined,
        search: search.trim() ? search.trim() : undefined,
      });
      setEquipmentList(data);
    } catch (err: any) {
      console.error('Failed to load equipment:', err);
      setError(err.message || 'Failed to load equipment list');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEquipment();
  }, [selectedProjectId, disciplineFilter, search, triggerRefresh]);

  const handleDisciplineChange = (d: string) => {
    setDisciplineFilter(d);
    setSystemFilter('All');
    setDisplayLimit(100);
  };

  const openDrawer = async (eqId: string) => {
    setSelectedEqId(eqId);
    try {
      setLoadingDrawer(true);
      const res = await api.getEquipmentDetails(eqId);
      setSelectedDetails(res);
    } catch (err) {
      console.error('Failed to load equipment details:', err);
    } finally {
      setLoadingDrawer(false);
    }
  };

  const closeDrawer = () => {
    setSelectedEqId(null);
    setSelectedDetails(null);
  };

  // Unique systems for filtering
  const systems = Array.from(new Set(equipmentList.map((e) => e.system)));

  const filteredEquipment = equipmentList.filter((e) => {
    if (systemFilter !== 'All' && e.system !== systemFilter) return false;
    if (statusFilter !== 'All' && e.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-4 pb-16">
      {/* Header & Filter Bar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase">Master Equipment Dictionary</span>
              <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-800/40">
                {activeProject.name}
              </span>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                {equipmentList.length} Units in Scope
              </span>
            </div>
            <h2 className="text-lg font-bold text-white tracking-tight sm:text-xl">
              Equipment Dictionary &amp; Full ATP Lifecycle
            </h2>
            <p className="text-xs text-slate-400">
              Project-isolated equipment tracking with equipment-wise commissioning progress and color-coded ATP status (Pass = Green, Fail = Red, Testing = Amber, Planned = Slate).
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={loadEquipment}
              className="flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
          {/* Search by Tag or Name */}
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tag (e.g. AHU-001, FCU, CHILLER)..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {/* Discipline Filter */}
          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-1">
            {['All', 'Mechanical', 'Electrical', 'ICT'].map((d) => (
              <button
                key={d}
                onClick={() => handleDisciplineChange(d)}
                className={`flex-1 rounded-md py-1 text-xs font-semibold transition-all ${
                  disciplineFilter === d ? 'bg-cyan-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          {/* System Filter */}
          <div>
            <select
              value={systemFilter}
              onChange={(e) => setSystemFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="All">All Systems ({systems.length})</option>
              {systems.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="All">All Statuses</option>
              <option value="Planned">Planned</option>
              <option value="Testing">Testing / In Progress</option>
              <option value="Passed">Passed (Complete)</option>
              <option value="Failed">Failed / Corrective</option>
            </select>
          </div>
        </div>
      </div>

      {/* Equipment Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex h-64 items-center justify-center">
            <div className="flex flex-col items-center space-y-2">
              <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
              <span className="text-xs font-mono text-slate-400">Loading equipment dictionary...</span>
            </div>
          </div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-red-400 flex flex-col items-center justify-center">
            <AlertCircle className="h-6 w-6 mb-2 text-red-400" />
            <span>{error}</span>
          </div>
        ) : filteredEquipment.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500">
            No equipment units match the selected filters in {activeProject.name}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 font-mono text-[11px] uppercase text-slate-400">
                  <th className="px-4 py-3 font-semibold">Tag</th>
                  <th className="px-4 py-3 font-semibold">Equipment Name</th>
                  <th className="px-4 py-3 font-semibold">Discipline</th>
                  <th className="px-4 py-3 font-semibold">System</th>
                  <th className="px-4 py-3 font-semibold">Location</th>
                  <th className="px-4 py-3 font-semibold">Overall Status</th>
                  <th className="px-4 py-3 font-semibold">Progress Status</th>
                  <th className="px-4 py-3 font-semibold">ATP Phases (Pass/Fail)</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredEquipment.slice(0, displayLimit).map((eq) => {
                  const phases = eq.atpPhases || ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
                  const progress = eq.progressPercent ?? 0;
                  const passed = eq.passedPhases ?? 0;
                  const total = eq.totalPhases ?? phases.length;

                  return (
                    <tr
                      key={eq.id}
                      onClick={() => openDrawer(eq.id)}
                      className="cursor-pointer hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-white">
                        <span className="text-cyan-400">{eq.tag}</span>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-200">{eq.name}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            eq.discipline === 'Mechanical'
                              ? 'bg-blue-950 text-blue-300 border border-blue-800/40'
                              : eq.discipline === 'Electrical'
                              ? 'bg-amber-950 text-amber-300 border border-amber-800/40'
                              : 'bg-emerald-950 text-emerald-300 border border-emerald-800/40'
                          }`}
                        >
                          {eq.discipline}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{eq.system}</td>
                      <td className="px-4 py-3 text-slate-400 font-mono text-[11px]">
                        {eq.buildingName || 'Building'} • {eq.floor || 'Level 1'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider font-mono border ${
                            eq.status === 'Passed'
                              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50'
                              : eq.status === 'Failed'
                              ? 'bg-rose-950/80 text-rose-300 border-rose-500/50'
                              : eq.status === 'Testing'
                              ? 'bg-amber-950/80 text-amber-300 border-amber-500/50'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {eq.status || 'Planned'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="w-28 space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-mono">
                            <span
                              className={`font-bold ${
                                progress === 100
                                  ? 'text-emerald-400'
                                  : progress > 0
                                  ? 'text-cyan-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {progress}%
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {passed}/{total}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full rounded-full transition-all ${
                                progress === 100
                                  ? 'bg-emerald-500'
                                  : progress > 0
                                  ? 'bg-cyan-500'
                                  : 'bg-slate-700'
                              }`}
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {phases.map((phase) => {
                            const phaseStatus = eq.atpStatusMap?.[phase] || 'Planned';
                            const colorClass =
                              phaseStatus === 'Passed'
                                ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/50 shadow-sm'
                                : phaseStatus === 'Failed'
                                ? 'bg-rose-950/80 text-rose-300 border border-rose-500/50 shadow-sm'
                                : phaseStatus === 'Testing'
                                ? 'bg-amber-950/80 text-amber-300 border border-amber-500/50 animate-pulse'
                                : 'bg-slate-800/80 text-slate-400 border border-slate-700/60';

                            return (
                              <span
                                key={phase}
                                title={`${phase}: ${phaseStatus}`}
                                className={`flex items-center space-x-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${colorClass}`}
                              >
                                <span>{phase}</span>
                                {phaseStatus === 'Passed' && <CheckCircle2 className="h-2.5 w-2.5 text-emerald-400 inline" />}
                                {phaseStatus === 'Failed' && <XCircle className="h-2.5 w-2.5 text-rose-400 inline" />}
                                {phaseStatus === 'Testing' && <Clock className="h-2.5 w-2.5 text-amber-400 inline" />}
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openDrawer(eq.id);
                          }}
                          className="rounded bg-slate-800 px-2.5 py-1 text-xs font-semibold text-cyan-300 hover:bg-slate-700"
                        >
                          History
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredEquipment.length > displayLimit && (
              <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/60 p-4">
                <span className="text-xs text-slate-400 font-mono">
                  Showing {Math.min(displayLimit, filteredEquipment.length)} of {filteredEquipment.length} equipment units
                </span>
                <button
                  onClick={() => setDisplayLimit((prev) => prev + 100)}
                  className="rounded-lg border border-cyan-500/40 bg-cyan-950/60 px-4 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-900/80 transition-colors"
                >
                  Load Next 100 Units
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Equipment History Slide-out Drawer */}
      {selectedEqId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="h-full w-full max-w-xl bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400">
                  <Wrench className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-mono text-base font-bold text-white">
                    {selectedDetails?.equipment.tag}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {selectedDetails?.equipment.name} • {selectedDetails?.equipment.discipline}
                  </p>
                </div>
              </div>

              <button onClick={closeDrawer} className="rounded-lg p-1.5 text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {loadingDrawer ? (
                <div className="flex h-64 items-center justify-center">
                  <RefreshCw className="h-6 w-6 animate-spin text-cyan-400" />
                </div>
              ) : selectedDetails ? (
                <>
                  {/* Metadata Specs Card */}
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">Project:</span>
                        <p className="font-medium text-slate-200">{selectedDetails.equipment.projectName || activeProject.name}</p>
                      </div>
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">Location:</span>
                        <p className="font-medium text-slate-200">
                          {selectedDetails.equipment.buildingName} ({selectedDetails.equipment.floor})
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">System:</span>
                        <p className="font-medium text-slate-200">{selectedDetails.equipment.system}</p>
                      </div>
                      <div>
                        <span className="text-slate-500 font-mono uppercase text-[10px]">Overall Status:</span>
                        <p
                          className={`font-mono font-bold ${
                            selectedDetails.equipment.status === 'Passed'
                              ? 'text-emerald-400'
                              : selectedDetails.equipment.status === 'Failed'
                              ? 'text-rose-400'
                              : selectedDetails.equipment.status === 'Testing'
                              ? 'text-amber-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {selectedDetails.equipment.status || 'Planned'}
                        </p>
                      </div>
                    </div>

                    {/* Progress Status Bar in Drawer */}
                    <div className="border-t border-slate-800/80 pt-3 space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-xs">
                        <span className="text-slate-400">Commissioning Progress:</span>
                        <span className="font-bold text-cyan-400">
                          {selectedDetails.equipment.progressPercent ?? 0}% ({selectedDetails.equipment.passedPhases ?? 0}/{selectedDetails.equipment.totalPhases ?? selectedDetails.equipment.atpPhases?.length ?? 5} Phases Passed)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-all ${
                            (selectedDetails.equipment.progressPercent ?? 0) === 100
                              ? 'bg-emerald-500'
                              : (selectedDetails.equipment.progressPercent ?? 0) > 0
                              ? 'bg-cyan-500'
                              : 'bg-slate-700'
                          }`}
                          style={{ width: `${selectedDetails.equipment.progressPercent ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* ATP Lifecycle Progression */}
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
                      Commissioning Protocol Progression (ATP-01 to ATP-05)
                    </h4>
                    <div className="space-y-2">
                      {(selectedDetails.equipment.atpPhases || ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05']).map((phase) => {
                        const phaseStatus = selectedDetails.equipment.atpStatusMap?.[phase] || 'Planned';
                        const matchingAsg = selectedDetails.assignments.find((a) => a.atpCode === phase);

                        return (
                          <div
                            key={phase}
                            className={`flex items-center justify-between rounded-xl border p-3 text-xs transition-all ${
                              phaseStatus === 'Passed'
                                ? 'border-emerald-500/40 bg-emerald-950/20'
                                : phaseStatus === 'Failed'
                                ? 'border-rose-500/40 bg-rose-950/20'
                                : phaseStatus === 'Testing'
                                ? 'border-amber-500/40 bg-amber-950/20'
                                : 'border-slate-800 bg-slate-950/40'
                            }`}
                          >
                            <div className="flex items-center space-x-2.5">
                              <span
                                className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold border ${
                                  phaseStatus === 'Passed'
                                    ? 'bg-emerald-950 text-emerald-400 border-emerald-800/40'
                                    : phaseStatus === 'Failed'
                                    ? 'bg-rose-950 text-rose-400 border-rose-800/40'
                                    : phaseStatus === 'Testing'
                                    ? 'bg-amber-950 text-amber-400 border-amber-800/40'
                                    : 'bg-slate-800 text-slate-400 border-slate-700'
                                }`}
                              >
                                {phase}
                              </span>
                              <span className="font-medium text-slate-200">
                                {phase === 'ATP-01'
                                  ? 'Installation Acceptance (IAT)'
                                  : phase === 'ATP-02'
                                  ? 'Pre-Commissioning Static Checks'
                                  : phase === 'ATP-03'
                                  ? 'Cx Functional & TAB Testing'
                                  : phase === 'ATP-04'
                                  ? 'Inter-System Interface Verification'
                                  : 'Cause & Effect / Integrated Systems'}
                              </span>
                            </div>

                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold font-mono border ${
                                phaseStatus === 'Passed'
                                  ? 'bg-emerald-950 text-emerald-300 border-emerald-500/40'
                                  : phaseStatus === 'Failed'
                                  ? 'bg-rose-950 text-rose-300 border-rose-500/40'
                                  : phaseStatus === 'Testing'
                                  ? 'bg-amber-950 text-amber-300 border-amber-500/40 animate-pulse'
                                  : 'bg-slate-800 text-slate-400 border-slate-700'
                              }`}
                            >
                              {phaseStatus} {matchingAsg ? `(${matchingAsg.status})` : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Planned CAS Baseline Activities */}
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
                      Planned CAS Baseline Schedule ({selectedDetails.cas.length} activities)
                    </h4>
                    <div className="space-y-2">
                      {selectedDetails.cas.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-cyan-300">{c.activityNumber}</span>
                            <span
                              className={`rounded px-1.5 py-0.2 font-mono text-[10px] ${
                                c.status === 'Approved Pass'
                                  ? 'bg-emerald-950 text-emerald-400'
                                  : c.status === 'Approved Fail'
                                  ? 'bg-rose-950 text-rose-400'
                                  : c.status === 'In Progress' || c.status === 'Assigned' || c.status === 'Submitted'
                                  ? 'bg-amber-950 text-amber-400'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {c.status}
                            </span>
                          </div>
                          <p className="text-slate-300 font-medium">{c.phaseName}</p>
                          <div className="flex items-center space-x-4 text-[11px] text-slate-400 font-mono">
                            <span>Planned: {c.plannedDate}</span>
                            <span>ATP: {c.atpCode}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Executed Tests & Assignments */}
                  <div>
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono mb-3">
                      Test Assignments &amp; Historical Approvals ({selectedDetails.assignments.length})
                    </h4>
                    {selectedDetails.assignments.length === 0 ? (
                      <p className="text-xs text-slate-500 italic">No field tests assigned for this unit yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {selectedDetails.assignments.map((asg) => (
                          <div
                            key={asg.id}
                            className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 text-xs space-y-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-white">{asg.atpCode}</span>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                  asg.status === 'Completed–Pass'
                                    ? 'bg-emerald-950 text-emerald-300'
                                    : asg.status === 'Submitted for Review'
                                    ? 'bg-amber-950 text-amber-300'
                                    : asg.status === 'Failed'
                                    ? 'bg-rose-950 text-rose-300'
                                    : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {asg.status}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Technician: <strong>{asg.assignedToName}</strong> • Date: {asg.scheduledDate}
                            </div>
                            {asg.instructions && (
                              <div className="text-[11px] text-slate-400 italic bg-slate-900/60 p-2 rounded">
                                "{asg.instructions}"
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>

            {/* Drawer Footer */}
            <div className="border-t border-slate-800 p-4 bg-slate-950/80 flex justify-end">
              <button
                onClick={closeDrawer}
                className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
