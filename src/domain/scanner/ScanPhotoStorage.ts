import JSZip from 'jszip';
import type { ScanRecord } from '../model/Models';

const MAX_PHOTO_WIDTH = 800;
const JPEG_QUALITY = 0.65;

/**
 * Compresses a video frame or image element to a lightweight JPEG Data URL (~800px wide, quality 0.65).
 */
export function captureCompressedJpeg(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  maxWidth = MAX_PHOTO_WIDTH,
  quality = JPEG_QUALITY
): string | null {
  try {
    const srcW =
      source instanceof HTMLVideoElement
        ? source.videoWidth
        : source instanceof HTMLImageElement
          ? source.naturalWidth || source.width
          : source.width;
    const srcH =
      source instanceof HTMLVideoElement
        ? source.videoHeight
        : source instanceof HTMLImageElement
          ? source.naturalHeight || source.height
          : source.height;
    if (!srcW || !srcH) return null;

    const scale = srcW > maxWidth ? maxWidth / srcW : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, dstW, dstH);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
}

export function downloadDataUrl(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length !== 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1]);
    const arr = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i++) {
      arr[i] = bstr.charCodeAt(i);
    }
    return new Blob([arr], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Packages all verification photos for a session into a single downloadable ZIP file.
 */
export async function downloadSessionPhotosAsZip(
  sessionName: string,
  scans: ScanRecord[]
): Promise<number> {
  const withPhotos = scans.filter((s) => Boolean(s.imageUri));
  if (withPhotos.length === 0) return 0;

  const zip = new JSZip();
  let count = 0;

  for (let i = 0; i < withPhotos.length; i++) {
    const rec = withPhotos[i];
    if (!rec.imageUri) continue;
    const blob = dataUrlToBlob(rec.imageUri);
    if (!blob) continue;
    const safeCode = (rec.matchedWaybill || rec.code || `scan_${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '_');
    const fileName = `${String(i + 1).padStart(3, '0')}_${safeCode}.jpg`;
    zip.file(fileName, blob);
    count += 1;
  }

  if (count === 0) return 0;
  const content = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(content);
  const safeSession = sessionName.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'session';
  const link = document.createElement('a');
  link.href = url;
  link.download = `photos_${safeSession}_${Date.now()}.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return count;
}
