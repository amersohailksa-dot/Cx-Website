import * as XLSX from 'xlsx';
import {
  EquipmentItem,
  TWRDocument,
  TaskAssignment,
  TestSubmissionRevision,
} from '../types';

export interface ExportWorkbookInput {
  equipment: EquipmentItem[];
  assignments: TaskAssignment[];
  twrDocuments: TWRDocument[];
  testSubmissions: TestSubmissionRevision[];
  originUrl?: string;
  projectName?: string;
}

const isPassStatus = (s?: string) =>
  ['Completed–Pass', 'Completed - Pass', 'Approved Pass', 'Passed', 'Completed'].includes(s || '');

function getPhaseStatus(
  eq: EquipmentItem,
  eqAssignments: TaskAssignment[],
  phase: string
): 'Passed' | 'In Progress' | 'Submitted' | 'Failed' | 'Planned' {
  const asg = eqAssignments.find((a) => a.atpCode === phase);
  if (asg) {
    if (isPassStatus(asg.status)) return 'Passed';
    if (asg.status === 'Failed' || asg.status === 'Returned for Correction') return 'Failed';
    if (asg.status === 'Submitted for Review') return 'Submitted';
    if (asg.status === 'In Progress' || asg.status === 'Accepted' || asg.status === 'Assigned') return 'In Progress';
    return 'In Progress';
  }
  if (eq.atpStatusMap && eq.atpStatusMap[phase]) {
    const s = eq.atpStatusMap[phase];
    if (s === 'Passed') return 'Passed';
    if (s === 'Testing' || s === 'Assigned') return 'In Progress';
    if (s === 'Failed') return 'Failed';
  }
  return 'Planned';
}

function deriveInternalStatus(eq: EquipmentItem, intAsgs: TaskAssignment[]): string {
  if (eq.internalTestStatus) return eq.internalTestStatus;
  if (intAsgs.length === 0) return 'Not Started';
  const activeInt = intAsgs.filter((a) => a.active !== false);
  if (activeInt.some((a) => a.status === 'Submitted for Review')) return 'Submitted for Internal Review';
  if (activeInt.some((a) => a.status === 'Returned for Correction')) return 'Returned for Correction';
  if (activeInt.some((a) => a.status === 'Retest In Progress')) return 'Retest Required';
  if (activeInt.some((a) => a.status === 'In Progress')) return 'In Progress';
  if (activeInt.some((a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled')) return 'Assigned';
  if (intAsgs.some((a) => isPassStatus(a.status))) return 'Internal Test — Passed';
  if (intAsgs.some((a) => a.status === 'Retest Required')) return 'Retest Required';
  if (intAsgs.some((a) => a.status === 'Failed')) return 'Internal Test — Failed';
  return 'Not Started';
}

function deriveConsultantStatus(
  eq: EquipmentItem,
  internalStatus: string,
  conAsgs: TaskAssignment[]
): string {
  if (eq.consultantTestStatus) return eq.consultantTestStatus;
  if (internalStatus !== 'Internal Test — Passed') return 'Not Ready';
  if (conAsgs.length === 0) return 'Ready for Inspection — Consultant';
  const activeCon = conAsgs.filter((a) => a.active !== false);
  if (activeCon.some((a) => a.status === 'Submitted for Review')) return 'Submitted for Consultant Review';
  if (activeCon.some((a) => a.status === 'Returned for Correction')) return 'Returned for Correction';
  if (activeCon.some((a) => a.status === 'Retest In Progress')) return 'Retest Required';
  if (activeCon.some((a) => a.status === 'In Progress')) return 'In Progress';
  if (activeCon.some((a) => a.status === 'Assigned' || a.status === 'Accepted' || a.status === 'Rescheduled')) return 'Assigned';
  if (conAsgs.some((a) => isPassStatus(a.status))) return 'Consultant Test — Passed';
  if (conAsgs.some((a) => a.status === 'Retest Required')) return 'Retest Required';
  if (conAsgs.some((a) => a.status === 'Failed')) return 'Consultant Test — Failed';
  return 'Ready for Inspection — Consultant';
}

function deriveOverallStatus(
  eq: EquipmentItem,
  internalStatus: string,
  consultantStatus: string
): string {
  if (internalStatus === 'Internal Test — Passed' && consultantStatus === 'Consultant Test — Passed') {
    return 'Fully Passed & Closed';
  }
  if (eq.overallCommissioningStatus) return eq.overallCommissioningStatus;
  if (internalStatus === 'Internal Test — Failed' || consultantStatus === 'Consultant Test — Failed') {
    return 'Failed';
  }
  if (consultantStatus === 'Ready for Inspection — Consultant') {
    return 'Ready for Inspection — Consultant';
  }
  if (consultantStatus !== 'Not Ready') {
    return 'Consultant Testing';
  }
  if (internalStatus !== 'Not Started') {
    return 'Internal Testing';
  }
  return 'Planned';
}

export function buildCommissioningWorkbook({
  equipment,
  assignments,
  twrDocuments,
  testSubmissions,
  originUrl,
}: ExportWorkbookInput): XLSX.WorkBook {
  const cleanOrigin = (
    originUrl || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000')
  ).replace(/\/+$/, '');

  const headers = [
    // Existing Equipment Progress Columns
    'Equipment Tag',
    'Equipment Name',
    'Discipline',
    'System',
    'Building',
    'Floor',
    'Location',
    'ATP-01 (IAT)',
    'ATP-02 (Pre-Cx)',
    'ATP-03 (Cx/TAB)',
    'ATP-04 (Interface)',
    'ATP-05 (IST)',
    'Passed Phases',
    'Total Phases',
    'Progress %',
    // 20 Mandatory Two-Stage & TWR Cloud Columns
    'Internal Test Status',
    'Internal Test Submission Date',
    'Internal Test Submitted By',
    'Internal Test Approval Status',
    'Internal Test Approved By',
    'Internal Test Approval Date',
    'Internal Test Remarks',
    'Consultant Test Status',
    'Consultant Test Submission Date',
    'Consultant Test Submitted By',
    'Consultant Test Approval Status',
    'Consultant Test Approved By',
    'Consultant Test Approval Date',
    'Consultant Test Remarks',
    'TWR File Name',
    'TWR Reference No.',
    'ATP Stage',
    'TWR Revision',
    'TWR Upload Date',
    'TWR Uploaded By',
    'TWR Download Link',
    'Google Drive Folder / Link',
    'Overall Equipment Status',
  ];

  const rows: any[][] = [headers];
  const hyperlinkCells: Array<{ rowIdx: number; colIdx: number; target: string; tooltip: string }> = [];
  const twrColIdx = headers.indexOf('TWR Download Link');
  const driveLinkColIdx = headers.indexOf('Google Drive Folder / Link');

  equipment.forEach((eq, idx) => {
    const eqTagUpper = (eq.tag || '').trim().toUpperCase();
    const eqAsgs = assignments.filter(
      (a) =>
        a.status !== 'Cancelled' &&
        (a.equipmentId === eq.id || (a.equipmentTag || '').trim().toUpperCase() === eqTagUpper)
    );

    const phases = ['ATP-01', 'ATP-02', 'ATP-03', 'ATP-04', 'ATP-05'];
    const p1 = getPhaseStatus(eq, eqAsgs, 'ATP-01');
    const p2 = getPhaseStatus(eq, eqAsgs, 'ATP-02');
    const p3 = getPhaseStatus(eq, eqAsgs, 'ATP-03');
    const p4 = getPhaseStatus(eq, eqAsgs, 'ATP-04');
    const p5 = getPhaseStatus(eq, eqAsgs, 'ATP-05');
    const passedCount = [p1, p2, p3, p4, p5].filter((s) => s === 'Passed').length;
    const progressPercent = `${Math.round((passedCount / phases.length) * 100)}%`;

    const intAsgs = eqAsgs.filter((a) => (a.testStage || 'Internal') === 'Internal');
    const conAsgs = eqAsgs.filter((a) => a.testStage === 'Consultant');

    const eqSubs = testSubmissions
      .filter((s) => s.equipmentId === eq.id || (s.equipmentTag || '').trim().toUpperCase() === eqTagUpper)
      .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));

    const latestIntSub = eqSubs.find((s) => s.testStage === 'Internal');
    const latestConSub = eqSubs.find((s) => s.testStage === 'Consultant');

    const eqTwrs = twrDocuments
      .filter((t) => t.equipmentId === eq.id || (t.equipmentTag || '').trim().toUpperCase() === eqTagUpper)
      .sort((a, b) => {
        if ((b.revisionNumber || 0) !== (a.revisionNumber || 0)) {
          return (b.revisionNumber || 0) - (a.revisionNumber || 0);
        }
        return (b.uploadedAt || '').localeCompare(a.uploadedAt || '');
      });

    const latestTwr = eqTwrs.find((t) => t.isLatestRevision !== false) || eqTwrs[0];

    const internalStatus = deriveInternalStatus(eq, intAsgs);
    const consultantStatus = deriveConsultantStatus(eq, internalStatus, conAsgs);
    const overallStatus = deriveOverallStatus(eq, internalStatus, consultantStatus);

    const internalApprovalStatus = latestIntSub?.approvalStatus || internalStatus;
    const consultantApprovalStatus = latestConSub?.approvalStatus || consultantStatus;

    let twrLinkCellText = 'Not Uploaded';
    const isApprovedConsultantPass =
      consultantStatus === 'Consultant Test — Passed' &&
      Boolean(latestTwr) &&
      latestTwr.approvalStatus === 'Consultant Test — Passed';

    if (isApprovedConsultantPass && latestTwr) {
      const targetUrl = `${cleanOrigin}/api/twr/${encodeURIComponent(latestTwr.id)}/download`;
      twrLinkCellText = targetUrl;
      hyperlinkCells.push({
        rowIdx: idx + 1,
        colIdx: twrColIdx,
        target: targetUrl,
        tooltip: `Download ${latestTwr.originalFileName} (Rev ${latestTwr.revisionNumber}) — Sign-in required`,
      });
    } else if (latestTwr) {
      twrLinkCellText =
        latestTwr.approvalStatus === 'Uploaded — Pending Submission' ||
        latestTwr.approvalStatus === 'Submitted for Consultant Review'
          ? `Pending Consultant Approval (${latestTwr.approvalStatus})`
          : latestTwr.approvalStatus;
    }

    const latestTwrStageLabel = latestTwr
      ? latestTwr.atpCode
        ? `${latestTwr.atpCode}${latestTwr.atpSubType ? ` (${latestTwr.atpSubType})` : ''}`
        : latestTwr.testType || ''
      : '';

    const driveLocationOrLink = latestTwr
      ? latestTwr.googleDriveWebViewLink ||
        latestTwr.googleDriveFolderPath ||
        latestTwr.logicalFolderPath ||
        ''
      : '';

    if (latestTwr?.googleDriveWebViewLink && driveLinkColIdx >= 0) {
      hyperlinkCells.push({
        rowIdx: idx + 1,
        colIdx: driveLinkColIdx,
        target: latestTwr.googleDriveWebViewLink,
        tooltip: `Open ${latestTwr.originalFileName} in Google Drive`,
      });
    }

    rows.push([
      eq.tag || '',
      eq.name || '',
      eq.discipline || '',
      eq.system || '',
      eq.buildingName || '',
      eq.floor || '',
      eq.location || '',
      p1,
      p2,
      p3,
      p4,
      p5,
      passedCount,
      phases.length,
      progressPercent,
      internalStatus,
      latestIntSub?.submittedAt || '',
      latestIntSub?.submittedByName || '',
      internalApprovalStatus,
      latestIntSub?.adminReviewerName || '',
      latestIntSub?.reviewedAt || '',
      latestIntSub?.adminRemarks || latestIntSub?.remarks || '',
      consultantStatus,
      latestConSub?.submittedAt || '',
      latestConSub?.submittedByName || '',
      consultantApprovalStatus,
      latestConSub?.adminReviewerName || '',
      latestConSub?.reviewedAt || '',
      latestConSub?.adminRemarks || latestConSub?.remarks || '',
      latestTwr?.originalFileName || 'Not Uploaded',
      latestTwr?.twrReferenceNumber || '',
      latestTwrStageLabel,
      latestTwr ? `Rev ${latestTwr.revisionNumber}` : '',
      latestTwr?.uploadedAt || '',
      latestTwr?.uploadedByName || '',
      twrLinkCellText,
      driveLocationOrLink,
      overallStatus,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(rows);

  // Attach Excel hyperlinks ONLY to Consultant Test — Passed approved TWR cells
  for (const h of hyperlinkCells) {
    const cellAddress = XLSX.utils.encode_cell({ r: h.rowIdx, c: h.colIdx });
    if (ws[cellAddress]) {
      ws[cellAddress].l = {
        Target: h.target,
        Tooltip: h.tooltip,
      };
    }
  }

  ws['!cols'] = headers.map((h) => {
    if (h === 'TWR Download Link' || h === 'Google Drive Folder / Link') return { wch: 52 };
    if (h === 'Equipment Name' || h === 'TWR File Name') return { wch: 30 };
    if (h.includes('Remarks') || h.includes('Status')) return { wch: 28 };
    if (h.includes('Date')) return { wch: 22 };
    return { wch: 18 };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Commissioning_TWR_Report');

  // Second sheet: Full Cloud TWR Revision Registry
  const twrHeaders = [
    'TWR ID',
    'TWR Reference No.',
    'Project Name',
    'Equipment Tag',
    'Equipment Name',
    'Discipline',
    'ATP Stage',
    'Test Stage',
    'Revision',
    'Latest',
    'File Name',
    'File Type',
    'Size (Bytes)',
    'Document Date',
    'Uploaded By',
    'Upload Date',
    'Approval Status',
    'Reviewer',
    'Approval Date',
    'Cloud Folder Path',
    'Google Drive Link',
    'TWR Download Link',
  ];
  const twrRows: any[][] = [twrHeaders];
  const twrSheetLinks: Array<{ rowIdx: number; colIdx: number; target: string; tooltip: string }> = [];
  const twrSheetLinkCol = twrHeaders.indexOf('TWR Download Link');
  const twrSheetDriveCol = twrHeaders.indexOf('Google Drive Link');

  twrDocuments.forEach((doc, idx) => {
    const approved = doc.approvalStatus === 'Consultant Test — Passed';
    const url = `${cleanOrigin}/api/twr/${encodeURIComponent(doc.id)}/download`;
    const linkVal = approved ? url : doc.approvalStatus;
    const atpStageLabel = doc.atpCode
      ? `${doc.atpCode}${doc.atpSubType ? ` (${doc.atpSubType})` : ''}`
      : '';
    if (approved) {
      twrSheetLinks.push({
        rowIdx: idx + 1,
        colIdx: twrSheetLinkCol,
        target: url,
        tooltip: `Download ${doc.originalFileName} (Rev ${doc.revisionNumber})`,
      });
    }
    if (doc.googleDriveWebViewLink && twrSheetDriveCol >= 0) {
      twrSheetLinks.push({
        rowIdx: idx + 1,
        colIdx: twrSheetDriveCol,
        target: doc.googleDriveWebViewLink,
        tooltip: `Open ${doc.originalFileName} in Google Drive`,
      });
    }
    twrRows.push([
      doc.id,
      doc.twrReferenceNumber || '',
      doc.projectName || '',
      doc.equipmentTag || '',
      doc.equipmentName || '',
      doc.discipline || '',
      atpStageLabel,
      doc.testType || 'Consultant Test',
      `Rev ${doc.revisionNumber}`,
      doc.isLatestRevision !== false ? 'Yes' : 'Superseded',
      doc.originalFileName,
      doc.fileType,
      doc.fileSizeBytes,
      doc.documentDate || '',
      doc.uploadedByName,
      doc.uploadedAt,
      doc.approvalStatus,
      doc.adminReviewerName || '',
      doc.approvalDateTime || '',
      doc.googleDriveFolderPath || doc.logicalFolderPath,
      doc.googleDriveWebViewLink || (doc.driveSyncPending ? 'Pending Google Drive Sync' : ''),
      linkVal,
    ]);
  });

  const twrWs = XLSX.utils.aoa_to_sheet(twrRows);
  for (const h of twrSheetLinks) {
    const cellAddress = XLSX.utils.encode_cell({ r: h.rowIdx, c: h.colIdx });
    if (twrWs[cellAddress]) {
      twrWs[cellAddress].l = {
        Target: h.target,
        Tooltip: h.tooltip,
      };
    }
  }
  twrWs['!cols'] = twrHeaders.map((h) => {
    if (h === 'Cloud Folder Path' || h === 'TWR Download Link' || h === 'Google Drive Link') return { wch: 52 };
    if (h === 'File Name' || h === 'Approval Status') return { wch: 28 };
    return { wch: 18 };
  });

  XLSX.utils.book_append_sheet(wb, twrWs, 'TWR_Cloud_Registry');

  return wb;
}

export function exportCommissioningWorkbookXlsx(input: ExportWorkbookInput): string {
  const wb = buildCommissioningWorkbook(input);
  const safeProject = (input.projectName || 'MEP_Project')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const datePart = new Date().toISOString().split('T')[0];
  const fileName = `${safeProject}_Commissioning_TWR_Report_${datePart}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
