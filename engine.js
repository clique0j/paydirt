/* PAYDIRT rarity engine. Pure functions, no page access, so it can be tested on its own.
   All dollar figures are rough collector ranges for circulated examples, not appraisals. */
(function (G) {
'use strict';

const BILLS = [
  { v: 1, l: '$1', p: 'Washington', w: ['ONE'] },
  { v: 2, l: '$2', p: 'Jefferson', w: ['TWO'] },
  { v: 5, l: '$5', p: 'Lincoln', w: ['FIVE'] },
  { v: 10, l: '$10', p: 'Hamilton', w: ['TEN'] },
  { v: 20, l: '$20', p: 'Jackson', w: ['TWENTY'] },
  { v: 50, l: '$50', p: 'Grant', w: ['FIFTY'] },
  { v: 100, l: '$100', p: 'Franklin', w: ['HUNDRED'] }
];

const COINS = [
  { k: 'Penny', v: 0.01, w: ['ONE CENT'], from: 1909 },
  { k: 'Nickel', v: 0.05, w: ['FIVE CENTS'], from: 1913 },
  { k: 'Dime', v: 0.10, w: ['ONE DIME'], from: 1916 },
  { k: 'Quarter', v: 0.25, w: ['QUARTER DOLLAR', 'QUARTER'], from: 1932 },
  { k: 'Half Dollar', v: 0.50, w: ['HALF DOLLAR', 'HALF'], from: 1948 },
  { k: 'Dollar', v: 1.00, w: ['ONE DOLLAR'], from: 1971 }
];

/* Star tiers come from the estimated premium over face value, so bills and coins share one scale. */
const TIERS = [
  { s: 0, min: 0, name: 'Face value', tip: 'Spend it, or keep hunting.' },
  { s: 1, min: 1, name: 'Small bonus', tip: 'Worth a little more than face.' },
  { s: 2, min: 10, name: 'Nice find', tip: 'Collectors pay a premium.' },
  { s: 3, min: 50, name: 'Rare', tip: 'Keep it flat and safe.' },
  { s: 4, min: 250, name: 'Very rare', tip: 'Worth a dealer opinion.' },
  { s: 5, min: 2500, name: 'Jackpot', tip: 'Get it professionally graded.' }
];
function tierFor(premium) {
  let t = TIERS[0];
  for (const x of TIERS) if (premium >= x.min) t = x;
  return t;
}

/* Federal Reserve Bank letters. On $1 and $2 notes the first letter is the bank.
   On newer $5 and up the first letter is the series and the second is the bank. */
const BANKS = { A: 'Boston', B: 'New York', C: 'Philadelphia', D: 'Cleveland', E: 'Richmond', F: 'Atlanta',
  G: 'Chicago', H: 'St. Louis', I: 'Minneapolis', J: 'Kansas City', K: 'Dallas', L: 'San Francisco' };

const SEALS = [
  { k: 'green', l: 'Green', name: 'Federal Reserve Note', lo: 0, hi: 0, d: 'The normal modern note.' },
  { k: 'blue', l: 'Blue', name: 'Silver Certificate', lo: 1, hi: 15, d: 'Issued until the 1960s. Most circulated ones sell for a few dollars over face; stars and older series more.' },
  { k: 'red', l: 'Red', name: 'United States Note', lo: 1, hi: 15, d: 'Red seal notes from 1928 to 1966. Common circulated ones bring a small premium.' },
  { k: 'brown', l: 'Brown', name: 'Hawaii WWII note', lo: 15, hi: 75, d: 'Overprinted HAWAII during World War II so the notes could be voided if captured.' },
  { k: 'yellow', l: 'Yellow', name: 'North Africa WWII note', lo: 15, hi: 75, d: 'Gold seal notes issued to troops in North Africa and Europe in World War II.' }
];

/* ---------- serial numbers ---------- */
function isLadder(d) {
  let a = true, b = true;
  for (let i = 1; i < d.length; i++) { if (+d[i] !== +d[i - 1] + 1) a = false; if (+d[i] !== +d[i - 1] - 1) b = false; }
  return a || b;
}
function isNearLadder(d) {
  let a = 0, b = 0;
  for (let i = 1; i < d.length; i++) { if (+d[i] !== (+d[i - 1] + 1) % 10) a++; if (+d[i] !== (+d[i - 1] + 9) % 10) b++; }
  return a === 1 || b === 1;
}
function birthday(d) {
  const m = +d.slice(0, 2), dd = +d.slice(2, 4), y = +d.slice(4, 8);
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (m >= 1 && m <= 12 && dd >= 1 && dd <= days[m - 1] && y >= 1900 && y <= 2030) return m + '/' + dd + '/' + y;
  return null;
}

/* Parse what a person typed or what the reader saw: "L 12345678 A", "PL12345678*", "12345678". */
function parseSerial(input) {
  const raw = String(input || '').toUpperCase().replace(/★/g, '*').trim();
  const star = raw.includes('*');
  const m = raw.replace(/[^A-Z0-9*]/g, '').match(/^([A-Z]{0,2})(\d{8})([A-Z*]?)$/);
  if (m) return { prefix: m[1], digits: m[2], suffix: m[3] || '', star };
  const digits = (raw.match(/\d/g) || []).join('');
  return { prefix: '', digits, suffix: '', star };
}

function analyzeSerial(input) {
  const p = parseSerial(input);
  const d = p.digits;
  if (!d) return { error: 'Enter the serial number. It is the long number printed twice on the front.' };
  if (d.length !== 8) return { error: 'A serial number has 8 digits. I counted ' + d.length + '. Check the number and try again.' };

  const f = [];
  const add = (n, desc, lo, hi) => f.push({ n, d: desc, lo, hi });
  const uq = new Set(d).size;
  const cnt = {}; for (const c of d) cnt[c] = (cnt[c] || 0) + 1;
  const most = Math.max(...Object.values(cnt));
  const num = parseInt(d, 10);

  if (uq === 1) add('Solid', 'All eight digits match.', 500, 3000);
  if (isLadder(d)) add('True ladder', 'Eight digits in perfect order, up or down.', 1000, 6000);
  else if (isNearLadder(d)) add('Near ladder', 'A ladder that is off by one digit.', 50, 300);
  if (uq > 1 && d === [...d].reverse().join('')) {
    if (d.slice(0, 4) === d[0].repeat(4) || (d[1] === d[0] && d[2] === d[0] && d[5] === d[0])) add('Super radar', 'A radar with matching outer digits, like 88811888.', 150, 600);
    else add('Radar', 'Reads the same forward and backward.', 25, 125);
  }
  if (uq > 1 && d.slice(0, 2).repeat(4) === d) add('Super repeater', 'A two-digit pair repeated four times.', 100, 500);
  else if (uq > 1 && d.slice(0, 4) === d.slice(4)) add('Repeater', 'The first four digits repeat in the last four.', 30, 175);
  if (/^(\d)\1\1\1(\d)\2\2\2$/.test(d) && d[0] !== d[4]) add('Double quad', 'Four of one digit, then four of another.', 100, 500);
  const low = num <= 10000;
  if (uq > 1 && /^[01]+$/.test(d) && !low) add('Binary', 'Only zeros and ones.', 50, 250);
  else if (uq === 2 && !low) add('Two-digit', 'Only two different digits.', 20, 80);
  else if (uq === 3 && !low) add('Trinary', 'Only three different digits.', 8, 30);
  if (num <= 10) add('Ultra-low number', 'Serial 10 or under.', 1000, 8000);
  else if (num <= 100) add('Low number', 'Serial under 100.', 150, 800);
  else if (num <= 1000) add('Low number', 'Serial under 1,000.', 35, 150);
  else if (num <= 10000) add('Low number', 'Serial under 10,000.', 12, 45);
  if (num >= 99990000) add('High number', 'Serial above 99,990,000.', 25, 100);
  if (uq > 1 && most === 7 && !low) add('Seven of a kind', 'Seven of the eight digits match.', 75, 350);
  else if (uq > 2 && most === 6 && !low) add('Six of a kind', 'Six of the eight digits match.', 15, 60);
  if (p.star) add('Star note', 'A star marks a replacement note printed for a damaged sheet.', 2, 40);
  const bd = birthday(d);
  if (bd && f.length === 0) add('Birthday note', 'Looks like a date (' + bd + '). Fun to give as a gift.', 1, 10);

  return { kind: 'serial', parsed: p, digits: d, star: p.star, features: f, bank: bankFor(p.prefix) };
}

function bankFor(prefix) {
  if (!prefix) return null;
  const L = prefix.length === 2 ? prefix[1] : prefix[0];
  return BANKS[L] ? { letter: L, city: BANKS[L] } : null;
}

/* Overlapping patterns are not worth the full sum: take the best one in full, plus a fifth of the rest. */
function combine(parts) {
  if (!parts.length) return { lo: 0, hi: 0 };
  const s = [...parts].sort((a, b) => (b.lo + b.hi) - (a.lo + a.hi));
  let lo = s[0].lo, hi = s[0].hi;
  for (const x of s.slice(1)) { lo += x.lo * 0.2; hi += x.hi * 0.2; }
  return { lo: Math.round(lo), hi: Math.round(hi) };
}

function scoreBill(denomValue, serialResult, sealKey) {
  const parts = [...(serialResult && serialResult.features || [])];
  const seal = SEALS.find(s => s.k === sealKey) || SEALS[0];
  if (seal.k !== 'green') parts.push({ n: seal.name, d: seal.d, lo: seal.lo, hi: seal.hi });
  const r = combine(parts);
  const mid = (r.lo + r.hi) / 2;
  const t = tierFor(mid);
  return { parts, lo: denomValue + r.lo, hi: denomValue + r.hi, value: denomValue + mid, premium: mid, stars: t.s, tier: t };
}

/* ---------- coins ---------- */
/* spot = how to check it yourself. confirm = needs the person to look; otherwise date and mint are enough. */
const VARIETIES = [
  { d: 'Penny', y: 1909, m: 'S', confirm: true, n: '1909-S VDB Lincoln cent', lo: 750, hi: 3500,
    why: 'First-year Lincoln cent with the designer\u2019s initials. Only about 484,000 were made in San Francisco.',
    spot: 'Look for the letters VDB at the bottom of the back, between the wheat stalks.' },
  { d: 'Penny', y: 1909, m: 'S', n: '1909-S Lincoln cent', lo: 100, hi: 300,
    why: 'Low first-year San Francisco mintage, even without VDB.' },
  { d: 'Penny', y: 1914, m: 'D', n: '1914-D Lincoln cent', lo: 200, hi: 4000,
    why: 'A key date with a low Denver mintage. Often faked, so get it checked before selling.' },
  { d: 'Penny', y: 1922, m: '', n: '1922 \u201cNo D\u201d Lincoln cent', lo: 500, hi: 6000,
    why: 'Only Denver made cents in 1922. A worn die left some with no mint mark.' },
  { d: 'Penny', y: 1943, m: '*', confirm: true, n: '1943 copper cent', lo: 100000, hi: 250000,
    why: 'Cents were steel in 1943. A few were struck on leftover copper by mistake. Most claimed ones are fakes or plated.',
    spot: 'A real one is brown like a normal penny and does NOT stick to a magnet. A silver-gray one is the normal steel cent.' },
  { d: 'Penny', y: 1955, m: '', confirm: true, n: '1955 doubled die cent', lo: 1500, hi: 25000,
    why: 'A misaligned die doubled the date and lettering strongly.',
    spot: 'The date and LIBERTY look clearly doubled, like a double exposure, without a magnifier.' },
  { d: 'Penny', y: 1969, m: 'S', confirm: true, n: '1969-S doubled die cent', lo: 25000, hi: 75000,
    why: 'One of the rarest modern doubled dies.',
    spot: 'Strong doubling on the date and IN GOD WE TRUST.' },
  { d: 'Penny', y: 1972, m: '', confirm: true, n: '1972 doubled die cent', lo: 300, hi: 1500,
    why: 'Clear doubling on the front lettering.',
    spot: 'LIBERTY and IN GOD WE TRUST show a clear second outline.' },
  { d: 'Penny', y: 1992, m: '*', confirm: true, n: '1992 \u201cClose AM\u201d cent', lo: 5000, hi: 20000,
    why: 'A proof die was used by mistake on regular cents.',
    spot: 'On the back, the A and M in AMERICA almost touch.' },
  { d: 'Penny', y: 1995, m: '', confirm: true, n: '1995 doubled die cent', lo: 20, hi: 60,
    why: 'Doubling on LIBERTY. Fairly common, still collectible.',
    spot: 'The letters of LIBERTY look doubled under a magnifier.' },
  { d: 'Penny', y: 1999, m: '', confirm: true, n: '1999 \u201cWide AM\u201d cent', lo: 250, hi: 1000,
    why: 'A die meant for proof coins was swapped in.',
    spot: 'On the back, there is a clear gap between the A and M in AMERICA.' },
  { d: 'Nickel', y: 1937, m: 'D', confirm: true, n: '1937-D \u201cThree-legged\u201d Buffalo nickel', lo: 600, hi: 2500,
    why: 'Over-polishing removed one of the buffalo\u2019s front legs from the die.',
    spot: 'The buffalo stands on three legs instead of four.' },
  { d: 'Nickel', y: 1939, m: '', confirm: true, n: '1939 doubled Monticello nickel', lo: 75, hi: 500,
    why: 'Doubling on the back lettering.',
    spot: 'FIVE CENTS and MONTICELLO look doubled.' },
  { d: 'Nickel', y: 1950, m: 'D', n: '1950-D Jefferson nickel', lo: 15, hi: 40,
    why: 'Lowest-mintage regular Jefferson nickel.' },
  { d: 'Dime', y: 1916, m: 'D', n: '1916-D Mercury dime', lo: 1000, hi: 15000,
    why: 'Only 264,000 were made in Denver. The key date of the series.' },
  { d: 'Dime', y: 1942, m: '*', confirm: true, n: '1942/1 Mercury dime overdate', lo: 600, hi: 7500,
    why: 'A 1941 die was re-punched with a 2.',
    spot: 'Look for a 1 showing under the 2 in the date.' },
  { d: 'Dime', y: 1982, m: '', n: '1982 \u201cNo P\u201d Roosevelt dime', lo: 75, hi: 300,
    why: '1982 Philadelphia dimes should have a P. A small batch was struck without it.' },
  { d: 'Dime', y: 1996, m: 'W', n: '1996-W Roosevelt dime', lo: 10, hi: 30,
    why: 'Made at West Point only for mint sets, for the dime\u2019s 50th year.' },
  { d: 'Quarter', y: 1932, m: 'D', n: '1932-D Washington quarter', lo: 150, hi: 1000,
    why: 'First-year Washington quarter with the lowest Denver mintage.' },
  { d: 'Quarter', y: 1932, m: 'S', n: '1932-S Washington quarter', lo: 150, hi: 600,
    why: 'First-year, low-mintage San Francisco issue.' },
  { d: 'Quarter', y: 2004, m: 'D', confirm: true, n: '2004-D Wisconsin \u201cextra leaf\u201d quarter', lo: 100, hi: 400,
    why: 'A die gouge left an extra leaf on the corn.',
    spot: 'On the Wisconsin back, an extra leaf curves up or down on the left of the corn ear.' },
  { d: 'Quarter', y: 2005, m: 'P', confirm: true, n: '2005-P \u201cIn God We Rust\u201d Kansas quarter', lo: 10, hi: 75,
    why: 'Grease filled the die and erased the T in TRUST.',
    spot: 'On a Kansas quarter, the motto reads IN GOD WE RUST.' },
  { d: 'Quarter', y: 2019, m: 'W', n: '2019-W quarter', lo: 5, hi: 15,
    why: 'The first West Point quarters ever released into circulation, on purpose, to start a treasure hunt.' },
  { d: 'Quarter', y: 2020, m: 'W', n: '2020-W quarter', lo: 5, hi: 15,
    why: 'West Point circulation quarters. Only about 2 million of each design.' },
  { d: 'Half Dollar', y: 1970, m: 'D', n: '1970-D Kennedy half dollar', lo: 10, hi: 25,
    why: 'Released only in mint sets, never into circulation.' },
  { d: 'Dollar', y: 1979, m: 'P', confirm: true, n: '1979-P \u201cWide rim\u201d Susan B. Anthony dollar', lo: 20, hi: 80,
    why: 'A die change put the date close to the rim.',
    spot: 'The date almost touches the rim of the coin.' }
];

/* Silver content in troy ounces. */
function silverFor(denom, year, mint) {
  if (!year) return null;
  if (denom === 'Dime' && year <= 1964) return { oz: 0.07234, n: '90% silver dime', d: 'Dimes from 1964 and earlier are 90% silver.' };
  if (denom === 'Quarter' && year <= 1964) return { oz: 0.18084, n: '90% silver quarter', d: 'Quarters from 1964 and earlier are 90% silver.' };
  if (denom === 'Half Dollar' && year <= 1964) return { oz: 0.36169, n: '90% silver half dollar', d: 'Half dollars from 1964 and earlier are 90% silver.' };
  if (denom === 'Half Dollar' && year >= 1965 && year <= 1970) return { oz: 0.14792, n: '40% silver half dollar', d: 'Half dollars from 1965 to 1970 are 40% silver.' };
  if (denom === 'Nickel' && ((year === 1942 && (mint === 'P' || mint === 'S')) || (year >= 1943 && year <= 1945)))
    return { oz: 0.05626, n: 'Silver war nickel', d: 'World War II nickels are 35% silver. Look for a large P, D or S above Monticello on the back.' };
  return null;
}

function checkCoin(denom, year, mint, silverPrice, confirmed) {
  const meta = COINS.find(c => c.k === denom);
  if (!meta) return { error: 'Pick the coin type.' };
  year = parseInt(year, 10);
  if (!year || year < 1793 || year > new Date().getFullYear() + 1) return { error: 'Enter the 4-digit year on the coin.' };
  mint = String(mint || '').toUpperCase();
  confirmed = confirmed || {};
  const parts = [], checks = [];
  const s = silverFor(denom, year, mint);
  let melt = 0;
  if (s && silverPrice > 0) {
    melt = s.oz * silverPrice;
    parts.push({ n: s.n, d: s.d + ' Melt value at $' + silverPrice.toFixed(2) + ' an ounce.', lo: melt - meta.v, hi: melt * 1.15 - meta.v });
  }
  VARIETIES.forEach((v, i) => {
    if (v.d !== denom || v.y !== year) return;
    if (v.m !== '*' && v.m !== mint) return;
    if (v.confirm) {
      checks.push({ i, n: v.n, spot: v.spot, why: v.why, lo: v.lo, hi: v.hi, on: !!confirmed[i] });
      if (confirmed[i]) parts.push({ n: v.n, d: v.why, lo: v.lo, hi: v.hi });
    } else parts.push({ n: v.n, d: v.why, lo: v.lo, hi: v.hi });
  });
  /* Rare dates are not worth date value plus melt: use the best one, not a blend. */
  const best = parts.sort((a, b) => (b.lo + b.hi) - (a.lo + a.hi))[0];
  const lo = best ? Math.max(0, best.lo) : 0, hi = best ? Math.max(0, best.hi) : 0;
  const mid = (lo + hi) / 2;
  const t = tierFor(mid);
  return { kind: 'coin', denom, year, mint, face: meta.v, parts, checks, lo: meta.v + lo, hi: meta.v + hi,
    value: meta.v + mid, premium: mid, stars: t.s, tier: t };
}

/* ---------- reading OCR text ---------- */
const LOOK = { O: '0', Q: '0', D: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6' };

/* Find a serial number in text the reader returned. Returns the best candidate or null. */
function findSerial(text) {
  const t = String(text || '').toUpperCase().replace(/[★✱]/g, '*');
  const out = [];
  const re = /\b([A-Z]{1,2})\s?(\d[0-9OQDILTZSBG]{6}\d)(?!\d)\s?([A-Z*]?)/g;
  let m;
  while ((m = re.exec(t))) {
    const raw = m[2];
    const fixed = raw.split('').map(c => LOOK[c] || c).join('');
    const realDigits = (raw.match(/\d/g) || []).length;
    if (realDigits < 6) continue;
    const prefix = m[1];
    let score = realDigits;
    if (/[A-L]$/.test(prefix)) score += 2;
    if (prefix.length === 2) score += 1;
    if (m[3]) score += 1;
    out.push({ prefix, digits: fixed, suffix: m[3] || '', star: m[3] === '*', score, text: m[0].trim() });
  }
  if (!out.length) {
    const d = t.match(/\b\d{8}\b/);
    if (d) out.push({ prefix: '', digits: d[0], suffix: '', star: false, score: 4, text: d[0] });
  }
  out.sort((a, b) => b.score - a.score);
  if (!out.length) return null;
  /* Bills print the serial twice; seeing the same digits twice is strong evidence. */
  const best = out[0];
  best.twice = out.filter(x => x.digits === best.digits).length >= 2;
  best.display = (best.prefix + ' ' + best.digits + ' ' + (best.suffix || '')).trim();
  return best;
}

/* Score each denomination from what the reader saw.
   words: [{text, conf, h}] where h is the word's height as a share of the photo's short side.
   Small numbers are ignored: a bill is covered in tiny print that the reader turns into stray 1s and 2s.
   serial: the serial the reader found, if any. One letter before it means a $1 or $2; two letters means $5 and up. */
/* Does a read word look like a portrait name? Allows one wrong letter, and a partly read name such as RAMILT for HAMILTON. */
function nameLike(t, name) {
  if (t === name) return true;
  if (t.length < 5) return false;
  const need = Math.min(name.length, Math.max(5, Math.ceil(name.length * 0.6)));
  for (let off = -(t.length - 1); off < name.length; off++) {
    let over = 0, miss = 0;
    for (let i = 0; i < t.length; i++) { const j = i + off; if (j < 0 || j >= name.length) continue; over++; if (t[i] !== name[j]) miss++; }
    if (over >= need && miss <= 1) return true;
  }
  return false;
}
function near(a, b) {
  if (a === b) return true;
  if (b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}
const BIG = 0.06;
function guessBill(words, serial) {
  const W = (words || []).map(w => ({ t: String(w.text || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), c: +w.conf || 0, h: +w.h || 0 })).filter(w => w.t);
  const sc = BILLS.map(b => ({ b, s: 0, why: [], word: 0, name: 0, num: 0 }));
  const hundred = W.some(w => w.c >= 60 && w.t === 'HUNDRED');
  for (const w of W) {
    for (const x of sc) {
      const b = x.b;
      if (w.c >= 60 && b.w.includes(w.t) && !(b.v === 1 && hundred)) {
        x.s += x.word ? (x.word < 3 ? 1 : 0) : 5; x.word++;
        if (x.word === 1) x.why.push('Read the word \u201c' + w.t + '\u201d (' + Math.round(w.c) + '% sure)');
      }
      if (w.c >= 0 && w.t.length >= 5 && nameLike(w.t, b.p.toUpperCase())) {
        if (!x.name) { x.s += 5; x.why.push('Read the portrait name \u201c' + b.p.toUpperCase() + '\u201d'); }
        x.name++;
      }
      if (w.c >= 55 && w.t === String(b.v) && w.h >= BIG && x.num < 3) {
        x.s += 3; x.num++;
        if (x.num === 1) x.why.push('Saw a large ' + b.v + ' printed on the note');
      }
    }
  }
  if (serial && serial.prefix && serial.suffix) {
    const small = serial.prefix.length === 1;
    sc.forEach(x => { if ((x.b.v <= 2) === small) x.s += 1.5; });
  }
  sc.sort((a, b) => b.s - a.s);
  const top = sc[0], second = sc[1];
  if (top.s < 3) return null;
  const margin = (top.s - second.s) / top.s;
  if (serial && serial.prefix && serial.suffix && (top.b.v <= 2) === (serial.prefix.length === 1)) top.why.push(serial.prefix.length === 1 ? 'One letter before the serial, as on $1 and $2 notes' : 'Two letters before the serial, as on $5 and larger notes');
  const conf = Math.round(Math.max(5, Math.min(97, (30 + 6 * top.s) * (0.35 + 0.65 * margin))));
  const sure = top.s >= 5 && margin >= 0.4 && (top.word + top.name + top.num) > 0;
  return { bill: top.b, confidence: sure ? conf : Math.min(conf, 45), sure, why: top.why.slice(0, 4),
    runnerUp: second.s > 0 ? second.b : null };
}

function guessSeal(text) {
  const t = String(text || '').toUpperCase();
  if (/SILVER\s*CERTIFICATE/.test(t)) return { k: 'blue', why: 'Read \u201cSILVER CERTIFICATE\u201d' };
  if (/UNITED\s*STATES\s*NOTE/.test(t)) return { k: 'red', why: 'Read \u201cUNITED STATES NOTE\u201d' };
  if (/HAWAII/.test(t)) return { k: 'brown', why: 'Read \u201cHAWAII\u201d' };
  return null;
}

function guessCoin(text, words, color) {
  const t = String(text || '').toUpperCase().replace(/\s+/g, ' ');
  const why = [];
  let coin = null;
  for (const c of COINS) for (const w of c.w) if (!coin && t.includes(w)) { coin = c; why.push('Read \u201c' + w + '\u201d'); }
  const years = (t.match(/\b(17|18|19|20)\d\d\b/g) || []).map(Number).filter(y => y <= new Date().getFullYear());
  if (!coin && color === 'copper') { coin = COINS[0]; why.push('The coin looks copper colored, like a penny'); }
  let year = null;
  if (years.length) { year = years[0]; why.push('Read the date ' + year); }
  const W = (words || []).filter(w => w.conf);
  const mean = W.length ? W.reduce((s, w) => s + w.conf, 0) / W.length : 40;
  let conf = (coin ? (why[0] && why[0].startsWith('Read') ? 45 : 20) : 0) + (year ? 35 : 0);
  conf = Math.round(conf * (0.6 + 0.4 * mean / 100));
  return { coin, year, confidence: conf, why };
}

G.PDEngine = { nameLike, BILLS, COINS, TIERS, SEALS, BANKS, VARIETIES, tierFor, parseSerial, analyzeSerial, scoreBill, checkCoin,
  silverFor, findSerial, guessBill, guessSeal, guessCoin, combine };
})(typeof window !== 'undefined' ? window : globalThis);
