// Built-in Web Audio API notification chime with cross-browser autoplay unlock.

type AudioCtxConstructor = typeof AudioContext;

let sharedCtx: AudioContext | null = null;
let unlockRegistered = false;
let lastPlayedAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & { webkitAudioContext?: AudioCtxConstructor };
  const Ctor = window.AudioContext || win.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

/**
 * Unlocks Web Audio on the user's first pointer/key interaction so incoming
 * real-time notifications can play cleanly on mobile and desktop browsers.
 */
export function initNotificationAudioUnlock(): () => void {
  if (typeof window === 'undefined' || unlockRegistered) {
    return () => undefined;
  }
  unlockRegistered = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') cleanup();
        })
        .catch(() => undefined);
    } else if (ctx.state === 'running') {
      cleanup();
    }
  };

  const cleanup = () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    window.removeEventListener('touchstart', unlock);
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });

  return () => {
    cleanup();
    unlockRegistered = false;
  };
}

/**
 * Plays a pleasant two-tone notification chime using Web Audio API.
 * Debounced to prevent overlapping chimes if multiple records arrive together.
 */
export async function playNotificationChime(): Promise<void> {
  const nowMs = Date.now();
  if (nowMs - lastPlayedAt < 600) return;
  lastPlayedAt = nowMs;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    if (ctx.state !== 'running') return;

    const start = ctx.currentTime + 0.02;
    const notes: Array<{ freq: number; offset: number; duration: number }> = [
      { freq: 659.25, offset: 0, duration: 0.18 }, // E5
      { freq: 987.77, offset: 0.11, duration: 0.34 }, // B5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, start + note.offset);

      gain.gain.setValueAtTime(0.0001, start + note.offset);
      gain.gain.exponentialRampToValueAtTime(0.18, start + note.offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.offset + note.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start + note.offset);
      osc.stop(start + note.offset + note.duration + 0.02);
    }
  } catch {
    // Gracefully ignore blocked autoplay environments
  }
}
