// The phone's settings, behind a gear in the top-left corner: for now just the volume of the game's sounds on this
// phone (it doesn't touch the TV). Remembered on this phone. Anything marked data-phone-ui is out of the debuffs'
// reach: a bomb behind the panel can't be set off through it.
import { setVolume } from '../bomble-sounds.ts';

const KEY = 'kip.volume';
const saved = () => { try { const v = localStorage.getItem(KEY); return v === null ? 1 : Math.max(0, Math.min(1, +v)); } catch { return 1; } };
const save = (v: number) => { try { localStorage.setItem(KEY, String(v)); } catch { /* not remembered, still works */ } };

export function phoneSettings() {
  setVolume(saved());
  const style = document.createElement('style');
  style.textContent = `
    #set-gear { position: fixed; left: 8px; top: 8px; z-index: 70; width: 38px; height: 38px; border-radius: 50%;
      border: 1px solid #0002; background: #fffd; color: #1f1d1a; font: 20px/1 system-ui, sans-serif; cursor: pointer; }
    #set-panel { position: fixed; left: 8px; top: 54px; z-index: 70; width: min(300px, calc(100vw - 16px)); padding: 14px 16px;
      border-radius: 14px; background: #fff; color: #1f1d1a; box-shadow: 0 8px 24px #0004; font: 15px/1.3 system-ui, sans-serif;
      display: grid; gap: 10px; }
    #set-panel[hidden] { display: none; }
    #set-panel b { font-size: 17px; }
    #set-panel label { display: grid; grid-template-columns: auto 1fr 3.2em; gap: 10px; align-items: center; font-weight: 700; }
    #set-panel input { width: 100%; height: 32px; accent-color: #d9a400; }
    #set-panel output { text-align: right; font-variant-numeric: tabular-nums; }
    #set-panel button { justify-self: end; border: 1px solid #e2ddd2; background: #fff; border-radius: 10px; padding: 8px 14px; font: inherit; font-weight: 700; }`;
  document.head.append(style);

  const gear = document.createElement('button');
  gear.id = 'set-gear';
  gear.dataset.phoneUi = '';
  gear.setAttribute('aria-label', 'Settings');
  gear.textContent = '⚙';
  const panel = document.createElement('div');
  panel.id = 'set-panel';
  panel.dataset.phoneUi = '';
  panel.hidden = true;
  const pct = Math.round(saved() * 100);
  panel.innerHTML = `<b>Settings</b>
    <label>Volume <input type="range" min="0" max="100" step="1" value="${pct}"><output>${pct}%</output></label>
    <button type="button">Done</button>`;
  const slider = panel.querySelector('input')!, out = panel.querySelector('output')!;
  slider.oninput = () => {
    const v = +slider.value / 100;
    out.textContent = `${slider.value}%`;
    setVolume(v);
    save(v);
  };
  gear.onclick = () => { panel.hidden = !panel.hidden; };
  panel.querySelector('button')!.onclick = () => { panel.hidden = true; };
  document.body.append(gear, panel);
}
