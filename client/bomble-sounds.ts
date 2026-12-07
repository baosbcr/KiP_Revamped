// Bomble's sounds. The TV plays only each dog plane's toy propeller buzz (`engine`); the phone plays the rest
// (`phoneBomble`, `phoneBombsDrop`): the dogs' derpy barks, a propeller hum per dog, and a falling-bomb whistle as the
// bombs land on the screen at the move to the question. The buzz and whistle duck under every bark. Each dog keeps
// one voice: one bark sample, at its own pitch. All CC0 from Freesound, in /sounds/ (their HQ previews):
//  - "Small Dog Barking and Sneezing" by bowlingballout and "Small dog bark" by giddster: cut into barks as they load
//    (wherever the sound goes quiet); the long clip plays strips of a few of them in a row, from a random bark;
//  - "Cartoon Propeller (Loop) Small and Fast" by Mish7913: one loop per plane, its pitch and loudness riding the swoops;
//  - "Whizzbang Drop" by SvennSound: only the whistle, cut off before the boom (found by loudness as it loads); the drop
//    plays its falling end.

let ctx: AudioContext | undefined;
let bed: GainNode; // the propellers and whistles go through this, so they can duck under every bark
let master: GainNode; // everything goes through this last: the player's volume setting
let volume = 1;
function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    bed = ctx.createGain();
    bed.connect(master);
    // Browsers keep audio off until someone presses something; the host always does.
    const wake = () => ctx!.resume();
    addEventListener('pointerdown', wake);
    addEventListener('keydown', wake);
  }
  return ctx;
}

/** The one AudioContext every phone and TV sound shares (other debuffs play through it too). */
export const sharedAudio = audio;
/** Where a sound plugs in: through the master volume. */
export const soundOut = () => (audio(), master);
/** The master volume, 0 to 1 (the phone's settings slider). Works before any sound has played too. */
export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.setTargetAtTime(volume, ctx!.currentTime, 0.03);
}

const buffers = new Map<string, Promise<AudioBuffer>>();
const clip = (url: string) => {
  let b = buffers.get(url);
  if (!b) buffers.set(url, (b = fetch(url).then(r => r.arrayBuffer()).then(raw => audio().decodeAudioData(raw))));
  return b;
};

/** Loudness in 10 ms windows, of the first channel. */
function envelope(buf: AudioBuffer) {
  const data = buf.getChannelData(0), win = Math.round(buf.sampleRate * 0.01);
  const rms: number[] = [];
  for (let i = 0; i + win <= data.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += data[j] * data[j];
    rms.push(Math.sqrt(s / win));
  }
  return { rms, peak: Math.max(...rms) };
}

/** Plays part of a buffer once, at a volume and pan, fading in and out over `fade` seconds. Returns its length. */
function play(buf: AudioBuffer, start: number, end: number,
  opts: { rate: number; volume: number; pan: number; fade?: number; out?: AudioNode }) {
  const a = audio(), src = a.createBufferSource(), gain = a.createGain(), panner = a.createStereoPanner();
  src.buffer = buf;
  src.playbackRate.value = opts.rate;
  const len = (end - start) / opts.rate, fade = Math.min(opts.fade ?? 0, len / 3), now = a.currentTime;
  gain.gain.setValueAtTime(fade ? 0 : opts.volume, now);
  if (fade) {
    gain.gain.linearRampToValueAtTime(opts.volume, now + fade);
    gain.gain.setValueAtTime(opts.volume, now + len - fade);
    gain.gain.linearRampToValueAtTime(0, now + len);
  }
  panner.pan.value = Math.max(-1, Math.min(1, opts.pan));
  src.connect(gain).connect(panner).connect(opts.out ?? master);
  src.start(now, start, end - start);
  return len;
}

// ---- barks ----
// Each clip with how far to pitch it up (the long one is a lower dog, the short one is already high) and how many
// barks in a row one play takes: the long one plays strips of a few barks, pauses and all, not single yaps.
const BARKS = [
  { url: '/sounds/bark-sneeze.mp3', pitch: 1.25, run: [2, 3] },
  { url: '/sounds/bark-small.mp3', pitch: 1, run: [1, 1] },
];
const MAX_STRIP = 2.5; // seconds
const BARK_GAP = 0.8; // seconds between any two barks from this screen, however many planes are up

type Part = { buf: AudioBuffer; start: number; end: number; pitch: number };
let barkPool: Promise<Part[][]> | undefined; // per clip
let barkFree = -Infinity; // when the next bark may start
/** The question is on: from the bombs dropping until `phoneQuestionOver`. No barks and no hum then, whatever asks. */
let answering = false;
let barkOut: GainNode | undefined; // every bark goes through this, so `hushBarks` can cut them all off
let barkGen = 0; // bumped by `hushBarks`: yaps still waiting to play from before then don't
const barkBus = () => (barkOut ??= (() => { const g = audio().createGain(); g.connect(soundOut()); return g; })());

/** Cuts off any bark that's playing or about to (a quick fade), for when the barking has to stop right now. */
export function hushBarks() {
  barkGen++;
  barkFree = -Infinity;
  if (!barkOut) return;
  const g = barkOut, a = audio();
  barkOut = undefined;
  g.gain.setTargetAtTime(0, a.currentTime, 0.04);
  setTimeout(() => g.disconnect(), 400);
  bed.gain.cancelScheduledValues(a.currentTime);
  bed.gain.setTargetAtTime(1, a.currentTime, 0.1);
}

/** Splits a clip into its sounds: runs louder than a fraction of its peak, split at gaps of quiet. */
function chop(buf: AudioBuffer, pitch: number): Part[] {
  const { rms, peak } = envelope(buf), loud = peak * 0.07;
  const out: Part[] = [];
  let from = -1, quiet = 0;
  rms.forEach((r, k) => {
    if (r > loud) { if (from < 0) from = k; quiet = 0; }
    else if (from >= 0 && ++quiet > 6) { // 60 ms of quiet ends a sound
      out.push({ buf, pitch, start: Math.max(0, from - 2) / 100, end: (k - quiet + 4) / 100 });
      from = -1;
    }
  });
  if (from >= 0) out.push({ buf, pitch, start: Math.max(0, from - 2) / 100, end: rms.length / 100 });
  return out.filter(p => p.end - p.start > 0.1 && p.end - p.start < 1.5); // no clicks, no long runs
}

function barks() {
  return (barkPool ??= Promise.all(BARKS.map(async ({ url, pitch, run: [lo, hi] }) => {
    const parts = chop(await clip(url), pitch);
    // Every strip of lo..hi barks in a row that isn't too long.
    const strips: Part[] = [];
    parts.forEach((b, i) => {
      for (let k = lo; k <= hi && i + k <= parts.length; k++) {
        const end = parts[i + k - 1].end;
        if (end - b.start <= MAX_STRIP) strips.push({ ...b, end });
      }
    });
    return strips.length ? strips : parts;
  })).then(all => all.filter(c => c.length)));
}

/** The pool of barks, for checks. */
export const barkParts = () => barks().then(all => all.flat());

/** A dog's voice: which bark clip it uses (one dog, one sample) and its own pitch. */
export type Voice = { clip: number; pitch: number };
/** The voice of the i-th dog plane on a player: alternating clips, each next dog a little higher. */
export const voice = (i: number): Voice => ({ clip: i % BARKS.length, pitch: 1 + 0.12 * Math.floor(i / BARKS.length) + 0.04 * (i % BARKS.length) });

/**
 * One bark in this dog's voice, unless another is still going. `pan` is -1 (left of the TV) to 1 (right). It plays
 * pitched up (per clip and per dog), wobbling a touch so it never sounds like the same bark twice. Propellers and
 * whistles duck under it, so nothing muffles a bark. Returns false if it couldn't go now (try again later).
 */
export function bark(v: Voice, pan = 0, volume = 0.45) {
  const a = audio();
  if (answering || a.state !== 'running' || a.currentTime < barkFree) return false;
  barkFree = a.currentTime + 3; // held until we know how long this one runs
  const gen = barkGen;
  void barks().then(pool => {
    if (!pool.length || gen !== barkGen || answering) return;
    const c = pool[v.clip % pool.length];
    const p = c[Math.floor(Math.random() * c.length)];
    let len: number;
    if (c.length > 1) len = play(p.buf, p.start, p.end, { rate: p.pitch * v.pitch * (1 + Math.random() * 0.08), volume, pan, out: barkBus() });
    else len = yaps(p, v, pan, volume);
    barkFree = a.currentTime + len + BARK_GAP;
    const now = a.currentTime; // duck the background: down fast, back up slowly after
    bed.gain.cancelScheduledValues(now);
    bed.gain.setTargetAtTime(0.2, now, 0.03);
    bed.gain.setTargetAtTime(1, now + len, 0.25);
  });
  return true;
}

/**
 * A clip that's a single bark gets dressed up so it isn't the same yap every time: one to three yaps in a row, each
 * at its own pitch (lower ones come out longer, higher ones shorter), loudness and spacing, sometimes a drawn-out one.
 * Returns how long it all takes.
 */
function yaps(p: Part, v: Voice, pan: number, volume: number) {
  const count = Math.random() < 0.45 ? 1 : Math.random() < 0.7 ? 2 : 3;
  let at = 0;
  const gen = barkGen;
  for (let k = 0; k < count; k++) {
    const slow = Math.random() < 0.15; // now and then a long, lower "wooooof"
    const rate = p.pitch * v.pitch * (slow ? 0.78 + Math.random() * 0.08 : 0.9 + Math.random() * 0.3);
    const vol = volume * (0.7 + Math.random() * 0.3) * (k ? 0.85 : 1);
    const len = (p.end - p.start) / rate;
    setTimeout(() => { if (gen === barkGen && !answering) play(p.buf, p.start, p.end, { rate, volume: vol, pan, out: barkBus() }); }, at * 1000);
    at += len + 0.04 + Math.random() * 0.14;
  }
  return at;
}

// ---- propeller ----
const PROPELLER = '/sounds/propeller.mp3';

/** One plane's propeller: a loop that keeps going until `stop`. Set its pitch, loudness and pan every frame. */
export type Engine = { set(rate: number, volume: number, pan: number): void; stop(): void };

export function engine(): Engine {
  const a = audio(), gain = a.createGain(), panner = a.createStereoPanner();
  gain.gain.value = 0;
  gain.connect(panner).connect(bed);
  let src: AudioBufferSourceNode | undefined, stopped = false, rate = 1;
  void clip(PROPELLER).then(buf => {
    if (stopped) return;
    src = a.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    // The preview has a sliver of silence at each end; loop inside it, from a random spot so planes don't phase.
    src.loopStart = 0.03;
    src.loopEnd = buf.duration - 0.03;
    src.playbackRate.value = rate;
    src.connect(gain);
    src.start(0, 0.03 + Math.random() * (buf.duration - 0.1));
  });
  return {
    set(r, volume, pan) {
      const t = a.currentTime;
      rate = r;
      src?.playbackRate.setTargetAtTime(r, t, 0.05);
      gain.gain.setTargetAtTime(volume, t, 0.08);
      panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.08);
    },
    stop() {
      stopped = true;
      gain.gain.setTargetAtTime(0, a.currentTime, 0.1);
      src?.stop(a.currentTime + 0.6);
      setTimeout(() => { gain.disconnect(); panner.disconnect(); }, 800);
    },
  };
}

// ---- falling-bomb whistle ----
const WHISTLE = '/sounds/whizzbang.mp3';
let whistlePart: Promise<{ buf: AudioBuffer; start: number; end: number; boom: number }> | undefined;
let whistleFree = -Infinity;

/** The whistle alone: from where the sound starts to just before the boom (the first big jump in loudness). */
function whistleClip() {
  return (whistlePart ??= clip(WHISTLE).then(buf => {
    const { rms, peak } = envelope(buf);
    const start = Math.max(0, rms.findIndex(r => r > peak * 0.02));
    let boom = rms.findIndex((r, k) => k > start && r > peak * 0.3);
    while (boom > start + 1 && rms[boom - 1] < rms[boom]) boom--; // back down the boom's rise to where it starts
    return { buf, start: start / 100, end: (boom > start ? boom - 3 : rms.length) / 100, boom: Math.max(0, boom - 2) / 100 };
  }));
}

/**
 * The bombs dropping, at the move to the question: the falling end of the whistle, quick. On the TV as the planes
 * let go, on the phone as the bombs land on the screen. One at a time per screen, however many drop together.
 */
export function dropWhistle(pan = 0, volume = 0.35) {
  const a = audio();
  if (a.state !== 'running' || a.currentTime < whistleFree) return;
  whistleFree = a.currentTime + 3;
  void whistleClip().then(w => {
    const len = play(w.buf, Math.max(w.start, w.end - 2.2), w.end, { rate: 1.15, volume, pan, fade: 0.15, out: bed });
    whistleFree = a.currentTime + len;
  });
}

// ---- the phone ----
// The phone carries Bomble's barks and the drop whistle (the TV only has the propellers, so it doesn't get crowded):
// one dog per Bomble the player has, each with its own voice, a propeller hum per dog, and the whistle as the bombs
// land on the screen at the move to the question.
const hum: Engine[] = [];
let dogs = 0;
let barking = false; // only before the question: from Bomble landing until the bombs drop
let ticker: ReturnType<typeof setInterval> | undefined;
const waiting = new Map<number, number>(); // dog → when it gives up waiting for its turn to bark

function tick() {
  const now = performance.now() / 1000;
  if (!barking) return;
  for (let i = 0; i < dogs; i++) if (Math.random() < 0.25 / 10) waiting.set(i, now + 4); // about every 10 s a dog
  for (const [i, until] of waiting) {
    if (until < now || i >= dogs) waiting.delete(i);
    else if (bark(voice(i))) waiting.delete(i); // one bark at a time: the rest wait their turn, for up to 4 s
  }
}

/** The propeller hums go with the barks: one per dog before the question, none while answering. */
function humFor(n: number) {
  if (answering) n = 0;
  while (hum.length > n) hum.pop()!.stop();
  while (hum.length < n) {
    const k = hum.length, e = engine();
    e.set(1 + 0.06 * (k % 2 ? -Math.ceil(k / 2) : Math.ceil(k / 2)), 0.06, 0);
    hum.push(e);
  }
}

/**
 * On the phone: how many Bomble stacks the player has right now (0 when it ends). Each one is a dog: a propeller
 * loop, stacked, each a little off the others' pitch; most bark as they arrive, then now and then, until the
 * question (`phoneBombsDrop`).
 */
export function phoneBomble(n: number) {
  warmBombleSounds();
  const now = performance.now() / 1000;
  if (n > dogs && !answering) { // new dogs: barking again until the next question (a dog that comes mid-question waits)
    barking = true;
    for (let i = dogs; i < n; i++) if (Math.random() < 0.7) waiting.set(i, now + 4);
  }
  dogs = n;
  humFor(barking ? n : 0);
  if (n && !ticker) ticker = setInterval(tick, 250);
  if (!n && ticker) { clearInterval(ticker); ticker = undefined; waiting.clear(); }
  if (!n) answering = false; // Bomble over: the next one starts fresh
}

/**
 * On the phone, at the move to the question: the bombs drop onto the screen. `delay` is how long the TV's planes climb
 * before they let go, so the whistle starts with the fall. The dogs stop barking, and their propellers fade out as the
 * bombs fall: nothing from the dogs while answering.
 */
export function phoneBombsDrop(delay = 0.6) {
  barking = false;
  hushBarks(); // one that started just before the question doesn't run on into it
  answering = true;
  waiting.clear();
  humFor(0); // the hum fades out now (over about half a second), under the whistle
  if (dogs) setTimeout(() => { if (answering) dropWhistle(0); }, delay * 1000); // the last sound before the question
}

/** On the phone, when the question ends: the dogs (any there are, new ones included) bark and hum again. */
export function phoneQuestionOver() {
  answering = false;
  barking = dogs > 0;
  humFor(dogs);
}

/** The whizzbang's boom, on the phone, when a player touches one of their bombs. Over everything (never ducked). */
export function boom(volume = 0.55) {
  const a = audio();
  if (a.state !== 'running') return;
  void whistleClip().then(w => play(w.buf, w.boom, w.buf.duration, { rate: 1, volume, pan: 0, fade: 0.02 }));
}

/** Starts loading everything early, so the first sounds aren't late. */
export function warmBombleSounds() { void barks(); void clip(PROPELLER); void whistleClip(); }
