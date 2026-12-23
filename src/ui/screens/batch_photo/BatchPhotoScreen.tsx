import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  Images,
  Loader2,
  StopCircle,
  XCircle,
} from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import {
  findMatchingManifestItem,
  verifyCode,
} from '../../../data/repository/ParcelRepository';
import {
  CONFIDENCE_LEVEL_LABEL,
  ConfidenceLevel,
  ScanMethod,
  ScanSource,
  VerificationStatus,
} from '../../../domain/model/Enums';
import type { AppSettings, VerifyResult } from '../../../domain/model/Models';
import { findCloseWaybillMatch } from '../../../domain/parser/TextCleanupHelper';
import { decodeImageFile } from '../../../domain/scanner/BarcodeDecoderEngine';
import { navigate } from '../../../lib/router';
import { ArabicTopBar } from '../../components/CommonComponents';

interface BatchPhotoScreenProps {
  sessionId: number;
  settings: AppSettings;
}

interface BatchItemResult {
  fileName: string;
  preview: string | null;
  code: string;
  confidence: ConfidenceLevel;
  method: ScanMethod;
  secondaryCodes: string[];
  verifyResult: VerifyResult | null;
  fuzzyCandidate?: string;
  fuzzyConfirmed?: boolean;
}

export function BatchPhotoScreen({ sessionId, settings }: BatchPhotoScreenProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const stopFlagRef = useRef(false);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<BatchItemResult[]>([]);
  const [pendingFuzzy, setPendingFuzzy] = useState<{
    idx: number;
    scannedCode: string;
    candidate: string;
    preview: string | null;
    method: ScanMethod;
    secondaryCodes: string[];
  } | null>(null);

  const session = useLiveQuery(() => db.sessions.get(sessionId), [sessionId]);
  const items =
    useLiveQuery(
      () => db.manifest_items.where('sessionId').equals(sessionId).toArray(),
      [sessionId]
    ) ?? [];

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    stopFlagRef.current = false;
    setProcessing(true);
    setProgress({ done: 0, total: files.length });

    const allWaybills = items.map((it) => it.waybillNumber);

    for (let i = 0; i < files.length; i++) {
      if (stopFlagRef.current) break;
      const file = files[i];
      setProgress({ done: i + 1, total: files.length });

      try {
        const { decoded, previewDataUrl } = await decodeImageFile(file, settings, true);
        if (!decoded) {
          const vRes = await verifyCode({
            sessionId,
            rawCode: '',
            source: ScanSource.PHOTO_BATCH,
            method: ScanMethod.OCR,
            confidence: ConfidenceLevel.UNREADABLE,
            imageUri: settings.saveScanPhotos ? previewDataUrl : null,
            note: `غير مقروء: ${file.name}`,
          });
          setResults((prev) => [
            {
              fileName: file.name,
              preview: previewDataUrl,
              code: 'غير مقروء',
              confidence: ConfidenceLevel.UNREADABLE,
              method: ScanMethod.OCR,
              secondaryCodes: [],
              verifyResult: vRes,
            },
            ...prev,
          ]);
          continue;
        }

        const exactMatch = findMatchingManifestItem(items, decoded.code);
        const fuzzy = !exactMatch
          ? findCloseWaybillMatch(decoded.code, allWaybills)
          : null;

        if (fuzzy) {
          // Queue for user confirmation dialog
          const entryIdx = 0;
          setResults((prev) => [
            {
              fileName: file.name,
              preview: previewDataUrl,
              code: decoded.code,
              confidence: ConfidenceLevel.SUGGESTED,
              method: decoded.method,
              secondaryCodes: settings.singleLabelPerImage ? [] : decoded.secondaryCodes,
              verifyResult: null,
              fuzzyCandidate: fuzzy.candidate,
            },
            ...prev,
          ]);
          setPendingFuzzy({
            idx: entryIdx,
            scannedCode: decoded.code,
            candidate: fuzzy.candidate,
            preview: previewDataUrl,
            method: decoded.method,
            secondaryCodes: settings.singleLabelPerImage ? [] : decoded.secondaryCodes,
          });
          // Pause further prompts until user confirms/rejects
          stopFlagRef.current = true;
          break;
        }

        const vRes = await verifyCode({
          sessionId,
          rawCode: decoded.code,
          source: ScanSource.PHOTO_BATCH,
          method: decoded.method,
          confidence: decoded.confidence,
          imageUri: settings.saveScanPhotos ? previewDataUrl : null,
          secondaryCodes: settings.singleLabelPerImage ? [] : decoded.secondaryCodes,
        });

        setResults((prev) => [
          {
            fileName: file.name,
            preview: previewDataUrl,
            code: decoded.code,
            confidence: decoded.confidence,
            method: decoded.method,
            secondaryCodes: settings.singleLabelPerImage ? [] : decoded.secondaryCodes,
            verifyResult: vRes,
          },
          ...prev,
        ]);
      } catch {
        setResults((prev) => [
          {
            fileName: file.name,
            preview: null,
            code: 'خطأ في القراءة',
            confidence: ConfidenceLevel.UNREADABLE,
            method: ScanMethod.OCR,
            secondaryCodes: [],
            verifyResult: null,
          },
          ...prev,
        ]);
      }
    }

    setProcessing(false);
  };

  const resolveFuzzy = async (accept: boolean) => {
    if (!pendingFuzzy) return;
    const chosenCode = accept ? pendingFuzzy.candidate : pendingFuzzy.scannedCode;
    const vRes = await verifyCode({
      sessionId,
      rawCode: chosenCode,
      source: ScanSource.PHOTO_BATCH,
      method: pendingFuzzy.method,
      confidence: accept ? ConfidenceLevel.CONFIRMED : ConfidenceLevel.LIKELY,
      imageUri: settings.saveScanPhotos ? pendingFuzzy.preview : null,
      secondaryCodes: pendingFuzzy.secondaryCodes,
      note: accept
        ? `تأكيد مطابقة مقترحة (${pendingFuzzy.scannedCode} ← ${pendingFuzzy.candidate})`
        : null,
    });

    setResults((prev) =>
      prev.map((r, idx) =>
        idx === pendingFuzzy.idx
          ? {
              ...r,
              code: chosenCode,
              verifyResult: vRes,
              confidence: accept ? ConfidenceLevel.CONFIRMED : ConfidenceLevel.LIKELY,
              fuzzyConfirmed: accept,
            }
          : r
      )
    );
    setPendingFuzzy(null);
  };

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title={`معالجة الصور دفعة واحدة — ${session?.name || ''}`}
        subtitle="ارفع صور الملصقات لقراءة الباركود 360° والـ OCR بالتسلسل"
        onBack={() => navigate({ name: 'dashboard', sessionId })}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
          }}
          className="rounded-2xl border-2 border-dashed border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-8 sm:p-12 text-center space-y-4"
        >
          {processing ? (
            <div className="space-y-3">
              <Loader2 className="w-10 h-10 mx-auto text-[#0F3B66] dark:text-[#93C5FD] animate-spin" />
              <p className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                جاري معالجة الصور ({progress.done} / {progress.total})...
              </p>
              <div className="max-w-sm mx-auto h-2.5 rounded-full bg-[#F1F5F9] dark:bg-[#1E293B] overflow-hidden">
                <div
                  className="h-full bg-[#0F3B66] transition-all"
                  style={{
                    width: `${progress.total > 0 ? (progress.done / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  stopFlagRef.current = true;
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FEE2E2] text-[#991B1B] text-xs font-bold cursor-pointer"
              >
                <StopCircle className="w-4 h-4" />
                <span>إيقاف المعالجة</span>
              </button>
            </div>
          ) : (
            <>
              <Images className="w-11 h-11 mx-auto text-[#0F3B66] dark:text-[#93C5FD]" strokeWidth={1.6} />
              <div>
                <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  اسحب وأفلت صور ملصقات الطرود هنا
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                  {settings.singleLabelPerImage
                    ? 'الإعداد الحالي: وصل رئيسي واحد لكل صورة (تجاهل الملصقات الخلفية)'
                    : 'الإعداد الحالي: استخراج جميع الرموز الثانوية داخل الصورة'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-6 py-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-bold cursor-pointer"
              >
                اختيار عدة صور
              </button>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </>
          )}
        </div>

        {/* Results Grid */}
        {results.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
              نتائج المعالجة ({results.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {results.map((r, i) => {
                const isOk = r.verifyResult?.status === VerificationStatus.VERIFIED;
                return (
                  <div
                    key={`${r.fileName}_${i}`}
                    className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-3.5 flex gap-3.5 items-start"
                  >
                    {r.preview && (
                      <img
                        src={r.preview}
                        alt={r.fileName}
                        className="w-20 h-20 rounded-xl object-cover border border-[#CBD5E1] shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-sm ltr-isolate text-[#0F172A] dark:text-[#F1F5F9]">
                          {r.code}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isOk
                              ? 'bg-[#DCFCE7] text-[#166534]'
                              : r.verifyResult?.status === VerificationStatus.EXTRA
                                ? 'bg-[#FEE2E2] text-[#991B1B]'
                                : 'bg-[#F1F5F9] text-[#475569]'
                          }`}
                        >
                          {isOk
                            ? 'موجود'
                            : r.verifyResult?.status === VerificationStatus.EXTRA
                              ? 'ليس بالقائمة'
                              : CONFIDENCE_LEVEL_LABEL[r.confidence]}
                        </span>
                      </div>

                      {r.verifyResult?.matchedItem?.seller && (
                        <div className="text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] truncate">
                          {r.verifyResult.matchedItem.seller}
                        </div>
                      )}

                      <div className="text-[11px] text-[#64748B] truncate">{r.fileName}</div>
                      {r.secondaryCodes.length > 0 && (
                        <div className="text-[11px] text-[#475569] tabular-nums">
                          رموز ثانوية: <span className="ltr-isolate font-mono">{r.secondaryCodes.join(', ')}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Fuzzy 1-digit Match Confirmation Dialog */}
      {pendingFuzzy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              اقتراح مطابقة ذكية
            </h3>
            <p className="text-sm text-[#475569] dark:text-[#94A3B8] leading-relaxed">
              تم التقاط الرقم{' '}
              <span className="font-mono font-bold text-[#0F172A] dark:text-white ltr-isolate">
                {pendingFuzzy.scannedCode}
              </span>{' '}
              مع تشابه بنسبة خطأ رقم واحد مع الوصل{' '}
              <span className="font-mono font-bold text-[#0F3B66] dark:text-[#93C5FD] ltr-isolate">
                {pendingFuzzy.candidate}
              </span>{' '}
              في الكشف. هل تؤكد المطابقة؟
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => void resolveFuzzy(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FEE2E2] text-[#991B1B] text-sm font-bold cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>رفض</span>
              </button>
              <button
                type="button"
                onClick={() => void resolveFuzzy(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#16A34A] text-white text-sm font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>تأكيد المطابقة</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
