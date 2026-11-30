import {
  AdminApproval,
  ATPCode,
  ATPStageWorkflowState,
  ATPSubType,
  buildATPStageKey,
  canonicalTag,
  ConsultantTestStatus,
  EquipmentItem,
  formatATPStageLabel,
  InternalTestStatus,
  TWRDocument,
  TaskAssignment,
} from '../types.js';

const PASS_STATUSES = new Set([
  'Completed–Pass',
  'Completed - Pass',
  'Approved Pass',
  'Passed',
  'Completed',
]);

function isPassStatus(status?: string): boolean {
  return !!status && PASS_STATUSES.has(status);
}

function eqMatchesAssignment(eq: EquipmentItem, a: TaskAssignment): boolean {
  if (eq.projectId && a.projectId && eq.projectId !== a.projectId) return false;
  if (a.equipmentId === eq.id) return true;
  return canonicalTag(a.equipmentTag) !== '' && canonicalTag(a.equipmentTag) === canonicalTag(eq.tag);
}

export function computeEquipmentATPStageWorkflowMap(
  eq: EquipmentItem,
  allAssignments: TaskAssignment[],
  allApprovals: AdminApproval[] = [],
  allTwrs: TWRDocument[] = []
): Record<string, ATPStageWorkflowState> {
  const eqAssignments = allAssignments.filter(
    (a) => a.status !== 'Cancelled' && eqMatchesAssignment(eq, a)
  );

  // Determine canonical stage list for this equipment item
  const basePhases =
    eq.atpPhases && eq.atpPhases.length > 0
      ? eq.atpPhases
      : ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];

  const stageSpecs: Array<{ atpCode: ATPCode; atpSubType: ATPSubType; stageKey: string }> = [];
  const seenKeys = new Set<string>();

  const pushSpec = (code: ATPCode, subType: ATPSubType) => {
    const key = buildATPStageKey(code, subType);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      stageSpecs.push({ atpCode: code, atpSubType: subType, stageKey: key });
    }
  };

  for (const p of basePhases) {
    const code = p as ATPCode;
    if (code === 'ATP-03') {
      pushSpec('ATP-03', 'Cx');
      pushSpec('ATP-03', 'TAB');
      // Include un-subtyped ATP-03 only if legacy assignments exist without Cx/TAB
      if (eqAssignments.some((a) => a.atpCode === 'ATP-03' && !a.atpSubType)) {
        pushSpec('ATP-03', null);
      }
    } else {
      pushSpec(code, null);
    }
  }

  for (const a of eqAssignments) {
    pushSpec(a.atpCode, a.atpCode === 'ATP-03' ? a.atpSubType || null : null);
  }

  const approvalsByAsg = new Map<string, AdminApproval[]>();
  for (const ap of allApprovals) {
    const list = approvalsByAsg.get(ap.assignmentId) || [];
    list.push(ap);
    approvalsByAsg.set(ap.assignmentId, list);
  }
  for (const list of approvalsByAsg.values()) {
    list.sort((a, b) => new Date(b.approvedAt).getTime() - new Date(a.approvedAt).getTime());
  }

  const result: Record<string, ATPStageWorkflowState> = {};

  for (const spec of stageSpecs) {
    const stageLabel = formatATPStageLabel(spec.atpCode, spec.atpSubType);
    const stageAsgs = eqAssignments
      .filter(
        (a) =>
          a.atpCode === spec.atpCode &&
          ((a.atpSubType || null) === (spec.atpSubType || null))
      )
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      );

    const internalAsgs = stageAsgs.filter((a) => (a.testStage || 'Internal') === 'Internal');
    const consultantAsgs = stageAsgs.filter((a) => a.testStage === 'Consultant');

    let internalStatus: InternalTestStatus = 'Not Started';
    let internalAdminDecision: ATPStageWorkflowState['internalAdminDecision'];
    let internalAssignmentId: string | undefined;
    let internalApprovalId: string | undefined;
    let internalApprovedAt: string | undefined;
    let internalApprovedByName: string | undefined;
    let consultantUnlocked = false;
    let consultantUnlockReason = `Locked: Internal ${stageLabel} test has not been started.`;

    if (internalAsgs.length > 0) {
      const activeInternal = internalAsgs.filter((a) => a.active !== false);
      const hasSubmitted = activeInternal.find((a) => a.status === 'Submitted for Review');
      const hasReturned = activeInternal.find((a) => a.status === 'Returned for Correction');
      const hasRetestInProgress = activeInternal.find((a) => a.status === 'Retest In Progress');
      const hasInProgress = activeInternal.find((a) => a.status === 'In Progress');
      const hasAssigned = activeInternal.find(
        (a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled'
      );

      // An Internal assignment only unlocks Consultant if it is Completed-Pass AND Admin Approved as Approve-Pass
      const approvedPassInternal = internalAsgs.find((ia) => {
        if (!isPassStatus(ia.status)) return false;
        const asgApprovals = approvalsByAsg.get(ia.id) || [];
        if (asgApprovals.length > 0) {
          return asgApprovals[0].decision === 'Approve–Pass';
        }
        // Fallback when approvals array is unavailable or legacy record without separate approval object
        return true;
      });

      const latestInternal = internalAsgs[0];
      const latestApprovals = latestInternal ? approvalsByAsg.get(latestInternal.id) || [] : [];
      const latestApp = latestApprovals[0];

      if (hasSubmitted) {
        internalStatus = 'Submitted for Internal Review';
        internalAdminDecision = 'Pending';
        internalAssignmentId = hasSubmitted.id;
        consultantUnlockReason = `Locked: Internal ${stageLabel} submitted — awaiting Admin Approval.`;
      } else if (hasReturned) {
        internalStatus = 'Returned for Correction';
        internalAdminDecision = latestApp?.decision || 'Return for Correction';
        internalAssignmentId = hasReturned.id;
        consultantUnlockReason = `Locked: Internal ${stageLabel} returned for correction.`;
      } else if (hasRetestInProgress) {
        internalStatus = 'Retest Required';
        internalAdminDecision = latestApp?.decision || 'Request Retest';
        internalAssignmentId = hasRetestInProgress.id;
        consultantUnlockReason = `Locked: Internal ${stageLabel} requires retest & Admin Pass.`;
      } else if (hasInProgress) {
        internalStatus = 'In Progress';
        internalAdminDecision = 'Pending';
        internalAssignmentId = hasInProgress.id;
        consultantUnlockReason = `Locked: Internal ${stageLabel} test is currently in progress.`;
      } else if (hasAssigned) {
        internalStatus = 'Assigned';
        internalAdminDecision = 'Pending';
        internalAssignmentId = hasAssigned.id;
        consultantUnlockReason = `Locked: Internal ${stageLabel} assigned — complete & obtain Admin Pass first.`;
      } else if (approvedPassInternal) {
        const passApps = approvalsByAsg.get(approvedPassInternal.id) || [];
        const passApp = passApps[0];
        internalStatus = 'Internal Test — Passed';
        internalAdminDecision = 'Approve–Pass';
        internalAssignmentId = approvedPassInternal.id;
        internalApprovalId = passApp?.id || approvedPassInternal.adminApprovalId;
        internalApprovedAt = passApp?.approvedAt || approvedPassInternal.updatedAt;
        internalApprovedByName = passApp?.adminName;
        consultantUnlocked = true;
        consultantUnlockReason = `Unlocked: Internal ${stageLabel} Admin-Approved Pass${
          internalApprovedByName ? ` (${internalApprovedByName})` : ''
        }.`;
      } else if (latestInternal?.status === 'Retest Required') {
        internalStatus = 'Retest Required';
        internalAdminDecision = latestApp?.decision || 'Request Retest';
        internalAssignmentId = latestInternal.id;
        consultantUnlockReason = `Locked: Internal ${stageLabel} retest required.`;
      } else if (latestInternal?.status === 'Failed' || internalAsgs.some((a) => a.status === 'Failed')) {
        internalStatus = 'Internal Test — Failed';
        internalAdminDecision = latestApp?.decision || 'Approve–Fail';
        internalAssignmentId = latestInternal?.id;
        consultantUnlockReason = `Locked: Internal ${stageLabel} failed — must pass & receive Admin Approval.`;
      }
    }

    let consultantStatus: ConsultantTestStatus = 'Not Ready';
    let consultantAdminDecision: ATPStageWorkflowState['consultantAdminDecision'];
    let consultantAssignmentId: string | undefined;

    if (consultantUnlocked) {
      if (consultantAsgs.length === 0) {
        consultantStatus = 'Ready for Inspection — Consultant';
      } else {
        const activeConsultant = consultantAsgs.filter((a) => a.active !== false);
        const hasSubmitted = activeConsultant.find((a) => a.status === 'Submitted for Review');
        const hasReturned = activeConsultant.find((a) => a.status === 'Returned for Correction');
        const hasRetestInProgress = activeConsultant.find((a) => a.status === 'Retest In Progress');
        const hasInProgress = activeConsultant.find((a) => a.status === 'In Progress');
        const hasAssigned = activeConsultant.find(
          (a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled'
        );
        const passedConsultant = consultantAsgs.find((a) => isPassStatus(a.status));
        const latestConsultant = consultantAsgs[0];
        const latestCApp = latestConsultant ? (approvalsByAsg.get(latestConsultant.id) || [])[0] : undefined;

        if (hasSubmitted) {
          consultantStatus = 'Submitted for Consultant Review';
          consultantAdminDecision = 'Pending';
          consultantAssignmentId = hasSubmitted.id;
        } else if (hasReturned) {
          consultantStatus = 'Returned for Correction';
          consultantAdminDecision = latestCApp?.decision || 'Return for Correction';
          consultantAssignmentId = hasReturned.id;
        } else if (hasRetestInProgress) {
          consultantStatus = 'Retest Required';
          consultantAdminDecision = latestCApp?.decision || 'Request Retest';
          consultantAssignmentId = hasRetestInProgress.id;
        } else if (hasInProgress) {
          consultantStatus = 'In Progress';
          consultantAdminDecision = 'Pending';
          consultantAssignmentId = hasInProgress.id;
        } else if (hasAssigned) {
          consultantStatus = 'Assigned';
          consultantAdminDecision = 'Pending';
          consultantAssignmentId = hasAssigned.id;
        } else if (passedConsultant) {
          const cApp = (approvalsByAsg.get(passedConsultant.id) || [])[0];
          consultantStatus = 'Consultant Test — Passed';
          consultantAdminDecision = cApp?.decision || 'Approve–Pass';
          consultantAssignmentId = passedConsultant.id;
        } else if (latestConsultant?.status === 'Retest Required') {
          consultantStatus = 'Retest Required';
          consultantAdminDecision = latestCApp?.decision || 'Request Retest';
          consultantAssignmentId = latestConsultant.id;
        } else if (latestConsultant?.status === 'Failed' || consultantAsgs.some((a) => a.status === 'Failed')) {
          consultantStatus = 'Consultant Test — Failed';
          consultantAdminDecision = latestCApp?.decision || 'Approve–Fail';
          consultantAssignmentId = latestConsultant?.id;
        } else {
          consultantStatus = 'Ready for Inspection — Consultant';
        }
      }
    }

    const stageTwrs = allTwrs
      .filter((t) => {
        if (eq.projectId && t.projectId && t.projectId !== eq.projectId) return false;
        const eqMatch =
          t.equipmentId === eq.id ||
          (canonicalTag(t.equipmentTag) !== '' && canonicalTag(t.equipmentTag) === canonicalTag(eq.tag));
        if (!eqMatch) return false;
        if (consultantAssignmentId && t.assignmentId === consultantAssignmentId) return true;
        if (t.atpCode && t.atpCode !== spec.atpCode) return false;
        if (spec.atpCode === 'ATP-03' && t.atpSubType && t.atpSubType !== spec.atpSubType) return false;
        // Match via assignment if TWR doesn't carry atpCode
        const twrAsg = eqAssignments.find((a) => a.id === t.assignmentId);
        if (twrAsg) {
          return (
            twrAsg.atpCode === spec.atpCode &&
            (twrAsg.atpSubType || null) === (spec.atpSubType || null)
          );
        }
        return t.atpCode === spec.atpCode;
      })
      .sort((a, b) => (b.revisionNumber || 0) - (a.revisionNumber || 0));

    const latestTwr = stageTwrs[0];

    result[spec.stageKey] = {
      stageKey: spec.stageKey,
      atpCode: spec.atpCode,
      atpSubType: spec.atpSubType,
      internalStatus,
      internalAdminDecision,
      internalAssignmentId,
      internalApprovalId,
      internalApprovedAt,
      internalApprovedByName,
      consultantUnlocked,
      consultantUnlockReason,
      consultantStatus,
      consultantAdminDecision,
      consultantAssignmentId,
      latestTwrDocumentId: latestTwr?.id,
      latestTwrFileName: latestTwr?.originalFileName,
      latestTwrRevision: latestTwr?.revisionNumber,
    };
  }

  return result;
}

export function getATPStageState(
  stageMap: Record<string, ATPStageWorkflowState> | undefined,
  atpCode: ATPCode | string,
  atpSubType?: ATPSubType | string | null
): ATPStageWorkflowState | undefined {
  if (!stageMap) return undefined;
  const exactKey = buildATPStageKey(atpCode, atpSubType);
  if (stageMap[exactKey]) return stageMap[exactKey];
  if (atpCode === 'ATP-03' && !atpSubType) {
    return stageMap['ATP-03'] || stageMap['ATP-03:Cx'] || stageMap['ATP-03:TAB'];
  }
  return undefined;
}
