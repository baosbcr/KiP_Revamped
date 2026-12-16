// TV sound effects. Placeholders made in code until real ones are picked (João, 2026-12-16: "we can choose the sfx
// later"). Browsers only allow sound after a click on the page, so the context starts on the first one (the host
// clicks Start anyway).
let ctx: AudioContext | undefined;
let noise: AudioBuffer | undefined;

function unlock() {
  ctx ??= new AudioContext();
  void ctx.resume();
  if (!noise) {
    noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.05), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
}
for (const e of ['pointerdown', 'keydown']) addEventListener(e, unlock);

/** For checking from the console: 'none' until the first click, then the audio context's state. */
export const audioState = () => ctx?.state ?? 'none';

/**
 * One flip of a counting clock: a short, dry click, like a relay or a flap card dropping. Each one a little different,
 * so a run of them doesn't buzz.
 */
export function flip(loud = 1) {
  if (!ctx || ctx.state !== 'running' || !noise) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1800 + Math.random() * 1400;
  band.Q.value = 3;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.5 * loud, t + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03 + Math.random() * 0.015);
  src.connect(band).connect(gain).connect(ctx.destination);
  src.start(t, Math.random() * 0.01);
  src.stop(t + 0.05);
}

/** A clock landing on a score: a lower, fuller clunk. */
export function clunk() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(220, t);
  osc.frequency.exponentialRampToValueAtTime(90, t + 0.12);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.35, t + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.18);
  flip(0.8);
}
