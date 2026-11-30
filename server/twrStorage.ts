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
import type { TWRDocument } from '../src/types.js';

const TWR_LOCAL_DIR = path.resolve(process.cwd(), '.data', 'twr_files');
const BASE64_CHUNK_SIZE = 520 * 1024; // ~520KB per Firestore doc (well within 1MB doc limit)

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

  private ensureLocalDir(twrId: string): string {
    const dir = path.join(TWR_LOCAL_DIR, sanitizeSegment(twrId));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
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

    const localSavedPath = path.join(this.ensureLocalDir(twrId), safeFileName);
    try {
      fs.writeFileSync(localSavedPath, buffer);
    } catch (err) {
      console.warn('[TWRStorage] Could not write local cache:', err);
    }

    // Attempt native Firebase Storage first (unless already probed unavailable in this process)
    if (this.firebaseStorageAvailable !== false) {
      try {
        const storage = getStorage(firebaseApp);
        const storageRef = ref(storage, logicalFilePath);
        await uploadBytes(storageRef, buffer, {
          contentType: mimeType || 'application/pdf',
          customMetadata: {
            twrId,
            originalFileName,
          },
        });
        this.firebaseStorageAvailable = true;
        return {
          storedFilePath: logicalFilePath,
          storageBackend: 'firebase-storage',
        };
      } catch (err: any) {
        this.firebaseStorageAvailable = false;
        console.warn(
          '[TWRStorage] Firebase Storage bucket unavailable; persisting TWR binary chunks to Cloud Firestore / durable local store:',
          err?.code || err?.message || err
        );
      }
    }

    // Cloud Firestore durable chunk persistence (uses authorized equipmentChunks collection + quota guard)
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

  public async readTWRBinary(twrDoc: TWRDocument): Promise<Buffer | null> {
    const safeFileName = sanitizeSegment(twrDoc.originalFileName, 'twr.pdf');

    // 1. Try Firebase Storage if stored there
    if (twrDoc.storageBackend === 'firebase-storage' && twrDoc.storedFilePath) {
      try {
        const storage = getStorage(firebaseApp);
        const storageRef = ref(storage, twrDoc.storedFilePath);
        const bytes = await getBytes(storageRef);
        return Buffer.from(bytes);
      } catch (err) {
        console.warn('[TWRStorage] Firebase Storage read fallback:', err);
      }
    }

    // 2. Try local disk cache
    const localPath = path.join(TWR_LOCAL_DIR, sanitizeSegment(twrDoc.id), safeFileName);
    if (fs.existsSync(localPath)) {
      return fs.readFileSync(localPath);
    }

    // 3. Reconstruct from Cloud Firestore chunks
    try {
      const q = query(
        collection(firestore, 'equipmentChunks'),
        where('recordType', '==', 'TWRFileChunk'),
        where('twrId', '==', twrDoc.id)
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        // Fallback single-doc lookup for index-0
        const firstDoc = await getDoc(doc(firestore, 'equipmentChunks', `twrchunk_${twrDoc.id}_0`));
        if (!firstDoc.exists()) return null;
        const firstData = firstDoc.data();
        const total = Number(firstData.totalChunks || 1);
        const parts: string[] = [firstData.dataBase64 || ''];
        for (let i = 1; i < total; i++) {
          const nextSnap = await getDoc(doc(firestore, 'equipmentChunks', `twrchunk_${twrDoc.id}_${i}`));
          if (nextSnap.exists()) {
            parts.push(nextSnap.data().dataBase64 || '');
          }
        }
        const buf = Buffer.from(parts.join(''), 'base64');
        const dir = this.ensureLocalDir(twrDoc.id);
        fs.writeFileSync(path.join(dir, safeFileName), buf);
        return buf;
      }

      const chunks = snap.docs
        .map((d) => d.data())
        .sort((a, b) => Number(a.chunkIndex || 0) - Number(b.chunkIndex || 0));
      const base64 = chunks.map((c) => c.dataBase64 || '').join('');
      const buf = Buffer.from(base64, 'base64');

      // Rehydrate local cache
      try {
        const dir = this.ensureLocalDir(twrDoc.id);
        fs.writeFileSync(path.join(dir, safeFileName), buf);
      } catch {}

      return buf;
    } catch (err) {
      console.error('[TWRStorage] Failed reading TWR binary from Firestore:', err);
      return null;
    }
  }

  public async deleteTWRBinary(twrId: string): Promise<void> {
    try {
      const dir = path.join(TWR_LOCAL_DIR, sanitizeSegment(twrId));
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch {}

    if (firestoreService.isWriteQuotaPaused()) return;
    try {
      const q = query(
        collection(firestore, 'equipmentChunks'),
        where('recordType', '==', 'TWRFileChunk'),
        where('twrId', '==', twrId)
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        await firestoreService.safeDeleteDoc(d.ref, `deleteTWRChunk:${d.id}`);
      }
    } catch (err) {
      // fallback: delete chunk 0 directly if composite query requires index
      await firestoreService.safeDeleteDoc(
        doc(firestore, 'equipmentChunks', `twrchunk_${twrId}_0`),
        `deleteTWRChunk0:${twrId}`
      );
    }
  }
}

export const twrStorageService = new TWRStorageService();
