import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Printer,
  Search,
  TrendingUp,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import {
  DashboardMetrics,
  EquipmentItem,
  TWRDocument,
  TaskAssignment,
  TestSubmissionRevision,
  User,
} from '../types';
import { exportCommissioningWorkbookXlsx } from '../utils/excelExport';

export const ReportsManager: React.FC = () => {
  const { selectedProjectId, projects } = useAuth();
  const {
    casActivities: liveCAS,
    tasks: liveTasks,
    equipment: liveEquipment,
    twrDocuments: liveTwrs,
    testSubmissions: liveSubs,
  } = useRealtime();
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [assignments, setAssignments] = useState<TaskAssignment[]>([]);
  const [equipmentList, setEquipmentList] = useState<EquipmentItem[]>([]);
  const [twrDocuments, setTwrDocuments] = useState<TWRDocument[]>([]);
  const [testSubmissions, setTestSubmissions] = useState<TestSubmissionRevision[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportNotice, setExportNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [reportType, setReportType] = useState<
    'equipment_progress' | 'discipline' | 'atp' | 'quality' | 'team' | 'planned_vs_actual'
  >('equipment_progress');

  // Equipment Progress Filters
  const [eqSearch, setEqSearch] = useState('');
  const [eqDiscipline, setEqDiscipline] = useState('All');
  const [eqStatusFilter, setEqStatusFilter] = useState('All');

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        const projParam = selectedProjectId && selectedProjectId !== 'All' ? selectedProjectId : undefined;
        const [m, asgs, eq, uList, twrs, subs] = await Promise.all([
          api.getDashboardMetrics(projParam),
          api.getAssignments(projParam ? { projectId: projParam } : undefined),
          api.getEquipment(projParam ? { projectId: projParam } : undefined),
          api.getUsers(),
          api.getTWRDocuments(projParam ? { projectId: projParam } : undefined).catch(() => []),
          api.getTestSubmissions(projParam ? { projectId: projParam } : undefined).catch(() => []),
        ]);
        setMetrics(m);
        setAssignments(asgs);
        setEquipmentList(eq);
        setUsers(uList);
        setTwrDocuments(twrs);
        setTestSubmissions(subs);
      } catch (err) {
        console.error('Failed to load report data:', err);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [selectedProjectId]);

  const activeEquipment =
    liveEquipment && liveEquipment.length > 0
      ? selectedProjectId && selectedProjectId !== 'All'
        ? liveEquipment.filter((e) => e.projectId === selectedProjectId)
        : liveEquipment
      : equipmentList;

  const activeAssignments =
    liveTasks && liveTasks.length > 0
      ? selectedProjectId && selectedProjectId !== 'All'
        ? liveTasks.filter((t) => t.projectId === selectedProjectId)
        : liveTasks
      : assignments;

  const activeTwrs =
    liveTwrs && liveTwrs.length > 0
      ? selectedProjectId && selectedProjectId !== 'All'
        ? liveTwrs.filter((t) => t.projectId === selectedProjectId)
        : liveTwrs
      : twrDocuments;

  const activeSubmissions =
    liveSubs && liveSubs.length > 0
      ? selectedProjectId && selectedProjectId !== 'All'
        ? liveSubs.filter((s) => s.projectId === selectedProjectId)
        : liveSubs
      : testSubmissions;

  const currentProjectName =
    projects.find((p) => p.id === selectedProjectId)?.name || 'All_Projects';

  const handlePrint = () => {
    window.print();
  };

  const getPhaseStatus = (eq: EquipmentItem, phase: string): 'Passed' | 'In Progress' | 'Submitted' | 'Failed' | 'Planned' => {
    const asg = assignments.find(
      (a) => (a.equipmentId === eq.id || a.equipmentTag === eq.tag) && a.atpCode === phase
    );
    if (asg) {
      if (asg.status === 'Completed–Pass') return 'Passed';
      if (asg.status === 'Failed' || asg.status === 'Returned for Correction') return 'Failed';
      if (asg.status === 'In Progress' || asg.status === 'Accepted') return 'In Progress';
      if (asg.status === 'Submitted for Review') return 'Submitted';
      return 'In Progress';
    }
    if (eq.atpStatusMap && eq.atpStatusMap[phase]) {
      const s = eq.atpStatusMap[phase];
      if (s === 'Passed') return 'Passed';
      if (s === 'Testing') return 'In Progress';
      if (s === 'Failed') return 'Failed';
      return 'Planned';
    }
    return 'Planned';
  };

  const calculateEqProgress = (eq: EquipmentItem) => {
    const phases = ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
    const p1 = getPhaseStatus(eq, 'ATP-01');
    const p2 = getPhaseStatus(eq, 'ATP-02');
    const p3 = getPhaseStatus(eq, 'ATP-03');
    const p4 = getPhaseStatus(eq, 'ATP-04');
    const p5 = getPhaseStatus(eq, 'ATP-05');

    const statuses = [p1, p2, p3, p4, p5];
    const passedCount = statuses.filter((s) => s === 'Passed').length;
    const inProgressCount = statuses.filter((s) => s === 'In Progress' || s === 'Submitted').length;
    const progressPercent = Math.round((passedCount / phases.length) * 100);

    let overallStatus: 'Completed–Pass' | 'In Testing' | 'Planned' = 'Planned';
    if (passedCount === phases.length) {
      overallStatus = 'Completed–Pass';
    } else if (passedCount > 0 || inProgressCount > 0) {
      overallStatus = 'In Testing';
    }

    return {
      p1,
      p2,
      p3,
      p4,
      p5,
      passedCount,
      totalPhases: phases.length,
      progressPercent,
      overallStatus,
    };
  };

  const handleExportExcelXlsx = () => {
    setExportNotice(null);
    if (activeEquipment.length === 0) {
      setExportNotice({ type: 'error', text: 'No equipment records available to export.' });
      return;
    }
    try {
      const fileName = exportCommissioningWorkbookXlsx({
        equipment: activeEquipment,
        assignments: activeAssignments,
        twrDocuments: activeTwrs,
        testSubmissions: activeSubmissions,
        originUrl: window.location.origin,
        projectName: currentProjectName,
      });
      setExportNotice({
        type: 'success',
        text: `Downloaded ${fileName} with Two-Stage Status & Conditional Cloud TWR Hyperlinks.`,
      });
    } catch (err: any) {
      setExportNotice({ type: 'error', text: err?.message || 'Failed to generate Excel workbook.' });
    }
  };

  const handleExportEquipmentCSV = () => {
    setExportNotice(null);
    if (activeEquipment.length === 0) {
      setExportNotice({ type: 'error', text: 'No equipment records available to export.' });
      return;
    }

    const headers =
      'Equipment Tag,Equipment Name,Discipline,System,Building,Floor,Location,ATP-01 (IAT),ATP-02 (Pre-Cx),ATP-03 (Cx/TAB),ATP-04 (Interface),ATP-05 (IST),Passed Phases,Total Phases,Progress %,Overall Status\n';
    const rows = activeEquipment
      .map((eq) => {
        const stats = calculateEqProgress(eq);
        return `"${eq.tag}","${(eq.name || '').replace(/"/g, '""')}","${eq.discipline}","${
          eq.system
        }","${(eq.buildingName || '').replace(/"/g, '""')}","${eq.floor || ''}","${(eq.location || '').replace(
          /"/g,
          '""'
        )}","${stats.p1}","${stats.p2}","${stats.p3}","${stats.p4}","${stats.p5}",${stats.passedCount},${
          stats.totalPhases
        },${stats.progressPercent}%,"${stats.overallStatus}"`;
      })
      .join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `MEP_Equipment_Wise_Progress_Report_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  const handleExportCSV = () => {
    if (reportType === 'equipment_progress') {
      handleExportEquipmentCSV();
      return;
    }

    let headers = '';
    let rows = '';

    if (reportType === 'discipline' && metrics) {
      headers = 'Discipline,PlannedCAS,Assigned,InProgress,Submitted,ApprovedPass,ApprovedFail,CompletionPercentage\n';
      rows = metrics.disciplineBreakdown
        .map(
          (d) =>
            `"${d.discipline}",${d.totalActivities},${d.assigned},${d.inProgress},${d.submitted},${d.approvedPass},${d.approvedFail},${d.completionPercentage}`
        )
        .join('\n');
    } else {
      headers = 'EquipmentTag,EquipmentName,Discipline,ATP,AssignedTo,ScheduledDate,Status,Priority\n';
      rows = assignments
        .map(
          (a) =>
            `"${a.equipmentTag}","${a.equipmentName}","${a.discipline}","${a.atpCode}","${a.assignedToName}","${a.scheduledDate}","${a.status}","${a.priority}"`
        )
        .join('\n');
    }

    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `MEP_${reportType}_report_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  // Filtered equipment list for UI display
  const filteredEquipment = activeEquipment.filter((eq) => {
    const matchesSearch =
      !eqSearch.trim() ||
      eq.tag.toLowerCase().includes(eqSearch.toLowerCase()) ||
      eq.name.toLowerCase().includes(eqSearch.toLowerCase()) ||
      (eq.location && eq.location.toLowerCase().includes(eqSearch.toLowerCase())) ||
      eq.system.toLowerCase().includes(eqSearch.toLowerCase());

    const matchesDiscipline =
      eqDiscipline === 'All' ||
      (eqDiscipline === 'ICT'
        ? (eq.discipline as string) === 'ICT' || (eq.discipline as string) === 'ICT & Life Safety' || (eq.discipline as string) === 'ELV'
        : eq.discipline === eqDiscipline);

    if (!matchesSearch || !matchesDiscipline) return false;

    if (eqStatusFilter !== 'All') {
      const stats = calculateEqProgress(eq);
      if (eqStatusFilter === 'Completed' && stats.overallStatus !== 'Completed–Pass') return false;
      if (eqStatusFilter === 'Testing' && stats.overallStatus !== 'In Testing') return false;
      if (eqStatusFilter === 'Planned' && stats.overallStatus !== 'Planned') return false;
    }

    return true;
  });

  // Calculate Equipment Summary Metrics
  const totalEquipCount = activeEquipment.length;
  let totalFullyCommissioned = 0;
  let totalInTesting = 0;
  let totalPlanned = 0;

  activeEquipment.forEach((eq) => {
    const stats = calculateEqProgress(eq);
    if (stats.overallStatus === 'Completed–Pass') totalFullyCommissioned++;
    else if (stats.overallStatus === 'In Testing') totalInTesting++;
    else totalPlanned++;
  });

  return (
    <div className="space-y-6 pb-16 print:p-0 print:space-y-4">
      {/* Top Report Selector & Export Toolbar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm print:border-none print:bg-white print:p-0">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-bold text-cyan-400 uppercase print:text-slate-700">
                Official Commissioning Dossier
              </span>
              <span className="rounded bg-cyan-950 px-2 py-0.5 font-mono text-[10px] text-cyan-300 border border-cyan-800/40 print:border-slate-300 print:text-slate-800 print:bg-slate-100">
                BAN-CX-01
              </span>
            </div>
            <h2 className="text-xl font-bold text-white tracking-tight sm:text-2xl print:text-slate-900">
              MEP Commissioning Analytics &amp; Reports
            </h2>
            <p className="text-xs text-slate-400 print:text-slate-600">
              Comprehensive audit dossier with equipment-wise progress, discipline breakdown, and ATP milestones.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              onClick={handlePrint}
              className="whitespace-nowrap shrink-0 flex items-center space-x-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-all"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>

            <button
              id="export-commissioning-twr-xlsx-btn"
              onClick={handleExportExcelXlsx}
              className="whitespace-nowrap shrink-0 flex items-center space-x-1.5 rounded-lg border border-cyan-500/50 bg-cyan-950/60 px-3.5 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-900/50 transition-all shadow-sm"
              title="Export Excel (.xlsx) with Internal Test, Consultant Test & Cloud TWR Hyperlinks"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-cyan-400" />
              <span>Export Commissioning &amp; TWR Excel (.xlsx)</span>
            </button>

            <button
              onClick={handleExportEquipmentCSV}
              className="whitespace-nowrap shrink-0 flex items-center space-x-1.5 rounded-lg border border-emerald-600/50 bg-emerald-950/40 px-3.5 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-900/40 transition-all"
              title="Export complete equipment-wise commissioning status CSV"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
              <span>Export Equipment Progress CSV</span>
            </button>

            <button
              onClick={handleExportCSV}
              className="whitespace-nowrap shrink-0 flex items-center space-x-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-blue-500 transition-all"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Active Tab CSV</span>
            </button>
          </div>
        </div>

        {exportNotice && (
          <div
            className={`mt-4 flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs print:hidden ${
              exportNotice.type === 'error'
                ? 'border-red-500/40 bg-red-950/30 text-red-200'
                : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
            }`}
          >
            <span>{exportNotice.text}</span>
            <button
              onClick={() => setExportNotice(null)}
              className="ml-4 text-[11px] font-semibold underline opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Report Category Navigation */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-800 pt-4 print:hidden">
          {[
            { id: 'equipment_progress', label: 'Equipment-Wise Progress Status', icon: Layers },
            { id: 'discipline', label: 'Discipline Progress Matrix', icon: Wrench },
            { id: 'atp', label: 'ATP Phase Completion', icon: BarChart3 },
            { id: 'quality', label: 'Quality & Pass/Fail Analysis', icon: CheckCircle2 },
            { id: 'team', label: 'Team Member Throughput', icon: Users },
            { id: 'planned_vs_actual', label: 'Planned vs Actual & Overdue', icon: TrendingUp },
          ].map((r) => {
            const Icon = r.icon;
            return (
              <button
                key={r.id}
                onClick={() => setReportType(r.id as any)}
                className={`flex items-center space-x-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                  reportType === r.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{r.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Report: Equipment-Wise Progress Status */}
      {reportType === 'equipment_progress' && (
        <div className="space-y-4">
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Total Equipment Units
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-white">{totalEquipCount}</div>
              <div className="mt-1 text-[11px] text-slate-500">Tracked across all systems</div>
            </div>

            <div className="rounded-2xl border border-emerald-900/40 bg-emerald-950/20 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                100% Fully Commissioned
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-300">
                {totalFullyCommissioned}
              </div>
              <div className="mt-1 text-[11px] text-emerald-400/80">
                {totalEquipCount > 0 ? Math.round((totalFullyCommissioned / totalEquipCount) * 100) : 0}% of all assets
              </div>
            </div>

            <div className="rounded-2xl border border-cyan-900/40 bg-cyan-950/20 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400">
                Active in Testing
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-cyan-300">{totalInTesting}</div>
              <div className="mt-1 text-[11px] text-cyan-400/80">In Progress or Partial ATP Pass</div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Pending Commissioning
              </div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-300">{totalPlanned}</div>
              <div className="mt-1 text-[11px] text-slate-500">Awaiting field start</div>
            </div>
          </div>

          {/* Interactive Equipment Progress Table */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4 print:border-slate-300 print:bg-white print:text-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-800 pb-3 print:border-slate-300">
              <div>
                <h3 className="text-sm font-bold text-white print:text-slate-900">
                  Equipment-Wise Commissioning Progress Matrix
                </h3>
                <p className="text-xs text-slate-400 print:text-slate-600">
                  Detailed status tracking across ATP-01 (IAT), ATP-02 (Pre-Cx), ATP-03 (Cx/TAB), ATP-04 (Interface), and ATP-05 (IST).
                </p>
              </div>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={eqSearch}
                    onChange={(e) => setEqSearch(e.target.value)}
                    placeholder="Search tag, system, location..."
                    className="w-48 rounded-lg border border-slate-700 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <select
                  value={eqDiscipline}
                  onChange={(e) => setEqDiscipline(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value="All">All Disciplines</option>
                  <option value="Mechanical">Mechanical</option>
                  <option value="Electrical">Electrical</option>
                  <option value="ICT">ICT</option>
                </select>

                <select
                  value={eqStatusFilter}
                  onChange={(e) => setEqStatusFilter(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  <option value="All">All Statuses</option>
                  <option value="Completed">100% Completed</option>
                  <option value="Testing">In Testing</option>
                  <option value="Planned">Planned</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 font-mono text-[11px] uppercase text-slate-400 print:border-slate-300 print:text-slate-700">
                    <th className="py-2.5">Tag &amp; Name</th>
                    <th className="py-2.5">Discipline &amp; System</th>
                    <th className="py-2.5">Location</th>
                    <th className="py-2.5 text-center">ATP-01 (IAT)</th>
                    <th className="py-2.5 text-center">ATP-02 (Pre-Cx)</th>
                    <th className="py-2.5 text-center">ATP-03 (Cx/TAB)</th>
                    <th className="py-2.5 text-center">ATP-04 (Interface)</th>
                    <th className="py-2.5 text-center">ATP-05 (IST)</th>
                    <th className="py-2.5">Stages &amp; Cloud TWR</th>
                    <th className="py-2.5 text-center">Progress</th>
                    <th className="py-2.5 text-right">Overall Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 print:divide-slate-200">
                  {filteredEquipment.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-slate-400">
                        No equipment units match the selected criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredEquipment.map((eq) => {
                      const stats = calculateEqProgress(eq);

                      const renderPhaseBadge = (status: string) => {
                        if (status === 'Passed') {
                          return (
                            <span className="inline-flex items-center rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-400 border border-emerald-500/20">
                              Pass
                            </span>
                          );
                        }
                        if (status === 'In Progress' || status === 'Submitted') {
                          return (
                            <span className="inline-flex items-center rounded-md bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-400 border border-cyan-500/20">
                              {status === 'Submitted' ? 'Review' : 'Active'}
                            </span>
                          );
                        }
                        if (status === 'Failed') {
                          return (
                            <span className="inline-flex items-center rounded-md bg-red-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-red-400 border border-red-500/20">
                              Fail
                            </span>
                          );
                        }
                        return (
                          <span className="inline-flex items-center rounded-md bg-slate-800/60 px-2 py-0.5 font-mono text-[10px] text-slate-500">
                            —
                          </span>
                        );
                      };

                      return (
                        <tr key={eq.id} className="hover:bg-slate-800/30 print:hover:bg-transparent">
                          <td className="py-3">
                            <div className="font-mono font-bold text-white print:text-slate-900">{eq.tag}</div>
                            <div className="text-[11px] text-slate-400 truncate max-w-[180px]">{eq.name}</div>
                          </td>
                          <td className="py-3">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                eq.discipline === 'Mechanical'
                                  ? 'bg-blue-500/10 text-blue-400'
                                  : eq.discipline === 'Electrical'
                                  ? 'bg-amber-500/10 text-amber-400'
                                  : 'bg-emerald-500/10 text-emerald-400'
                              }`}
                            >
                              {eq.discipline}
                            </span>
                            <div className="text-[11px] text-slate-400 truncate max-w-[150px] mt-0.5">{eq.system}</div>
                          </td>
                          <td className="py-3 text-[11px] text-slate-300">
                            <div>{eq.buildingName || 'Main Building'}</div>
                            <div className="text-slate-400 font-mono text-[10px]">
                              {eq.location || eq.floor || 'Plant Room'}
                            </div>
                          </td>
                          <td className="py-3 text-center">{renderPhaseBadge(stats.p1)}</td>
                          <td className="py-3 text-center">{renderPhaseBadge(stats.p2)}</td>
                          <td className="py-3 text-center">{renderPhaseBadge(stats.p3)}</td>
                          <td className="py-3 text-center">{renderPhaseBadge(stats.p4)}</td>
                          <td className="py-3 text-center">{renderPhaseBadge(stats.p5)}</td>
                          <td className="py-3 text-[11px]">
                            {(() => {
                              const eqTagU = (eq.tag || '').trim().toUpperCase();
                              const eqTwr = activeTwrs.find(
                                (t) =>
                                  t.isLatestRevision !== false &&
                                  (t.equipmentId === eq.id || (t.equipmentTag || '').trim().toUpperCase() === eqTagU)
                              );
                              const intLabel = eq.internalTestStatus || 'Not Started';
                              const conLabel = eq.consultantTestStatus || 'Not Ready';
                              return (
                                <div className="space-y-0.5 max-w-[200px]">
                                  <div className="truncate text-slate-300">
                                    <span className="text-slate-500">Int:</span> {intLabel}
                                  </div>
                                  <div className="truncate text-slate-300">
                                    <span className="text-slate-500">Con:</span> {conLabel}
                                  </div>
                                  <div className="truncate font-mono text-[10px] text-cyan-400">
                                    {eqTwr ? `TWR Rev ${eqTwr.revisionNumber}: ${eqTwr.approvalStatus}` : 'TWR: Not Uploaded'}
                                  </div>
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-3 text-center">
                            <div className="flex flex-col items-center">
                              <span className="font-mono font-bold text-white text-xs">{stats.progressPercent}%</span>
                              <div className="w-16 h-1.5 rounded-full bg-slate-800 mt-1 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    stats.progressPercent === 100
                                      ? 'bg-emerald-500'
                                      : stats.progressPercent > 0
                                      ? 'bg-cyan-500'
                                      : 'bg-slate-700'
                                  }`}
                                  style={{ width: `${stats.progressPercent}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="py-3 text-right">
                            <span
                              className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                                eq.overallCommissioningStatus === 'Fully Passed & Closed' || stats.overallStatus === 'Completed–Pass'
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                  : stats.overallStatus === 'In Testing' || eq.overallCommissioningStatus
                                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                                  : 'bg-slate-800 text-slate-400 border border-slate-700'
                              }`}
                            >
                              {eq.overallCommissioningStatus || stats.overallStatus}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Report 1: Discipline Commissioning Progress */}
      {reportType === 'discipline' && metrics && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4 print:border-slate-300 print:bg-white print:text-slate-900">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 print:border-slate-300">
            <div>
              <h3 className="text-sm font-bold text-white print:text-slate-900">
                Discipline Performance &amp; Completion Rates
              </h3>
              <p className="text-xs text-slate-400 print:text-slate-600">
                Baseline CAS count vs executed site tests across Mechanical, Electrical, and ICT systems.
              </p>
            </div>
            <div className="font-mono text-xs font-bold text-cyan-400 print:text-cyan-800">
              Total Baseline: {metrics.totalPlannedActivities.toLocaleString()} CAS
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 font-mono text-[11px] uppercase text-slate-400 print:border-slate-300 print:text-slate-700">
                  <th className="py-2.5">Discipline</th>
                  <th className="py-2.5">Planned CAS</th>
                  <th className="py-2.5">Assigned</th>
                  <th className="py-2.5">In Progress</th>
                  <th className="py-2.5">Submitted</th>
                  <th className="py-2.5">Approved Pass</th>
                  <th className="py-2.5">Approved Fail</th>
                  <th className="py-2.5 text-right">% Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 print:divide-slate-200">
                {metrics.disciplineBreakdown.map((row) => (
                  <tr key={row.discipline} className="hover:bg-slate-800/30 print:hover:bg-transparent">
                    <td className="py-3 font-semibold text-white print:text-slate-900">{row.discipline}</td>
                    <td className="py-3 font-mono text-slate-300 print:text-slate-700">
                      {row.totalActivities.toLocaleString()}
                    </td>
                    <td className="py-3 font-mono text-slate-300 print:text-slate-700">{row.assigned}</td>
                    <td className="py-3 font-mono text-cyan-400 print:text-cyan-700">{row.inProgress}</td>
                    <td className="py-3 font-mono text-amber-400 print:text-amber-700">{row.submitted}</td>
                    <td className="py-3 font-mono text-emerald-400 print:text-emerald-700 font-bold">
                      {row.approvedPass}
                    </td>
                    <td className="py-3 font-mono text-red-400 print:text-red-700">{row.approvedFail}</td>
                    <td className="py-3 font-mono text-right font-bold text-cyan-300 print:text-cyan-800">
                      {row.completionPercentage}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Report 2: ATP Phase Completion */}
      {reportType === 'atp' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4 print:border-slate-300 print:bg-white print:text-slate-900">
          <div className="border-b border-slate-800 pb-3 print:border-slate-300">
            <h3 className="text-sm font-bold text-white print:text-slate-900">
              ATP Phase Completion Summary (ATP-01 through ATP-05)
            </h3>
            <p className="text-xs text-slate-400 print:text-slate-600">
              Progression breakdown through the 5 standard commissioning acceptance testing phases.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { code: 'ATP-01', title: 'IAT (Installation Acceptance)', desc: 'Equipment static installation' },
              { code: 'ATP-02', title: 'Pre-Cx Static Checks', desc: 'Bumping, rotation, megger testing' },
              { code: 'ATP-03', title: 'Cx Functional & TAB', desc: 'Performance & balancing (Cx + TAB)' },
              { code: 'ATP-04', title: 'Interface Verification', desc: 'Fire alarm & ICT interlocks' },
              { code: 'ATP-05', title: 'Cause & Effect / IST', desc: 'Black building / Integrated tests' },
            ].map((atp) => {
              const plannedCount =
                (liveCAS || []).filter((c) => c.atpCode === atp.code).length ||
                equipmentList.filter((e) => e.atpPhases?.includes(atp.code as any)).length ||
                (metrics?.disciplineBreakdown?.reduce((acc, d) => acc + d.totalActivities, 0) ? Math.round(metrics.totalPlannedActivities / 5) : 0);

              const passCount = assignments.filter((a) => a.atpCode === atp.code && a.status === 'Completed–Pass').length;
              return (
                <div
                  key={atp.code}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2 print:border-slate-300"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-cyan-400">{atp.code}</span>
                    <span className="text-[10px] font-mono text-slate-400">Planned: {plannedCount}</span>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{atp.title}</div>
                  <div className="text-[11px] text-slate-400">{atp.desc}</div>
                  <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between font-mono text-xs">
                    <span className="text-slate-400">Approved:</span>
                    <span className="font-bold text-emerald-400">{passCount} pass</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Report 3: Quality & Pass/Fail Analysis */}
      {reportType === 'quality' && metrics && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4 print:border-slate-300 print:bg-white print:text-slate-900">
          <div className="border-b border-slate-800 pb-3 print:border-slate-300">
            <h3 className="text-sm font-bold text-white print:text-slate-900">
              Quality Assurance &amp; Failure Analysis
            </h3>
            <p className="text-xs text-slate-400 print:text-slate-600">
              First-time pass rate, corrective actions issued, and site discrepancy logs.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-emerald-900/40 bg-emerald-950/20 p-4">
              <div className="text-xs text-emerald-400 font-medium">First-Time Pass Rate</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-300">
                {metrics.totalApprovedPass + metrics.totalApprovedFail > 0
                  ? `${Math.round(
                      (metrics.totalApprovedPass / (metrics.totalApprovedPass + metrics.totalApprovedFail)) * 100
                    )}%`
                  : '100%'}
              </div>
            </div>

            <div className="rounded-xl border border-red-900/40 bg-red-950/20 p-4">
              <div className="text-xs text-red-400 font-medium">Approved Failures</div>
              <div className="mt-1 font-mono text-2xl font-bold text-red-300">{metrics.totalApprovedFail}</div>
            </div>

            <div className="rounded-xl border border-amber-900/40 bg-amber-950/20 p-4">
              <div className="text-xs text-amber-400 font-medium">Retests Required</div>
              <div className="mt-1 font-mono text-2xl font-bold text-amber-300">{metrics.totalRetestRequired}</div>
            </div>

            <div className="rounded-xl border border-blue-900/40 bg-blue-950/20 p-4">
              <div className="text-xs text-blue-400 font-medium">Overdue Open Tests</div>
              <div className="mt-1 font-mono text-2xl font-bold text-blue-300">{metrics.totalOverdue}</div>
            </div>
          </div>
        </div>
      )}

      {/* Report 4: Team Member Throughput */}
      {reportType === 'team' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4 print:border-slate-300 print:bg-white print:text-slate-900">
          <div className="border-b border-slate-800 pb-3 print:border-slate-300">
            <h3 className="text-sm font-bold text-white print:text-slate-900">
              Team Commissioning Workload &amp; Performance
            </h3>
            <p className="text-xs text-slate-400 print:text-slate-600">
              Number of assigned, executed, and completed tests per technician.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 font-mono text-[11px] uppercase text-slate-400 print:border-slate-300 print:text-slate-700">
                  <th className="py-2.5">Technician Name</th>
                  <th className="py-2.5">Username</th>
                  <th className="py-2.5">Discipline</th>
                  <th className="py-2.5">Assigned Tasks</th>
                  <th className="py-2.5">In Progress</th>
                  <th className="py-2.5">Submitted</th>
                  <th className="py-2.5">Completed Pass</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 print:divide-slate-200">
                {users
                  .filter((u) => u.role === 'team_member')
                  .map((tech) => {
                    const techTasks = assignments.filter((a) => a.assignedToUserId === tech.id);
                    const inProg = techTasks.filter((a) => a.status === 'In Progress').length;
                    const sub = techTasks.filter((a) => a.status === 'Submitted for Review').length;
                    const pass = techTasks.filter((a) => a.status === 'Completed–Pass').length;

                    return (
                      <tr key={tech.id} className="hover:bg-slate-800/30 print:hover:bg-transparent">
                        <td className="py-3 font-semibold text-white print:text-slate-900">{tech.fullName}</td>
                        <td className="py-3 font-mono text-cyan-400">@{tech.username}</td>
                        <td className="py-3 text-slate-300">{tech.discipline}</td>
                        <td className="py-3 font-mono font-bold text-white">{techTasks.length}</td>
                        <td className="py-3 font-mono text-cyan-400">{inProg}</td>
                        <td className="py-3 font-mono text-amber-400">{sub}</td>
                        <td className="py-3 font-mono text-emerald-400 font-bold">{pass}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Report 5: Planned vs Actual & Overdue Analysis */}
      {reportType === 'planned_vs_actual' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-sm space-y-4 print:border-slate-300 print:bg-white print:text-slate-900">
          <div className="border-b border-slate-800 pb-3 print:border-slate-300">
            <h3 className="text-sm font-bold text-white print:text-slate-900">
              Contractual Milestones &amp; Overdue Variance
            </h3>
            <p className="text-xs text-slate-400 print:text-slate-600">
              Variance analysis comparing planned CAS dates against actual site approvals.
            </p>
          </div>

          <div className="space-y-3">
            {assignments.map((asg) => (
              <div
                key={asg.id}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-xs"
              >
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="font-mono font-bold text-white">{asg.equipmentTag}</span>
                    <span className="text-slate-400 font-mono text-[11px]">{asg.atpCode}</span>
                    <span className="text-slate-300">{asg.equipmentName}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    Assigned to: <strong className="text-slate-300">{asg.assignedToName}</strong> • Scheduled:{' '}
                    {asg.scheduledDate} {asg.scheduledTime}
                  </div>
                </div>

                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                    asg.status === 'Completed–Pass'
                      ? 'bg-emerald-950 text-emerald-400'
                      : asg.status === 'Submitted for Review'
                      ? 'bg-amber-950 text-amber-400'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {asg.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
