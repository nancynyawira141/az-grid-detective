/* AZ Grid Detective — front end. All numbers come from work/pipeline.py (hourly.json / daily.json / meta.json).
   Rankings, headlines and explanations are computed here by deterministic code from those tables. */
'use strict';
let D, DAILY = {}, META, N, LAST, MAPGEO, Q = {};
const TZ = -7 * 3600;
const F = { MISSING: 1, LOW: 2, SPIKE_D: 4, SPIKE_G: 8, FC_INV: 16, BAL: 32, ADJ: 64, HARD: 15 };
const FUEL = ['coal', 'gas', 'nuclear', 'solar', 'wind', 'hydro', 'battery', 'other'];
const FCOL = { coal: '#8b8f99', gas: '#f59e0b', nuclear: '#a78bfa', solar: '#fde047', wind: '#4ade80', hydro: '#38bdf8', battery: '#f472b6', other: '#64748b', imports: '#4fd8a8' };
const FNAME = { coal: 'Coal', gas: 'Natural gas', nuclear: 'Nuclear', solar: 'Solar', wind: 'Wind', hydro: 'Hydro', battery: 'Batteries (net)', other: 'Other', imports: 'Imports from neighbours' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SEASONS = { winter: [12, 1, 2], spring: [3, 4, 5], summer: [6, 7, 8], fall: [9, 10, 11] };
const TOD = { morning: [7, 11], afternoon: [12, 17], evening: [18, 22] };
const state = { from: 0, to: 0, preset: '', sel: null, tab: 'overview', inv: 'weird', ifilt: { season: 'all', tod: 'all', dt: 'all', n: 20, suspect: false, rank: 'mw', rdir: 'both', rwin: 'r3' }, fcRank: 'mw', heat: 'mape' };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ------------------------------------------------------------------ helpers */
const num = x => x != null && isFinite(x);
const fmt = (x, d = 0) => num(x) ? Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
const sgn = (x, d = 0) => num(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + fmt(Math.abs(x), d) : '–';
const pct = (x, d = 1) => num(x) ? sgn(x, d) + '%' : '–';
const def = (t, tip) => `<span class="def" data-def="${tip.replace(/"/g, '&quot;')}">${t}</span>`;
function ymdOf(t) { const d = new Date((t - 3600 + TZ) * 1000); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
function ymdStr(y) { return `${Math.floor(y / 10000)}-${String(Math.floor(y / 100) % 100).padStart(2, '0')}-${String(y % 100).padStart(2, '0')}`; }
function strYmd(s) { return +s.replace(/-/g, ''); }
function dlabel(y) { return `${MONTHS[Math.floor(y / 100) % 100 - 1]} ${y % 100}, ${Math.floor(y / 10000)}`; }
function dshort(y) { return `${MONTHS[Math.floor(y / 100) % 100 - 1]} ${y % 100}`; }
function dowOf(y) { return DOW[new Date(Date.UTC(Math.floor(y / 10000), Math.floor(y / 100) % 100 - 1, y % 100)).getUTCDay()]; }
function h12(h) { h = h % 24; return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? ' AM' : ' PM'); }
function hrLabel(he) { const a = h12(he - 1), b = h12(he), [an, am] = a.split(' '), [bn, bm] = b.split(' '); return am === bm ? `${an}–${bn} ${am}` : `${a}–${b}`; }
function startStr(i) { return new Date((D.t[i] - 3600 + TZ) * 1000).toISOString().slice(0, 16).replace('T', ' '); }
function seasonOf(m) { return m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'fall'; }
function todOf(he) { return he >= 7 && he <= 11 ? 'morning' : he >= 12 && he <= 17 ? 'afternoon' : he >= 18 && he <= 22 ? 'evening' : 'night'; }
const hard = i => (D.fl[i] & F.HARD) !== 0;
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
function median(a) { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
function col(o) { return Object.keys(o).sort((a, b) => a - b).map(k => o[k]); }
function download(name, text, type = 'text/plain') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); }
function when(i) { return `${dlabel(D.ymd[i])}, ${hrLabel(D.he[i])}`; }
function strength(z) { if (!num(z)) return '–'; const a = Math.abs(z); if (a < 1) return 'normal'; const w = a < 2 ? 'a bit' : a < 3 ? 'notably' : a < 5 ? 'strongly' : 'extremely'; return `${w} ${z > 0 ? 'higher' : 'lower'}`; }
function swingWord(z) { return strength(z).replace('higher', 'faster').replace('lower', 'slower'); }
function scoreLabel(w) { if (!num(w)) return ''; return w >= Q.p999 ? 'extremely unusual' : w >= Q.p99 ? 'very unusual' : w >= Q.p90 ? 'unusual' : 'within the typical range'; }
const oneIn = p => !num(p) ? '–' : p >= 99.9 ? '1 in 1,000+' : `1 in ${fmt(Math.round(100 / (100 - p)))}`;

/* ------------------------------------------------------------------ load & precompute */
async function load() {
  const [h, d, m, g] = await Promise.all(['hourly', 'daily', 'meta', 'az_counties'].map(n => fetch(`data/${n}.json`).then(r => r.json())));
  D = h; META = m; MAPGEO = g; N = D.t.length;
  D.ymd = new Array(N); D.mon = new Array(N); D.yr = new Array(N);
  for (let i = 0; i < N; i++) { const y = ymdOf(D.t[i]); D.ymd[i] = y; D.yr[i] = Math.floor(y / 10000); D.mon[i] = Math.floor(y / 100) % 100; }
  const dc = {}; for (const k in d) dc[k] = col(d[k]);
  DAILY = dc; DAILY.byDate = {}; dc.date.forEach((s, j) => DAILY.byDate[s] = j);
  LAST = N - 1; while (LAST > 0 && D.d[LAST] == null) LAST--;
  D.dayStart = {}; for (let i = 0; i < N; i++) if (D.he[i] === 1) D.dayStart[D.ymd[i]] = i;
  const ws = D.w.filter(num).sort((a, b) => a - b), q = p => ws[Math.min(ws.length - 1, Math.floor(p * ws.length))];
  Q = { p90: q(.90), p99: q(.99), p999: q(.999) };
}

/* ------------------------------------------------------------------ period */
function presets() {
  const end = D.ymd[LAST], ey = Math.floor(end / 10000);
  const back = n => { const dt = new Date(Date.UTC(ey, Math.floor(end / 100) % 100 - 1, end % 100) - (n - 1) * 86400000); return dt.getUTCFullYear() * 10000 + (dt.getUTCMonth() + 1) * 100 + dt.getUTCDate(); };
  const P = [['Last 24 hours', D.ymd[Math.max(0, LAST - 23)], end, 1], ['Last 7 days', back(7), end, 1], ['Last 30 days', back(30), end, 1], [`Summer ${ey}`, ey * 10000 + 601, ey * 10000 + 831, 1], [`${ey} so far`, ey * 10000 + 101, end, 1], [`Year ${ey - 1}`, (ey - 1) * 10000 + 101, (ey - 1) * 10000 + 1231, 1], ['All time (2019 →)', 20190101, end, 1]];
  for (let y = ey - 1; y >= 2022; y--) P.push([`Summer ${y}`, y * 10000 + 601, y * 10000 + 831, 0]);
  for (let y = ey - 2; y >= 2019; y--) P.push([`Year ${y}`, y * 10000 + 101, y * 10000 + 1231, 0]);
  return P;
}
let PRESETS = [];
function setPeriod(from, to, label) {
  state.from = from; state.to = to; state.preset = label || 'Custom'; rangeCache = null;
  $('#from').value = ymdStr(from); $('#to').value = ymdStr(to);
  $$('#chips .chip2').forEach(c => c.classList.toggle('on', c.dataset.p === state.preset));
  $('#more').value = PRESETS.some(p => p[0] === state.preset && !p[3]) ? state.preset : '';
  const idx = rangeIdx(); const days = new Set(idx.map(i => D.ymd[i])).size;
  $('#showing').innerHTML = state.preset === 'Last 24 hours' ? `Showing <b>the last 24 hours</b> · ${dshort(D.ymd[idx[0]])}, ${hrLabel(D.he[idx[0]])} → ${dshort(D.ymd[LAST])}, ${hrLabel(D.he[LAST])}` : `Showing <b>${periodText()}</b> · ${fmt(days)} days`;
  if (state.sel != null && !(D.ymd[state.sel] >= from && D.ymd[state.sel] <= to)) state.sel = null;
  renderAll();
}
let rangeCache = null;
function rangeIdx() { if (rangeCache) return rangeCache; const r = []; if (state.preset === 'Last 24 hours') { for (let i = Math.max(0, LAST - 23); i <= LAST; i++) r.push(i); return rangeCache = r; } for (let i = 0; i < N; i++) if (D.ymd[i] >= state.from && D.ymd[i] <= state.to) r.push(i); return rangeCache = r; }
function periodText() { if (state.preset === 'Last 24 hours') return 'the last 24 hours'; return state.from === state.to ? dlabel(state.from) : `${dshort(state.from)}${Math.floor(state.from / 10000) !== Math.floor(state.to / 10000) ? ', ' + Math.floor(state.from / 10000) : ''} – ${dlabel(state.to)}`; }
const intro = t => `<div class="intro">${t} <span class="mini">· Everything on this tab follows the time period above (${periodText()}).</span></div>`;

/* ------------------------------------------------------------------ small UI builders */
function chips(i) {
  const c = []; const e = D.errp[i];
  if (num(e) && e >= 5) c.push('<span class="chip r">Above forecast</span>'); if (num(e) && e <= -5) c.push('<span class="chip b">Below forecast</span>');
  if (Math.abs(D.zr[i]) >= 3) c.push('<span class="chip a">Fast swing</span>');
  if (Math.abs(D.zm[i]) >= 3) c.push('<span class="chip v">Fuel mix shift</span>');
  if (Math.abs(D.zi[i]) >= 3) c.push('<span class="chip g">Imports shift</span>');
  if (Math.abs(D.zd[i]) >= 3) c.push(`<span class="chip ${D.zd[i] > 0 ? 'r' : 'b'}">Demand ${D.zd[i] > 0 ? 'high' : 'low'} for the time</span>`);
  if (hard(i)) c.push('<span class="chip r">⚠ Unreliable readings</span>'); else { if (D.fl[i] & F.BAL) c.push('<span class="chip a">Supply doesn\'t add up</span>'); if (D.fl[i] & F.ADJ) c.push('<span class="chip a">EIA corrected</span>'); }
  if (D.fl[i] & F.FC_INV) c.push('<span class="chip a">No forecast</span>');
  return c.join('');
}
function bars(i) {
  const k = [['cd', 'Demand vs normal'], ['cf', 'Forecast gap'], ['cr', 'Swing speed'], ['cm', 'Fuel mix'], ['ci', 'Imports']];
  return `<span class="bars">${k.map(([c, n]) => `<i title="${n}: ${num(D[c][i]) ? D[c][i].toFixed(0) : 'n/a'} of 100" style="height:${num(D[c][i]) ? Math.max(1, D[c][i] / 100 * 22) : 1}px;opacity:${num(D[c][i]) ? 1 : .25}"></i>`).join('')}</span>`;
}
function table(cols, rows) {
  const h = `<tr>${cols.map(c => `<th>${c.h}</th>`).join('')}</tr>`;
  const b = rows.map(r => `<tr class="row" data-i="${r.i}">${cols.map(c => `<td>${c.f(r.i, r)}</td>`).join('')}</tr>`).join('');
  return `<div class="scroll"><table>${h}${b}</table></div>`;
}
function wireRows(el) { $$('tr.row', el).forEach(tr => tr.onclick = () => openDeepDive(+tr.dataset.i)); }
const BASE = { paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)', font: { color: '#cfd9ee', size: 12 }, margin: { l: 60, r: 16, t: 30, b: 50 }, xaxis: { gridcolor: '#24324f', zeroline: false }, yaxis: { gridcolor: '#24324f', zeroline: false, automargin: true }, legend: { orientation: 'h', y: 1.14 }, hovermode: 'x unified' };
function plot(id, traces, layout = {}, onclick) {
  const el = typeof id === 'string' ? document.getElementById(id) : id; if (!el) return;
  const fix = a => ({ ...a, title: typeof a.title === 'string' ? { text: a.title, standoff: 8 } : a.title });
  const L = { ...BASE, ...layout, xaxis: fix({ ...BASE.xaxis, ...(layout.xaxis || {}) }), yaxis: fix({ ...BASE.yaxis, ...(layout.yaxis || {}) }) };
  Plotly.react(el, traces, L, { displaylogo: false, responsive: true, displayModeBar: false });
  if (onclick) { el.removeAllListeners && el.removeAllListeners('plotly_click'); el.on('plotly_click', e => { const p = e.points[0]; if (p && p.customdata != null) onclick(p.customdata); }); }
}
function kpi(label, value, sub, cls = '', tip, click, meaning) {
  return `<div class="card kpi ${click ? 'click' : ''}" ${click ? `data-click="${click}"` : ''}><div class="l">${tip ? def(label, tip) : label}</div><div class="v ${cls}">${value}</div><div class="s">${sub || ''}</div>${meaning ? `<div class="m">${meaning}</div>` : ''}</div>`;
}

/* ------------------------------------------------------------------ analytics */
function fcStats(idx) {
  const v = idx.filter(i => num(D.err[i]) && !hard(i)); if (!v.length) return null;
  const e = v.map(i => D.err[i]), p = v.map(i => D.errp[i]);
  return { n: v.length, mae: mean(e.map(Math.abs)), mape: mean(p.map(Math.abs)), bias: mean(e), biasp: mean(p), within5: v.filter(i => Math.abs(D.errp[i]) <= 5).length / v.length * 100, under: v.filter(i => D.errp[i] >= 5).length, over: v.filter(i => D.errp[i] <= -5).length };
}
function pass(i, f) {
  if (f.season !== 'all' && seasonOf(D.mon[i]) !== f.season) return false;
  if (f.tod !== 'all' && todOf(D.he[i]) !== f.tod) return false;
  if (f.dt !== 'all' && (f.dt === 'weekend') !== (D.wk[i] === 1)) return false;
  return true;
}
const INV = {
  weird: { name: 'Most Unusual Hours', icon: '🕵️', what: 'Hours that stand out the most compared with similar hours in the past (same time of day, same time of year, weekday vs weekend). The <b>unusual score</b> (0–100) blends five checks: demand level, forecast gap, how fast demand swung, fuel mix, and imports.', key: i => D.w[i] },
  under: { name: 'Demand Higher Than Forecast', icon: '📈', what: 'Hours when customers used <b>more</b> power than AZPS predicted the day before. Big gaps mean the grid had to cover demand nobody planned for.', key: (i, f) => num(D.err[i]) && D.err[i] > 0 ? (f.rank === 'pct' ? D.errp[i] : D.err[i]) : null },
  over: { name: 'Demand Lower Than Forecast', icon: '📉', what: 'Hours when customers used <b>less</b> power than predicted — expected peaks that never arrived.', key: (i, f) => num(D.err[i]) && D.err[i] < 0 ? (f.rank === 'pct' ? -D.errp[i] : -D.err[i]) : null },
  ramp: { name: 'Fast Swings in Demand', icon: '⛰️', what: 'The fastest rises and falls in demand over 1 or 3 hours — the moments that are hardest for a grid to follow (for example, evenings when solar fades while air conditioners keep running).', key: (i, f) => { const v = D[f.rwin][i]; if (!num(v)) return null; if (f.rdir === 'up' && v < 0) return null; if (f.rdir === 'down' && v > 0) return null; return Math.abs(v); } },
  mix: { name: 'Fuel Mix Shifts', icon: '🔥', what: 'Hours when the share of gas, coal or solar in AZPS\'s generation was unusual for that time of day and year.', key: i => num(D.zm[i]) ? Math.abs(D.zm[i]) : null },
  inter: { name: 'Import Surges & Drops', icon: '🔌', what: 'Hours when AZPS imported unusually much or little power from neighbouring grids.', key: i => num(D.zi[i]) ? Math.abs(D.zi[i]) : null },
  suspect: { name: 'Hours Set Aside', icon: '🧪', what: 'Hours where the reported numbers look like <b>glitches</b> rather than real grid behaviour (for example demand jumping 60% for a single hour and then snapping back). We keep these out of every other ranking so they don\'t fool us.', key: i => hard(i) ? 1 : null }
};
function ranked(id, f, idx, n) {
  const cfg = INV[id], out = [];
  for (const i of idx) {
    if (!pass(i, f)) continue;
    if (id !== 'suspect' && !f.suspect && hard(i)) continue;
    const k = cfg.key(i, f); if (k == null || !isFinite(k)) continue; out.push({ i, k });
  }
  if (id === 'suspect') out.sort((a, b) => Math.abs((D.d[b.i] || 0) - (D.bm[b.i] || 0)) - Math.abs((D.d[a.i] || 0) - (D.bm[a.i] || 0)));
  else out.sort((a, b) => b.k - a.k);
  return out.slice(0, n);
}
function dateCell(i) { return `${dlabel(D.ymd[i])} <span class="mini">${dowOf(D.ymd[i])}</span>`; }
const C = {
  date: { h: 'Date', f: i => dateCell(i) },
  time: { h: def('Time of day', 'The one-hour block, Arizona time. "5–6 PM" = 5:00 to 6:00 PM.'), f: i => hrLabel(D.he[i]) },
  d: { h: def('Actual demand', 'Electricity customers actually used, in megawatts (MW). 1 MW powers roughly 160 Arizona homes (APS).'), f: i => fmt(D.d[i]) + ' MW' },
  f: { h: def('Forecast', 'What AZPS predicted the day before for this hour.'), f: i => fmt(D.f[i]) + ' MW' },
  gap: { h: def('Forecast gap', 'Actual demand minus forecast. Plus (+) = demand was higher than predicted; minus (−) = lower.'), f: i => num(D.err[i]) ? `<span class="${D.err[i] > 0 ? 'up' : 'dn'}">${sgn(D.err[i])} MW</span> <span class="mini">(${pct(D.errp[i], 0)})</span>` : '–' },
  rare: { h: def('How rare', 'How often a gap this big happens at the same time of day in the same season, 2019–2026. "1 in 300" = only about 1 in 300 similar hours has a bigger gap.'), f: i => oneIn(D.pa[i]) },
  run: { h: def('Lasted', 'How many hours in a row demand stayed at least 5% above or below the forecast.'), f: i => D.run[i] ? `${Math.abs(D.run[i])} h ${D.run[i] > 0 ? 'above' : 'below'}` : '' },
  w: { h: def('Unusual score', '0–100 blend of five checks: demand level 30%, forecast gap 25%, swing speed 15%, fuel mix 15%, imports 15%.'), f: i => num(D.w[i]) ? `<b>${D.w[i].toFixed(0)}</b> <span class="mini">${scoreLabel(D.w[i])}</span>` : '–' },
  comp: { h: def('What drove it', 'Five bars, left to right: demand level · forecast gap · swing speed · fuel mix · imports. Taller = more unusual. Hover a bar for its value.'), f: i => bars(i) },
  chips: { h: 'Why it stands out', f: i => chips(i) },
  r1: { h: '1-hour change', f: i => sgn(D.r1[i]) + ' MW' }, r3: { h: '3-hour change', f: i => sgn(D.r3[i]) + ' MW' },
  zr: { h: 'Speed vs normal', f: i => swingWord(D.zr[i]) },
  zm: { h: 'Shift vs normal', f: i => num(D.zm[i]) ? `${['gas', 'coal', 'solar'][D.zmf[i]]}: ${strength(D.zm[i])}` : '–' },
  zi: { h: 'Imports vs normal', f: i => strength(D.zi[i]) }, imp: { h: def('Net imports', 'Power flowing INTO AZPS from neighbouring grids, minus power flowing out.'), f: i => num(D.ic[i]) ? fmt(-D.ic[i]) + ' MW' : '–' },
  gas: { h: 'Gas', f: i => fmt(D.gas[i]) + ' MW' }, solar: { h: 'Solar', f: i => fmt(D.solar[i]) + ' MW' }, coal: { h: 'Coal', f: i => fmt(D.coal[i]) + ' MW' },
  why: { h: 'Why we doubt it', f: i => flagWhy(i) }, raw: { h: 'Reported', f: i => fmt(D.dr[i]) + ' MW' }, nb: { h: 'Typical for then', f: i => fmt(D.bm[i]) + ' MW' }
};
function flagWhy(i) {
  const w = [];
  if (D.fl[i] & F.MISSING) w.push('no demand reported'); if (D.fl[i] & F.LOW) w.push('implausibly low'); if (D.fl[i] & F.SPIKE_D) w.push('jumps away from the hours before and after');
  if (D.fl[i] & F.SPIKE_G) w.push('generation spike'); return w.join('; ') || '–';
}
const INV_COLS = {
  weird: [C.date, C.time, C.w, C.comp, C.d, C.f, C.gap, C.chips],
  under: [C.date, C.time, C.f, C.d, C.gap, C.rare, C.run, C.chips], over: [C.date, C.time, C.f, C.d, C.gap, C.rare, C.run, C.chips],
  ramp: [C.date, C.time, C.d, C.r1, C.r3, C.zr, C.chips], mix: [C.date, C.time, C.gas, C.coal, C.solar, C.zm, C.chips], inter: [C.date, C.time, C.imp, C.zi, C.d, C.chips],
  suspect: [C.date, C.time, C.raw, C.d, C.nb, C.f, C.why]
};

/* ------------------------------------------------------------------ MAP */
const SERVED = ['Coconino', 'Yavapai', 'Yuma', 'Cochise', 'Gila'];
function drawMap(el, latest) {
  const feats = MAPGEO.features, W = 420; let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9;
  const cl = Math.cos(34.2 * Math.PI / 180); const pr = ([lo, la]) => [lo * cl, -la];
  const rings = f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  feats.forEach(f => rings(f).forEach(p => p.forEach(r => r.forEach(c => { const [x, y] = pr(c); mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mny = Math.min(mny, y); mxy = Math.max(mxy, y); }))));
  const k = (W - 40) / (mxx - mnx), H = (mxy - mny) * k + 40, T = ([lo, la]) => { const [x, y] = pr([lo, la]); return [20 + (x - mnx) * k, 20 + (y - mny) * k]; };
  const path = f => rings(f).map(p => p.map(r => 'M' + r.map(c => T(c).map(v => v.toFixed(1)).join(',')).join('L') + 'Z').join('')).join('');
  const cities = [['Phoenix', 33.4484, -112.074, 1], ['Flagstaff', 35.1983, -111.6513], ['Prescott', 34.54, -112.4685], ['Yuma', 32.6927, -114.6277]];
  const ph = T([-112.074, 33.4484]);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H.toFixed(0)}" role="img" aria-label="Map of Arizona with Phoenix highlighted">
   <defs><radialGradient id="glow"><stop offset="0" stop-color="#ffb547" stop-opacity=".9"/><stop offset="1" stop-color="#ffb547" stop-opacity="0"/></radialGradient></defs>
   ${feats.map(f => { const n = f.properties.name, t = n === 'Maricopa' ? 0 : SERVED.includes(n) ? 1 : 2; return `<path d="${path(f)}" fill="${['rgba(255,181,71,.45)', 'rgba(79,216,168,.30)', 'rgba(85,168,255,.05)'][t]}" stroke="${['#ffb547', '#4fd8a8', '#2c4372'][t]}" stroke-width="${t === 0 ? 1.8 : t === 1 ? 1.2 : .7}"><title>${n} County — ${['Phoenix metro: the heart of the AZPS service area', 'named in APS sources as part of its service area', 'not confirmed as served by APS in the sources we found'][t]}</title></path>`; }).join('')}
   <circle cx="${ph[0]}" cy="${ph[1]}" r="40" fill="url(#glow)" opacity=".55"/>
   <circle class="dotp" cx="${ph[0]}" cy="${ph[1]}" r="6" fill="none" stroke="#ffb547" stroke-width="2"/>
   ${cities.map(([n, la, lo, big]) => { const [x, y] = T([lo, la]); return `<circle cx="${x}" cy="${y}" r="${big ? 5.5 : 3.5}" fill="${big ? '#ffb547' : '#cfe0ff'}"/><text x="${x + 8}" y="${y + 4}" fill="#e8eef9" font-size="${big ? 13 : 11}" font-weight="${big ? 700 : 400}">${n}</text>`; }).join('')}
   <g transform="translate(${Math.max(12, ph[0] - 190)},${ph[1] + 30})"><rect width="176" height="50" rx="10" fill="rgba(10,16,32,.88)" stroke="#ffb547"/><text x="10" y="20" fill="#93a4c4" font-size="11">Latest hour · AZPS demand</text><text x="10" y="41" fill="#fff" font-size="19" font-weight="800">${latest}</text></g>
   <g transform="translate(12,${(H - 66).toFixed(0)})" font-size="10.5" fill="#c3d0e8"><rect width="196" height="56" rx="8" fill="rgba(10,16,32,.8)" stroke="#2c4372"/><rect x="9" y="9" width="12" height="9" fill="rgba(255,181,71,.6)" stroke="#ffb547"/><text x="27" y="17">Phoenix metro (Maricopa)</text><rect x="9" y="24" width="12" height="9" fill="rgba(79,216,168,.4)" stroke="#4fd8a8"/><text x="27" y="32">Also named as APS territory</text><rect x="9" y="39" width="12" height="9" fill="rgba(85,168,255,.08)" stroke="#2c4372"/><text x="27" y="47">Not confirmed in our sources</text></g>
  </svg>`;
}

/* ------------------------------------------------------------------ OVERVIEW */
function renderOverview() {
  const el = $('#tab-overview'), idx = rangeIdx(), st = fcStats(idx), end = LAST;
  const cl = idx.filter(i => num(D.d[i]) && !hard(i));
  const lastGap = num(D.err[end]) ? `${fmt(Math.abs(D.err[end]))} MW (${Math.abs(D.errp[end]).toFixed(0)}%) ${D.err[end] > 0 ? 'above' : 'below'} the forecast` : 'no forecast for this hour';
  const fday = []; for (let i = N - 1; i >= 0 && fday.length < 24; i--) if (num(D.f[i])) fday.unshift(i);
  const fpk = fday.length ? fday.reduce((a, b) => D.f[b] > D.f[a] ? b : a) : null;
  const fr = META.freshness;
  let allPeakI = 0, allPeak = 0; for (let i = 0; i < N; i++) if (num(D.d[i]) && !hard(i) && D.d[i] > allPeak) { allPeak = D.d[i]; allPeakI = i; }
  const pk = cl.length ? cl.reduce((a, b) => D.d[b] > D.d[a] ? b : a) : null, lo = cl.length ? cl.reduce((a, b) => D.d[b] < D.d[a] ? b : a) : null;
  const base = []; for (let i = 0; i < N; i++) if (D.yr[i] <= 2023 && num(D.err[i]) && !hard(i)) base.push(Math.abs(D.errp[i]));
  const bmape = mean(base);
  const nf = { ...state.ifilt, season: 'all', tod: 'all', dt: 'all', rank: 'mw', suspect: false };
  const under = ranked('under', nf, idx, 1)[0], over = ranked('over', nf, idx, 1)[0];
  const big = under && over ? (D.err[under.i] >= -D.err[over.i] ? under : over) : (under || over);
  const topW = ranked('weird', nf, idx, 1)[0];
  const veryUnusual = idx.filter(i => !hard(i) && num(D.w[i]) && D.w[i] >= Q.p99).length, nq = idx.filter(hard).length;
  const impIdx = idx.filter(i => num(D.ic[i]) && num(D.d[i]) && !hard(i)); const imp = mean(impIdx.map(i => -D.ic[i])), impSh = impIdx.length ? imp / mean(impIdx.map(i => D.d[i])) * 100 : null;
  const heads = [];
  if (pk != null) heads.push(`⚡ <b>Peak demand</b> was <b>${fmt(D.d[pk])} MW</b> on <b>${dlabel(D.ymd[pk])}</b> (${hrLabel(D.he[pk])}); the forecast for that hour was ${fmt(D.f[pk])} MW. The quietest hour was ${fmt(D.d[lo])} MW (${dshort(D.ymd[lo])}, ${hrLabel(D.he[lo])}).`);
  if (st) heads.push(`🎯 <b>Forecast accuracy:</b> on a typical hour the day-ahead forecast was off by <b>${st.mape.toFixed(1)}%</b> (about ${fmt(st.mae)} MW)${bmape ? ` — compared with ${bmape.toFixed(1)}% across 2019–2023` : ''}. It tended to run <b>${st.bias > 0 ? 'low' : 'high'}</b> by ${fmt(Math.abs(st.bias))} MW on average, and ${st.within5.toFixed(0)}% of hours were within 5%.`);
  if (big) heads.push(`😮 <b>Biggest surprise:</b> ${when(big.i)} — demand came in <b>${fmt(Math.abs(D.err[big.i]))} MW (${Math.abs(D.errp[big.i]).toFixed(0)}%) ${D.err[big.i] > 0 ? 'above' : 'below'}</b> the forecast. <a href="#" data-dd="${big.i}">Open the deep dive →</a>`);
  if (topW) heads.push(`🕵️ <b>Most unusual hour:</b> ${when(topW.i)}, unusual score <b>${D.w[topW.i].toFixed(0)}/100</b> (${scoreLabel(D.w[topW.i])}); ${veryUnusual} hour${veryUnusual === 1 ? '' : 's'} in this period ${veryUnusual === 1 ? 'was' : 'were'} “very unusual” or more${idx.length > 100 && veryUnusual / idx.length > 0.03 ? ` — about ${(veryUnusual / idx.length * 100).toFixed(0)}% of all hours, versus ~1% across the whole record. This is largely because forecast gaps have been much bigger since 2025, so “unusual” is partly about the forecast, not only the grid` : ''}. <a href="#" data-dd="${topW.i}">Open the deep dive →</a>`);
  if (imp != null) heads.push(`🔌 <b>Imports:</b> AZPS brought in about <b>${fmt(imp)} MW</b> from neighbouring grids on average — roughly <b>${impSh.toFixed(0)}%</b> of the power it used.`);
  heads.push(`🧪 <b>Data trust:</b> ${nq ? `${fmt(nq)} hour${nq === 1 ? '' : 's'} (${(nq / Math.max(1, idx.length) * 100).toFixed(1)}%) had <b>unreliable readings</b> and ${nq === 1 ? 'was' : 'were'} left out of the rankings.` : 'no hours in this period had unreliable readings.'}`);
  const rc = [[2023, 8162, 'aps'], [2024, 8210, 'aps'], [2025, 8631, 'ud']].map(([y, a, s]) => { let m = 0; for (let i = 0; i < N; i++) if (D.yr[i] === y && num(D.d[i]) && !hard(i) && D.d[i] > m) m = D.d[i]; return { y, a, m, s }; });
  el.innerHTML = `
  <div class="ovgrid"><div class="ovmain">
    <div class="hero">
   <div class="herol">
    <div class="mini"><span class="livedot"></span>Public U.S. EIA grid data · latest hour: ${dshort(D.ymd[end])}, ${hrLabel(D.he[end])} Arizona time</div>
    <h2 style="margin-top:8px">Was the forecast right?</h2>
    <p class="lead">Arizona's biggest utility predicts demand a day ahead. See <b>when reality surprised it</b> and which numbers to trust.</p>
    <div class="now">
      <div class="n"><span>${def('Latest hour', 'The most recent hour with reported demand.')}</span><b>${fmt(D.d[end])} MW</b><span>forecast was ${fmt(D.f[end])} MW</span></div>
      <div class="n"><span>${def('Forecast gap', 'Actual demand minus forecast.')} (latest hour)</span><b class="${D.err[end] > 0 ? 'up' : 'dn'}">${sgn(D.err[end])} MW</b><span>${lastGap}</span></div>
      <div class="n"><span>Tomorrow's forecast peak</span><b>${fpk != null ? fmt(D.f[fpk]) + ' MW' : '–'}</b><span>${fpk != null ? `expected ${hrLabel(D.he[fpk])}, ${dlabel(D.ymd[fpk])}` : ''}</span></div>
    </div>
    <div class="glance">
      <div><b>${fmt(N / 24 / 365.25, 1)} years</b><span>of hourly data, ${META.first_local.slice(0, 4)}–${META.last_local.slice(0, 4)}</span></div>
      <div><b>${fmt(D.d.filter(num).length)}</b><span>hours examined</span></div>
      <div><b>${fmt(allPeak)} MW</b><span>highest hour on record (${dshort(D.ymd[allPeakI])}, ${D.yr[allPeakI]})</span></div>
      <div><b>${META.hard} hours</b><span>set aside as unreliable readings</span></div>
    </div>

   </div>
   <div class="card mapcard"><div id="map"></div><div class="mapnote">APS serves about 1.4 million customers in 11 of Arizona's 15 counties (<a href="https://www.utilitydive.com/news/arizona-aps-tep-srp-peak-demand-record/757395/" target="_blank">Utility Dive</a>). Green counties are ones APS sources name; the full list of 11 wasn't in the sources we found. The data is for the AZPS <i>balancing authority</i>, not the whole state.</div></div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Ask AZ Grid Detective</h3>
   <div class="help" style="margin:4px 0 8px">Type a question; it is matched to one of the ranked lists above (no AI guessing numbers). Try: <a href="#" class="ex">20 most unusual summer evening hours since 2022</a> · <a href="#" class="ex">biggest gaps above forecast in 2025</a> · <a href="#" class="ex">fastest evening swings this year</a> · <a href="#" class="ex">is the forecast biased on weekends?</a></div>
   <div class="ask"><input id="askq" placeholder="Ask about AZPS grid events…"><button class="btn pri" id="askgo">Investigate</button></div><div id="askout" class="help" style="margin-top:6px"></div></div>

  <div class="grid g4" style="margin-top:14px">
   ${kpi('Peak demand', pk != null ? `${fmt(D.d[pk])} MW` : '–', pk != null ? `${dlabel(D.ymd[pk])} · ${hrLabel(D.he[pk])}` : '', '', 'Highest hourly demand in the period (hours set aside excluded).', pk != null ? 'i' + pk : '', 'The busiest moment the grid had to serve.')}
   ${kpi('Average demand', cl.length ? `${fmt(mean(cl.map(i => D.d[i])))} MW` : '–', 'across every hour in the period', '', 'Mean of hourly demand.', '', 'The everyday load; peaks sit well above it, especially in summer.')}
   ${kpi('Typical forecast error', st ? `${st.mape.toFixed(1)}%` : '–', st ? `≈ ${fmt(st.mae)} MW per hour` : '', st && st.mape > 6 ? 'warn' : 'ok', 'Technically MAPE: the average size of the gap, as a % of the forecast, ignoring direction.', '', 'Smaller is better. Before 2025 this was around 3.5%.')}
   ${kpi('Forecast leaning', st ? `${st.bias > 0 ? 'Runs low' : 'Runs high'} ${fmt(Math.abs(st.bias))} MW` : '–', st ? `${st.under} hours ≥5% above · ${st.over} ≥5% below forecast` : '', '', 'Average signed gap (bias). Positive = demand usually higher than forecast.', '', 'Shows whether errors are one-sided rather than random.')}
   ${kpi('Very unusual hours', fmt(veryUnusual), `of ${fmt(idx.length)} hours in the period`, 'warn', 'Hours with an unusual score at or above the 99th percentile of the whole 2019–2026 record.', 'inv:weird', 'Hours worth a closer look. Click to see them.')}
   ${kpi('Hours set aside', fmt(nq), 'left out of rankings', nq ? 'warn' : 'ok', 'Hours where reported numbers look like glitches.', 'inv:suspect', 'Readings that looked like errors, so they were ignored. Fewer = cleaner results.')}
  </div>

  <div class="card" style="margin-top:14px"><h3>Demand vs the day-ahead forecast</h3><div class="help" id="tlnote"></div><div id="chTl" class="chart tall"></div></div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>A typical day in this period</h3><div class="help">Average demand and average forecast for each hour of the day. Where the lines separate, the forecast is consistently off at that time of day.</div><div id="chDay" class="chart"></div></div>
   <div class="card"><h3>Where the power came from</h3><div class="help">Average megawatts by source over the period. Imports are power brought in from neighbouring grids.</div><div id="chSrc" class="chart"></div><div class="mini" id="srcnote"></div></div>
  </div>

  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>Forecast gap over time</h3><div class="help" id="gapnote"></div><div id="chGap" class="chart"></div></div>
   <div class="card"><h3>When is demand highest?</h3><div class="help">Average demand by day of week and hour. Brighter = busier.</div><div id="chHeat" class="chart"></div></div>
  </div>

  <div class="sect"><h2>🧭 What would you like to look into?</h2><p>Each card opens a ranked list for the period above. Click any row for the full story of that hour.</p></div>
  <div class="grid g4" id="cards"></div>

  <div class="card" style="margin-top:14px"><h3>Reality check against APS's own numbers</h3>
   <div class="help">Our yearly peaks come from the EIA data. APS publishes its own peak-demand records. They are defined a little differently, but they should be close — and they are.</div>
   <table style="margin-top:6px"><tr><th>Year</th><th>APS-reported record peak</th><th>Highest hour in EIA data</th><th>Difference</th><th>Source</th></tr>
   ${rc.map(r => `<tr><td>${r.y}</td><td>${fmt(r.a)} MW</td><td>${fmt(r.m)} MW</td><td>${pct((r.m - r.a) / r.a * 100, 1)}</td><td><a target="_blank" href="${r.s === 'aps' ? 'https://www.aps.com/en/About/Our-Company/Newsroom/Articles/APS_Customers_Make_History_With_Record_Peak_Energy_Use_Three_Years_In_A_Row' : 'https://www.utilitydive.com/news/arizona-aps-tep-srp-peak-demand-record/757395/'}">${r.s === 'aps' ? 'APS newsroom' : 'Utility Dive'}</a></td></tr>`).join('')}</table></div>

  <div class="card" style="margin-top:14px"><h3>How fresh is each piece of data?</h3><div class="fresh" style="margin-top:6px">
     ${[['Demand', fr.demand, 'Actual demand: close to real time.'], ['Day-ahead forecast', fr.forecast, 'Runs one day ahead of actual demand.'], ['Power generation', fr.generation, 'Generation generally arrives about a day later than demand.'], ['Imports/exports', fr.interchange, 'Net flow between AZPS and its neighbours.'], ['Flows by neighbour', fr.neighbor_interchange, 'Planned for the next version.'], ['Weather', fr.weather, 'Planned for the next version.']].map(([n, v, t]) => `<div class="${v ? '' : 'na'}">${def(n, t)}<b>${v ? v.replace(' ', ' · ') + ' MST' : 'not loaded yet'}</b></div>`).join('')}</div></div>  <div class="sect"><h2>📰 What happened — ${periodText()}</h2><p>Auto-written from the data for the period you selected.</p></div>
  <div class="card"><ul class="heads">${heads.map(h => `<li>${h}</li>`).join('')}</ul></div>

  </div><aside class="key"><h3>📖 Quick key</h3>
   <dl><dt>🔌 Demand</dt><dd>Power customers use, in megawatts (MW). 1 MW ≈ 160 homes.</dd>
   <dt>🔮 Forecast</dt><dd>AZPS's prediction, made the day before.</dd>
   <dt>📏 Forecast gap</dt><dd>Actual − forecast. <span class="up">+</span> = used more, <span class="dn">−</span> = less.</dd>
   <dt>🕵️ Unusual score</dt><dd>0–100. How rare an hour is vs similar hours. ${Q.p99.toFixed(0)}+ = very unusual.</dd>
   <dt>⚠️ Unreliable readings</dt><dd>Numbers that look like glitches; kept out of rankings.</dd>
   <dt>🕒 Times</dt><dd>One-hour blocks, Arizona time ("5–6 PM"). No daylight saving.</dd></dl>
   <div class="mini">Hover any dotted-underlined word for more.</div></aside></div>`;
  drawMap($('#map'), `${fmt(D.d[end])} MW`);
  const days = idx.length / 24;
  if (days <= 45) {
    const x = idx.map(startStr), top = idx.filter(i => num(D.err[i]) && !hard(i)).sort((p, q) => Math.abs(D.err[q]) - Math.abs(D.err[p])).slice(0, 5).map(i => ({ i }));
    $('#tlnote').innerHTML = `Each point is one hour. ⭐ marks the five <b>biggest surprises</b> — the hours where demand was furthest from the forecast. Click any point for its deep dive. Red shading = demand above forecast.`;
    plot('chTl', [
      { x, y: idx.map(i => D.f[i]), name: 'Day-ahead forecast', line: { color: '#ffb547', width: 1.8 }, customdata: idx },
      { x, y: idx.map(i => hard(i) ? null : D.d[i]), name: 'Actual demand', line: { color: '#55a8ff', width: 2 }, fill: 'tonexty', fillcolor: 'rgba(255,111,111,.16)', customdata: idx },
      { x: top.map(r => startStr(r.i)), y: top.map(r => D.d[r.i]), mode: 'markers', name: 'Biggest surprises', marker: { symbol: 'star', size: 15, color: '#ff6f6f', line: { color: '#fff', width: 1 } }, customdata: top.map(r => r.i), hovertemplate: '⭐ one of the 5 biggest surprises<extra></extra>' }
    ], { yaxis: { title: 'Megawatts (MW), hourly' }, xaxis: { title: 'Arizona time (start of each hour)' } }, openDeepDive);
  } else {
    const byDay = {}; idx.forEach(i => (byDay[D.ymd[i]] = byDay[D.ymd[i]] || []).push(i));
    const ds = Object.keys(byDay), pa = [], pf = [], ci = [];
    ds.forEach(k => { const a = byDay[k].filter(i => num(D.d[i]) && !hard(i)), fc = byDay[k].filter(i => num(D.f[i])); if (a.length >= 20 && fc.length >= 20) { const ia = a.reduce((p, q) => D.d[q] > D.d[p] ? q : p); pa.push(D.d[ia]); pf.push(Math.max(...fc.map(i => D.f[i]))); ci.push(ia); } else { pa.push(null); pf.push(null); ci.push(null); } });
    $('#tlnote').innerHTML = `This period is long (${fmt(days, 0)} days), so each point is the <b>highest hour of a day</b>. Pick a shorter period (e.g. “Last 30 days”) to see every hour. Click a point to open that day's peak hour.`;
    const x = ds.map(k => ymdStr(+k));
    plot('chTl', [{ x, y: pf, name: 'Forecast: day\'s highest hour', line: { color: '#ffb547', width: 1.4 }, customdata: ci }, { x, y: pa, name: 'Actual: day\'s highest hour', line: { color: '#55a8ff', width: 1.6 }, customdata: ci }], { yaxis: { title: 'Megawatts (MW)' }, xaxis: { title: 'Date (Arizona)' } }, openDeepDive);
  }
  const hh = [...Array(24).keys()].map(h => h + 1), av = (a, f) => hh.map(h => { const v = a.filter(i => D.he[i] === h && num(D[f][i])); return v.length ? mean(v.map(i => D[f][i])) : null; });
  plot('chDay', [{ x: hh, y: av(cl, 'd'), name: 'Actual', line: { color: '#55a8ff', width: 3 } }, { x: hh, y: av(cl, 'f'), name: 'Forecast', line: { color: '#ffb547', width: 3, dash: 'dot' } }], { xaxis: { title: 'Time of day (Arizona, start of hour)', tickvals: [1, 4, 7, 10, 13, 16, 19, 22], ticktext: [1, 4, 7, 10, 13, 16, 19, 22].map(h => h12(h - 1)) }, yaxis: { title: 'Average MW' } });
  const gi = idx.filter(i => num(D.ng[i]) && !hard(i)); const src = FUEL.map(f => [f, mean(gi.map(i => D[f][i]).filter(num))]).filter(([, v]) => v != null && Math.abs(v) >= 1);
  if (gi.length) { const imv = mean(gi.filter(i => num(D.ic[i])).map(i => -D.ic[i])); src.push(['imports', imv]); }
  src.sort((a, b) => b[1] - a[1]); const tot = src.reduce((s, [, v]) => s + Math.max(0, v), 0);
  plot('chSrc', [{ type: 'bar', orientation: 'h', y: src.map(s => FNAME[s[0]]), x: src.map(s => s[1]), marker: { color: src.map(s => FCOL[s[0]]) }, text: src.map(s => s[1] > 0 ? `${fmt(s[1])} MW · ${(s[1] / tot * 100).toFixed(0)}%` : `${fmt(s[1])} MW`), textposition: 'auto', hovertemplate: '%{y}: %{x:.0f} MW<extra></extra>' }], { yaxis: { autorange: 'reversed' }, xaxis: { title: 'Average megawatts (MW)' }, margin: { l: 150, r: 16, t: 10, b: 50 }, hovermode: 'closest' });
  { const hourly = idx.length <= 400, g = {}; idx.forEach(i => { if (num(D.err[i]) && !hard(i)) { const k = hourly ? i : D.ymd[i]; (g[k] = g[k] || []).push(i); } });
    const ks = Object.keys(g), yv = ks.map(k => hourly ? D.err[+k] : mean(g[k].map(i => D.err[i])));
    $('#gapnote').textContent = hourly ? 'Each bar is one hour. Red = demand above forecast, blue = below.' : 'Each bar is one day (average of its hours). Red = demand above forecast, blue = below.';
    plot('chGap', [{ type: 'bar', x: ks.map(k => hourly ? startStr(+k) : ymdStr(+k)), y: yv, marker: { color: yv.map(v => v > 0 ? '#ff6f6f' : '#55a8ff') }, customdata: ks.map(k => hourly ? +k : g[k][0]), hovertemplate: '%{y:+.0f} MW<extra></extra>' }], { yaxis: { title: 'Gap (MW)' }, xaxis: { title: 'Arizona time' }, bargap: 0.1 }, openDeepDive); }
  if (idx.length >= 24 * 7) { const wdn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], z = wdn.map(() => Array(24).fill(null).map(() => [])); cl.forEach(i => { const y = D.ymd[i], w = (new Date(Date.UTC(Math.floor(y / 10000), Math.floor(y / 100) % 100 - 1, y % 100)).getUTCDay() + 6) % 7; z[w][D.he[i] - 1].push(D.d[i]); });
    plot('chHeat', [{ type: 'heatmap', z: z.map(r => r.map(v => v.length ? mean(v) : null)), x: [...Array(24).keys()].map(h => h12(h)), y: wdn, colorscale: [[0, '#12203f'], [.5, '#ff9f43'], [1, '#ff5a5f']], colorbar: { title: 'MW' }, hovertemplate: '%{y} %{x}: %{z:.0f} MW<extra></extra>' }], { xaxis: { title: 'Time of day (Arizona, start of hour)', tickvals: [0, 3, 6, 9, 12, 15, 18, 21].map(h => h12(h)), tickangle: 0 }, yaxis: { autorange: 'reversed' } }); }
  else $('#chHeat').innerHTML = '<div class="help" style="padding:40px 10px">Pick a period of 7 days or more to see this chart.</div>';
  $('#srcnote').textContent = 'Covers hours that have generation data (it arrives about a day after demand). Reported generation excludes some resources (for example most rooftop solar), which is one reason imports look large; see About the Data.';
  let html = '';
  const base0 = { ...state.ifilt, season: 'all', tod: 'all', dt: 'all', suspect: false, rank: 'mw', rdir: 'both', rwin: 'r3' };
  for (const id of ['weird', 'under', 'over', 'ramp', 'mix', 'inter', 'suspect']) {
    const top = ranked(id, base0, idx, 1)[0]; let hit = 'nothing in this period';
    if (top) hit = id === 'weird' ? `score ${top.k.toFixed(0)} · ${dshort(D.ymd[top.i])}, ${hrLabel(D.he[top.i])}` : id === 'under' || id === 'over' ? `${sgn(D.err[top.i])} MW (${pct(D.errp[top.i], 0)}) · ${dshort(D.ymd[top.i])}, ${hrLabel(D.he[top.i])}` : id === 'ramp' ? `${sgn(D.r3[top.i])} MW in 3 hours · ${dshort(D.ymd[top.i])}, ${hrLabel(D.he[top.i])}` : id === 'mix' ? `${['gas', 'coal', 'solar'][D.zmf[top.i]]} share ${strength(D.zm[top.i])} · ${dshort(D.ymd[top.i])}` : id === 'inter' ? `imports ${strength(D.zi[top.i])} · ${dshort(D.ymd[top.i])}, ${hrLabel(D.he[top.i])}` : `${idx.filter(hard).length} hours flagged`;
    html += `<div class="card click" data-inv="${id}"><div style="font-size:26px">${INV[id].icon}</div><h2>${INV[id].name}</h2><div class="help">${INV[id].what.replace(/<[^>]+>/g, '').slice(0, 118)}…</div><div style="margin-top:8px"><span class="tag">top hit</span> ${hit}</div></div>`;
  }
  html += `<div class="card click" data-go="forecast"><div style="font-size:26px">🎯</div><h2>Forecast Check</h2><div class="help">How good is the forecast — by hour of day, season and over the years? Where did it change?</div><div style="margin-top:8px"><span class="tag">open</span></div></div>`;
  $('#cards').innerHTML = html;
  $$('#cards [data-inv]', el).forEach(c => c.onclick = () => { state.inv = c.dataset.inv; switchTab('investigate'); });
  $$('#cards [data-go]', el).forEach(c => c.onclick = () => switchTab(c.dataset.go));
  $$('.kpi.click', el).forEach(c => c.onclick = () => { const v = c.dataset.click; if (v.startsWith('inv:')) { state.inv = v.slice(4); switchTab('investigate'); } else openDeepDive(+v.slice(1)); });
  $$('a[data-dd]', el).forEach(a => a.onclick = e => { e.preventDefault(); openDeepDive(+a.dataset.dd); });
  $$('.ex', el).forEach(a => a.onclick = e => { e.preventDefault(); $('#askq').value = a.textContent; ask(); });
  $('#askgo').onclick = ask; $('#askq').onkeydown = e => { if (e.key === 'Enter') ask(); };
}

/* natural-language -> supported investigation (rules, not an LLM) */
function ask() {
  const q = $('#askq').value.toLowerCase().trim(); if (!q) return;
  const f = { ...state.ifilt, season: 'all', tod: 'all', dt: 'all', n: 20, suspect: false }; const notes = []; let inv = null, go = null, from = null, to = null;
  if (/above (the )?forecast|under[- ]?forecast|higher than (the )?forecast|upside|surprise/.test(q)) inv = 'under';
  else if (/below (the )?forecast|over[- ]?forecast|lower than (the )?forecast|never materi/.test(q)) inv = 'over';
  else if (/swing|ramp|steep|fastest|rapid/.test(q)) inv = 'ramp';
  else if (/bias|systematic|accura|peak|heatmap|worst hour|error rate|forecast/.test(q) && !/unusual|weird/.test(q)) go = 'forecast';
  else if (/questionable|unreliable|set aside|suspect|bad data|data quality|artifact|glitch/.test(q)) inv = 'suspect';
  else if (/interchange|import|export|flow/.test(q)) inv = 'inter';
  else if (/mix|solar|gas|coal|fuel/.test(q)) inv = 'mix';
  else if (/weird|unusual|strange|anomal|odd|notable|interesting/.test(q)) inv = 'weird';
  if (!inv && !go) { $('#askout').innerHTML = '🤔 I can match questions about: most unusual hours, demand above/below forecast, fast swings, fuel mix, imports, unreliable readings, or forecast accuracy/bias. Try one of those words.'; return; }
  const nm = q.match(/\b(\d{1,3})\b(?!\s*(days?|years?))/); if (nm && +nm[1] > 0 && !/^20\d\d$/.test(nm[1])) { f.n = Math.min(+nm[1], 100); notes.push(`top ${f.n}`); }
  for (const s of Object.keys(SEASONS)) if (q.includes(s)) { f.season = s; notes.push(s); }
  for (const t of ['morning', 'afternoon', 'evening', 'night']) if (q.includes(t)) { f.tod = t; notes.push(t); }
  if (/weekend/.test(q)) { f.dt = 'weekend'; notes.push('weekends'); } else if (/weekday/.test(q)) { f.dt = 'weekday'; notes.push('weekdays'); }
  if (/percent|%/.test(q) && (inv === 'under' || inv === 'over')) f.rank = 'pct';
  if (inv === 'ramp') { if (/fall|drop|decline|down/.test(q)) f.rdir = 'down'; else if (/rise|increase|up/.test(q)) f.rdir = 'up'; }
  const end = D.ymd[LAST], ey = Math.floor(end / 10000); let m;
  if ((m = q.match(/since (20\d\d)/))) { from = +m[1] * 10000 + 101; to = end; notes.push(`since ${m[1]}`); }
  else if ((m = q.match(/\b(20[12]\d)\b/))) { from = +m[1] * 10000 + 101; to = Math.min(+m[1] * 10000 + 1231, end); notes.push(`year ${m[1]}`); }
  else if (/this year|so far this year/.test(q)) { from = ey * 10000 + 101; to = end; notes.push(`${ey} so far`); }
  else if (/last 30 days|last month/.test(q)) { const p = PRESETS.find(x => x[0] === 'Last 30 days'); from = p[1]; to = p[2]; notes.push('last 30 days'); }
  else if (/last week|last 7 days/.test(q)) { const p = PRESETS.find(x => x[0] === 'Last 7 days'); from = p[1]; to = p[2]; notes.push('last 7 days'); }
  else if (/all time|ever|in the record/.test(q)) { from = 20190101; to = end; notes.push('whole record'); }
  state.ifilt = f; state.inv = inv || state.inv;
  $('#askout').innerHTML = `Understood as: <b>${go ? 'Forecast Check' : INV[inv].name}</b>${notes.length ? ' · ' + notes.join(' · ') : ''}${from ? '' : ' · using the selected period'} — opening…`;
  setTimeout(() => { state.tab = go || 'investigate'; $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab)); $$('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + state.tab)); if (from) setPeriod(from, to, 'Custom'); else renderAll(); window.scrollTo(0, 0); }, 350);
}

/* ------------------------------------------------------------------ INVESTIGATIONS */
function renderInvestigate() {
  const el = $('#tab-investigate'), f = state.ifilt, id = state.inv, cfg = INV[id], idx = rangeIdx();
  const sel = (key, opts) => `<select data-k="${key}">${opts.map(([v, l]) => `<option value="${v}" ${String(f[key]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  el.innerHTML = `
   ${intro('Pick a question below. Each list shows the hours that best answer it — click any row to open that hour\'s deep dive.')}
   <div class="row-flex">${Object.keys(INV).map(k => `<button class="btn ${k === id ? 'pri' : ''}" data-inv="${k}">${INV[k].icon} ${INV[k].name}</button>`).join('')}</div>
   <div class="card"><h2>${cfg.icon} ${cfg.name}</h2><div class="help" style="font-size:14px;color:#c9d6ef;max-width:980px">${cfg.what}</div>
    <div class="row-flex">
      <label>Season ${sel('season', [['all', 'All'], ['winter', 'Winter (Dec–Feb)'], ['spring', 'Spring (Mar–May)'], ['summer', 'Summer (Jun–Aug)'], ['fall', 'Fall (Sep–Nov)']])}</label>
      <label>Time of day ${sel('tod', [['all', 'Any'], ['morning', 'Morning (6 AM–12 PM)'], ['afternoon', 'Afternoon (11 AM–6 PM)'], ['evening', 'Evening (5–10 PM)'], ['night', 'Night (10 PM–6 AM)']])}</label>
      <label>Day type ${sel('dt', [['all', 'All'], ['weekday', 'Weekdays'], ['weekend', 'Weekends']])}</label>
      <label>Show ${sel('n', [[10, 'Top 10'], [20, 'Top 20'], [50, 'Top 50'], [100, 'Top 100']])}</label>
      ${id === 'under' || id === 'over' ? `<label>Rank by ${sel('rank', [['mw', 'Size in MW'], ['pct', 'Size in %']])}</label>` : ''}
      ${id === 'ramp' ? `<label>Over ${sel('rwin', [['r1', '1 hour'], ['r3', '3 hours']])}</label><label>Direction ${sel('rdir', [['both', 'Rise or fall'], ['up', 'Rises'], ['down', 'Falls']])}</label>` : ''}
      ${id !== 'suspect' ? `<label><input type="checkbox" id="incs" ${f.suspect ? 'checked' : ''}> include hours set aside</label>` : ''}
    </div>
    <div id="invtable"></div></div>
   <div class="grid g2" style="margin-top:14px"><div class="card"><h3>What time of day do these cluster at?</h3><div class="help">Count of the top 150 hits by hour of the day.</div><div id="chHits" class="chart short"></div></div>
   <div class="card"><h3>How to read this</h3><div id="invnote" class="help" style="font-size:13.5px"></div></div></div>`;
  const rows = ranked(id, f, idx, +f.n); $('#invtable').innerHTML = rows.length ? table(INV_COLS[id], rows) : '<p class="help">No hours match these filters in this period. Try a longer period or clear a filter.</p>'; wireRows($('#invtable'));
  $$('[data-inv]', el).forEach(b => b.onclick = () => { state.inv = b.dataset.inv; renderInvestigate(); });
  $$('select[data-k]', el).forEach(s => s.onchange = () => { f[s.dataset.k] = isNaN(+s.value) || s.value === '' ? s.value : +s.value; renderInvestigate(); });
  const cb = $('#incs'); if (cb) cb.onchange = () => { f.suspect = cb.checked; renderInvestigate(); };
  const big = ranked(id, f, idx, 150), byHE = Array(24).fill(0); big.forEach(r => byHE[D.he[r.i] - 1]++);
  plot('chHits', [{ type: 'bar', x: [...Array(24).keys()].map(h => h + 1), y: byHE, marker: { color: '#ffb547' }, hovertemplate: '%{text}: %{y}<extra></extra>', text: [...Array(24).keys()].map(h => hrLabel(h + 1)) }], { xaxis: { title: 'Time of day (Arizona, start of hour)', tickvals: [1, 4, 7, 10, 13, 16, 19, 22], ticktext: [1, 4, 7, 10, 13, 16, 19, 22].map(h => h12(h - 1)) }, yaxis: { title: 'hours in the top 150' }, hovermode: 'closest' });
  $('#invnote').innerHTML = id === 'weird' ? `<ul class="tight"><li>Each hour is compared <b>only with similar hours</b>: same time of day, same day type, within ±15 days of the calendar date, across all years. (Demand is scaled by the yearly average so 2019 and 2026 are comparable.)</li><li>Five checks produce a 0–100 score each; the <b>unusual score</b> is their weighted blend: demand level 30%, forecast gap 25%, swing speed 15%, fuel mix 15%, imports 15%.</li><li>The bars in <b>What drove it</b> show which checks fired.</li><li>An unusual hour is <b>not</b> automatically a problem — it is a prompt to look closer.</li></ul>` :
    id === 'suspect' ? `<ul class="tight"><li>A reading is flagged when: demand is missing or implausibly low (≤500 MW); it jumps &gt;25% away from <i>both</i> neighbouring hours; it sits &gt;35% from the median of the surrounding 13 hours; or generation spikes in a single hour.</li><li><b>Typical for then</b> is the median of comparable past hours — compare it with what was reported.</li></ul>` :
      `<ul class="tight"><li><b>Forecast gap</b> = actual − forecast. <b>How rare</b> compares the size of the gap with every hour of the record at the same time of day and season.</li><li>Words like “strongly higher” describe how far an hour is from normal (strongly = 3–5 normal spreads, extremely = 5+).</li><li>These are statistical flags, not explanations — open a row to see what else changed at the same time.</li></ul>`;
}

/* ------------------------------------------------------------------ FORECAST CHECK */
function renderForecast() {
  const el = $('#tab-forecast'), idx = rangeIdx(), st = fcStats(idx);
  el.innerHTML = `
  ${intro('Every morning AZPS predicts demand for each hour of the next day. This tab shows how good those predictions were.')}
  <div class="grid g4">
   ${kpi('Typical error', st ? st.mape.toFixed(1) + '%' : '–', st ? `≈ ${fmt(st.mae)} MW per hour` : '', '', 'Technically MAPE — average gap as a % of the forecast, ignoring direction.', '', 'How far off the forecast usually is.')}
   ${kpi('Leaning', st ? (st.bias > 0 ? 'Runs low' : 'Runs high') : '–', st ? `${sgn(st.bias)} MW on average (${pct(st.biasp, 1)})` : '', '', 'Bias: average signed gap.', '', 'Are errors one-sided?')}
   ${kpi('Within 5%', st ? st.within5.toFixed(0) + '%' : '–', 'of hours', 'ok', '', '', 'Share of hours the forecast was close.')}
   ${kpi('Hours ≥5% off', st ? fmt(st.under + st.over) : '–', st ? `${fmt(st.under)} above · ${fmt(st.over)} below forecast` : '', 'warn')}
  </div>
  <div class="card" style="margin-top:14px"><h3>Forecast accuracy over the whole record</h3><div class="help" id="trendnote"></div><div id="chTrend" class="chart"></div></div>
  <div class="card" style="margin-top:14px"><h3>Actual vs forecast, this period</h3><div class="help" id="tlnote"></div><div id="chFc" class="chart tall"></div></div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>Biggest gaps above forecast</h3><div class="row-flex"><label>Rank by <select id="fcr"><option value="mw">Size in MW</option><option value="pct">Size in %</option></select></label></div><div id="tbU"></div></div>
   <div class="card"><h3>Biggest gaps below forecast</h3><div class="help">Predicted peaks that never arrived.</div><div id="tbO"></div></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>When is the forecast weakest?</h3><div class="row-flex"><label>Show <select id="heat"><option value="mape">Typical error (%)</option><option value="biasp">Leaning (% — red = demand above forecast)</option><option value="bias">Leaning (MW)</option></select></label></div><div class="help">Each cell is one time of day (across) in one month (down).</div><div id="chHeat" class="chart tall"></div></div>
   <div class="card"><h3>Leaning by time of day</h3><div class="help">Above zero = demand usually higher than forecast at that hour; below zero = usually lower. Weekdays vs weekends.</div><div id="chBias" class="chart tall"></div></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>Did the forecast get each day's peak right?</h3><div id="pkkpi" class="help"></div><div id="chPeak" class="chart"></div></div>
   <div class="card"><h3>Peak timing: early or late?</h3><div class="help">Actual busiest hour minus forecast busiest hour. Right of zero = the real peak came later than forecast.</div><div id="chTim" class="chart"></div></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>How big are the gaps?</h3><div class="help">Number of hours at each gap size (% of forecast). A red line marks the hour open in Deep Dive.</div><div id="chDist" class="chart"></div></div>
   <div class="card"><h3>Long streaks of misses</h3><div class="help">4+ hours in a row where demand stayed ≥5% above or below forecast — a sign of an event-level miss, not noise.</div><div id="tbRun"></div></div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Days when the peak was most wrong</h3><div id="tbPk"></div></div>`;
  const mm = {}; for (let i = 0; i < N; i++) if (num(D.err[i]) && !hard(i)) { const k = D.yr[i] * 100 + D.mon[i]; (mm[k] = mm[k] || []).push(D.errp[i]); }
  const mk = Object.keys(mm).sort(), mx = mk.map(k => `${Math.floor(k / 100)}-${String(k % 100).padStart(2, '0')}-15`), mape = mk.map(k => mean(mm[k].map(Math.abs))), mbias = mk.map(k => mean(mm[k]));
  const ya = {}; mk.forEach((k, j) => (ya[Math.floor(k / 100)] = ya[Math.floor(k / 100)] || []).push(mape[j])); const yl = Object.keys(ya).map(y => `${y}: ${mean(ya[y]).toFixed(1)}%`).join(' · ');
  $('#trendnote').innerHTML = `Typical monthly forecast error — ${yl}. <b>Notice the jump in early 2025.</b> The data show that it happened but not why (a change in AZPS's forecasting, in reporting, or in the load itself are all possibilities). This chart is not limited to the selected period.`;
  plot('chTrend', [{ type: 'bar', x: mx, y: mape, name: 'Typical error (%)', marker: { color: '#55a8ff' } }, { x: mx, y: mbias, name: 'Leaning (%; above 0 = demand higher than forecast)', line: { color: '#ffb547', width: 2 }, mode: 'lines+markers', marker: { size: 4 } }], { yaxis: { title: '% of forecast' }, xaxis: { title: 'Month' } });
  const days = idx.length / 24;
  if (days <= 62) {
    $('#tlnote').innerHTML = 'Hourly view. Click a point to open its deep dive. Red ✕ marks hours with unreliable readings (their glitchy values are hidden so they do not distort the chart).'; const x = idx.map(startStr);
    plot('chFc', [
      { x, y: idx.map(i => D.f[i]), name: 'Forecast', line: { color: '#ffb547', width: 1.6 }, customdata: idx },
      { x, y: idx.map(i => hard(i) ? null : D.d[i]), name: 'Actual demand', line: { color: '#55a8ff', width: 1.8 }, fill: 'tonexty', fillcolor: 'rgba(255,111,111,.18)', customdata: idx },
      { x: idx.filter(hard).map(startStr), y: idx.filter(hard).map(i => D.bm[i] != null ? D.bm[i] : D.f[i]), mode: 'markers', name: 'Unreliable readings (value hidden)', marker: { color: '#ff6f6f', symbol: 'x', size: 9 }, customdata: idx.filter(hard), hovertemplate: 'Reported value looks like a glitch<extra></extra>' }
    ], { yaxis: { title: 'Megawatts (MW), hourly' }, xaxis: { title: 'Arizona time (start of each hour)' } }, openDeepDive);
  } else {
    const byDay = {}; idx.forEach(i => (byDay[D.ymd[i]] = byDay[D.ymd[i]] || []).push(i));
    const ds = Object.keys(byDay), pa = [], pf = [], ci = [];
    ds.forEach(k => { const a = byDay[k].filter(i => num(D.d[i]) && !hard(i)), fc = byDay[k].filter(i => num(D.f[i])); if (a.length >= 20 && fc.length >= 20) { const ia = a.reduce((p, q) => D.d[q] > D.d[p] ? q : p); pa.push(D.d[ia]); pf.push(Math.max(...fc.map(i => D.f[i]))); ci.push(ia); } else { pa.push(null); pf.push(null); ci.push(null); } });
    $('#tlnote').innerHTML = `Long period (${fmt(days, 0)} days): each point is a day's <b>highest hour</b>. Choose a period of about two months or less for the hourly view.`;
    const x = ds.map(k => ymdStr(+k));
    plot('chFc', [{ x, y: pf, name: 'Forecast peak', line: { color: '#ffb547', width: 1.4 }, customdata: ci }, { x, y: pa, name: 'Actual peak', line: { color: '#55a8ff', width: 1.4 }, customdata: ci }], { yaxis: { title: 'MW (highest hour of each day)' }, xaxis: { title: 'Date (Arizona)' } }, openDeepDive);
  }
  const rk = { ...state.ifilt, season: 'all', tod: 'all', dt: 'all', suspect: false, rank: state.fcRank };
  const cols = [C.date, C.time, C.f, C.d, C.gap, C.rare, C.run];
  $('#fcr').value = state.fcRank; $('#fcr').onchange = e => { state.fcRank = e.target.value; renderForecast(); };
  $('#tbU').innerHTML = table(cols, ranked('under', rk, idx, 12)); $('#tbO').innerHTML = table(cols, ranked('over', rk, idx, 12)); wireRows($('#tbU')); wireRows($('#tbO'));
  const ym = {}; idx.forEach(i => { if (!num(D.err[i]) || hard(i)) return; const k = D.yr[i] * 100 + D.mon[i]; (ym[k] = ym[k] || Array.from({ length: 24 }, () => [])).at(D.he[i] - 1).push(i); });
  const keys = Object.keys(ym).sort(), hm = $('#heat'); hm.value = state.heat; hm.onchange = e => { state.heat = e.target.value; renderForecast(); };
  const metric = a => !a.length ? null : state.heat === 'mape' ? mean(a.map(i => Math.abs(D.errp[i]))) : state.heat === 'biasp' ? mean(a.map(i => D.errp[i])) : mean(a.map(i => D.err[i]));
  const z = keys.map(k => ym[k].map(metric)), diverging = state.heat !== 'mape', lim = Math.max(1, ...z.flat().filter(num).map(Math.abs));
  plot('chHeat', [{ type: 'heatmap', x: [...Array(24).keys()].map(h => h + 1), y: keys.map(k => `${MONTHS[k % 100 - 1]} ${Math.floor(k / 100)}`), z, colorscale: diverging ? [[0, '#55a8ff'], [.5, '#111a2e'], [1, '#ff6f6f']] : [[0, '#111a2e'], [1, '#ffb547']], zmid: diverging ? 0 : undefined, zmin: diverging ? -lim : 0, zmax: diverging ? lim : undefined, hovertemplate: 'time block %{x}<br>%{y}: %{z:.1f}<extra></extra>', colorbar: { title: state.heat === 'bias' ? 'MW' : '%' } }], { xaxis: { title: 'Time of day (Arizona, start of hour)', tickvals: [1, 4, 7, 10, 13, 16, 19, 22], ticktext: [1, 4, 7, 10, 13, 16, 19, 22].map(h => h12(h - 1)) }, yaxis: { autorange: 'reversed', automargin: true }, hovermode: 'closest', margin: { l: 80, r: 10, t: 10, b: 50 } });
  const bh = wk => [...Array(24).keys()].map(h => { const a = idx.filter(i => D.he[i] === h + 1 && D.wk[i] === wk && num(D.err[i]) && !hard(i)); return a.length ? mean(a.map(i => D.errp[i])) : null; });
  plot('chBias', [{ type: 'bar', x: [...Array(24).keys()].map(h => h + 1), y: bh(0), name: 'Weekdays', marker: { color: '#55a8ff' } }, { type: 'bar', x: [...Array(24).keys()].map(h => h + 1), y: bh(1), name: 'Weekends', marker: { color: '#ffb547' } }], { barmode: 'group', xaxis: { title: 'Time of day (Arizona, start of hour)', tickvals: [1, 4, 7, 10, 13, 16, 19, 22], ticktext: [1, 4, 7, 10, 13, 16, 19, 22].map(h => h12(h - 1)) }, yaxis: { title: 'average gap, % of forecast' }, hovermode: 'x' });
  const dj = []; DAILY.date.forEach((s, j) => { const y = strYmd(s); if (y >= state.from && y <= state.to) dj.push(j); });
  const pe = dj.map(j => DAILY.timing[j]), pp = dj.map(j => DAILY.peak_err_pct[j]);
  $('#pkkpi').innerHTML = dj.length ? `${dj.length} days · the day's peak was off by <b>${pct(median(pp), 1)}</b> in the median · the peak hour was right within 1 hour on <b>${(dj.filter(j => Math.abs(DAILY.timing[j]) <= 1).length / dj.length * 100).toFixed(0)}%</b> of days · the real peak came later than forecast on ${dj.filter(j => DAILY.timing[j] > 0).length} days and earlier on ${dj.filter(j => DAILY.timing[j] < 0).length}.` : 'No complete days in this period.';
  const lo = Math.min(2000, ...dj.map(j => DAILY.f_peak[j])), hi = Math.max(...dj.map(j => DAILY.a_peak[j]), ...dj.map(j => DAILY.f_peak[j]), 4000);
  plot('chPeak', [{ type: 'scatter', mode: 'markers', x: dj.map(j => DAILY.f_peak[j]), y: dj.map(j => DAILY.a_peak[j]), text: dj.map(j => DAILY.date[j] + ` · peak ${sgn(DAILY.timing[j])} h vs forecast`), marker: { color: dj.map(j => DAILY.timing[j]), colorscale: [[0, '#55a8ff'], [.5, '#93a4c4'], [1, '#ff6f6f']], cmin: -4, cmax: 4, size: 6, colorbar: { title: 'hours later', thickness: 10 } }, hovertemplate: '%{text}<br>forecast peak %{x} MW<br>actual peak %{y} MW<extra></extra>' }, { type: 'scatter', mode: 'lines', x: [lo, hi], y: [lo, hi], line: { color: '#68758f', dash: 'dash' }, hoverinfo: 'skip', showlegend: false }], { xaxis: { title: 'Forecast peak of the day (MW)' }, yaxis: { title: 'Actual peak of the day (MW)' }, hovermode: 'closest', showlegend: false });
  const th = [...Array(15).keys()].map(k => k - 7);
  plot('chTim', [{ type: 'bar', x: th, y: th.map(t => pe.filter(v => Math.max(-7, Math.min(7, v)) === t).length), marker: { color: th.map(t => t === 0 ? '#4fd8a8' : '#ffb547') }, hovertemplate: '%{x} h: %{y} days<extra></extra>' }], { xaxis: { title: 'Hours (negative = real peak earlier than forecast)', dtick: 1 }, yaxis: { title: 'number of days' }, hovermode: 'closest' });
  const ep = idx.filter(i => num(D.errp[i]) && !hard(i)).map(i => D.errp[i]).filter(v => Math.abs(v) < 60);
  const shapes = [], selI = state.sel; if (selI != null && num(D.errp[selI]) && Math.abs(D.errp[selI]) < 60) shapes.push({ type: 'line', x0: D.errp[selI], x1: D.errp[selI], y0: 0, y1: 1, yref: 'paper', line: { color: '#ff6f6f', width: 2 } });
  plot('chDist', [{ type: 'histogram', x: ep, xbins: { size: 1 }, marker: { color: '#55a8ff' }, hovertemplate: '%{x}%: %{y} hours<extra></extra>' }], { xaxis: { title: 'Gap as % of forecast (negative = demand below forecast)', range: [-40, 40] }, yaxis: { title: 'hours' }, shapes, hovermode: 'closest' });
  const runs = []; for (const i of idx) { const r = D.run[i]; if (Math.abs(r) >= 4 && (i === 0 || D.run[i - 1] !== r)) { let s = 0, best = i; for (let k = 0; k < Math.abs(r); k++) { const j = i + k; s += D.err[j] || 0; if (Math.abs(D.err[j] || 0) > Math.abs(D.err[best] || 0)) best = j; } runs.push({ i: best, start: i, len: r, tot: s }); } }
  runs.sort((a, b) => Math.abs(b.len) - Math.abs(a.len) || Math.abs(b.tot) - Math.abs(a.tot));
  $('#tbRun').innerHTML = runs.length ? table([{ h: 'Started', f: (i, r) => `${dshort(D.ymd[r.start])}, ${hrLabel(D.he[r.start]).split('–')[0]}` }, { h: 'Lasted', f: (i, r) => `<span class="${r.len > 0 ? 'up' : 'dn'}">${Math.abs(r.len)} h ${r.len > 0 ? 'above' : 'below'}</span>` }, { h: def('Energy gap', 'Sum of the hourly gaps over the streak, in megawatt-hours (MWh).'), f: (i, r) => `${sgn(r.tot)} MWh` }, { h: 'Worst hour', f: i => `${sgn(D.err[i])} MW` }], runs.slice(0, 12)) : '<p class="help">No streaks of 4+ hours in this period.</p>'; wireRows($('#tbRun'));
  const pk = dj.map(j => ({ j, k: Math.abs(DAILY.peak_err_pct[j]) })).sort((a, b) => b.k - a.k).slice(0, 10);
  $('#tbPk').innerHTML = pk.length ? `<div class="scroll"><table><tr><th>Date</th><th>Forecast peak</th><th>Expected at</th><th>Actual peak</th><th>Happened at</th><th>Gap</th><th>Timing</th></tr>${pk.map(({ j }) => `<tr class="row" data-d="${DAILY.date[j]}"><td>${dlabel(strYmd(DAILY.date[j]))}</td><td>${fmt(DAILY.f_peak[j])} MW</td><td>${hrLabel(DAILY.f_he[j])}</td><td>${fmt(DAILY.a_peak[j])} MW</td><td>${hrLabel(DAILY.a_he[j])}</td><td class="${DAILY.peak_err[j] > 0 ? 'up' : 'dn'}">${sgn(DAILY.peak_err[j])} MW (${pct(DAILY.peak_err_pct[j], 0)})</td><td>${DAILY.timing[j] === 0 ? 'on time' : Math.abs(DAILY.timing[j]) + ' h ' + (DAILY.timing[j] > 0 ? 'later' : 'earlier')}</td></tr>`).join('')}</table></div>` : '<p class="help">–</p>';
  $$('#tbPk tr.row').forEach(tr => tr.onclick = () => { const y = strYmd(tr.dataset.d), s = D.dayStart[y]; let b = s; for (let i = s; i < s + 24; i++) if (D.d[i] > D.d[b]) b = i; openDeepDive(b); });
}

/* ------------------------------------------------------------------ DEEP DIVE */
function openDeepDive(i) { state.sel = i; switchTab('deepdive'); }
function twins(i) {
  const prof = s => {
    const a = []; let miss = 0;
    for (let k = 0; k < 24; k++) { const j = s + k; if (!num(D.d[j]) || hard(j)) { a.push(null); miss++; } else a.push(D.d[j]); }
    if (miss > 3) return null;
    for (let k = 0; k < 24; k++) if (a[k] == null) { let l = k - 1, r = k + 1; while (l >= 0 && a[l] == null) l--; while (r < 24 && a[r] == null) r++; const vals = [l >= 0 ? a[l] : null, r < 24 ? a[r] : null].filter(num); a[k] = mean(vals); }
    const m = mean(a); return { a, m, n: a.map(v => v / m), miss };
  };
  const s0 = D.dayStart[D.ymd[i]]; if (s0 == null) return null; const me = prof(s0); if (!me) return null;
  const out = []; for (const y in D.dayStart) { if (+y === D.ymd[i] || Math.abs(+y - D.ymd[i]) < 2) continue; const p = prof(D.dayStart[y]); if (!p) continue; let d = 0; for (let k = 0; k < 24; k++) d += (p.n[k] - me.n[k]) ** 2; out.push({ y: +y, d: Math.sqrt(d), p }); }
  out.sort((a, b) => a.d - b.d); return { me, list: out.slice(0, 3) };
}
function headline(i) {
  if (hard(i)) return `The numbers reported for <b>${when(i)}</b> look like a glitch, not a real event: they jump away from the hours before and after. Treat this hour with caution.`;
  if (!num(D.err[i])) return `On <b>${when(i)}</b> demand was <b>${fmt(D.d[i])} MW</b>. There is no usable day-ahead forecast for this hour, so we can't measure a gap.`;
  const dir = D.err[i] > 0 ? 'above' : 'below';
  return `On <b>${when(i)}</b>, customers used <b>${fmt(D.d[i])} MW</b> — <b>${fmt(Math.abs(D.err[i]))} MW (${Math.abs(D.errp[i]).toFixed(0)}%) ${dir}</b> the ${fmt(D.f[i])} MW that had been forecast. A gap this large happens in only about <b>${oneIn(D.pa[i]).replace('1 in ', '1 of every ')}</b> similar hours${D.run[i] ? `, and demand stayed ${dir} forecast for <b>${Math.abs(D.run[i])} hours in a row</b>` : ''}.`;
}
function evidence(i) {
  const E = [], d = D.d[i], f = D.f[i], se = seasonOf(D.mon[i]);
  if (hard(i)) E.push({ k: 'fact', t: 'Data check', x: `This hour is flagged as <b>unreliable readings</b> (${flagWhy(i)}). Reported demand was ${fmt(D.dr[i])} MW (EIA-corrected: ${fmt(D.d[i])} MW) versus about ${fmt(D.bm[i])} MW typical for that time. It is probably a reporting glitch, so it is left out of rankings and statistics.` });
  E.push({ k: 'fact', t: '1 · What happened', x: num(f) && num(d) ? `Demand was <b>${fmt(d)} MW</b>; the day-ahead forecast was <b>${fmt(f)} MW</b>. Gap: <b>${sgn(D.err[i])} MW (${pct(D.errp[i])})</b> — ${D.err[i] > 0 ? 'customers used more than predicted' : 'customers used less than predicted'}.` : `Demand was ${fmt(d)} MW; there is <b>no valid forecast</b> for this hour in the data.` });
  if (num(D.pa[i])) E.push({ k: 'calc', t: '2 · How rare is it?', x: `Among all ${se} hours at ${hrLabel(D.he[i])} since 2019, only about <b>${oneIn(D.pa[i])}</b> has a bigger gap (larger than ${D.pa[i].toFixed(1)}% of them).` });
  if (num(D.zd[i])) E.push({ k: 'calc', t: '2 · How rare is it?', x: `Demand itself was <b>${strength(D.zd[i])}</b> than normal for this time of day, season and day type. Typical range (middle 80% of ${D.bn[i]} similar hours): ${fmt(D.bl[i])}–${fmt(D.bh[i])} MW; the middle value is ${fmt(D.bm[i])} MW.` });
  if (D.run[i]) E.push({ k: 'fact', t: '3 · How long did it last?', x: `Part of a streak of <b>${Math.abs(D.run[i])} hours in a row</b> with demand at least 5% ${D.run[i] > 0 ? 'above' : 'below'} the forecast — ${Math.abs(D.run[i]) >= 3 ? 'a sustained miss, not one noisy hour' : 'a short miss'}.` });
  else if (num(D.errp[i])) E.push({ k: 'fact', t: '3 · How long did it last?', x: 'This hour is not part of a multi-hour streak of ≥5% gaps.' });
  if (num(D.r1[i])) E.push({ k: 'calc', t: '3 · How fast did demand move?', x: `Demand changed <b>${sgn(D.r1[i])} MW</b> in the last hour and <b>${sgn(D.r3[i])} MW</b> over three hours (${Math.abs(D.zr[i]) >= 3 ? 'the swing was <b>' + swingWord(D.zr[i]) + '</b> than normal for this time' : 'not unusually fast'}).` });
  E.push({ k: 'unk', t: '4 · Weather', x: 'Weather is <b>not loaded in this version</b>, so we can\'t say whether temperature was unusual. (Planned next.)' });
  const dl = j => num(D[j][i]) && num(D[j][i - 3]) ? D[j][i] - D[j][i - 3] : null, gl = ['gas', 'solar', 'coal', 'battery'].map(j => [j, dl(j)]).filter(([, v]) => num(v) && Math.abs(v) >= 100);
  if (D.ng[i] != null) E.push({ k: 'assoc', t: '5 · What was the power supply doing?', x: `Over the previous 3 hours: ${gl.length ? gl.map(([j, v]) => `${FNAME[j].toLowerCase()} ${sgn(v)} MW`).join(', ') : 'no source moved by 100 MW or more'}. ${Math.abs(D.zm[i]) >= 2 ? `The share from <b>${['gas', 'coal', 'solar'][D.zmf[i]]}</b> was <b>${strength(D.zm[i])}</b> than normal. ` : 'The fuel mix looked normal. '}<span class="mini">These changes <i>happened at the same time</i> as the event; that doesn't show they caused it.</span>` });
  else E.push({ k: 'unk', t: '5 · What was the power supply doing?', x: 'Generation data are not available yet for this hour (they arrive about a day after demand).' });
  if (D.ic[i] != null) E.push({ k: 'assoc', t: '6 · Imports from neighbours', x: `AZPS was a net <b>${D.ic[i] <= 0 ? 'importer' : 'exporter'}</b> of <b>${fmt(Math.abs(D.ic[i]))} MW</b>${num(D.zi[i]) ? ` — imports were <b>${strength(D.zi[i])}</b> than normal for this time` : ''}. Flows with individual neighbours aren't loaded yet.` });
  E.push({ k: 'unk', t: '7 · Outside events', x: 'No news or event data (heat waves, outages, holidays, wildfires) is loaded. If added later, it will be labelled as context — never as proof.' });
  const sig = []; if (Math.abs(D.zd[i]) >= 3) sig.push('demand level'); if (Math.abs(D.zf[i]) >= 3) sig.push('forecast gap'); if (Math.abs(D.zr[i]) >= 3) sig.push('swing speed'); if (Math.abs(D.zm[i]) >= 3) sig.push('fuel mix'); if (Math.abs(D.zi[i]) >= 3) sig.push('imports');
  let conf, txt;
  if (hard(i)) { conf = 'Low — probably a data glitch'; txt = 'The best-supported explanation is a <b>reporting or measurement problem</b>, not a physical grid event.'; }
  else {
    conf = sig.length >= 3 ? 'Moderate to high that this is a genuine event' : sig.length ? 'Moderate that this is a genuine event' : 'Low — nothing here is strongly unusual';
    txt = sig.length ? `These checks <b>pointed the same way</b>: ${sig.join(', ')}. Weather is a <i>plausible contributor to check</i> (not loaded yet); so are forecast-timing errors. The data here <b>do not establish a single cause</b>.` : 'None of the five checks was strongly unusual — this looks like an ordinary hour.';
    if (D.fl[i] & F.BAL) txt += ' <span class="warn">Caution: reported supply minus imports doesn\'t match demand for this hour (see the data check), so supply-side numbers are less reliable.</span>';
  }
  E.push({ k: 'hyp', t: '8 · What we can and can\'t say', x: `${txt}<br><b>Confidence:</b> ${conf}.` });
  E.push({ k: 'unk', t: 'Still unknown', x: 'Why it happened · actual temperature · special events or outages · whether neighbouring grids saw the same thing.' });
  return { E, sig, conf };
}
function renderDeepDive() {
  const el = $('#tab-deepdive'), idx = rangeIdx(), nf = { ...state.ifilt, season: 'all', tod: 'all', dt: 'all', suspect: false, rank: 'mw' };
  if (state.sel == null) { const w = ranked('weird', nf, idx, 1)[0]; state.sel = w ? w.i : LAST; }
  const i = state.sel, ev = evidence(i), dk = ymdStr(D.ymd[i]), dj = DAILY.byDate[dk], tw = twins(i);
  const picks = [...ranked('weird', nf, idx, 8).map(r => ['🕵️ Unusual', r.i]), ...ranked('under', nf, idx, 4).map(r => ['📈 Above forecast', r.i]), ...ranked('over', nf, idx, 4).map(r => ['📉 Below forecast', r.i])];
  el.innerHTML = `
  ${intro('A full report on one hour: what was forecast, what happened, how rare it was, what else changed, and how much to trust the data.')}
  <div class="row-flex"><label>Pick an event from this period <select id="pick"><option value="">— choose —</option>${picks.map(([l, j]) => `<option value="${j}" ${j === i ? 'selected' : ''}>${l} · ${dshort(D.ymd[j])}, ${hrLabel(D.he[j])}</option>`).join('')}</select></label>
   <button class="btn" id="prev">◀ previous hour</button><button class="btn" id="next">next hour ▶</button>
   <input type="date" id="jump" value="${dk}"> <select id="jhe">${[...Array(24).keys()].map(h => `<option value="${h + 1}" ${D.he[i] === h + 1 ? 'selected' : ''}>${hrLabel(h + 1)}</option>`).join('')}</select><button class="btn" id="jgo">Go</button>
   <span style="flex:1"></span><button class="btn pri" id="expmd">⬇ Download summary (.md)</button><button class="btn" id="expcsv">⬇ Data ±24 h (.csv)</button></div>
  <div class="eventcard">
   <div class="hd">DEEP DIVE · ${dlabel(D.ymd[i]).toUpperCase()} · ${hrLabel(D.he[i])} · ${dowOf(D.ymd[i])}</div>
   <div class="sum">${headline(i)}</div>
   <div class="grid g4">
     <div><div class="mini">${def('Forecast', 'What AZPS predicted the day before.')}</div><div class="big">${fmt(D.f[i])} <span class="mini">MW</span></div></div>
     <div><div class="mini">Actual demand ${hard(i) ? '(unreliable reading)' : ''}</div><div class="big">${fmt(D.d[i])} <span class="mini">MW</span></div><div class="mini">as first reported: ${fmt(D.dr[i])} MW</div></div>
     <div><div class="mini">${def('Forecast gap', 'Actual minus forecast.')}</div><div class="big ${D.err[i] > 0 ? 'up' : 'dn'}">${num(D.err[i]) ? sgn(D.err[i]) : '–'} <span class="mini">MW · ${pct(D.errp[i])}</span></div><div class="mini">${num(D.err[i]) ? (D.err[i] > 0 ? 'demand ABOVE forecast' : 'demand BELOW forecast') : 'no valid forecast'}</div></div>
     <div><div class="mini">${def('Unusual score', '0–100. See the Investigations tab for how it is built.')}</div><div class="big warn">${num(D.w[i]) ? D.w[i].toFixed(0) : '–'}<span class="mini"> / 100</span></div><div class="mini">${num(D.w[i]) ? scoreLabel(D.w[i]) + ' · ' + D.ns[i] + ' of 5 checks strongly unusual' : 'excluded: unreliable readings'}</div></div>
   </div>
   <div style="margin-top:10px">${chips(i)}</div>
   <div class="mini" style="margin-top:6px">${dj != null ? `That day's busiest hour: ${fmt(DAILY.a_peak[dj])} MW at ${hrLabel(DAILY.a_he[dj])}, versus a forecast peak of ${fmt(DAILY.f_peak[dj])} MW at ${hrLabel(DAILY.f_he[dj])}.` : ''}</div>
  </div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>The 48 hours around it</h3><div id="chTl" class="chart tall"></div><div class="mini">Grey band = where demand usually sits (middle 80%) at that time of day, season and day type. Gaps in the blue line = unreliable readings.</div></div>
   <div class="card"><h3>The evidence trail</h3><div class="help">From hard facts to cautious interpretation. Blue = fact · green = calculation · amber = happened at the same time · purple = interpretation · grey = unknown.</div><div style="max-height:470px;overflow:auto">${ev.E.map(e => `<div class="ev ${e.k}"><div class="t">${e.t}</div>${e.x}</div>`).join('')}</div></div>
  </div>
  <div class="grid g3" style="margin-top:14px">
   <div class="card"><h3>How fast demand moved</h3><div class="help">Change from the hour before, in MW.</div><div id="chRamp" class="chart short"></div></div>
   <div class="card"><h3>Power sources ±24 h</h3><div class="help">Megawatts by source.</div><div id="chGen" class="chart short"></div></div>
   <div class="card"><h3>Imports ±24 h</h3><div class="help">Above zero = AZPS bringing power in.</div><div id="chIc" class="chart short"></div></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>Days that looked like this one</h3>${tw && tw.list.length ? `<div class="help">The three past days whose 24-hour demand <i>shape</i> was most similar (each day divided by its own average).</div><div id="chTw" class="chart short"></div><div class="mini">${tw.list.map(t => `<b>${dlabel(t.y)}</b> (avg ${fmt(t.p.m)} MW)`).join(' · ')}. ${tw.list[0].d > 0.5 ? 'No close match — this day looks unlike anything else in the record.' : 'A close match exists, so the shape of the day itself isn\'t unprecedented.'}</div>` : '<p class="help">Needs a day with at most 3 hours set aside.</p>'}</div>
   <div class="card"><h3>Weather</h3><div class="banner info">☁ Not in this version. Next step: hourly Phoenix-area temperature, to show whether demand was unusual <i>even after accounting for the heat</i>.</div>
    <h3 style="margin-top:12px">Can we trust the numbers?</h3><div id="dqp"></div></div>
  </div>`;
  $('#pick').onchange = e => { if (e.target.value) { state.sel = +e.target.value; renderDeepDive(); } };
  $('#prev').onclick = () => { state.sel = Math.max(0, i - 1); renderDeepDive(); }; $('#next').onclick = () => { state.sel = Math.min(N - 1, i + 1); renderDeepDive(); };
  $('#jgo').onclick = () => { const y = strYmd($('#jump').value), s = D.dayStart[y]; if (s != null) { state.sel = s + (+$('#jhe').value - 1); renderDeepDive(); } else alert('No data for that date.'); };
  $('#expmd').onclick = () => exportMd(i, ev); $('#expcsv').onclick = () => exportCsv(i);
  const a = Math.max(0, i - 24), b = Math.min(N - 1, i + 24), ix = []; for (let k = a; k <= b; k++) ix.push(k); const x = ix.map(startStr);
  plot('chTl', [
    { x, y: ix.map(k => D.bh[k]), line: { width: 0 }, hoverinfo: 'skip', showlegend: false },
    { x, y: ix.map(k => D.bl[k]), line: { width: 0 }, fill: 'tonexty', fillcolor: 'rgba(147,164,196,.22)', name: 'Usual range', hoverinfo: 'skip' },
    { x, y: ix.map(k => D.bm[k]), name: 'Usual middle', line: { color: '#93a4c4', width: 1.2, dash: 'dash' } },
    { x, y: ix.map(k => D.f[k]), name: 'Forecast', line: { color: '#ffb547', width: 2 }, customdata: ix },
    { x, y: ix.map(k => hard(k) ? null : D.d[k]), name: 'Actual demand', line: { color: '#55a8ff', width: 2.6 }, customdata: ix },
    { x: [startStr(i)], y: [D.d[i] != null ? D.d[i] : D.dr[i]], mode: 'markers', name: 'This hour', marker: { color: '#ff6f6f', size: 13, symbol: 'diamond', line: { color: '#fff', width: 1.5 } }, hoverinfo: 'skip' }
  ], { yaxis: { title: 'Megawatts (MW), hourly' }, xaxis: { title: 'Arizona time (start of each hour)' } }, openDeepDive);
  const ra = Math.max(0, i - 8), rb = Math.min(N - 1, i + 8), rx = []; for (let k = ra; k <= rb; k++) rx.push(k);
  plot('chRamp', [{ type: 'bar', x: rx.map(k => hrLabel(D.he[k]).split('–')[0]), y: rx.map(k => D.r1[k]), marker: { color: rx.map(k => k === i ? '#ff6f6f' : D.r1[k] >= 0 ? '#55a8ff' : '#93a4c4') }, hovertemplate: '%{x}: %{y} MW<extra></extra>' }], { yaxis: { title: 'MW change' }, xaxis: { type: 'category', tickangle: -45 }, hovermode: 'closest', margin: { l: 55, r: 8, t: 10, b: 60 } });
  const gt = FUEL.filter(f => ix.some(k => num(D[f][k]) && Math.abs(D[f][k]) > 1));
  plot('chGen', gt.map(f => ({ x, y: ix.map(k => D[f][k]), name: FNAME[f], stackgroup: f === 'battery' ? undefined : 'g', line: { width: 0.5, color: FCOL[f] }, fillcolor: FCOL[f] + 'cc', mode: 'lines' })), { yaxis: { title: 'MW' }, margin: { l: 55, r: 8, t: 10, b: 40 }, legend: { orientation: 'h', y: -0.3 }, shapes: [{ type: 'line', x0: startStr(i), x1: startStr(i), y0: 0, y1: 1, yref: 'paper', line: { color: '#ff6f6f', width: 1.5, dash: 'dot' } }] });
  plot('chIc', [{ x, y: ix.map(k => D.ic[k] == null ? null : -D.ic[k]), line: { color: '#4fd8a8', width: 2 }, name: 'Net imports' }], { yaxis: { title: 'MW' }, margin: { l: 55, r: 8, t: 10, b: 40 }, shapes: [{ type: 'line', x0: startStr(i), x1: startStr(i), y0: 0, y1: 1, yref: 'paper', line: { color: '#ff6f6f', width: 1.5, dash: 'dot' } }] });
  if (tw && tw.list.length) plot('chTw', [{ x: [...Array(24).keys()].map(h => h + 1), y: tw.me.n, name: dlabel(D.ymd[i]) + ' (this day)', line: { color: '#ff6f6f', width: 3 } }, ...tw.list.map(t => ({ x: [...Array(24).keys()].map(h => h + 1), y: t.p.n, name: dlabel(t.y), line: { width: 1.6, dash: 'dot' } }))], { xaxis: { title: 'Time of day (start of hour)', tickvals: [1, 4, 7, 10, 13, 16, 19, 22], ticktext: [1, 4, 7, 10, 13, 16, 19, 22].map(h => h12(h - 1)) }, yaxis: { title: 'demand ÷ that day\'s average' }, margin: { l: 55, r: 8, t: 10, b: 40 }, legend: { orientation: 'h', y: -0.3 } });
  const fl = D.fl[i], names = [[F.MISSING, 'No demand value was reported'], [F.LOW, 'Demand implausibly low (≤ 500 MW)'], [F.SPIKE_D, 'Demand jumps away from the hours before and after'], [F.SPIKE_G, 'Generation spikes for a single hour'], [F.FC_INV, 'Forecast missing or zero (treated as no forecast)'], [F.BAL, 'Supply doesn\'t add up: generation − exports ≠ demand by more than 200 MW and 10%'], [F.ADJ, 'EIA replaced the raw demand value']];
  $('#dqp').innerHTML = `<div class="banner ${hard(i) ? 'bad' : fl ? 'mid' : 'good'}">${hard(i) ? '⚠ Unreliable reading — excluded from rankings' : fl ? 'Some cautions below' : '✓ No data warnings for this hour'}</div>
   <ul class="tight">${names.filter(([bt]) => fl & bt).map(([, n]) => `<li>${n}</li>`).join('') || '<li class="mut">no checks fired</li>'}</ul>
   <div class="mini">As first reported ${fmt(D.dr[i])} MW · EIA-corrected ${fmt(D.d[i])} MW · generation ${fmt(D.ng[i])} MW · net imports ${fmt(num(D.ic[i]) ? -D.ic[i] : null)} MW · mismatch ${sgn(D.res[i])} MW</div>
   ${(fl & F.BAL) && D.yr[i] <= 2021 ? '<div class="mini warn" style="margin-top:4px">In 2019 – early 2021 nuclear output is missing from AZPS reports, which explains why supply doesn\'t add up in this period. It is a reporting gap, not a physical problem.</div>' : ''}`;
}
function exportCsv(i) {
  const a = Math.max(0, i - 24), b = Math.min(N - 1, i + 24), keys = ['d', 'dr', 'f', 'err', 'errp', 'r1', 'r3', 'bl', 'bm', 'bh', 'zd', 'zf', 'zr', 'zm', 'zi', 'w', 'ng', 'ic', ...FUEL, 'fl'];
  let s = 'hour_start_arizona_time,' + keys.join(',') + '\n'; for (let k = a; k <= b; k++) s += startStr(k) + ',' + keys.map(c => D[c][k] == null ? '' : D[c][k]).join(',') + '\n';
  download(`az_grid_detective_${ymdStr(D.ymd[i])}_${hrLabel(D.he[i]).replace(/[ –]/g, '')}.csv`, s, 'text/csv');
}
function exportMd(i, ev) {
  const strip = h => h.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
  const s = `# AZ Grid Detective — event summary\n\n**${when(i)}** (Arizona time) · AZPS balancing authority\n\n${strip(headline(i))}\n\n| Item | Value |\n|---|---|\n| Day-ahead forecast | ${fmt(D.f[i])} MW |\n| Actual demand (EIA-corrected) | ${fmt(D.d[i])} MW (first reported ${fmt(D.dr[i])}) |\n| Forecast gap | ${sgn(D.err[i])} MW (${pct(D.errp[i])}) |\n| Unusual score | ${num(D.w[i]) ? D.w[i].toFixed(0) + ' / 100 (' + scoreLabel(D.w[i]) + ')' : 'n/a (unreliable readings)'} |\n\n## Evidence trail\n\n${ev.E.map(e => `- **${strip(e.t)}** — ${strip(e.x)}`).join('\n')}\n\n_Source: U.S. EIA Form EIA-930 hourly data (public). Patterns shown are associations, not proven causes. Generated by AZ Grid Detective prototype, data built ${META.built}._\n`;
  download(`az_grid_detective_${ymdStr(D.ymd[i])}_${hrLabel(D.he[i]).replace(/[ –]/g, '')}.md`, s, 'text/markdown');
}

/* ------------------------------------------------------------------ ABOUT THE DATA */
function renderAbout() {
  const el = $('#tab-about'), M = META, p = M.params, yrs = Object.keys(M.flag_by_year.balance);
  const flagLabel = { missing: 'No demand reported', low: 'Demand ≤ 500 MW', spike_d: 'Demand jump / plateau', spike_g: 'Generation spike', fc_invalid: 'Forecast missing or zero', balance: 'Supply doesn\'t add up', eia_adjusted: 'EIA corrected the value' };
  el.innerHTML = `
  <div class="intro">Where the numbers come from, what we did to them, and what to be careful about. <span class="mini">· This tab covers the whole record and is not affected by the time period.</span></div>
  <div class="grid g2">
   <div class="card"><h3>Where the data comes from</h3><ul class="tight">
    <li><b>U.S. Energy Information Administration (EIA), Form EIA-930 “Hourly Electric Grid Monitor”</b> — a public dataset. We downloaded the six-month files and kept only the <b>AZPS</b> rows (Arizona Public Service's balancing authority), exactly as published.</li>
    <li><b>Coverage:</b> ${M.first_local} → ${M.last_local} Arizona time · <b>${fmt(M.rows)}</b> hourly rows · no duplicate or missing hours.</li>
    <li><b>Time:</b> hours are shown as “5–6 PM” in Arizona time (UTC−7 all year; Arizona skips daylight saving, so every day has 24 hours).</li>
    <li><b>Forecast</b> = the day-ahead demand forecast AZPS reports to EIA. <b>Demand, generation and imports</b> use EIA's “adjusted” versions (EIA-cleaned); first-reported values are kept alongside.</li>
    <li>Built ${M.built}. ${M.sources.length} source files — links below.</li></ul>
    <div class="scroll" style="max-height:190px"><table><tr><th>File</th><th>AZPS rows</th><th>Downloaded (UTC)</th></tr>${M.sources.map(s => `<tr><td><a href="${s.url}" target="_blank">${s.file}</a></td><td>${fmt(s.azps_rows)}</td><td>${s.retrieved_utc.slice(0, 16).replace('T', ' ')}</td></tr>`).join('')}</table></div></div>
   <div class="card"><h3>What we found when we checked the data</h3><ul class="tight">
    <li><b>Some raw demand values are impossible</b> (for example +101,412 MW and −21,897 MW). EIA's corrected series fixes most, but <b>some bad values survive</b>, so we added our own checks and hold ${M.hard} hours out of the rankings.</li>
    <li><b>${fmt(M.flags.fc_invalid)} hours have a forecast of 0 or blank</b> — treated as “no forecast”, never as a zero forecast.</li>
    <li><b>Nuclear reporting gap:</b> AZPS reports about 4,000 MW of nuclear in 2019, nothing from Dec 2019 to Apr 2021, and zero afterwards. <b>${fmt(M.bal_nuc_missing)} of the ${fmt(M.flags.balance)}</b> hours where supply doesn't add up are hours with nuclear blank, and the shortfall averages ${fmt(Math.abs(M.bal_resid_mean))} MW — consistent with a reporting gap, not a physical problem.</li>
    <li><b>Forecast accuracy changed sharply in Feb 2025:</b> typical error ~3.5% in 2019–2023, ~10–12% in 2025–2026 (see Forecast Check). The data show <i>that</i> it happened, not <i>why</i>.</li>
    <li>EIA renamed fuel categories in 2024 — we merge them into 8 stable groups. Battery output is netted (discharging +, charging −).</li>
    <li>Demand grew from ~3.4 GW average (2019) to ~4.8 GW (2026), so demand is scaled by a rolling one-year level before comparing years.</li></ul></div>
  </div>
  <div class="card" style="margin-top:14px"><h3>Glossary</h3><div class="grid g3">
   ${[['Balancing authority (BA)', 'The organisation that keeps electricity supply and demand balanced for an area. AZPS is Arizona Public Service\'s. It is not the whole state: other utilities such as SRP and TEP are separate.'], ['MW (megawatt)', 'A rate of power. 1 MW ≈ 160 Arizona homes (APS).'], ['Day-ahead forecast', 'AZPS\'s prediction, made the day before, of demand for each hour.'], ['Forecast gap', 'Actual demand minus forecast. + = more than predicted, − = less.'], ['Typical error (MAPE)', 'Average size of the gap as a % of the forecast, ignoring direction.'], ['Leaning (bias)', 'Average signed gap: shows whether errors lean one way.'], ['Unusual score', '0–100 blend of five checks versus similar past hours. Not a measure of harm.'], ['Normal spread', 'The typical amount similar hours vary. “Strongly higher” = 3–5 spreads above typical; “extremely” = 5+. (Technically a robust z-score.)'], ['Similar hours', 'Same time of day, same day type (weekday/weekend), within ±15 days of the date, across the years.'], ['Swing', 'How much demand changed over 1–3 hours.'], ['Net imports', 'Power flowing into AZPS from neighbouring grids minus power flowing out.'], ['Unreliable readings', 'Hours whose numbers look like glitches; excluded from rankings.']].map(([t, d]) => `<div class="term"><div><b>${t}</b><p>${d}</p></div></div>`).join('')}</div></div>
  <div class="grid g2" style="margin-top:14px">
   <div class="card"><h3>Unreliable-reading flags, by year (hours)</h3><div class="scroll" style="max-height:300px"><table><tr><th>Check</th>${yrs.map(y => `<th>${y}</th>`).join('')}<th>Total</th></tr>${Object.keys(M.flag_by_year).map(k => `<tr><td>${flagLabel[k]}</td>${yrs.map(y => `<td>${fmt(M.flag_by_year[k][y])}</td>`).join('')}<td><b>${fmt(M.flags[k])}</b></td></tr>`).join('')}</table></div>
    <div class="mini" style="margin-top:6px"><b>${fmt(M.hard)}</b> hours are “hard” unreliable (no demand, ≤500 MW, a spike or plateau, or a generation spike) and are excluded from rankings and statistics. The other flags only add a caution label.</div></div>
   <div class="card"><h3>Average megawatts by source and year (as reported)</h3><div class="scroll" style="max-height:300px"><table><tr><th>Source</th>${yrs.map(y => `<th>${y}</th>`).join('')}</tr>${FUEL.map(f => `<tr><td><span class="chip" style="border-color:${FCOL[f]}">${FNAME[f]}</span></td>${yrs.map(y => `<td>${M.fuel_mean[f][y] == null ? '–' : fmt(M.fuel_mean[f][y])}</td>`).join('')}</tr>`).join('')}</table></div><div class="mini">“–” = not reported that year. Reported generation excludes some resources (e.g. most rooftop solar).</div></div>
  </div>
  <div class="card" style="margin-top:14px"><h3>How the calculations work</h3><div class="grid g2">
   <div><h4>Forecast measures</h4><ul class="tight"><li><b>Forecast gap (MW)</b> = actual − forecast. <b>Gap %</b> = gap ÷ forecast (forecasts ≤ ${p.FC_MIN_VALID} MW count as missing).</li><li><b>Typical error</b> = average |gap %|; <b>leaning</b> = average signed gap.</li><li><b>How rare</b> = rank of |gap %| among all hours with the same time of day and season.</li><li><b>Streak</b> = consecutive hours with |gap| ≥ ${p.MISS_PCT}% in the same direction.</li></ul>
    <h4>Similar hours (the baseline)</h4><ul class="tight"><li>Same hour, same day type, ±${p.POOL_DOY} days of the date, all years (demand, gap, swings) or same year ±${p.POOL_YEARS_MIX} (fuel mix, imports).</li><li>“Normal spread” uses the median and median absolute deviation, so a few extreme hours don't distort it. Holidays are not yet treated separately.</li></ul></div>
   <div><h4>Unusual score</h4><ul class="tight"><li>Each of five checks → 0–100 via <code>100·(1−e<sup>−spread/4</sup>)</code>.</li><li>Score = weighted blend: demand ${p.WEIGHTS.d * 100}%, forecast gap ${p.WEIGHTS.f * 100}%, swing speed ${p.WEIGHTS.r * 100}%, fuel mix ${p.WEIGHTS.m * 100}%, imports ${p.WEIGHTS.i * 100}%.</li><li>Labels: “unusual” = top 10% of the record (score ≥ ${Q.p90.toFixed(0)}), “very unusual” = top 1% (≥ ${Q.p99.toFixed(0)}), “extremely” = top 0.1% (≥ ${Q.p999.toFixed(0)}).</li><li><b>The weights are a first prototype choice, not a truth</b> — an analyst should review them.</li></ul>
    <h4>Unreliable-reading rules</h4><ul class="tight"><li>No demand, or ≤ ${p.DEMAND_MIN_VALID} MW.</li><li>Jumps &gt; ${p.SPIKE_FRAC * 100}% away from <i>both</i> neighbouring hours.</li><li>&gt; ${p.BLOCK_FRAC * 100}% from the median of the surrounding 13 hours.</li><li>One-hour generation spike.</li><li>Soft caution: generation − exports ≠ demand by more than ${p.BALANCE_ABS} MW and ${p.BALANCE_FRAC * 100}%.</li></ul></div></div></div>
  <div class="card" style="margin-top:14px"><h3>Honest limits</h3><ul class="tight">
   <li>Weather, neighbour-by-neighbour flows, holidays and news/event context are <b>not included yet</b>; the Deep Dive says so instead of guessing.</li>
   <li>We say “happened at the same time” and “plausible contributor”, never “caused”. Unusual ≠ wrong.</li>
   <li>Our unreliable-reading rules are heuristics: a real extreme could be mis-flagged, and some bad values may slip through.</li>
   <li>EIA data are largely as reported by each utility and can be revised later. This is a local prototype, not a production system.</li>
   <li>Calculation checks (17 independent recomputations plus an injected-anomaly test) are recorded in <code>docs/progress.md</code>.</li></ul></div>`;
}

/* ------------------------------------------------------------------ router */
function switchTab(t) {
  state.tab = t; $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); $$('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + t));
  renderTab(t); window.scrollTo(0, 0);
}
function renderTab(t) { ({ overview: renderOverview, investigate: renderInvestigate, forecast: renderForecast, deepdive: renderDeepDive, about: renderAbout })[t](); }
function renderAll() { renderTab(state.tab); }

(async function init() {
  await load();
  PRESETS = presets();
  $('#chips').innerHTML = PRESETS.filter(p => p[3]).map(p => `<button class="chip2" data-p="${p[0]}">${p[0]}</button>`).join('');
  $('#more').innerHTML = '<option value="">More periods…</option>' + PRESETS.filter(p => !p[3]).map(p => `<option>${p[0]}</option>`).join('');
  $$('#chips .chip2').forEach(b => b.onclick = () => { const p = PRESETS.find(x => x[0] === b.dataset.p); setPeriod(p[1], p[2], p[0]); });
  $('#more').onchange = e => { const p = PRESETS.find(x => x[0] === e.target.value); if (p) setPeriod(p[1], p[2], p[0]); };
  const dateChange = () => { if ($('#from').value && $('#to').value) setPeriod(strYmd($('#from').value), strYmd($('#to').value), 'Custom'); };
  $('#from').onchange = dateChange; $('#to').onchange = dateChange;
  $$('#tabs button').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  $('#built').textContent = `data built ${META.built}`;
  const h = location.hash.slice(1), p0 = PRESETS.find(p => p[0] === (h.includes('summer') ? PRESETS.find(q => q[0].startsWith('Summer'))[0] : h.includes('24h') ? 'Last 24 hours' : 'Last 30 days'));
  state.tab = ['investigate', 'forecast', 'deepdive', 'about'].includes(h.split('-')[0]) ? h.split('-')[0] : 'overview';
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === state.tab)); $$('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + state.tab));
  setPeriod(p0[1], p0[2], p0[0]);
  $('#loading').style.display = 'none';
})();
