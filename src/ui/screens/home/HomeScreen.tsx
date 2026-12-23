import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Camera,
  FilePlus2,
  FolderPlus,
  LayoutDashboard,
  PackageOpen,
  RefreshCw,
  ScanBarcode,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import {
  computeSessionStats,
  createEmptySession,
  deleteSessionCascade,
} from '../../../data/repository/ParcelRepository';
import type { Session } from '../../../domain/model/Models';
import { buildResentMap } from '../../../domain/parser/ResentAndSearchHelper';
import { formatIqd } from '../../../domain/parser/TextCleanupHelper';
import { navigate } from '../../../lib/router';
import { ArabicTopBar, ConfirmDialog } from '../../components/CommonComponents';

export function HomeScreen() {
  const [deleteTarget, setDeleteTarget] = useState<Session | null>(null);

  const data = useLiveQuery(async () => {
    const [sessions, groups, items, scans, resent] = await Promise.all([
      db.sessions.orderBy('createdAt').reverse().toArray(),
      db.manifest_groups.toArray(),
      db.manifest_items.toArray(),
      db.scan_records.toArray(),
      db.resent_parcels.toArray(),
    ]);
    return { sessions, groups, items, scans, resent };
  }, []);

  const sessionCards = useMemo(() => {
    if (!data) return [];
    const resentMap = buildResentMap(data.resent);
    return data.sessions.map((session) => {
      const sGroups = data.groups.filter((g) => g.sessionId === session.id);
      const sItems = data.items.filter((it) => it.sessionId === session.id);
      const sScans = data.scans.filter((sc) => sc.sessionId === session.id);
      const stats = computeSessionStats(session, sItems, sScans, resentMap);
      return { session, groups: sGroups, stats };
    });
  }, [data]);

  const resentCount = data?.resent.length ?? 0;

  const handleCreateSingle = async () => {
    const id = await createEmptySession('', false);
    navigate({ name: 'import', sessionId: id });
  };

  const handleCreateMixed = async () => {
    const id = await createEmptySession('', true);
    navigate({ name: 'import-mixed', sessionId: id });
  };

  const handleConfirmDelete = async () => {
    if (deleteTarget?.id !== undefined) {
      await deleteSessionCascade(deleteTarget.id);
    }
    setDeleteTarget(null);
  };

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title="مدقق البريد"
        subtitle="فرز وتدقيق طرود ورواجع الشحن"
        actions={
          <>
            <button
              type="button"
              onClick={() => navigate({ name: 'search' })}
              aria-label="البحث الشامل"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
            >
              <Search className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => navigate({ name: 'settings' })}
              aria-label="الإعدادات"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
            >
              <Settings className="w-5 h-5" />
            </button>
          </>
        }
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-6">
        {/* Quick Tools Row */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5" aria-label="أدوات سريعة">
          <button
            type="button"
            onClick={() => navigate({ name: 'search' })}
            className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] hover:border-[#0F3B66] dark:hover:border-[#93C5FD] transition-colors text-right cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#D6E4F0] dark:bg-[#1E3A5F] text-[#0F3B66] dark:text-[#93C5FD] flex items-center justify-center shrink-0">
                <Search className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  البحث الشامل
                </div>
                <div className="text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                  ابحث برقم الكشف، الوصل، الهاتف، أو اسم المتجر في كل الكشوفات
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => navigate({ name: 'resent' })}
            className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#7DD3FC] dark:border-sky-800 bg-[#E0F2FE]/70 dark:bg-sky-950/40 hover:border-[#0284C7] transition-colors text-right cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                <RefreshCw className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-bold text-[#075985] dark:text-sky-200">
                  البريد المعاد إرساله
                </div>
                <div className="text-xs text-[#0369A1] dark:text-sky-300 truncate">
                  سجل مستقل للطرود المستثناة تلقائياً من النواقص
                </div>
              </div>
            </div>
            <div className="px-3 py-1 rounded-xl bg-white dark:bg-[#0B111A] border border-[#7DD3FC] dark:border-sky-700 text-[#0284C7] dark:text-sky-300 text-lg font-extrabold tabular-nums shrink-0">
              {resentCount}
            </div>
          </button>
        </section>

        {/* Primary Import Actions */}
        <section className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCreateSingle}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>استيراد كشف رواجع (PDF)</span>
          </button>

          <button
            type="button"
            onClick={handleCreateMixed}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#0F3B66] dark:border-[#93C5FD] text-[#0F3B66] dark:text-[#93C5FD] bg-white dark:bg-[#131D2A] hover:bg-[#D6E4F0]/40 dark:hover:bg-[#1E3A5F]/40 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            <span>فرز عدة كشوفات مختلطة (PDF)</span>
          </button>
        </section>

        {/* Audit Sessions List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F172A] dark:text-[#F1F5F9]">
              جلسات التدقيق
            </h2>
            {sessionCards.length > 0 && (
              <span className="text-xs font-semibold text-[#475569] dark:text-[#94A3B8] tabular-nums">
                {sessionCards.length} جلسة
              </span>
            )}
          </div>

          {!data ? (
            <div className="p-10 text-center text-sm text-[#64748B] dark:text-[#94A3B8]">
              جاري تحميل الجلسات...
            </div>
          ) : sessionCards.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-10 sm:p-14 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#F1F5F9] dark:bg-[#1E293B] text-[#64748B] dark:text-[#94A3B8] flex items-center justify-center">
                <PackageOpen className="w-7 h-7" strokeWidth={1.5} />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  لا توجد جلسات تدقيق حتى الآن
                </h3>
                <p className="text-sm text-[#475569] dark:text-[#94A3B8] max-w-md mx-auto">
                  ابدأ باستيراد كشف رواجع PDF منفرد أو ادمج عدة كشوفات مختلطة معاً لبدء الفرز بالباركود أو قارئ الكاشير.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleCreateSingle}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-sm font-bold cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>استيراد كشف رواجع (PDF)</span>
                </button>
                <button
                  type="button"
                  onClick={handleCreateMixed}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] text-sm font-semibold hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>فرز عدة كشوفات مختلطة</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {sessionCards.map(({ session, groups, stats }) => {
                const isMixed = session.isMixedSession || groups.length > 1;
                const sid = session.id!;
                return (
                  <article
                    key={sid}
                    className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-[#0F3B66]/50 dark:hover:border-[#93C5FD]/50 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            {session.manifestNumber && (
                              <span className="px-2.5 py-0.5 rounded-lg bg-[#0F3B66] text-white text-xs font-extrabold tabular-nums">
                                كشف #{session.manifestNumber}
                              </span>
                            )}
                            {isMixed && (
                              <span className="px-2.5 py-0.5 rounded-lg bg-[#E0F2FE] dark:bg-sky-950 text-[#075985] dark:text-sky-300 text-xs font-bold">
                                جلسة مختلطة ({groups.length} كشوفات)
                              </span>
                            )}
                          </div>
                          <h3 className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                            {session.name || `جلسة تدقيق #${sid}`}
                          </h3>
                        </div>

                        <button
                          type="button"
                          onClick={() => setDeleteTarget(session)}
                          aria-label="حذف الجلسة"
                          className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-red-950/60 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] dark:text-[#94A3B8]">
                        {session.manifestDate && (
                          <span className="tabular-nums">{session.manifestDate}</span>
                        )}
                        {session.tenantBranch && <span>· {session.tenantBranch}</span>}
                        {stats.totalAmountValue > 0 && (
                          <span className="font-bold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums">
                            · {formatIqd(stats.totalAmountValue)}
                          </span>
                        )}
                      </div>

                      {/* Progress bar */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#475569] dark:text-[#94A3B8] tabular-nums">
                            واصل: <strong className="text-[#16A34A]">{stats.verifiedCount}</strong>
                            {stats.resentCount > 0 && (
                              <>
                                {' '}· معاد إرساله: <strong className="text-[#0284C7]">{stats.resentCount}</strong>
                              </>
                            )}
                            {' '}· نواقص: <strong className="text-[#DC2626]">{stats.missingCount}</strong>
                            {' '}من {stats.totalManifestItems}
                          </span>
                          <span className="font-extrabold text-[#0F3B66] dark:text-[#93C5FD] tabular-nums">
                            {stats.progressPercent}%
                          </span>
                        </div>
                        <div className="w-full h-2.5 rounded-full bg-[#F1F5F9] dark:bg-[#1E293B] overflow-hidden flex">
                          {stats.totalManifestItems > 0 && (
                            <>
                              <div
                                className="h-full bg-[#16A34A] transition-all"
                                style={{
                                  width: `${(stats.verifiedCount / stats.totalManifestItems) * 100}%`,
                                }}
                              />
                              <div
                                className="h-full bg-[#0284C7] transition-all"
                                style={{
                                  width: `${(stats.resentCount / stats.totalManifestItems) * 100}%`,
                                }}
                              />
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Action buttons: Dashboard + Camera + Cashier right beside Camera */}
                    <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B] flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigate({ name: 'dashboard', sessionId: sid })}
                        className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#0F3B66] hover:bg-[#1D5A96] text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
                      >
                        <LayoutDashboard className="w-4 h-4 shrink-0" />
                        <span>لوحة النتائج والتدقيق</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate({ name: 'scanner', sessionId: sid })}
                        title="الكاميرا / المسح المباشر"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#0F3B66] text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>الكاميرا</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate({ name: 'cashier', sessionId: sid })}
                        title="وضع الكاشير — قارئ الباركود السريع"
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#0284C7] bg-[#E0F2FE] dark:bg-sky-950/60 text-[#075985] dark:text-sky-300 hover:brightness-95 text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
                      >
                        <ScanBarcode className="w-4 h-4 shrink-0" />
                        <span>الكاشير</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="حذف جلسة التدقيق"
        message="هل أنت متأكد من حذف هذه الجلسة بجميع بياناتها؟ لا يمكن التراجع عن هذا الإجراء."
        confirmLabel="نعم، احذف الجلسة"
        cancelLabel="إلغاء"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
