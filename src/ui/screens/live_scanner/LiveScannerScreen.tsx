import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CameraOff,
  Download,
  Flashlight,
  FolderPlus,
  Keyboard,
  LayoutDashboard,
  RefreshCw,
  ScanBarcode,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react';
import { db } from '../../../data/local/AppDatabase';
import {
  computeSessionStats,
  undoLastScan,
  verifyCode,
} from '../../../data/repository/ParcelRepository';
import {
  ConfidenceLevel,
  ScanMethod,
  ScanSource,
  VerificationStatus,
} from '../../../domain/model/Enums';
import type { AppSettings, VerifyResult } from '../../../domain/model/Models';
import { buildResentMap, findResentMatch } from '../../../domain/parser/ResentAndSearchHelper';
import { formatTimeAr } from '../../../domain/parser/TextCleanupHelper';
import { decodeCanvas360 } from '../../../domain/scanner/BarcodeDecoderEngine';
import {
  captureCompressedJpeg,
  downloadSessionPhotosAsZip,
} from '../../../domain/scanner/ScanPhotoStorage';
import {
  playErrorFeedback,
  playSuccessFeedback,
} from '../../../domain/scanner/SoundVibrationHelper';
import { navigate } from '../../../lib/router';
import {
  ArabicTopBar,
  BigResultBanner,
  manifestGroupColor,
} from '../../components/CommonComponents';

interface LiveScannerScreenProps {
  sessionId: number;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export function LiveScannerScreen({
  sessionId,
  settings,
  onUpdateSettings,
}: LiveScannerScreenProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafTimerRef = useRef<number | null>(null);
  const lastCodeRef = useRef<string>('');
  const sameCountRef = useRef<number>(0);
  const lastVerifiedAtRef = useRef<number>(0);
  const lastVerifiedCodeRef = useRef<string>('');
  const busyRef = useRef<boolean>(false);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomSupported, setZoomSupported] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [lastResult, setLastResult] = useState<VerifyResult | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [zipBusy, setZipBusy] = useState(false);

  const session = useLiveQuery(() => db.sessions.get(sessionId), [sessionId]);
  const groups =
    useLiveQuery(
      () => db.manifest_groups.where('sessionId').equals(sessionId).sortBy('sortOrder'),
      [sessionId]
    ) ?? [];
  const items =
    useLiveQuery(
      () => db.manifest_items.where('sessionId').equals(sessionId).toArray(),
      [sessionId]
    ) ?? [];
  const scans =
    useLiveQuery(
      () =>
        db.scan_records
          .where('sessionId')
          .equals(sessionId)
          .reverse()
          .sortBy('timestamp'),
      [sessionId]
    ) ?? [];
  const resentParcels = useLiveQuery(() => db.resent_parcels.toArray(), []) ?? [];

  const resentMap = useMemo(() => buildResentMap(resentParcels), [resentParcels]);
  const stats = useMemo(
    () => computeSessionStats(session, items, scans, resentMap),
    [session, items, scans, resentMap]
  );
  const photosCount = useMemo(
    () => scans.filter((s) => Boolean(s.imageUri)).length,
    [scans]
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 2600);
  };

  const handleVerifiedCode = useCallback(
    async (
      code: string,
      source: ScanSource,
      method: ScanMethod,
      confidence: ConfidenceLevel,
      imageUri: string | null
    ) => {
      const res = await verifyCode({
        sessionId,
        rawCode: code,
        source,
        method,
        confidence,
        imageUri,
      });
      setLastResult(res);
      if (res.status === VerificationStatus.VERIFIED) {
        playSuccessFeedback(settings.soundEnabled, settings.vibrationEnabled);
      } else {
        playErrorFeedback(settings.soundEnabled, settings.vibrationEnabled);
      }
    },
    [sessionId, settings.soundEnabled, settings.vibrationEnabled]
  );

  useEffect(() => {
    let active = true;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('هذا المتصفح لا يدعم تشغيل الكاميرا. استخدم وضع الكاشير أو الإدخال اليدوي.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const track = stream.getVideoTracks()[0];
        if (track && 'getCapabilities' in track) {
          const caps = track.getCapabilities() as {
            torch?: boolean;
            zoom?: { min: number; max: number };
          };
          setTorchSupported(Boolean(caps.torch));
          setZoomSupported(Boolean(caps.zoom && caps.zoom.max > 1));
        }
      } catch {
        setCameraError('تعذر الوصول إلى الكاميرا. تأكد من منح الصلاحية أو استخدم وضع الكاشير السريع.');
      }
    }

    void startCamera();

    const scanLoop = async () => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (
        video &&
        canvas &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        !busyRef.current
      ) {
        const now = Date.now();
        const scale = video.videoWidth > 960 ? 960 / video.videoWidth : 1;
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const decoded = decodeCanvas360(canvas, true);
          if (decoded && decoded.code) {
            if (decoded.code === lastCodeRef.current) {
              sameCountRef.current += 1;
            } else {
              lastCodeRef.current = decoded.code;
              sameCountRef.current = 1;
            }

            const needed = Math.max(1, settings.framesToConfirm);
            const cooldownOk =
              decoded.code !== lastVerifiedCodeRef.current ||
              now - lastVerifiedAtRef.current >= settings.cooldownMs;

            if (sameCountRef.current >= needed && cooldownOk) {
              busyRef.current = true;
              sameCountRef.current = 0;
              lastVerifiedAtRef.current = now;
              lastVerifiedCodeRef.current = decoded.code;
              const photo = settings.saveScanPhotos
                ? captureCompressedJpeg(video, 800, 0.65)
                : null;
              await handleVerifiedCode(
                decoded.code,
                ScanSource.CAMERA,
                decoded.method,
                decoded.confidence,
                photo
              );
              busyRef.current = false;
            }
          }
        }
      }
      if (active) {
        rafTimerRef.current = window.setTimeout(scanLoop, 220);
      }
    };

    rafTimerRef.current = window.setTimeout(scanLoop, 500);

    return () => {
      active = false;
      if (rafTimerRef.current !== null) clearTimeout(rafTimerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [
    handleVerifiedCode,
    settings.cooldownMs,
    settings.framesToConfirm,
    settings.saveScanPhotos,
  ]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      showToast('الفلاش غير مدعوم على هذا الجهاز.');
    }
  };

  const cycleZoom = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = zoomLevel >= 2 ? 1 : 2;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: next } as MediaTrackConstraintSet],
      });
      setZoomLevel(next);
    } catch {
      // ignore
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    await handleVerifiedCode(
      manualInput.trim(),
      ScanSource.MANUAL,
      ScanMethod.MANUAL,
      ConfidenceLevel.CONFIRMED,
      null
    );
    setManualInput('');
    setManualOpen(false);
  };

  const handleUndo = async () => {
    const undone = await undoLastScan(sessionId);
    if (undone) {
      setLastResult(null);
      showToast(`تم التراجع عن آخر مسحة: ${undone.code}`);
    } else {
      showToast('لا توجد مسحات للتراجع عنها.');
    }
  };

  const handleExportPhotosZip = async () => {
    setZipBusy(true);
    try {
      const count = await downloadSessionPhotosAsZip(session?.name || `session_${sessionId}`, scans);
      showToast(count > 0 ? `تم تحميل ${count} صورة توثيق.` : 'لا توجد صور محفوظة لهذه الجلسة.');
    } finally {
      setZipBusy(false);
    }
  };

  const itemByWaybill = useMemo(() => {
    const m = new Map<string, typeof items[number]>();
    for (const it of items) {
      m.set(`${it.manifestGroupId}:${it.waybillNumber}`, it);
    }
    return m;
  }, [items]);

  return (
    <div className="min-h-full">
      <ArabicTopBar
        title={session?.name || 'الماسح المباشر بالكاميرا'}
        subtitle={`قراءة 360° · واصل ${stats.verifiedCount} / ${stats.totalManifestItems}`}
        onBack={() => navigate({ name: 'dashboard', sessionId })}
        actions={
          <>
            <button
              type="button"
              onClick={() => onUpdateSettings({ soundEnabled: !settings.soundEnabled })}
              aria-label={settings.soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
              title={settings.soundEnabled ? 'كتم الصوت' : 'تشغيل الصوت'}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9] cursor-pointer"
            >
              {settings.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-[#DC2626]" />}
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: 'cashier', sessionId })}
              title="التبديل إلى وضع الكاشير السريع"
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#E0F2FE] dark:bg-sky-950 border border-[#0284C7] text-[#075985] dark:text-sky-300 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <ScanBarcode className="w-4 h-4" />
              <span className="hidden sm:inline">كاشير</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: 'import-mixed', sessionId })}
              title="إضافة كشف PDF آخر أثناء المسح"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#CBD5E1] dark:border-[#334155] text-[#0F3B66] dark:text-[#93C5FD] cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigate({ name: 'dashboard', sessionId })}
              title="لوحة النتائج"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[#0F3B66] text-white cursor-pointer"
            >
              <LayoutDashboard className="w-4 h-4" />
            </button>
          </>
        }
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 space-y-4">
        {toastMsg && (
          <div className="rounded-xl bg-[#0F3B66] text-white px-4 py-2.5 text-sm font-semibold text-center">
            {toastMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Camera viewport + banner */}
          <div className="lg:col-span-7 space-y-4">
            <BigResultBanner result={lastResult} isMixed={groups.length > 1} />

            <div className="relative overflow-hidden rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-[#0B111A] aspect-[4/3] sm:aspect-[16/10]">
              {cameraError ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-200 gap-3">
                  <CameraOff className="w-10 h-10 text-slate-400" />
                  <p className="text-sm font-semibold max-w-sm">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'cashier', sessionId })}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] text-white text-sm font-bold cursor-pointer"
                  >
                    <ScanBarcode className="w-4 h-4" />
                    <span>الانتقال إلى وضع الكاشير</span>
                  </button>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="w-full h-full object-cover"
                  />
                  {/* Aiming reticle overlay */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
                    <div className="w-64 sm:w-80 h-40 sm:h-48 border-2 border-[#38BDF8] rounded-2xl shadow-[0_0_0_9999px_rgba(11,17,26,0.45)]" />
                    <span className="mt-4 px-3 py-1 rounded-full bg-slate-950/75 text-white text-xs font-semibold">
                      وجّه المربع نحو الباركود أو الـ QR أسفل ملصق الطرد
                    </span>
                  </div>
                </>
              )}
              <canvas ref={canvasRef} className="hidden" />
            </div>

            {/* Camera Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold cursor-pointer ${
                    torchOn
                      ? 'bg-[#F59E0B] border-[#F59E0B] text-slate-950'
                      : 'bg-white dark:bg-[#131D2A] border-[#CBD5E1] dark:border-[#334155] text-[#0F172A] dark:text-[#F1F5F9]'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                  <span>{torchOn ? 'إطفاء الفلاش' : 'الفلاش'}</span>
                </button>
              )}

              {zoomSupported && (
                <button
                  type="button"
                  onClick={cycleZoom}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                  <span className="tabular-nums">تكبير {zoomLevel}×</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setManualOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] text-xs sm:text-sm font-bold cursor-pointer"
              >
                <Keyboard className="w-4 h-4" />
                <span>إدخال يدوي</span>
              </button>

              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B] text-xs sm:text-sm font-bold cursor-pointer"
              >
                <Undo2 className="w-4 h-4" />
                <span>تراجع عن آخر مسحة</span>
              </button>

              {photosCount > 0 && (
                <button
                  type="button"
                  disabled={zipBusy}
                  onClick={handleExportPhotosZip}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{zipBusy ? 'جاري التجهيز...' : `حفظ الصور ZIP (${photosCount})`}</span>
                </button>
              )}
            </div>

            {manualOpen && (
              <form
                onSubmit={handleManualSubmit}
                className="flex items-center gap-2 p-3 rounded-xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A]"
              >
                <input
                  type="text"
                  dir="ltr"
                  autoFocus
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="أدخل رقم الوصل..."
                  className="flex-1 h-10 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFC] dark:bg-[#0B111A] text-sm text-right font-mono"
                />
                <button
                  type="submit"
                  className="h-10 px-5 rounded-lg bg-[#0F3B66] text-white text-sm font-bold cursor-pointer"
                >
                  تحقق
                </button>
              </form>
            )}
          </div>

          {/* Recent Scans Strip */}
          <aside className="lg:col-span-5 rounded-2xl border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#131D2A] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#CBD5E1] dark:border-[#334155] flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                سجل المسح الأخير ({scans.length})
              </h2>
              <span className="text-xs font-bold text-[#0F3B66] dark:text-[#93C5FD] tabular-nums">
                {stats.progressPercent}% مكتمل
              </span>
            </div>

            <div className="max-h-[480px] overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-[#1E293B]">
              {scans.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                  لم يتم مسح أي طرد في هذه الجلسة بعد.
                </div>
              ) : (
                scans.slice(0, 30).map((s) => {
                  const matched = s.matchedWaybill
                    ? itemByWaybill.get(`${s.manifestGroupId}:${s.matchedWaybill}`)
                    : undefined;
                  const group = groups.find((g) => g.id === s.manifestGroupId);
                  const rp = findResentMatch(s.code, resentMap);
                  const isOk = s.status === VerificationStatus.VERIFIED;
                  return (
                    <div key={s.id} className="px-4 py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm ltr-isolate text-[#0F172A] dark:text-[#F1F5F9]">
                            {s.code}
                          </span>
                          {groups.length > 1 && group && (
                            <span
                              className="px-2 py-0.5 rounded text-[10px] font-bold text-white"
                              style={{ backgroundColor: manifestGroupColor(group.colorIndex) }}
                            >
                              #{group.manifestNumber || group.id}
                            </span>
                          )}
                          {rp && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#0284C7]">
                              <RefreshCw className="w-3 h-3" /> معاد إرساله
                            </span>
                          )}
                        </div>
                        {matched?.seller && (
                          <div className="text-xs font-semibold text-[#0F3B66] dark:text-[#93C5FD] truncate">
                            {matched.seller}
                          </div>
                        )}
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
                          {formatTimeAr(s.timestamp)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
                          isOk
                            ? 'bg-[#DCFCE7] text-[#166534]'
                            : s.status === VerificationStatus.EXTRA
                              ? 'bg-[#FEE2E2] text-[#991B1B]'
                              : 'bg-[#F1F5F9] text-[#475569]'
                        }`}
                      >
                        {isOk ? 'موجود' : s.status === VerificationStatus.EXTRA ? 'غير بالقائمة' : 'غير مقروء'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
