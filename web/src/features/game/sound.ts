import type { GameActionSound } from './types';

type AudioCtor = new () => AudioContext;

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor =
    (window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor })
      .AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!ctor) return null;
  try {
    if (!sharedCtx) sharedCtx = new ctor();
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume?.().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

const RECIPES: Readonly<Record<GameActionSound, readonly number[]>> = {
  light: [440, 554.37],
  seek: [587.33, 880],
  keepsake: [523.25, 659.25, 783.99],
  echo: [392, 523.25, 783.99, 1046.5],
  collect: [493.88, 659.25, 987.77],
};

// Pure Web Audio API procedural chimes. Muted by default at the caller level,
// lazy AudioContext creation on gesture, and graceful no-op in jsdom/SSR.
export function playChime(kind: GameActionSound, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx || typeof ctx.createOscillator !== 'function' || typeof ctx.createGain !== 'function') {
    return;
  }
  const notes = RECIPES[kind];
  const base = ctx.currentTime;
  try {
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'echo' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, base + idx * 0.085);
      gain.gain.setValueAtTime(0.0001, base + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.045, base + idx * 0.085 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, base + idx * 0.085 + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + idx * 0.085);
      osc.stop(base + idx * 0.085 + 0.45);
    });
  } catch {
    // Ignore audio errors on restricted devices or headless environments.
  }
}
