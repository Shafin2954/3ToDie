/** Tiny synthesized sound effects — no audio files needed. */
export type SoundKind = "move" | "capture" | "check" | "out" | "win";

let ctx: AudioContext | null = null;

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
      tone(ac, 520, 0, 0.07, 0.12, "triangle");
      tone(ac, 260, 0, 0.09, 0.08);
      break;
    case "capture":
      tone(ac, 330, 0, 0.1, 0.16, "triangle");
      tone(ac, 165, 0.01, 0.14, 0.12);
      break;
    case "check":
      tone(ac, 880, 0, 0.12, 0.08, "sine");
      tone(ac, 1320, 0.07, 0.16, 0.06, "sine");
      break;
    case "out":
      tone(ac, 392, 0, 0.18, 0.1, "sine");
      tone(ac, 294, 0.12, 0.26, 0.1, "sine");
      break;
    case "win":
      [523, 659, 784, 1047].forEach((f, i) => tone(ac, f, i * 0.1, 0.35, 0.08, "sine"));
      break;
  }
}
