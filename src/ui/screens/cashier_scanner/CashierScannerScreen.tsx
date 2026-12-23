import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  FolderPlus,
  Keyboard,
  LayoutDashboard,
  RefreshCw,
  ScanBarcode,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import {
  computeGroupStats,
  computeSessionStats,
  undoLastScan,
  verifyCode,
} from '../../../data/repository/ParcelRepository';
import {
  ConfidenceLevel,
  ScanMethod,
  ScanSource,
  VerificationStatus,
} from '../../../domain/model/Enums';
import type { AppSettings, VerifyResult } from '../../../domain/model/Models';
import { buildResentMap, findResentMatch } from '../../../domain/parser/ResentAndSearchHelper';
import { formatTimeAr, splitBatchCodes } from '../../../domain/parser/TextCleanupHelper';
import {
  playErrorFeedback,
  playSuccessFeedback,
} from '../../../domain/scanner/SoundVibrationHelper';
import { navigate } from '../../../lib/router';
import {
  ArabicTopBar,
  BigResultBanner,
  manifestGroupColor,
} from '../../components/CommonComponents';

interface CashierScannerScreenProps {
  sessionId: number;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export function CashierScannerScreen({
  sessionId,
  settings,
  onUpdateSettings,
}: CashierScannerScreenProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [inputValue, setInputValue] = useState('');
  const [hideSoftKeyboard, setHideSoftKeyboard] = useState(false);
  const [lastResult, setLastResult] = useState<VerifyResult | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const session = useLiveQuery(() => db.sessions.get(sessionId), [sessionId]);
  const groups =
    useLiveQuery(
      () => db.manifest_groups.where('sessionId').equals(sessionId).sortBy('sortOrder'),
      [sessionId]
    ) ?? [];
  const items =
    useLiveQuery(
      () => db.manifest_items.where('sessionId').equals(sessionId).toArray(),
      [sessionId]
    ) ?? [];
  const scans =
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
  const stats = useMemo(
    () => computeSessionStats(session, items, scans, resentMap),
    [session, items, scans, resentMap]
  );
  const groupStats = useMemo(
    () =>
      groups.map((g) =>
        computeGroupStats(
          g,
          items.filter((it) => it.manifestGroupId === g.id),
          resentMap
        )
      ),
    [groups, items, resentMap]
  );

  const itemByKey = useMemo(() => {
    const m = new Map<string, typeof items[number]>();
    for (const it of items) {
      m.set(`${it.manifestGroupId}:${it.waybillNumber}`, it);
    }
    return m;
  }, [items]);

  const refocus = useCallback(() => {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    refocus();
  }, [refocus]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2600);
  };

  /**
   * Process one or multiple scanned codes (never opens camera, imageUri is always null).
   */
  const processRawCodes = useCallback(
    async (raw: string) => {
      const codes = splitBatchCodes(raw);
      if (codes.length === 0) {
        refocus();
        return;
      }
      setProcessing(true);
      setInputValue('');
      try {
        for (const code of codes) {
          const res = await verifyCode({
            sessionId,
            rawCode: code,
            source: ScanSource.HARDWARE_SCANNER,
            method: ScanMethod.HARDWARE_SCANNER,
            confidence: ConfidenceLevel.CONFIRMED,
            imageUri: null,
          });
          setLastResult(res);
          if (res.status === VerificationStatus.VERIFIED) {
            playSuccessFeedback(settings.soundEnabled, settings.vibrationEnabled);
          } else {
            playErrorFeedback(settings.soundEnabled, settings.vibrationEnabled);
          }
        }
      } finally {
        setProcessing(false);
        refocus();
      }
    },
    [sessionId, settings.soundEnabled, settings.vibrationEnabled, refocus]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'NumpadEnter' || e.key === 'Tab') {
      e.preventDefault();
      void processRawCodes(inputValue);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (/[\r\n\t]/.test(val)) {
      void processRawCodes(val);
    } else {
      setInputValue(val);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted && /[\r\n\t,;،\s]/.test(pasted)) {
      e.preventDefault();
      void processRawCodes(pasted);
    }
  };

  const handleUndo = async () => {
    const undone = await undoLastScan(sessionId);
    if (undone) {
      setLastResult(null);
      showToast(`تم التراجع عن آخر مسحة: ${undone.code}`);
    } else {
      showToast('لا توجد مسحات للتراجع عنها.');
    }
    refocus();
  };

  return (
    <div className="min-h-full" onClick={() => refocus()}>
      <ArabicTopBar
        title={`وضع الكاشير — ${session?.name || 'قارئ الباركود السريع'}`}
        subtitle="إدخال فوري بقارئ USB/Bluetooth بدون كاميرا أو صور"
        onBack={() => navigate({ name: 'dashboard', sessionId })}
        actions={
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUpdateSettings({ soundEnabled: !settings.soundEnabled });
                refocus();
              }}
              aria-label={settings.soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-[#CBD5E1] dark:border-[#334155] cursor-pointer"
            >
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#DC2626]" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate({ name: 'scanner', sessionId });
              }}
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-4 h-4" />
              <span className="hidden sm:inline">الكاميرا</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate({ name: 'import-mixed', sessionId });
              }}
              title="إضافة كشف PDF آخر أثناء العمل"
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-[#0F3B66] dark:text-[#93C5FD] cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigate({ name: 'dashboard', sessionId });
              }}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg bg-[#0F3B66] text-white cursor-pointer"
              title="لوحة النتائج"
            >
              <LayoutDashboard className="w-4 h-4" />
            </button>
          </>
        }
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-4">
        {toastMsg && (
          <div className="rounded-xl bg-[#0F3B66] text-white px-4 py-2.5 text-sm font-semibold text-center">
            {toastMsg}
          </div>
        )}

        {/* Session Progress + Mixed Group Chips */}
        <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
              واصل: <span className="text-[#16A34A]">{stats.verifiedCount}</span>
              {stats.resentCount > 0 && (
                <>
                  {' '}· معاد إرساله: <span className="text-[#0284C7]">{stats.resentCount}</span>
                </>
              )}
              {' '}· نواقص: <span className="text-[#DC2626]">{stats.missingCount}</span>
              {' '}· زوائد: <span className="text-[#EA580C]">{stats.extrasCount}</span>
              {' '}من {stats.totalManifestItems}
            </span>
            <span className="text-lg font-extrabold text-[#0F3B66] dark:text-[#93C5FD] tabular-nums">
              {stats.progressPercent}%
            </span>
          </div>

          <div className="w-full h-3 rounded-full bg-[#F1F5F9] dark:bg-[#1E293B] overflow-hidden flex">
            {stats.totalManifestItems > 0 && (
              <>
                <div
                  className="h-full bg-[#16A34A] transition-all"
                  style={{ width: `${(stats.verifiedCount / stats.totalManifestItems) * 100}%` }}
                />
                <div
                  className="h-full bg-[#0284C7] transition-all"
                  style={{ width: `${(stats.resentCount / stats.totalManifestItems) * 100}%` }}
                />
              </>
            )}
          </div>

          {groupStats.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {groupStats.map((gs) => {
                const color = manifestGroupColor(gs.group.colorIndex);
                return (
                  <div
                    key={gs.group.id}
                    className="shrink-0 rounded-xl border border-[#CBD5E1] dark:border-[#334155] px-3 py-1.5 flex items-center gap-2 text-xs font-bold bg-[#F8FAFC] dark:bg-[#0B111A]"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span>كشف #{gs.group.manifestNumber || gs.group.id}</span>
                    <span className="text-[#64748B] tabular-nums">
                      {gs.verifiedCount}/{gs.totalManifestItems}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Split View */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Right side (RTL primary): Scanner Input & BigResultBanner */}
          <div className="lg:col-span-7 space-y-4">
            <div
              className="rounded-2xl border-2 border-[#0284C7] bg-white dark:bg-[#131D2A] p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 text-[#075985] dark:text-sky-300">
                  <ScanBarcode className="w-6 h-6" />
                  <div>
                    <h2 className="text-base font-extrabold leading-tight">
                      جاهز لاستقبال قارئ الباركود (كاشير)
                    </h2>
                    <p className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
                      التركيز تلقائي دائم · يدعم Enter وTab واللصق المتعدد
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setHideSoftKeyboard((v) => !v);
                    refocus();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                    hideSoftKeyboard
                      ? 'bg-[#0F3B66] text-white border-[#0F3B66]'
                      : 'bg-[#F8FAFC] dark:bg-[#1E293B] border-[#CBD5E1] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1]'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>{hideSoftKeyboard ? 'الكيبورد مخفي' : 'إخفاء كيبورد الهاتف'}</span>
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  dir="ltr"
                  autoFocus
                  inputMode={hideSoftKeyboard ? 'none' : 'text'}
                  autoComplete="off"
                  value={inputValue}
                  onChange={handleChange}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  placeholder="امسح الباركود أو ألصق قائمة أرقام..."
                  className="flex-1 h-14 px-4 rounded-xl border-2 border-[#CBD5E1] dark:border-[#334155] focus:border-[#0284C7] bg-[#F8FAFC] dark:bg-[#0B111A] text-xl font-mono font-bold text-right text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => void processRawCodes(inputValue)}
                  className="h-14 px-6 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-extrabold cursor-pointer shrink-0"
                >
                  تحقق
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  بدون كاميرا · بدون حفظ صور · أقصى سرعة استجابة
                </span>
                <button
                  type="button"
                  onClick={handleUndo}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B] text-xs font-bold cursor-pointer"
                >
                  <Undo2 className="w-4 h-4" />
                  <span>تراجع عن آخر مسحة</span>
                </button>
              </div>
            </div>

            <BigResultBanner result={lastResult} isMixed={groups.length > 1} />
          </div>

          {/* Left side: Recent Scans List */}
          <aside className="lg:col-span-5 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#CBD5E1] dark:border-[#334155] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                سجل المسح الأخير / الطرود الحديثة
              </h3>
              <span className="text-xs font-bold text-[#64748B] tabular-nums">
                {scans.length} مسحة
              </span>
            </div>

            <div className="max-h-[520px] overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
              {scans.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                  ابدأ بتمرير الطرود أمام قارئ الباركود ليظهر السجل هنا فوراً.
                </div>
              ) : (
                scans.slice(0, 50).map((s) => {
                  const matched = s.matchedWaybill
                    ? itemByKey.get(`${s.manifestGroupId}:${s.matchedWaybill}`)
                    : undefined;
                  const group = groups.find((g) => g.id === s.manifestGroupId);
                  const rp = findResentMatch(s.code, resentMap);
                  const isOk = s.status === VerificationStatus.VERIFIED;
                  return (
                    <div key={s.id} className="px-4 py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold ltr-isolate text-[#0F172A] dark:text-[#F1F5F9]">
                            {s.code}
                          </span>
                          {groups.length > 1 && group && (
                            <span
                              className="px-2 py-0.5 rounded text-[10px] font-bold text-white"
                              style={{ backgroundColor: manifestGroupColor(group.colorIndex) }}
                            >
                              #{group.manifestNumber || group.id}
                            </span>
                          )}
                          {rp && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#E0F2FE] text-[#075985] text-[10px] font-bold">
                              <RefreshCw className="w-2.5 h-2.5" /> معاد إرساله
                            </span>
                          )}
                        </div>
                        {matched?.seller && (
                          <div className="text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] truncate">
                            {matched.seller}
                          </div>
                        )}
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          {formatTimeAr(s.timestamp)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
                          isOk
                            ? 'bg-[#DCFCE7] text-[#166534]'
                            : s.status === VerificationStatus.EXTRA
                              ? 'bg-[#FEE2E2] text-[#991B1B]'
                              : 'bg-[#F1F5F9] text-[#475569]'
                        }`}
                      >
                        {isOk ? 'موجود ✅' : s.status === VerificationStatus.EXTRA ? 'غير بالقائمة ❌' : 'غير مقروء'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
