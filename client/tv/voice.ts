// The host's voice. A swappable adapter (DESIGN.md): the pilot uses the browser's own voices, and a local engine
// such as Kokoro or Piper can replace this later behind the same speak().
// Reading never blocks the game: the server's timers run whether or not the host is still talking.

let voice: SpeechSynthesisVoice | undefined;
let muted = false;

function pickVoice() {
  const all = speechSynthesis.getVoices().filter(v => v.lang.startsWith('en'));
  // Edge's "Natural" voices sound best; Google's are next; anything English beats nothing.
  voice = all.find(v => /Natural/.test(v.name)) ?? all.find(v => /Google/.test(v.name)) ?? all[0];
}

if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener('voiceschanged', pickVoice);
}

/** Says the line, cutting off anything still being read. */
export function speak(text: string) {
  if (muted || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

export function toggleMute(): boolean {
  muted = !muted;
  if (muted && 'speechSynthesis' in window) speechSynthesis.cancel();
  return muted;
}
