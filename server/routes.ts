import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { verifyPassword } from './crypto.js';
import { dbService } from './db.js';
import { realtimeHub } from './realtime.js';

export const apiRouter = express.Router();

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

apiRouter.delete('/projects/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  try {
    dbService.deleteProject(adminUser, req.params.id);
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
  const { status, discipline } = req.query;
  const assignments = dbService.getAssignments(user, {
    status: status as string,
    discipline: discipline as string,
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
// Admin Approvals (4 Decisions)
// ==========================================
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

