import { useMemo, useRef, useState } from 'react';
import {
  Edit3,
  ListPlus,
  Plus,
  RefreshCw,
  ScanBarcode,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteResentById,
  findLatestManifestItemByWaybillGlobal,
  saveResentParcel,
  saveResentParcelsBatch,
} from '../../../data/repository/ParcelRepository';
import type { ResentParcel } from '../../../domain/model/Models';
import { matchesResentParcel } from '../../../domain/parser/ResentAndSearchHelper';
import {
  formatDateTimeAr,
  formatIqd,
  normalizeWaybillKey,
  splitBatchCodes,
} from '../../../domain/parser/TextCleanupHelper';
import { navigate } from '../../../lib/router';
import { useAllCloudData, useResentParcels } from '../../../lib/useFirestoreData';
import {
  ArabicSearchBar,
  ArabicTopBar,
  ConfirmDialog,
} from '../../components/CommonComponents';

export function ResentParcelsScreen() {
  const scannerInputRef = useRef<HTMLInputElement | null>(null);
  const [quickScan, setQuickScan] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResentParcel | null>(null);

  // Single add/edit modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [formWaybill, setFormWaybill] = useState('');
  const [formSeller, setFormSeller] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formOrigin, setFormOrigin] = useState('');
  const [formNote, setFormNote] = useState('');

  // Batch modal state
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchNote, setBatchNote] = useState('');

  const parcels = useResentParcels();
  const cloud = useAllCloudData();
  const linkedMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const it of cloud.items) {
      if (!it.manifestNumber) continue;
      const key = normalizeWaybillKey(it.waybillNumber);
      if (!key) continue;
      const existing = map.get(key) ?? [];
      if (!existing.includes(it.manifestNumber)) {
        existing.push(it.manifestNumber);
        map.set(key, existing);
      }
    }
    return map;
  }, [cloud.items]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2800);
  };

  const filteredParcels = useMemo(
    () =>
      parcels.filter((p) => {
        const linked = linkedMap.get(normalizeWaybillKey(p.waybillNumber)) ?? [];
        return matchesResentParcel(p, linked, searchQuery);
      }),
    [parcels, linkedMap, searchQuery]
  );

  const handleQuickAdd = async (raw: string) => {
    const codes = splitBatchCodes(raw);
    if (codes.length === 0) return;
    setQuickScan('');
    if (codes.length > 1) {
      const { added, updated } = await saveResentParcelsBatch(codes, '');
      showToast(`تمت إضافة ${added} وتحديث ${updated} طرد في سجل المعاد إرساله.`);
    } else {
      const latest = await findLatestManifestItemByWaybillGlobal(codes[0]);
      await saveResentParcel({
        waybillNumber: codes[0],
        seller: latest?.seller || '',
        receiverPhone: latest?.receiverPhone || '',
        address: latest?.address || '',
        waybillAmount: latest?.waybillAmount || '',
        originManifestNumber: latest?.manifestNumber || '',
        reasonOrNote: '',
      });
      showToast(
        latest
          ? `تم تسجيل الوصل ${codes[0]} (${latest.seller || 'بيانات تلقائية'}).`
          : `تم تسجيل الوصل ${codes[0]} في المعاد إرساله.`
      );
    }
    requestAnimationFrame(() => scannerInputRef.current?.focus());
  };

  const openNewSingle = () => {
    setFormWaybill('');
    setFormSeller('');
    setFormPhone('');
    setFormAddress('');
    setFormAmount('');
    setFormOrigin('');
    setFormNote('');
    setEditModalOpen(true);
  };

  const openEditSingle = (p: ResentParcel) => {
    setFormWaybill(p.waybillNumber);
    setFormSeller(p.seller);
    setFormPhone(p.receiverPhone);
    setFormAddress(p.address);
    setFormAmount(p.waybillAmount);
    setFormOrigin(p.originManifestNumber);
    setFormNote(p.reasonOrNote);
    setEditModalOpen(true);
  };

  const handleAutoLookup = async () => {
    if (!formWaybill.trim()) return;
    const latest = await findLatestManifestItemByWaybillGlobal(formWaybill);
    if (latest) {
      setFormSeller((v) => v || latest.seller);
      setFormPhone((v) => v || latest.receiverPhone);
      setFormAddress((v) => v || latest.address);
      setFormAmount((v) => v || latest.waybillAmount);
      setFormOrigin((v) => v || latest.manifestNumber);
      showToast('تم ملء البيانات تلقائياً من آخر كشف.');
    } else {
      showToast('لم يُعثر على هذا الوصل في الكشوفات السابقة.');
    }
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formWaybill.trim()) return;
    await saveResentParcel({
      waybillNumber: formWaybill,
      seller: formSeller,
      receiverPhone: formPhone,
      address: formAddress,
      waybillAmount: formAmount,
      originManifestNumber: formOrigin,
      reasonOrNote: formNote,
    });
    setEditModalOpen(false);
    showToast('تم حفظ الطرد في قسم إعادة الإرسال.');
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const codes = splitBatchCodes(batchText);
    if (codes.length === 0) return;
    const { added, updated } = await saveResentParcelsBatch(codes, batchNote);
    setBatchModalOpen(false);
    setBatchText('');
    setBatchNote('');
    showToast(`تمت إضافة ${added} وتحديث ${updated} طرد بنجاح.`);
  };

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title="البريد المعاد إرساله"
        subtitle={`سجل مستقل مشترك بين جميع الكشوفات (${parcels.length} طرد)`}
        onBack={() => navigate({ name: 'home' })}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {toastMsg && (
          <div className="rounded-xl bg-[#0284C7] text-white px-4 py-2.5 text-sm font-semibold text-center">
            {toastMsg}
          </div>
        )}

        {/* Rule Explanation Banner */}
        <div className="rounded-2xl border border-[#7DD3FC] dark:border-sky-800 bg-[#E0F2FE]/70 dark:bg-sky-950/40 p-4 flex items-start gap-3">
          <RefreshCw className="w-5 h-5 text-[#0284C7] shrink-0 mt-0.5" />
          <p className="text-xs sm:text-sm text-[#075985] dark:text-sky-200 leading-relaxed">
            <strong>القاعدة المعتمدة:</strong> أي باركود يُسجّل هنا يُميّز تلقائياً في كل الكشوفات
            كـ <strong>«معاد إرساله 🔄 (ليس من النواقص)»</strong> ويُستثنى من عدّ ومبالغ النواقص في
            لوحة النتائج وتقارير PDF وCSV وواتساب.
          </p>
        </div>

        {/* Quick Barcode Scanner Input */}
        <div className="rounded-2xl border-2 border-[#0284C7] bg-white dark:bg-[#131D2A] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#075985] dark:text-sky-300">
            <ScanBarcode className="w-5 h-5" />
            <span>إدخال سريع بقارئ الباركود (كاشير)</span>
          </div>
          <div className="flex gap-2">
            <input
              ref={scannerInputRef}
              type="text"
              dir="ltr"
              value={quickScan}
              onChange={(e) => {
                const v = e.target.value;
                if (/[\r\n\t]/.test(v)) void handleQuickAdd(v);
                else setQuickScan(v);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'NumpadEnter' || e.key === 'Tab') {
                  e.preventDefault();
                  void handleQuickAdd(quickScan);
                }
              }}
              placeholder="امسح الباركود ليُضاف فوراً وتُملأ بياناته تلقائياً..."
              className="flex-1 h-12 px-3.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] font-mono text-base font-bold text-right focus:outline-none focus:border-[#0284C7]"
            />
            <button
              type="button"
              onClick={() => void handleQuickAdd(quickScan)}
              className="h-12 px-5 rounded-xl bg-[#0284C7] hover:bg-sky-700 text-white text-sm font-bold cursor-pointer shrink-0"
            >
              إضافة
            </button>
          </div>
        </div>

        {/* Action Buttons + Search */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={openNewSingle}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مفردة / تعديل</span>
            </button>
            <button
              type="button"
              onClick={() => setBatchModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#0284C7] text-[#075985] dark:text-sky-300 bg-white dark:bg-[#131D2A] text-sm font-bold cursor-pointer"
            >
              <ListPlus className="w-4 h-4" />
              <span>إضافة دفعة (لصق قائمة باركودات)</span>
            </button>
          </div>
        </div>

        <ArabicSearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="ابحث داخل سجل المعاد إرساله..."
        />

        {/* Records List */}
        {filteredParcels.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-12 text-center text-sm text-[#64748B]">
            {parcels.length === 0
              ? 'لا توجد طرود مسجلة في قسم إعادة الإرسال حتى الآن.'
              : 'لا توجد نتائج مطابقة للبحث.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredParcels.map((p) => {
              const linked = Array.from(
                new Set([
                  ...(linkedMap.get(normalizeWaybillKey(p.waybillNumber)) ?? []),
                  ...(p.originManifestNumber ? [p.originManifestNumber] : []),
                ])
              );
              return (
                <article
                  key={p.id}
                  className="rounded-2xl border border-[#7DD3FC] dark:border-sky-800 bg-white dark:bg-[#131D2A] p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-extrabold text-base ltr-isolate text-[#0F172A] dark:text-[#F1F5F9]">
                        {p.waybillNumber}
                      </span>
                      <div className="text-sm font-extrabold text-[#0F3B66] dark:text-[#93C5FD] mt-0.5 truncate">
                        {p.seller || 'متجر غير محدد'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditSingle(p)}
                        aria-label="تعديل"
                        className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(p)}
                        aria-label="حذف"
                        className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] dark:text-[#94A3B8]">
                    {p.receiverPhone && <span className="ltr-isolate font-semibold">{p.receiverPhone}</span>}
                    {p.address && <span>· {p.address}</span>}
                    {p.waybillAmount && (
                      <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                        · {formatIqd(p.waybillAmount)}
                      </span>
                    )}
                  </div>

                  {linked.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {linked.map((mn) => (
                        <span
                          key={mn}
                          className="px-2 py-0.5 rounded-md bg-[#E0F2FE] dark:bg-sky-950 text-[#075985] dark:text-sky-300 text-[10px] font-bold tabular-nums"
                        >
                          كشف #{mn}
                        </span>
                      ))}
                    </div>
                  )}

                  {p.reasonOrNote && (
                    <div className="rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A] px-2.5 py-1.5 text-xs text-[#334155] dark:text-[#CBD5E1]">
                      {p.reasonOrNote}
                    </div>
                  )}

                  <div className="text-[11px] text-[#64748B] tabular-nums">
                    تاريخ التسجيل: {formatDateTimeAr(p.resentAt)}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Single Add/Edit Modal */}
      {editModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setEditModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveSingle}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">إضافة / تعديل طرد معاد إرساله</h3>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg hover:bg-[#F1F5F9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">رقم الوصل / الباركود *</label>
                <div className="flex gap-2">
                  <input
                    required
                    dir="ltr"
                    type="text"
                    value={formWaybill}
                    onChange={(e) => setFormWaybill(e.target.value)}
                    placeholder="مثال: 102894"
                    className="flex-1 h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] font-mono text-right"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAutoLookup()}
                    className="px-3 h-10 rounded-lg bg-[#E0F2FE] text-[#075985] text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    جلب البيانات
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">المتجر / البائع</label>
                <input
                  type="text"
                  value={formSeller}
                  onChange={(e) => setFormSeller(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">هاتف المستلم</label>
                <input
                  type="text"
                  dir="ltr"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm text-right"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">المبلغ</label>
                <input
                  type="text"
                  value={formAmount}
                  onChange={(e) => setFormAmount(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">رقم الكشف الأصلي</label>
                <input
                  type="text"
                  dir="ltr"
                  value={formOrigin}
                  onChange={(e) => setFormOrigin(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm text-right"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">العنوان</label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold mb-1">السبب أو الملاحظة</label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="مثال: أُعيد شحنه للزبون بطلب المتجر"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-sm font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-[#0284C7] text-white text-sm font-bold cursor-pointer"
              >
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Batch Paste Modal */}
      {batchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setBatchModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveBatch}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">إضافة دفعة باركودات معاد إرسالها</h3>
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg hover:bg-[#F1F5F9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
              ألصق أرقام الوصولات مفصولة بأسطر جديدة أو مسافات أو فواصل — ستُجلب بياناتها تلقائياً من الكشوفات المحفوظة.
            </p>
            <textarea
              rows={6}
              dir="ltr"
              required
              value={batchText}
              onChange={(e) => setBatchText(e.target.value)}
              placeholder={'102894\n102895\n102896'}
              className="w-full p-3 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] font-mono text-sm text-right"
            />
            <div>
              <label className="block text-xs font-bold mb-1">ملاحظة مشتركة (اختياري)</label>
              <input
                type="text"
                value={batchNote}
                onChange={(e) => setBatchNote(e.target.value)}
                placeholder="مثال: دفعة إعادة إرسال الثلاثاء"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-sm font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-[#0284C7] text-white text-sm font-bold cursor-pointer"
              >
                حفظ الدفعة
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="حذف من سجل إعادة الإرسال"
        message={`هل تريد حذف الوصل ${deleteTarget?.waybillNumber || ''} من قسم البريد المعاد إرساله؟`}
        confirmLabel="حذف"
        cancelLabel="إلغاء"
        destructive
        onConfirm={async () => {
          if (deleteTarget?.id !== undefined) {
            await deleteResentById(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
