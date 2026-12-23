import { useLiveQuery } from 'dexie-react-hooks';
import {
  Home,
  Moon,
  PackageCheck,
  RefreshCw,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { db } from '../../data/local/AppDatabase';
import type { AppSettings } from '../../domain/model/Models';
import { navigate, type Route } from '../../lib/router';

interface AppShellProps {
  route: Route;
  settings: AppSettings;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

export function AppShell({ route, settings, onToggleTheme, children }: AppShellProps) {
  const resentCount = useLiveQuery(() => db.resent_parcels.count(), []) ?? 0;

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
      {/* Desktop RTL Sidebar (Right edge) */}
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
              فرز وتدقيق طرود ورواجع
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

        <div className="p-3 border-t border-[#CBD5E1] dark:border-[#334155]">
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              {settings.darkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span>{settings.darkTheme ? 'الوضع الفاتح' : 'الوضع الداكن'}</span>
            </span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-20 lg:pb-0">{children}</main>

      {/* Mobile Bottom Navigation Bar */}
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
