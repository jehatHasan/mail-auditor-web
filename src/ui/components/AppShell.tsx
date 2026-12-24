import {
  CheckCircle2,
  ExternalLink,
  FolderSync,
  Home,
  Loader2,
  LogOut,
  Moon,
  PackageCheck,
  RefreshCw,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { DRIVE_FOLDER_NAME } from '../../data/drive/GoogleDriveClient';
import type { AppSettings } from '../../domain/model/Models';
import { useAuth } from '../../lib/FirebaseContext';
import { navigate, type Route } from '../../lib/router';
import { useDriveState, useResentParcels } from '../../lib/useFirestoreData';

interface AppShellProps {
  route: Route;
  settings: AppSettings;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

export function AppShell({ route, settings, onToggleTheme, children }: AppShellProps) {
  const { user, logout, syncNow } = useAuth();
  const drive = useDriveState();
  const resentParcels = useResentParcels();
  const resentCount = resentParcels.length;

  const isNavActive = (key: 'home' | 'search' | 'resent' | 'settings') => {
    if (key === 'home') {
      return (
        route.name === 'home' ||
        route.name === 'import' ||
        route.name === 'import-mixed' ||
        route.name === 'scanner' ||
        route.name === 'cashier' ||
        route.name === 'batch' ||
        route.name === 'dashboard' ||
        route.name === 'export'
      );
    }
    return route.name === key;
  };

  const navItems: Array<{
    key: 'home' | 'search' | 'resent' | 'settings';
    label: string;
    icon: typeof Home;
    target: Route;
    badge?: number;
  }> = [
    { key: 'home', label: 'جلسات التدقيق', icon: Home, target: { name: 'home' } },
    { key: 'search', label: 'البحث الشامل', icon: Search, target: { name: 'search' } },
    {
      key: 'resent',
      label: 'المعاد إرساله',
      icon: RefreshCw,
      target: { name: 'resent' },
      badge: resentCount,
    },
    { key: 'settings', label: 'الإعدادات', icon: Settings, target: { name: 'settings' } },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F8FAFC] dark:bg-[#0B111A] text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Desktop RTL Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white dark:bg-[#131D2A] border-l border-[#CBD5E1] dark:border-[#334155] no-print">
        <div className="px-5 h-16 flex items-center gap-3 border-b border-[#CBD5E1] dark:border-[#334155]">
          <div className="w-9 h-9 rounded-xl bg-[#0F3B66] text-white flex items-center justify-center shrink-0">
            <PackageCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-base font-extrabold text-[#0F3B66] dark:text-[#93C5FD] leading-tight truncate">
              مدقق البريد
            </div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] truncate">
              {drive.syncMode === 'apps_script'
                ? 'حفظ تلقائي في Google Drive'
                : drive.syncMode === 'oauth'
                  ? 'مرتبط بحساب Google Drive'
                  : 'مفتوح مباشرة — حفظ تلقائي'}
            </div>
          </div>
        </div>

        <nav aria-label="التنقل الرئيسي" className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.key);
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigate(item.target)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#D6E4F0] dark:bg-[#1E3A5F] text-[#08223D] dark:text-[#93C5FD]'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#0284C7] text-white tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#CBD5E1] dark:border-[#334155] space-y-1.5">
          {/* Storage Sync Card */}
          <div className="px-3 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B111A] border border-[#E2E8F0] dark:border-[#1E293B] text-xs space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#0F3B66] dark:text-[#93C5FD] truncate">
                {drive.syncing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                )}
                <span className="truncate">
                  {drive.syncing
                    ? 'جاري الحفظ...'
                    : drive.syncMode === 'local'
                      ? 'حفظ محلي تلقائي'
                      : 'محفوظ في Drive'}
                </span>
              </span>

              <button
                type="button"
                onClick={() => void syncNow()}
                title="مزامنة الآن"
                className="p-1 rounded hover:bg-[#E2E8F0] dark:hover:bg-[#1E293B] text-[#475569] dark:text-[#94A3B8] cursor-pointer"
              >
                <FolderSync className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] truncate" title={DRIVE_FOLDER_NAME}>
              {drive.syncMode === 'local' ? (
                <span>الحفظ في الخلفية بدون تسجيل دخول</span>
              ) : (
                <>
                  المجلد: <strong>{DRIVE_FOLDER_NAME}</strong>
                </>
              )}
            </div>

            {drive.folderUrl ? (
              <a
                href={drive.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0284C7] hover:underline"
              >
                <ExternalLink className="w-3 h-3" />
                <span>فتح المجلد في Google Drive</span>
              </a>
            ) : (
              drive.syncMode === 'local' && (
                <button
                  type="button"
                  onClick={() => navigate({ name: 'settings' })}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0284C7] hover:underline cursor-pointer"
                >
                  <FolderSync className="w-3 h-3" />
                  <span>تفعيل الحفظ التلقائي على Drive</span>
                </button>
              )
            )}
          </div>

          {user && drive.syncMode === 'oauth' && (
            <div className="px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B111A] text-xs">
              <div className="font-bold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                {user.displayName || 'حساب جوجل'}
              </div>
              <div className="text-[11px] text-[#64748B] truncate" dir="ltr">
                {user.email}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-sm font-semibold text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] transition-colors cursor-pointer"
          >
            {settings.darkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{settings.darkTheme ? 'الوضع الفاتح' : 'الوضع الداكن'}</span>
          </button>

          {user && drive.syncMode === 'oauth' && (
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-sm font-semibold text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-red-950/50 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>فصل حساب Drive</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-20 lg:pb-0">
        {drive.syncError && (
          <div className="bg-[#FEE2E2] border-b border-[#FCA5A5] text-[#991B1B] px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 no-print">
            <span>{drive.syncError}</span>
            <button
              type="button"
              onClick={() => void syncNow()}
              className="px-3 py-1 rounded-lg bg-[#DC2626] text-white font-bold cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        )}
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="تنقل الهاتف"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#131D2A]/95 backdrop-blur-sm border-t border-[#CBD5E1] dark:border-[#334155] grid grid-cols-4 no-print"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.key);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.target)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors cursor-pointer ${
                active
                  ? 'text-[#0F3B66] dark:text-[#93C5FD]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute -top-1.5 -left-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#0284C7] text-white text-[10px] leading-4 text-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="truncate max-w-full px-1">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
