import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Eye,
  FileCheck2,
  FileText,
  Layers,
  Lock,
  MapPin,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import { api } from '../services/api';
import {
  ATPCode,
  ATPSubType,
  CASActivity,
  Checklist,
  ChecklistItem,
  Discipline,
  EquipmentItem,
  formatATPStageLabel,
  Priority,
  Project,
  TestStage,
  User as UserType,
} from '../types';
import {
  computeEquipmentATPStageWorkflowMap,
  getATPStageState,
} from '../utils/atpStageWorkflow';

interface AssignTaskModalProps {
  onClose: () => void;
  onSuccess: () => void;
  initialEquipmentId?: string | null;
  initialTestStage?: TestStage;
  initialAtpCode?: ATPCode;
  initialAtpSubType?: ATPSubType;
}

export const AssignTaskModal: React.FC<AssignTaskModalProps> = ({
  onClose,
  onSuccess,
  initialEquipmentId,
  initialTestStage,
  initialAtpCode,
  initialAtpSubType,
}) => {
  const { broadcastRefresh, selectedProjectId } = useAuth();
  const { tasks: liveTasks, approvals: liveApprovals, twrDocuments: liveTwrs } = useRealtime();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reference Data
  const [projects, setProjects] = useState<Project[]>([]);
  const [buildings, setBuildings] = useState<any[]>([]);
  const [allEquipment, setAllEquipment] = useState<EquipmentItem[]>([]);
  const [users, setUsers] = useState<UserType[]>([]);
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [casActivities, setCasActivities] = useState<CASActivity[]>([]);

  // Form Fields
  const [projectId, setProjectId] = useState<string>('');
  const [buildingId, setBuildingId] = useState<string>('');
  const [discipline, setDiscipline] = useState<Discipline>('Mechanical');
  const [equipmentId, setEquipmentId] = useState<string>('');
  const [testStage, setTestStage] = useState<TestStage>(initialTestStage || 'Internal');
  const [location, setLocation] = useState<string>('');
  const [atpCode, setAtpCode] = useState<'ATP-01' | 'ATP-02' | 'ATP-03' | 'ATP-04' | 'ATP-05'>(initialAtpCode || 'ATP-02');
  const [atpSubType, setAtpSubType] = useState<'Cx' | 'TAB'>(initialAtpSubType === 'TAB' ? 'TAB' : 'Cx');
  const [casActivityId, setCasActivityId] = useState<string>('');
  const [checklistMode, setChecklistMode] = useState<'existing' | 'custom'>('existing');
  const [checklistId, setChecklistId] = useState<string>('');
  const [previewChecklist, setPreviewChecklist] = useState<Checklist | null>(null);

  // Custom Checklist Form State
  const [customTitle, setCustomTitle] = useState<string>('');
  const [customEquipType, setCustomEquipType] = useState<string>('');
  const [customItems, setCustomItems] = useState<
    Array<{
      description: string;
      acceptanceCriteria: string;
      responseType: 'Pass/Fail' | 'Measurement' | 'Both';
      unit?: string;
      minValue?: number;
      maxValue?: number;
    }>
  >([
    {
      description: 'Physical condition & mountings inspection',
      acceptanceCriteria: 'Securely anchored with no mechanical damage or corrosion',
      responseType: 'Pass/Fail',
    },
    {
      description: 'Electrical isolation and wiring integrity check',
      acceptanceCriteria: 'Proper grounding and torque verified as per submittal',
      responseType: 'Pass/Fail',
    },
    {
      description: 'Operating baseline measurement',
      acceptanceCriteria: 'Within ±10% of design submittal values',
      responseType: 'Measurement',
      unit: 'Amp / Bar / CFM',
    },
  ]);

  const [assignedToUserId, setAssignedToUserId] = useState<string>('');
  const [scheduledDate, setScheduledDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [scheduledTime, setScheduledTime] = useState<string>('09:00');
  const [durationMinutes, setDurationMinutes] = useState<number>(90);
  const [priority, setPriority] = useState<Priority>('High');
  const [instructions, setInstructions] = useState<string>('');

  // Load baseline options
  useEffect(() => {
    const loadRefData = async () => {
      try {
        setLoading(true);
        const [pList, bList, eqList, uList, cList] = await Promise.all([
          api.getProjects(),
          api.getBuildings(),
          api.getEquipment(),
          api.getUsers(),
          api.getChecklists(),
        ]);

        setProjects(pList);
        setBuildings(bList);
        setAllEquipment(eqList);
        setUsers(uList.filter((u) => u.active));
        setChecklists(cList);

        const preselectedEq = initialEquipmentId
          ? eqList.find((e) => e.id === initialEquipmentId)
          : undefined;

        const initialProj =
          preselectedEq?.projectId ||
          (selectedProjectId && selectedProjectId !== 'All'
            ? selectedProjectId
            : pList.length > 0
            ? pList[0].id
            : '');
        setProjectId(initialProj);

        if (preselectedEq) {
          setDiscipline(preselectedEq.discipline);
          setBuildingId(preselectedEq.buildingId);
          setEquipmentId(preselectedEq.id);
        } else {
          const matchingBld = bList.filter((b) => !initialProj || b.projectId === initialProj);
          if (matchingBld.length > 0) {
            setBuildingId(matchingBld[0].id);
          } else if (bList.length > 0) {
            setBuildingId(bList[0].id);
          }
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load options');
      } finally {
        setLoading(false);
      }
    };
    loadRefData();
  }, []);

  // Filter buildings by project
  const filteredBuildings = buildings.filter(
    (b) => !projectId || projectId === 'All' || b.projectId === projectId
  );

  // Filter equipment based on project, discipline and building
  const filteredEquipment = allEquipment.filter((eq) => {
    const matchProject = !projectId || projectId === 'All' || eq.projectId === projectId;
    const matchDisc = eq.discipline === discipline;
    const matchBld = !buildingId || eq.buildingId === buildingId;
    return matchProject && matchDisc && matchBld;
  });

  // Filter team members based on project assignment
  const filteredUsers = users.filter((u) => {
    if (!projectId || projectId === 'All') return true;
    if (u.role === 'admin') return true;
    return (
      u.primaryProjectId === projectId ||
      (u.projectIds && u.projectIds.includes(projectId))
    );
  });

  // Auto-fill building, equipment and user on changes
  useEffect(() => {
    if (filteredBuildings.length > 0 && !filteredBuildings.some((b) => b.id === buildingId)) {
      setBuildingId(filteredBuildings[0].id);
    }
  }, [projectId, buildings]);

  useEffect(() => {
    if (filteredEquipment.length > 0) {
      if (!filteredEquipment.some((e) => e.id === equipmentId)) {
        setEquipmentId(filteredEquipment[0].id);
      }
    } else {
      setEquipmentId('');
    }

    // Auto-match team member with this discipline
    const matchingTech = filteredUsers.find((u) => u.discipline === discipline && u.role === 'team_member');
    if (matchingTech) {
      setAssignedToUserId(matchingTech.id);
    } else if (filteredUsers.length > 0) {
      setAssignedToUserId(filteredUsers[0].id);
    } else {
      setAssignedToUserId('');
    }

    // Auto-match checklist
    const matchingCl = checklists.find((c) => c.atpCode === atpCode && c.discipline === discipline);
    if (matchingCl) {
      setChecklistId(matchingCl.id);
    } else if (checklists.length > 0) {
      setChecklistId(checklists[0].id);
    }
  }, [projectId, discipline, buildingId, allEquipment, users]);

  // When equipment changes, fetch matching CAS activities and set smart instruction default
  useEffect(() => {
    if (!equipmentId) return;
    const selectedEq = allEquipment.find((e) => e.id === equipmentId);
    if (!selectedEq) return;

    // Set location default from equipment if not manually customized
    if (selectedEq.location) {
      setLocation(selectedEq.location);
    } else if (selectedEq.floor) {
      setLocation(`${selectedEq.buildingName || ''} ${selectedEq.floor}`.trim());
    }

    // Set custom checklist title default if in custom mode
    if (!customTitle) {
      setCustomTitle(`${selectedEq.tag} ${atpCode} Testing Protocol`);
      setCustomEquipType(selectedEq.typeName || selectedEq.system);
    }

    // Set smart instruction default
    if (!instructions) {
      setInstructions(
        `Perform [${testStage} Test] ${atpCode} ${atpCode === 'ATP-03' ? `(${atpSubType})` : ''} functional verification on ${selectedEq.tag} (${selectedEq.name}). ${testStage === 'Consultant' ? 'Upload signed TWR — Consultant Test document before submitting Pass. ' : ''}Verify installation per drawings, record baseline operating measurements, and capture minimum 3 geotagged site photos.`
      );
    }

    api
      .getCASActivities({
        projectId,
        search: selectedEq.tag,
        limit: 10,
      })
      .then((res) => {
        setCasActivities(res.items);
        if (res.items.length > 0) {
          setCasActivityId(res.items[0].id);
        } else {
          setCasActivityId('');
        }
      })
      .catch((e) => console.error(e));
  }, [equipmentId, projectId, atpCode, atpSubType]);

  const handleAddCustomItem = () => {
    setCustomItems([
      ...customItems,
      {
        description: '',
        acceptanceCriteria: '',
        responseType: 'Pass/Fail',
      },
    ]);
  };

  const handleRemoveCustomItem = (idx: number) => {
    setCustomItems(customItems.filter((_, i) => i !== idx));
  };

  const handleUpdateCustomItem = (idx: number, field: string, value: any) => {
    const updated = [...customItems];
    (updated[idx] as any)[field] = value;
    setCustomItems(updated);
  };

  const generateSmartInstructions = () => {
    const selectedEq = allEquipment.find((e) => e.id === equipmentId);
    const tag = selectedEq?.tag || 'Equipment Unit';
    const name = selectedEq?.name || 'MEP System';
    setInstructions(
      `Conduct complete ${atpCode} ${atpCode === 'ATP-03' ? `(${atpSubType})` : ''} testing on ${tag} (${name}). Check physical mounting, electrical connections, controls sequence, and verify all checklist acceptance criteria. Minimum 3 high-resolution site photos required before submission.`
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!equipmentId) {
      setError('Please select an equipment unit.');
      return;
    }
    if (!assignedToUserId) {
      setError('Please select a technician to assign.');
      return;
    }

    const selectedEq = allEquipment.find((e) => e.id === equipmentId);
    const selectedUser = users.find((u) => u.id === assignedToUserId);
    const selectedProj = projects.find((p) => p.id === projectId);
    const selectedBld = buildings.find((b) => b.id === buildingId);

    const activeStageMap = selectedEq
      ? computeEquipmentATPStageWorkflowMap(selectedEq, liveTasks, liveApprovals, liveTwrs)
      : {};
    const mergedStageMap = { ...(selectedEq?.atpStageWorkflowMap || {}), ...activeStageMap };
    const selectedStageState = getATPStageState(
      mergedStageMap,
      atpCode,
      atpCode === 'ATP-03' ? atpSubType : null
    );
    const stageLabel = formatATPStageLabel(atpCode, atpCode === 'ATP-03' ? atpSubType : null);

    if (testStage === 'Consultant' && !selectedStageState?.consultantUnlocked) {
      setError(
        selectedStageState?.consultantUnlockReason ||
          `Internal Test for ${stageLabel} must be Admin Approved as PASS before assigning Consultant Testing for ${stageLabel}.`
      );
      return;
    }

    // If custom checklist, validate items
    if (checklistMode === 'custom') {
      if (!customTitle.trim()) {
        setError('Please enter a title for the custom checklist.');
        return;
      }
      if (customItems.length === 0 || customItems.some((i) => !i.description.trim())) {
        setError('Please complete all custom checklist inspection items.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload: any = {
        projectId,
        projectName: selectedProj?.name || 'KAFD',
        buildingId,
        buildingName: selectedBld?.name || 'KAFD Building',
        discipline,
        equipmentId,
        equipmentTag: selectedEq?.tag || 'EQ',
        equipmentName: selectedEq?.name || 'Equipment Unit',
        location: location.trim() || selectedEq?.location || '',
        system: selectedEq?.system || 'MEP System',
        testStage,
        atpCode,
        atpSubType: atpCode === 'ATP-03' ? atpSubType : undefined,
        casActivityId: casActivityId || undefined,
        assignedToUserId,
        assignedToName: selectedUser?.fullName || 'Technician',
        scheduledDate,
        scheduledTime,
        durationMinutes: Number(durationMinutes),
        priority,
        instructions: instructions.trim(),
        taskTitle: `${selectedEq?.tag || 'EQ'} - ${atpCode} ${atpCode === 'ATP-03' ? `(${atpSubType})` : ''} [${testStage} Test]`,
      };

      if (checklistMode === 'custom') {
        payload.customChecklist = {
          title: customTitle.trim(),
          discipline,
          atpCode,
          atpSubType: atpCode === 'ATP-03' ? atpSubType : undefined,
          equipmentTypeName: customEquipType.trim() || selectedEq?.typeName || 'Equipment Unit',
          items: customItems.map((item, idx) => ({
            id: `chk-item-${Date.now()}-${idx + 1}`,
            itemNumber: idx + 1,
            description: item.description.trim(),
            acceptanceCriteria: item.acceptanceCriteria.trim(),
            responseType: item.responseType,
            unit: item.unit?.trim(),
            minValue: item.minValue,
            maxValue: item.maxValue,
          })),
        };
      } else {
        payload.checklistId = checklistId || undefined;
      }

      await api.createAssignment(payload);
      broadcastRefresh();
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to create assignment. Duplicate active assignment blocked.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedChecklistObj = checklists.find((c) => c.id === checklistId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6 backdrop-blur-sm">
      <div className="relative flex max-h-[94vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center space-x-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
              <Plus className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Assign Commissioning Test</h3>
              <p className="text-xs text-slate-400">
                Direct assignment to field technician with real-time status sync and duplicate prevention.
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="flex items-start space-x-2 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold">Assignment Error:</strong> {error}
              </div>
            </div>
          )}

          {/* Project & Discipline row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Project:</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Building / Area:</label>
              <select
                value={buildingId}
                onChange={(e) => setBuildingId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              >
                {filteredBuildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.floors})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Discipline Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Discipline:</label>
            <div className="grid grid-cols-3 gap-2">
              {(['Mechanical', 'Electrical', 'ICT'] as Discipline[]).map((disc) => (
                <button
                  key={disc}
                  type="button"
                  onClick={() => setDiscipline(disc)}
                  className={`rounded-xl py-2 text-xs font-bold transition-all ${
                    discipline === disc
                      ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                      : 'border border-slate-800 bg-slate-950 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  {disc}
                </button>
              ))}
            </div>
          </div>

          {/* Equipment Unit Selector */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-300">
                Target Equipment Unit ({filteredEquipment.length} Available):
              </label>
              <span className="text-[11px] text-cyan-400 font-mono">
                {allEquipment.find((e) => e.id === equipmentId)?.tag}
              </span>
            </div>
            <select
              value={equipmentId}
              onChange={(e) => setEquipmentId(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              {filteredEquipment.length === 0 && (
                <option value="">No equipment found for this discipline</option>
              )}
              {filteredEquipment.map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.tag} • {eq.name} ({eq.system} - {eq.floor}) — Internal: {eq.internalTestStatus || 'Not Started'}
                </option>
              ))}
            </select>
          </div>

          {/* Two-Stage Testing Workflow Selector: Internal Test vs Consultant Test (Per-ATP-Stage) */}
          {(() => {
            const selectedEq = allEquipment.find((e) => e.id === equipmentId);
            const liveStageMap = selectedEq
              ? computeEquipmentATPStageWorkflowMap(selectedEq, liveTasks, liveApprovals, liveTwrs)
              : {};
            const stageMap = { ...(selectedEq?.atpStageWorkflowMap || {}), ...liveStageMap };
            const currentStageState = getATPStageState(
              stageMap,
              atpCode,
              atpCode === 'ATP-03' ? atpSubType : null
            );
            const stageLabel = formatATPStageLabel(atpCode, atpCode === 'ATP-03' ? atpSubType : null);
            const internalStatus = currentStageState?.internalStatus || 'Not Started';
            const consultantStatus = currentStageState?.consultantStatus || 'Not Ready';
            const consultantUnlocked = !!currentStageState?.consultantUnlocked;

            return (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-200">
                    Testing &amp; Approval Stage ({stageLabel}):
                  </label>
                  {selectedEq && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span>
                        {stageLabel} Internal:{' '}
                        <strong className={consultantUnlocked ? 'text-emerald-400' : 'text-slate-200'}>
                          {internalStatus}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Consultant:{' '}
                        <strong className={consultantUnlocked ? 'text-cyan-300' : 'text-amber-300'}>
                          {consultantUnlocked ? consultantStatus : 'Locked'}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    id="stage-internal-btn"
                    onClick={() => setTestStage('Internal')}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                      testStage === 'Internal'
                        ? 'border-cyan-500 bg-cyan-500/15 text-white'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span className="text-xs font-bold">Stage 1: Internal Test</span>
                    <span className="mt-0.5 text-[11px] text-slate-400">
                      Team commissioning verification prior to Consultant testing for {stageLabel}.
                    </span>
                  </button>

                  <button
                    type="button"
                    id="stage-consultant-btn"
                    onClick={() => setTestStage('Consultant')}
                    className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                      testStage === 'Consultant'
                        ? consultantUnlocked
                          ? 'border-indigo-400 bg-indigo-500/15 text-white'
                          : 'border-amber-500/70 bg-amber-500/10 text-amber-200'
                        : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      {consultantUnlocked ? (
                        <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Lock className="h-3.5 w-3.5 text-amber-400" />
                      )}
                      <span>Stage 2: Consultant Test (TWR Required)</span>
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-400">
                      Unlocks individually per ATP stage only after {stageLabel} Internal Test is Admin-Approved Pass.
                    </span>
                  </button>
                </div>

                {testStage === 'Consultant' && selectedEq && !consultantUnlocked && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                    <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <strong>{stageLabel} Consultant Stage Locked:</strong>{' '}
                      {currentStageState?.consultantUnlockReason ||
                        `Internal Test for ${stageLabel} is ${internalStatus}. Admin must approve ${stageLabel} Internal Test as Pass before Consultant Testing for ${stageLabel} unlocks.`}
                    </div>
                  </div>
                )}

                {testStage === 'Consultant' && selectedEq && consultantUnlocked && (
                  <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>
                      <strong>{stageLabel}</strong> Internal Test passed &amp; Admin-approved —{' '}
                      <strong>Consultant Testing unlocked for {stageLabel}</strong>. Technician must upload{' '}
                      <strong>TWR — Consultant Test</strong> before submitting Pass.
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Equipment Exact Location Field */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-300">
                Equipment Location (Floor / Plant Room / Grid / Zone):
              </label>
              <span className="text-[10px] text-cyan-400">
                Provided to team on field checklist
              </span>
            </div>
            <div className="relative">
              <MapPin className="absolute left-3 top-2.5 h-4 w-4 text-cyan-400" />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Level 4 - Mechanical Plant Room 402, North Grid B-4"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Commissioning Test ATP Stage (Per-Stage Consultant Unlock Status) */}
          {(() => {
            const selectedEq = allEquipment.find((e) => e.id === equipmentId);
            const liveStageMap = selectedEq
              ? computeEquipmentATPStageWorkflowMap(selectedEq, liveTasks, liveApprovals, liveTwrs)
              : {};
            const stageMap = { ...(selectedEq?.atpStageWorkflowMap || {}), ...liveStageMap };

            return (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-300">
                      Commissioning Stage (ATP Protocol):
                    </label>
                    {selectedEq && (
                      <span className="text-[11px] font-mono text-slate-400">
                        Each ATP stage unlocks independently for Consultant
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'] as const).map((code) => {
                      const st =
                        code === 'ATP-03'
                          ? stageMap['ATP-03:Cx'] || stageMap['ATP-03:TAB'] || stageMap['ATP-03']
                          : stageMap[code];
                      const unlocked =
                        code === 'ATP-03'
                          ? !!(
                              stageMap['ATP-03:Cx']?.consultantUnlocked ||
                              stageMap['ATP-03:TAB']?.consultantUnlocked ||
                              stageMap['ATP-03']?.consultantUnlocked
                            )
                          : !!st?.consultantUnlocked;

                      return (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setAtpCode(code)}
                          className={`flex flex-col items-center rounded-lg py-1.5 px-1 font-mono text-xs font-bold transition-all ${
                            atpCode === code
                              ? 'bg-cyan-500 text-slate-950 shadow-sm'
                              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span>{code}</span>
                          {selectedEq && (
                            <span
                              className={`mt-0.5 text-[9px] font-semibold ${
                                atpCode === code
                                  ? 'text-slate-900'
                                  : unlocked
                                  ? 'text-emerald-400'
                                  : 'text-slate-500'
                              }`}
                            >
                              {unlocked ? 'Cx Unlocked' : st?.internalStatus === 'Submitted for Internal Review' ? 'Pending Appr' : 'Cx Locked'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* If ATP-03, select Cx vs TAB */}
                {atpCode === 'ATP-03' && (
                  <div className="pt-2 border-t border-slate-800">
                    <label className="block text-xs font-semibold text-cyan-300 mb-1">
                      Select ATP-03 Activity Sub-Type (Cx vs TAB):
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['Cx', 'TAB'] as const).map((sub) => {
                        const subState = stageMap[`ATP-03:${sub}`];
                        const subUnlocked = !!subState?.consultantUnlocked;
                        return (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => setAtpSubType(sub)}
                            className={`rounded-lg py-2 px-3 text-xs font-bold transition-all flex items-center justify-between ${
                              atpSubType === sub
                                ? 'bg-cyan-500 text-slate-950'
                                : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            <span>
                              {sub === 'Cx'
                                ? 'Cx (Functional Performance)'
                                : 'TAB (Testing & Balancing)'}
                            </span>
                            {selectedEq && (
                              <span
                                className={`text-[10px] font-mono ${
                                  atpSubType === sub
                                    ? 'text-slate-900'
                                    : subUnlocked
                                    ? 'text-emerald-400'
                                    : 'text-slate-500'
                                }`}
                              >
                                {subUnlocked ? 'Unlocked' : 'Locked'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* CHECKLIST SECTION: Admin can Select Existing OR Write New Checklist */}
          <div className="rounded-xl border border-cyan-900/40 bg-cyan-950/10 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <CheckSquare className="h-4 w-4 text-cyan-400" />
                <span className="text-xs font-bold text-white">Reference Checklist Protocol:</span>
              </div>

              {/* Mode Toggle */}
              <div className="flex items-center space-x-1 rounded-lg bg-slate-950 p-1 border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setChecklistMode('existing')}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    checklistMode === 'existing'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Select Existing
                </button>
                <button
                  type="button"
                  onClick={() => setChecklistMode('custom')}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    checklistMode === 'custom'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  ✍️ Write Checklist
                </button>
              </div>
            </div>

            {/* Existing Checklist Selector */}
            {checklistMode === 'existing' ? (
              <div className="space-y-2">
                <div className="flex items-center space-x-2">
                  <select
                    value={checklistId}
                    onChange={(e) => setChecklistId(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    {checklists.map((cl) => (
                      <option key={cl.id} value={cl.id}>
                        {cl.title} ({cl.code} • {cl.items.length} items)
                      </option>
                    ))}
                  </select>

                  {selectedChecklistObj && (
                    <button
                      type="button"
                      onClick={() => setPreviewChecklist(selectedChecklistObj)}
                      className="flex items-center space-x-1 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Preview</span>
                    </button>
                  )}
                </div>
                {selectedChecklistObj && (
                  <p className="text-[11px] text-slate-400">
                    Includes {selectedChecklistObj.items.length} verification points under {selectedChecklistObj.revision}.
                  </p>
                )}
              </div>
            ) : (
              /* Custom Checklist Builder */
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      Checklist Title:
                    </label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="e.g. AHU-001 Vibration &amp; Airflow Protocol"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      Target Equipment Type:
                    </label>
                    <input
                      type="text"
                      value={customEquipType}
                      onChange={(e) => setCustomEquipType(e.target.value)}
                      placeholder="e.g. Air Handling Unit"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Items List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-300">
                      Inspection Items ({customItems.length}):
                    </span>
                    <button
                      type="button"
                      onClick={handleAddCustomItem}
                      className="flex items-center space-x-1 text-[11px] font-bold text-cyan-400 hover:text-cyan-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Inspection Item</span>
                    </button>
                  </div>

                  {customItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-cyan-400 text-[11px]">
                          Item #{idx + 1}
                        </span>
                        {customItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomItem(idx)}
                            className="text-red-400 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={item.description}
                          onChange={(e) => handleUpdateCustomItem(idx, 'description', e.target.value)}
                          placeholder="Verification item description"
                          className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={item.acceptanceCriteria}
                          onChange={(e) => handleUpdateCustomItem(idx, 'acceptanceCriteria', e.target.value)}
                          placeholder="Acceptance criteria"
                          className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <select
                            value={item.responseType}
                            onChange={(e) => handleUpdateCustomItem(idx, 'responseType', e.target.value)}
                            className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-300"
                          >
                            <option value="Pass/Fail">Pass / Fail</option>
                            <option value="Measurement">Measurement</option>
                            <option value="Both">Both</option>
                          </select>
                        </div>
                        <div>
                          <input
                            type="text"
                            value={item.unit || ''}
                            onChange={(e) => handleUpdateCustomItem(idx, 'unit', e.target.value)}
                            placeholder="Unit (e.g. CFM, Amp)"
                            className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-300"
                          />
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center">
                          Technician will log field response
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Assignee & Schedule row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Assign to Field Member:
              </label>
              <select
                value={assignedToUserId}
                onChange={(e) => setAssignedToUserId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              >
                {filteredUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} (@{u.username} • {u.discipline})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Est. Duration:
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              >
                <option value={45}>45 mins</option>
                <option value={60}>60 mins</option>
                <option value={90}>90 mins</option>
                <option value={120}>2 hours</option>
                <option value={180}>3 hours</option>
                <option value={240}>4 hours</option>
              </select>
            </div>
          </div>

          {/* Schedule Date & Time */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Date:</label>
              <input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Time:</label>
              <input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Priority */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Priority Level:</label>
            <div className="grid grid-cols-4 gap-2">
              {(['Critical', 'High', 'Medium', 'Low'] as Priority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={`rounded-xl py-1.5 text-xs font-bold transition-all ${
                    priority === p
                      ? p === 'Critical'
                        ? 'bg-red-600 text-white shadow-md shadow-red-600/30'
                        : p === 'High'
                        ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/30'
                        : 'bg-cyan-600 text-white'
                      : 'border border-slate-800 bg-slate-950 text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Task Instructions & Description */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-300">
                Task Description &amp; Field Instructions for Technician:
              </label>
              <button
                type="button"
                onClick={generateSmartInstructions}
                className="flex items-center space-x-1 text-[11px] font-bold text-cyan-400 hover:text-cyan-300"
              >
                <Sparkles className="h-3 w-3" />
                <span>Auto-Generate Scope</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Provide clear technical instructions and acceptance criteria for the technician..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs text-slate-200 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end space-x-3 border-t border-slate-800 px-6 py-4 bg-slate-950/60">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          {(() => {
            const selectedEq = allEquipment.find((e) => e.id === equipmentId);
            const liveStageMap = selectedEq
              ? computeEquipmentATPStageWorkflowMap(selectedEq, liveTasks, liveApprovals, liveTwrs)
              : {};
            const stageMap = { ...(selectedEq?.atpStageWorkflowMap || {}), ...liveStageMap };
            const currentStageState = getATPStageState(
              stageMap,
              atpCode,
              atpCode === 'ATP-03' ? atpSubType : null
            );
            const consultantDisabled = testStage === 'Consultant' && !currentStageState?.consultantUnlocked;

            return (
              <button
                type="button"
                id="create-assignment-submit-btn"
                onClick={handleSubmit}
                disabled={submitting || !equipmentId || consultantDisabled}
                className="flex items-center space-x-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-xs font-bold text-white shadow-lg shadow-cyan-500/25 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>{submitting ? 'Issuing Task...' : `Issue ${testStage} Task`}</span>
              </button>
            );
          })()}
        </div>
      </div>

      {/* Checklist Preview Modal */}
      {previewChecklist && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="relative flex max-h-[80vh] w-full max-w-xl flex-col rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-bold text-white">{previewChecklist.title}</h4>
                <p className="text-xs text-slate-400 font-mono">
                  {previewChecklist.code} • {previewChecklist.items.length} verification items
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewChecklist(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-4 space-y-2">
              {previewChecklist.items.map((it, idx) => (
                <div
                  key={it.id || idx}
                  className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs"
                >
                  <div className="font-semibold text-white">
                    {it.itemNo || it.itemNumber || it.order || idx + 1}. {it.description}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    <span className="text-slate-300">Criteria:</span> {it.acceptanceCriteria}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-right pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPreviewChecklist(null)}
                className="rounded-xl bg-slate-800 px-4 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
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

