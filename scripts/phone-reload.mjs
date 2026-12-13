// Dev helper: reloads the phone lab on an Android phone over adb + Chrome remote debugging, in the same tab, and
// puts it back in full screen. Needs `adb forward tcp:9222 localabstract:chrome_devtools_remote` and
// `adb reverse tcp:3000 tcp:3000`. Usage: node scripts/phone-reload.mjs [page, default phone-lab.html]
const page = process.argv[2] ?? 'phone-lab.html';
const url = `http://localhost:3000/${page}`;
const tabs = await (await fetch('http://localhost:9222/json/list')).json();
const tab = tabs.find(t => t.type === 'page' && t.url.startsWith(url.split('?')[0]));
if (!tab) {
  await fetch(`http://localhost:9222/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  console.log('opened', url);
  process.exit(0);
}
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise(res => { pending.set(++id, res); ws.send(JSON.stringify({ id, method, params })); });
const loaded = new Promise(res => ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  if (m.method === 'Page.loadEventFired') res();
}));
await new Promise(res => ws.addEventListener('open', res));
await send('Page.enable');
await send('Page.navigate', { url: `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}` });
await loaded;
await new Promise(r => setTimeout(r, 400));
// The "Play full screen?" prompt's button, clicked as if by a finger (full screen needs a user gesture).
const r = await send('Runtime.evaluate', {
  expression: `(() => { if (document.fullscreenElement) return true; const b = document.querySelector('#fs-ask .go') ?? document.querySelector('#fs-corner'); b?.click(); return !!b; })()`,
  userGesture: true,
});
console.log('reloaded', tab.url.split('?')[0], r?.result?.value ? '(full screen)' : '(no full-screen prompt)');
ws.close();
