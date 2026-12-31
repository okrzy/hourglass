// The timer. It never counts ticks. It stores when it started and does the math from
// the clock, so it stays right if your phone sleeps or the app gets closed.
//
// What gets stored while a timer is going:
//   kind   'focus' or 'break'
//   phase  'run', 'pause', 'review' (ended early, not saved yet) or 'done' (time is up)
//   plan   length in seconds, 0 for no limit
//   acc    focus seconds banked before the current stretch
//   since  when the current stretch started, empty when stopped
//   start  when the whole session started
//   stop   when it ended
//   extra  seconds past the planned end, set when you press Stop. Empty means still counting.
import { state, put, del, settings, setSetting, subscribe, sync, now as clock, upToDate, onlyIf } from './store.js';
import { uuid, fmtTimer } from './util.js';
import { chime, notify } from './alerts.js';
import { MAX_EXTRA_HOURS } from './config.js';

export const timer = () => { const r = state.timer[0]; return (r && r.data) || null; };
const set = (data) => put('timer', { id: state.user.id, data });

export const elapsed = (d, now = clock()) => {
  const e = d.acc + (d.since ? Math.max(0, now - d.since) / 1000 : 0);
  return d.plan ? Math.min(d.plan, e) : e;
};

// Once time is up the clock keeps going. This is how far past it is, in seconds, or null when
// extra time isn't counting. It comes from when the timer ended, so it also works if the app was closed.
export function over(d, now = clock()) {
  if (!d || d.kind !== 'focus' || d.phase !== 'done' || d.extra != null) return null;
  const sec = Math.max(0, now - d.stop) / 1000;
  return sec < MAX_EXTRA_HOURS * 3600 ? sec : null;
}
// Extra time you haven't said yes or no to. Less than a minute isn't worth asking about.
export const unanswered = (d) => { const x = over(d), sec = x === null ? (d && d.extra) || 0 : x; return sec >= 60 ? sec : 0; };
// True when starting another timer would lose something.
export const busy = (d) => !!d && d.kind === 'focus' && (d.phase !== 'done' || unanswered(d) > 0);

// A journey can have its own focus length. Without one it uses the length in Settings.
// They're kept with your settings as { journey id: minutes }.
export const ownLength = (jid) => (settings().lengths || {})[jid] || null;
export function setLength(jid, minutes) {
  if (ownLength(jid) === (minutes || null)) return;
  const lengths = { ...settings().lengths };
  if (minutes) lengths[jid] = minutes; else delete lengths[jid];
  setSetting({ lengths });
}
export const focusLength = (jid) => ownLength(jid) || settings().focus;

export function startFocus(journey_id, extra = {}) {
  const old = timer(), now = clock();
  set({ kind: 'focus', phase: 'run', sid: uuid(), journey_id, sub: null, task: null, plan: settings().noLimit && !ownLength(journey_id) ? 0 : focusLength(journey_id) * 60, acc: 0, since: now, start: now, stop: null, count: old ? old.count || 0 : 0, saved: false, ...extra });
}
export function startBreak() {
  const d = timer(), s = settings(), now = clock(), long = isLong(d);
  set({ kind: 'break', phase: 'run', long, plan: (long ? s.longRest : s.rest) * 60, acc: 0, since: now, start: now, stop: null, count: d.count, last: { journey_id: d.journey_id, sub: d.sub, task: d.task } });
}
export const isLong = (d) => d.count > 0 && d.count % settings().longEvery === 0;

export function pause() { const d = timer(); if (d && d.phase === 'run') set({ ...d, phase: 'pause', acc: elapsed(d), since: null }); }
export function resume() { const d = timer(); if (d) set({ ...d, phase: 'run', since: clock() }); }
export function end() { const d = timer(); if (d) set({ ...d, phase: 'review', acc: elapsed(d), since: null, stop: clock() }); }
export const clear = () => set(null);
// While extra time counts the session is already saved, so a new pick goes on it too.
export const choose = (patch) => { const d = timer(); if (!d) return; const next = { ...d, ...patch }; if (d.phase === 'done' && state.sessions.some((s) => s.id === d.sid)) saveSession(next); set(next); };

function saveSession(d) {
  const old = state.sessions.find((s) => s.id === d.sid);
  const seconds = Math.min(86400, Math.round(d.acc));
  const stop = Math.max(d.stop, d.start + seconds * 1000);
  // Something deleted while the timer ran can't be tagged anymore. The time still counts.
  const has = (t, id) => (id && (!state.loaded || state[t].some((r) => r.id === id)) ? id : null);
  put('sessions', { id: d.sid, journey_id: d.journey_id, sub_journey_id: has('sub_journeys', d.sub), task_id: has('tasks', d.task), started_at: new Date(d.start).toISOString(), ended_at: new Date(stop).toISOString(), seconds, note: old ? old.note : d.note || '', created_at: old ? old.created_at : new Date().toISOString() });
}

let asking = null, asked = null;
// Called once a second. When time runs out the session is saved right then,
// so it is safe even if you never answer the "still working?" screen.
export function check() {
  const d = timer();
  if (!d || d.phase !== 'run') return;
  if (d.kind === 'focus' && !state.journeys.some((j) => j.id === d.journey_id)) { if (state.loaded) clear(); return; }
  if (!d.plan || elapsed(d) < d.plan) return;
  const stop = d.since + (d.plan - d.acc) * 1000;
  // If this device was asleep, ask the database first. You may have ended this on another one.
  // With no answer in 4 seconds it goes ahead, and store.js checks again before sending.
  if (asked !== d && (!upToDate() || clock() - stop > 3000)) {
    if (asking !== d) { asking = d; Promise.race([sync(), new Promise((r) => setTimeout(r, 4000))]).then(() => { asked = d; if (asking === d) asking = null; tick(); }); }
    return;
  }
  const next = { ...d, phase: 'done', acc: d.plan, since: null, stop, saved: true, count: d.kind === 'focus' ? (d.count || 0) + 1 : d.count };
  onlyIf(d, () => { if (d.kind === 'focus') saveSession(next); set(next); });
}

// Rings once each time a timer runs out, on every device that has the app open.
// It looks at the result instead of who finished it, because another device can get there first.
let rang = null;
function ring() {
  const d = timer();
  if (!d || d.phase !== 'done') return;
  const which = d.kind === 'focus' ? d.sid + d.count : 'break' + d.start;
  if (rang === which) return;
  rang = which;
  if (Math.abs(clock() - d.stop) > 60000) return;
  if (settings().sound) chime();
  if (localStorage.getItem('hourglass-push') !== 'on' || (settings().notify || {}).timer === false) return;
  const j = state.journeys.find((x) => x.id === d.journey_id);
  notify(d.kind === 'focus' ? "Time's up" : "Break's over", d.kind === 'focus' ? (j ? j.name : 'Session') + ' saved. Still working?' : 'Ready for the next one?');
}

// ---- answers to "time's up"
export function keepGoing() {
  const d = timer();
  const left = d.phase === 'review' && d.plan && d.acc < d.plan;
  set({ ...d, phase: 'run', since: clock(), stop: null, extra: null, plan: !d.plan ? 0 : left ? d.plan : Math.round(d.acc) + focusLength(d.journey_id) * 60 });
}
// Stop ends the extra time. It only goes on the session after you say how much of it to count.
export function stopExtra() { const d = timer(), sec = over(d); if (sec !== null) set({ ...d, extra: sec >= 60 ? Math.floor(sec) : 0 }); }
export function countExtra(minutes) {
  const d = timer(); if (!d || !d.extra) return;
  const sec = minutes >= Math.floor(d.extra / 60) ? d.extra : minutes * 60;
  if (sec > 0) addTime(sec); else set({ ...d, extra: 0 });
}
// The end never goes past right now. If it would, the start moves earlier instead.
function addTime(sec) {
  const d = timer(), acc = d.acc + sec, stop = Math.min(clock(), d.stop + sec * 1000);
  const next = { ...d, extra: 0, acc, plan: d.plan ? Math.max(d.plan, acc) : 0, stop, start: Math.min(d.start, stop - acc * 1000) };
  saveSession(next); set(next);
}
// The note on the end screen. It goes on the session once that's saved, and waits with the timer until then.
export const noteOf = (d) => { const s = state.sessions.find((x) => x.id === d.sid); return (s ? s.note : d.note) || ''; };
export function setNote(sid, note) {
  if (state.sessions.some((s) => s.id === sid)) { if (noteOf({ sid }) !== note) put('sessions', { id: sid, note }); return; }
  const d = timer();
  if (d && d.sid === sid && (d.note || '') !== note) set({ ...d, note });
}
export function save() { const d = timer(); saveSession(d); clear(); }
export function throwOut() { const d = timer(); if (state.sessions.some((s) => s.id === d.sid)) del('sessions', d.sid); clear(); }

// ---- the clock. It wakes up right when the shown second changes, and only while a
// timer is running or extra time is counting. With no timer the app does nothing at all.
const watchers = new Set();
export const onTick = (f) => { watchers.add(f); return () => watchers.delete(f); };
let next = null;
function title() {
  const d = timer(), j = d && state.journeys.find((x) => x.id === d.journey_id), x = over(d);
  const t = !d ? 'Hourglass' : x !== null ? '+' + fmtTimer(x) + ' ' + (j ? j.name : '') : d.phase === 'done' ? "Time's up" : fmtTimer(d.plan ? Math.ceil(d.plan - elapsed(d)) : elapsed(d)) + ' ' + (d.kind === 'break' ? 'Break' : j ? j.name : '');
  if (document.title !== t) document.title = t;
}
let working = false;
export function tick() {
  if (working) return; // saving a finished session calls back into here
  working = true;
  clearTimeout(next); next = null;
  if (state.user) { check(); ring(); }
  title();
  watchers.forEach((f) => f());
  const d = timer(), sec = d && d.phase === 'run' ? elapsed(d) : over(d);
  if (sec !== null) next = setTimeout(tick, 1000 - ((sec * 1000) % 1000) + 5);
  working = false;
}
let last = null;
subscribe(() => { const d = timer(); if (d !== last) { last = d; tick(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
