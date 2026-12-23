import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  FolderPlus,
  Loader2,
  Trash2,
} from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import { saveMixedManifestsIntoSession } from '../../../data/repository/ParcelRepository';
import type { AppSettings, ManifestParsedResult } from '../../../domain/model/Models';
import { parseManifestPdf } from '../../../domain/parser/ManifestParser';
import { formatIqd, parseAmountToLong } from '../../../domain/parser/TextCleanupHelper';
import { navigate } from '../../../lib/router';
import { ArabicTopBar, manifestGroupColor } from '../../components/CommonComponents';

interface MixedManifestImportScreenProps {
  sessionId: number;
  settings: AppSettings;
}

export function MixedManifestImportScreen({
  sessionId,
  settings,
}: MixedManifestImportScreenProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [manifests, setManifests] = useState<ManifestParsedResult[]>([]);
  const [sessionName, setSessionName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const existingSession = useLiveQuery(() => db.sessions.get(sessionId), [sessionId]);
  const existingGroups =
    useLiveQuery(
      () => db.manifest_groups.where('sessionId').equals(sessionId).sortBy('sortOrder'),
      [sessionId]
    ) ?? [];

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf'
    );
    if (files.length === 0) {
      setErrorMsg('يرجى اختيار ملف واحد أو أكثر بصيغة PDF.');
      return;
    }

    setErrorMsg('');
    setParsing(true);
    const parsedBatch: ManifestParsedResult[] = [];
    for (let i = 0; i < files.length; i++) {
      setStatusMsg(`جاري تحليل الملف (${i + 1} من ${files.length}): ${files[i].name}`);
      try {
        const res = await parseManifestPdf(files[i], settings, (m) =>
          setStatusMsg(`(${i + 1}/${files.length}) ${m}`)
        );
        parsedBatch.push(res);
      } catch {
        setErrorMsg(`تعذر قراءة الملف: ${files[i].name}`);
      }
    }
    setManifests((prev) => [...prev, ...parsedBatch]);
    setParsing(false);
    setStatusMsg('');
  };

  const removeQueued = (idx: number) => {
    setManifests((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (manifests.length === 0) {
      setErrorMsg('يرجى رفع ملف PDF واحد على الأقل قبل التأكيد.');
      return;
    }
    setSaving(true);
    try {
      await saveMixedManifestsIntoSession(
        sessionId,
        manifests,
        sessionName.trim() || existingSession?.name || undefined
      );
      navigate({ name: 'dashboard', sessionId });
    } catch {
      setErrorMsg('حدث خطأ أثناء دمج الكشوفات.');
      setSaving(false);
    }
  };

  const totalNewItems = manifests.reduce((a, m) => a + m.items.length, 0);
  const totalNewAmount = manifests.reduce(
    (a, m) => a + m.items.reduce((s, it) => s + parseAmountToLong(it.waybillAmount), 0),
    0
  );

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title={
          existingGroups.length > 0
            ? 'إضافة كشف PDF جديد للجلسة'
            : 'فرز ودمج عدة كشوفات PDF مختلطة'
        }
        subtitle={
          existingGroups.length > 0
            ? 'تُضاف الكشوفات الجديدة دون حذف الطرود المحققة أو سجل المسح السابق'
            : 'ارفع ملفين أو أكثر معاً لفرز كل طرد تلقائياً إلى كشفه بلون مميز'
        }
        onBack={() =>
          existingGroups.length > 0
            ? navigate({ name: 'dashboard', sessionId })
            : navigate({ name: 'home' })
        }
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {existingGroups.length > 0 && (
          <div className="rounded-2xl border border-[#7DD3FC] dark:border-sky-800 bg-[#E0F2FE]/60 dark:bg-sky-950/40 p-4 space-y-2">
            <p className="text-xs font-bold text-[#075985] dark:text-sky-200">
              الكشوفات الموجودة حالياً في الجلسة (محفوظة بالكامل مع كل المسحات السابقة):
            </p>
            <div className="flex flex-wrap gap-2">
              {existingGroups.map((g) => (
                <span
                  key={g.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold text-white"
                  style={{ backgroundColor: manifestGroupColor(g.colorIndex) }}
                >
                  كشف #{g.manifestNumber || g.id}
                  {g.tenantBranch ? ` (${g.tenantBranch})` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Session name */}
        <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-4">
          <label className="block text-xs font-bold text-[#475569] dark:text-[#94A3B8] mb-1.5">
            اسم الجلسة المختلطة (اختياري)
          </label>
          <input
            type="text"
            value={sessionName}
            onChange={(e) => setSessionName(e.target.value)}
            placeholder={existingSession?.name || 'مثال: فرز رواجع الأحد (3 كشوفات)'}
            className="w-full h-10 px-3.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
          />
        </div>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) {
              void handleFiles(e.dataTransfer.files);
            }
          }}
          className="rounded-2xl border-2 border-dashed border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-8 sm:p-10 text-center space-y-3"
        >
          {parsing ? (
            <div className="space-y-2">
              <Loader2 className="w-9 h-9 mx-auto text-[#0F3B66] dark:text-[#93C5FD] animate-spin" />
              <p className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">{statusMsg}</p>
            </div>
          ) : (
            <>
              <FolderPlus className="w-10 h-10 mx-auto text-[#0F3B66] dark:text-[#93C5FD]" strokeWidth={1.6} />
              <p className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                اختر أو اسحب ملفات PDF متعددة هنا
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                يمكنك رفع عدة ملفات دفعة واحدة أو إضافة المزيد من الملفات واحداً تلو الآخر
              </p>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-5 py-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-bold cursor-pointer"
              >
                إضافة ملفات PDF
              </button>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) void handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B] px-4 py-3 text-sm font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Queued Manifests */}
        {manifests.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                الكشوفات الجاهزة للإضافة ({manifests.length} كشف · {totalNewItems} طرد ·{' '}
                {formatIqd(totalNewAmount)})
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {manifests.map((m, idx) => {
                const colorIdx = (existingGroups.length + idx) % 6;
                const color = manifestGroupColor(colorIdx);
                const sum = m.items.reduce((a, it) => a + parseAmountToLong(it.waybillAmount), 0);
                return (
                  <div
                    key={`${m.fileName}_${idx}`}
                    className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] overflow-hidden"
                  >
                    <div
                      className="h-1.5 w-full"
                      style={{ backgroundColor: color }}
                    />
                    <div className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span
                            className="inline-block px-2.5 py-0.5 rounded-lg text-xs font-extrabold text-white mb-1 tabular-nums"
                            style={{ backgroundColor: color }}
                          >
                            كشف #{m.manifestNumber || idx + 1}
                          </span>
                          <div className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                            {m.fileName}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeQueued(idx)}
                          aria-label="إزالة الكشف"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
                        {m.date && <span>{m.date}</span>}
                        {m.tenantBranch && <span>· {m.tenantBranch}</span>}
                        <span>· {m.items.length} طرد</span>
                        <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                          · {formatIqd(sum || m.totalAmount)}
                        </span>
                      </div>

                      {m.warnings.length > 0 && (
                        <div className="text-[11px] font-semibold text-[#9A3412] bg-[#FFEDD5] rounded-lg px-2.5 py-1.5">
                          {m.warnings[0]}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#16A34A] hover:bg-green-700 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>
                  {saving
                    ? 'جاري الدمج والحفظ...'
                    : existingGroups.length > 0
                      ? 'إضافة الكشوفات ومتابعة الفرز'
                      : 'تأكيد الكشوفات وبدء الفرز'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
