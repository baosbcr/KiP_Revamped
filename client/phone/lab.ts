// Phone lab entry. On a phone it runs the lab full screen. On a PC (a mouse, not a touch screen) it shows the lab
// inside a phone-sized frame instead, landscape, so what you see on the PC is what a phone shows. Add ?full to the
// address to use the whole window anyway.
const PHONE = { w: 915, h: 412, name: 'Pixel, landscape' }; // CSS pixels

const onPc = matchMedia('(pointer: fine)').matches && !matchMedia('(pointer: coarse)').matches;
const params = new URLSearchParams(location.search);
if (self === top && onPc && !params.has('full')) {
  params.set('full', '');
  document.body.replaceChildren();
  document.body.style.cssText = 'margin:0;height:100vh;display:grid;place-items:center;align-content:center;gap:10px;' +
    'background:#2b2925;padding:0;font:14px system-ui,sans-serif;color:#cfc8bb';
  const phone = document.createElement('iframe');
  phone.src = `${location.pathname}?${params}`;
  phone.style.cssText = `box-sizing:content-box;width:${PHONE.w}px;height:${PHONE.h}px;border:14px solid #111;border-radius:34px;` +
    'background:#fbf8f2;box-shadow:0 10px 40px #0008';
  const note = document.createElement('div');
  note.textContent = `Phone size: ${PHONE.w} × ${PHONE.h} (${PHONE.name}). Add ?full for the whole window.`;
  document.body.append(phone, note);
} else {
  void import('./lab-app.ts');
}
