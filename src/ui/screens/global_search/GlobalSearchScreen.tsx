import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  FileText,
  Package,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import { VerificationStatus } from '../../../domain/model/Enums';
import type { GlobalSearchFilter, GlobalSearchHit } from '../../../domain/model/Models';
import {
  buildResentMap,
  isItemResent,
  matchesExtraScan,
  matchesManifestItem,
  matchesResentParcel,
  matchesSessionOrGroup,
} from '../../../domain/parser/ResentAndSearchHelper';
import {
  formatDateTimeAr,
  formatIqd,
  normalizeWaybillKey,
} from '../../../domain/parser/TextCleanupHelper';
import { navigate } from '../../../lib/router';
import { ArabicSearchBar, ArabicTopBar } from '../../components/CommonComponents';

const FILTER_OPTIONS: Array<{ key: GlobalSearchFilter; label: string }> = [
  { key: 'all', label: 'الكل' },
  { key: 'items', label: 'وصولات الكشوفات' },
  { key: 'manifests', label: 'كشوفات' },
  { key: 'resent', label: 'معاد إرساله' },
  { key: 'extras', label: 'غير مطابقة' },
];

export function GlobalSearchScreen() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<GlobalSearchFilter>('all');

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const data = useLiveQuery(async () => {
    const [sessions, groups, items, scans, resent] = await Promise.all([
      db.sessions.toArray(),
      db.manifest_groups.toArray(),
      db.manifest_items.toArray(),
      db.scan_records.toArray(),
      db.resent_parcels.toArray(),
    ]);
    return { sessions, groups, items, scans, resent };
  }, []);

  const allHits = useMemo<GlobalSearchHit[]>(() => {
    if (!data) return [];
    const q = query.trim();
    const resentMap = buildResentMap(data.resent);
    const sessionById = new Map(data.sessions.map((s) => [s.id!, s]));

    // Build map of linked manifest numbers per waybill key
    const linkedByKey = new Map<string, Set<string>>();
    for (const it of data.items) {
      if (!it.manifestNumber) continue;
      const k = normalizeWaybillKey(it.waybillNumber);
      if (!k) continue;
      let set = linkedByKey.get(k);
      if (!set) {
        set = new Set<string>();
        linkedByKey.set(k, set);
      }
      set.add(it.manifestNumber);
    }

    const hits: GlobalSearchHit[] = [];

    // 1. Manifests / Sessions
    for (const s of data.sessions) {
      const sGroups = data.groups.filter((g) => g.sessionId === s.id);
      if (sGroups.length > 0) {
        for (const g of sGroups) {
          if (!q || matchesSessionOrGroup(s, g, q)) {
            hits.push({
              type: 'manifest',
              key: `g_${g.id}`,
              sessionId: s.id,
              manifestGroupId: g.id,
              title: g.manifestNumber ? `كشف #${g.manifestNumber}` : s.name,
              subtitle: `${s.name}${g.tenantBranch ? ` · ${g.tenantBranch}` : ''}`,
              meta: `${g.manifestDate || s.manifestDate || '—'}${g.accountant ? ` · ${g.accountant}` : ''}`,
              amount: g.totalAmount || s.totalAmount,
              badgeText: sGroups.length > 1 ? 'ضمن جلسة مختلطة' : 'كشف',
              badgeColor: 'blue',
              session: s,
              group: g,
            });
          }
        }
      } else if (!q || matchesSessionOrGroup(s, undefined, q)) {
        hits.push({
          type: 'manifest',
          key: `s_${s.id}`,
          sessionId: s.id,
          title: s.manifestNumber ? `كشف #${s.manifestNumber}` : s.name,
          subtitle: s.tenantBranch || 'جلسة تدقيق',
          meta: s.manifestDate || formatDateTimeAr(s.createdAt),
          amount: s.totalAmount,
          badgeText: 'كشف',
          badgeColor: 'blue',
          session: s,
        });
      }
    }

    // 2. Resent parcels
    for (const rp of data.resent) {
      const linked = Array.from(linkedByKey.get(normalizeWaybillKey(rp.waybillNumber)) ?? []);
      if (!q || matchesResentParcel(rp, linked, q)) {
        hits.push({
          type: 'resent',
          key: `rp_${rp.id}`,
          title: rp.waybillNumber,
          subtitle: rp.seller || 'متجر غير محدد',
          meta: `${rp.receiverPhone ? `${rp.receiverPhone} · ` : ''}${rp.reasonOrNote || formatDateTimeAr(rp.resentAt)}`,
          amount: rp.waybillAmount,
          manifestNumbers: linked.length > 0 ? linked : rp.originManifestNumber ? [rp.originManifestNumber] : [],
          badgeText: 'معاد إرساله 🔄',
          badgeColor: 'blue',
          resent: rp,
        });
      }
    }

    // 3. Manifest items (limit display to 150 when empty query to stay snappy)
    if (q) {
      for (const it of data.items) {
        if (matchesManifestItem(it, q)) {
          const parentSession = sessionById.get(it.sessionId);
          const resentFlag = isItemResent(it, resentMap);
          hits.push({
            type: 'item',
            key: `it_${it.id}`,
            sessionId: it.sessionId,
            manifestGroupId: it.manifestGroupId,
            title: it.waybillNumber,
            subtitle: it.seller || 'متجر غير محدد',
            meta: `${it.manifestNumber ? `كشف #${it.manifestNumber} · ` : ''}${parentSession?.name || ''}${it.receiverPhone ? ` · ${it.receiverPhone}` : ''}${it.address ? ` · ${it.address}` : ''}`,
            amount: it.waybillAmount,
            badgeText: it.isVerified
              ? 'موجود ✅'
              : resentFlag
                ? 'معاد إرساله 🔄'
                : 'ناقص',
            badgeColor: it.isVerified ? 'green' : resentFlag ? 'blue' : 'red',
            item: it,
          });
        }
      }

      // 4. Extra / unmatched scan records
      for (const sc of data.scans) {
        if (sc.status === VerificationStatus.EXTRA && matchesExtraScan(sc, q)) {
          const parentSession = sessionById.get(sc.sessionId);
          hits.push({
            type: 'extra',
            key: `ex_${sc.id}`,
            sessionId: sc.sessionId,
            title: sc.code,
            subtitle: `طرد غير مطابق — ${parentSession?.name || ''}`,
            meta: formatDateTimeAr(sc.timestamp),
            badgeText: 'ليس بالقائمة',
            badgeColor: 'red',
            scan: sc,
          });
        }
      }
    }

    return hits;
  }, [data, query]);

  const filteredHits = useMemo(() => {
    if (filter === 'all') return allHits;
    if (filter === 'items') return allHits.filter((h) => h.type === 'item');
    if (filter === 'manifests') return allHits.filter((h) => h.type === 'manifest');
    if (filter === 'resent') return allHits.filter((h) => h.type === 'resent');
    if (filter === 'extras') return allHits.filter((h) => h.type === 'extra');
    return allHits;
  }, [allHits, filter]);

  const counts = useMemo(
    () => ({
      all: allHits.length,
      items: allHits.filter((h) => h.type === 'item').length,
      manifests: allHits.filter((h) => h.type === 'manifest').length,
      resent: allHits.filter((h) => h.type === 'resent').length,
      extras: allHits.filter((h) => h.type === 'extra').length,
    }),
    [allHits]
  );

  const handleOpenHit = (hit: GlobalSearchHit) => {
    if (hit.type === 'resent') {
      navigate({ name: 'resent' });
      return;
    }
    if (hit.sessionId !== undefined) {
      navigate({ name: 'dashboard', sessionId: hit.sessionId });
    }
  };

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title="البحث الشامل"
        subtitle="ابحث في كل الكشوفات والوصولات وهواتف الزبائن والمتاجر والمعاد إرساله"
        onBack={() => navigate({ name: 'home' })}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-4">
        <ArabicSearchBar
          inputRef={inputRef}
          value={query}
          onChange={setQuery}
          placeholder="ابحث برقم الكشف (#)، رقم الوصل، هاتف الزبون، اسم المتجر، العنوان أو المبلغ..."
        />

        <div className="flex gap-2 overflow-x-auto pb-1">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilter(opt.key)}
                className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap tabular-nums ${
                  active
                    ? 'bg-[#0F3B66] text-white'
                    : 'bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] text-[#475569] dark:text-[#CBD5E1]'
                }`}
              >
                {opt.label} ({counts[opt.key]})
              </button>
            );
          })}
        </div>

        {!query.trim() && (
          <div className="rounded-xl bg-[#E0F2FE]/50 dark:bg-sky-950/30 border border-[#7DD3FC] dark:border-sky-800 px-4 py-3 text-xs text-[#075985] dark:text-sky-200 flex items-center gap-2">
            <Search className="w-4 h-4 shrink-0" />
            <span>
              اكتب أي رقم وصل (حتى مع اختلاف الأصفار أو الأرقام العربية) أو رقم هاتف أو اسم متجر للبحث عبر جميع الكشوفات المحفوظة فوراً.
            </span>
          </div>
        )}

        <div className="space-y-2.5">
          {filteredHits.length === 0 ? (
            <div className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-12 text-center text-sm text-[#64748B]">
              {query.trim()
                ? 'لا توجد نتائج مطابقة لعبارة البحث.'
                : 'لا توجد كشوفات أو طرود محفوظة بعد.'}
            </div>
          ) : (
            filteredHits.map((hit) => {
              const Icon =
                hit.type === 'manifest'
                  ? FileText
                  : hit.type === 'resent'
                    ? RefreshCw
                    : hit.type === 'extra'
                      ? XCircle
                      : Package;
              const badgeCls =
                hit.badgeColor === 'green'
                  ? 'bg-[#DCFCE7] text-[#166534]'
                  : hit.badgeColor === 'red'
                    ? 'bg-[#FEE2E2] text-[#991B1B]'
                    : 'bg-[#E0F2FE] text-[#075985]';

              return (
                <button
                  key={hit.key}
                  type="button"
                  onClick={() => handleOpenHit(hit)}
                  className="w-full text-right rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] hover:border-[#0F3B66] dark:hover:border-[#93C5FD] p-4 flex items-start justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        hit.type === 'resent'
                          ? 'bg-[#E0F2FE] text-[#0284C7]'
                          : hit.type === 'extra'
                            ? 'bg-[#FEE2E2] text-[#DC2626]'
                            : hit.type === 'manifest'
                              ? 'bg-[#D6E4F0] text-[#0F3B66]'
                              : 'bg-[#F1F5F9] dark:bg-[#1E293B] text-[#0F3B66] dark:text-[#93C5FD]'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-extrabold text-sm sm:text-base ltr-isolate text-[#0F172A] dark:text-[#F1F5F9]">
                          {hit.title}
                        </span>
                        {hit.badgeText && (
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${badgeCls}`}>
                            {hit.badgeText}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-[#0F3B66] dark:text-[#93C5FD] truncate">
                        {hit.subtitle}
                      </div>
                      <div className="text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                        {hit.meta}
                      </div>
                      {hit.manifestNumbers && hit.manifestNumbers.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {hit.manifestNumbers.map((mn) => (
                            <span
                              key={mn}
                              className="px-2 py-0.5 rounded bg-[#F1F5F9] dark:bg-[#1E293B] text-[10px] font-bold text-[#0F3B66] dark:text-[#93C5FD] tabular-nums"
                            >
                              كشف #{mn}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {hit.amount && (
                    <span className="text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-[#F1F5F9] tabular-nums shrink-0">
                      {formatIqd(hit.amount)}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
