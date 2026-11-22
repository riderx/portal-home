// Synthesized sounds (no audio files needed): warm bell ringtone, reminder chime, listening earcon.
// The WebView is configured with mediaPlaybackRequiresUserGesture=false, so this plays unprompted.

let ctx: AudioContext | null = null;
function ac(): AudioContext | null {
  if (ctx) return ctx;
  const C = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!C) return null;
  try {
    ctx = new C() as AudioContext;
  } catch {
    ctx = null;
  }
  return ctx;
}

function bell(c: AudioContext, at: number, freq: number, dur: number, gain: number, dest: AudioNode) {
  // Additive "bell": fundamental + inharmonic partials with exponential decay.
  const partials: [number, number][] = [
    [1, 1],
    [2.01, 0.45],
    [3.02, 0.22],
    [4.2, 0.12],
  ];
  for (const [mult, amp] of partials) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(freq * mult, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain * amp, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur / mult ** 0.3);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + dur + 0.05);
  }
}

function out(c: AudioContext, volume = 1): AudioNode {
  const comp = c.createDynamicsCompressor();
  const master = c.createGain();
  master.gain.value = volume;
  master.connect(comp).connect(c.destination);
  return master;
}

export function resumeAudio() {
  const c = ac();
  if (c && c.state === "suspended") void c.resume();
}

let ringTimer: number | null = null;
let ringOut: GainNode | null = null;

/** Loud, pleasant two-tone ring (G5–E5 bell pairs) repeating every 3 s until stopRingtone(). */
export function startRingtone() {
  const c = ac();
  if (!c) return;
  resumeAudio();
  stopRingtone();
  ringOut = out(c, 1) as GainNode;
  const once = () => {
    if (!ringOut) return;
    const t0 = c.currentTime + 0.05;
    for (let i = 0; i < 2; i++) {
      bell(c, t0 + i * 0.5, 784, 1.2, 0.5, ringOut);
      bell(c, t0 + i * 0.5 + 0.22, 659, 1.2, 0.45, ringOut);
    }
  };
  once();
  ringTimer = window.setInterval(once, 3000);
}

export function stopRingtone() {
  if (ringTimer != null) clearInterval(ringTimer);
  ringTimer = null;
  if (ringOut) {
    try {
      ringOut.gain.setTargetAtTime(0, ac()!.currentTime, 0.05);
      const n = ringOut;
      setTimeout(() => n.disconnect(), 400);
    } catch {
      /* ignore */
    }
  }
  ringOut = null;
}

/** Gentle 3-note rising chime for reminders. Resolves when done. */
export function playChime(): Promise<void> {
  const c = ac();
  if (!c) return Promise.resolve();
  resumeAudio();
  const o = out(c, 0.9);
  const t0 = c.currentTime + 0.05;
  [523.25, 659.25, 783.99].forEach((f, i) => bell(c, t0 + i * 0.38, f, 1.8, 0.5, o));
  return new Promise((r) => setTimeout(r, 2200));
}

/** Short soft "I'm listening" earcon. */
export function playListenCue() {
  const c = ac();
  if (!c) return;
  resumeAudio();
  const o = out(c, 0.6);
  const t0 = c.currentTime + 0.02;
  bell(c, t0, 880, 0.5, 0.35, o);
  bell(c, t0 + 0.12, 1174.66, 0.6, 0.3, o);
}

/** Play a remote audio file (cloud TTS). Resolves on end or error. */
export function playUrl(url: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const a = new Audio(url);
      a.onended = () => resolve();
      a.onerror = () => resolve();
      const p = a.play();
      if (p && typeof p.catch === "function") p.catch(() => resolve());
    } catch {
      resolve();
    }
  });
}
