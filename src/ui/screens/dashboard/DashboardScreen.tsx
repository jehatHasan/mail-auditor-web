import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  CheckCircle2,
  Download,
  FileDown,
  FolderPlus,
  Images,
  MessageCircle,
  RefreshCw,
  ScanBarcode,
  StickyNote,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import {
  computeGroupStats,
  computeSessionStats,
  deleteResentByWaybill,
  saveResentParcel,
  toggleManifestItemVerified,
  updateManifestItemNote,
} from '../../../data/repository/ParcelRepository';
import { VerificationStatus } from '../../../domain/model/Enums';
import type { ManifestItem, ScanRecord } from '../../../domain/model/Models';
import { printArabicPdfReport } from '../../../domain/export/ReportExporter';
import {
  buildResentMap,
  findResentMatch,
  isItemResent,
  matchesExtraScan,
  matchesManifestItem,
} from '../../../domain/parser/ResentAndSearchHelper';
import {
  formatDateTimeAr,
  formatIqd,
  normalizeWaybillKey,
} from '../../../domain/parser/TextCleanupHelper';
import {
  downloadDataUrl,
  downloadSessionPhotosAsZip,
} from '../../../domain/scanner/ScanPhotoStorage';
import { navigate } from '../../../lib/router';
import {
  ArabicSearchBar,
  ArabicTopBar,
  manifestGroupColor,
  StatCardsOverview,
} from '../../components/CommonComponents';
import { WhatsAppReportCard } from '../../components/WhatsAppReportCard';

interface DashboardScreenProps {
  sessionId: number;
}

type DashboardTab = 'all' | 'verified' | 'missing' | 'resent' | 'extras' | 'unreadable';

export function DashboardScreen({ sessionId }: DashboardScreenProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [detailItem, setDetailItem] = useState<ManifestItem | null>(null);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteEditing, setNoteEditing] = useState(false);
  const [resentDialogItem, setResentDialogItem] = useState<ManifestItem | null>(null);
  const [resentReasonDraft, setResentReasonDraft] = useState('');
  const [whatsAppModalOpen, setWhatsAppModalOpen] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const session = useLiveQuery(() => db.sessions.get(sessionId), [sessionId]);
  const groups =
    useLiveQuery(
      () => db.manifest_groups.where('sessionId').equals(sessionId).sortBy('sortOrder'),
      [sessionId]
    ) ?? [];
  const allItems =
    useLiveQuery(
      () => db.manifest_items.where('sessionId').equals(sessionId).sortBy('rowIndex'),
      [sessionId]
    ) ?? [];
  const allScans =
    useLiveQuery(
      () =>
        db.scan_records
          .where('sessionId')
          .equals(sessionId)
          .reverse()
          .sortBy('timestamp'),
      [sessionId]
    ) ?? [];
  const resentParcels = useLiveQuery(() => db.resent_parcels.toArray(), []) ?? [];

  const resentMap = useMemo(() => buildResentMap(resentParcels), [resentParcels]);

  const selectedGroup = useMemo(
    () => (selectedGroupId ? groups.find((g) => g.id === selectedGroupId) ?? null : null),
    [selectedGroupId, groups]
  );

  const scopedItems = useMemo(
    () =>
      selectedGroupId
        ? allItems.filter((it) => it.manifestGroupId === selectedGroupId)
        : allItems,
    [allItems, selectedGroupId]
  );

  const scopedScans = useMemo(
    () =>
      selectedGroupId
        ? allScans.filter((s) => !s.manifestGroupId || s.manifestGroupId === selectedGroupId)
        : allScans,
    [allScans, selectedGroupId]
  );

  const stats = useMemo(
    () => computeSessionStats(session, scopedItems, scopedScans, resentMap),
    [session, scopedItems, scopedScans, resentMap]
  );

  const groupStats = useMemo(
    () =>
      groups.map((g) =>
        computeGroupStats(
          g,
          allItems.filter((it) => it.manifestGroupId === g.id),
          resentMap
        )
      ),
    [groups, allItems, resentMap]
  );

  const photoByWaybillKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of allScans) {
      if (s.imageUri && s.matchedWaybill) {
        const key = `${s.manifestGroupId}:${normalizeWaybillKey(s.matchedWaybill)}`;
        if (!m.has(key)) m.set(key, s.imageUri);
      }
    }
    return m;
  }, [allScans]);

  const totalPhotosCount = useMemo(
    () => allScans.filter((s) => Boolean(s.imageUri)).length,
    [allScans]
  );

  const extraScans = useMemo(
    () =>
      scopedScans.filter(
        (s) => s.status === VerificationStatus.EXTRA && matchesExtraScan(s, searchQuery)
      ),
    [scopedScans, searchQuery]
  );

  const unreadableScans = useMemo(
    () =>
      scopedScans.filter(
        (s) => s.status === VerificationStatus.UNREADABLE && matchesExtraScan(s, searchQuery)
      ),
    [scopedScans, searchQuery]
  );

  const filteredItems = useMemo(() => {
    return scopedItems.filter((it) => {
      if (!matchesManifestItem(it, searchQuery)) return false;
      if (activeTab === 'verified') return it.isVerified;
      if (activeTab === 'resent') return isItemResent(it, resentMap);
      if (activeTab === 'missing') return !it.isVerified && !isItemResent(it, resentMap);
      if (activeTab === 'extras' || activeTab === 'unreadable') return false;
      return true;
    });
  }, [scopedItems, searchQuery, activeTab, resentMap]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2600);
  };

  const handleOpenDetail = (item: ManifestItem) => {
    setDetailItem(item);
    setNoteDraft(item.userNote || '');
    setNoteEditing(false);
    setPhotoZoom(1);
  };

  const handleToggleVerified = async (item: ManifestItem) => {
    const next = !item.isVerified;
    await toggleManifestItemVerified(item, next);
    setDetailItem((curr) =>
      curr && curr.id === item.id ? { ...curr, isVerified: next } : curr
    );
    showToast(next ? 'تم تحديد الطرد كـ مستلم.' : 'تم إرجاع الطرد إلى النواقص.');
  };

  const handleSaveNote = async () => {
    if (!detailItem?.id) return;
    await updateManifestItemNote(detailItem.id, noteDraft.trim() || null);
    setDetailItem({ ...detailItem, userNote: noteDraft.trim() || null });
    setNoteEditing(false);
    showToast('تم حفظ الملاحظة.');
  };

  const handleConfirmResent = async () => {
    if (!resentDialogItem) return;
    await saveResentParcel({
      waybillNumber: resentDialogItem.waybillNumber,
      seller: resentDialogItem.seller,
      receiverPhone: resentDialogItem.receiverPhone,
      address: resentDialogItem.address,
      waybillAmount: resentDialogItem.waybillAmount,
      originManifestNumber: resentDialogItem.manifestNumber,
      reasonOrNote: resentReasonDraft.trim(),
    });
    setResentDialogItem(null);
    setResentReasonDraft('');
    showToast('تم تسجيل الطرد في قسم إعادة الإرسال (مستثنى من النواقص).');
  };

  const handleRemoveResent = async (waybill: string) => {
    await deleteResentByWaybill(waybill);
    showToast('تم إلغاء حالة إعادة الإرسال.');
  };

  const handleSavePhotosZip = async () => {
    setZipBusy(true);
    try {
      const count = await downloadSessionPhotosAsZip(
        session?.name || `session_${sessionId}`,
        allScans
      );
      showToast(count > 0 ? `تم تحميل ${count} صورة.` : 'لا توجد صور محفوظة.');
    } finally {
      setZipBusy(false);
    }
  };

  const getItemPhoto = (item: ManifestItem): string | null => {
    return (
      photoByWaybillKey.get(
        `${item.manifestGroupId}:${normalizeWaybillKey(item.waybillNumber)}`
      ) ?? null
    );
  };

  const detailResent = detailItem
    ? findResentMatch(detailItem.waybillNumber, resentMap)
    : null;
  const detailPhoto = detailItem ? getItemPhoto(detailItem) : null;

  const tabs: Array<{ key: DashboardTab; label: string; count: number }> = [
    { key: 'all', label: 'الكل', count: stats.totalManifestItems + stats.extrasCount },
    { key: 'verified', label: 'موجود', count: stats.verifiedCount },
    { key: 'missing', label: 'النواقص', count: stats.missingCount },
    { key: 'resent', label: 'معاد إرساله', count: stats.resentCount },
    { key: 'extras', label: 'ليس بالقائمة', count: stats.extrasCount },
    { key: 'unreadable', label: 'غير مقروء', count: stats.unreadableCount },
  ];

  if (!session) {
    return (
      <div className="min-h-full">
        <ArabicTopBar title="لوحة النتائج والتدقيق" onBack={() => navigate({ name: 'home' })} />
        <div className="p-12 text-center text-sm text-[#64748B]">جاري تحميل بيانات الجلسة...</div>
      </div>
    );
  }

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title={session.name || 'لوحة النتائج والتدقيق'}
        subtitle={
          session.manifestNumber
            ? `كشف #${session.manifestNumber}${session.tenantBranch ? ` · ${session.tenantBranch}` : ''}`
            : session.tenantBranch || undefined
        }
        onBack={() => navigate({ name: 'home' })}
        actions={
          <>
            <button
              type="button"
              onClick={() => setWhatsAppModalOpen(true)}
              title="تقرير النواقص عبر واتساب"
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#16A34A] hover:bg-green-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="hidden sm:inline">واتساب</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: 'import-mixed', sessionId })}
              title="إضافة كشف PDF آخر"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-[#0F3B66] dark:text-[#93C5FD] cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: 'export', sessionId })}
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              <span className="hidden sm:inline">PDF والتقرير</span>
            </button>
          </>
        }
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {toastMsg && (
          <div className="rounded-xl bg-[#0F3B66] text-white px-4 py-2.5 text-sm font-semibold text-center">
            {toastMsg}
          </div>
        )}

        {/* Quick Scanning Toolbar (Batch + Cashier beside Camera) */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate({ name: 'scanner', sessionId })}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-bold cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4" />
            <span>مسح مباشر بالكاميرا</span>
          </button>

          <button
            type="button"
            onClick={() => navigate({ name: 'cashier', sessionId })}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E0F2FE] dark:bg-sky-950 border border-[#0284C7] text-[#075985] dark:text-sky-200 hover:brightness-95 text-sm font-bold cursor-pointer whitespace-nowrap"
          >
            <ScanBarcode className="w-4 h-4" />
            <span>قارئ الباركود السريع (كاشير)</span>
          </button>

          <button
            type="button"
            onClick={() => navigate({ name: 'batch', sessionId })}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#0F3B66] text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            <Images className="w-4 h-4" />
            <span>رفع صور دفعة واحدة</span>
          </button>
        </div>

        {/* Stat Cards Overview */}
        <StatCardsOverview
          stats={stats}
          activeTab={activeTab}
          onSelectTab={(tab) => setActiveTab(tab)}
        />

        {/* Financial Accounting Summary */}
        <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              ملخص المحاسبة المالي
              {selectedGroup && (
                <span className="mr-2 text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD]">
                  (كشف #{selectedGroup.manifestNumber || selectedGroup.id})
                </span>
              )}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B111A] border border-[#E2E8F0] dark:border-[#1E293B] p-3.5">
              <div className="text-xs text-[#475569] dark:text-[#94A3B8]">إجمالي المبلغ</div>
              <div className="mt-1 text-xl font-extrabold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                {formatIqd(stats.totalAmountValue)}
              </div>
            </div>
            <div className="rounded-xl bg-[#DCFCE7]/60 dark:bg-emerald-950/40 border border-[#86EFAC] dark:border-emerald-800 p-3.5">
              <div className="text-xs text-[#166534] dark:text-emerald-300">مبلغ الواصل</div>
              <div className="mt-1 text-xl font-extrabold text-[#166534] dark:text-emerald-200 tabular-nums">
                {formatIqd(stats.verifiedAmountValue)}
              </div>
            </div>
            <div className="rounded-xl bg-[#FEE2E2]/60 dark:bg-red-950/40 border border-[#FCA5A5] dark:border-red-800 p-3.5">
              <div className="text-xs text-[#991B1B] dark:text-red-300">
                مبلغ النواقص (بدون المعاد إرساله)
              </div>
              <div className="mt-1 text-xl font-extrabold text-[#991B1B] dark:text-red-200 tabular-nums">
                {formatIqd(stats.missingAmountValue)}
              </div>
            </div>
          </div>

          {stats.resentCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveTab('resent')}
              className="w-full rounded-xl bg-[#E0F2FE] dark:bg-sky-950/60 border border-[#7DD3FC] dark:border-sky-800 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-right cursor-pointer hover:brightness-95"
            >
              <span className="inline-flex items-center gap-2 text-xs sm:text-sm font-bold text-[#075985] dark:text-sky-200">
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>معاد إرساله (مستثنى من النواقص): {stats.resentCount} طرد</span>
              </span>
              <span className="text-sm font-extrabold text-[#075985] dark:text-sky-200 tabular-nums">
                {formatIqd(stats.resentAmountValue)}
              </span>
            </button>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                printArabicPdfReport({
                  session,
                  items: allItems,
                  scans: allScans,
                  resentParcels,
                  selectedGroup,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F3B66] text-white text-xs font-bold cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>استخراج PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setWhatsAppModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] text-white text-xs font-bold cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" />
              <span>تقرير واتساب</span>
            </button>
            <button
              type="button"
              onClick={() => navigate({ name: 'resent' })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#0284C7] text-[#075985] dark:text-sky-300 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>المعاد إرساله</span>
            </button>
            {totalPhotosCount > 0 && (
              <button
                type="button"
                disabled={zipBusy}
                onClick={handleSavePhotosZip}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#CBD5E1] dark:border-[#334155] text-xs font-semibold cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>
                  {zipBusy ? 'جاري التحميل...' : `حفظ صور الملصقات (${totalPhotosCount} صورة)`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Per-Manifest Group Accounting Section */}
        {groupStats.length > 1 && (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                فرز ومحاسبة كل كشف لوحده
              </h2>
              {selectedGroupId !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedGroupId(null)}
                  className="text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] hover:underline cursor-pointer"
                >
                  عرض الكل
                </button>
              )}
            </div>

            <div className="flex gap-3 overflow-x-auto pb-2">
              {groupStats.map((gs) => {
                const color = manifestGroupColor(gs.group.colorIndex);
                const isSelected = selectedGroupId === gs.group.id;
                return (
                  <div
                    key={gs.group.id}
                    className={`min-w-[260px] shrink-0 rounded-2xl border bg-white dark:bg-[#131D2A] overflow-hidden transition-all ${
                      isSelected
                        ? 'border-[#0F3B66] dark:border-[#93C5FD] ring-2 ring-[#0F3B66]/20'
                        : 'border-[#CBD5E1] dark:border-[#334155]'
                    }`}
                  >
                    <div className="h-1.5" style={{ backgroundColor: color }} />
                    <div className="p-3.5 space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedGroupId(isSelected ? null : (gs.group.id ?? null))
                        }
                        className="w-full text-right cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="px-2 py-0.5 rounded text-xs font-extrabold text-white tabular-nums"
                            style={{ backgroundColor: color }}
                          >
                            كشف #{gs.group.manifestNumber || gs.group.id}
                          </span>
                          <span className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                            {gs.verifiedCount} / {gs.totalManifestItems} طرد
                          </span>
                        </div>
                        {gs.group.tenantBranch && (
                          <div className="text-xs text-[#475569] dark:text-[#94A3B8] mt-1 truncate">
                            {gs.group.tenantBranch}
                          </div>
                        )}
                        <div className="mt-2 space-y-0.5 text-[11px] tabular-nums">
                          <div className="flex justify-between">
                            <span className="text-[#475569] dark:text-[#94A3B8]">الإجمالي:</span>
                            <span className="font-bold">{formatIqd(gs.totalAmountValue)}</span>
                          </div>
                          <div className="flex justify-between text-[#166534] dark:text-emerald-300">
                            <span>الواصل:</span>
                            <span className="font-bold">{formatIqd(gs.verifiedAmountValue)}</span>
                          </div>
                          <div className="flex justify-between text-[#991B1B] dark:text-red-300">
                            <span>النواقص ({gs.missingCount}):</span>
                            <span className="font-bold">{formatIqd(gs.missingAmountValue)}</span>
                          </div>
                          {gs.resentCount > 0 && (
                            <div className="flex justify-between text-[#0284C7]">
                              <span>معاد إرساله:</span>
                              <span className="font-bold">{gs.resentCount} طرد</span>
                            </div>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          printArabicPdfReport({
                            session,
                            items: allItems,
                            scans: allScans,
                            resentParcels,
                            selectedGroup: gs.group,
                          })
                        }
                        className="w-full py-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-[11px] font-bold text-[#0F3B66] dark:text-[#93C5FD] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                      >
                        PDF هذا الكشف
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Search & 6 Filter Tabs */}
        <div className="space-y-3">
          <ArabicSearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="ابحث داخل هذه الجلسة برقم الوصل، المتجر، الهاتف، العنوان أو الملاحظات..."
          />

          <div className="flex gap-2 overflow-x-auto pb-1">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    isActive
                      ? 'bg-[#0F3B66] text-white'
                      : 'bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1]'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Items / Extras / Unreadable Display */}
        {activeTab === 'extras' || activeTab === 'unreadable' ? (
          <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] overflow-hidden divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
            {(activeTab === 'extras' ? extraScans : unreadableScans).length === 0 ? (
              <div className="p-10 text-center text-sm text-[#64748B]">
                لا توجد سجلات في هذا القسم.
              </div>
            ) : (
              (activeTab === 'extras' ? extraScans : unreadableScans).map((s: ScanRecord) => (
                <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="font-mono font-bold text-sm ltr-isolate text-[#0F172A] dark:text-[#F1F5F9]">
                      {s.code}
                    </div>
                    <div className="text-xs text-[#64748B] tabular-nums">
                      {formatDateTimeAr(s.timestamp)}
                      {s.note ? ` · ${s.note}` : ''}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 ${
                      activeTab === 'extras'
                        ? 'bg-[#FEE2E2] text-[#991B1B]'
                        : 'bg-[#F1F5F9] text-[#475569]'
                    }`}
                  >
                    {activeTab === 'extras' ? 'ليس بالقائمة' : 'غير مقروء'}
                  </span>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredItems.length === 0 && (
              <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-10 text-center text-sm text-[#64748B]">
                لا توجد طرود مطابقة لعوامل التصفية الحالية.
              </div>
            )}

            {/* Desktop Table */}
            {filteredItems.length > 0 && (
              <div className="hidden lg:block rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] overflow-hidden">
                <table className="w-full text-sm text-right">
                  <thead className="bg-[#F1F5F9] dark:bg-[#1E293B] text-xs font-bold text-[#475569] dark:text-[#94A3B8]">
                    <tr>
                      <th className="p-3 w-12">ت</th>
                      <th className="p-3 w-36">رقم الوصل</th>
                      <th className="p-3">المتجر / البائع</th>
                      <th className="p-3 w-36">الهاتف</th>
                      <th className="p-3">العنوان</th>
                      <th className="p-3 w-28">المبلغ</th>
                      <th className="p-3 w-36">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
                    {filteredItems.map((item) => {
                      const rp = findResentMatch(item.waybillNumber, resentMap);
                      const resentFlag = isItemResent(item, resentMap);
                      const hasPhoto = Boolean(getItemPhoto(item));
                      const group = groups.find((g) => g.id === item.manifestGroupId);
                      return (
                        <tr
                          key={item.id}
                          onClick={() => handleOpenDetail(item)}
                          className={`cursor-pointer transition-colors hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50 ${
                            resentFlag ? 'bg-[#E0F2FE]/40 dark:bg-sky-950/30' : ''
                          }`}
                        >
                          <td className="p-3 text-xs text-[#64748B] tabular-nums">
                            {item.rowIndex}
                          </td>
                          <td className="p-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold ltr-isolate">
                                {item.waybillNumber}
                              </span>
                              {hasPhoto && (
                                <Camera className="w-3.5 h-3.5 text-[#0F3B66] dark:text-[#93C5FD]" />
                              )}
                            </div>
                            {groups.length > 1 && group && (
                              <span
                                className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold text-white"
                                style={{ backgroundColor: manifestGroupColor(group.colorIndex) }}
                              >
                                #{group.manifestNumber || group.id}
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-[#0F3B66] dark:text-[#93C5FD]">
                              {item.seller || 'غير محدد'}
                            </div>
                            {resentFlag && rp?.reasonOrNote && (
                              <div className="text-[11px] font-semibold text-[#0284C7]">
                                معاد إرساله: {rp.reasonOrNote}
                              </div>
                            )}
                          </td>
                          <td className="p-3 text-xs tabular-nums">
                            <span className="ltr-isolate">{item.receiverPhone || '—'}</span>
                          </td>
                          <td className="p-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
                            {item.address || '—'}
                          </td>
                          <td className="p-3 font-bold tabular-nums text-xs">
                            {item.waybillAmount ? formatIqd(item.waybillAmount) : '—'}
                          </td>
                          <td className="p-3">
                            {item.isVerified ? (
                              <span className="inline-flex px-2.5 py-1 rounded-lg bg-[#DCFCE7] text-[#166534] text-xs font-bold">
                                موجود ✅
                              </span>
                            ) : resentFlag ? (
                              <span className="inline-flex px-2.5 py-1 rounded-lg bg-[#E0F2FE] text-[#075985] text-xs font-bold">
                                معاد إرساله 🔄
                              </span>
                            ) : (
                              <span className="inline-flex px-2.5 py-1 rounded-lg bg-[#FEE2E2] text-[#991B1B] text-xs font-bold">
                                ناقص
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Mobile Cards */}
            <div className="lg:hidden space-y-2.5">
              {filteredItems.map((item) => {
                const rp = findResentMatch(item.waybillNumber, resentMap);
                const resentFlag = isItemResent(item, resentMap);
                const hasPhoto = Boolean(getItemPhoto(item));
                const group = groups.find((g) => g.id === item.manifestGroupId);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenDetail(item)}
                    className={`w-full text-right rounded-2xl border p-4 space-y-2 cursor-pointer transition-colors ${
                      resentFlag
                        ? 'border-[#7DD3FC] bg-[#E0F2FE]/50 dark:bg-sky-950/30'
                        : 'border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-extrabold text-sm ltr-isolate text-[#0F172A] dark:text-[#F1F5F9]">
                          {item.waybillNumber}
                        </span>
                        {groups.length > 1 && group && (
                          <span
                            className="px-2 py-0.5 rounded text-[10px] font-bold text-white"
                            style={{ backgroundColor: manifestGroupColor(group.colorIndex) }}
                          >
                            #{group.manifestNumber || group.id}
                          </span>
                        )}
                        {hasPhoto && <Camera className="w-3.5 h-3.5 text-[#0F3B66]" />}
                      </div>

                      {item.isVerified ? (
                        <span className="px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#166534] text-[11px] font-bold shrink-0">
                          موجود ✅
                        </span>
                      ) : resentFlag ? (
                        <span className="px-2 py-0.5 rounded-md bg-[#E0F2FE] text-[#075985] text-[11px] font-bold shrink-0">
                          معاد إرساله 🔄
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#991B1B] text-[11px] font-bold shrink-0">
                          ناقص
                        </span>
                      )}
                    </div>

                    {/* Seller FIRST */}
                    <div className="text-base font-extrabold text-[#0F3B66] dark:text-[#93C5FD]">
                      {item.seller || 'غير محدد'}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] dark:text-[#94A3B8]">
                      <div className="flex flex-wrap items-center gap-x-2">
                        {item.receiverPhone && (
                          <span className="ltr-isolate font-semibold">{item.receiverPhone}</span>
                        )}
                        {item.address && <span>· {item.address}</span>}
                      </div>
                      {item.waybillAmount && (
                        <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                          {formatIqd(item.waybillAmount)}
                        </span>
                      )}
                    </div>

                    {resentFlag && (
                      <div className="text-[11px] font-bold text-[#075985] dark:text-sky-300">
                        معاد إرساله — ليس من النواقص
                        {rp?.reasonOrNote ? ` · ${rp.reasonOrNote}` : ''}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Parcel Detail Modal */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
          onClick={() => setDetailItem(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#131D2A]/95 px-5 py-3.5 border-b border-[#CBD5E1] dark:border-[#334155] flex items-center justify-between">
              <div className="font-mono font-extrabold text-base ltr-isolate">
                #{detailItem.waybillNumber}
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="إغلاق"
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {detailResent && !detailItem.isVerified && (
                <div className="rounded-xl bg-[#E0F2FE] dark:bg-sky-950 border border-[#0284C7] p-3.5 text-sm text-[#075985] dark:text-sky-200 space-y-1">
                  <div className="font-extrabold flex items-center gap-2">
                    <RefreshCw className="w-4 h-4" />
                    <span>معاد إرساله — مستثنى من النواقص</span>
                  </div>
                  <div className="text-xs">
                    تاريخ التسجيل: {formatDateTimeAr(detailResent.resentAt)}
                    {detailResent.reasonOrNote ? ` · ${detailResent.reasonOrNote}` : ''}
                  </div>
                </div>
              )}

              {/* Prominent Seller Card */}
              <div className="rounded-xl bg-[#D6E4F0]/50 dark:bg-[#1E3A5F]/50 border border-[#CBD5E1] dark:border-[#334155] p-4">
                <div className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8]">
                  اسم المتجر / البائع
                </div>
                <div className="text-xl font-extrabold text-[#0F3B66] dark:text-[#93C5FD] mt-0.5">
                  {detailItem.seller || 'غير محدد'}
                </div>
              </div>

              {/* Verification Photo with Zoom 1x–4x */}
              {detailPhoto && (
                <div className="rounded-xl border border-[#CBD5E1] dark:border-[#334155] overflow-hidden">
                  <div className="px-3 py-2 bg-[#F1F5F9] dark:bg-[#1E293B] flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold">صورة الملصق الموثقة</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPhotoZoom((z) => Math.max(1, z - 0.5))}
                        className="p-1 rounded hover:bg-white dark:hover:bg-[#0B111A] cursor-pointer"
                        aria-label="تصغير"
                      >
                        <ZoomOut className="w-4 h-4" />
                      </button>
                      <span className="tabular-nums font-bold">{photoZoom.toFixed(1)}×</span>
                      <button
                        type="button"
                        onClick={() => setPhotoZoom((z) => Math.min(4, z + 0.5))}
                        className="p-1 rounded hover:bg-white dark:hover:bg-[#0B111A] cursor-pointer"
                        aria-label="تكبير"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadDataUrl(detailPhoto, `waybill_${detailItem.waybillNumber}.jpg`)
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0F3B66] text-white font-bold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> تحميل
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-auto bg-[#0B111A] flex items-center justify-center p-2">
                    <img
                      src={detailPhoto}
                      alt={`ملصق الطرد ${detailItem.waybillNumber}`}
                      style={{ transform: `scale(${photoZoom})`, transformOrigin: 'center' }}
                      className="max-h-64 rounded transition-transform"
                    />
                  </div>
                </div>
              )}

              {/* Details Table */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="text-[11px] text-[#64748B]">رقم الكشف</div>
                  <div className="font-bold tabular-nums">#{detailItem.manifestNumber || '—'}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="text-[11px] text-[#64748B]">حالة المطابقة</div>
                  <div className="font-bold">
                    {detailItem.isVerified
                      ? 'موجود في القائمة'
                      : detailResent
                        ? 'معاد إرساله (مستثنى)'
                        : 'ناقص'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="text-[11px] text-[#64748B]">التاريخ</div>
                  <div className="font-bold tabular-nums">{detailItem.date || '—'}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="text-[11px] text-[#64748B]">هاتف المستلم</div>
                  <div className="font-bold tabular-nums">
                    <span className="ltr-isolate">{detailItem.receiverPhone || '—'}</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="text-[11px] text-[#64748B]">مبلغ الوصل</div>
                  <div className="font-bold tabular-nums">
                    {detailItem.waybillAmount ? formatIqd(detailItem.waybillAmount) : '—'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="text-[11px] text-[#64748B]">العنوان</div>
                  <div className="font-bold">{detailItem.address || '—'}</div>
                </div>
                <div className="col-span-2 p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="text-[11px] text-[#64748B]">ملاحظة الكشف</div>
                  <div className="font-semibold">{detailItem.statusNote || '—'}</div>
                </div>
                <div className="col-span-2 p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B111A]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#64748B]">ملاحظة المستخدم</span>
                    {!noteEditing && (
                      <button
                        type="button"
                        onClick={() => setNoteEditing(true)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] cursor-pointer"
                      >
                        <StickyNote className="w-3.5 h-3.5" /> تعديل
                      </button>
                    )}
                  </div>
                  {noteEditing ? (
                    <div className="mt-2 flex gap-2">
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="أضف ملاحظة..."
                        className="flex-1 h-9 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleSaveNote}
                        className="px-3 h-9 rounded-lg bg-[#0F3B66] text-white text-xs font-bold cursor-pointer"
                      >
                        حفظ
                      </button>
                    </div>
                  ) : (
                    <div className="font-semibold mt-0.5">{detailItem.userNote || '—'}</div>
                  )}
                </div>
              </div>

              {/* Action buttons */}
              <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleVerified(detailItem)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold cursor-pointer ${
                    detailItem.isVerified
                      ? 'bg-[#FEE2E2] text-[#991B1B]'
                      : 'bg-[#16A34A] text-white'
                  }`}
                >
                  {detailItem.isVerified ? (
                    <>
                      <Undo2 className="w-4 h-4" />
                      <span>إرجاع إلى نواقص</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>تحديد كـ مستلم</span>
                    </>
                  )}
                </button>

                {detailResent ? (
                  <button
                    type="button"
                    onClick={() => void handleRemoveResent(detailItem.waybillNumber)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD5E1] text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    <span>إلغاء حالة إعادة الإرسال</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setResentDialogItem(detailItem);
                      setResentReasonDraft('');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0284C7] text-white text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>تحديد كـ معاد إرساله (استثناء من النواقص)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setDetailItem(null);
                    navigate({ name: 'resent' });
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#0284C7] text-[#075985] dark:text-sky-300 text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <span>فتح قسم البريد المعاد إرساله</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resent Reason Dialog */}
      {resentDialogItem && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setResentDialogItem(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              تسجيل الطرد في البريد المعاد إرساله
            </h3>
            <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
              الوصل:{' '}
              <span className="font-mono font-bold ltr-isolate text-[#0F172A] dark:text-white">
                {resentDialogItem.waybillNumber}
              </span>{' '}
              — {resentDialogItem.seller || 'غير محدد'}
            </p>
            <div>
              <label className="block text-xs font-semibold text-[#475569] dark:text-[#94A3B8] mb-1">
                السبب أو الملاحظة (اختياري)
              </label>
              <input
                type="text"
                autoFocus
                value={resentReasonDraft}
                onChange={(e) => setResentReasonDraft(e.target.value)}
                placeholder="مثال: أُعيد شحنه للزبون بطلب المتجر"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResentDialogItem(null)}
                className="px-4 py-2 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B] text-sm font-semibold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmResent()}
                className="px-4 py-2 rounded-lg bg-[#0284C7] text-white text-sm font-bold cursor-pointer"
              >
                تأكيد وحفظ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Report Modal */}
      {whatsAppModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          onClick={() => setWhatsAppModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setWhatsAppModalOpen(false)}
              aria-label="إغلاق"
              className="absolute top-3 left-3 z-10 w-8 h-8 rounded-full bg-white/20 text-white hover:bg-white/30 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <WhatsAppReportCard
              session={session}
              groups={groups}
              items={allItems}
              scans={allScans}
              resentParcels={resentParcels}
              defaultGroupId={selectedGroupId}
            />
          </div>
        </div>
      )}
    </div>
  );
}
