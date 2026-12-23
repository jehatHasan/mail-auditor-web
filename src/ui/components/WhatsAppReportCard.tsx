import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, FileDown, MessageCircle } from 'lucide-react';
import { printArabicPdfReport } from '../../domain/export/ReportExporter';
import {
  buildWhatsAppUrl,
  formatWhatsAppMissingReport,
} from '../../domain/export/WhatsAppReportFormatter';
import type {
  ManifestGroup,
  ManifestItem,
  ResentParcel,
  ScanRecord,
  Session,
} from '../../domain/model/Models';

interface WhatsAppReportCardProps {
  session: Session;
  groups: ManifestGroup[];
  items: ManifestItem[];
  scans: ScanRecord[];
  resentParcels: ResentParcel[];
  defaultGroupId?: number | null;
}

export function WhatsAppReportCard({
  session,
  groups,
  items,
  scans,
  resentParcels,
  defaultGroupId = null,
}: WhatsAppReportCardProps) {
  const [scopeGroupId, setScopeGroupId] = useState<string>(
    defaultGroupId ? String(defaultGroupId) : 'all'
  );
  const [recipientPhone, setRecipientPhone] = useState('');
  const [includeResent, setIncludeResent] = useState(true);
  const [includeExtras, setIncludeExtras] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [copied, setCopied] = useState(false);

  const selectedGroup = useMemo(() => {
    if (scopeGroupId === 'all') return null;
    return groups.find((g) => String(g.id) === scopeGroupId) ?? null;
  }, [scopeGroupId, groups]);

  const reportText = useMemo(
    () =>
      formatWhatsAppMissingReport({
        session,
        items,
        scans,
        resentParcels,
        selectedGroup,
        includeResent,
        includeExtras,
      }),
    [session, items, scans, resentParcels, selectedGroup, includeResent, includeExtras]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy
      const ta = document.createElement('textarea');
      ta.value = reportText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSendWhatsApp = () => {
    const url = buildWhatsAppUrl(reportText, recipientPhone);
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="rounded-2xl border border-[#86EFAC] dark:border-emerald-800 bg-white dark:bg-[#131D2A] overflow-hidden">
      <div className="bg-[#075E54] text-white px-5 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <MessageCircle className="w-5 h-5 shrink-0" />
          <div>
            <h3 className="text-sm sm:text-base font-bold leading-tight">
              إرسال تقرير النواقص عبر واتساب
            </h3>
            <p className="text-[11px] text-emerald-100">
              يستثني البريد المعاد إرساله تلقائياً من النواقص
            </p>
          </div>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {groups.length > 1 && (
            <div>
              <label className="block text-xs font-bold text-[#475569] dark:text-[#94A3B8] mb-1.5">
                نطاق التقرير
              </label>
              <select
                value={scopeGroupId}
                onChange={(e) => setScopeGroupId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm text-[#0F172A] dark:text-[#F1F5F9]"
              >
                <option value="all">كل الكشوفات ({groups.length} كشوفات)</option>
                {groups.map((g) => (
                  <option key={g.id} value={String(g.id)}>
                    كشف #{g.manifestNumber || g.id}
                    {g.tenantBranch ? ` — ${g.tenantBranch}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={groups.length > 1 ? '' : 'sm:col-span-2'}>
            <label className="block text-xs font-bold text-[#475569] dark:text-[#94A3B8] mb-1.5">
              رقم واتساب المستلم (اختياري)
            </label>
            <input
              type="tel"
              dir="ltr"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="0770 123 4567"
              className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm text-right text-[#0F172A] dark:text-[#F1F5F9]"
            />
            <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
              يُحوّل تلقائياً إلى الصيغة الدولية (9647xxxxxxxxx) — اتركه فارغاً لاختيار جهة الاتصال داخل واتساب.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <label className="flex items-center gap-2.5 text-sm text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer">
            <input
              type="checkbox"
              checked={includeResent}
              onChange={(e) => setIncludeResent(e.target.checked)}
              className="w-4 h-4 accent-[#0284C7]"
            />
            <span>تضمين قسم البريد المعاد إرساله</span>
          </label>

          <label className="flex items-center gap-2.5 text-sm text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer">
            <input
              type="checkbox"
              checked={includeExtras}
              onChange={(e) => setIncludeExtras(e.target.checked)}
              className="w-4 h-4 accent-[#DC2626]"
            />
            <span>تضمين الطرود الزائدة (غير بالقائمة)</span>
          </label>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] hover:underline cursor-pointer"
          >
            {showPreview ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            <span>{showPreview ? 'إخفاء معاينة نص التقرير' : 'معاينة نص تقرير واتساب'}</span>
          </button>

          {showPreview && (
            <pre className="mt-2 p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B111A] border border-[#CBD5E1] dark:border-[#334155] text-xs leading-relaxed text-[#0F172A] dark:text-[#E2E8F0] whitespace-pre-wrap max-h-72 overflow-y-auto font-sans">
              {reportText}
            </pre>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={handleSendWhatsApp}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-green-700 text-white text-sm font-bold cursor-pointer transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>إرسال تقرير النواقص عبر واتساب</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] text-sm font-semibold hover:brightness-95 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              printArabicPdfReport({
                session,
                items,
                scans,
                resentParcels,
                selectedGroup,
              })
            }
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#0F3B66] dark:border-[#93C5FD] text-[#0F3B66] dark:text-[#93C5FD] text-sm font-bold hover:bg-[#D6E4F0]/40 dark:hover:bg-[#1E3A5F]/40 cursor-pointer"
          >
            <FileDown className="w-4 h-4" />
            <span>طباعة / PDF واتساب</span>
          </button>
        </div>
      </div>
    </div>
  );
}
