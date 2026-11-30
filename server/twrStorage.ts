import fs from 'fs';
import path from 'path';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { getBytes, getStorage, ref, uploadBytes } from 'firebase/storage';
import { firebaseApp, firestore, firestoreService } from './firestoreService.js';
import {
  buildLogicalPathString,
  googleDriveService,
} from './driveService.js';
import type { ProjectDocument, StorageCompressionSettings, TWRDocument } from '../src/types.js';

const TWR_LOCAL_DIR = path.resolve(process.cwd(), '.data', 'twr_files');
const DOC_LOCAL_DIR = path.resolve(process.cwd(), '.data', 'project_documents');
const BASE64_CHUNK_SIZE = 520 * 1024; // ~520KB per Firestore doc

function sanitizeSegment(segment: string, fallback = 'Unknown'): string {
  const cleaned = (segment || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.\./g, '_')
    .trim();
  return cleaned || fallback;
}

export function buildLogicalTWRFolderPath(params: {
  projectName: string;
  equipmentName: string;
  equipmentTag: string;
}): string {
  const proj = sanitizeSegment(params.projectName, 'Project');
  const eqName = sanitizeSegment(params.equipmentName, 'Equipment');
  const eqTag = sanitizeSegment(params.equipmentTag, 'Tag');
  return `TWR Documents/${proj}/${eqName}/${eqTag}/Consultant Test`;
}

export function buildLogicalTWRFilePath(params: {
  projectName: string;
  equipmentName: string;
  equipmentTag: string;
  revisionNumber: number;
  originalFileName: string;
}): { folderPath: string; fullPath: string; safeFileName: string } {
  const folderPath = buildLogicalTWRFolderPath(params);
  const safeFileName = sanitizeSegment(params.originalFileName, 'TWR_Document.pdf');
  const revPrefix = `Rev${params.revisionNumber}_`;
  return {
    folderPath,
    fullPath: `${folderPath}/${revPrefix}${safeFileName}`,
    safeFileName,
  };
}

class TWRStorageService {
  private firebaseStorageAvailable: boolean | null = null;

  private ensureDir(baseDir: string, docId: string): string {
    const dir = path.join(baseDir, sanitizeSegment(docId));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  /**
   * Unified storage upload:
   * 1. Attempts live Google Drive upload into structured hierarchy when Drive client is connected.
   * 2. Always saves durable local cache copy for instant serving & offline resilience.
   * 3. Falls back to Firestore chunk store when Drive is awaiting Admin OAuth/service-account sign-in (marking driveSyncPending: true).
   */
  public async uploadDocumentBinary(params: {
    docId: string;
    projectId: string;
    segments: string[];
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
    description?: string;
    explicitDriveToken?: string;
    storageConfig?: Partial<StorageCompressionSettings>;
    legacyDir?: boolean;
  }): Promise<{
    storedFilePath: string;
    logicalFolderPath: string;
    storageBackend: 'google-drive' | 'firebase-storage' | 'firestore-blob' | 'local-file';
    googleDriveFileId?: string;
    googleDriveFolderId?: string;
    googleDriveFolderPath?: string;
    googleDriveWebViewLink?: string;
    googleDriveAccountEmail?: string;
    driveSyncPending: boolean;
  }> {
    const safeFileName = sanitizeSegment(params.originalFileName, 'document.bin');
    const logicalFolderPath = buildLogicalPathString(params.segments);
    const baseDir = params.legacyDir ? TWR_LOCAL_DIR : DOC_LOCAL_DIR;
    const localSavedPath = path.join(this.ensureDir(baseDir, params.docId), safeFileName);

    try {
      fs.writeFileSync(localSavedPath, params.buffer);
    } catch (err) {
      console.warn('[Storage] Local cache write notice:', (err as Error).message);
    }

    // 1. Primary Cloud Storage: Google Drive (tac.cmsdoc@gmail.com)
    const driveClient = googleDriveService.getDriveClient(params.explicitDriveToken);
    if (driveClient) {
      try {
        const driveRes = await googleDriveService.uploadFile({
          buffer: params.buffer,
          fileName: safeFileName,
          mimeType: params.mimeType || 'application/octet-stream',
          segments: params.segments,
          projectId: params.projectId,
          description: params.description,
          explicitToken: params.explicitDriveToken,
          config: params.storageConfig,
        });

        return {
          storedFilePath: `gdrive://${driveRes.googleDriveFileId}`,
          logicalFolderPath: driveRes.googleDriveFolderPath,
          storageBackend: 'google-drive',
          googleDriveFileId: driveRes.googleDriveFileId,
          googleDriveFolderId: driveRes.googleDriveFolderId,
          googleDriveFolderPath: driveRes.googleDriveFolderPath,
          googleDriveWebViewLink: driveRes.googleDriveWebViewLink,
          googleDriveAccountEmail: driveRes.accountEmail,
          driveSyncPending: false,
        };
      } catch (err: any) {
        console.warn('[GoogleDrive] Upload failed, falling back to durable store with driveSyncPending=true:', err?.message || err);
      }
    }

    // 2. Fallback Firestore blob chunks (small/medium files within quota) + durable local cache
    if (!firestoreService.isWriteQuotaPaused() && params.buffer.length <= 4 * 1024 * 1024) {
      const base64 = params.buffer.toString('base64');
      const totalChunks = Math.max(1, Math.ceil(base64.length / BASE64_CHUNK_SIZE));
      let allFirestoreOk = true;
      for (let i = 0; i < totalChunks; i++) {
        const chunkId = `twrchunk_${params.docId}_${i}`;
        const slice = base64.slice(i * BASE64_CHUNK_SIZE, (i + 1) * BASE64_CHUNK_SIZE);
        const ok = await firestoreService.safeSetDoc(
          doc(firestore, 'equipmentChunks', chunkId),
          {
            id: chunkId,
            recordType: 'TWRFileChunk',
            twrId: params.docId,
            chunkIndex: i,
            totalChunks,
            mimeType: params.mimeType,
            originalFileName: safeFileName,
            dataBase64: slice,
            updatedAt: new Date().toISOString(),
          },
          `uploadDocChunk:${chunkId}`
        );
        if (!ok) {
          allFirestoreOk = false;
          break;
        }
      }

      if (allFirestoreOk) {
        return {
          storedFilePath: `firestore://equipmentChunks/twrchunk_${params.docId}_0..${totalChunks - 1}`,
          logicalFolderPath,
          storageBackend: 'firestore-blob',
          driveSyncPending: true,
        };
      }
    }

    return {
      storedFilePath: localSavedPath,
      logicalFolderPath,
      storageBackend: 'local-file',
      driveSyncPending: true,
    };
  }

  public async uploadTWRBinary(params: {
    twrId: string;
    logicalFilePath: string;
    originalFileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{
    storedFilePath: string;
    storageBackend: 'firebase-storage' | 'firestore-blob' | 'local-file';
  }> {
    const { twrId, logicalFilePath, originalFileName, mimeType, buffer } = params;
    const safeFileName = sanitizeSegment(originalFileName, 'twr.pdf');

    const localSavedPath = path.join(this.ensureDir(TWR_LOCAL_DIR, twrId), safeFileName);
    try {
      fs.writeFileSync(localSavedPath, buffer);
    } catch (err) {
      console.warn('[TWRStorage] Could not write local cache:', err);
    }

    if (this.firebaseStorageAvailable !== false) {
      try {
        const storage = getStorage(firebaseApp);
        const storageRef = ref(storage, logicalFilePath);
        await uploadBytes(storageRef, buffer, {
          contentType: mimeType || 'application/pdf',
          customMetadata: { twrId, originalFileName },
        });
        this.firebaseStorageAvailable = true;
        return {
          storedFilePath: logicalFilePath,
          storageBackend: 'firebase-storage',
        };
      } catch (err: any) {
        this.firebaseStorageAvailable = false;
      }
    }

    const base64 = buffer.toString('base64');
    const totalChunks = Math.max(1, Math.ceil(base64.length / BASE64_CHUNK_SIZE));
    let allFirestoreOk = true;
    for (let i = 0; i < totalChunks; i++) {
      const chunkId = `twrchunk_${twrId}_${i}`;
      const slice = base64.slice(i * BASE64_CHUNK_SIZE, (i + 1) * BASE64_CHUNK_SIZE);
      const ok = await firestoreService.safeSetDoc(
        doc(firestore, 'equipmentChunks', chunkId),
        {
          id: chunkId,
          recordType: 'TWRFileChunk',
          twrId,
          chunkIndex: i,
          totalChunks,
          mimeType,
          originalFileName: safeFileName,
          dataBase64: slice,
          updatedAt: new Date().toISOString(),
        },
        `uploadTWRChunk:${chunkId}`
      );
      if (!ok) {
        allFirestoreOk = false;
        break;
      }
    }

    if (allFirestoreOk) {
      return {
        storedFilePath: `firestore://equipmentChunks/twrchunk_${twrId}_0..${totalChunks - 1}`,
        storageBackend: 'firestore-blob',
      };
    }

    return {
      storedFilePath: localSavedPath,
      storageBackend: 'local-file',
    };
  }

  public async readBinaryByMetadata(
    record: {
      id: string;
      originalFileName: string;
      storedFilePath?: string;
      storageBackend?: string;
      googleDriveFileId?: string;
    },
    explicitDriveToken?: string
  ): Promise<Buffer | null> {
    const safeFileName = sanitizeSegment(record.originalFileName, 'document.bin');

    // 1. Check local cache dirs first for zero-latency preview/download, OR Google Drive if missing
    const candidateDirs = [
      path.join(DOC_LOCAL_DIR, sanitizeSegment(record.id), safeFileName),
      path.join(TWR_LOCAL_DIR, sanitizeSegment(record.id), safeFileName),
    ];
    if (record.storedFilePath && !record.storedFilePath.startsWith('gdrive://') && !record.storedFilePath.startsWith('firestore://')) {
      candidateDirs.push(record.storedFilePath);
    }

    // If stored in Google Drive, try Drive first when explicit/server token exists, or fall back to local cache
    if (record.googleDriveFileId) {
      try {
        const buf = await googleDriveService.downloadFile(record.googleDriveFileId, explicitDriveToken);
        if (buf && buf.length > 0) {
          // Warm local cache
          try {
            const cacheDir = this.ensureDir(DOC_LOCAL_DIR, record.id);
            fs.writeFileSync(path.join(cacheDir, safeFileName), buf);
          } catch {}
          return buf;
        }
      } catch (err) {
        console.warn('[Storage] Google Drive stream fallback to cache:', (err as Error).message);
      }
    }

    for (const p of candidateDirs) {
      if (p && fs.existsSync(p)) {
        return fs.readFileSync(p);
      }
    }

    // Legacy Firebase Storage
    if (record.storageBackend === 'firebase-storage' && record.storedFilePath) {
      try {
        const storage = getStorage(firebaseApp);
        const storageRef = ref(storage, record.storedFilePath);
        const bytes = await getBytes(storageRef);
        return Buffer.from(bytes);
      } catch {}
    }

    // Reconstruct from Firestore chunks
    try {
      const q = query(
        collection(firestore, 'equipmentChunks'),
        where('recordType', '==', 'TWRFileChunk'),
        where('twrId', '==', record.id)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const chunks = snap.docs
          .map((d) => d.data())
          .sort((a, b) => Number(a.chunkIndex || 0) - Number(b.chunkIndex || 0));
        const base64 = chunks.map((c) => c.dataBase64 || '').join('');
        const buf = Buffer.from(base64, 'base64');
        try {
          const dir = this.ensureDir(DOC_LOCAL_DIR, record.id);
          fs.writeFileSync(path.join(dir, safeFileName), buf);
        } catch {}
        return buf;
      }

      const firstDoc = await getDoc(doc(firestore, 'equipmentChunks', `twrchunk_${record.id}_0`));
      if (firstDoc.exists()) {
        const firstData = firstDoc.data();
        const total = Number(firstData.totalChunks || 1);
        const parts: string[] = [firstData.dataBase64 || ''];
        for (let i = 1; i < total; i++) {
          const nextSnap = await getDoc(doc(firestore, 'equipmentChunks', `twrchunk_${record.id}_${i}`));
          if (nextSnap.exists()) parts.push(nextSnap.data().dataBase64 || '');
        }
        const buf = Buffer.from(parts.join(''), 'base64');
        try {
          const dir = this.ensureDir(DOC_LOCAL_DIR, record.id);
          fs.writeFileSync(path.join(dir, safeFileName), buf);
        } catch {}
        return buf;
      }
    } catch (err) {
      console.warn('[Storage] Firestore chunk read notice:', (err as Error).message);
    }

    return null;
  }

  public async readTWRBinary(twrDoc: TWRDocument, explicitDriveToken?: string): Promise<Buffer | null> {
    return this.readBinaryByMetadata(twrDoc, explicitDriveToken);
  }

  public async readProjectDocumentBinary(docRec: ProjectDocument, explicitDriveToken?: string): Promise<Buffer | null> {
    return this.readBinaryByMetadata(docRec, explicitDriveToken);
  }

  public async deleteTWRBinary(docId: string): Promise<void> {
    for (const base of [TWR_LOCAL_DIR, DOC_LOCAL_DIR]) {
      try {
        const dir = path.join(base, sanitizeSegment(docId));
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      } catch {}
    }

    if (firestoreService.isWriteQuotaPaused()) return;
    try {
      const q = query(
        collection(firestore, 'equipmentChunks'),
        where('recordType', '==', 'TWRFileChunk'),
        where('twrId', '==', docId)
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        await firestoreService.safeDeleteDoc(d.ref, `deleteChunk:${d.id}`);
      }
    } catch {
      await firestoreService.safeDeleteDoc(
        doc(firestore, 'equipmentChunks', `twrchunk_${docId}_0`),
        `deleteChunk0:${docId}`
      );
    }
  }
}

export const twrStorageService = new TWRStorageService();
