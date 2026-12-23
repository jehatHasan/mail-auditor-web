import type { AppSettings } from '../../domain/model/Models';

const SETTINGS_KEY = 'parcel_checker_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  minWaybillLength: 4,
  maxWaybillLength: 12,
  extractionRegex: '\\b\\d{4,12}\\b',
  soundEnabled: true,
  vibrationEnabled: true,
  cooldownMs: 1200,
  framesToConfirm: 2,
  singleLabelPerImage: true,
  darkTheme: false,
  saveScanPhotos: true,
  autoSavePhotosToPhone: true,
};

export function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      minWaybillLength:
        typeof parsed.minWaybillLength === 'number'
          ? Math.max(1, Math.min(24, parsed.minWaybillLength))
          : DEFAULT_SETTINGS.minWaybillLength,
      maxWaybillLength:
        typeof parsed.maxWaybillLength === 'number'
          ? Math.max(4, Math.min(32, parsed.maxWaybillLength))
          : DEFAULT_SETTINGS.maxWaybillLength,
      extractionRegex:
        typeof parsed.extractionRegex === 'string' && parsed.extractionRegex.trim()
          ? parsed.extractionRegex
          : DEFAULT_SETTINGS.extractionRegex,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_SETTINGS.soundEnabled,
      vibrationEnabled:
        typeof parsed.vibrationEnabled === 'boolean'
          ? parsed.vibrationEnabled
          : DEFAULT_SETTINGS.vibrationEnabled,
      cooldownMs:
        typeof parsed.cooldownMs === 'number'
          ? Math.max(200, Math.min(5000, parsed.cooldownMs))
          : DEFAULT_SETTINGS.cooldownMs,
      framesToConfirm:
        typeof parsed.framesToConfirm === 'number'
          ? Math.max(1, Math.min(5, parsed.framesToConfirm))
          : DEFAULT_SETTINGS.framesToConfirm,
      singleLabelPerImage:
        typeof parsed.singleLabelPerImage === 'boolean'
          ? parsed.singleLabelPerImage
          : DEFAULT_SETTINGS.singleLabelPerImage,
      darkTheme:
        typeof parsed.darkTheme === 'boolean' ? parsed.darkTheme : DEFAULT_SETTINGS.darkTheme,
      saveScanPhotos:
        typeof parsed.saveScanPhotos === 'boolean'
          ? parsed.saveScanPhotos
          : DEFAULT_SETTINGS.saveScanPhotos,
      autoSavePhotosToPhone:
        typeof parsed.autoSavePhotosToPhone === 'boolean'
          ? parsed.autoSavePhotosToPhone
          : DEFAULT_SETTINGS.autoSavePhotosToPhone,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(next: AppSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    applyThemeClass(next.darkTheme);
  } catch {
    // Ignore storage write errors
  }
}

export function applyThemeClass(dark: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', dark);
}
