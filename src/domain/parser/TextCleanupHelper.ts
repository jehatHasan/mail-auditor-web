const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export const IRAQI_CITIES = [
  'بغداد',
  'البصرة',
  'بصرة',
  'الموصل',
  'نينوى',
  'أربيل',
  'اربيل',
  'النجف',
  'نجف',
  'كربلاء',
  'كركوك',
  'السليمانية',
  'سليمانية',
  'دهوك',
  'الأنبار',
  'الانبار',
  'الرمادي',
  'رمادي',
  'الفلوجة',
  'فلوجة',
  'بابل',
  'الحلة',
  'حلة',
  'ذي قار',
  'الناصرية',
  'ناصرية',
  'ميسان',
  'العمارة',
  'عمارة',
  'واسط',
  'الكوت',
  'كوت',
  'صلاح الدين',
  'تكريت',
  'سامراء',
  'ديالى',
  'بعقوبة',
  'المثنى',
  'السماوة',
  'سماوة',
  'القادسية',
  'الديوانية',
  'ديوانية',
  'الكرخ',
  'الرصافة',
  'المنصور',
  'الكرادة',
  'الدورة',
  'الأعظمية',
  'الاعظمية',
  'الكاظمية',
  'الشعب',
  'الصدر',
  'البياع',
  'زيونة',
  'البلديات',
  'بغداد الجديدة',
];

export const STATUS_KEYWORDS = [
  'راجع',
  'رفض',
  'مغلق',
  'لا يرد',
  'لايرد',
  'مؤجل',
  'واصل',
  'مستلم',
  'قيد المعالجة',
  'اعادة',
  'إعادة',
  'ملغي',
  'مرتجع',
  'غير معرف',
  'تم التوصيل',
  'قيد التوصيل',
  'مرفوض',
  'تأجيل',
  'تاجيل',
  'مفصول',
  'مغلق الهاتف',
  'لم يرد',
  'عنوان خطأ',
  'الرقم خطأ',
];

export function normalizeDigits(input: string): string {
  if (!input) return '';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const ai = ARABIC_DIGITS.indexOf(ch);
    if (ai >= 0) {
      out += String(ai);
      continue;
    }
    const pi = PERSIAN_DIGITS.indexOf(ch);
    if (pi >= 0) {
      out += String(pi);
      continue;
    }
    out += ch;
  }
  return out;
}

export function stripBidiAndInvisible(input: string): string {
  if (!input) return '';
  return input.replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00AD]/g, '');
}

export function normalizeDateSeparators(input: string): string {
  return input.replace(/[\u037F\u0398\u038E\u0387\u037E;Θ]/g, '/');
}

/**
 * Known 2-letter Arabic ligatures emitted in reversed visual order by PDF exporters
 * (e.g. "مل" instead of "لم" in "المبلغ"/"المستلم", "يف" instead of "في" in "صافي").
 * Applied ONLY to isolated fragmented PDF tokens (never to whole Arabic words).
 */
const REVERSED_PDF_DIGRAPHS: Record<string, string> = {
  مل: 'لم',
  رص: 'صر',
  يئ: 'ئي',
  يف: 'في',
  ري: 'ير',
  رش: 'شر',
  يل: 'لي',
  ني: 'ين',
  رس: 'سر',
  ىل: 'لى',
  رت: 'تر',
};

export function fixReversedPdfDigraph(fragment: string): string {
  if (!fragment) return '';
  if (REVERSED_PDF_DIGRAPHS[fragment]) {
    return REVERSED_PDF_DIGRAPHS[fragment];
  }
  return fragment;
}

export function cleanGeneralText(input: string): string {
  if (!input) return '';
  const nfkc = input.normalize('NFKC');
  const stripped = stripBidiAndInvisible(nfkc);
  const digits = normalizeDigits(stripped);
  const normalizedArabic = digits
    .replace(/\u06CC/g, '\u064A') // Farsi Yeh (ی) -> Arabic Yeh (ي)
    .replace(/\u06A9/g, '\u0643') // Farsi Kaf (ک) -> Arabic Kaf (ك)
    .replace(/\u06BE/g, '\u0647') // Heh Doachashmee -> Arabic Heh
    .replace(/\u06D5/g, '\u0629'); // Ae -> Teh Marbuta
  // Fix mirrored RTL parentheses like "القادسية )ديوانية(" -> "القادسية (ديوانية)"
  const fixedParens = normalizedArabic.replace(
    /\)\s*([^()]*[\u0600-\u06FF][^()]*)\s*\(/g,
    '($1)'
  );
  return fixedParens.replace(/\s+/g, ' ').trim();
}

/**
 * CRITICAL RULE: NEVER strip the first real digit of a waybill number.
 * e.g. "102894" stays "102894", never "02894".
 * Removes whitespace, bidi marks, and converts Arabic/Persian digits to Western digits.
 */
export function cleanWaybillCode(raw: string): string {
  if (!raw) return '';
  const nfkc = raw.normalize('NFKC');
  const stripped = stripBidiAndInvisible(nfkc);
  const digits = normalizeDigits(stripped);
  return digits.replace(/\s+/g, '').replace(/^#+/, '').trim();
}

/**
 * Used ONLY for matching/comparison (never for storage or display).
 * Matches "0102894", "102894", and "١٠٢٨٩٤" as the same key.
 */
export function normalizeWaybillKey(raw: string): string {
  const clean = cleanWaybillCode(raw);
  if (!clean) return '';
  const trimmed = clean.replace(/^0+/, '');
  return trimmed.length > 0 ? trimmed : clean;
}

export function cleanPhoneDigits(raw: string): string {
  return normalizeDigits(stripBidiAndInvisible(raw || '')).replace(/\D/g, '');
}

/**
 * Fixes visually reversed Iraqi phones extracted from RTL PDFs.
 * Example: "3821 782 0750" -> "0750 782 3821"
 */
export function fixReversedIraqiPhone(raw: string): string {
  const cleaned = cleanGeneralText(raw);
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && /^07\d{2}$/.test(parts[parts.length - 1]) && !/^07/.test(parts[0])) {
    return parts.reverse().join(' ');
  }
  const digitsOnly = cleanPhoneDigits(cleaned);
  if (digitsOnly.length === 11 && digitsOnly.startsWith('07')) {
    return `${digitsOnly.slice(0, 4)} ${digitsOnly.slice(4, 7)} ${digitsOnly.slice(7)}`;
  }
  return cleaned;
}

/**
 * Reverses pure Latin multi-word text that PDF RTL extraction may invert.
 * Example: "store hine" -> "hine store"
 */
export function fixReversedLatinWords(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^[A-Za-z0-9&'.\-]+(\s+[A-Za-z0-9&'.\-]+)+$/.test(trimmed)) {
    return trimmed.split(/\s+/).reverse().join(' ');
  }
  return trimmed;
}

export function looksLikeCityAddress(text: string): boolean {
  const cleaned = cleanGeneralText(text);
  if (!cleaned) return false;
  return IRAQI_CITIES.some((city) => cleaned === city || cleaned.startsWith(`${city} `) || cleaned.includes(`- ${city}`) || cleaned.includes(`${city} -`) || cleaned.includes(`${city}/`) || cleaned.includes(`${city}،`));
}

export function looksLikeStatusNote(text: string): boolean {
  const cleaned = cleanGeneralText(text);
  if (!cleaned) return false;
  return STATUS_KEYWORDS.some((kw) => cleaned.includes(kw));
}

export function looksLikePhone(text: string): boolean {
  const digits = cleanPhoneDigits(text);
  return digits.length >= 10 && digits.length <= 14 && (digits.startsWith('07') || digits.startsWith('9647') || digits.startsWith('7'));
}

/**
 * Converts formatted IQD amount strings like "81,000 د.ع" or "٨١٬٠٠٠" to integer 81000.
 */
export function parseAmountToLong(raw: string | number | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw) : 0;
  const cleaned = normalizeDigits(stripBidiAndInvisible(raw))
    .replace(/د\.?\s*ع/g, '')
    .replace(/IQD/gi, '')
    .replace(/٬/g, '')
    .replace(/,/g, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!cleaned) return 0;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? Math.round(num) : 0;
}

export function formatIqd(value: number | string): string {
  const num = typeof value === 'number' ? value : parseAmountToLong(value);
  return `${num.toLocaleString('en-US')} د.ع`;
}

/**
 * Normalizes Iraqi phone numbers for WhatsApp links:
 * "0770 123 4567" -> "9647701234567"
 */
export function normalizeWhatsAppPhone(raw: string): string {
  const digits = cleanPhoneDigits(raw);
  if (!digits) return '';
  if (digits.startsWith('00964')) return digits.slice(2);
  if (digits.startsWith('964')) return digits;
  if (digits.startsWith('07') && digits.length === 11) return `964${digits.slice(1)}`;
  if (digits.startsWith('7') && digits.length === 10) return `964${digits}`;
  return digits;
}

export function formatDateTimeAr(timestamp: number | null | undefined): string {
  if (!timestamp) return '—';
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleString('ar-EG');
  }
}

export function formatTimeAr(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('ar-IQ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleTimeString();
  }
}

/**
 * Splits barcode scanner / paste input containing Enter, Tab, newlines, commas, or spaces.
 */
export function splitBatchCodes(raw: string): string[] {
  return raw
    .split(/[\r\n\t,;،\s]+/)
    .map((part) => cleanWaybillCode(part))
    .filter((part) => part.length > 0);
}

/**
 * Levenshtein edit distance for 1-digit OCR fuzzy match suggestion.
 */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function findCloseWaybillMatch(
  rawCode: string,
  waybills: string[]
): { candidate: string; distance: number } | null {
  const key = normalizeWaybillKey(rawCode);
  if (key.length < 4) return null;
  let best: { candidate: string; distance: number } | null = null;
  for (const w of waybills) {
    const wKey = normalizeWaybillKey(w);
    if (!wKey || wKey === key) continue;
    if (Math.abs(wKey.length - key.length) > 1) continue;
    const dist = editDistance(key, wKey);
    if (dist === 1) {
      if (!best) {
        best = { candidate: w, distance: dist };
      } else {
        // Ambiguous — don't guess
        return null;
      }
    }
  }
  return best;
}

export function isolateLtr(text: string): string {
  if (!text) return '';
  return `\u2066${text}\u2069`;
}
