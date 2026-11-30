import crypto from 'crypto';
import { Readable } from 'stream';
import { google, drive_v3 } from 'googleapis';
import type {
  DocumentSectionType,
  DriveConnectionStatus,
  DriveFolderRecord,
  StorageCompressionSettings,
  TestStage,
} from '../src/types.js';

export const DESIGNATED_DRIVE_ACCOUNT =
  process.env.GOOGLE_DRIVE_ACCOUNT_EMAIL || 'tac.cmsdoc@gmail.com';
export const DEFAULT_DRIVE_ROOT_FOLDER = 'T&C MANAGEMENT SYSTEM';

function sanitizeFolderName(value: string | undefined, fallback: string): string {
  const cleaned = (value || '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function formatProjectDriveFolderName(projectCode?: string, projectName?: string): string {
  const code = sanitizeFolderName(projectCode, '');
  const name = sanitizeFolderName(projectName, 'Project');
  if (code && code.toUpperCase() !== name.toUpperCase()) {
    return `${code} - ${name}`;
  }
  return name;
}

export function formatEquipmentDriveFolderName(equipmentName?: string, equipmentTag?: string): string {
  const name = sanitizeFolderName(equipmentName, '');
  const tag = sanitizeFolderName(equipmentTag, '');
  if (name && tag && name.toUpperCase() !== tag.toUpperCase()) {
    return `${name} - ${tag}`;
  }
  return tag || name || 'Equipment';
}

export function formatAtpDriveFolderName(atpName?: string, atpRef?: string): string {
  const name = sanitizeFolderName(atpName, '');
  const ref = sanitizeFolderName(atpRef, '');
  if (name && ref && name.toUpperCase() !== ref.toUpperCase()) {
    return `${name} - ${ref}`;
  }
  return ref || name || 'ATP Stage';
}

export function buildDriveFolderSegments(params: {
  rootFolderName?: string;
  projectCode?: string;
  projectName: string;
  sectionType: DocumentSectionType;
  technicianName?: string;
  testStage?: TestStage;
  equipmentName?: string;
  equipmentTag?: string;
  twrReferenceNumber?: string;
  atpName?: string;
  atpReference?: string;
  otherCategoryFolder?: string;
}): string[] {
  const root = sanitizeFolderName(params.rootFolderName, DEFAULT_DRIVE_ROOT_FOLDER);
  const projectFolder = formatProjectDriveFolderName(params.projectCode, params.projectName);
  const stageFolder = params.testStage === 'Consultant' ? 'Consultant ATP' : 'Internal ATP';

  if (params.sectionType === 'site_testing') {
    const techFolder = sanitizeFolderName(params.technicianName, 'General Technician');
    const eqFolder = formatEquipmentDriveFolderName(params.equipmentName, params.equipmentTag);
    return [root, projectFolder, '01 - SITE TESTING DOCUMENTS', techFolder, stageFolder, eqFolder];
  }

  if (params.sectionType === 'twr') {
    const techFolder = sanitizeFolderName(params.technicianName, 'General Technician');
    const twrFolder = sanitizeFolderName(params.twrReferenceNumber, 'TWR-General');
    const eqFolder = formatEquipmentDriveFolderName(params.equipmentName, params.equipmentTag);
    const atpFolder = formatAtpDriveFolderName(params.atpName, params.atpReference);
    return [root, projectFolder, '02 - TWR DOCUMENTS', techFolder, twrFolder, eqFolder, atpFolder, stageFolder];
  }

  const base = [root, projectFolder, '03 - OTHER PROJECT DOCUMENTS'];
  if (params.otherCategoryFolder) {
    base.push(sanitizeFolderName(params.otherCategoryFolder, 'General'));
  }
  return base;
}

export function buildLogicalPathString(segments: string[]): string {
  return segments.join(' / ');
}

function makePathKey(segments: string[], rootId?: string): string {
  const raw = `${rootId || 'root'}::${segments.map((s) => s.trim().toLowerCase()).join('/')}`;
  return crypto.createHash('sha1').update(raw).digest('hex');
}

async function withDriveRetry<T>(label: string, fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.code || err?.status || err?.response?.status;
      const msg = String(err?.message || '');
      const retryable =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT');
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 350 * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

export interface DriveAuthResolution {
  drive: drive_v3.Drive;
  authMode: DriveConnectionStatus['authMode'];
}

class GoogleDriveService {
  private folderRegistry: Map<string, DriveFolderRecord> = new Map();
  private persistFolderCallback?: (record: DriveFolderRecord) => void;
  private cachedUserToken: { token: string; email?: string; updatedAt: number } | null = null;
  private verifiedTokenEmailCache: Map<string, string> = new Map();

  public hydrateFolders(records: DriveFolderRecord[], onPersist: (record: DriveFolderRecord) => void) {
    this.folderRegistry.clear();
    for (const r of records || []) {
      if (r?.pathKey && r?.googleDriveFolderId) {
        this.folderRegistry.set(r.pathKey, r);
      }
    }
    this.persistFolderCallback = onPersist;
  }

  public getFoldersList(): DriveFolderRecord[] {
    return Array.from(this.folderRegistry.values());
  }

  public setServerSessionUserToken(token?: string | null, email?: string) {
    if (!token) {
      this.cachedUserToken = null;
      return;
    }
    if (email && email.trim().toLowerCase() !== DESIGNATED_DRIVE_ACCOUNT.toLowerCase()) {
      this.cachedUserToken = null;
      throw new Error(
        `Wrong Google Drive account (${email}). Only ${DESIGNATED_DRIVE_ACCOUNT} is authorized for backups.`
      );
    }
    this.cachedUserToken = {
      token: token.trim(),
      email,
      updatedAt: Date.now(),
    };
  }

  public resolveAuthMode(explicitToken?: string): DriveConnectionStatus['authMode'] {
    if (explicitToken && explicitToken.trim().length > 10) {
      return 'user-oauth-token';
    }
    if (
      process.env.GOOGLE_DRIVE_CLIENT_ID &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
      process.env.GOOGLE_DRIVE_REFRESH_TOKEN
    ) {
      return 'oauth-refresh-token';
    }
    if (
      process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON ||
      (process.env.GOOGLE_DRIVE_CLIENT_EMAIL && process.env.GOOGLE_DRIVE_PRIVATE_KEY)
    ) {
      return 'service-account';
    }
    if (this.cachedUserToken && Date.now() - this.cachedUserToken.updatedAt < 50 * 60_000) {
      return 'user-oauth-token';
    }
    return 'unconfigured';
  }

  public getDriveClient(explicitToken?: string): DriveAuthResolution | null {
    // 1. User OAuth Token forwarded from signed-in Google Workspace popup
    const tokenToUse =
      (explicitToken && explicitToken.trim().length > 10 ? explicitToken.trim() : null) ||
      (this.cachedUserToken && Date.now() - this.cachedUserToken.updatedAt < 50 * 60_000
        ? this.cachedUserToken.token
        : null);

    if (tokenToUse) {
      const oauth2Client = new google.auth.OAuth2();
      oauth2Client.setCredentials({ access_token: tokenToUse });
      return {
        drive: google.drive({ version: 'v3', auth: oauth2Client }),
        authMode: 'user-oauth-token',
      };
    }

    // 2. Server-side OAuth2 Refresh Token (e.g. tac.cmsdoc@gmail.com headless 24/7 operation)
    if (
      process.env.GOOGLE_DRIVE_CLIENT_ID &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
      process.env.GOOGLE_DRIVE_REFRESH_TOKEN
    ) {
      const oauth2Client = new google.auth.OAuth2(
        process.env.GOOGLE_DRIVE_CLIENT_ID,
        process.env.GOOGLE_DRIVE_CLIENT_SECRET
      );
      oauth2Client.setCredentials({
        refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN,
      });
      return {
        drive: google.drive({ version: 'v3', auth: oauth2Client }),
        authMode: 'oauth-refresh-token',
      };
    }

    // 3. Server-side Service Account JSON / Key
    try {
      let clientEmail = process.env.GOOGLE_DRIVE_CLIENT_EMAIL || '';
      let privateKey = (process.env.GOOGLE_DRIVE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

      if (process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON) {
        const parsed = JSON.parse(process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON);
        clientEmail = parsed.client_email || clientEmail;
        privateKey = (parsed.private_key || privateKey).replace(/\\n/g, '\n');
      }

      if (clientEmail && privateKey) {
        const auth = new google.auth.JWT({
          email: clientEmail,
          key: privateKey,
          scopes: ['https://www.googleapis.com/auth/drive'],
        });
        return {
          drive: google.drive({ version: 'v3', auth }),
          authMode: 'service-account',
        };
      }
    } catch (err) {
      console.error('[GoogleDrive] Invalid Service Account credential payload:', (err as Error).message);
    }

    return null;
  }

  public async verifyConnection(params: {
    explicitToken?: string;
    config?: Partial<StorageCompressionSettings>;
    pendingSyncCount?: number;
    totalDriveFiles?: number;
  }): Promise<DriveConnectionStatus> {
    const designated = params.config?.googleDriveAccountEmail || DESIGNATED_DRIVE_ACCOUNT;
    const rootName = params.config?.googleDriveRootFolderName || DEFAULT_DRIVE_ROOT_FOLDER;
    const resolution = this.getDriveClient(params.explicitToken);
    const rootFolderRecord = Array.from(this.folderRegistry.values()).find(
      (f) => f.logicalPath === rootName
    );

    if (!resolution) {
      return {
        designatedAccount: designated,
        connected: false,
        accountMatchesDesignated: false,
        authMode: 'unconfigured',
        rootFolderName: rootName,
        rootFolderId: params.config?.googleDriveMasterFolderId || rootFolderRecord?.googleDriveFolderId,
        pendingSyncCount: params.pendingSyncCount || 0,
        totalDriveFiles: params.totalDriveFiles || 0,
        lastCheckedAt: new Date().toISOString(),
        error:
          'Google Drive credentials or active Workspace sign-in session required. Sign in with Google Drive in Settings or configure server credentials for tac.cmsdoc@gmail.com.',
      };
    }

    try {
      const about = await withDriveRetry('drive.about.get', () =>
        resolution.drive.about.get({
          fields: 'user(emailAddress,displayName),storageQuota(limit,usage,usageInDrive)',
        })
      );

      const email = about.data.user?.emailAddress || undefined;
      const matchesDesignated =
        !!email && email.trim().toLowerCase() === designated.trim().toLowerCase();

      if (resolution.authMode !== 'service-account' && !matchesDesignated) {
        this.cachedUserToken = null;
        return {
          designatedAccount: designated,
          connected: false,
          connectedEmail: email,
          accountMatchesDesignated: false,
          authMode: resolution.authMode,
          rootFolderName: rootName,
          rootFolderId: params.config?.googleDriveMasterFolderId || rootFolderRecord?.googleDriveFolderId,
          pendingSyncCount: params.pendingSyncCount || 0,
          totalDriveFiles: params.totalDriveFiles || 0,
          lastCheckedAt: new Date().toISOString(),
          error: `Wrong Google Drive account connected (${email || 'unknown'}). Backups are restricted exclusively to ${designated}.`,
        };
      }

      const quota = about.data.storageQuota
        ? {
            limitBytes: about.data.storageQuota.limit ? Number(about.data.storageQuota.limit) : undefined,
            usageBytes: about.data.storageQuota.usage ? Number(about.data.storageQuota.usage) : undefined,
            usageInDriveBytes: about.data.storageQuota.usageInDrive
              ? Number(about.data.storageQuota.usageInDrive)
              : undefined,
          }
        : undefined;

      if (resolution.authMode === 'user-oauth-token' && params.explicitToken && email) {
        const cleanTok = params.explicitToken.trim();
        this.verifiedTokenEmailCache.set(cleanTok, email.toLowerCase());
        this.cachedUserToken = {
          token: cleanTok,
          email,
          updatedAt: Date.now(),
        };
      }

      return {
        designatedAccount: designated,
        connected: true,
        connectedEmail: email,
        accountMatchesDesignated: matchesDesignated,
        authMode: resolution.authMode,
        rootFolderName: rootName,
        rootFolderId: params.config?.googleDriveMasterFolderId || rootFolderRecord?.googleDriveFolderId,
        pendingSyncCount: params.pendingSyncCount || 0,
        totalDriveFiles: params.totalDriveFiles || 0,
        quota,
        lastCheckedAt: new Date().toISOString(),
      };
    } catch (err: any) {
      if (resolution.authMode === 'user-oauth-token') {
        this.cachedUserToken = null;
      }
      return {
        designatedAccount: designated,
        connected: false,
        accountMatchesDesignated: false,
        authMode: resolution.authMode,
        rootFolderName: rootName,
        rootFolderId: params.config?.googleDriveMasterFolderId || rootFolderRecord?.googleDriveFolderId,
        pendingSyncCount: params.pendingSyncCount || 0,
        totalDriveFiles: params.totalDriveFiles || 0,
        lastCheckedAt: new Date().toISOString(),
        error: err?.message || 'Unable to verify Google Drive connection.',
      };
    }
  }

  /**
   * Idempotently resolves or creates the exact Drive folder hierarchy,
   * caching Drive Folder IDs in Firestore so folders are never duplicated
   * even if renamed directly in Google Drive.
   */
  public async ensureFolderHierarchy(params: {
    segments: string[];
    projectId?: string;
    explicitToken?: string;
    config?: Partial<StorageCompressionSettings>;
  }): Promise<{
    folderId: string;
    logicalPath: string;
    recordsCreated: DriveFolderRecord[];
  }> {
    const resolution = this.getDriveClient(params.explicitToken);
    if (!resolution) {
      throw new Error('Google Drive is not connected for live folder creation.');
    }

    const designatedEmail = (params.config?.googleDriveAccountEmail || DESIGNATED_DRIVE_ACCOUNT).trim();
    if (resolution.authMode !== 'service-account') {
      const tokenKey = (params.explicitToken || this.cachedUserToken?.token || '').trim();
      let actualEmail = tokenKey ? this.verifiedTokenEmailCache.get(tokenKey) : undefined;
      if (!actualEmail) {
        const about = await withDriveRetry('drive.about.get.verify', () =>
          resolution.drive.about.get({ fields: 'user(emailAddress)' })
        );
        actualEmail = (about.data.user?.emailAddress || '').trim().toLowerCase();
        if (tokenKey && actualEmail) {
          this.verifiedTokenEmailCache.set(tokenKey, actualEmail);
        }
      }
      if (!actualEmail || actualEmail !== designatedEmail.toLowerCase()) {
        this.cachedUserToken = null;
        throw new Error(
          `Blocked Google Drive folder creation for wrong account (${actualEmail || 'unknown'}). Backups must use ${designatedEmail} only.`
        );
      }
    }

    const drive = resolution.drive;
    const masterRootId = params.config?.googleDriveMasterFolderId || process.env.GOOGLE_DRIVE_MASTER_FOLDER_ID;
    const sharedDriveId = params.config?.googleDriveSharedDriveId || process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID;
    const recordsCreated: DriveFolderRecord[] = [];

    let parentId: string | undefined = masterRootId || sharedDriveId || undefined;
    const accumulated: string[] = [];

    for (let i = 0; i < params.segments.length; i++) {
      const segName = sanitizeFolderName(params.segments[i], 'Folder');
      accumulated.push(segName);

      // If masterRootId is explicitly configured for index 0, use that folder directly
      if (i === 0 && masterRootId) {
        parentId = masterRootId;
        continue;
      }

      const pathKey = makePathKey(accumulated, masterRootId || sharedDriveId);
      const cached = this.folderRegistry.get(pathKey);
      let resolvedFolderId: string | undefined;

      if (cached?.googleDriveFolderId) {
        try {
          const check = await withDriveRetry('drive.files.get.folder', () =>
            drive.files.get({
              fileId: cached.googleDriveFolderId,
              fields: 'id, trashed',
              supportsAllDrives: true,
            })
          );
          if (check.data?.id && !check.data.trashed) {
            resolvedFolderId = check.data.id;
          }
        } catch {
          // Folder no longer exists or inaccessible; search/recreate below
        }
      }

      if (!resolvedFolderId) {
        const escapedName = segName.replace(/'/g, "\\'");
        const parentClause = parentId ? `'${parentId}' in parents and ` : `'root' in parents and `;
        const query = `${parentClause}name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

        const listRes = await withDriveRetry('drive.files.list.folder', () =>
          drive.files.list({
            q: query,
            fields: 'files(id, name)',
            pageSize: 5,
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
            ...(sharedDriveId ? { corpora: 'drive', driveId: sharedDriveId } : {}),
          })
        );

        if (listRes.data.files && listRes.data.files.length > 0 && listRes.data.files[0].id) {
          resolvedFolderId = listRes.data.files[0].id;
        } else {
          const createRes = await withDriveRetry('drive.files.create.folder', () =>
            drive.files.create({
              requestBody: {
                name: segName,
                mimeType: 'application/vnd.google-apps.folder',
                ...(parentId ? { parents: [parentId] } : {}),
              },
              fields: 'id, name',
              supportsAllDrives: true,
            })
          );
          resolvedFolderId = createRes.data.id || undefined;
        }

        if (!resolvedFolderId) {
          throw new Error(`Failed to resolve or create Google Drive folder "${segName}".`);
        }

        const now = new Date().toISOString();
        const record: DriveFolderRecord = {
          id: `df-${pathKey.slice(0, 20)}`,
          pathKey,
          folderName: segName,
          logicalPath: accumulated.join(' / '),
          googleDriveFolderId: resolvedFolderId,
          parentDriveFolderId: parentId,
          projectId: i >= 1 ? params.projectId : undefined,
          accountEmail: designatedEmail,
          createdAt: cached?.createdAt || now,
          updatedAt: now,
        };
        this.folderRegistry.set(pathKey, record);
        recordsCreated.push(record);
        if (this.persistFolderCallback) {
          this.persistFolderCallback(record);
        }
      }

      parentId = resolvedFolderId;
    }

    return {
      folderId: parentId!,
      logicalPath: buildLogicalPathString(accumulated),
      recordsCreated,
    };
  }

  public async uploadFile(params: {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    segments: string[];
    projectId?: string;
    description?: string;
    explicitToken?: string;
    config?: Partial<StorageCompressionSettings>;
  }): Promise<{
    googleDriveFileId: string;
    googleDriveFolderId: string;
    googleDriveFolderPath: string;
    googleDriveWebViewLink?: string;
    accountEmail: string;
  }> {
    const resolution = this.getDriveClient(params.explicitToken);
    if (!resolution) {
      throw new Error('Google Drive is not connected.');
    }

    const folderResult = await this.ensureFolderHierarchy({
      segments: params.segments,
      projectId: params.projectId,
      explicitToken: params.explicitToken,
      config: params.config,
    });

    const createRes = await withDriveRetry('drive.files.create.file', () =>
      resolution.drive.files.create({
        requestBody: {
          name: params.fileName,
          parents: [folderResult.folderId],
          description: params.description,
        },
        media: {
          mimeType: params.mimeType || 'application/octet-stream',
          body: Readable.from(params.buffer),
        },
        fields: 'id, name, webViewLink, size',
        supportsAllDrives: true,
      })
    );

    const fileId = createRes.data.id;
    if (!fileId) {
      throw new Error('Google Drive upload completed without returning a file ID.');
    }

    return {
      googleDriveFileId: fileId,
      googleDriveFolderId: folderResult.folderId,
      googleDriveFolderPath: folderResult.logicalPath,
      googleDriveWebViewLink:
        createRes.data.webViewLink || `https://drive.google.com/file/d/${fileId}/view`,
      accountEmail: params.config?.googleDriveAccountEmail || DESIGNATED_DRIVE_ACCOUNT,
    };
  }

  public async downloadFile(fileId: string, explicitToken?: string): Promise<Buffer> {
    const resolution = this.getDriveClient(explicitToken);
    if (!resolution) {
      throw new Error('Google Drive is not connected to retrieve this file.');
    }

    const response = await withDriveRetry('drive.files.get.media', () =>
      resolution.drive.files.get(
        { fileId, alt: 'media', supportsAllDrives: true },
        { responseType: 'arraybuffer' }
      )
    );
    return Buffer.from(response.data as ArrayBuffer);
  }

  public async trashFile(fileId: string, explicitToken?: string): Promise<boolean> {
    const resolution = this.getDriveClient(explicitToken);
    if (!resolution) return false;
    try {
      await withDriveRetry('drive.files.update.trash', () =>
        resolution.drive.files.update({
          fileId,
          requestBody: { trashed: true },
          supportsAllDrives: true,
        })
      );
      return true;
    } catch (err) {
      console.warn('[GoogleDrive] Could not move Drive file to trash:', (err as Error).message);
      return false;
    }
  }
}

export const googleDriveService = new GoogleDriveService();
