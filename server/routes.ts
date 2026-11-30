import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { verifyPassword } from './crypto.js';
import { dbService } from './db.js';
import { realtimeHub } from './realtime.js';
import { twrStorageService } from './twrStorage.js';
import { googleDriveService } from './driveService.js';

export const apiRouter = express.Router();

function extractDriveToken(req: Request): string | undefined {
  const hdr = req.headers['x-google-drive-token'];
  if (typeof hdr === 'string' && hdr.trim().length > 10) {
    return hdr.trim();
  }
  return undefined;
}

function parseCookieToken(cookieHeader?: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === 'mep_session_token' && val) {
      return decodeURIComponent(val);
    }
  }
  return null;
}

// Middleware: Extract user from Bearer token
export function requireAuth(req: Request, res: Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. No session token provided.' });
  }

  const token = authHeader.substring(7).trim();
  const user = dbService.getUserByToken(token);

  if (!user) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }

  (req as any).user = user;
  (req as any).token = token;
  next();
}

// Middleware: Accept Bearer token OR HttpOnly session cookie (supports authenticated Excel/browser TWR links)
export function requireAuthWithCookie(req: Request, res: Response, next: express.NextFunction) {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else {
    token = parseCookieToken(req.headers.cookie);
  }

  if (!token) {
    if (req.headers.accept && req.headers.accept.includes('text/html')) {
      return res.status(401).send(
        '<!doctype html><html><body style="font-family:sans-serif;background:#0f172a;color:#e2e8f0;padding:40px;text-align:center;"><h2>Authentication Required</h2><p>Please sign in to the MEP Testing & Commissioning Portal first to access protected TWR documents.</p><a href="/" style="color:#22d3ee;">Return to Portal Sign-In</a></body></html>'
      );
    }
    return res.status(401).json({ error: 'Authentication required to access TWR document.' });
  }

  const user = dbService.getUserByToken(token);
  if (!user) {
    if (req.headers.accept && req.headers.accept.includes('text/html')) {
      return res.status(401).send(
        '<!doctype html><html><body style="font-family:sans-serif;background:#0f172a;color:#e2e8f0;padding:40px;text-align:center;"><h2>Session Expired</h2><p>Your session has expired. Please sign in to the MEP Testing & Commissioning Portal again.</p><a href="/" style="color:#22d3ee;">Sign In</a></body></html>'
      );
    }
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }

  (req as any).user = user;
  (req as any).token = token;
  next();
}

export function requireAdmin(req: Request, res: Response, next: express.NextFunction) {
  const user = (req as any).user;
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrative privileges required.' });
  }
  next();
}

// ==========================================
// Real-Time SSE Endpoint
// ==========================================
apiRouter.get('/realtime', (req: Request, res: Response) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  res.write(': connected\n\n');
  realtimeHub.subscribe(res);
});

// ==========================================
// Authentication Routes (Non-persistent, strictly typed ID & password)
// ==========================================
apiRouter.post('/auth/login', (req: Request, res: Response) => {
  const { identifier, password } = req.body;

  if (!identifier || !password) {
    return res.status(400).json({ error: 'Please enter your username/email and password.' });
  }

  const userRecord = dbService.getUserByEmailOrUsername(identifier);
  if (!userRecord) {
    return res.status(401).json({ error: 'Invalid credentials. Please check your username and password.' });
  }

  const { user, passwordHash } = userRecord;

  if (!user.active) {
    return res.status(403).json({ error: 'This account has been deactivated. Please contact Amersohail (Administrator).' });
  }

  const isValid = verifyPassword(password, passwordHash);
  if (!isValid) {
    return res.status(401).json({ error: 'Invalid credentials. Please check your username and password.' });
  }

  const token = dbService.createSession(user.id);
  dbService.logAudit(user, 'USER_LOGIN', 'Session', user.id, `User @${user.username} signed in.`);

  // Set HttpOnly session cookie so authenticated Excel/browser TWR download hyperlinks stay protected without public links
  res.cookie('mep_session_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  return res.json({
    token,
    user,
  });
});

apiRouter.get('/auth/me', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  return res.json({ user });
});

apiRouter.post('/auth/logout', requireAuth, (req: Request, res: Response) => {
  const token = (req as any).token;
  const user = (req as any).user;
  dbService.destroySession(token);
  dbService.logAudit(user, 'USER_LOGOUT', 'Session', user.id, `User @${user.username} signed out.`);
  res.clearCookie('mep_session_token', { path: '/' });
  return res.json({ success: true });
});

// ==========================================
// Dashboard Metrics
// ==========================================
apiRouter.get('/dashboard/metrics', requireAuth, (req: Request, res: Response) => {
  const projectId = req.query.projectId as string | undefined;
  const metrics = dbService.getDashboardMetrics(projectId);
  return res.json(metrics);
});

// ==========================================
// Projects & Hierarchy (Admin Full Management)
// ==========================================
apiRouter.get('/projects', (req: Request, res: Response) => {
  const projects = dbService.getProjects();
  return res.json(projects);
});

apiRouter.post('/projects', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const project = dbService.createProject(adminUser, req.body);
    return res.status(201).json(project);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.put('/projects/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const project = dbService.updateProject(adminUser, req.params.id, req.body);
    return res.json(project);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.delete('/projects/:id', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    await dbService.deleteProject(adminUser, req.params.id);
    return res.json({ success: true, message: 'Project removed successfully.' });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.get('/buildings', (req: Request, res: Response) => {
  const projectId = req.query.projectId as string | undefined;
  const buildings = dbService.getBuildings(projectId);
  return res.json(buildings);
});

// ==========================================
// Equipment Records (844 units)
// ==========================================
apiRouter.get('/equipment', requireAuth, (req: Request, res: Response) => {
  const { projectId, discipline, search } = req.query;
  const items = dbService.getEquipment({
    projectId: projectId as string,
    discipline: discipline as string,
    search: search as string,
  });
  return res.json(items);
});

apiRouter.get('/equipment/:id', requireAuth, (req: Request, res: Response) => {
  const result = dbService.getEquipmentById(req.params.id);
  if (!result) return res.status(404).json({ error: 'Equipment not found' });
  return res.json(result);
});

apiRouter.get('/equipment/:id/history', requireAuth, (req: Request, res: Response) => {
  const eqResult = dbService.getEquipmentById(req.params.id);
  if (!eqResult) return res.status(404).json({ error: 'Equipment not found' });
  return res.json(eqResult.history);
});

apiRouter.get('/equipment/:id/atp-stages', requireAuth, (req: Request, res: Response) => {
  const eqResult = dbService.getEquipmentById(req.params.id);
  if (!eqResult) return res.status(404).json({ error: 'Equipment not found' });
  const stageMap = dbService.computeEquipmentATPStageWorkflowMap(eqResult.equipment);
  return res.json({
    equipmentId: eqResult.equipment.id,
    equipmentTag: eqResult.equipment.tag,
    projectId: eqResult.equipment.projectId,
    stages: Object.values(stageMap),
    stageMap,
  });
});

// ==========================================
// CAS Activities (Planned Commissioning Activities)
// ==========================================
apiRouter.get('/cas-activities', requireAuth, (req: Request, res: Response) => {
  const { projectId, discipline, atpCode, search, limit, offset } = req.query;
  const data = dbService.getCASActivities({
    projectId: projectId as string,
    discipline: discipline as string,
    atpCode: atpCode as string,
    search: search as string,
    limit: limit ? parseInt(limit as string, 10) : 100,
    offset: offset ? parseInt(offset as string, 10) : 0,
  });
  return res.json(data);
});

apiRouter.post('/cas-activities', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const act = dbService.createCASActivity(adminUser, req.body);
    return res.status(201).json(act);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.put('/cas-activities/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const updated = dbService.updateCASActivity(adminUser, req.params.id, req.body);
    return res.json(updated);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.delete('/cas-activities/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = dbService.deleteCASActivity(adminUser, req.params.id);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.post('/cas-activities/batch-delete', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const { ids, projectId, deleteAllForProject, discipline, atpCode } = req.body;
    const result = await dbService.deleteCASActivitiesBatch(adminUser, { ids, projectId, deleteAllForProject, discipline, atpCode });
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.post('/cas-activities/batch-update', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const { ids, updates } = req.body;
    const result = await dbService.updateCASActivitiesBatch(adminUser, { ids, updates });
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.post('/cas-activities/import', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const adminUser = (req as any).user;
    const { activities, projectId, replaceExisting } = req.body;

    if (!Array.isArray(activities) || activities.length === 0) {
      return res.status(400).json({ error: 'Activities must be a non-empty array' });
    }

    const targetProjectId = projectId || (req.query.projectId as string);
    const result = await dbService.importCASActivities(adminUser, activities, targetProjectId, !!replaceExisting);
    return res.json(result);
  } catch (err: any) {
    console.error('[API] Error importing CAS activities:', err);
    return res.status(500).json({ error: err.message || 'Failed to import CAS activities' });
  }
});

// ==========================================
// Task Assignments
// ==========================================
apiRouter.get('/assignments', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const { status, discipline, projectId } = req.query;
  const assignments = dbService.getAssignments(user, {
    status: status as string,
    discipline: discipline as string,
    projectId: projectId as string,
  });
  return res.json(assignments);
});

apiRouter.get('/assignments/:id', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const result = dbService.getAssignmentById(req.params.id);
  if (!result) return res.status(404).json({ error: 'Assignment not found' });

  // Security: Team member can only view their own assignment
  if (user.role !== 'admin' && result.assignment.assignedToUserId !== user.id) {
    return res.status(403).json({ error: 'Access denied to this assignment.' });
  }

  return res.json(result);
});

// Admin creates assignment with unique partial index duplicate prevention
apiRouter.post('/assignments', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const assignment = dbService.createAssignment(adminUser, req.body);
    return res.status(201).json(assignment);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Admin updates assignment (edit technician, schedule, priority, checklist, instructions)
apiRouter.put('/assignments/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const updated = dbService.updateAssignment(adminUser, req.params.id, req.body);
    return res.json(updated);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Admin deletes/removes assigned task
apiRouter.delete('/assignments/:id', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = await dbService.deleteAssignment(adminUser, req.params.id);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Admin reassigns task to another team member
apiRouter.post('/assignments/:id/reassign', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  const { newUserId, remarks } = req.body;
  try {
    const result = dbService.reassignAssignment(adminUser, req.params.id, newUserId, remarks);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Team Member accepts assignment
apiRouter.post('/assignments/:id/accept', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const asg = dbService.acceptAssignment(user, req.params.id);
    return res.json(asg);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Team Member starts test
apiRouter.post('/assignments/:id/start', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const result = dbService.startTestExecution(user, req.params.id);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// Team Member submits test (validates MINIMUM 3 photos)
apiRouter.post('/assignments/:id/submit', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const result = dbService.submitTestExecution(user, req.params.id, req.body);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// ==========================================
// Admin Approvals (5 Decisions)
// ==========================================
apiRouter.get('/executions', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  return res.json(dbService.getExecutions(user));
});

apiRouter.get('/approvals', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  return res.json(dbService.getApprovals(user));
});

apiRouter.post('/approvals/decide', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = dbService.decideApproval(adminUser, req.body);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// ==========================================
// Test Submissions (Stage-Separated Revision History)
// ==========================================
apiRouter.get('/test-submissions', requireAuth, (req: Request, res: Response) => {
  const { projectId, equipmentId, assignmentId, testStage } = req.query;
  const list = dbService.getTestSubmissions({
    projectId: projectId as string,
    equipmentId: equipmentId as string,
    assignmentId: assignmentId as string,
    testStage: testStage as any,
  });
  return res.json(list);
});

// ==========================================
// TWR — Consultant Test Cloud Document Management
// ==========================================
apiRouter.post('/twr/upload', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const driveToken = extractDriveToken(req);
    const twrDoc = await dbService.uploadTWRDocument(user, req.body, driveToken);
    return res.status(201).json(twrDoc);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to upload TWR document.' });
  }
});

apiRouter.post('/twr/:id/replace', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const driveToken = extractDriveToken(req);
    const twrDoc = await dbService.replaceTWRDocument(user, req.params.id, req.body, driveToken);
    return res.status(201).json(twrDoc);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to replace TWR document.' });
  }
});

apiRouter.post('/twr/:id/restore', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const driveToken = extractDriveToken(req);
    const targetRev = Number(req.body?.revisionNumber);
    if (!targetRev || Number.isNaN(targetRev)) {
      return res.status(400).json({ error: 'Valid target revisionNumber is required.' });
    }
    const result = await dbService.restoreProjectDocumentRevision(
      user,
      `doc-${req.params.id}`,
      targetRev,
      driveToken
    );
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to restore TWR revision.' });
  }
});

apiRouter.get('/twr', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const { projectId, equipmentName, equipmentTag, approvalStatus, search, latestOnly } = req.query;
  let docs = dbService.getTWRDocuments({
    projectId: projectId as string,
    equipmentName: equipmentName as string,
    equipmentTag: equipmentTag as string,
    approvalStatus: approvalStatus as string,
    search: search as string,
    latestOnly: latestOnly === 'true',
  });
  if (user.role !== 'admin') {
    const allowedProjects = new Set([user.primaryProjectId, ...(user.projectIds || [])].filter(Boolean));
    docs = docs.filter((d) => allowedProjects.size === 0 || allowedProjects.has(d.projectId));
  }
  return res.json(docs);
});

apiRouter.get('/twr/:id', requireAuth, (req: Request, res: Response) => {
  const twr = dbService.getTWRDocumentById(req.params.id);
  if (!twr) return res.status(404).json({ error: 'TWR document not found.' });
  const revisions = dbService.getDocumentRevisions(`doc-${twr.id}`);
  return res.json({ ...twr, revisions });
});

apiRouter.get('/twr/:id/download', requireAuthWithCookie, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const twr = dbService.getTWRDocumentById(req.params.id);
  if (!twr) return res.status(404).json({ error: 'TWR document not found.' });

  if (user.role !== 'admin') {
    const allowedProjects = new Set([user.primaryProjectId, ...(user.projectIds || [])].filter(Boolean));
    if (allowedProjects.size > 0 && !allowedProjects.has(twr.projectId)) {
      return res.status(403).json({ error: 'Access denied to this project TWR document.' });
    }
  }

  const buffer = await twrStorageService.readTWRBinary(twr, extractDriveToken(req));
  if (!buffer) {
    return res.status(404).json({ error: 'TWR binary file not found in cloud storage.' });
  }

  dbService.logAudit(user, 'DOWNLOAD_TWR', 'TWRDocument', twr.id, `Downloaded TWR ${twr.originalFileName} (Rev ${twr.revisionNumber})`);
  res.setHeader('Content-Type', twr.fileType || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${encodeURIComponent(twr.originalFileName)}"`
  );
  res.setHeader('Content-Length', String(buffer.length));
  return res.send(buffer);
});

apiRouter.get('/twr/:id/preview', requireAuthWithCookie, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const twr = dbService.getTWRDocumentById(req.params.id);
  if (!twr) return res.status(404).json({ error: 'TWR document not found.' });

  if (user.role !== 'admin') {
    const allowedProjects = new Set([user.primaryProjectId, ...(user.projectIds || [])].filter(Boolean));
    if (allowedProjects.size > 0 && !allowedProjects.has(twr.projectId)) {
      return res.status(403).json({ error: 'Access denied to this project TWR document.' });
    }
  }

  const buffer = await twrStorageService.readTWRBinary(twr, extractDriveToken(req));
  if (!buffer) {
    return res.status(404).json({ error: 'TWR binary file not found in cloud storage.' });
  }

  dbService.logAudit(user, 'PREVIEW_TWR', 'TWRDocument', twr.id, `Previewed TWR ${twr.originalFileName} (Rev ${twr.revisionNumber})`);
  res.setHeader('Content-Type', twr.fileType || 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${encodeURIComponent(twr.originalFileName)}"`
  );
  res.setHeader('Content-Length', String(buffer.length));
  return res.send(buffer);
});

// ==========================================
// Google Drive Cloud Storage & Unified Document Center
// ==========================================
apiRouter.get('/drive/status', requireAuth, async (req: Request, res: Response) => {
  try {
    const status = await dbService.getDriveStatus(extractDriveToken(req));
    return res.json(status);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to check Google Drive status.' });
  }
});

apiRouter.post('/drive/session-token', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  const driveToken = extractDriveToken(req) || req.body?.accessToken;
  if (!driveToken) {
    googleDriveService.setServerSessionUserToken(null);
    const status = await dbService.getDriveStatus();
    return res.json({ status });
  }
  try {
    googleDriveService.setServerSessionUserToken(driveToken, req.body?.email);
  } catch (err: any) {
    googleDriveService.setServerSessionUserToken(null);
    return res.status(403).json({ error: err?.message || 'Wrong Google Drive account.' });
  }
  const status = await dbService.getDriveStatus(driveToken);
  if (!status.connected || (status.authMode !== 'service-account' && !status.accountMatchesDesignated)) {
    googleDriveService.setServerSessionUserToken(null);
    return res.status(403).json({
      error: status.error || `Only ${status.designatedAccount} is authorized for Google Drive backups.`,
      status,
    });
  }
  dbService.logAudit(
    adminUser,
    'CONNECT_GOOGLE_DRIVE',
    'GoogleDrive',
    status.connectedEmail || 'oauth',
    `Connected Google Drive session (${status.connectedEmail || 'verified'})`
  );
  return res.json({ status });
});

apiRouter.post('/drive/test', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = await dbService.getDriveStatus(extractDriveToken(req));
    return res.json(status);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Google Drive connection test failed.' });
  }
});

apiRouter.post('/drive/init-folders', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = await dbService.initializeProjectDriveFolders(
      adminUser,
      req.body?.projectId,
      extractDriveToken(req)
    );
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to initialize Google Drive project folders.' });
  }
});

apiRouter.post('/drive/sync-pending', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = await dbService.syncPendingDocumentsToDrive(adminUser, extractDriveToken(req));
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to sync pending documents to Google Drive.' });
  }
});

apiRouter.get('/documents/analytics', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const projectId = req.query.projectId as string | undefined;
  return res.json(dbService.getDocumentAnalytics(user, projectId));
});

apiRouter.get('/documents', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const { sectionType, category, projectId, discipline, atpCode, testStage, equipmentTag, uploadedBy, search, latestOnly } = req.query;
  const docs = dbService.getProjectDocuments(user, {
    sectionType: sectionType as any,
    category: category as string,
    projectId: projectId as string,
    discipline: discipline as string,
    atpCode: atpCode as string,
    testStage: testStage as string,
    equipmentTag: equipmentTag as string,
    uploadedBy: uploadedBy as string,
    search: search as string,
    latestOnly: latestOnly === 'true',
  });
  return res.json(docs);
});

apiRouter.post('/documents/upload', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const result = await dbService.uploadProjectDocument(user, req.body, extractDriveToken(req));
    return res.status(201).json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to upload document.' });
  }
});

apiRouter.get('/documents/:id', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const docRec = dbService.getProjectDocumentById(req.params.id);
  if (!docRec) return res.status(404).json({ error: 'Document not found.' });
  if (user.role !== 'admin') {
    const allowedProjects = new Set([user.primaryProjectId, ...(user.projectIds || [])].filter(Boolean));
    if (allowedProjects.size > 0 && !allowedProjects.has(docRec.projectId)) {
      return res.status(403).json({ error: 'Access denied to this document.' });
    }
  }
  const revisions = dbService.getDocumentRevisions(docRec.id);
  return res.json({ document: docRec, revisions });
});

apiRouter.get('/documents/:id/revisions', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const docRec = dbService.getProjectDocumentById(req.params.id);
  if (!docRec) return res.status(404).json({ error: 'Document not found.' });
  if (user.role !== 'admin') {
    const allowedProjects = new Set([user.primaryProjectId, ...(user.projectIds || [])].filter(Boolean));
    if (allowedProjects.size > 0 && !allowedProjects.has(docRec.projectId)) {
      return res.status(403).json({ error: 'Access denied to this document.' });
    }
  }
  return res.json(dbService.getDocumentRevisions(docRec.id));
});

apiRouter.get('/documents/:id/preview', requireAuthWithCookie, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const docRec = dbService.getProjectDocumentById(req.params.id);
  if (!docRec) return res.status(404).json({ error: 'Document not found.' });
  if (user.role !== 'admin') {
    const allowedProjects = new Set([user.primaryProjectId, ...(user.projectIds || [])].filter(Boolean));
    if (allowedProjects.size > 0 && !allowedProjects.has(docRec.projectId)) {
      return res.status(403).json({ error: 'Access denied to this document.' });
    }
  }
  const buffer = await twrStorageService.readProjectDocumentBinary(docRec, extractDriveToken(req));
  if (!buffer) {
    return res.status(404).json({ error: 'Stored document file not found.' });
  }
  dbService.logAudit(user, 'PREVIEW_DOCUMENT', 'ProjectDocument', docRec.id, `Previewed ${docRec.originalFileName} (Rev ${docRec.revisionNumber})`);
  res.setHeader('Content-Type', docRec.fileType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(docRec.originalFileName)}"`);
  res.setHeader('Content-Length', String(buffer.length));
  return res.send(buffer);
});

apiRouter.get('/documents/:id/download', requireAuthWithCookie, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const docRec = dbService.getProjectDocumentById(req.params.id);
  if (!docRec) return res.status(404).json({ error: 'Document not found.' });
  if (user.role !== 'admin') {
    const allowedProjects = new Set([user.primaryProjectId, ...(user.projectIds || [])].filter(Boolean));
    if (allowedProjects.size > 0 && !allowedProjects.has(docRec.projectId)) {
      return res.status(403).json({ error: 'Access denied to this document.' });
    }
  }
  const buffer = await twrStorageService.readProjectDocumentBinary(docRec, extractDriveToken(req));
  if (!buffer) {
    return res.status(404).json({ error: 'Stored document file not found.' });
  }
  dbService.logAudit(user, 'DOWNLOAD_DOCUMENT', 'ProjectDocument', docRec.id, `Downloaded ${docRec.originalFileName} (Rev ${docRec.revisionNumber})`);
  res.setHeader('Content-Type', docRec.fileType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(docRec.originalFileName)}"`);
  res.setHeader('Content-Length', String(buffer.length));
  return res.send(buffer);
});

apiRouter.post('/documents/:id/replace', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const result = await dbService.replaceProjectDocument(user, req.params.id, req.body, extractDriveToken(req));
    return res.status(201).json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to replace document.' });
  }
});

apiRouter.post('/documents/:id/restore', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const targetRev = Number(req.body?.revisionNumber);
    if (!targetRev || Number.isNaN(targetRev)) {
      return res.status(400).json({ error: 'Valid target revisionNumber is required.' });
    }
    const result = await dbService.restoreProjectDocumentRevision(user, req.params.id, targetRev, extractDriveToken(req));
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to restore document revision.' });
  }
});

apiRouter.delete('/documents/:id', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = await dbService.deleteProjectDocument(
      adminUser,
      req.params.id,
      extractDriveToken(req),
      req.query.trashDrive !== 'false'
    );
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to delete document.' });
  }
});

// ==========================================
// Checklists
// ==========================================
apiRouter.get('/checklists', requireAuth, (req: Request, res: Response) => {
  const checklists = dbService.getChecklists();
  return res.json(checklists);
});

apiRouter.post('/checklists', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const checklist = dbService.createChecklist(adminUser, req.body);
    return res.status(201).json(checklist);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.put('/checklists/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const updated = dbService.updateChecklist(adminUser, req.params.id, req.body);
    return res.json(updated);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.delete('/checklists/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = dbService.deleteChecklist(adminUser, req.params.id);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// ==========================================
// Team Members (Admin Only)
// ==========================================
apiRouter.get('/users', requireAuth, (req: Request, res: Response) => {
  const projectId = req.query.projectId as string | undefined;
  const users = dbService.getUsers(projectId);
  return res.json(users);
});

apiRouter.post('/users', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const newUser = dbService.createTeamMember(adminUser, req.body);
    return res.status(201).json(newUser);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.patch('/users/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const updatedUser = dbService.updateTeamMember(adminUser, req.params.id, req.body);
    return res.json(updatedUser);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.delete('/users/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    dbService.deleteTeamMember(adminUser, req.params.id);
    return res.json({ success: true, message: 'Team member removed successfully.' });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.patch('/users/:id/status', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  const { active } = req.body;
  try {
    const user = dbService.updateUserStatus(adminUser, req.params.id, active);
    return res.json(user);
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.post('/users/:id/reset-password', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  const { newPassword } = req.body;
  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long' });
  }
  try {
    dbService.resetUserPassword(adminUser, req.params.id, newPassword);
    return res.json({ success: true, message: 'Password has been reset successfully.' });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// ==========================================
// Notifications
// ==========================================
apiRouter.get('/notifications', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const notifications = dbService.getNotificationsForUser(user.id);
  return res.json(notifications);
});

apiRouter.post('/notifications/:id/read', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const ok = dbService.markNotificationAsRead(user.id, req.params.id);
  return res.json({ success: ok });
});

apiRouter.post('/notifications/read-all', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  dbService.markAllNotificationsAsRead(user.id);
  return res.json({ success: true });
});

apiRouter.delete('/notifications/:id', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const ok = await dbService.deleteNotification(user.id, req.params.id);
  return res.json({ success: ok });
});

// ==========================================
// Audit Log
// ==========================================
apiRouter.get('/audit-log', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
  const logs = dbService.getAuditLog(limit);
  return res.json(logs);
});

// ==========================================
// Persistent User & System Settings
// ==========================================
apiRouter.get('/settings/user', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  const settings = dbService.getUserSettings(user.id);
  return res.json({ settings });
});

apiRouter.put('/settings/user', requireAuth, (req: Request, res: Response) => {
  const user = (req as any).user;
  try {
    const settings = dbService.updateUserSettings(user.id, req.body);
    return res.json({ settings });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

apiRouter.get('/settings/system', requireAuth, (req: Request, res: Response) => {
  const settings = dbService.getSystemSettings();
  return res.json({ settings });
});

apiRouter.put('/settings/system', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const settings = dbService.updateSystemSettings(adminUser, req.body);
    return res.json({ settings });
  } catch (err: any) {
    return res.status(400).json({ error: err.message });
  }
});

// ==========================================
// Admin: Reset All Assignments to Zero (Fresh State)
// ==========================================
apiRouter.post('/admin/reset-assignments', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    const result = dbService.resetAssignmentsToZero(adminUser);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to reset assignments' });
  }
});

