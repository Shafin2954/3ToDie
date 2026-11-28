/**
 * Synthesised sound effects — no audio files. The move/capture sounds are a short
 * filtered noise burst plus a low body tone, which gives a wooden "piece on board" knock.
 */
export type SoundKind = "move" | "capture" | "check" | "out" | "win" | "lowtime" | "critical";

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/**
 * Browsers (iOS Safari especially) only allow audio once the page has had a user
 * gesture. Without this, sounds triggered by a bot's move or an opponent's online
 * move would stay silent. Call once at startup.
 */
export function unlockAudioOnFirstGesture() {
  if (typeof window === "undefined") return;
  const unlock = () => {
    const ac = audio();
    if (ac) {
      // Play a silent blip so iOS fully unlocks output.
      const b = ac.createBuffer(1, 1, 22050);
      const src = ac.createBufferSource();
      src.buffer = b;
      src.connect(ac.destination);
      src.start();
    }
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

function noiseBuffer(ac: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === ac.sampleRate) return noise;
  const len = Math.floor(ac.sampleRate * 0.25);
  noise = ac.createBuffer(1, len, ac.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

/** A wooden knock: band-passed noise click plus a quickly decaying low tone. */
function knock(ac: AudioContext, start: number, { pitch, body, gain }: { pitch: number; body: number; gain: number }) {
  const t = ac.currentTime + start;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac);
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = pitch;
  bp.Q.value = 1.4;
  const ng = ac.createGain();
  ng.gain.setValueAtTime(gain, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  src.connect(bp).connect(ng).connect(ac.destination);
  src.start(t);
  src.stop(t + 0.08);

  const osc = ac.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(body * 1.6, t);
  osc.frequency.exponentialRampToValueAtTime(body, t + 0.05);
  const og = ac.createGain();
  og.gain.setValueAtTime(gain * 0.9, t);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  osc.connect(og).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.14);
}

function tone(ac: AudioContext, freq: number, start: number, dur: number, gain: number, type: OscillatorType = "sine") {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ac.currentTime + start);
  g.gain.setValueAtTime(0.0001, ac.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, ac.currentTime + start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + start + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(ac.currentTime + start);
  osc.stop(ac.currentTime + start + dur + 0.02);
}

export function playSound(kind: SoundKind) {
  const ac = audio();
  if (!ac) return;
  switch (kind) {
    case "move":
      knock(ac, 0, { pitch: 1900, body: 190, gain: 0.55 });
      break;
    case "capture":
      knock(ac, 0, { pitch: 1300, body: 150, gain: 0.7 });
      knock(ac, 0.045, { pitch: 2200, body: 210, gain: 0.35 });
      break;
    case "check":
      knock(ac, 0, { pitch: 1900, body: 190, gain: 0.5 });
      tone(ac, 880, 0.04, 0.14, 0.07);
      tone(ac, 1320, 0.11, 0.18, 0.05);
      break;
    case "out":
      knock(ac, 0, { pitch: 1300, body: 150, gain: 0.6 });
      tone(ac, 392, 0.05, 0.18, 0.1);
      tone(ac, 294, 0.17, 0.26, 0.1);
      break;
    case "win":
      [523, 659, 784, 1047].forEach((f, i) => tone(ac, f, i * 0.1, 0.35, 0.08));
      break;
    case "lowtime":
      tone(ac, 988, 0, 0.12, 0.12, "triangle");
      tone(ac, 988, 0.18, 0.12, 0.12, "triangle");
      break;
    case "critical":
      [0, 0.15, 0.3].forEach((s) => tone(ac, 1175, s, 0.1, 0.14, "triangle"));
      break;
  }
}

/** Phone vibration where supported (Android Chrome; iOS ignores it). */
export function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
