// Small helpers for dates, times and totals.
import { HOURS_PER_LEVEL, TASK_XP_MINUTES } from './config.js';

export const uuid = () => crypto.randomUUID();
export const pad = (n) => String(n).padStart(2, '0');

// ---- dates. A "day key" looks like 2026-12-27 and is always in your local time.
export const dayKey = (d) => { d = new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
export const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const today = () => fromKey(dayKey(new Date()));
export const monday = (d) => addDays(d, -((new Date(d).getDay() + 6) % 7));
// Setting up a date formatter is slow and using one is fast, so each kind is made once.
const formats = new Map();
export const fmtDate = (d, o) => { const k = JSON.stringify(o); let f = formats.get(k); if (!f) formats.set(k, (f = new Intl.DateTimeFormat('en-US', o))); return f.format(new Date(d)); };
export const fmtClock = (d) => fmtDate(d, { hour: 'numeric', minute: '2-digit' });

// Sessions remember how far the clock was from UTC where they happened ("utc_offset", in minutes),
// so a late night session stays on its own day when you travel. Sessions from before that was
// added don't have it. They follow whatever time zone the device is in, like they always did.
export const offsetAt = (t) => -new Date(t).getTimezoneOffset();
const elsewhere = (s) => s.utc_offset != null && s.utc_offset !== offsetAt(s.started_at);
// A date whose hours and minutes read like the clock did where the session happened.
export function clockOf(s, t) {
  if (!elsewhere(s)) return new Date(t);
  const d = new Date(+new Date(t) + s.utc_offset * 60000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
}
export const hhmm = (d) => pad(new Date(d).getHours()) + ':' + pad(new Date(d).getMinutes());
// Turns typed times, like 23:30, back into real moments for a session on this day. When clocks go
// back, an hour happens twice, so it picks the one closest to where that time was before.
export function typedTimes(s, day, a, b) {
  const away = elsewhere(s), moments = (key, t, old) => {
    const [h, m] = t.split(':').map(Number), d = fromKey(key);
    if (away) return [new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), h, m) - s.utc_offset * 60000)];
    d.setHours(h, m, 0, 0);
    const again = new Date(+d + 3600000), was = hhmm(old).split(':').map(Number), guess = +new Date(old) + ((h - was[0]) * 60 + m - was[1]) * 60000;
    return hhmm(again) === hhmm(d) ? [d, again].sort((x, y) => Math.abs(x - guess) - Math.abs(y - guess)) : [d];
  };
  const A = moments(day, a, s.started_at)[0], ends = moments(day, b, s.ended_at);
  return [A, ends.find((x) => x >= A) || moments(dayKey(addDays(fromKey(day), 1)), b, s.ended_at)[0]]; // or it went past midnight
}

// The local day a session belongs to. Same answer as dayKey, but built for doing
// thousands at once: the time zone and the text for each day are only worked out once.
const DAY = 86400000, zones = new Map(), names = new Map(), known = new WeakMap();
function zone(ms) {
  const d = Math.floor(ms / DAY); let z = zones.get(d);
  if (z === undefined) { const a = new Date(d * DAY).getTimezoneOffset(), b = new Date((d + 1) * DAY).getTimezoneOffset(); zones.set(d, (z = a === b ? a : null)); }
  return z === null ? new Date(ms).getTimezoneOffset() : z; // null means the clocks changed that day, so ask exactly
}
export function dayOf(s) {
  let k = known.get(s);
  if (k) return k;
  const ms = Date.parse(s.started_at), n = Math.floor((ms + (s.utc_offset != null ? s.utc_offset : -zone(ms)) * 60000) / DAY);
  k = names.get(n);
  if (!k) names.set(n, (k = new Date(n * DAY).toISOString().slice(0, 10)));
  known.set(s, k);
  return k;
}

// ---- lengths
export const fmtLen = (sec) => {
  const m = Math.round(sec / 60);
  if (sec > 0 && m === 0) return '<1m';
  const h = Math.floor(m / 60);
  return h ? h + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : '') : m + 'm';
};
export const fmtBig = (sec) => (sec >= 36000 ? Math.round(sec / 3600) + 'h' : fmtLen(sec));
export const fmtTimer = (sec) => {
  sec = Math.max(0, sec);
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.floor(sec % 60);
  return h ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
};
export const fmtHours = (min) => (min % 60 ? (min / 60).toFixed(1) : min / 60) + 'h';

// ---- totals, worked out once per change and reused
const cache = new WeakMap();
export function totals(sessions) {
  let t = cache.get(sessions);
  if (t) return t;
  t = { days: new Map(), journeys: new Map(), first: null };
  for (const s of sessions) {
    const k = dayOf(s);
    let d = t.days.get(k);
    if (!d) t.days.set(k, (d = { all: 0, rows: [] }));
    d.all += s.seconds; d.rows.push(s);
    d[s.journey_id] = (d[s.journey_id] || 0) + s.seconds;
    t.journeys.set(s.journey_id, (t.journeys.get(s.journey_id) || 0) + s.seconds);
    if (!t.first || k < t.first) t.first = k;
  }
  cache.set(sessions, t);
  return t;
}
// Where the time went between two day keys: per journey, or per sub journey and task inside one.
const splits = new WeakMap();
export function split(sessions, from, to, jid) {
  let m = splits.get(sessions);
  if (!m) splits.set(sessions, (m = new Map()));
  const key = from + to + jid, had = m.get(key);
  if (had) return had;
  const out = { all: 0, journeys: new Map(), subs: new Map(), tasks: new Map() }, add = (map, id, n) => map.set(id, (map.get(id) || 0) + n);
  for (const [k, d] of totals(sessions).days) {
    if (k < from || k > to || (jid && !d[jid])) continue;
    for (const s of d.rows) {
      if (jid && s.journey_id !== jid) continue;
      out.all += s.seconds;
      if (!jid) { add(out.journeys, s.journey_id, s.seconds); continue; }
      add(out.subs, s.sub_journey_id || null, s.seconds);
      add(out.tasks, s.task_id || null, s.seconds);
    }
  }
  m.set(key, out);
  return out;
}
export const dayRows = (sessions, key) => (totals(sessions).days.get(key) || { rows: [] }).rows;
export const daySeconds = (sessions, key, jid) => (totals(sessions).days.get(key) || {})[jid || 'all'] || 0;
export function weekSeconds(sessions, jid, from = monday(today())) {
  let n = 0;
  for (let i = 0; i < 7; i++) n += daySeconds(sessions, dayKey(addDays(from, i)), jid);
  return n;
}
// Days in a row with a session. Today not being done yet does not break it.
export function streak(sessions, jid) {
  let d = today(), n = 0;
  if (!daySeconds(sessions, dayKey(d), jid)) d = addDays(d, -1);
  while (daySeconds(sessions, dayKey(d), jid)) { n++; d = addDays(d, -1); }
  return n;
}
export const heatLevel = (sec) => (sec <= 0 ? 0 : sec < 1800 ? 1 : sec < 3600 ? 2 : sec < 5400 ? 3 : 4);

// Time and finished tasks both level you up. Only time counts toward goals.
export function level(state, jid) {
  const mins = (totals(state.sessions).journeys.get(jid) || 0) / 60;
  const done = state.tasks.filter((t) => t.journey_id === jid && t.done_at).length;
  const xp = mins + done * TASK_XP_MINUTES, per = HOURS_PER_LEVEL * 60;
  return { n: Math.floor(xp / per) + 1, part: (xp % per) / per, left: (per - (xp % per)) * 60 };
}
// When you would reach a journey's big goal, going by the last 4 weeks.
export function finishDate(state, j) {
  if (!j.target_minutes) return null;
  const left = j.target_minutes * 60 - (totals(state.sessions).journeys.get(j.id) || 0);
  if (left <= 0) return 'done';
  let recent = 0;
  for (let i = 0; i < 28; i++) recent += daySeconds(state.sessions, dayKey(addDays(today(), -i)), j.id);
  const perWeek = recent ? recent / 4 : j.weekly_minutes * 60;
  if (!perWeek) return null;
  return addDays(today(), Math.ceil((left / perWeek) * 7));
}
// What it takes to reach a big goal by its target date. "week" is seconds needed per week,
// rounded up to 5 minutes. In the last week that number stops making sense, so it's left out.
export function pace(state, j) {
  if (!j.target_minutes || !j.target_date) return null;
  const left = j.target_minutes * 60 - (totals(state.sessions).journeys.get(j.id) || 0);
  const by = fromKey(j.target_date), days = Math.round((by - today()) / DAY) + 1; // today counts too
  const year = by.getFullYear() === today().getFullYear() ? {} : { year: 'numeric' };
  return { left, days, by: fmtDate(by, { month: 'short', day: 'numeric', ...year }), late: left > 0 && days < 1, week: days < 7 ? null : Math.ceil(left / days * 7 / 300) * 300 };
}
// The short version on a journey's card.
export const dueLine = (p) => (!p || p.left <= 0 ? '' : p.late ? 'Target date passed' : p.week ? fmtLen(p.week) + ' a week to finish by ' + p.by : fmtLen(p.left) + ' left by ' + p.by);
