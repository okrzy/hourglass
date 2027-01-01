// Numbers and pictures for Analytics, plus the week chart on the desktop home page.
import { html, useState, useEffect } from '../vendor/preact.js';
import { useWidth, smooth } from './ui.js';
import { today, monday, addDays, dayKey, daySeconds, fmtDate, fmtBig, totals, fromKey, dayRows, clockOf } from './util.js';

const HOURS = ['12a', '3a', '6a', '9a', '12p', '3p', '6p', '9p'];
const short = { month: 'short', day: 'numeric' };

// Cuts your sessions into the bars or points for one day, week, month or year.
// "off" is how many of those to go back. null means it hasn't happened yet.
export function buckets(sessions, range, off, jid) {
  const now = today(), first = totals(sessions).first;
  const sec = (d) => (d > now ? null : daySeconds(sessions, dayKey(d), jid));
  const before = (d) => !!first && fromKey(first) < d;
  if (range === 'Day') {
    const d = addDays(now, off), key = dayKey(d), vals = HOURS.map(() => 0), hour = new Date().getHours();
    let longest = 0, count = 0;
    for (const s of dayRows(sessions, key)) if (!jid || s.journey_id === jid) { vals[Math.floor(clockOf(s, s.started_at).getHours() / 3)] += s.seconds; longest = Math.max(longest, s.seconds); count++; }
    return { from: key, to: key, title: off ? 'Sessions this day' : 'Sessions today', period: fmtDate(d, { weekday: 'short', ...short }), labels: HOURS, names: HOURS, vals: vals.map((v, i) => (!off && i * 3 > hour ? null : v)), prev: before(d), longest, count };
  }
  if (range === 'Week') {
    const m = addDays(monday(now), off * 7), days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(m, i));
    return { from: dayKey(m), to: dayKey(days[6]), title: 'Sessions this week', period: fmtDate(m, short) + ' to ' + fmtDate(days[6], short), labels: days.map((d) => fmtDate(d, { weekday: 'short' })), names: days.map((d) => fmtDate(d, { weekday: 'short' })), vals: days.map(sec), prev: before(m) };
  }
  if (range === 'Month') {
    const m = new Date(now.getFullYear(), now.getMonth() + off, 1), n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const days = Array.from({ length: n }, (_, i) => new Date(m.getFullYear(), m.getMonth(), i + 1));
    return { from: dayKey(m), to: dayKey(days[n - 1]), title: 'Sessions this month', period: fmtDate(m, { month: 'long', year: 'numeric' }), labels: days.map((_, i) => (i % 7 ? '' : String(i + 1))), names: days.map((d) => fmtDate(d, short)), vals: days.map(sec), prev: before(m) };
  }
  const y = now.getFullYear() + off, vals = Array.from({ length: 12 }, (_, i) => (new Date(y, i, 1) > now ? null : 0));
  for (const [k, d] of totals(sessions).days) if (+k.slice(0, 4) === y && vals[+k.slice(5, 7) - 1] !== null) vals[+k.slice(5, 7) - 1] += d[jid || 'all'] || 0;
  const names = vals.map((_, i) => fmtDate(new Date(y, i, 1), { month: 'short' }));
  return { from: y + '-01-01', to: y + '-12-31', title: 'Sessions this year', period: String(y), labels: names, names, vals, prev: before(new Date(y, 0, 1)) };
}

const STEPS = [30, 60, 120, 240, 360, 480, 720, 960, 1200, 1440, 1800, 2400, 3000, 3600, 4800, 6000, 9000, 12000, 18000, 24000, 36000, 60000];
const tick = (m) => (m >= 60 ? m / 60 + 'h' : m + 'm');
let ids = 0;

export function LineChart({ b, color, height = 206, id }) {
  const [ref, w] = useWidth('chart' + height), [pick, setPick] = useState(null), [gid] = useState(() => 'fade' + ids++);
  useEffect(() => setPick(null), [id]);
  const known = b.vals.filter((v) => v !== null), peak = Math.max(0, ...known), n = b.vals.length;
  const cap = STEPS.find((t) => t * 60 >= peak) || Math.ceil(peak / 60);
  const top = 40, base = height - 8, W = Math.max(0, w - 42);
  const X = (i) => ((i + 0.5) / n) * W, Y = (v) => base - (v / 60 / cap) * (base - top);
  const pts = known.map((v, i) => [X(i), Y(v)]), line = smooth(pts);
  const sel = pick !== null && pick < known.length ? pick : peak ? known.indexOf(peak) : -1;
  return html`<div class="chart" ref=${ref} style=${{ height: height + 28 + 'px' }}>${W > 0 && html`
    <div class="ylab"><span style=${{ top: top - 8 + 'px' }}>${tick(cap)}</span><span style=${{ top: (top + base) / 2 - 8 + 'px' }}>${tick(cap / 2)}</span><span style=${{ top: base - 8 + 'px' }}>0</span></div>
    <div class="plot" style=${{ width: W + 'px', height: height + 'px' }}>
      <svg width=${W} height=${height} aria-hidden="true"><defs><linearGradient id=${gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color=${color} stop-opacity="0.3"/><stop offset="1" stop-color=${color} stop-opacity="0"/></linearGradient></defs>
        <path d=${`M0 ${top}H${W}M0 ${(top + base) / 2}H${W}`} stroke="#46464C" stroke-dasharray="5 6"/><path d=${`M0 ${base}H${W}`} stroke="#55555C"/>
        ${pts.length > 1 && html`<path d=${`${line} L${pts[pts.length - 1][0]} ${base} L${pts[0][0]} ${base} Z`} fill=${`url(#${gid})`}/>`}
        <path d=${line} fill="none" stroke=${color} stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      ${b.vals.map((v, i) => html`<button type="button" key=${i} class="col" disabled=${v === null} aria-label=${b.names[i] + ', ' + fmtBig(v || 0)} onClick=${() => setPick(i)} style=${{ left: (i / n) * 100 + '%', width: 100 / n + '%' }}>${v !== null && (n <= 12 || i === sel) && html`<span class=${'dot' + (i === sel ? ' on' : '')} style=${{ top: Y(v) + 'px', background: i === sel ? '#fff' : color }} />`}</button>`)}
      ${sel >= 0 && html`<div class="tip" style=${{ left: Math.min(W - 32, Math.max(32, X(sel))) + 'px', top: Y(known[sel]) - 46 + 'px' }}>${fmtBig(known[sel])}</div>`}
      ${b.labels.map((t, i) => t && html`<span class="xlab" key=${'l' + i} style=${{ left: ((i + 0.5) / n) * 100 + '%' }}>${t}</span>`)}
    </div>`}</div>`;
}

export function BarChart({ b, color, pick, setPick }) {
  const known = b.vals.filter((v) => v !== null), peak = Math.max(1, ...known), n = b.vals.length;
  return html`<div class="bars" style=${{ gap: n > 12 ? '2px' : '6px' }}>${b.vals.map((v, i) => html`<button type="button" key=${i} disabled=${v === null} aria-label=${b.names[i] + ', ' + fmtBig(v || 0)} onClick=${() => setPick(i)}><span class="bar" style=${{ height: Math.max(3, ((v || 0) / peak) * 172) + 'px', borderRadius: n > 12 ? '3px' : '7px', background: v === null ? '#3A3A40' : color, opacity: v === null || i === pick ? 1 : 0.45 }} /><span class=${'blab' + (i === pick ? ' on' : '')}>${b.labels[i]}</span></button>`)}</div>`;
}
