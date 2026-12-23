import { RotateCcw } from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../../data/local/PreferencesManager';
import type { AppSettings } from '../../../domain/model/Models';
import { navigate } from '../../../lib/router';
import { ArabicTopBar } from '../../components/CommonComponents';

interface SettingsScreenProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export function SettingsScreen({ settings, onUpdateSettings }: SettingsScreenProps) {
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

        {/* Appearance & Photos (9–11) */}
        <section className="rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#0F3B66] dark:text-[#93C5FD] mb-2">
            المظهر وصور التوثيق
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

          <label className="flex items-center justify-between gap-4 py-1 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-3 cursor-pointer">
            <div>
              <div className="text-sm font-semibold">10. حفظ صور التوثيق عند المسح بالكاميرا</div>
              <div className="text-xs text-[#64748B]">تُضغط الصور وتُحفظ محلياً (لا تنطبق على وضع الكاشير)</div>
            </div>
            <input
              type="checkbox"
              checked={settings.saveScanPhotos}
              onChange={(e) => onUpdateSettings({ saveScanPhotos: e.target.checked })}
              className="w-5 h-5 accent-[#0F3B66]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-1 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-3 cursor-pointer">
            <div>
              <div className="text-sm font-semibold">
                11. تنزيل/حفظ الصور تلقائياً على الجهاز عند انتهاء الكشف
              </div>
              <div className="text-xs text-[#64748B]">تجهيز أرشيف صور التوثيق للتحميل السريع</div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoSavePhotosToPhone}
              onChange={(e) => onUpdateSettings({ autoSavePhotosToPhone: e.target.checked })}
              className="w-5 h-5 accent-[#0F3B66]"
            />
          </label>
        </section>
      </div>
    </div>
  );
}
