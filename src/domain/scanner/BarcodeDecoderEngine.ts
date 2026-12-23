import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from '@zxing/library';
import { ConfidenceLevel, ScanMethod } from '../model/Enums';
import type { AppSettings } from '../model/Models';
import { cleanWaybillCode, normalizeDigits } from '../parser/TextCleanupHelper';

const SUPPORTED_FORMATS = [
  BarcodeFormat.QR_CODE,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.PDF_417,
];

function createReader(): MultiFormatReader {
  const reader = new MultiFormatReader();
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS);
  hints.set(DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints);
  return reader;
}

export interface DecodedBarcode {
  code: string;
  method: ScanMethod;
  confidence: ConfidenceLevel;
  angle: 0 | 90 | 180 | 270;
  secondaryCodes: string[];
}

function formatToMethod(format: BarcodeFormat): ScanMethod {
  if (format === BarcodeFormat.QR_CODE || format === BarcodeFormat.DATA_MATRIX) {
    return ScanMethod.QR;
  }
  return ScanMethod.BARCODE_1D;
}

function renderRotatedCanvas(
  source: HTMLCanvasElement,
  angle: 0 | 90 | 180 | 270,
  enhanceContrast = false
): HTMLCanvasElement {
  const w = source.width;
  const h = source.height;
  const out = document.createElement('canvas');
  if (angle === 90 || angle === 270) {
    out.width = h;
    out.height = w;
  } else {
    out.width = w;
    out.height = h;
  }

  const ctx = out.getContext('2d');
  if (!ctx) return out;

  if (enhanceContrast) {
    ctx.filter = 'contrast(145%) grayscale(100%)';
  }

  ctx.save();
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.drawImage(source, -w / 2, -h / 2);
  ctx.restore();
  return out;
}

function tryDecodeCanvas(
  reader: MultiFormatReader,
  canvas: HTMLCanvasElement
): { text: string; method: ScanMethod } | null {
  try {
    const luminance = new HTMLCanvasElementLuminanceSource(canvas);
    const bitmap = new BinaryBitmap(new HybridBinarizer(luminance));
    const result = reader.decode(bitmap);
    const text = result?.getText();
    if (!text) return null;
    return {
      text: cleanWaybillCode(text),
      method: formatToMethod(result.getBarcodeFormat()),
    };
  } catch {
    return null;
  }
}

/**
 * Decodes barcodes & QR codes at all 4 orientations: 0°, 180°, 90°, 270°.
 * Falls back to contrast-enhanced pass if standard luminance fails.
 */
export function decodeCanvas360(
  sourceCanvas: HTMLCanvasElement,
  fastMode = false
): DecodedBarcode | null {
  const reader = createReader();
  const angles: Array<0 | 180 | 90 | 270> = [0, 180, 90, 270];

  for (const angle of angles) {
    const canvas = angle === 0 ? sourceCanvas : renderRotatedCanvas(sourceCanvas, angle, false);
    const hit = tryDecodeCanvas(reader, canvas);
    if (hit && hit.text) {
      return {
        code: hit.text,
        method: hit.method,
        confidence: ConfidenceLevel.CONFIRMED,
        angle,
        secondaryCodes: [],
      };
    }
  }

  if (!fastMode) {
    for (const angle of angles) {
      const enhanced = renderRotatedCanvas(sourceCanvas, angle, true);
      const hit = tryDecodeCanvas(reader, enhanced);
      if (hit && hit.text) {
        return {
          code: hit.text,
          method: hit.method,
          confidence: ConfidenceLevel.CONFIRMED,
          angle,
          secondaryCodes: [],
        };
      }
    }
  }

  return null;
}

export function extractCandidatesFromOcrText(
  text: string,
  settings: AppSettings
): string[] {
  const normalized = normalizeDigits(text);
  let regex: RegExp;
  try {
    regex = new RegExp(settings.extractionRegex, 'g');
  } catch {
    regex = /\b\d{4,12}\b/g;
  }

  const found = new Set<string>();
  const matches = normalized.match(regex) || [];
  for (const m of matches) {
    const cleaned = cleanWaybillCode(m);
    if (
      cleaned.length >= settings.minWaybillLength &&
      cleaned.length <= settings.maxWaybillLength
    ) {
      found.add(cleaned);
    }
  }
  return Array.from(found);
}

/**
 * Decodes an uploaded image file: tries 360° ZXing barcode first, then Tesseract OCR fallback.
 */
export async function decodeImageFile(
  file: File,
  settings: AppSettings,
  allowOcrFallback = true
): Promise<{
  decoded: DecodedBarcode | null;
  previewDataUrl: string | null;
  ocrRawText?: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذرت قراءة الصورة'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('تعذر تحميل الصورة'));
    el.src = dataUrl;
  });

  const maxSide = 1400;
  const scale = Math.max(img.naturalWidth, img.naturalHeight) > maxSide
    ? maxSide / Math.max(img.naturalWidth, img.naturalHeight)
    : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return { decoded: null, previewDataUrl: dataUrl };
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  // Compressed preview for storage
  const pScale = canvas.width > 800 ? 800 / canvas.width : 1;
  const pCanvas = document.createElement('canvas');
  pCanvas.width = Math.max(1, Math.round(canvas.width * pScale));
  pCanvas.height = Math.max(1, Math.round(canvas.height * pScale));
  const pCtx = pCanvas.getContext('2d');
  pCtx?.drawImage(canvas, 0, 0, pCanvas.width, pCanvas.height);
  const previewDataUrl = pCanvas.toDataURL('image/jpeg', 0.65);

  const hit = decodeCanvas360(canvas, false);
  if (hit) {
    return { decoded: hit, previewDataUrl };
  }

  if (!allowOcrFallback) {
    return { decoded: null, previewDataUrl };
  }

  // OCR fallback using Tesseract.js (digits/English label text)
  try {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng');
    const res = await worker.recognize(canvas);
    await worker.terminate();
    const rawText = res.data.text || '';
    const candidates = extractCandidatesFromOcrText(rawText, settings);
    if (candidates.length > 0) {
      return {
        decoded: {
          code: candidates[0],
          method: ScanMethod.OCR,
          confidence: ConfidenceLevel.LIKELY,
          angle: 0,
          secondaryCodes: settings.singleLabelPerImage ? [] : candidates.slice(1),
        },
        previewDataUrl,
        ocrRawText: rawText,
      };
    }
    return { decoded: null, previewDataUrl, ocrRawText: rawText };
  } catch {
    return { decoded: null, previewDataUrl };
  }
}
