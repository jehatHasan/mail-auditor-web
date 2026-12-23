import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  Search,
  ScanBarcode,
  X,
  XCircle,
} from 'lucide-react';
import { VerificationStatus } from '../../domain/model/Enums';
import type { SessionStats, VerifyResult } from '../../domain/model/Models';
import { formatIqd } from '../../domain/parser/TextCleanupHelper';

const GROUP_COLORS = [
  '#1D4ED8', // 0: Royal Blue
  '#0F766E', // 1: Teal
  '#7C3AED', // 2: Violet
  '#D97706', // 3: Amber
  '#BE185D', // 4: Deep Rose
  '#0369A1', // 5: Sky Dark
];

export function manifestGroupColor(colorIndex: number): string {
  const idx = ((colorIndex % 6) + 6) % 6;
  return GROUP_COLORS[idx];
}

interface ArabicTopBarProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  actions?: React.ReactNode;
}

export function ArabicTopBar({ title, subtitle, onBack, actions }: ArabicTopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#131D2A]/95 backdrop-blur-sm border-b border-[#CBD5E1] dark:border-[#334155] no-print">
      <div className="px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="رجوع"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] transition-colors shrink-0 cursor-pointer"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9] truncate leading-tight">
              {title}
            </h1>
            {subtitle && (
              <p className="text-xs text-[#475569] dark:text-[#94A3B8] truncate">{subtitle}</p>
            )}
          </div>
        </div>

        {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
      </div>
    </header>
  );
}

interface StatPillProps {
  label: string;
  value: number | string;
  tone?: 'neutral' | 'green' | 'red' | 'blue' | 'gray' | 'amber';
  active?: boolean;
  onClick?: () => void;
  sublabel?: string;
}

export function StatPill({
  label,
  value,
  tone = 'neutral',
  active = false,
  onClick,
  sublabel,
}: StatPillProps) {
  const toneStyles: Record<string, string> = {
    neutral:
      'bg-white dark:bg-[#131D2A] border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9]',
    green:
      'bg-[#DCFCE7] dark:bg-emerald-950/50 border-[#86EFAC] dark:border-emerald-800 text-[#166534] dark:text-emerald-300',
    red: 'bg-[#FEE2E2] dark:bg-red-950/50 border-[#FCA5A5] dark:border-red-800 text-[#991B1B] dark:text-red-300',
    blue: 'bg-[#E0F2FE] dark:bg-sky-950/50 border-[#7DD3FC] dark:border-sky-800 text-[#075985] dark:text-sky-300',
    gray: 'bg-[#F1F5F9] dark:bg-[#1E293B] border-[#CBD5E1] dark:border-[#334155] text-[#475569] dark:text-[#94A3B8]',
    amber:
      'bg-[#FFEDD5] dark:bg-amber-950/50 border-[#FDBA74] dark:border-amber-800 text-[#9A3412] dark:text-amber-300',
  };

  const Element = onClick ? 'button' : 'div';
  return (
    <Element
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-right rounded-xl border p-3.5 transition-all duration-150 ${toneStyles[tone]} ${
        onClick ? 'cursor-pointer hover:brightness-95 active:scale-[0.98]' : ''
      } ${active ? 'ring-2 ring-[#0F3B66] dark:ring-[#93C5FD] ring-offset-1 dark:ring-offset-[#0B111A]' : ''}`}
    >
      <div className="text-xs font-semibold opacity-90 truncate">{label}</div>
      <div className="mt-1 text-2xl font-extrabold tabular-nums leading-none">{value}</div>
      {sublabel && <div className="mt-1 text-[11px] opacity-80 tabular-nums truncate">{sublabel}</div>}
    </Element>
  );
}

interface StatCardsOverviewProps {
  stats: SessionStats;
  activeTab: string;
  onSelectTab: (tab: 'all' | 'verified' | 'missing' | 'resent' | 'extras' | 'unreadable') => void;
}

export function StatCardsOverview({ stats, activeTab, onSelectTab }: StatCardsOverviewProps) {
  return (
    <div className="bg-white dark:bg-[#131D2A] rounded-2xl border border-[#CBD5E1] dark:border-[#334155] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
            ملخص حالة التدقيق والإنجاز
          </h2>
          <p className="text-xs text-[#475569] dark:text-[#94A3B8] tabular-nums">
            تم تدقيق {stats.verifiedCount} واصل
            {stats.resentCount > 0 ? ` + ${stats.resentCount} معاد إرساله` : ''} من أصل{' '}
            {stats.totalManifestItems} طرد
          </p>
        </div>
        <span className="text-2xl font-extrabold text-[#0F3B66] dark:text-[#93C5FD] tabular-nums">
          {stats.progressPercent}%
        </span>
      </div>

      <div className="w-full h-3 rounded-full bg-[#F1F5F9] dark:bg-[#1E293B] overflow-hidden flex">
        {stats.totalManifestItems > 0 && (
          <>
            <div
              className="h-full bg-[#16A34A] transition-all duration-300"
              style={{ width: `${(stats.verifiedCount / stats.totalManifestItems) * 100}%` }}
            />
            <div
              className="h-full bg-[#0284C7] transition-all duration-300"
              style={{ width: `${(stats.resentCount / stats.totalManifestItems) * 100}%` }}
            />
          </>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <StatPill
          label="إجمالي الكشف"
          value={stats.totalManifestItems}
          tone="neutral"
          active={activeTab === 'all'}
          onClick={() => onSelectTab('all')}
        />
        <StatPill
          label="موجود في القائمة"
          value={stats.verifiedCount}
          tone="green"
          active={activeTab === 'verified'}
          onClick={() => onSelectTab('verified')}
        />
        <StatPill
          label="النواقص"
          value={stats.missingCount}
          tone="red"
          active={activeTab === 'missing'}
          onClick={() => onSelectTab('missing')}
        />
        <StatPill
          label="معاد إرساله"
          value={stats.resentCount}
          tone="blue"
          active={activeTab === 'resent'}
          onClick={() => onSelectTab('resent')}
        />
        <StatPill
          label="ليس بالقائمة"
          value={stats.extrasCount}
          tone="red"
          active={activeTab === 'extras'}
          onClick={() => onSelectTab('extras')}
        />
        <StatPill
          label="غير مقروء"
          value={stats.unreadableCount}
          tone="gray"
          active={activeTab === 'unreadable'}
          onClick={() => onSelectTab('unreadable')}
        />
      </div>
    </div>
  );
}

interface BigResultBannerProps {
  result: VerifyResult | null;
  isMixed?: boolean;
}

export function BigResultBanner({ result, isMixed = false }: BigResultBannerProps) {
  if (!result) {
    return (
      <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#334155] bg-[#F1F5F9]/70 dark:bg-[#1E293B]/50 p-6 text-center">
        <ScanBarcode className="w-10 h-10 mx-auto text-[#64748B] dark:text-[#94A3B8] mb-2" strokeWidth={1.5} />
        <p className="text-sm font-semibold text-[#475569] dark:text-[#94A3B8]">
          بانتظار مسح أول باركود لإظهار النتيجة فوراً هنا
        </p>
      </div>
    );
  }

  const isVerified =
    result.status === VerificationStatus.VERIFIED ||
    result.status === VerificationStatus.DUPLICATE;
  const isExtra = result.status === VerificationStatus.EXTRA;

  const containerCls = isVerified
    ? 'bg-[#DCFCE7] dark:bg-emerald-950/70 border-[#16A34A] text-[#14532D] dark:text-emerald-100'
    : isExtra
      ? 'bg-[#FEE2E2] dark:bg-red-950/70 border-[#DC2626] text-[#7F1D1D] dark:text-red-100'
      : 'bg-[#F1F5F9] dark:bg-[#1E293B] border-[#64748B] text-[#0F172A] dark:text-slate-100';

  const groupColor = result.matchedGroup
    ? manifestGroupColor(result.matchedGroup.colorIndex)
    : '#0F3B66';

  return (
    <div className={`rounded-2xl border-2 p-4 sm:p-5 transition-all ${containerCls}`}>
      {/* Sorting manifest banner in mixed sessions */}
      {isMixed && result.matchedGroup && (
        <div
          className="inline-flex items-center gap-2 px-3 py-1 rounded-lg text-xs font-bold text-white mb-3"
          style={{ backgroundColor: groupColor }}
        >
          <span>
            يُفرز إلى: كشف #{result.matchedGroup.manifestNumber || result.matchedGroup.id}
            {result.matchedGroup.tenantBranch ? ` (${result.matchedGroup.tenantBranch})` : ''}
          </span>
        </div>
      )}

      {/* Main status line */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {isVerified ? (
            <CheckCircle2 className="w-8 h-8 text-[#16A34A] shrink-0" />
          ) : isExtra ? (
            <XCircle className="w-8 h-8 text-[#DC2626] shrink-0" />
          ) : (
            <AlertCircle className="w-8 h-8 text-[#64748B] shrink-0" />
          )}
          <div>
            <div className="text-xl sm:text-2xl font-extrabold leading-tight">
              {result.message}
            </div>
            <div className="text-sm font-bold tabular-nums opacity-90 mt-0.5">
              رقم الوصل:{' '}
              <span className="ltr-isolate font-mono">{result.code}</span>
            </div>
          </div>
        </div>

        {result.matchedItem?.waybillAmount && (
          <div className="text-base sm:text-lg font-extrabold tabular-nums shrink-0">
            {formatIqd(result.matchedItem.waybillAmount)}
          </div>
        )}
      </div>

      {/* Seller / Store Name ALWAYS FIRST after waybill */}
      {result.matchedItem && (
        <div className="mt-3 pt-3 border-t border-current/15 space-y-1">
          <div className="text-lg sm:text-xl font-extrabold">
            المتجر: {result.matchedItem.seller || 'غير محدد'}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm opacity-90">
            {result.matchedItem.receiverPhone && (
              <span className="font-semibold tabular-nums ltr-isolate">
                {result.matchedItem.receiverPhone}
              </span>
            )}
            {result.matchedItem.address && <span>{result.matchedItem.address}</span>}
            {result.matchedItem.statusNote && <span>· {result.matchedItem.statusNote}</span>}
          </div>
        </div>
      )}

      {/* Resent Parcel blue alert */}
      {result.resentParcel && (
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-[#E0F2FE] dark:bg-sky-950 border border-[#0284C7] px-3.5 py-2 text-xs sm:text-sm font-bold text-[#075985] dark:text-sky-200">
          <RefreshCw className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            مسجل في قسم إعادة الإرسال
            {result.resentParcel.reasonOrNote
              ? ` — ${result.resentParcel.reasonOrNote}`
              : ' (ليس من النواقص)'}
          </span>
        </div>
      )}
    </div>
  );
}

interface ArabicSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function ArabicSearchBar({
  value,
  onChange,
  placeholder = 'ابحث برقم الوصل، المتجر، الهاتف، العنوان أو رقم الكشف...',
  autoFocus = false,
  inputRef,
}: ArabicSearchBarProps) {
  return (
    <div className="relative">
      <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="w-full h-11 pr-10 pl-10 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F3B66]/25 focus:border-[#0F3B66] dark:focus:border-[#93C5FD]"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="مسح البحث"
          className="absolute left-2.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-md text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131D2A] border border-[#CBD5E1] dark:border-[#334155] p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-bold text-[#0F172A] dark:text-[#F1F5F9]">{title}</h3>
        <p className="text-sm text-[#475569] dark:text-[#94A3B8] leading-relaxed">{message}</p>
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-sm font-semibold text-[#475569] dark:text-[#CBD5E1] bg-[#F1F5F9] dark:bg-[#1E293B] hover:brightness-95 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-sm font-bold text-white cursor-pointer ${
              destructive
                ? 'bg-[#DC2626] hover:bg-red-700'
                : 'bg-[#0F3B66] hover:bg-[#1D5A96]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
