import {
  AdminApproval,
  ATPCode,
  AuditLogEntry,
  CASActivity,
  Checklist,
  DashboardMetrics,
  Discipline,
  DocumentAnalyticsSummary,
  DocumentCategory,
  DocumentRevisionRecord,
  DocumentSectionType,
  DriveConnectionStatus,
  EquipmentHistoryEntry,
  EquipmentItem,
  NotificationItem,
  Project,
  ProjectDocument,
  SystemSettings,
  TWRDocument,
  TaskAssignment,
  TestExecution,
  TestStage,
  TestSubmissionRevision,
  User,
  UserSettings,
  ATPSubType,
} from '../types';
import { getDriveAccessToken } from './firebase';

const TOKEN_KEY = 'mep_session_token';

class ApiService {
  private getToken(): string | null {
    try {
      return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }

  public setToken(token: string) {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      // ignore storage errors in restricted contexts
    }
  }

  public clearToken() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const token = this.getToken();
    const driveToken = getDriveAccessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (driveToken) {
      headers['x-google-drive-token'] = driveToken;
    }

    const response = await fetch(endpoint, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({ error: response.statusText }));
      throw new Error(errData.error || `HTTP Error ${response.status}`);
    }

    return response.json();
  }

  // Auth
  public async login(identifier: string, password: string): Promise<{ token: string; user: User }> {
    const data = await this.request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    this.setToken(data.token);
    return data;
  }

  public hasToken(): boolean {
    return !!this.getToken();
  }

  public async getMe(): Promise<{ user: User | null }> {
    if (!this.getToken()) {
      return { user: null };
    }
    return this.request<{ user: User }>('/api/auth/me');
  }

  public async logout(): Promise<void> {
    try {
      await this.request('/api/auth/logout', { method: 'POST' });
    } finally {
      this.clearToken();
    }
  }

  // Dashboard
  public async getDashboardMetrics(projectId?: string): Promise<DashboardMetrics> {
    const url = projectId ? `/api/dashboard/metrics?projectId=${projectId}` : '/api/dashboard/metrics';
    return this.request<DashboardMetrics>(url);
  }

  // Projects & Buildings
  public async getProjects(): Promise<Project[]> {
    return this.request<Project[]>('/api/projects');
  }

  public async createProject(data: Partial<Project> & { buildingName?: string }): Promise<Project> {
    return this.request<Project>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public async updateProject(id: string, data: Partial<Project>): Promise<Project> {
    return this.request<Project>(`/api/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  public async deleteProject(id: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>(`/api/projects/${id}`, {
      method: 'DELETE',
    });
  }

  public async getBuildings(projectId?: string): Promise<any[]> {
    const url = projectId ? `/api/buildings?projectId=${projectId}` : '/api/buildings';
    return this.request<any[]>(url);
  }

  // Equipment
  public async getEquipment(params?: { projectId?: string; discipline?: string; search?: string }): Promise<EquipmentItem[]> {
    const q = new URLSearchParams();
    if (params?.projectId) q.set('projectId', params.projectId);
    if (params?.discipline) q.set('discipline', params.discipline);
    if (params?.search) q.set('search', params.search);
    return this.request<EquipmentItem[]>(`/api/equipment?${q.toString()}`);
  }

  public async getEquipmentDetails(id: string): Promise<{
    equipment: EquipmentItem;
    cas: CASActivity[];
    assignments: TaskAssignment[];
    twrDocuments: TWRDocument[];
    testSubmissions: TestSubmissionRevision[];
    history: EquipmentHistoryEntry[];
  }> {
    return this.request(`/api/equipment/${id}`);
  }

  public async getEquipmentHistory(id: string): Promise<EquipmentHistoryEntry[]> {
    return this.request<EquipmentHistoryEntry[]>(`/api/equipment/${id}/history`);
  }

  // CAS Activities
  public async getCASActivities(params?: {
    projectId?: string;
    discipline?: string;
    atpCode?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ items: CASActivity[]; total: number }> {
    const q = new URLSearchParams();
    if (params?.projectId) q.set('projectId', params.projectId);
    if (params?.discipline) q.set('discipline', params.discipline);
    if (params?.atpCode) q.set('atpCode', params.atpCode);
    if (params?.search) q.set('search', params.search);
    if (params?.limit) q.set('limit', String(params.limit));
    if (params?.offset) q.set('offset', String(params.offset));
    return this.request<{ items: CASActivity[]; total: number }>(`/api/cas-activities?${q.toString()}`);
  }

  public async createCASActivity(data: any): Promise<CASActivity> {
    return this.request<CASActivity>('/api/cas-activities', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public async updateCASActivity(id: string, data: any): Promise<CASActivity> {
    return this.request<CASActivity>(`/api/cas-activities/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  public async deleteCASActivity(id: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>(`/api/cas-activities/${id}`, {
      method: 'DELETE',
    });
  }

  public async batchDeleteCASActivities(params: {
    ids?: string[];
    projectId?: string;
    deleteAllForProject?: boolean;
    discipline?: string;
    atpCode?: string;
  }): Promise<{ success: boolean; deletedCount: number; message: string }> {
    return this.request<{ success: boolean; deletedCount: number; message: string }>('/api/cas-activities/batch-delete', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  public async batchUpdateCASActivities(params: {
    ids: string[];
    updates: {
      discipline?: Discipline;
      atpCode?: ATPCode;
      system?: string;
      buildingName?: string;
      plannedStartDate?: string;
      plannedFinishDate?: string;
    };
  }): Promise<{ success: boolean; updatedCount: number; message: string }> {
    return this.request<{ success: boolean; updatedCount: number; message: string }>('/api/cas-activities/batch-update', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  public async importCASActivities(
    activities: any[],
    projectId?: string,
    replaceExisting?: boolean
  ): Promise<{ addedCount: number; duplicateCount: number; total?: number }> {
    return this.request<{ addedCount: number; duplicateCount: number; total?: number }>('/api/cas-activities/import', {
      method: 'POST',
      body: JSON.stringify({ activities, projectId, replaceExisting }),
    });
  }

  // Assignments
  public async getAssignments(params?: { status?: string; discipline?: string; projectId?: string }): Promise<TaskAssignment[]> {
    const q = new URLSearchParams();
    if (params?.status) q.set('status', params.status);
    if (params?.discipline) q.set('discipline', params.discipline);
    if (params?.projectId) q.set('projectId', params.projectId);
    return this.request<TaskAssignment[]>(`/api/assignments?${q.toString()}`);
  }

  public async getAssignmentDetails(id: string): Promise<{
    assignment: TaskAssignment;
    execution?: TestExecution;
    checklist?: Checklist;
    approval?: AdminApproval;
    twrDocuments?: TWRDocument[];
    submissionRevisions?: TestSubmissionRevision[];
    equipmentHistory?: EquipmentHistoryEntry[];
  }> {
    return this.request(`/api/assignments/${id}`);
  }

  public async createAssignment(data: any): Promise<TaskAssignment> {
    return this.request<TaskAssignment>('/api/assignments', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public async updateAssignment(id: string, updates: Partial<TaskAssignment>): Promise<TaskAssignment> {
    return this.request<TaskAssignment>(`/api/assignments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  }

  public async deleteAssignment(id: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>(`/api/assignments/${id}`, {
      method: 'DELETE',
    });
  }

  public async resetAssignments(): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>('/api/admin/reset-assignments', {
      method: 'POST',
    });
  }

  public async reassignAssignment(id: string, newUserId: string, remarks?: string): Promise<TaskAssignment> {
    return this.request<TaskAssignment>(`/api/assignments/${id}/reassign`, {
      method: 'POST',
      body: JSON.stringify({ newUserId, remarks }),
    });
  }

  public async acceptAssignment(id: string): Promise<TaskAssignment> {
    return this.request<TaskAssignment>(`/api/assignments/${id}/accept`, {
      method: 'POST',
    });
  }

  public async startTest(id: string): Promise<{ assignment: TaskAssignment; execution: TestExecution }> {
    return this.request<{ assignment: TaskAssignment; execution: TestExecution }>(`/api/assignments/${id}/start`, {
      method: 'POST',
    });
  }

  public async submitTest(
    id: string,
    data: {
      checklistResponses: any[];
      measurementsSummary?: string;
      generalRemarks: string;
      proposedResult: 'Pass' | 'Fail' | 'Reschedule';
      photos: any[];
      documents: any[];
      complianceStatus?: 'Complied' | 'Pending';
      complianceNotes?: string;
      testDate?: string;
      testTime?: string;
      twrDocumentId?: string;
    }
  ): Promise<{ assignment: TaskAssignment; execution: TestExecution; submissionRevision?: TestSubmissionRevision }> {
    return this.request(`/api/assignments/${id}/submit`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Executions & Approvals
  public async getExecutions(): Promise<TestExecution[]> {
    return this.request<TestExecution[]>('/api/executions');
  }

  public async getApprovals(): Promise<AdminApproval[]> {
    return this.request<AdminApproval[]>('/api/approvals');
  }

  public async decideApproval(data: {
    assignmentId: string;
    decision: 'Approve–Pass' | 'Approve–Fail' | 'Reschedule' | 'Return for Correction' | 'Request Retest';
    remarks: string;
    failureReason?: string;
    correctiveAction?: string;
    createRetest?: boolean;
    newScheduledDate?: string;
    newScheduledTime?: string;
  }): Promise<{ approval: AdminApproval; assignment: TaskAssignment; retestAssignment?: TaskAssignment }> {
    return this.request<{ approval: AdminApproval; assignment: TaskAssignment; retestAssignment?: TaskAssignment }>(
      '/api/approvals/decide',
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  }

  // TWR Cloud Document Management & Test Submissions
  public async uploadTWR(payload: {
    assignmentId: string;
    originalFileName: string;
    fileType: string;
    contentBase64: string;
    remarks?: string;
    twrReferenceNumber?: string;
    documentDate?: string;
    replacesTwrId?: string;
  }): Promise<TWRDocument> {
    return this.request<TWRDocument>('/api/twr/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public async replaceTWR(
    twrId: string,
    payload: {
      originalFileName: string;
      fileType: string;
      contentBase64: string;
      remarks?: string;
      twrReferenceNumber?: string;
      documentDate?: string;
    }
  ): Promise<TWRDocument> {
    return this.request<TWRDocument>(`/api/twr/${encodeURIComponent(twrId)}/replace`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public async restoreTWRRevision(
    twrId: string,
    revisionNumber: number
  ): Promise<{ document: ProjectDocument; revision: DocumentRevisionRecord }> {
    return this.request(`/api/twr/${encodeURIComponent(twrId)}/restore`, {
      method: 'POST',
      body: JSON.stringify({ revisionNumber }),
    });
  }

  public async getTWRDocuments(params?: {
    projectId?: string;
    equipmentName?: string;
    equipmentTag?: string;
    approvalStatus?: string;
    search?: string;
    latestOnly?: boolean;
  }): Promise<TWRDocument[]> {
    const q = new URLSearchParams();
    if (params?.projectId) q.set('projectId', params.projectId);
    if (params?.equipmentName) q.set('equipmentName', params.equipmentName);
    if (params?.equipmentTag) q.set('equipmentTag', params.equipmentTag);
    if (params?.approvalStatus) q.set('approvalStatus', params.approvalStatus);
    if (params?.search) q.set('search', params.search);
    if (params?.latestOnly) q.set('latestOnly', 'true');
    return this.request<TWRDocument[]>(`/api/twr?${q.toString()}`);
  }

  public async getTWRDetails(twrId: string): Promise<TWRDocument & { revisions: DocumentRevisionRecord[] }> {
    return this.request(`/api/twr/${encodeURIComponent(twrId)}`);
  }

  public async getTestSubmissions(params?: {
    projectId?: string;
    equipmentId?: string;
    assignmentId?: string;
    testStage?: TestStage;
  }): Promise<TestSubmissionRevision[]> {
    const q = new URLSearchParams();
    if (params?.projectId) q.set('projectId', params.projectId);
    if (params?.equipmentId) q.set('equipmentId', params.equipmentId);
    if (params?.assignmentId) q.set('assignmentId', params.assignmentId);
    if (params?.testStage) q.set('testStage', params.testStage);
    return this.request<TestSubmissionRevision[]>(`/api/test-submissions?${q.toString()}`);
  }

  public getTWRDownloadUrl(twrId: string): string {
    return `/api/twr/${encodeURIComponent(twrId)}/download`;
  }

  public getTWRPreviewUrl(twrId: string): string {
    return `/api/twr/${encodeURIComponent(twrId)}/preview`;
  }

  public async fetchTWRBlob(twrId: string, mode: 'download' | 'preview' = 'download'): Promise<Blob> {
    const token = this.getToken();
    const driveToken = getDriveAccessToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (driveToken) headers['x-google-drive-token'] = driveToken;
    const url = mode === 'preview' ? this.getTWRPreviewUrl(twrId) : this.getTWRDownloadUrl(twrId);
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(errData.error || `Failed to load TWR (${res.status})`);
    }
    return res.blob();
  }

  // Google Drive & Unified Document Center
  public async syncDriveSessionToken(
    accessToken: string | null,
    email?: string | null
  ): Promise<{ status: DriveConnectionStatus }> {
    return this.request('/api/drive/session-token', {
      method: 'POST',
      body: JSON.stringify({ accessToken, email }),
    });
  }

  public async getDriveStatus(): Promise<DriveConnectionStatus> {
    return this.request<DriveConnectionStatus>('/api/drive/status');
  }

  public async testDriveConnection(): Promise<DriveConnectionStatus> {
    return this.request<DriveConnectionStatus>('/api/drive/test', {
      method: 'POST',
    });
  }

  public async initDriveFolders(
    projectId?: string
  ): Promise<{ initializedProjects: number; foldersCreated: number; paths: string[] }> {
    return this.request('/api/drive/init-folders', {
      method: 'POST',
      body: JSON.stringify({ projectId }),
    });
  }

  public async syncPendingDriveDocs(): Promise<{
    syncedCount: number;
    failedCount: number;
    remainingPending: number;
  }> {
    return this.request('/api/drive/sync-pending', {
      method: 'POST',
    });
  }

  public async getDocumentAnalytics(projectId?: string): Promise<DocumentAnalyticsSummary> {
    const q = projectId && projectId !== 'All' ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<DocumentAnalyticsSummary>(`/api/documents/analytics${q}`);
  }

  public async getDocuments(params?: {
    sectionType?: DocumentSectionType | 'All';
    category?: string;
    projectId?: string;
    discipline?: string;
    atpCode?: string;
    testStage?: string;
    equipmentTag?: string;
    uploadedBy?: string;
    search?: string;
    latestOnly?: boolean;
  }): Promise<ProjectDocument[]> {
    const q = new URLSearchParams();
    if (params?.sectionType && params.sectionType !== 'All') q.set('sectionType', params.sectionType);
    if (params?.category && params.category !== 'All') q.set('category', params.category);
    if (params?.projectId && params.projectId !== 'All') q.set('projectId', params.projectId);
    if (params?.discipline && params.discipline !== 'All') q.set('discipline', params.discipline);
    if (params?.atpCode && params.atpCode !== 'All') q.set('atpCode', params.atpCode);
    if (params?.testStage && params.testStage !== 'All') q.set('testStage', params.testStage);
    if (params?.equipmentTag && params.equipmentTag !== 'All') q.set('equipmentTag', params.equipmentTag);
    if (params?.uploadedBy && params.uploadedBy !== 'All') q.set('uploadedBy', params.uploadedBy);
    if (params?.search) q.set('search', params.search);
    if (params?.latestOnly) q.set('latestOnly', 'true');
    return this.request<ProjectDocument[]>(`/api/documents?${q.toString()}`);
  }

  public async uploadDocument(payload: {
    sectionType: DocumentSectionType;
    category?: DocumentCategory;
    projectId: string;
    assignmentId?: string;
    equipmentId?: string;
    equipmentTag?: string;
    equipmentName?: string;
    discipline?: string;
    atpCode?: string;
    atpSubType?: ATPSubType;
    atpName?: string;
    atpReference?: string;
    testStage?: TestStage;
    twrReferenceNumber?: string;
    documentDate?: string;
    originalFileName: string;
    fileType: string;
    contentBase64: string;
    remarks?: string;
    tags?: string[];
  }): Promise<{ document: ProjectDocument; revision: DocumentRevisionRecord }> {
    return this.request('/api/documents/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public async getDocumentDetails(
    docId: string
  ): Promise<{ document: ProjectDocument; revisions: DocumentRevisionRecord[] }> {
    return this.request(`/api/documents/${encodeURIComponent(docId)}`);
  }

  public async getDocumentRevisions(docId: string): Promise<DocumentRevisionRecord[]> {
    return this.request<DocumentRevisionRecord[]>(`/api/documents/${encodeURIComponent(docId)}/revisions`);
  }

  public async replaceDocument(
    docId: string,
    payload: {
      originalFileName: string;
      fileType: string;
      contentBase64: string;
      remarks?: string;
      documentDate?: string;
    }
  ): Promise<{ document: ProjectDocument; revision: DocumentRevisionRecord }> {
    return this.request(`/api/documents/${encodeURIComponent(docId)}/replace`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public async restoreDocumentRevision(
    docId: string,
    revisionNumber: number
  ): Promise<{ document: ProjectDocument; revision: DocumentRevisionRecord }> {
    return this.request(`/api/documents/${encodeURIComponent(docId)}/restore`, {
      method: 'POST',
      body: JSON.stringify({ revisionNumber }),
    });
  }

  public async deleteDocument(
    docId: string,
    trashDrive = true
  ): Promise<{ success: boolean; message: string }> {
    return this.request(`/api/documents/${encodeURIComponent(docId)}?trashDrive=${trashDrive ? 'true' : 'false'}`, {
      method: 'DELETE',
    });
  }

  public async fetchDocumentBlob(docId: string, mode: 'download' | 'preview' = 'preview'): Promise<Blob> {
    const token = this.getToken();
    const driveToken = getDriveAccessToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (driveToken) headers['x-google-drive-token'] = driveToken;
    const url = `/api/documents/${encodeURIComponent(docId)}/${mode === 'preview' ? 'preview' : 'download'}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(errData.error || `Failed to load document (${res.status})`);
    }
    return res.blob();
  }

  // Checklists
  public async getChecklists(): Promise<Checklist[]> {
    return this.request<Checklist[]>('/api/checklists');
  }

  public async createChecklist(data: any): Promise<Checklist> {
    return this.request<Checklist>('/api/checklists', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public async updateChecklist(id: string, updates: Partial<Checklist>): Promise<Checklist> {
    return this.request<Checklist>(`/api/checklists/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  }

  public async deleteChecklist(id: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>(`/api/checklists/${id}`, {
      method: 'DELETE',
    });
  }

  // Team
  public async getUsers(projectId?: string): Promise<User[]> {
    const q = projectId && projectId !== 'All' ? `?projectId=${encodeURIComponent(projectId)}` : '';
    return this.request<User[]>(`/api/users${q}`);
  }

  public async createTeamMember(data: any): Promise<User> {
    return this.request<User>('/api/users', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  public async updateUserStatus(userId: string, active: boolean): Promise<User> {
    return this.request<User>(`/api/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    });
  }

  public async updateUser(userId: string, data: Partial<User>): Promise<User> {
    return this.request<User>(`/api/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  public async deleteUser(userId: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>(`/api/users/${userId}`, {
      method: 'DELETE',
    });
  }

  public async resetPassword(userId: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return this.request<{ success: boolean; message: string }>(`/api/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    });
  }

  // Notifications
  public async getNotifications(): Promise<NotificationItem[]> {
    return this.request<NotificationItem[]>('/api/notifications');
  }

  public async markNotificationRead(id: string): Promise<void> {
    await this.request(`/api/notifications/${id}/read`, { method: 'POST' });
  }

  public async markAllNotificationsRead(): Promise<void> {
    await this.request('/api/notifications/read-all', { method: 'POST' });
  }

  public async deleteNotification(id: string): Promise<{ success: boolean }> {
    return this.request<{ success: boolean }>(`/api/notifications/${id}`, { method: 'DELETE' });
  }

  // Audit Log
  public async getAuditLog(limit = 100): Promise<AuditLogEntry[]> {
    return this.request<AuditLogEntry[]>(`/api/audit-log?limit=${limit}`);
  }

  // Persistent Settings
  public async getUserSettings(): Promise<UserSettings> {
    const res = await this.request<{ settings: UserSettings }>('/api/settings/user');
    return res.settings;
  }

  public async updateUserSettings(settings: Partial<UserSettings>): Promise<UserSettings> {
    const res = await this.request<{ settings: UserSettings }>('/api/settings/user', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    return res.settings;
  }

  public async getSystemSettings(): Promise<SystemSettings> {
    const res = await this.request<{ settings: SystemSettings }>('/api/settings/system');
    return res.settings;
  }

  public async updateSystemSettings(settings: Partial<SystemSettings>): Promise<SystemSettings> {
    const res = await this.request<{ settings: SystemSettings }>('/api/settings/system', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    return res.settings;
  }
}

export const api = new ApiService();
