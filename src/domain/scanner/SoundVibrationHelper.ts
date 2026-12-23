let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  frequency: number,
  durationMs: number,
  type: OscillatorType = 'sine',
  volume = 0.16,
  delayMs = 0
): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000 + 0.02);
  } catch {
    // Ignore audio playback errors
  }
}

export function playSuccessFeedback(soundEnabled: boolean, vibrationEnabled: boolean): void {
  if (soundEnabled) {
    playTone(880, 90, 'sine', 0.18, 0);
    playTone(1320, 120, 'sine', 0.18, 95);
  }
  if (vibrationEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(65);
    } catch {
      // Ignore vibration errors
    }
  }
}

export function playErrorFeedback(soundEnabled: boolean, vibrationEnabled: boolean): void {
  if (soundEnabled) {
    playTone(260, 140, 'sawtooth', 0.14, 0);
    playTone(200, 220, 'sawtooth', 0.14, 155);
  }
  if (vibrationEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([120, 60, 120]);
    } catch {
      // Ignore vibration errors
    }
  }
}

export function playWarningFeedback(soundEnabled: boolean, vibrationEnabled: boolean): void {
  if (soundEnabled) {
    playTone(540, 110, 'triangle', 0.15, 0);
    playTone(620, 110, 'triangle', 0.15, 130);
  }
  if (vibrationEnabled && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([80, 40, 80]);
    } catch {
      // Ignore vibration errors
    }
  }
}
