import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { saveSingleManifestIntoSession } from '../../../data/repository/ParcelRepository';
import type { AppSettings, ManifestItem, ManifestParsedResult } from '../../../domain/model/Models';
import { parseManifestPdf } from '../../../domain/parser/ManifestParser';
import { cleanWaybillCode, formatIqd, parseAmountToLong } from '../../../domain/parser/TextCleanupHelper';
import { navigate } from '../../../lib/router';
import { ArabicTopBar } from '../../components/CommonComponents';

interface ManifestImportScreenProps {
  sessionId: string;
  settings: AppSettings;
}

type EditableRow = Omit<ManifestItem, 'id' | 'ownerId' | 'sessionId' | 'manifestGroupId'>;

export function ManifestImportScreen({ sessionId, settings }: ManifestImportScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [parsed, setParsed] = useState<ManifestParsedResult | null>(null);
  const [sessionName, setSessionName] = useState('');
  const [saving, setSaving] = useState(false);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setErrorMsg('يرجى اختيار ملف بصيغة PDF فقط.');
      return;
    }
    setErrorMsg('');
    setParsing(true);
    setProgressMsg('جاري قراءة وتحليل ملف الكشف...');
    try {
      const result = await parseManifestPdf(file, settings, setProgressMsg);
      setParsed(result);
      setSessionName(
        result.manifestNumber
          ? `كشف #${result.manifestNumber}`
          : file.name.replace(/\.pdf$/i, '')
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `تعذر تحليل ملف PDF: ${err.message}`
          : 'تعذر تحليل ملف PDF. تأكد من سلامة الملف.'
      );
    } finally {
      setParsing(false);
    }
  };

  const updateRow = (idx: number, patch: Partial<EditableRow>) => {
    setParsed((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
      return { ...prev, items };
    });
  };

  const deleteRow = (idx: number) => {
    setParsed((prev) => {
      if (!prev) return prev;
      const items = prev.items
        .filter((_, i) => i !== idx)
        .map((it, i) => ({ ...it, rowIndex: i + 1 }));
      return { ...prev, items };
    });
  };

  const addManualRow = () => {
    setParsed((prev) => {
      const base: ManifestParsedResult = prev ?? {
        fileName: 'إدخال يدوي',
        manifestNumber: '',
        date: new Date().toISOString().slice(0, 10).replace(/-/g, '/'),
        tenantBranch: '',
        accountant: '',
        expectedOrdersCount: 0,
        totalAmount: '',
        items: [],
        duplicateWaybills: [],
        usedOcrFallback: false,
        warnings: [],
      };
      const newRow: EditableRow = {
        manifestNumber: base.manifestNumber,
        rowIndex: base.items.length + 1,
        waybillNumber: '',
        date: base.date,
        seller: '',
        receiverPhone: '',
        address: '',
        waybillAmount: '',
        receivedAmount: '0',
        deliveryFee: '0',
        statusNote: '',
        quantity: 1,
        isVerified: false,
        verifiedAt: null,
        verificationSource: null,
        userNote: null,
      };
      return { ...base, items: [...base.items, newRow] };
    });
  };

  const handleConfirmSave = async () => {
    if (!parsed) return;
    const validItems = parsed.items.filter((it) => cleanWaybillCode(it.waybillNumber).length > 0);
    if (validItems.length === 0) {
      setErrorMsg('لا يمكن حفظ كشف فارغ. يرجى إضافة وصل واحد على الأقل.');
      return;
    }
    setSaving(true);
    try {
      await saveSingleManifestIntoSession(
        sessionId,
        { ...parsed, items: validItems },
        sessionName.trim() || undefined
      );
      navigate({ name: 'dashboard', sessionId });
    } catch {
      setErrorMsg('حدث خطأ أثناء حفظ الكشف في قاعدة البيانات.');
      setSaving(false);
    }
  };

  const computedTotal = parsed
    ? parsed.items.reduce((acc, it) => acc + parseAmountToLong(it.waybillAmount), 0)
    : 0;

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title="استيراد ومراجعة كشف PDF"
        subtitle="ارفع ملف كشف الرواجع ثم راجع البيانات قبل بدء التدقيق"
        onBack={() => navigate({ name: 'home' })}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {!parsed && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
            className={`rounded-2xl border-2 border-dashed p-10 sm:p-14 text-center transition-colors ${
              isDragging
                ? 'border-[#0F3B66] bg-[#D6E4F0]/40 dark:bg-[#1E3A5F]/40'
                : 'border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A]'
            }`}
          >
            {parsing ? (
              <div className="space-y-3">
                <Loader2 className="w-10 h-10 mx-auto text-[#0F3B66] dark:text-[#93C5FD] animate-spin" />
                <p className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  {progressMsg || 'جاري قراءة وتحليل ملف الكشف...'}
                </p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  يتم تحليل الإحداثيات والترويسة ومنع خلط اسم المتجر بالعنوان
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-[#D6E4F0] dark:bg-[#1E3A5F] text-[#0F3B66] dark:text-[#93C5FD] flex items-center justify-center">
                  <FileUp className="w-7 h-7" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                    اسحب وأفلت ملف كشف الرواجع (PDF) هنا
                  </h2>
                  <p className="text-sm text-[#475569] dark:text-[#94A3B8] mt-1">
                    يدعم ملفات PDF النصية والمصوّرة (مع قراءة OCR احتياطية تلقائياً)
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-6 py-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-bold cursor-pointer"
                  >
                    اختيار ملف PDF من الجهاز
                  </button>
                  <button
                    type="button"
                    onClick={addManualRow}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إدخال وصل يدوياً</span>
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFile(file);
                    e.target.value = '';
                  }}
                />
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B] px-4 py-3 text-sm font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {parsed && (
          <div className="space-y-5">
            {/* Automatic Warnings */}
            {(parsed.expectedOrdersCount !== parsed.items.length ||
              parsed.duplicateWaybills.length > 0 ||
              parsed.usedOcrFallback) && (
              <div className="space-y-2">
                {parsed.expectedOrdersCount > 0 &&
                  parsed.expectedOrdersCount !== parsed.items.length && (
                    <div className="rounded-xl border border-[#FDBA74] bg-[#FFEDD5] text-[#9A3412] px-4 py-3 text-sm font-semibold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        تنبيه اختلاف العدد: تم استخراج {parsed.items.length} طلب بينما المتوقع في الترويسة{' '}
                        {parsed.expectedOrdersCount}. يرجى المراجعة قبل التأكيد.
                      </span>
                    </div>
                  )}
                {parsed.duplicateWaybills.length > 0 && (
                  <div className="rounded-xl border border-[#FDBA74] bg-[#FFEDD5] text-[#9A3412] px-4 py-3 text-sm font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      توجد وصولات مكررة داخل الكشف نفسه:{' '}
                      <span className="ltr-isolate font-mono">
                        {parsed.duplicateWaybills.join(', ')}
                      </span>
                    </span>
                  </div>
                )}
                {parsed.usedOcrFallback && (
                  <div className="rounded-xl border border-[#7DD3FC] bg-[#E0F2FE] text-[#075985] px-4 py-2.5 text-xs font-semibold">
                    تم استخدام القراءة النصية OCR لأن ملف PDF يحتوي على صفحات مصوّرة. يُرجى تدقيق الأرقام بدقة.
                  </div>
                )}
              </div>
            )}

            {/* Header Metadata Editor */}
            <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  بيانات ترويسة الكشف ({parsed.fileName})
                </h2>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] hover:underline cursor-pointer"
                >
                  استبدال الملف بآخر
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFile(file);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    اسم الجلسة
                  </label>
                  <input
                    type="text"
                    value={sessionName}
                    onChange={(e) => setSessionName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    رقم الكشف (#)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={parsed.manifestNumber}
                    onChange={(e) => setParsed({ ...parsed, manifestNumber: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm text-right"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    تاريخ الكشف
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={parsed.date}
                    onChange={(e) => setParsed({ ...parsed, date: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm text-right"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    المستأجر / الفرع
                  </label>
                  <input
                    type="text"
                    value={parsed.tenantBranch}
                    onChange={(e) => setParsed({ ...parsed, tenantBranch: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    المحاسب
                  </label>
                  <input
                    type="text"
                    value={parsed.accountant}
                    onChange={(e) => setParsed({ ...parsed, accountant: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    عدد الطلبات المتوقع / المستخرج
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      value={parsed.expectedOrdersCount}
                      onChange={(e) =>
                        setParsed({
                          ...parsed,
                          expectedOrdersCount: parseInt(e.target.value, 10) || 0,
                        })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm tabular-nums"
                    />
                    <span className="text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] whitespace-nowrap tabular-nums">
                      فعلي: {parsed.items.length}
                    </span>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                    المبلغ الإجمالي (مجموع الصفوف: {formatIqd(computedTotal)})
                  </label>
                  <input
                    type="text"
                    value={parsed.totalAmount}
                    onChange={(e) => setParsed({ ...parsed, totalAmount: e.target.value })}
                    placeholder={formatIqd(computedTotal)}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Editable Review Table */}
            <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-[#CBD5E1] dark:border-[#334155] flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                  جدول مراجعة الوصولات ({parsed.items.length} وصل)
                </h3>
                <button
                  type="button"
                  onClick={addManualRow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] hover:brightness-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>إضافة وصل يدوياً للكشف</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-xs sm:text-sm text-right">
                  <thead className="bg-[#F1F5F9] dark:bg-[#1E293B] text-[#475569] dark:text-[#94A3B8]">
                    <tr>
                      <th className="p-2.5 w-10">ت</th>
                      <th className="p-2.5 w-32">رقم الوصل</th>
                      <th className="p-2.5 w-44">المتجر / البائع</th>
                      <th className="p-2.5 w-36">هاتف المستلم</th>
                      <th className="p-2.5">العنوان</th>
                      <th className="p-2.5 w-28">مبلغ الوصل</th>
                      <th className="p-2.5 w-32">الحالة / الملاحظة</th>
                      <th className="p-2.5 w-16">الكمية</th>
                      <th className="p-2.5 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
                    {parsed.items.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40">
                        <td className="p-2 text-center font-semibold text-[#64748B] tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            dir="ltr"
                            value={row.waybillNumber}
                            onChange={(e) => updateRow(idx, { waybillNumber: e.target.value })}
                            className="w-full px-2 py-1.5 rounded border border-transparent hover:border-[#CBD5E1] focus:border-[#0F3B66] bg-transparent focus:bg-white dark:focus:bg-[#0B111A] font-mono font-bold text-right"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.seller}
                            onChange={(e) => updateRow(idx, { seller: e.target.value })}
                            placeholder="اسم المتجر"
                            className="w-full px-2 py-1.5 rounded border border-transparent hover:border-[#CBD5E1] focus:border-[#0F3B66] bg-transparent focus:bg-white dark:focus:bg-[#0B111A] font-semibold"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            dir="ltr"
                            value={row.receiverPhone}
                            onChange={(e) => updateRow(idx, { receiverPhone: e.target.value })}
                            placeholder="07xx xxx xxxx"
                            className="w-full px-2 py-1.5 rounded border border-transparent hover:border-[#CBD5E1] focus:border-[#0F3B66] bg-transparent focus:bg-white dark:focus:bg-[#0B111A] text-right tabular-nums"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.address}
                            onChange={(e) => updateRow(idx, { address: e.target.value })}
                            className="w-full px-2 py-1.5 rounded border border-transparent hover:border-[#CBD5E1] focus:border-[#0F3B66] bg-transparent focus:bg-white dark:focus:bg-[#0B111A]"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.waybillAmount}
                            onChange={(e) => updateRow(idx, { waybillAmount: e.target.value })}
                            className="w-full px-2 py-1.5 rounded border border-transparent hover:border-[#CBD5E1] focus:border-[#0F3B66] bg-transparent focus:bg-white dark:focus:bg-[#0B111A] tabular-nums"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={row.statusNote}
                            onChange={(e) => updateRow(idx, { statusNote: e.target.value })}
                            className="w-full px-2 py-1.5 rounded border border-transparent hover:border-[#CBD5E1] focus:border-[#0F3B66] bg-transparent focus:bg-white dark:focus:bg-[#0B111A]"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={1}
                            value={row.quantity}
                            onChange={(e) =>
                              updateRow(idx, { quantity: parseInt(e.target.value, 10) || 1 })
                            }
                            className="w-full px-2 py-1.5 rounded border border-transparent hover:border-[#CBD5E1] focus:border-[#0F3B66] bg-transparent focus:bg-white dark:focus:bg-[#0B111A] text-center tabular-nums"
                          />
                        </td>
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => deleteRow(idx)}
                            aria-label="حذف الصف"
                            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-red-950/60 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Confirm CTA */}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate({ name: 'home' })}
                className="px-5 py-3 rounded-xl border border-[#CBD5E1] dark:border-[#334155] text-sm font-semibold text-[#475569] dark:text-[#CBD5E1] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmSave}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#16A34A] hover:bg-green-700 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>{saving ? 'جاري الحفظ...' : 'تأكيد الكشف وبدء التدقيق'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
