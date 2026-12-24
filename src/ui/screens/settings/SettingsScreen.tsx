import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderSync,
  Loader2,
  LogOut,
  RotateCcw,
} from 'lucide-react';
import { APPS_SCRIPT_CODE } from '../../../data/drive/appsScriptTemplate';
import { DRIVE_FOLDER_NAME } from '../../../data/drive/GoogleDriveClient';
import { DEFAULT_SETTINGS } from '../../../data/local/PreferencesManager';
import type { AppSettings } from '../../../domain/model/Models';
import { useAuth } from '../../../lib/FirebaseContext';
import { navigate } from '../../../lib/router';
import { useDriveState } from '../../../lib/useFirestoreData';
import { ArabicTopBar } from '../../components/CommonComponents';

interface SettingsScreenProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export function SettingsScreen({ settings, onUpdateSettings }: SettingsScreenProps) {
  const drive = useDriveState();
  const { user, signingIn, authNotice, signInWithGoogle, logout, syncNow } = useAuth();
  const [copied, setCopied] = useState(false);

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored if clipboard blocked.
    }
  };

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title="الإعدادات"
        subtitle="تُحفظ التعديلات تلقائياً في المتصفح"
        onBack={() => navigate({ name: 'home' })}
        actions={
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...DEFAULT_SETTINGS })}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-xs font-bold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الافتراضي</span>
          </button>
        }
      />

      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Waybill Extraction Rules (1–3) */}
        <section className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#0F3B66] dark:text-[#93C5FD]">
            قواعد استخراج رقم الوصل
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold mb-1.5">
                1. الحد الأدنى لطول رقم الوصل
              </label>
              <input
                type="number"
                min={1}
                max={24}
                value={settings.minWaybillLength}
                onChange={(e) =>
                  onUpdateSettings({
                    minWaybillLength: Math.max(1, parseInt(e.target.value, 10) || 4),
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1.5">
                2. الحد الأقصى لطول رقم الوصل
              </label>
              <input
                type="number"
                min={4}
                max={32}
                value={settings.maxWaybillLength}
                onChange={(e) =>
                  onUpdateSettings({
                    maxWaybillLength: Math.max(4, parseInt(e.target.value, 10) || 12),
                  })
                }
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold mb-1.5">
                3. نمط استخراج رقم الوصل (Regex)
              </label>
              <input
                type="text"
                dir="ltr"
                value={settings.extractionRegex}
                onChange={(e) => onUpdateSettings({ extractionRegex: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] font-mono text-sm text-right"
              />
            </div>
          </div>
        </section>

        {/* Scanning Behavior (4–8) */}
        <section className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#0F3B66] dark:text-[#93C5FD]">
            سلوك الماسح والتنبيهات
          </h2>

          <div className="space-y-3">
            <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
              <div>
                <div className="text-sm font-semibold">4. تشغيل صوت التنبيه عند المسح</div>
                <div className="text-xs text-[#64748B]">نغمة نجاح للواصل ونغمة تنبيه للغير موجود</div>
              </div>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => onUpdateSettings({ soundEnabled: e.target.checked })}
                className="w-5 h-5 accent-[#0F3B66]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 py-1 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-3 cursor-pointer">
              <div>
                <div className="text-sm font-semibold">5. الاهتزاز عند المسح الناجح</div>
                <div className="text-xs text-[#64748B]">في الأجهزة المحمولة الداعمة للاهتزاز</div>
              </div>
              <input
                type="checkbox"
                checked={settings.vibrationEnabled}
                onChange={(e) => onUpdateSettings({ vibrationEnabled: e.target.checked })}
                className="w-5 h-5 accent-[#0F3B66]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#E2E8F0] dark:border-[#1E293B]">
              <div>
                <label className="block text-xs font-bold mb-1.5">
                  6. زمن التهدئة بين المسحات (مللي ثانية)
                </label>
                <input
                  type="number"
                  step={100}
                  min={200}
                  max={5000}
                  value={settings.cooldownMs}
                  onChange={(e) =>
                    onUpdateSettings({
                      cooldownMs: Math.max(200, parseInt(e.target.value, 10) || 1200),
                    })
                  }
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1.5">
                  7. عدد الإطارات المتطابقة لتأكيد القراءة
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={settings.framesToConfirm}
                  onChange={(e) =>
                    onUpdateSettings({
                      framesToConfirm: Math.max(
                        1,
                        Math.min(5, parseInt(e.target.value, 10) || 2)
                      ),
                    })
                  }
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm tabular-nums"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-4 py-1 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-3 cursor-pointer">
              <div>
                <div className="text-sm font-semibold">
                  8. وصل رئيسي واحد لكل صورة (تجاهل الملصقات الخلفية)
                </div>
                <div className="text-xs text-[#64748B]">يمنع قراءة باركودات الطرود المجاورة في الخلفية</div>
              </div>
              <input
                type="checkbox"
                checked={settings.singleLabelPerImage}
                onChange={(e) => onUpdateSettings({ singleLabelPerImage: e.target.checked })}
                className="w-5 h-5 accent-[#0F3B66]"
              />
            </label>
          </div>
        </section>

        {/* Appearance & Background Cloud Storage (9) */}
        <section className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#0F3B66] dark:text-[#93C5FD]">
            المظهر والتخزين التلقائي
          </h2>

          <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
            <div>
              <div className="text-sm font-semibold">9. المظهر الداكن</div>
              <div className="text-xs text-[#64748B]">تفعيل لوحة الألوان الداكنة للعمل المريح ليلاً</div>
            </div>
            <input
              type="checkbox"
              checked={settings.darkTheme}
              onChange={(e) => onUpdateSettings({ darkTheme: e.target.checked })}
              className="w-5 h-5 accent-[#0F3B66]"
            />
          </label>

          {/* Current Sync Status */}
          <div className="border-t border-[#E2E8F0] dark:border-[#1E293B] pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B111A] border border-[#E2E8F0] dark:border-[#1E293B] p-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD]">
                {drive.syncing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                )}
                <span>
                  {drive.syncMode === 'apps_script'
                    ? `مفعّل: حفظ تلقائي في مجلد «${DRIVE_FOLDER_NAME}» بدون تسجيل دخول`
                    : drive.syncMode === 'oauth'
                      ? `مرتبط مباشرة بحساب Google Drive (${user?.email || ''})`
                      : 'الحالة الحالية: يفتح الموقع للجميع مع حفظ تلقائي محلي في الخلفية'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {drive.folderUrl && (
                  <a
                    href={drive.folderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E0F2FE] text-[#075985] text-[11px] font-bold hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>فتح المجلد</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-[11px] font-bold cursor-pointer"
                >
                  <FolderSync className="w-3 h-3" />
                  <span>مزامنة</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
              تم إلغاء ميزة حفظ الصور نهائياً لتخفيف الحجم وتسريع العمل. جميع البيانات نصية فقط
              (ملف JSON خفيف داخل مجلد <strong>«{DRIVE_FOLDER_NAME}»</strong>).
            </p>

            {/* Unattended Apps Script Guide */}
            <div className="rounded-xl bg-[#E0F2FE]/50 dark:bg-sky-950/30 border border-[#7DD3FC] dark:border-sky-800 p-4 space-y-3 text-xs text-[#075985] dark:text-sky-200">
              <div className="font-bold">
                تفعيل الحفظ التلقائي على حسابك (samyan.fotocopy@gmail.com) بدون تسجيل دخول للزوار:
              </div>
              <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                <li>
                  افتح{' '}
                  <a
                    href="https://script.google.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-bold"
                  >
                    script.google.com
                  </a>{' '}
                  بحسابك ثم اضغط <strong>New project</strong>.
                </li>
                <li>امسح الكود الموجود والصق الكود التالي ثم اضغط حفظ.</li>
                <li>
                  اضغط <strong>Deploy ← New deployment ← Web app</strong> واختر:{' '}
                  <strong>Execute as: Me</strong> و<strong>Who has access: Anyone</strong>.
                </li>
                <li>
                  انسخ الرابط الناتج وأضفه في لوحة الأسرار (Secrets) باسم{' '}
                  <code dir="ltr" className="px-1.5 py-0.5 rounded bg-white/70 dark:bg-black/30 font-mono">
                    GOOGLE_APPS_SCRIPT_URL
                  </code>
                  .
                </li>
              </ol>

              <button
                type="button"
                onClick={() => void handleCopyScript()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F3B66] text-white font-bold text-xs cursor-pointer hover:bg-[#08223D]"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'تم نسخ كود Google Apps Script' : 'نسخ كود Google Apps Script'}</span>
              </button>
            </div>

            {authNotice && (
              <div className="rounded-xl bg-[#FEF3C7] border border-[#FCD34D] text-[#92400E] px-3 py-2 text-xs font-semibold">
                {authNotice}
              </div>
            )}

            {/* Optional Direct OAuth Link */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {user && drive.syncMode === 'oauth' ? (
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#FCA5A5] text-[#DC2626] text-xs font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>فصل الربط المباشر</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#0B111A] text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {signingIn ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FolderSync className="w-3.5 h-3.5" />
                  )}
                  <span>ربط مباشر اختياري بحساب Google Drive</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
