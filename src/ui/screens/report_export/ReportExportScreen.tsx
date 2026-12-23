import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, FileDown, FileSpreadsheet, Images } from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import { computeSessionStats } from '../../../data/repository/ParcelRepository';
import {
  exportSessionCsv,
  printArabicPdfReport,
} from '../../../domain/export/ReportExporter';
import { buildResentMap } from '../../../domain/parser/ResentAndSearchHelper';
import { formatIqd } from '../../../domain/parser/TextCleanupHelper';
import { downloadSessionPhotosAsZip } from '../../../domain/scanner/ScanPhotoStorage';
import { navigate } from '../../../lib/router';
import { ArabicTopBar, manifestGroupColor } from '../../components/CommonComponents';
import { WhatsAppReportCard } from '../../components/WhatsAppReportCard';

interface ReportExportScreenProps {
  sessionId: number;
}

export function ReportExportScreen({ sessionId }: ReportExportScreenProps) {
  const [zipBusy, setZipBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const session = useLiveQuery(() => db.sessions.get(sessionId), [sessionId]);
  const groups =
    useLiveQuery(
      () => db.manifest_groups.where('sessionId').equals(sessionId).sortBy('sortOrder'),
      [sessionId]
    ) ?? [];
  const items =
    useLiveQuery(
      () => db.manifest_items.where('sessionId').equals(sessionId).sortBy('rowIndex'),
      [sessionId]
    ) ?? [];
  const scans =
    useLiveQuery(
      () => db.scan_records.where('sessionId').equals(sessionId).toArray(),
      [sessionId]
    ) ?? [];
  const resentParcels = useLiveQuery(() => db.resent_parcels.toArray(), []) ?? [];

  const resentMap = useMemo(() => buildResentMap(resentParcels), [resentParcels]);
  const stats = useMemo(
    () => computeSessionStats(session, items, scans, resentMap),
    [session, items, scans, resentMap]
  );
  const photosCount = useMemo(() => scans.filter((s) => Boolean(s.imageUri)).length, [scans]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2600);
  };

  if (!session) {
    return (
      <div className="min-h-full">
        <ArabicTopBar title="تصدير التقارير" onBack={() => navigate({ name: 'home' })} />
        <div className="p-10 text-center text-sm text-[#64748B]">جاري التحميل...</div>
      </div>
    );
  }

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title="تصدير التقارير وتقرير واتساب"
        subtitle={session.name}
        onBack={() => navigate({ name: 'dashboard', sessionId })}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {toastMsg && (
          <div className="rounded-xl bg-[#0F3B66] text-white px-4 py-2.5 text-sm font-semibold text-center">
            {toastMsg}
          </div>
        )}

        {/* Financial & Count Summary */}
        <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                ملخص الجلسة الكامل
              </h2>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                {session.manifestNumber ? `كشف #${session.manifestNumber}` : ''}
                {session.tenantBranch ? ` · ${session.tenantBranch}` : ''}
                {session.manifestDate ? ` · ${session.manifestDate}` : ''}
              </p>
            </div>
            <span className="text-xl font-extrabold text-[#0F3B66] dark:text-[#93C5FD] tabular-nums">
              {stats.progressPercent}% مكتمل
            </span>
          </div>

          <div className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B] text-sm">
            <div className="py-2.5 flex justify-between">
              <span className="text-[#475569] dark:text-[#94A3B8]">إجمالي الكشف</span>
              <span className="font-bold tabular-nums">
                {stats.totalManifestItems} طرد · {formatIqd(stats.totalAmountValue)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between text-[#166534] dark:text-emerald-300">
              <span>موجود / واصل</span>
              <span className="font-bold tabular-nums">
                {stats.verifiedCount} طرد · {formatIqd(stats.verifiedAmountValue)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between text-[#075985] dark:text-sky-300 bg-[#E0F2FE]/50 dark:bg-sky-950/30 px-2 rounded">
              <span className="font-semibold">معاد إرساله (مستثنى من النواقص)</span>
              <span className="font-bold tabular-nums">
                {stats.resentCount} طرد · {formatIqd(stats.resentAmountValue)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between text-[#991B1B] dark:text-red-300">
              <span>النواقص الفعلية</span>
              <span className="font-bold tabular-nums">
                {stats.missingCount} طرد · {formatIqd(stats.missingAmountValue)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between text-[#9A3412] dark:text-amber-300">
              <span>طرود زائدة (غير بالقائمة)</span>
              <span className="font-bold tabular-nums">{stats.extrasCount} طرد</span>
            </div>
          </div>
        </div>

        {/* Export Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <button
            type="button"
            onClick={() =>
              printArabicPdfReport({ session, items, scans, resentParcels, selectedGroup: null })
            }
            className="flex flex-col items-start gap-2 p-4 rounded-2xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-right cursor-pointer"
          >
            <FileDown className="w-6 h-6" />
            <div>
              <div className="text-sm font-bold">تصدير تقرير PDF رسمي</div>
              <div className="text-[11px] opacity-85">عربي RTL + باركودات Code128 للنواقص</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              exportSessionCsv({ session, items, resentParcels });
              showToast('تم تحميل ملف CSV متوافق مع Excel.');
            }}
            className="flex flex-col items-start gap-2 p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] hover:border-[#0F3B66] text-right cursor-pointer"
          >
            <FileSpreadsheet className="w-6 h-6 text-[#16A34A]" />
            <div>
              <div className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                تصدير ملف CSV / Excel
              </div>
              <div className="text-[11px] text-[#64748B]">UTF-8 BOM بـ 11 عموداً عربياً</div>
            </div>
          </button>

          <button
            type="button"
            disabled={photosCount === 0 || zipBusy}
            onClick={async () => {
              setZipBusy(true);
              try {
                const count = await downloadSessionPhotosAsZip(session.name, scans);
                showToast(`تم تنزيل ${count} صورة في ملف ZIP.`);
              } finally {
                setZipBusy(false);
              }
            }}
            className="flex flex-col items-start gap-2 p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] hover:border-[#0F3B66] disabled:opacity-50 text-right cursor-pointer"
          >
            {zipBusy ? (
              <Download className="w-6 h-6 text-[#0284C7] animate-bounce" />
            ) : (
              <Images className="w-6 h-6 text-[#0284C7]" />
            )}
            <div>
              <div className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                تنزيل صور التوثيق (ZIP)
              </div>
              <div className="text-[11px] text-[#64748B] tabular-nums">
                {photosCount} صورة محفوظة
              </div>
            </div>
          </button>
        </div>

        {/* Per-Manifest PDF exports for mixed sessions */}
        {groups.length > 1 && (
          <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              تصدير PDF أو CSV لكل كشف منفرد
            </h3>
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <div
                  key={g.id}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#CBD5E1] dark:border-[#334155] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      printArabicPdfReport({
                        session,
                        items,
                        scans,
                        resentParcels,
                        selectedGroup: g,
                      })
                    }
                    className="px-3 py-2 text-xs font-bold text-white cursor-pointer"
                    style={{ backgroundColor: manifestGroupColor(g.colorIndex) }}
                  >
                    PDF كشف #{g.manifestNumber || g.id}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      exportSessionCsv({ session, items, resentParcels, selectedGroup: g })
                    }
                    className="px-3 py-2 text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                  >
                    CSV
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* WhatsApp Missing Report Card */}
        <WhatsAppReportCard
          session={session}
          groups={groups}
          items={items}
          scans={scans}
          resentParcels={resentParcels}
        />
      </div>
    </div>
  );
}
