/* PAYDIRT app. Everything runs on this phone. No accounts, no servers, no tracking. */
(function () {
'use strict';
const E = window.PDEngine;
const $ = id => document.getElementById(id);
const APP_URL = location.origin + location.pathname.replace(/index\.html$/, '');

/* ---------- small helpers ---------- */
function el(tag, attrs, kids) {
  const n = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v;
    else if (k === 'cls') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(kids || [])) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
const SVGNS = 'http://www.w3.org/2000/svg';
function starsEl(n, big) {
  const w = el('span', { cls: 'stars' + (big ? ' big' : ''), role: 'img', 'aria-label': n + ' of 5 stars' });
  for (let i = 1; i <= 5; i++) {
    const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'star' + (i <= n ? ' lit' : ''));
    const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z');
    s.append(p); w.append(s);
  }
  return w;
}
function money(v) {
  if (v < 100) return v.toFixed(2);
  return Math.round(v).toLocaleString('en-US');
}
function range(lo, hi) { return '$' + money(lo) + ' to $' + money(hi); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function today() { return new Date().toISOString().slice(0, 10); }

const store = {
  get(k, d) { try { const v = localStorage.getItem('pd.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pd.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};
const settings = Object.assign({ sound: true, silver: 41.19, silverDate: '2026-12-29', installNo: 0, lastBackup: null }, store.get('settings', {}));
const stats = Object.assign({ checks: 0, xpBonus: 0 }, store.get('stats', {}));
let vault = store.get('vault', []);
if (!Array.isArray(vault)) vault = [];
const saveSettings = () => store.set('settings', settings);
const saveStats = () => store.set('stats', stats);
function saveVault() {
  if (!store.set('vault', vault)) { toast('Your phone storage for this app is full. Delete a few finds or their photos.'); return false; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return true;
}

let tt;
function toast(msg, ms) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, ms || 2600);
}
$('toast').addEventListener('click', () => { $('toast').hidden = true; });

/* ---------- sound and touch feedback ---------- */
let ac;
function audio() {
  if (!settings.sound) return null;
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; } catch { return null; }
}
function beep(f, len, type, vol, at) {
  const a = audio(); if (!a) return;
  const t = a.currentTime + (at || 0), o = a.createOscillator(), g = a.createGain();
  o.type = type || 'square'; o.frequency.value = f;
  g.gain.setValueAtTime(vol || 0.04, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + len + 0.02);
}
const tick = () => beep(900 + Math.random() * 500, 0.03, 'square', 0.025);
function chime(stars) {
  const notes = stars >= 4 ? [523, 659, 784, 1047, 1319] : stars >= 2 ? [523, 659, 784] : stars === 1 ? [523, 659] : [330, 262];
  notes.forEach((f, i) => beep(f, 0.22, 'triangle', 0.08, i * 0.11));
}
function buzz(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }
function paintSound() { $('soundBtn').textContent = settings.sound ? '🔊' : '🔇'; $('soundBtn').setAttribute('aria-label', settings.sound ? 'Sound on' : 'Sound off'); }
$('soundBtn').addEventListener('click', () => { settings.sound = !settings.sound; saveSettings(); paintSound(); if (settings.sound) beep(784, 0.12, 'triangle', 0.06); });
paintSound();

/* ---------- tabs ---------- */
function show(v) {
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('on', x.id === 'view-' + v));
  if (v === 'vault') renderVault();
  scrollTo({ top: 0 });
}
document.querySelectorAll('nav.tabs button').forEach(b => b.addEventListener('click', () => show(b.dataset.v)));
$('rankBtn').addEventListener('click', () => show('vault'));

/* ---------- chips ---------- */
function chipRow(box, items, current, onPick) {
  box.textContent = '';
  const set = k => { [...box.children].forEach(c => c.classList.toggle('on', c.dataset.k === String(k))); };
  items.forEach(it => {
    const c = el('button', { type: 'button', cls: 'chip', 'data-k': String(it.k) }, [it.sw ? el('span', { cls: 'sw', 'data-sw': it.sw }) : null, it.l]);
    c.addEventListener('click', () => { set(it.k); onPick(it.k); });
    box.append(c);
  });
  set(current);
  return set;
}
const SEAL_COLORS = { green: '#3f8f57', blue: '#3f6fc4', red: '#c4422b', brown: '#8a5a2b', yellow: '#d9b23a' };

/* ---------- photo reader (on-device text recognition) ---------- */
let workerP = null;
const abs = p => new URL(p, document.baseURI).href;
function loadScript(src) {
  return new Promise((ok, no) => { const s = el('script', { src }); s.onload = ok; s.onerror = () => no(new Error('load')); document.head.append(s); });
}
function getWorker(onProg) {
  if (!workerP) {
    workerP = (async () => {
      if (!window.Tesseract) await loadScript('vendor/tesseract.min.js');
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: abs('vendor/worker.min.js'), corePath: abs('vendor/core'), langPath: abs('vendor/lang'),
        workerBlobURL: false, gzip: true, cacheMethod: 'none',
        logger: m => onProgRef && onProgRef(m)
      });
    })();
    workerP.catch(() => { workerP = null; });
  }
  onProgRef = onProg;
  return workerP;
}
let onProgRef = null;

function loadImage(file) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => ok({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('That file is not a photo I can open.')); };
    img.src = url;
  });
}
/* Red channel as gray: green serial ink and black ink both turn dark on light paper. Then stretch contrast. */
/* rot turns the photo by 90, 180 or 270 degrees, for bills photographed sideways or upside down. */
function prepare(img, maxSide, useRed, rot) {
  rot = rot || 0;
  const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const iw = Math.round(img.naturalWidth * s), ih = Math.round(img.naturalHeight * s);
  const side = rot === 90 || rot === 270;
  const w = side ? ih : iw, h = side ? iw : ih;
  const c = el('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.translate(w / 2, h / 2); g.rotate(rot * Math.PI / 180); g.drawImage(img, -iw / 2, -ih / 2, iw, ih); g.setTransform(1, 0, 0, 1, 0, 0);
  const d = g.getImageData(0, 0, w, h), p = d.data, hist = new Uint32Array(256);
  for (let i = 0; i < p.length; i += 4) {
    const v = useRed ? p[i] : (p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114) | 0;
    p[i] = v; hist[v]++;
  }
  const n = w * h; let lo = 0, hi = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.02) { lo = i; break; } }
  acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.02) { hi = i; break; } }
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < p.length; i += 4) { const v = Math.max(0, Math.min(255, (p[i] - lo) * k)); p[i] = p[i + 1] = p[i + 2] = v; }
  g.putImageData(d, 0, 0);
  return c;
}
function thumb(img) {
  const s = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = el('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.72);
}
/* Average color of the middle of the photo: copper hints at a penny. */
function colorOf(img) {
  const c = el('canvas'); c.width = c.height = 40;
  const w = img.naturalWidth, h = img.naturalHeight;
  c.getContext('2d').drawImage(img, w * 0.3, h * 0.3, w * 0.4, h * 0.4, 0, 0, 40, 40);
  const p = c.getContext('2d').getImageData(0, 0, 40, 40).data;
  let r = 0, g = 0, b = 0; for (let i = 0; i < p.length; i += 4) { r += p[i]; g += p[i + 1]; b += p[i + 2]; }
  return r > 0 && g / r < 0.78 && b / r < 0.62 ? 'copper' : 'other';
}
/* Each word with its confidence and its height as a share of the photo's short side. */
function wordsOf(data, canvas) {
  const out = [], short = canvas ? Math.min(canvas.width, canvas.height) : 1;
  if (data.words && data.words.length) data.words.forEach(w => out.push({ text: w.text, conf: w.confidence, h: w.bbox ? (w.bbox.y1 - w.bbox.y0) / short : 0 }));
  else (data.text || '').split(/\s+/).forEach(t => out.push({ text: t, conf: data.confidence || 50, h: 0 }));
  return out;
}
/* How much real text a pass found: confident words of 3 or more letters. Used to find which way up the bill is. */
function quality(words) {
  return words.reduce((s, w) => s + (w.conf >= 70 && /^[A-Za-z]{3,}$/.test(w.text) ? w.conf * Math.min(w.text.length, 8) / 4 : 0), 0);
}
async function readBill(w, img, msg) {
  const portrait = img.naturalHeight > img.naturalWidth * 1.1;
  const tries = portrait ? [90, 270] : [0];
  let best = null;
  const quick = async rot => {
    const c = prepare(img, 1400, true, rot), r = await w.recognize(c), words = wordsOf(r.data, c);
    const q = quality(words);
    if (!best || q > best.q) best = { rot, q };
  };
  await w.setParameters({ tessedit_pageseg_mode: '3', tessedit_char_whitelist: '' });
  if (tries.length > 1) { msg('Finding which way up the bill is…'); for (const t of tries) await quick(t); }
  else best = { rot: 0, q: Infinity };
  msg('Reading the bill…');
  let c = prepare(img, 2200, true, best.rot), r = await w.recognize(c);
  let text = r.data.text || '', words = wordsOf(r.data, c);
  if (!portrait && quality(words) < 400) {
    const c2 = prepare(img, 2200, true, 180), r2 = await w.recognize(c2), w2 = wordsOf(r2.data, c2);
    if (quality(w2) > quality(words)) { c = c2; r = r2; text = r2.data.text || ''; words = w2; best.rot = 180; }
  }
  /* The portrait name is printed small under the portrait. Zoom in on the strip below the serial numbers to read it. */
  const sw = (r.data.words || []).filter(x => (x.text.match(/\d/g) || []).length >= 6 && x.bbox);
  if (sw.length) {
    msg('Reading the portrait name…');
    const big = prepare(img, 4200, true, best.rot), k = big.width / c.width;
    /* Modern notes print one serial upper left and one lower right. The name sits under the portrait,
       to the left of and below the lower-right serial. */
    const mid = c.width / 2;
    const right = sw.filter(x => (x.bbox.x0 + x.bbox.x1) / 2 > mid);
    const s0 = (right.length ? right : sw).reduce((a, b) => (b.bbox.y1 > a.bbox.y1 ? b : a));
    const sx0 = s0.bbox.x0 * k, sx1 = s0.bbox.x1 * k, sy1 = s0.bbox.y1 * k, sh = (s0.bbox.y1 - s0.bbox.y0) * k, swd = sx1 - sx0;
    const isRight = right.length > 0;
    const left = Math.max(0, isRight ? sx0 - swd * 3.4 : sx0 + swd * 0.1);
    const top = Math.max(0, isRight ? sy1 + sh * 1 : sy1 + sh * 8);
    const cw = Math.min(big.width - left, swd * (isRight ? 3.6 : 3)), ch = Math.min(big.height - top, sh * (isRight ? 4.5 : 6));
    if (cw > 20 && ch > 20) {
      const z = Math.min(5, Math.max(1, 140 / sh));
      const cc = el('canvas'); cc.width = Math.round(cw * z); cc.height = Math.round(ch * z);
      const cg = cc.getContext('2d'); cg.imageSmoothingQuality = 'high'; cg.drawImage(big, left, top, cw, ch, 0, 0, cc.width, cc.height);
      await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' });
      const rn = await w.recognize(cc);
      words = words.concat(wordsOf(rn.data, null).map(x => ({ text: x.text, conf: x.conf, h: 0 })));
      await w.setParameters({ tessedit_pageseg_mode: '3', tessedit_char_whitelist: '' });
    }
  }
  if (!E.findSerial(text)) {
    msg('Looking closer for the serial number…');
    await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789*' });
    const c3 = prepare(img, 2600, true, best.rot), r3 = await w.recognize(c3);
    text += '\n' + (r3.data.text || ''); words = words.concat(wordsOf(r3.data, c3));
  }
  const g = E.guessBill(words, E.findSerial(text));
  if (!g || !g.sure) {
    msg('Looking for the big numbers…');
    await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0125' });
    const c4 = prepare(img, 1600, false, best.rot), r4 = await w.recognize(c4);
    words = words.concat(wordsOf(r4.data, c4));
  }
  return { text, words };
}

async function readPhoto(kind, file) {
  const P = kind === 'bill' ? { panel: 'billPhoto', img: 'billImg', rd: 'billReading', prog: 'billProg', msg: 'billMsg' }
                            : { panel: 'coinPhoto', img: 'coinImg', rd: 'coinReading', prog: 'coinProg', msg: 'coinMsg' };
  const panel = $(P.panel);
  let loaded;
  try { loaded = await loadImage(file); } catch (e) { toast(e.message); return; }
  const { img, url } = loaded;
  $(P.img).src = url;
  panel.querySelector('.photo-empty').hidden = true;
  panel.querySelector('.photo-full').hidden = false;
  const scan = el('div', { cls: 'scanline' }); panel.querySelector('.photo-full').append(scan);
  $(P.rd).hidden = false; $(P.prog).style.width = '5%';
  const firstTime = !store.get('readerReady', false);
  $(P.msg).textContent = firstTime ? 'Getting the reader ready. The first time takes longer and needs internet.' : 'Reading…';
  const state = kind === 'bill' ? bill : coin;
  state.photo = thumb(img);
  try {
    const w = await getWorker(m => {
      if (m.status === 'recognizing text') $(P.prog).style.width = (40 + m.progress * 60) + '%';
      else if (m.progress != null) $(P.prog).style.width = (5 + m.progress * 35) + '%';
    });
    store.set('readerReady', true);
    const msg = t => { $(P.msg).textContent = t; };
    if (kind === 'bill') {
      const r = await readBill(w, img, msg);
      $(P.prog).style.width = '100%';
      showBillRead(r.text, r.words);
      return;
    }
    await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '' });
    const c1 = prepare(img, 1600, false), r1 = await w.recognize(c1);
    let text = r1.data.text || '', words = wordsOf(r1.data, c1);
    if (kind === 'coin' && !/\b(17|18|19|20)\d\d\b/.test(text)) {
      $(P.msg).textContent = 'Looking closer for the date…';
      await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: '0123456789' });
      const r2 = await w.recognize(prepare(img, 1600, false));
      text += '\n' + (r2.data.text || '');
    }
    $(P.prog).style.width = '100%';
    showCoinRead(text, words, colorOf(img));
  } catch (e) {
    $('billRead').hidden = kind !== 'bill'; $('coinRead').hidden = kind !== 'coin';
    const box = kind === 'bill' ? $('billRead') : $('coinRead');
    box.hidden = false; box.textContent = '';
    box.append(el('div', { cls: 'serif h2', text: 'I couldn\u2019t read this photo' }),
      el('p', { cls: 'hint mt8', text: navigator.onLine ? 'Try again in brighter light, or fill in the details below.' : 'The first photo needs an internet connection to set up the reader. Fill in the details below for now.' }));
  } finally {
    scan.remove(); $(P.rd).hidden = true;
  }
}
document.querySelectorAll('[data-retake]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.retake, panel = $(k + 'Photo');
  panel.querySelector('.photo-empty').hidden = false; panel.querySelector('.photo-full').hidden = true;
  $(k + 'Read').hidden = true; (k === 'bill' ? bill : coin).photo = null;
}));
['billCam', 'billPick', 'coinCam', 'coinPick'].forEach(id => $(id).addEventListener('change', e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (f) readPhoto(id.startsWith('bill') ? 'bill' : 'coin', f);
}));

function confClass(c) { return c >= 80 ? 'hi' : c >= 50 ? 'mid' : 'lo'; }
function readCard(box, title, conf, why, misses) {
  box.textContent = ''; box.hidden = false;
  box.append(el('div', { cls: 'read-top' }, [
    el('div', {}, [el('div', { cls: 'label gold-t', text: 'What I read' }), el('div', { cls: 'serif h2', text: title })]),
    el('div', {}, [el('div', { cls: 'label gold-t', text: 'Confidence' }), el('div', { cls: 'conf ' + confClass(conf), text: conf + '%' })])
  ]));
  const ul = el('ul', { cls: 'why' });
  why.forEach(w => ul.append(el('li', { text: w })));
  misses.forEach(w => ul.append(el('li', { cls: 'miss', text: w })));
  box.append(ul, el('p', { cls: 'hint mt8', text: 'Check each detail against the real thing and fix anything I got wrong below.' }));
}

/* ---------- BILLS ---------- */
const bill = { denom: null, seal: 'green', photo: null };
const setDenom = chipRow($('billDenoms'), E.BILLS.map(b => ({ k: b.v, l: b.l })), null, v => { bill.denom = +v; });
const setSeal = chipRow($('billSeals'), E.SEALS.map(s => ({ k: s.k, l: s.l, sw: s.k })), 'green', k => { bill.seal = k; });
document.querySelectorAll('#billSeals .sw').forEach(s => { s.style.background = SEAL_COLORS[s.dataset.sw]; });
$('starBtn').addEventListener('click', () => { const i = $('serial'); if (!i.value.includes('★') && !i.value.includes('*')) i.value = i.value.trim() + ' ★'; i.focus(); });
[['Solid', 'L 88888888 A'], ['Ladder', 'B 12345678 C'], ['Radar', 'D 12344321 E'], ['Repeater', 'F 67896789 G'], ['Low number', 'A 00000042 B'], ['Star note', 'L 19840516 ★'], ['Ordinary', 'PL 04172388 A']]
  .forEach(([l, s]) => $('samples').append(el('button', { type: 'button', cls: 'chip', text: l, onclick: () => { $('serial').value = s; if (!bill.denom) { bill.denom = 1; setDenom(1); } } })));

/* When the reader can't tell the denomination, ask right in the result card: one tap, then on to the lever. */
function quickPick(g) {
  const box = $('billRead');
  box.querySelector('.hint.mt8') && box.querySelector('.hint.mt8').remove();
  const row = el('div', { cls: 'chips quick' });
  E.BILLS.forEach(b => row.append(el('button', { type: 'button', cls: 'chip' + (g && (g.bill.v === b.v || (g.runnerUp && g.runnerUp.v === b.v)) ? ' guess' : ''), text: b.l, onclick: () => {
    bill.denom = b.v; setDenom(b.v);
    box.querySelector('.h2').textContent = b.l + ' bill, ' + b.p;
    [...row.children].forEach(c => c.classList.toggle('on', c === row.children[E.BILLS.indexOf(b)]));
    beep(880, 0.06, 'triangle', 0.05);
    setTimeout(() => $('billGo').scrollIntoView({ block: 'center', behavior: 'smooth' }), 150);
  } })));
  box.append(el('div', { cls: 'label gold-t', text: 'Tap which bill this is' }), row,
    el('p', { cls: 'hint mt8', text: 'The big numbers on bills are engraved in fancy lettering that my reader can\u2019t always make out. The serial number is what matters for value, so check that it is right.' }));
}
function showBillRead(text, words) {
  const s = E.findSerial(text), g = E.guessBill(words, s), seal = E.guessSeal(text);
  const why = [], miss = [];
  let dc = 0, sc = 0;
  /* Only fill in the denomination when the evidence is clear. A wrong guess is worse than asking. */
  bill.denom = null; setDenom(null);
  if (g && g.sure) { bill.denom = g.bill.v; setDenom(g.bill.v); dc = g.confidence; why.push(...g.why); }
  else if (g) { dc = g.confidence; why.push(...g.why); miss.push('Not sure of the denomination. My best guess is ' + g.bill.l + (g.runnerUp ? ' or ' + g.runnerUp.l : '') + '.'); }
  else miss.push('Couldn\u2019t read the denomination from this photo.');
  if (s) {
    $('serial').value = s.display + (s.star && !s.display.includes('*') ? ' ★' : '');
    sc = s.twice ? 95 : s.prefix ? 72 : 50;
    why.push('Read the serial ' + s.display + (s.twice ? ', and found it twice' : ''));
  } else miss.push('Couldn\u2019t read the serial. Take a closer photo of the number, or type it.');
  if (seal) { bill.seal = seal.k; setSeal(seal.k); why.push(seal.why); }
  /* With no sure denomination, the score is only about the serial, because the person picks the bill. */
  const conf = Math.round(g && g.sure ? (s ? (dc + sc) / 2 : dc / 1.6) : sc);
  const title = g && g.sure ? g.bill.l + ' bill, ' + g.bill.p + (s ? '' : ', no serial yet') : s ? 'Serial read. Which bill?' : 'Which bill is it?';
  readCard($('billRead'), title, conf, why, miss);
  if (!bill.denom) quickPick(g);
  buzz(20);
}

$('billGo').addEventListener('click', () => {
  if (!bill.denom) { toast('Pick the denomination first.'); $('billDenoms').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  const r = E.analyzeSerial($('serial').value);
  if (r.error) { toast(r.error, 4000); $('serial').focus(); return; }
  const b = E.scoreBill(bill.denom, r, bill.seal);
  const bm = E.BILLS.find(x => x.v === bill.denom);
  const seal = E.SEALS.find(x => x.k === bill.seal);
  const sub = (r.parsed.prefix + ' ' + r.digits + ' ' + (r.parsed.suffix === '*' ? '' : r.parsed.suffix)).trim() + (r.star ? ' ★' : '');
  const meta = [];
  if (r.bank) meta.push('Printed for the Federal Reserve Bank of ' + r.bank.city + ' (letter ' + r.bank.letter + ').');
  if (bill.seal !== 'green') meta.push(seal.name + '.');
  const find = { id: uid(), kind: 'bill', title: bm.l + ' ' + (bill.seal === 'green' ? 'note' : seal.name), sub, stars: b.stars, lo: b.lo, hi: b.hi, value: b.value,
    parts: b.parts.map(p => ({ n: p.n, d: p.d, lo: p.lo, hi: p.hi })), meta, photo: bill.photo, at: Date.now() };
  addCheck();
  spin($('billOut'), find, null);
});

/* ---------- COINS ---------- */
const coin = { denom: 'Penny', mint: '', photo: null, confirmed: {} };
const setCoin = chipRow($('coinDenoms'), E.COINS.map(c => ({ k: c.k, l: c.k })), 'Penny', k => { coin.denom = k; coin.confirmed = {}; });
chipRow($('coinMints'), [{ k: '', l: 'None' }, { k: 'P', l: 'P' }, { k: 'D', l: 'D' }, { k: 'S', l: 'S' }, { k: 'W', l: 'W' }], '', k => { coin.mint = k; coin.confirmed = {}; });
$('coinYear').addEventListener('input', () => { coin.confirmed = {}; });

function showCoinRead(text, words, color) {
  const g = E.guessCoin(text, words, color), why = [...g.why], miss = [];
  if (g.coin) { coin.denom = g.coin.k; setCoin(g.coin.k); } else miss.push('Couldn\u2019t read the coin type. Tap it below.');
  if (g.year) $('coinYear').value = g.year; else miss.push('Couldn\u2019t read the date. Type the year below.');
  miss.push('Mint marks are too small for me to read. Check for a letter and tap it below.');
  readCard($('coinRead'), (g.year || '') + ' ' + (g.coin ? g.coin.k : 'Coin'), g.confidence, why, miss);
}

function runCoin(respin) {
  const r = E.checkCoin(coin.denom, $('coinYear').value, coin.mint, settings.silver, coin.confirmed);
  if (r.error) { toast(r.error); $('coinYear').focus(); return; }
  const label = r.year + (r.mint ? '-' + r.mint : '') + ' ' + r.denom.toLowerCase();
  const find = { id: uid(), kind: 'coin', title: label.charAt(0).toUpperCase() + label.slice(1), sub: r.parts.length ? r.parts[0].n : 'No special variety found',
    stars: r.stars, lo: r.lo, hi: r.hi, value: r.value, parts: r.parts.map(p => ({ n: p.n, d: p.d, lo: p.lo, hi: p.hi })), meta: [], photo: coin.photo, at: Date.now() };
  if (!respin) addCheck();
  spin($('coinOut'), find, r.checks);
}
$('coinGo').addEventListener('click', () => runCoin(false));

/* ---------- the slot machine ---------- */
const SYMS = ['7', '$', '★', '💎', '🪙', '🍀', '⛏️'];
function outcome(stars) {
  const r = () => SYMS[Math.floor(Math.random() * SYMS.length)];
  if (stars >= 5) return ['7', '7', '7'];
  if (stars === 4) return ['💎', '💎', '💎'];
  if (stars === 3) return ['★', '★', '★'];
  const pair = stars === 2 ? '$' : stars === 1 ? '🪙' : null;
  if (pair) { let x; do x = r(); while (x === pair); return Math.random() < 0.5 ? [pair, pair, x] : [x, pair, pair]; }
  let a, b, c; a = r(); do b = r(); while (b === a); do c = r(); while (c === a || c === b); return [a, b, c];
}
function symEl(s) { return el('div', { cls: 'sym' + (s === '7' ? ' t' : s === '$' ? ' d' : s === '★' ? ' st' : ''), text: s }); }

function spin(out, find, checks) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  out.textContent = '';
  const target = outcome(find.stars);
  const lights = el('div', { cls: 'lights' }); for (let i = 0; i < 9; i++) lights.append(el('i'));
  const reels = el('div', { cls: 'reels' }), strips = [];
  target.forEach((t, i) => {
    const strip = el('div', { cls: 'strip' }), n = 14 + i * 6;
    for (let k = 0; k < n; k++) strip.append(symEl(SYMS[Math.floor(Math.random() * SYMS.length)]));
    strip.append(symEl(t));
    strips.push({ strip, n }); reels.append(el('div', { cls: 'reel' }, strip));
  });
  const counter = el('div', { cls: 'counter', 'aria-live': 'polite' });
  const machine = el('div', { cls: 'machine spinning' }, [lights, reels, el('div', { cls: 'payline' }), counter]);
  const verdict = el('div', { cls: 'verdict' });
  out.append(machine, verdict);
  machine.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });

  const valueStr = money(find.value);
  counter.append(el('span', { cls: 'c s', text: '$' }));
  const digits = valueStr.split('').map(ch => { const s = el('span', { cls: 'c', text: /\d/.test(ch) ? '0' : ch }); counter.append(s); return { s, ch }; });

  const H = 86, durs = [1100, 1550, 2000];
  if (reduce) strips.forEach(s => { s.strip.style.transform = 'translateY(' + (-s.n * H) + 'px)'; });
  else requestAnimationFrame(() => requestAnimationFrame(() => strips.forEach((s, i) => {
    s.strip.style.transition = 'transform ' + durs[i] + 'ms cubic-bezier(.12,.7,.2,1.02)';
    s.strip.style.transform = 'translateY(' + (-s.n * H) + 'px)';
  })));
  let ticks = setInterval(tick, 70);
  strips.forEach((s, i) => setTimeout(() => { beep(220, 0.08, 'square', 0.05); buzz(15); }, reduce ? 0 : durs[i]));
  setTimeout(() => {
    clearInterval(ticks);
    counter.classList.add('spin');
    let done = 0;
    const isDig = digits.filter(d => /\d/.test(d.ch));
    if (!isDig.length) finish();
    isDig.forEach((d, i) => {
      let t = 0;
      const iv = setInterval(() => {
        d.s.textContent = Math.floor(Math.random() * 10); t++;
        if (t % 2) tick();
        if (t > (reduce ? 0 : 8 + i * 4)) { clearInterval(iv); d.s.textContent = d.ch; if (++done === isDig.length) finish(); }
      }, 45);
    });
  }, reduce ? 0 : durs[2] + 150);

  function finish() {
    counter.classList.remove('spin'); machine.classList.remove('spinning');
    if (find.stars >= 2) machine.classList.add('win');
    chime(find.stars); buzz(find.stars >= 4 ? [60, 40, 60, 40, 120] : find.stars >= 2 ? [40, 30, 40] : 20);
    renderVerdict(verdict, find, checks);
  }
}

function renderVerdict(box, find, checks) {
  const t = E.TIERS[find.stars];
  if (find.stars >= 4) box.append(el('div', { cls: 'jackpot', text: find.stars === 5 ? '★ JACKPOT ★' : '★ BIG FIND ★' }));
  box.append(el('div', { cls: 'mt12' }, starsEl(find.stars, true)),
    el('div', { cls: 'tname', text: t.name }),
    el('div', { cls: 'range', text: 'Estimated ' + range(find.lo, find.hi) + '. ' + t.tip }));
  if (!find.parts.length) box.append(el('div', { cls: 'feature' }, [el('div', { cls: 'badge', text: '–' }),
    el('div', {}, [el('h4', { text: 'Nothing special this time' }), el('p', { text: find.kind === 'bill' ? 'An ordinary serial number. Most are. Check the next one.' : 'A regular coin for this date and mint. Check the next one.' })])]));
  find.parts.forEach(p => box.append(el('div', { cls: 'feature' }, [el('div', { cls: 'badge', text: '✦' }),
    el('div', {}, [el('h4', { text: p.n }), el('p', { text: p.d }), el('div', { cls: 'plus', text: '+' + range(Math.max(0, p.lo), Math.max(0, p.hi)) })])])));
  if (checks && checks.length) {
    box.append(el('div', { cls: 'label gold-t mt16', text: 'Bonus round: look closely' }));
    checks.forEach(c => {
      const card = el('div', { cls: 'feature bonus' + (c.on ? ' on' : '') }, [el('div', { cls: 'badge', text: c.on ? '✓' : '?' }),
        el('div', {}, [el('h4', { text: c.n }), el('p', { text: c.spot }), el('div', { cls: 'plus', text: 'If yes: ' + range(c.lo, c.hi) }),
          el('button', { type: 'button', cls: 'btn small' + (c.on ? ' ghost' : ''), text: c.on ? 'No, mine doesn\u2019t' : 'Yes, mine has this', onclick: () => { coin.confirmed[c.i] = !c.on; runCoin(true); } })])]);
      box.append(card);
    });
  }
  find.meta.forEach(m => box.append(el('div', { cls: 'meta-line', text: m })));
  const save = el('button', { type: 'button', cls: 'btn', text: '🏦 Save to vault' });
  save.addEventListener('click', () => {
    vault.unshift(find);
    if (!saveVault()) { vault.shift(); return; }
    save.disabled = true; save.textContent = '✓ Saved';
    /* One photo per find: start the next check with a fresh photo panel. */
    if (find.photo && (find.kind === 'bill' ? bill : coin).photo === find.photo) document.querySelector('[data-retake="' + find.kind + '"]').click();
    toast('Saved to your vault'); beep(1047, 0.15, 'triangle', 0.07); paintRank(true);
  });
  box.append(el('div', { cls: 'row actions' }, [save, el('button', { type: 'button', cls: 'btn ghost', text: 'Share image', onclick: () => shareFind(find) })]));
}

/* ---------- ranks, badges, vault ---------- */
const RANKS = [{ n: 'Greenhorn', xp: 0 }, { n: 'Panner', xp: 15 }, { n: 'Prospector', xp: 40 }, { n: 'Assayer', xp: 90 }, { n: 'Gold Baron', xp: 180 }, { n: 'Legend', xp: 400 }];
function xp() { return stats.checks + vault.reduce((s, f) => s + 2 + f.stars * 2, 0); }
function rankOf(x) { let r = RANKS[0], next = null; RANKS.forEach((k, i) => { if (x >= k.xp) { r = k; next = RANKS[i + 1] || null; } }); return { r, next }; }
let lastRank = rankOf(xp()).r.n;
function paintRank(celebrate) {
  const { r } = rankOf(xp());
  $('rankName').textContent = r.n;
  const c = $('vaultCount'); c.hidden = !vault.length; c.textContent = vault.length;
  if (celebrate && r.n !== lastRank) { toast('New rank: ' + r.n + '!', 3500); chime(5); }
  lastRank = r.n;
}
function addCheck() { stats.checks++; saveStats(); paintRank(true); }
function badges() {
  const has = fn => vault.some(fn);
  return [
    ['First pull', stats.checks >= 1], ['First find', vault.length >= 1],
    ['Star note', has(f => f.parts.some(p => p.n === 'Star note'))],
    ['Silver hunter', has(f => f.parts.some(p => /silver/i.test(p.n)))],
    ['Rare find', has(f => f.stars >= 3)], ['Jackpot', has(f => f.stars >= 5)],
    ['Collector', vault.length >= 10], ['50 checks', stats.checks >= 50]
  ];
}
function renderVault() {
  const x = xp(), { r, next } = rankOf(x);
  const rc = $('rankCard'); rc.textContent = '';
  const pct = next ? Math.round(100 * (x - r.xp) / (next.xp - r.xp)) : 100;
  const bar = el('i'); bar.style.width = pct + '%';
  const total = vault.reduce((s, f) => s + f.value, 0), best = vault.reduce((m, f) => Math.max(m, f.stars), 0);
  rc.append(el('div', { cls: 'rank-top' }, [el('div', {}, [el('div', { cls: 'label gold-t', text: 'Your rank' }), el('div', { cls: 'serif h2', text: r.n })]),
    el('div', { cls: 'mono-s', text: x + ' XP' })]),
    el('div', { cls: 'xp' }, bar),
    el('div', { cls: 'hint', text: next ? (next.xp - x) + ' XP to ' + next.n + '. Each check is 1 XP. Saved finds earn more.' : 'Top rank. Nice hunting.' }),
    el('div', { cls: 'stats' }, [
      el('div', { cls: 'stat' }, [el('div', { cls: 'n', text: stats.checks }), el('div', { cls: 'k', text: 'CHECKS' })]),
      el('div', { cls: 'stat' }, [el('div', { cls: 'n g', text: vault.length }), el('div', { cls: 'k', text: 'FINDS' })]),
      el('div', { cls: 'stat' }, [el('div', { cls: 'n m', text: '$' + money(total) }), el('div', { cls: 'k', text: 'EST. VALUE' })])]));
  const bw = el('div', { cls: 'badges' });
  badges().forEach(([n, got]) => bw.append(el('span', { cls: 'badge-p' + (got ? ' got' : ''), text: (got ? '🏅 ' : '🔒 ') + n })));
  rc.append(bw);

  const list = $('vaultList'); list.textContent = '';
  if (!vault.length) {
    list.append(el('div', { cls: 'card empty' }, [el('div', { cls: 'big-ico', text: '🏦' }), el('div', { cls: 'serif h2 mt12', text: 'Your vault is empty' }),
      el('p', { cls: 'hint mt8', text: 'Pull the lever on a bill or coin, then tap Save to vault. Every find is worth XP.' })]));
    return;
  }
  vault.forEach(f => {
    const th = f.photo ? el('img', { cls: 'vthumb', src: f.photo, alt: '' }) : el('div', { cls: 'vthumb', text: f.kind === 'coin' ? '🪙' : '💵' });
    list.append(el('button', { type: 'button', cls: 'vitem' + (f.stars >= 3 ? ' hot' : ''), onclick: () => openFind(f) }, [th,
      el('div', { cls: 'vbody' }, [el('div', { cls: 't', text: f.title }), el('div', { cls: 's', text: f.sub }),
        el('div', { cls: 'b' }, [starsEl(f.stars), el('span', { cls: 'v', text: '~$' + money(f.value) })])])]));
  });
  if (best >= 4) list.append(el('p', { cls: 'hint mt12', text: 'You have a 4- or 5-star find. Keep it flat in a sleeve and get a professional opinion before you sell or spend it.' }));
}
let openId = null;
function openFind(f) {
  openId = f.id;
  const b = $('findBody'); b.textContent = '';
  if (f.photo) b.append(el('img', { cls: 'find-photo', src: f.photo, alt: '' }));
  b.append(el('h2', { text: f.title }), el('div', { cls: 'mono-s', text: f.sub }), el('div', { cls: 'mt8' }, starsEl(f.stars, true)),
    el('div', { cls: 'hint mt8', text: E.TIERS[f.stars].name + ', estimated ' + range(f.lo, f.hi) + '. Saved ' + new Date(f.at).toLocaleDateString() + '.' }));
  f.parts.forEach(p => b.append(el('div', { cls: 'feature' }, [el('div', { cls: 'badge', text: '✦' }), el('div', {}, [el('h4', { text: p.n }), el('p', { text: p.d })])])));
  (f.meta || []).forEach(m => b.append(el('div', { cls: 'meta-line', text: m })));
  $('findDlg').showModal();
}
$('findShare').addEventListener('click', () => { const f = vault.find(x => x.id === openId); if (f) shareFind(f); });
$('findDel').addEventListener('click', () => {
  confirmBox('Delete this find?', 'It is removed from this phone. A backup you saved earlier still has it.', () => {
    vault = vault.filter(x => x.id !== openId); saveVault(); $('findDlg').close(); renderVault(); paintRank(false);
  });
});
function confirmBox(title, text, go) {
  $('cTitle').textContent = title; $('cText').textContent = text;
  $('cGo').onclick = () => { $('confirmDlg').close(); go(); };
  $('confirmDlg').showModal();
}

/* ---------- share a find as an image ---------- */
async function shareFind(f) {
  try { await Promise.all(['700 60px "Bodoni Moda"', '700 40px "JetBrains Mono"', '600 30px Manrope', '400 30px Manrope'].map(x => document.fonts.load(x))); } catch {}
  const W = 1080, H = 1350, c = el('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#141821'); bg.addColorStop(1, '#0b0d12'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#d4a945'; g.lineWidth = 6; g.strokeRect(40, 40, W - 80, H - 80);
  g.textAlign = 'center';
  g.fillStyle = '#f4ecd8'; g.font = '700 84px "Bodoni Moda", Georgia, serif';
  const pw = g.measureText('PAY').width, dw = g.measureText('DIRT').width, x0 = W / 2 - (pw + dw) / 2;
  g.textAlign = 'left'; g.fillText('PAY', x0, 170); g.fillStyle = '#d4a945'; g.fillText('DIRT', x0 + pw, 170); g.textAlign = 'center';
  let y = 300;
  if (f.photo) {
    const im = new Image(); im.src = f.photo; await im.decode().catch(() => {});
    if (im.naturalWidth) { const s = Math.min(800 / im.naturalWidth, 380 / im.naturalHeight); const w = im.naturalWidth * s, h = im.naturalHeight * s; g.drawImage(im, (W - w) / 2, 230, w, h); y = 230 + h + 90; }
  }
  const star = (cx, cy, r, lit) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); } g.closePath(); g.fillStyle = lit ? '#d4a945' : '#2a3142'; g.fill(); };
  for (let i = 0; i < 5; i++) star(W / 2 + (i - 2) * 92, y, 38, i < f.stars);
  y += 100;
  g.fillStyle = '#f5cc5e'; g.font = '700 54px "Bodoni Moda", Georgia, serif'; g.fillText(E.TIERS[f.stars].name.toUpperCase(), W / 2, y);
  y += 120; g.fillStyle = '#f4ecd8'; g.font = '700 120px "JetBrains Mono", monospace'; g.fillText('$' + money(f.value), W / 2, y);
  y += 70; g.fillStyle = '#bfb59f'; g.font = '400 34px Manrope, sans-serif'; g.fillText('estimated, ' + range(f.lo, f.hi), W / 2, y);
  y += 90; g.fillStyle = '#f4ecd8'; g.font = '600 44px Manrope, sans-serif'; g.fillText(f.title, W / 2, y);
  g.fillStyle = '#d4a945'; g.font = '600 34px Manrope, sans-serif';
  f.parts.slice(0, 3).forEach(p => { y += 56; g.fillText('✦ ' + p.n, W / 2, y); });
  g.fillStyle = '#bfb59f'; g.font = '400 28px Manrope, sans-serif';
  g.fillText('Check your wallet: ' + APP_URL.replace(/^https?:\/\//, ''), W / 2, H - 120);
  g.fillText('An estimate for fun, not an appraisal.', W / 2, H - 76);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
  const file = new File([blob], 'PAYDIRT find.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'My PAYDIRT find' }); } catch (e) { if (e.name !== 'AbortError') download(blob, file.name); }
  } else download(blob, file.name);
}
function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

/* ---------- backup and restore (encrypted with your password) ---------- */
const b64 = u8 => btoa(String.fromCharCode(...u8));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyFrom(pw, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
let pwMode = 'backup', restoreText = null;
function openPw(mode) {
  pwMode = mode; $('pw').value = ''; $('pw2').value = ''; $('pwErr').textContent = '';
  $('pw2').hidden = mode !== 'backup';
  $('pwTitle').textContent = mode === 'backup' ? 'Back up my vault' : 'Restore a backup';
  $('pwText').textContent = mode === 'backup' ? 'Choose a password for this backup. You need it to restore. I can\u2019t recover it if you forget it.' : 'Enter the password you chose when you saved this backup.';
  $('pwGo').textContent = mode === 'backup' ? 'Save backup' : 'Restore';
  $('menuDlg').open && $('menuDlg').close();
  $('pwDlg').showModal(); setTimeout(() => $('pw').focus(), 50);
}
$('mBackup').addEventListener('click', () => { if (!vault.length) { toast('Your vault is empty, so there is nothing to back up yet.'); return; } openPw('backup'); });
$('restoreFile').addEventListener('change', async e => {
  const f = e.target.files && e.target.files[0]; e.target.value = '';
  if (!f) return;
  if (f.size > 20e6) { toast('That file is too big to be a PAYDIRT backup.'); return; }
  restoreText = await f.text(); openPw('restore');
});
$('pwGo').addEventListener('click', async () => {
  const pw = $('pw').value;
  if (pwMode === 'backup') {
    if (pw.length < 6) { $('pwErr').textContent = 'Use at least 6 characters.'; return; }
    if (pw !== $('pw2').value) { $('pwErr').textContent = 'The two passwords don\u2019t match.'; return; }
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify({ app: 'paydirt', v: 1, vault, stats }));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pw, salt), data));
    let bin = ''; for (let i = 0; i < ct.length; i += 0x8000) bin += String.fromCharCode(...ct.subarray(i, i + 0x8000));
    const out = JSON.stringify({ app: 'paydirt-backup', v: 1, salt: b64(salt), iv: b64(iv), data: btoa(bin) });
    const name = 'PAYDIRT backup ' + today() + '.paydirt';
    const blob = new Blob([out], { type: 'application/octet-stream' }), file = new File([blob], name, { type: 'application/octet-stream' });
    $('pwDlg').close();
    let ok = true;
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); } catch (err) { ok = false; if (err.name !== 'AbortError') { download(blob, name); ok = true; } }
    } else download(blob, name);
    if (ok) { settings.lastBackup = today(); saveSettings(); toast('Backup ready. Keep it somewhere safe, such as iCloud Drive or Google Drive.', 4500); }
    return;
  }
  try {
    const f = JSON.parse(restoreText);
    if (f.app !== 'paydirt-backup') throw new Error('not');
    let plain;
    try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) }, await keyFrom(pw, unb64(f.salt)), unb64(f.data)); }
    catch { $('pwErr').textContent = 'That password doesn\u2019t open this backup.'; return; }
    const d = JSON.parse(new TextDecoder().decode(plain));
    const items = (Array.isArray(d.vault) ? d.vault : []).map(clean).filter(Boolean);
    let added = 0;
    items.forEach(it => { if (!vault.some(v => v.id === it.id)) { vault.push(it); added++; } });
    vault.sort((a, b) => b.at - a.at);
    if (d.stats && +d.stats.checks > stats.checks) { stats.checks = Math.min(1e6, +d.stats.checks | 0); saveStats(); }
    saveVault(); $('pwDlg').close(); paintRank(false); renderVault(); show('vault');
    toast(added ? 'Restored ' + added + ' find' + (added === 1 ? '' : 's') + '.' : 'Everything in that backup is already here.', 3500);
  } catch { $('pwErr').textContent = 'That file isn\u2019t a PAYDIRT backup.'; }
});
/* Only keep the fields the app uses, with the types it expects. */
function clean(x) {
  if (!x || typeof x !== 'object') return null;
  const s = (v, n) => String(v == null ? '' : v).slice(0, n || 200), num = v => (isFinite(+v) ? +v : 0);
  const photo = typeof x.photo === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(x.photo) && x.photo.length < 400000 ? x.photo : null;
  return { id: s(x.id, 40) || uid(), kind: x.kind === 'coin' ? 'coin' : 'bill', title: s(x.title, 80), sub: s(x.sub, 120),
    stars: Math.max(0, Math.min(5, num(x.stars) | 0)), lo: num(x.lo), hi: num(x.hi), value: num(x.value),
    parts: (Array.isArray(x.parts) ? x.parts : []).slice(0, 12).map(p => ({ n: s(p && p.n, 80), d: s(p && p.d, 400), lo: num(p && p.lo), hi: num(p && p.hi) })),
    meta: (Array.isArray(x.meta) ? x.meta : []).slice(0, 4).map(m => s(m, 200)), photo, at: num(x.at) || Date.now() };
}

/* ---------- monthly reminder ---------- */
$('mRemind').addEventListener('click', async () => {
  const d = new Date(); d.setDate(d.getDate() + 30);
  const ds = d.toISOString().slice(0, 10).replace(/-/g, '');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PAYDIRT//EN', 'BEGIN:VEVENT', 'UID:paydirt-backup-' + Date.now() + '@paydirt', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART;VALUE=DATE:' + ds, 'RRULE:FREQ=MONTHLY', 'SUMMARY:Back up PAYDIRT', 'DESCRIPTION:Open PAYDIRT\\, tap Menu\\, then Back up my vault.',
    'BEGIN:VALARM', 'TRIGGER:PT10H', 'ACTION:DISPLAY', 'DESCRIPTION:Back up PAYDIRT', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar' }), file = new File([blob], 'PAYDIRT backup reminder.ics', { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') download(blob, file.name); } }
  else download(blob, file.name);
});

/* ---------- share the app ---------- */
$('mShare').addEventListener('click', () => {
  $('menuDlg').close();
  const q = window.qrcode(0, 'M'); q.addData(APP_URL); q.make();
  const box = $('qrBox'); box.textContent = '';
  box.append(el('img', { src: q.createDataURL(8, 2), alt: 'QR code for ' + APP_URL }));
  $('qrUrl').textContent = APP_URL;
  $('qrDlg').showModal();
});
$('qrShare').addEventListener('click', async () => {
  const text = 'Check your cash for hidden value. Open this in Safari or Chrome, then add it to your Home Screen. Everything stays on your phone.';
  if (navigator.share) { try { await navigator.share({ title: 'PAYDIRT', text, url: APP_URL }); } catch {} }
  else { try { await navigator.clipboard.writeText(APP_URL); toast('Link copied.'); } catch { toast(APP_URL, 5000); } }
});

/* ---------- menu ---------- */
$('menuBtn').addEventListener('click', () => {
  $('silverPrice').value = settings.silver.toFixed(2);
  $('silverDate').textContent = new Date(settings.silverDate + 'T12:00').toLocaleDateString();
  $('backupInfo').textContent = settings.lastBackup ? 'Last backup: ' + new Date(settings.lastBackup + 'T12:00').toLocaleDateString() + '.' : 'No backup yet. Back up after a good find.';
  $('mInstall').hidden = standalone();
  $('menuDlg').showModal();
});
$('silverPrice').addEventListener('change', () => {
  const v = parseFloat($('silverPrice').value.replace(/[$,]/g, ''));
  if (v > 0 && v < 10000) { settings.silver = v; settings.silverDate = today(); saveSettings(); $('silverDate').textContent = new Date().toLocaleDateString(); toast('Silver price saved.'); }
  else { $('silverPrice').value = settings.silver.toFixed(2); toast('Enter a price such as 41.19'); }
});
$('mClear').addEventListener('click', () => {
  $('menuDlg').close();
  confirmBox('Delete everything?', 'This removes every find, your rank and your settings from this phone. Back up first if you want to keep them.', () => {
    try { Object.keys(localStorage).filter(k => k.startsWith('pd.')).forEach(k => localStorage.removeItem(k)); } catch {}
    location.reload();
  });
});
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

/* ---------- install ---------- */
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let deferred = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; maybeInstallBar(); });
function maybeInstallBar() { $('installBar').hidden = standalone() || Date.now() - settings.installNo < 14 * 864e5 || !(isIOS || deferred); }
async function install() {
  if (deferred) { deferred.prompt(); try { await deferred.userChoice; } catch {} deferred = null; $('installBar').hidden = true; return; }
  const s = $('installSteps'); s.textContent = '';
  const steps = isIOS
    ? ['Open this page in Safari.', 'Tap Share (the square with an arrow). It may be under the ••• button.', 'Tap Add to Home Screen. Keep Open as Web App on if you see it.', 'Tap Add, then open PAYDIRT from its new icon.']
    : ['Open this page in Chrome.', 'Tap the ⋮ menu.', 'Tap Install app or Add to Home screen.', 'Open PAYDIRT from its new icon.'];
  s.append(el('ol', { cls: 'steps' }, steps.map(t => el('li', { text: t }))),
    el('p', { cls: 'hint mt12', text: 'The installed app keeps its own vault, separate from the browser. Save your finds in the installed app.' }));
  $('menuDlg').open && $('menuDlg').close();
  $('installDlg').showModal();
}
$('installYes').addEventListener('click', install);
$('mInstall').addEventListener('click', install);
$('installNo').addEventListener('click', () => { settings.installNo = Date.now(); saveSettings(); $('installBar').hidden = true; });
maybeInstallBar();

/* ---------- guide ---------- */
(function guide() {
  const tl = $('tierList');
  [...E.TIERS].reverse().forEach(t => tl.append(el('div', { cls: 'tier' }, [starsEl(t.s), el('span', { cls: 'tn', text: t.name }), el('span', { cls: 'tm', text: t.s ? '+$' + t.min.toLocaleString() + (t.s < 5 ? '+' : ' and up') : 'under $1 extra' })])));
  const G = [
    ['Where is the serial number?', ['Every bill has the same serial number printed twice on the front: upper left and lower right. It is 8 digits with letters at the start and end.', 'A star (★) in place of the last letter means a replacement note. Those are scarcer.']],
    ['Fancy serial numbers', ['<b>Solid</b> 77777777. <b>Ladder</b> 12345678. <b>Radar</b> 12344321, reads the same both ways. <b>Repeater</b> 45674567. <b>Low number</b> under 10,000. <b>Binary</b> only 0 and 1.', 'Collectors pay the most for crisp notes with no folds.']],
    ['Seal colors', ['<b>Green:</b> a normal Federal Reserve Note. <b>Blue:</b> a Silver Certificate, issued until the 1960s. <b>Red:</b> a United States Note. <b>Brown or yellow:</b> World War II notes for Hawaii or North Africa.']],
    ['Are $2 bills rare?', ['Not usually. Modern $2 bills from 1976 on are worth face value unless they have a star, a fancy serial number, or are in perfect condition.']],
    ['Silver coins', ['Dimes, quarters and half dollars from 1964 and earlier are 90% silver. Halves from 1965 to 1970 are 40% silver. War nickels from 1942 to 1945 with a big mint mark above the building are 35% silver.', 'Set the silver price in the Menu to keep melt values current.']],
    ['Mint marks', ['<b>P</b> Philadelphia, <b>D</b> Denver, <b>S</b> San Francisco, <b>W</b> West Point. On modern coins the letter is near the date. Before 1968 it is often on the back.']],
    ['Spotting fakes', ['Valuable coins such as the 1943 copper cent and 1914-D cent are often faked. A 1943 cent that sticks to a magnet is the normal steel one. Get anything 4 stars or higher checked by a professional.']],
    ['Selling a find', ['For 1 to 3 stars, eBay sold listings show what people really paid. For 4 or 5 stars, ask a local coin dealer or a grading service such as PCGS, NGC or PMG first.', 'Never clean a coin. Cleaning cuts its value.']],
    ['Your privacy', ['There is no account and no server. Photos are read on your phone and are never uploaded. Your vault is saved only on this phone, so use Menu, Back up my vault now and then.']]
  ];
  const box = $('guide');
  G.forEach(([q, ps]) => {
    const d = el('details', {}, el('summary', { text: q }));
    ps.forEach(p => { const n = el('p'); p.split(/(<b>[^<]+<\/b>)/).forEach(part => { const m = part.match(/^<b>([^<]+)<\/b>$/); n.append(m ? el('b', { text: m[1] }) : part); }); d.append(n); });
    box.append(d);
  });
})();

paintRank(false);

/* ---------- offline support ---------- */
if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded || !store.get('swSeen', false)) { store.set('swSeen', true); return; } reloaded = true; toast('PAYDIRT updated.', 2000); });
}
})();
