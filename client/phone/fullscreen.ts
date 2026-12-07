// The phone asks to go full screen (and locks itself sideways: the phone is always landscape, DESIGN.md). A browser
// only allows full screen from a tap, so it's a question with a button, asked when the page opens. "Not now" leaves a
// small button in the top-right corner to do it later; in full screen the same button leaves it. On phones that
// can't (iPhones only allow it for videos) nothing shows.
import { local } from '../net.ts';

const can = () => !!document.documentElement.requestFullscreen && document.fullscreenEnabled;
const isFull = () => !!document.fullscreenElement;

async function goFull() {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Sideways, where the browser allows it (Android does, once full screen).
    await (screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> }).lock?.('landscape');
  } catch { /* refused or not allowed: the page still works as it is */ }
}

async function leaveFull() {
  try {
    (screen.orientation as ScreenOrientation & { unlock?(): void }).unlock?.();
    await document.exitFullscreen();
  } catch { /* already out */ }
}

export function askFullscreen() {
  if (!can()) return;
  const style = document.createElement('style');
  style.textContent = `
    #fs-ask { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; background: rgba(20,19,17,.6); }
    #fs-ask div { background: #fff; color: #1f1d1a; border-radius: 18px; padding: 20px; max-width: 320px; display: grid; gap: 12px;
                  font: 17px/1.35 system-ui, sans-serif; text-align: center; }
    #fs-ask b { font-size: 20px; }
    #fs-ask button, #fs-corner { font: inherit; font-weight: 800; border-radius: 12px; cursor: pointer; }
    #fs-ask .go { border: 0; background: #d9480f; color: #fff; padding: 12px; }
    #fs-ask .later { border: 1px solid #e2ddd2; background: #fff; color: #6b665d; padding: 10px; }
    #fs-corner { position: fixed; right: 8px; top: 8px; z-index: 70; height: 38px; border: 1px solid #0002; background: #fffd;
                 color: #1f1d1a; padding: 0 12px; font-size: 14px; }`;
  document.head.append(style);

  const corner = document.createElement('button');
  corner.id = 'fs-corner';
  corner.dataset.phoneUi = '';
  corner.onclick = () => void (isFull() ? leaveFull() : goFull());
  const sync = () => { corner.textContent = isFull() ? '✕ Exit full screen' : '⛶ Full screen'; };
  document.addEventListener('fullscreenchange', sync);

  if (isFull() || local.get<boolean>('kip.fullscreen.later')) { document.body.append(corner); sync(); return; }
  const ask = document.createElement('div');
  ask.id = 'fs-ask';
  ask.innerHTML = `<div><b>Play full screen?</b><span>Bigger buttons, nothing in the way, and it stays sideways.</span>
    <button class="go">Full screen</button><button class="later">Not now</button></div>`;
  document.body.append(ask);
  ask.querySelector<HTMLButtonElement>('.go')!.onclick = () => { ask.remove(); document.body.append(corner); sync(); void goFull(); };
  ask.querySelector<HTMLButtonElement>('.later')!.onclick = () => {
    ask.remove();
    local.set('kip.fullscreen.later', true);
    document.body.append(corner);
    sync();
  };
}
