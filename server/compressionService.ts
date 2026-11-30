import crypto from 'crypto';
import { PDFDocument } from 'pdf-lib';
import type { CompressionStatus, StorageCompressionSettings } from '../src/types.js';

export interface CompressionResult {
  buffer: Buffer;
  mimeType: string;
  originalFileSize: number;
  storedFileSize: number;
  compressionApplied: boolean;
  compressionType: string;
  compressionRatio: number; // savings percentage 0..100
  compressionStatus: CompressionStatus;
  imageDimensions?: { width: number; height: number };
  checksumSha256: string;
}

export const DEFAULT_STORAGE_CONFIG: StorageCompressionSettings = {
  googleDriveAccountEmail: process.env.GOOGLE_DRIVE_ACCOUNT_EMAIL || 'tac.cmsdoc@gmail.com',
  googleDriveRootFolderName: 'T&C MANAGEMENT SYSTEM',
  googleDriveMasterFolderId: process.env.GOOGLE_DRIVE_MASTER_FOLDER_ID || undefined,
  googleDriveSharedDriveId: process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID || undefined,
  compressionEnabled: true,
  imageCompressionQuality: 80,
  imageMaxDimension: 2560,
  pdfCompressionEnabled: true,
  preserveSignedPdfs: true,
  maxUploadSizeMb: 25,
};

function computeRatio(originalSize: number, storedSize: number): number {
  if (originalSize <= 0 || storedSize >= originalSize) return 0;
  return Math.round(((originalSize - storedSize) / originalSize) * 1000) / 10;
}

function hasPdfDigitalSignature(buffer: Buffer): boolean {
  // Scan ASCII tokens without mutating binary PDF bytes
  const sample = buffer.toString('latin1');
  return (
    sample.includes('/Type /Sig') ||
    sample.includes('/Type/Sig') ||
    sample.includes('/ByteRange') ||
    sample.includes('/adbe.pkcs7') ||
    sample.includes('/ETSI.CAdES')
  );
}

function getExtension(fileName: string): string {
  const idx = (fileName || '').lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

function isOfficeDocument(ext: string, mimeType: string): boolean {
  const officeExts = new Set(['doc', 'docx', 'xls', 'xlsx', 'xlsm', 'ppt', 'pptx', 'csv', 'txt']);
  if (officeExts.has(ext)) return true;
  const m = (mimeType || '').toLowerCase();
  return (
    m.includes('wordprocessingml') ||
    m.includes('spreadsheetml') ||
    m.includes('presentationml') ||
    m.includes('msword') ||
    m.includes('ms-excel') ||
    m.includes('ms-powerpoint') ||
    m === 'text/csv' ||
    m === 'text/plain'
  );
}

function isRasterImage(ext: string, mimeType: string): boolean {
  const imgExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'tiff', 'tif', 'bmp', 'heic', 'heif']);
  if (imgExts.has(ext)) return true;
  const m = (mimeType || '').toLowerCase();
  return m.startsWith('image/') && !m.includes('svg') && !m.includes('gif');
}

function isPdf(ext: string, mimeType: string): boolean {
  return ext === 'pdf' || (mimeType || '').toLowerCase() === 'application/pdf';
}

export async function processFileWithSmartCompression(params: {
  buffer: Buffer;
  originalFileName: string;
  mimeType: string;
  config?: Partial<StorageCompressionSettings>;
}): Promise<CompressionResult> {
  const config: StorageCompressionSettings = {
    ...DEFAULT_STORAGE_CONFIG,
    ...(params.config || {}),
  };

  const originalBuffer = params.buffer;
  const originalFileSize = originalBuffer.length;
  const ext = getExtension(params.originalFileName);
  const checksumOriginal = crypto.createHash('sha256').update(originalBuffer).digest('hex');

  if (!config.compressionEnabled) {
    return {
      buffer: originalBuffer,
      mimeType: params.mimeType || 'application/octet-stream',
      originalFileSize,
      storedFileSize: originalFileSize,
      compressionApplied: false,
      compressionType: 'None (Compression Disabled)',
      compressionRatio: 0,
      compressionStatus: 'skipped-disabled',
      checksumSha256: checksumOriginal,
    };
  }

  // 1. Office documents: strictly pass-through to preserve formulas, macros, and formatting
  if (isOfficeDocument(ext, params.mimeType)) {
    return {
      buffer: originalBuffer,
      mimeType: params.mimeType || 'application/octet-stream',
      originalFileSize,
      storedFileSize: originalFileSize,
      compressionApplied: false,
      compressionType: 'Office Pass-Through (Formatting Preserved)',
      compressionRatio: 0,
      compressionStatus: 'skipped-office-preserved',
      checksumSha256: checksumOriginal,
    };
  }

  // 2. Raster Images: EXIF-aware orient, resize max dimension, compress only if strictly smaller
  if (isRasterImage(ext, params.mimeType)) {
    try {
      const sharpMod = await import('sharp');
      const sharp = sharpMod.default;
      const metadata = await sharp(originalBuffer, { failOn: 'none' }).metadata();
      const origWidth = metadata.width || 0;
      const origHeight = metadata.height || 0;
      const dimensions = origWidth > 0 && origHeight > 0 ? { width: origWidth, height: origHeight } : undefined;

      // Very tiny images (< 15 KB) rarely benefit from re-encoding
      if (originalFileSize < 15 * 1024 && origWidth <= config.imageMaxDimension && origHeight <= config.imageMaxDimension) {
        return {
          buffer: originalBuffer,
          mimeType: params.mimeType || 'image/jpeg',
          originalFileSize,
          storedFileSize: originalFileSize,
          compressionApplied: false,
          compressionType: 'Image Already Optimal',
          compressionRatio: 0,
          compressionStatus: 'skipped-already-optimal',
          imageDimensions: dimensions,
          checksumSha256: checksumOriginal,
        };
      }

      const maxDim = Math.max(640, Math.min(4096, Number(config.imageMaxDimension) || 2560));
      const quality = Math.max(45, Math.min(95, Number(config.imageCompressionQuality) || 80));

      let pipeline = sharp(originalBuffer, { failOn: 'none' }).rotate();
      if (origWidth > maxDim || origHeight > maxDim) {
        pipeline = pipeline.resize({
          width: maxDim,
          height: maxDim,
          fit: 'inside',
          withoutEnlargement: true,
        });
      }

      const fmt = (metadata.format || ext || 'jpeg').toLowerCase();
      let outBuffer: Buffer;
      let outMime = params.mimeType || 'image/jpeg';
      let compLabel = 'JPEG Smart Optimization';

      if (fmt === 'png') {
        outBuffer = await pipeline.png({ compressionLevel: 9, palette: true, quality }).toBuffer();
        outMime = 'image/png';
        compLabel = 'PNG Lossless/Palette Optimization';
      } else if (fmt === 'webp') {
        outBuffer = await pipeline.webp({ quality }).toBuffer();
        outMime = 'image/webp';
        compLabel = 'WebP Smart Compression';
      } else {
        outBuffer = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
        outMime = 'image/jpeg';
        compLabel = `JPEG Smart Compression (Q${quality})`;
      }

      const outMeta = await sharp(outBuffer, { failOn: 'none' }).metadata().catch(() => null);
      const finalDimensions =
        outMeta?.width && outMeta?.height
          ? { width: outMeta.width, height: outMeta.height }
          : dimensions;

      if (outBuffer.length > 0 && outBuffer.length < originalFileSize * 0.98) {
        const checksumOut = crypto.createHash('sha256').update(outBuffer).digest('hex');
        return {
          buffer: outBuffer,
          mimeType: outMime,
          originalFileSize,
          storedFileSize: outBuffer.length,
          compressionApplied: true,
          compressionType: compLabel,
          compressionRatio: computeRatio(originalFileSize, outBuffer.length),
          compressionStatus: 'compressed',
          imageDimensions: finalDimensions,
          checksumSha256: checksumOut,
        };
      }

      return {
        buffer: originalBuffer,
        mimeType: params.mimeType || outMime,
        originalFileSize,
        storedFileSize: originalFileSize,
        compressionApplied: false,
        compressionType: 'Original Preserved (No Size Gain)',
        compressionRatio: 0,
        compressionStatus: 'skipped-larger-output',
        imageDimensions: dimensions,
        checksumSha256: checksumOriginal,
      };
    } catch (err) {
      console.warn('[Compression] Image compression fallback to original:', (err as Error).message);
      return {
        buffer: originalBuffer,
        mimeType: params.mimeType || 'image/jpeg',
        originalFileSize,
        storedFileSize: originalFileSize,
        compressionApplied: false,
        compressionType: 'Original Preserved (Fallback)',
        compressionRatio: 0,
        compressionStatus: 'fallback-original',
        checksumSha256: checksumOriginal,
      };
    }
  }

  // 3. PDF Documents: preserve signed PDFs; optimize unsigned PDFs only if smaller and valid
  if (isPdf(ext, params.mimeType)) {
    if (!config.pdfCompressionEnabled) {
      return {
        buffer: originalBuffer,
        mimeType: 'application/pdf',
        originalFileSize,
        storedFileSize: originalFileSize,
        compressionApplied: false,
        compressionType: 'PDF Compression Disabled',
        compressionRatio: 0,
        compressionStatus: 'skipped-disabled',
        checksumSha256: checksumOriginal,
      };
    }

    if (config.preserveSignedPdfs && hasPdfDigitalSignature(originalBuffer)) {
      return {
        buffer: originalBuffer,
        mimeType: 'application/pdf',
        originalFileSize,
        storedFileSize: originalFileSize,
        compressionApplied: false,
        compressionType: 'Digitally Signed PDF Preserved',
        compressionRatio: 0,
        compressionStatus: 'skipped-signed-pdf',
        checksumSha256: checksumOriginal,
      };
    }

    try {
      const pdfDoc = await PDFDocument.load(originalBuffer, { ignoreEncryption: false });
      const origPageCount = pdfDoc.getPageCount();
      if (origPageCount === 0) {
        return {
          buffer: originalBuffer,
          mimeType: 'application/pdf',
          originalFileSize,
          storedFileSize: originalFileSize,
          compressionApplied: false,
          compressionType: 'Original Preserved',
          compressionRatio: 0,
          compressionStatus: 'fallback-original',
          checksumSha256: checksumOriginal,
        };
      }

      const savedBytes = await pdfDoc.save({
        useObjectStreams: true,
        addDefaultPage: false,
      });
      const outBuffer = Buffer.from(savedBytes);

      // Verify output integrity & page count
      const verifyDoc = await PDFDocument.load(outBuffer, { ignoreEncryption: false });
      if (verifyDoc.getPageCount() === origPageCount && outBuffer.length < originalFileSize * 0.99) {
        const checksumOut = crypto.createHash('sha256').update(outBuffer).digest('hex');
        return {
          buffer: outBuffer,
          mimeType: 'application/pdf',
          originalFileSize,
          storedFileSize: outBuffer.length,
          compressionApplied: true,
          compressionType: 'PDF Object Stream Optimization',
          compressionRatio: computeRatio(originalFileSize, outBuffer.length),
          compressionStatus: 'compressed',
          checksumSha256: checksumOut,
        };
      }

      return {
        buffer: originalBuffer,
        mimeType: 'application/pdf',
        originalFileSize,
        storedFileSize: originalFileSize,
        compressionApplied: false,
        compressionType: 'PDF Already Compact',
        compressionRatio: 0,
        compressionStatus: 'skipped-already-optimal',
        checksumSha256: checksumOriginal,
      };
    } catch (err) {
      console.warn('[Compression] PDF optimization skipped, keeping original:', (err as Error).message);
      return {
        buffer: originalBuffer,
        mimeType: 'application/pdf',
        originalFileSize,
        storedFileSize: originalFileSize,
        compressionApplied: false,
        compressionType: 'PDF Original Preserved',
        compressionRatio: 0,
        compressionStatus: 'fallback-original',
        checksumSha256: checksumOriginal,
      };
    }
  }

  return {
    buffer: originalBuffer,
    mimeType: params.mimeType || 'application/octet-stream',
    originalFileSize,
    storedFileSize: originalFileSize,
    compressionApplied: false,
    compressionType: 'Original Preserved',
    compressionRatio: 0,
    compressionStatus: 'skipped-already-optimal',
    checksumSha256: checksumOriginal,
  };
}
