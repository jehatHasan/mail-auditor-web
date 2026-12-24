import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AppSettings, ManifestItem, ManifestParsedResult } from '../model/Models';
import {
  cleanGeneralText,
  cleanWaybillCode,
  fixReversedIraqiPhone,
  fixReversedLatinWords,
  fixReversedPdfDigraph,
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
  height: number;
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
  | 'receivedAmount'
  | 'deliveryFee'
  | 'netAmount'
  | 'status'
  | 'quantity';

interface ColumnDef {
  key: ColumnKey;
  centerX: number;
  minX: number;
  maxX: number;
}

interface ColumnHeaderProfile {
  topY: number;
  bottomY: number;
  columns: ColumnDef[];
  hasSellerColumn: boolean;
}

const PRESENTATION_FORM_RE = /[\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_CHAR_RE = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_PAIR_RE = /^[\u0621-\u064A]{2}$/;

/**
 * Normalizes a single PDF token and repairs reversed 2-letter Arabic digraphs
 * ONLY when the surrounding stream uses fragmented PDF glyph extraction.
 */
function normalizeTokenText(raw: string, isFragmentedArabic: boolean): string {
  if (!raw) return '';
  const nfkc = raw.normalize('NFKC');
  if (!isFragmentedArabic || !ARABIC_CHAR_RE.test(nfkc)) {
    return nfkc;
  }
  // Split preserving spaces and punctuation so multi-part tokens like "ري دا" fix "ري" -> "ير"
  return nfkc
    .split(/(\s+|[\-:\/()،,.;]+)/)
    .map((part) => (ARABIC_PAIR_RE.test(part) ? fixReversedPdfDigraph(part) : part))
    .join('');
}

function detectFragmentedArabic(tokens: PositionedToken[]): boolean {
  let presentationCount = 0;
  let singleArabicCount = 0;
  for (const t of tokens) {
    if (PRESENTATION_FORM_RE.test(t.str)) presentationCount++;
    const trimmed = t.str.trim();
    if (trimmed.length === 1 && ARABIC_CHAR_RE.test(trimmed)) singleArabicCount++;
  }
  return presentationCount >= 2 || singleArabicCount >= 3;
}

/**
 * Joins RTL-sorted PDF tokens inside a single line or table cell using actual
 * horizontal glyph gaps so fragmented Arabic characters fuse back into clean words
 * while preserving real word spaces.
 */
function joinRtlTokens(tokens: PositionedToken[], forceFragmented?: boolean): string {
  if (tokens.length === 0) return '';
  const sorted = [...tokens].sort((a, b) => b.x - a.x);
  const fragmented = forceFragmented ?? detectFragmentedArabic(sorted);

  let out = '';
  let prevRightBound: number | null = null;
  let prevEndsWithSpace = false;

  for (const tok of sorted) {
    const rawText = normalizeTokenText(tok.str, fragmented);
    if (!rawText) continue;

    // Explicit space token from pdfjs
    if (rawText.trim().length === 0) {
      if (out.length > 0 && !out.endsWith(' ')) {
        out += ' ';
      }
      prevRightBound = tok.x;
      prevEndsWithSpace = true;
      continue;
    }

    const tokRight = tok.x + (tok.width || 0);
    if (out.length > 0 && !prevEndsWithSpace && !rawText.startsWith(' ') && prevRightBound !== null) {
      const gap = prevRightBound - tokRight;
      // Only add space when there is a clear horizontal word gap (avoid splitting adjacent Arabic glyphs)
      const isBothArabic =
        ARABIC_CHAR_RE.test(out[out.length - 1]) && ARABIC_CHAR_RE.test(rawText[0]);
      const gapThreshold = isBothArabic ? 2.0 : 1.6;
      if (gap >= gapThreshold) {
        out += ' ';
      }
    }

    out += rawText;
    prevRightBound = tok.x;
    prevEndsWithSpace = rawText.endsWith(' ');
  }

  return normalizeDateSeparators(cleanGeneralText(out));
}

function splitRowIntoSegments(tokens: PositionedToken[], minGap = 14): PositionedToken[][] {
  const sorted = [...tokens].sort((a, b) => b.x - a.x);
  const segments: PositionedToken[][] = [];
  let current: PositionedToken[] = [];
  let prevLeft: number | null = null;

  for (const tok of sorted) {
    const tokRight = tok.x + (tok.width || 0);
    if (current.length > 0 && prevLeft !== null && prevLeft - tokRight >= minGap) {
      segments.push(current);
      current = [];
    }
    current.push(tok);
    prevLeft = tok.x;
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function groupTokensIntoRows(tokens: PositionedToken[], yTolerance = 4): PdfRow[] {
  const valid = tokens.filter((t) => t.str.length > 0);
  valid.sort((a, b) => b.y - a.y || b.x - a.x);

  const rows: PdfRow[] = [];
  for (const tok of valid) {
    let target = rows.find((r) => Math.abs(r.y - tok.y) <= yTolerance);
    if (!target) {
      target = { y: tok.y, tokens: [], text: '' };
      rows.push(target);
    }
    target.tokens.push(tok);
  }

  for (const row of rows) {
    row.tokens.sort((a, b) => b.x - a.x);
    row.text = joinRtlTokens(row.tokens);
  }

  rows.sort((a, b) => b.y - a.y);
  return rows.filter((r) => r.text.length > 0);
}

function detectHeaderColumnKey(label: string): ColumnKey | null {
  const s = cleanGeneralText(label).toLowerCase();
  if (!s) return null;

  if (s === '#' || s === 'ت' || s === 'م' || s.includes('تسلسل')) return 'rowIndex';
  if (
    s.includes('رقم الوصل') ||
    s.includes('وصل') && !s.includes('مبلغ') ||
    s.includes('باركود') ||
    s.includes('waybill') ||
    s.includes('رقم الطلب') ||
    s.includes('رقم الطرد')
  ) {
    return 'waybill';
  }
  if (s.includes('تاريخ') || s.includes('date')) return 'date';
  if (s.includes('هاتف') || s.includes('موبايل') || s.includes('تلفون') || s.includes('phone') || s.includes('جوال')) {
    return 'phone';
  }
  if (
    s.includes('عنوان') ||
    s.includes('مدينة') ||
    s.includes('محافظة') ||
    s.includes('منطقة') ||
    s.includes('address')
  ) {
    return 'address';
  }
  if (s.includes('صافي') && (s.includes('استلام') || s.includes('المبلغ') || s.length <= 12)) {
    return 'netAmount';
  }
  if (s.includes('التوصيل') || s.includes('توصيل') || s.includes('اجور') || s.includes('أجور')) {
    return 'deliveryFee';
  }
  if (s.includes('المبلغ المستلم') || (s.includes('مبلغ') && s.includes('مستلم'))) {
    return 'receivedAmount';
  }
  if (
    s.includes('مبلغ الوصل') ||
    s.includes('مبلغ') ||
    s.includes('سعر') ||
    s.includes('اجمالي') ||
    s.includes('إجمالي') ||
    s.includes('amount') ||
    s.includes('قيمة') ||
    s.includes('دينار')
  ) {
    return 'amount';
  }
  if (s.includes('حالة') || s.includes('ملاحظ') || s.includes('سبب') || s.includes('status') || s.includes('note')) {
    return 'status';
  }
  if (
    s.includes('متجر') ||
    s.includes('بائع') ||
    s.includes('بيج') ||
    s.includes('صفحة') ||
    s.includes('مرسل') ||
    s.includes('seller') ||
    s.includes('store') ||
    s.includes('صاحب') ||
    s.includes('عميل')
  ) {
    return 'seller';
  }
  if (s.includes('كمية') || s.includes('عدد') || s.includes('qty')) return 'quantity';
  return null;
}

/**
 * Detects single-line OR multi-line wrapped PDF table headers (like FAST DELIVERY's
 * 3-line header) and computes exact horizontal midpoint boundaries for every column.
 */
function findColumnHeaderProfile(rows: PdfRow[], pageIsFragmented: boolean): ColumnHeaderProfile | null {
  const candidates = rows.slice(0, 26);

  // Locate the anchor row containing "رقم الوصل" or multiple known header keywords
  let anchorIdx = -1;
  for (let i = 0; i < candidates.length; i++) {
    const line = candidates[i].text;
    const hasWaybillHeader = /رقم\s*الوصل|الوصل|waybill|باركود/i.test(line);
    const hasOtherHeader =
      /التاريخ|هاتف|عنوان|مبلغ|الحالة|توصيل|صافي|date|phone|address|amount|status/i.test(line);
    if (hasWaybillHeader && hasOtherHeader) {
      anchorIdx = i;
      break;
    }
  }
  if (anchorIdx < 0) return null;

  const anchorRow = candidates[anchorIdx];
  // Collect tokens from the header band (up to 12pt above and 12pt below anchor row)
  const bandTokens: PositionedToken[] = [];
  let topY = anchorRow.y;
  let bottomY = anchorRow.y;

  for (let i = Math.max(0, anchorIdx - 2); i <= Math.min(candidates.length - 1, anchorIdx + 2); i++) {
    const r = candidates[i];
    if (Math.abs(r.y - anchorRow.y) <= 13) {
      // Stop if this row already looks like a data row (contains a long phone/date/waybill number)
      const isDataRow = /\d{2}\/\d{2}\/\d{4}|07\d{2}\s*\d{3}|\d{5,}/.test(r.text);
      if (isDataRow) continue;
      bandTokens.push(...r.tokens);
      if (r.y > topY) topY = r.y;
      if (r.y < bottomY) bottomY = r.y;
    }
  }

  // Cluster tokens into columns by horizontal projection overlap (x..x+w)
  const nonSpace = bandTokens.filter((t) => t.str.trim().length > 0);
  if (nonSpace.length < 2) return null;

  const intervals = nonSpace
    .map((t) => ({
      minX: t.x,
      maxX: t.x + (t.width || 4),
      tokens: [t],
    }))
    .sort((a, b) => a.minX - b.minX);

  const clusters: Array<{ minX: number; maxX: number; tokens: PositionedToken[] }> = [];
  for (const iv of intervals) {
    const last = clusters[clusters.length - 1];
    // Merge tokens that overlap or sit within 7pt horizontally (same wrapped column header)
    if (last && iv.minX <= last.maxX + 7) {
      last.maxX = Math.max(last.maxX, iv.maxX);
      last.tokens.push(...iv.tokens);
    } else {
      clusters.push({ ...iv });
    }
  }

  const detected: Array<{ key: ColumnKey; centerX: number; label: string }> = [];
  for (const cl of clusters) {
    // Reconstruct multi-line header label top-to-bottom, right-to-left
    const lines = groupTokensIntoRows(cl.tokens, 4);
    const label = lines
      .map((l) => joinRtlTokens(l.tokens, pageIsFragmented))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const key = detectHeaderColumnKey(label);
    const centerX = (cl.minX + cl.maxX) / 2;
    if (key && !detected.some((d) => d.key === key)) {
      detected.push({ key, centerX, label });
    }
  }

  if (!detected.some((d) => d.key === 'waybill') || detected.length < 3) {
    return null;
  }

  // Sort left-to-right to compute exact midpoint boundaries
  detected.sort((a, b) => a.centerX - b.centerX);
  const columns: ColumnDef[] = detected.map((d, idx) => {
    const minX = idx === 0 ? -Infinity : (detected[idx - 1].centerX + d.centerX) / 2;
    const maxX =
      idx === detected.length - 1 ? Infinity : (d.centerX + detected[idx + 1].centerX) / 2;
    return { key: d.key, centerX: d.centerX, minX, maxX };
  });

  return {
    topY,
    bottomY,
    columns,
    hasSellerColumn: columns.some((c) => c.key === 'seller'),
  };
}

function assignTokenToColumn(tok: PositionedToken, profile: ColumnHeaderProfile): ColumnKey | null {
  const cx = tok.x + (tok.width || 0) / 2;
  for (const col of profile.columns) {
    if (cx >= col.minX && cx < col.maxX) return col.key;
  }
  return null;
}

function extractHeaderMetadata(
  rows: PdfRow[],
  headerTopY: number | null,
  pageIsFragmented: boolean,
  current: {
    manifestNumber: string;
    partnerBatchNumber: string;
    date: string;
    tenantBranch: string;
    accountant: string;
    expectedOrdersCount: number;
    totalAmount: string;
  }
): void {
  const headerSlice =
    headerTopY !== null
      ? rows.filter((r) => r.y > headerTopY + 10)
      : rows.slice(0, 14);

  for (const row of headerSlice) {
    // Split horizontal header columns (right / center / left) so labels don't collide
    const segments = splitRowIntoSegments(row.tokens, 22);
    for (const seg of segments) {
      const line = joinRtlTokens(seg, pageIsFragmented);
      if (!line) continue;

      if (!current.manifestNumber) {
        const mExplicit = line.match(
          /(?:رقم\s*الكشف|كشف\s*رقم|رقم\s*القائمة|manifest\s*(?:no|number|#)?)\s*[:#\-]?\s*([A-Za-z0-9\-]+)/i
        );
        if (mExplicit && !/^\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}$/.test(mExplicit[1])) {
          current.manifestNumber = cleanWaybillCode(mExplicit[1]);
        }
      }

      if (!current.partnerBatchNumber) {
        const mBatch = line.match(
          /(?:رقم\s*دفعة\s*الشريك|رقم\s*الدفعة|دفعة\s*الشريك|batch\s*(?:no|number|#)?)\s*[:#\-]?\s*([A-Za-z0-9\-]+)/i
        );
        if (mBatch && !/^\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}$/.test(mBatch[1])) {
          current.partnerBatchNumber = cleanWaybillCode(mBatch[1]);
        }
      }

      if (!current.date) {
        const mDate = line.match(/(\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/);
        if (mDate) current.date = mDate[1];
      }

      if (!current.tenantBranch) {
        const mClient = line.match(/(?:العميل|الفرع|المستأجر|الشركة|المكتب|branch|tenant)\s*[:\-]\s*(.+)/i);
        if (mClient) {
          const val = cleanGeneralText(mClient[1]).replace(/^[\-\s:]+|[\-\s:]+$/g, '');
          if (val && val !== '-') current.tenantBranch = val;
        }
      }

      if (!current.accountant) {
        const mAcc = line.match(/(?:المحاسب|الموظف|المسؤول|accountant)\s*[:\-]\s*(.+)/i);
        if (mAcc) {
          const val = cleanGeneralText(mAcc[1]).replace(/^[\-\s:]+|[\-\s:]+$/g, '');
          if (val && val !== '-') current.accountant = val;
        }
      }

      if (!current.expectedOrdersCount) {
        const mCount = line.match(
          /(?:عدد\s*(?:الطلبات|الطرود|الوصولات)|المجموع\s*العددي|اجمالي\s*العدد|total\s*orders)\s*[:\-]?\s*(\d{1,5})/i
        );
        if (mCount) {
          const n = parseInt(mCount[1], 10);
          if (Number.isFinite(n) && n > 0) current.expectedOrdersCount = n;
        }
      }

      if (!current.totalAmount) {
        const mTotal = line.match(
          /(?:المبلغ\s*الكلي|المبلغ\s*الإجمالي|المبلغ\s*الاجمالي|صافي\s*الاستلام|الإجمالي|الاجمالي|total\s*amount)\s*[:\-]?\s*([\d,٬]+(?:\.\d+)?\s*(?:د\.?\s*ع|IQD)?)/i
        );
        if (mTotal) {
          const val = parseAmountToLong(mTotal[1]);
          if (val > 0) current.totalAmount = formatIqd(val);
        }
      }
    }
  }
}

function joinColumnCellTokens(
  tokens: PositionedToken[],
  pageIsFragmented: boolean,
  isMultiLineJoin = ' '
): string {
  if (tokens.length === 0) return '';
  const subLines = groupTokensIntoRows(tokens, 4);
  return subLines
    .map((l) => joinRtlTokens(l.tokens, pageIsFragmented))
    .filter(Boolean)
    .join(isMultiLineJoin)
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeParsedRow(
  raw: {
    waybillNumber: string;
    date: string;
    seller: string;
    receiverPhone: string;
    address: string;
    waybillAmount: string;
    receivedAmount: string;
    deliveryFee: string;
    statusNote: string;
    quantity: number;
  },
  defaultManifestNumber: string,
  defaultDate: string,
  defaultSeller: string,
  rowIndex: number
): Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'> | null {
  const waybill = cleanWaybillCode(raw.waybillNumber);
  if (!waybill) return null;

  let seller = fixReversedLatinWords(cleanGeneralText(raw.seller));
  let address = cleanGeneralText(raw.address);
  let statusNote = cleanGeneralText(raw.statusNote);

  // Format phone(s) cleanly preserving multiple phone numbers per parcel
  const phoneParts = raw.receiverPhone
    ? raw.receiverPhone
        .split(/\s*\/\s*/)
        .map((p) => fixReversedIraqiPhone(p))
        .filter((p) => p.replace(/\D/g, '').length >= 7)
    : [];
  let phone = phoneParts.join(' / ');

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

  if (!seller && defaultSeller) {
    seller = defaultSeller;
  }

  const amtNum = parseAmountToLong(raw.waybillAmount);
  const recNum = parseAmountToLong(raw.receivedAmount);
  const feeNum = parseAmountToLong(raw.deliveryFee);

  return {
    manifestNumber: defaultManifestNumber,
    rowIndex,
    waybillNumber: waybill,
    date: normalizeDateSeparators(raw.date) || defaultDate,
    seller,
    receiverPhone: phone,
    address,
    waybillAmount: amtNum > 0 ? formatIqd(amtNum) : '0 د.ع',
    receivedAmount: recNum > 0 ? formatIqd(recNum) : '0',
    deliveryFee: feeNum > 0 ? formatIqd(feeNum) : '0',
    statusNote,
    quantity: raw.quantity > 0 ? raw.quantity : 1,
    isVerified: false,
    verifiedAt: null,
    verificationSource: null,
    userNote: null,
  };
}

function isFooterOrNoiseText(text: string): boolean {
  const s = text.toLowerCase();
  return (
    s.includes('توقيع مسؤول') ||
    s.includes('توقيع المتجر') ||
    s.includes('صافي الاستلام') ||
    s.includes('المجموع الكلي') ||
    s.includes('total amount') ||
    /^\d+\s*\/\s*\d+$/.test(s.trim())
  );
}

/**
 * Anchor-row table parser:
 * 1) Only examines tokens strictly BELOW the table header row (prevents header numbers like 16334/685817 from becoming items).
 * 2) Identifies each row anchor by a valid waybill number inside the waybill column.
 * 3) Attaches wrapped sub-line tokens (multi-line status text, second phone line) to the vertically nearest anchor row.
 */
function parseRowsWithProfile(
  rawTokens: PositionedToken[],
  profile: ColumnHeaderProfile,
  pageIsFragmented: boolean,
  settings: AppSettings,
  manifestNumber: string,
  manifestDate: string,
  defaultSeller: string,
  startIndex: number
): Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[] {
  const wbRegex = new RegExp(`^\\d{${settings.minWaybillLength},${settings.maxWaybillLength}}$`);

  // Keep only body tokens strictly below the table header
  const bodyTokens = rawTokens.filter((t) => t.y < profile.bottomY - 4);
  if (bodyTokens.length === 0) return [];

  const bodyRows = groupTokensIntoRows(bodyTokens, 4);

  // Step 1: Identify anchor rows (rows with a valid waybill inside the waybill column)
  interface AnchorRow {
    y: number;
    waybill: string;
    tokens: PositionedToken[];
  }
  const anchors: AnchorRow[] = [];
  const wrappedRows: PdfRow[] = [];

  for (const row of bodyRows) {
    if (isFooterOrNoiseText(row.text)) continue;

    const wbTokens = row.tokens.filter((t) => assignTokenToColumn(t, profile) === 'waybill');
    const wbStr = cleanWaybillCode(wbTokens.map((t) => t.str).join(''));
    if (wbStr && wbRegex.test(wbStr)) {
      anchors.push({ y: row.y, waybill: wbStr, tokens: [...row.tokens] });
    } else {
      wrappedRows.push(row);
    }
  }

  if (anchors.length === 0) return [];

  // Estimate typical row height to limit attaching stray footer lines
  let typicalRowGap = 24;
  if (anchors.length >= 2) {
    const gaps: number[] = [];
    for (let i = 1; i < anchors.length; i++) {
      const g = Math.abs(anchors[i - 1].y - anchors[i].y);
      if (g > 8 && g < 60) gaps.push(g);
    }
    if (gaps.length > 0) {
      gaps.sort((a, b) => a - b);
      typicalRowGap = gaps[Math.floor(gaps.length / 2)];
    }
  }
  const maxAttachDist = Math.max(18, typicalRowGap * 0.65);

  // Step 2: Attach wrapped sub-line tokens to the vertically nearest anchor row
  for (const wr of wrappedRows) {
    let bestAnchor: AnchorRow | null = null;
    let bestDist = Infinity;
    for (const anc of anchors) {
      const d = Math.abs(wr.y - anc.y);
      if (d < bestDist) {
        bestDist = d;
        bestAnchor = anc;
      }
    }
    if (bestAnchor && bestDist <= maxAttachDist) {
      bestAnchor.tokens.push(...wr.tokens);
    }
  }

  // Step 3: Build clean items by slicing each anchor row's tokens by column boundary
  const results: Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>[] = [];
  for (const anc of anchors) {
    const buckets: Record<ColumnKey, PositionedToken[]> = {
      rowIndex: [],
      waybill: [],
      date: [],
      seller: [],
      phone: [],
      address: [],
      amount: [],
      receivedAmount: [],
      deliveryFee: [],
      netAmount: [],
      status: [],
      quantity: [],
    };

    for (const tok of anc.tokens) {
      const col = assignTokenToColumn(tok, profile);
      if (col) buckets[col].push(tok);
    }

    const qtyNum = parseInt(normalizeDigits(joinColumnCellTokens(buckets.quantity, pageIsFragmented)), 10);
    const parsed = sanitizeParsedRow(
      {
        waybillNumber: anc.waybill,
        date: joinColumnCellTokens(buckets.date, pageIsFragmented),
        seller: profile.hasSellerColumn ? joinColumnCellTokens(buckets.seller, pageIsFragmented) : '',
        receiverPhone: joinColumnCellTokens(buckets.phone, pageIsFragmented, ' / '),
        address: joinColumnCellTokens(buckets.address, pageIsFragmented),
        waybillAmount: joinColumnCellTokens(buckets.amount, pageIsFragmented),
        receivedAmount: joinColumnCellTokens(buckets.receivedAmount, pageIsFragmented),
        deliveryFee: joinColumnCellTokens(buckets.deliveryFee, pageIsFragmented),
        statusNote: joinColumnCellTokens(buckets.status, pageIsFragmented),
        quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1,
      },
      manifestNumber,
      manifestDate,
      defaultSeller,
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
  manifestDate: string,
  defaultSeller: string,
  excludedIds: Set<string> = new Set()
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
    if (/(?:رقم\s*الكشف|رقم\s*دفعة|دفعة\s*الشريك|عدد\s*الطلبات|المبلغ\s*الكلي|صافي\s*الاستلام|توقيع\s*مسؤول|توقيع\s*المتجر)/.test(line)) {
      continue;
    }
    if (/^(?:تاريخ|التاريخ|العميل|المحاسب|المجموع|الإجمالي|الاجمالي|الفرع)/.test(line)) {
      continue;
    }

    const phoneMatch = line.match(/(?:\+?964\s*|0)7\d{2}[\s\-]?\d{3}[\s\-]?\d{4}|\d{4}\s+\d{3}\s+07\d{2}/);
    const phone = phoneMatch ? fixReversedIraqiPhone(phoneMatch[0]) : '';
    const lineWithoutPhone = phoneMatch ? line.replace(phoneMatch[0], ' ') : line;

    const amtMatch = lineWithoutPhone.match(/(\d{1,3}(?:[٬,]\d{3})+|\d{4,7}\s*(?:د\.?\s*ع|IQD))/i);
    const amountRaw = amtMatch ? amtMatch[1] : '';
    const lineWithoutAmt = amtMatch ? lineWithoutPhone.replace(amtMatch[0], ' ') : lineWithoutPhone;

    const dateMatch = lineWithoutAmt.match(/\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/);
    const dateVal = dateMatch ? dateMatch[0] : '';
    const lineWithoutDate = dateMatch ? lineWithoutAmt.replace(dateMatch[0], ' ') : lineWithoutAmt;

    const wbMatch = lineWithoutDate.match(wbRegex);
    if (!wbMatch) continue;
    const waybill = cleanWaybillCode(wbMatch[0]);
    if (excludedIds.has(normalizeWaybillKey(waybill))) continue;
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
        receivedAmount: '0',
        deliveryFee: '0',
        statusNote,
        quantity: 1,
      },
      manifestNumber,
      manifestDate,
      defaultSeller,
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
 * 1) Gap-aware Arabic glyph merging + reversed digraph repair for fragmented PDF exports.
 * 2) Multi-line header detection + exact column boundary slicing + anchor-row grouping.
 * 3) Regex multi-direction fallback & Tesseract OCR fallback for scanned image-only PDFs.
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
    partnerBatchNumber: '',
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
      if ('str' in rawItem && rawItem.str && rawItem.str.length > 0) {
        const tx = rawItem.transform;
        tokens.push({
          str: rawItem.str,
          x: tx[4],
          y: tx[5],
          width: rawItem.width || 0,
          height: rawItem.height || 0,
        });
      }
    }

    const nonSpaceCount = tokens.filter((t) => t.str.trim().length > 0).length;
    totalExtractedTokens += nonSpaceCount;
    const pageIsFragmented = detectFragmentedArabic(tokens);
    const rows = groupTokensIntoRows(tokens, 4);

    const detectedProfile = findColumnHeaderProfile(rows, pageIsFragmented);
    if (pageNum === 1) {
      extractHeaderMetadata(rows, detectedProfile?.topY ?? null, pageIsFragmented, headerMeta);
    }

    for (const r of rows) {
      if (r.text) allTextLines.push(r.text);
    }

    const pageProfile: ColumnHeaderProfile | null = detectedProfile || carriedProfile;
    if (pageProfile) {
      carriedProfile = pageProfile;
      const pageItems = parseRowsWithProfile(
        tokens,
        pageProfile,
        pageIsFragmented,
        settings,
        headerMeta.manifestNumber,
        headerMeta.date,
        headerMeta.tenantBranch,
        allItems.length + 1
      );
      allItems = allItems.concat(pageItems);
    }
  }

  let usedOcrFallback = false;
  const warnings: string[] = [];

  const excludedHeaderIds = new Set<string>();
  if (headerMeta.manifestNumber) excludedHeaderIds.add(normalizeWaybillKey(headerMeta.manifestNumber));
  if (headerMeta.partnerBatchNumber) excludedHeaderIds.add(normalizeWaybillKey(headerMeta.partnerBatchNumber));

  if (allItems.length === 0 && allTextLines.length > 0) {
    allItems = parseLinesWithRegexFallback(
      allTextLines,
      settings,
      headerMeta.manifestNumber,
      headerMeta.date,
      headerMeta.tenantBranch,
      excludedHeaderIds
    );
  }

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
        headerMeta.date,
        headerMeta.tenantBranch,
        excludedHeaderIds
      );
      if (allItems.length === 0) {
        warnings.push('لم يتم استخراج وصولات تلقائياً من الصور. يمكنك إضافتها يدوياً من جدول المراجعة.');
      }
    } catch {
      warnings.push('تعذر تشغيل OCR على هذا الملف. يمكنك إضافة الوصولات يدوياً.');
    }
  }

  allItems = allItems.map((it, idx) => ({
    ...it,
    rowIndex: idx + 1,
    manifestNumber: it.manifestNumber || headerMeta.manifestNumber,
    date: it.date || headerMeta.date,
    seller: it.seller || headerMeta.tenantBranch,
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
