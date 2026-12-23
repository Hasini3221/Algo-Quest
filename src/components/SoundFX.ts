// Lightweight synthesized audio feedback using the browser Web Audio API.
let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.05, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
  vol.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
  vol.gain.exponentialRampToValueAtTime(gain, ctx.currentTime + delay + 0.015);
  vol.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + duration);
  osc.connect(vol);
  vol.connect(ctx.destination);
  osc.start(ctx.currentTime + delay);
  osc.stop(ctx.currentTime + delay + duration + 0.02);
}

export const soundFx = {
  roll() {
    playTone(280, 0.07, 'triangle', 0.05, 0);
    playTone(340, 0.07, 'triangle', 0.05, 0.08);
    playTone(420, 0.09, 'triangle', 0.06, 0.16);
  },
  correct() {
    playTone(523.25, 0.18, 'sine', 0.06, 0);
    playTone(659.25, 0.2, 'sine', 0.06, 0.1);
    playTone(783.99, 0.28, 'sine', 0.06, 0.2);
  },
  wrong() {
    playTone(240, 0.18, 'triangle', 0.05, 0);
    playTone(190, 0.26, 'triangle', 0.05, 0.12);
  },
  bonus() {
    playTone(587.33, 0.14, 'sine', 0.05, 0);
    playTone(880, 0.24, 'sine', 0.06, 0.1);
  },
};
