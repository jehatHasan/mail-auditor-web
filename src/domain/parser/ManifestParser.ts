import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AppSettings, ManifestItem, ManifestParsedResult } from '../model/Models';
import {
  cleanGeneralText,
  cleanWaybillCode,
  fixReversedIraqiPhone,
  fixReversedLatinWords,
  formatIqd,
  looksLikeCityAddress,
  looksLikePhone,
  looksLikeStatusNote,
  normalizeDateSeparators,
  normalizeDigits,
  normalizeWaybillKey,
  parseAmountToLong,
} from './TextCleanupHelper';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PositionedToken {
  str: string;
  x: number;
  y: number;
  width: number;
}

interface PdfRow {
  y: number;
  tokens: PositionedToken[];
  text: string;
}

type ColumnKey =
  | 'rowIndex'
  | 'waybill'
  | 'date'
  | 'seller'
  | 'phone'
  | 'address'
  | 'amount'
  | 'status'
  | 'quantity';

interface ColumnHeaderProfile {
  y: number;
  columns: Array<{ key: ColumnKey; x: number }>;
}

function detectHeaderColumnKey(label: string): ColumnKey | null {
  const s = cleanGeneralText(label).toLowerCase();
  if (!s) return null;
  if (s === 'ت' || s === '#' || s === 'م' || s.includes('تسلسل')) return 'rowIndex';
  if (s.includes('وصل') || s.includes('باركود') || s.includes('waybill') || s.includes('رقم الطلب') || s.includes('رقم الطرد') || s.includes('الرقم')) {
    return 'waybill';
  }
  if (s.includes('تاريخ') || s.includes('date')) return 'date';
  if (s.includes('متجر') || s.includes('بائع') || s.includes('عميل') || s.includes('بيج') || s.includes('صفحة') || s.includes('مرسل') || s.includes('seller') || s.includes('store') || s.includes('صاحب')) {
    return 'seller';
  }
  if (s.includes('هاتف') || s.includes('موبايل') || s.includes('تلفون') || s.includes('رقم الزبون') || s.includes('phone') || s.includes('جوال')) {
    return 'phone';
  }
  if (s.includes('عنوان') || s.includes('مدينة') || s.includes('محافظة') || s.includes('منطقة') || s.includes('address') || s.includes('مكان')) {
    return 'address';
  }
  if (s.includes('مبلغ') || s.includes('سعر') || s.includes('اجمالي') || s.includes('إجمالي') || s.includes('amount') || s.includes('قيمة') || s.includes('كلفة') || s.includes('دينار')) {
    return 'amount';
  }
  if (s.includes('حالة') || s.includes('ملاحظ') || s.includes('سبب') || s.includes('status') || s.includes('note')) {
    return 'status';
  }
  if (s.includes('كمية') || s.includes('عدد') || s.includes('qty')) return 'quantity';
  return null;
}

function groupTokensIntoRows(tokens: PositionedToken[], yTolerance = 6): PdfRow[] {
  const cleanTokens = tokens.filter((t) => t.str.trim().length > 0);
  cleanTokens.sort((a, b) => b.y - a.y || b.x - a.x); // top to bottom, right to left (RTL)

  const rows: PdfRow[] = [];
  for (const tok of cleanTokens) {
    let target = rows.find((r) => Math.abs(r.y - tok.y) <= yTolerance);
    if (!target) {
      target = { y: tok.y, tokens: [], text: '' };
      rows.push(target);
    }
    target.tokens.push(tok);
  }

  for (const row of rows) {
    row.tokens.sort((a, b) => b.x - a.x);
    row.text = cleanGeneralText(row.tokens.map((t) => t.str).join(' '));
  }

  rows.sort((a, b) => b.y - a.y);
  return rows;
}

function extractHeaderMetadata(rows: PdfRow[], current: {
  manifestNumber: string;
  date: string;
  tenantBranch: string;
  accountant: string;
  expectedOrdersCount: number;
  totalAmount: string;
}): void {
  const headerSlice = rows.slice(0, 18);
  for (const row of headerSlice) {
    const line = normalizeDateSeparators(cleanGeneralText(row.text));
    if (!line) continue;

    // Manifest number (explicit ':' priority & protect against catching dates like 2026/05/12)
    if (!current.manifestNumber) {
      const mExplicit = line.match(/(?:رقم\s*الكشف|كشف\s*رقم|رقم\s*القائمة|manifest\s*(?:no|number|#)?)\s*[:#\-]\s*([A-Za-z0-9\-]+)/i);
      if (mExplicit && !/^\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}$/.test(mExplicit[1])) {
        current.manifestNumber = cleanWaybillCode(mExplicit[1]);
      } else {
        const mLoose = line.match(/(?:كشف|manifest)\s+#?(\d{2,10})(?![\/\-]\d)/i);
        if (mLoose) {
          current.manifestNumber = cleanWaybillCode(mLoose[1]);
        }
      }
    }

    // Date
    if (!current.date) {
      const mDate = line.match(/(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/);
      if (mDate) {
        current.date = mDate[1];
      }
    }

    // Tenant / Branch
    if (!current.tenantBranch) {
      const mBranch = line.match(/(?:الفرع|المستأجر|الشركة|المكتب|branch|tenant)\s*[:\-]\s*([^|:]{2,40})/i);
      if (mBranch) {
        current.tenantBranch = cleanGeneralText(mBranch[1]);
      }
    }

    // Accountant
    if (!current.accountant) {
      const mAcc = line.match(/(?:المحاسب|الموظف|المسؤول|accountant)\s*[:\-]\s*([^|:]{2,40})/i);
      if (mAcc) {
        current.accountant = cleanGeneralText(mAcc[1]);
      }
    }

    // Expected Orders Count
    if (!current.expectedOrdersCount) {
      const mCount = line.match(/(?:عدد\s*(?:الطلبات|الطرود|الوصولات)|المجموع\s*العددي|اجمالي\s*العدد|total\s*orders)\s*[:\-]?\s*(\d{1,5})/i);
      if (mCount) {
        const n = parseInt(mCount[1], 10);
        if (Number.isFinite(n) && n > 0) current.expectedOrdersCount = n;
      }
    }

    // Total Amount
    if (!current.totalAmount) {
      const mTotal = line.match(/(?:المبلغ\s*الإجمالي|المبلغ\s*الاجمالي|الإجمالي|الاجمالي|مجموع\s*المبالغ|total\s*amount)\s*[:\-]?\s*([\d,٬]+(?:\.\d+)?\s*(?:د\.?\s*ع|IQD)?)/i);
      if (mTotal) {
        const val = parseAmountToLong(mTotal[1]);
        if (val > 0) current.totalAmount = formatIqd(val);
      }
    }
  }
}

function findColumnHeaderProfile(rows: PdfRow[]): ColumnHeaderProfile | null {
  for (const row of rows.slice(0, 22)) {
    const matched: Array<{ key: ColumnKey; x: number }> = [];
    for (const tok of row.tokens) {
      const key = detectHeaderColumnKey(tok.str);
      if (key && !matched.some((m) => m.key === key)) {
        matched.push({ key, x: tok.x + tok.width / 2 });
      }
    }
    if (matched.some((m) => m.key === 'waybill') && matched.length >= 2) {
      return { y: row.y, columns: matched };
    }
  }
  return null;
}

function assignTokenToColumn(
  tokenCenterX: number,
  profile: ColumnHeaderProfile
): ColumnKey | null {
  let best: { key: ColumnKey; dist: number } | null = null;
  for (const col of profile.columns) {
    const dist = Math.abs(tokenCenterX - col.x);
    if (!best || dist < best.dist) {
      best = { key: col.key, dist };
    }
  }
  return best ? best.key : null;
}

function sanitizeParsedRow(
  raw: {
    waybillNumber: string;
    date: string;
    seller: string;
    receiverPhone: string;
    address: string;
    waybillAmount: string;
    statusNote: string;
    quantity: number;
  },
  defaultManifestNumber: string,
  defaultDate: string,
  rowIndex: number
): Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'> | null {
  const waybill = cleanWaybillCode(raw.waybillNumber);
  if (!waybill) return null;

  let seller = fixReversedLatinWords(cleanGeneralText(raw.seller));
  let address = cleanGeneralText(raw.address);
  let statusNote = cleanGeneralText(raw.statusNote);
  let phone = raw.receiverPhone ? fixReversedIraqiPhone(raw.receiverPhone) : '';

  // Prevent mixing city names or status keywords into seller name
  if (seller && looksLikeCityAddress(seller) && !address) {
    address = seller;
    seller = '';
  } else if (seller && looksLikeStatusNote(seller) && !statusNote) {
    statusNote = seller;
    seller = '';
  } else if (seller && looksLikePhone(seller) && !phone) {
    phone = fixReversedIraqiPhone(seller);
    seller = '';
  }

  const amtNum = parseAmountToLong(raw.waybillAmount);
  const waybillAmount = amtNum > 0 ? formatIqd(amtNum) : '';

  return {
    manifestNumber: defaultManifestNumber,
    rowIndex,
    waybillNumber: waybill,
    date: normalizeDateSeparators(raw.date) || defaultDate,
    seller,
    receiverPhone: phone,
    address,
    waybillAmount,
    receivedAmount: '0',
    deliveryFee: '0',
    statusNote,
    quantity: raw.quantity > 0 ? raw.quantity : 1,
    isVerified: false,
    verifiedAt: null,
    verificationSource: null,
    userNote: null,
  };
}

function parseRowsWithProfile(
  rows: PdfRow[],
  profile: ColumnHeaderProfile,
  settings: AppSettings,
  manifestNumber: string,
  manifestDate: string,
  startIndex: number
): Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[] {
  const results: Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[] = [];
  const wbRegex = new RegExp(`^\\d{${settings.minWaybillLength},${settings.maxWaybillLength}}$`);

  for (const row of rows) {
    if (row.y >= profile.y - 3 && row.tokens.length >= 2) {
      // Skip header row itself
      const isHeader = row.tokens.some((t) => detectHeaderColumnKey(t.str) === 'waybill');
      if (isHeader && !row.tokens.some((t) => wbRegex.test(cleanWaybillCode(t.str)))) {
        continue;
      }
    }

    const buckets: Record<ColumnKey, string[]> = {
      rowIndex: [],
      waybill: [],
      date: [],
      seller: [],
      phone: [],
      address: [],
      amount: [],
      status: [],
      quantity: [],
    };

    for (const tok of row.tokens) {
      const col = assignTokenToColumn(tok.x + tok.width / 2, profile);
      if (col) buckets[col].push(tok.str);
    }

    const wbCandidate = cleanWaybillCode(buckets.waybill.join(''));
    const wbDigitsOnly = normalizeDigits(wbCandidate).match(
      new RegExp(`\\d{${settings.minWaybillLength},${settings.maxWaybillLength}}`)
    );
    if (!wbDigitsOnly) continue;

    // Ignore summary/footer rows
    const rowLower = row.text.toLowerCase();
    if (
      (rowLower.includes('المجموع الكلي') || rowLower.includes('total amount')) &&
      buckets.seller.length === 0
    ) {
      continue;
    }

    const qtyNum = parseInt(normalizeDigits(buckets.quantity.join('')), 10);
    const parsed = sanitizeParsedRow(
      {
        waybillNumber: wbDigitsOnly[0],
        date: buckets.date.join(' '),
        seller: buckets.seller.join(' '),
        receiverPhone: buckets.phone.join(' '),
        address: buckets.address.join(' '),
        waybillAmount: buckets.amount.join(' '),
        statusNote: buckets.status.join(' '),
        quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1,
      },
      manifestNumber,
      manifestDate,
      startIndex + results.length
    );

    if (parsed) results.push(parsed);
  }

  return results;
}

/**
 * Strategy 2 Fallback: regex extraction from raw text lines when header coordinates are missing.
 */
function parseLinesWithRegexFallback(
  lines: string[],
  settings: AppSettings,
  manifestNumber: string,
  manifestDate: string
): Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[] {
  const results: Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[] = [];
  let wbRegex: RegExp;
  try {
    wbRegex = new RegExp(settings.extractionRegex);
  } catch {
    wbRegex = new RegExp(`\\b\\d{${settings.minWaybillLength},${settings.maxWaybillLength}}\\b`);
  }

  for (const rawLine of lines) {
    const line = normalizeDateSeparators(cleanGeneralText(rawLine));
    if (!line || line.length < 4) continue;
    // Skip obvious header/summary lines
    if (/^(?:تاريخ|رقم الكشف|المحاسب|المجموع|الإجمالي|الاجمالي|الفرع)/.test(line)) continue;

    // Extract phone first so we don't confuse phone digits with waybill number
    const phoneMatch = line.match(/(?:\+?964\s*|0)7\d{2}[\s\-]?\d{3}[\s\-]?\d{4}|\d{4}\s+\d{3}\s+07\d{2}/);
    const phone = phoneMatch ? fixReversedIraqiPhone(phoneMatch[0]) : '';
    const lineWithoutPhone = phoneMatch ? line.replace(phoneMatch[0], ' ') : line;

    // Extract amount (with commas or د.ع)
    const amtMatch = lineWithoutPhone.match(/(\d{1,3}(?:[٬,]\d{3})+|\d{4,7}\s*(?:د\.?\s*ع|IQD))/i);
    const amountRaw = amtMatch ? amtMatch[1] : '';
    const lineWithoutAmt = amtMatch ? lineWithoutPhone.replace(amtMatch[0], ' ') : lineWithoutPhone;

    // Extract date
    const dateMatch = lineWithoutAmt.match(/\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/);
    const dateVal = dateMatch ? dateMatch[0] : '';
    const lineWithoutDate = dateMatch ? lineWithoutAmt.replace(dateMatch[0], ' ') : lineWithoutAmt;

    // Extract waybill
    const wbMatch = lineWithoutDate.match(wbRegex);
    if (!wbMatch) continue;
    const waybill = cleanWaybillCode(wbMatch[0]);
    if (
      waybill.length < settings.minWaybillLength ||
      waybill.length > settings.maxWaybillLength
    ) {
      continue;
    }
    if (phone && phone.replace(/\D/g, '').includes(waybill)) continue;

    const leftover = cleanGeneralText(lineWithoutDate.replace(wbMatch[0], ' ')).replace(/^\d{1,3}\s+/, '');
    const parts = leftover.split(/\s{2,}|\||\t/).map((p) => p.trim()).filter(Boolean);

    let seller = '';
    let address = '';
    let statusNote = '';

    for (const part of parts) {
      if (looksLikeStatusNote(part) && !statusNote) statusNote = part;
      else if (looksLikeCityAddress(part) && !address) address = part;
      else if (!seller && part.length >= 2) seller = part;
      else if (!address) address = part;
    }

    if (!seller && !address && leftover.length >= 2) {
      if (looksLikeCityAddress(leftover)) address = leftover;
      else seller = leftover;
    }

    const parsed = sanitizeParsedRow(
      {
        waybillNumber: waybill,
        date: dateVal,
        seller,
        receiverPhone: phone,
        address,
        waybillAmount: amountRaw,
        statusNote,
        quantity: 1,
      },
      manifestNumber,
      manifestDate,
      results.length + 1
    );
    if (parsed) results.push(parsed);
  }

  return results;
}

function findDuplicateWaybills(
  items: Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[]
): string[] {
  const counts = new Map<string, { display: string; count: number }>();
  for (const it of items) {
    const key = normalizeWaybillKey(it.waybillNumber);
    if (!key) continue;
    const prev = counts.get(key);
    if (prev) prev.count += 1;
    else counts.set(key, { display: it.waybillNumber, count: 1 });
  }
  const dups: string[] = [];
  counts.forEach((v) => {
    if (v.count > 1) dups.push(v.display);
  });
  return dups;
}

/**
 * Full multi-strategy PDF Manifest Parser:
 * 1) Extracts text with (x,y) coordinates via pdfjs-dist & carries ColumnHeaderProfile across pages.
 * 2) Regex multi-direction fallback.
 * 3) Tesseract OCR fallback when PDF pages are scanned images.
 */
export async function parseManifestPdf(
  file: File,
  settings: AppSettings,
  onProgress?: (msg: string) => void
): Promise<ManifestParsedResult> {
  onProgress?.('جاري قراءة وتحليل ملف الكشف...');
  const arrayBuffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  const headerMeta = {
    manifestNumber: '',
    date: '',
    tenantBranch: '',
    accountant: '',
    expectedOrdersCount: 0,
    totalAmount: '',
  };

  let carriedProfile: ColumnHeaderProfile | null = null;
  let allItems: Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[] = [];
  const allTextLines: string[] = [];
  let totalExtractedTokens = 0;

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    onProgress?.(`جاري تحليل الصفحة ${pageNum} من ${doc.numPages}...`);
    const page = await doc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const tokens: PositionedToken[] = [];

    for (const rawItem of textContent.items) {
      if ('str' in rawItem && rawItem.str && rawItem.str.trim()) {
        const tx = rawItem.transform;
        tokens.push({
          str: rawItem.str,
          x: tx[4],
          y: tx[5],
          width: rawItem.width || 0,
        });
      }
    }

    totalExtractedTokens += tokens.length;
    const rows = groupTokensIntoRows(tokens);
    extractHeaderMetadata(rows, headerMeta);
    for (const r of rows) {
      if (r.text) allTextLines.push(r.text);
    }

    const pageProfile: ColumnHeaderProfile | null = findColumnHeaderProfile(rows) || carriedProfile;
    if (pageProfile) {
      carriedProfile = pageProfile;
      const pageItems = parseRowsWithProfile(
        rows,
        pageProfile,
        settings,
        headerMeta.manifestNumber,
        headerMeta.date,
        allItems.length + 1
      );
      allItems = allItems.concat(pageItems);
    }
  }

  let usedOcrFallback = false;
  const warnings: string[] = [];

  // Strategy 2: Regex fallback if coordinate extraction got no items
  if (allItems.length === 0 && allTextLines.length > 0) {
    allItems = parseLinesWithRegexFallback(
      allTextLines,
      settings,
      headerMeta.manifestNumber,
      headerMeta.date
    );
  }

  // Strategy 3: OCR fallback for scanned image-only PDFs
  if (allItems.length === 0 && totalExtractedTokens < 10) {
    onProgress?.('الملف ممسوح ضوئياً — جاري تشغيل القراءة النصية OCR...');
    usedOcrFallback = true;
    try {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      const ocrLines: string[] = [];

      for (let pageNum = 1; pageNum <= Math.min(doc.numPages, 8); pageNum++) {
        onProgress?.(`جاري قراءة صورة الصفحة ${pageNum}...`);
        const page = await doc.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const res = await worker.recognize(canvas);
          if (res.data.text) {
            ocrLines.push(...res.data.text.split('\n'));
          }
        }
      }
      await worker.terminate();

      allItems = parseLinesWithRegexFallback(
        ocrLines,
        settings,
        headerMeta.manifestNumber,
        headerMeta.date
      );
      if (allItems.length === 0) {
        warnings.push('لم يتم استخراج وصولات تلقائياً من الصور. يمكنك إضافتها يدوياً من جدول المراجعة.');
      }
    } catch {
      warnings.push('تعذر تشغيل OCR على هذا الملف. يمكنك إضافة الوصولات يدوياً.');
    }
  }

  // Ensure manifestNumber is propagated to every item
  allItems = allItems.map((it, idx) => ({
    ...it,
    rowIndex: idx + 1,
    manifestNumber: it.manifestNumber || headerMeta.manifestNumber,
    date: it.date || headerMeta.date,
  }));

  const duplicateWaybills = findDuplicateWaybills(allItems);
  const sumAmounts = allItems.reduce((acc, it) => acc + parseAmountToLong(it.waybillAmount), 0);
  const totalAmount = headerMeta.totalAmount || (sumAmounts > 0 ? formatIqd(sumAmounts) : '');

  if (
    headerMeta.expectedOrdersCount > 0 &&
    allItems.length !== headerMeta.expectedOrdersCount
  ) {
    warnings.push(
      `عدد الطلبات المستخرجة (${allItems.length}) يختلف عن العدد المتوقع في الترويسة (${headerMeta.expectedOrdersCount}).`
    );
  }
  if (duplicateWaybills.length > 0) {
    warnings.push(`توجد وصولات مكررة داخل الكشف: ${duplicateWaybills.join('، ')}`);
  }

  return {
    fileName: file.name,
    manifestNumber: headerMeta.manifestNumber,
    date: headerMeta.date,
    tenantBranch: headerMeta.tenantBranch,
    accountant: headerMeta.accountant,
    expectedOrdersCount: headerMeta.expectedOrdersCount || allItems.length,
    totalAmount,
    items: allItems,
    duplicateWaybills,
    usedOcrFallback,
    warnings,
  };
}
