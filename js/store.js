// All of your data goes through this file.
// Changes show up on screen right away, get saved on the device, then get sent to
// Supabase. With no internet they wait in "outbox" and go out later, in order.
import { SUPABASE_URL, SUPABASE_KEY, DEFAULTS } from './config.js';

const TABLES = ['journeys', 'sub_journeys', 'tasks', 'sessions', 'timer', 'settings'];
const empty = () => Object.fromEntries(TABLES.map((t) => [t, []]));

export const state = { user: null, ready: false, loaded: false, online: navigator.onLine, problem: null, toast: null, ...empty() };
let outbox = [];
let cursor = null;  // the last time we checked in with the database
let touched = null; // rows changed while a download is running
let flushing = null, pulling = null, retry = null, channel = null;

// The Supabase library is big, so it waits until your data is on the screen.
let loadLibrary;
const client = new Promise((res, rej) => {
  loadLibrary = () => {
    const tag = document.createElement('script');
    tag.src = 'vendor/supabase.js';
    tag.onload = () => res(window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } }));
    tag.onerror = () => rej(new Error('Failed to fetch the Supabase library'));
    document.head.append(tag);
  };
});
client.catch(() => {});

export const api = () => client;

// ---- the right time. If this device's clock is off by more than a couple of seconds, the
// timer goes by the database's clock instead, so a session is the same length on every device.
let skew = 0;
export const now = () => Date.now() + skew;
// False from the moment the app opens or comes back on screen until it has heard from the
// database. Until then another device may have changed things this one doesn't know about.
let fresh = false;
export const upToDate = () => fresh;
document.addEventListener('visibilitychange', () => { if (!document.hidden) fresh = false; });

// ---- telling the screen to redraw
const listeners = new Set();
export const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };
const changed = () => [...listeners].forEach((f) => f());
export const redraw = changed;
export function toast(text) {
  state.toast = text; changed();
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { state.toast = null; changed(); }, 4500);
}

// ---- a save file on the device (IndexedDB), one entry per table
const openFile = () => {
  const p = new Promise((res, rej) => {
    const r = indexedDB.open('hourglass', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { r.result.onclose = () => { if (db === p) db = null; }; res(r.result); };
    r.onerror = () => rej(r.error);
  });
  p.catch(() => {});
  return p;
};
let db = openFile();
// Phones can cut the app off from its save file while it's in the background. When something
// fails, this opens the file again and gives it one more try.
const kv = async (mode, f, again = true) => {
  const mine = (db = db || openFile());
  try {
    const tx = (await mine).transaction('kv', mode), out = f(tx.objectStore('kv'));
    return await new Promise((res, rej) => { tx.oncomplete = () => res(out); tx.onerror = tx.onabort = () => rej(tx.error); });
  } catch (error) {
    if (!again) throw error;
    if (db === mine) { mine.then((d) => d.close()).catch(() => {}); db = null; }
    return kv(mode, f, false);
  }
};
// Sessions are saved in one piece per month. Finishing a session rewrites that month
// and leaves the rest of your history alone.
const months = (id) => IDBKeyRange.bound(id + '/sessions/', id + '/sessions/\uffff');
const loadLocal = async (id) => {
  const names = [...TABLES, 'meta', 'outbox'];
  const [got, keys, parts] = await kv('readonly', (s) => [names.map((k) => s.get(id + '/' + k)), s.getAllKeys(months(id)), s.getAll(months(id))]);
  const out = Object.fromEntries(names.map((k, i) => [k, got[i].result]));
  if (keys.result.length) { out.pieces = new Map(keys.result.map((k, i) => [k.split('/')[2], parts.result[i]])); out.sessions = parts.result.flat(); }
  return out;
};
// Unsent changes are written immediately. The tables can wait for a quiet moment,
// because anything missing from them gets rebuilt from the outbox.
const saveOutbox = () => {
  const id = state.user.id, mine = () => state.user && state.user.id === id;
  kv('readwrite', (s) => { if (mine()) s.put(outbox, id + '/outbox'); }).catch((e) => {
    console.error("Couldn't save on this device", e);
    if (mine() && outbox.length && !state.online) toast("This device couldn't save that. Keep the app open until you're back online.");
  });
};
let onDisk = {}, pieces = new Map(), saving = null;
function saveTables() {
  clearTimeout(saving); saving = null;
  if (!state.user) return;
  const id = state.user.id, dirty = TABLES.filter((t) => onDisk[t] !== state[t]), whole = dirty.filter((t) => t !== 'sessions'), changes = [];
  if (dirty.includes('sessions')) {
    const now = new Map();
    for (const r of state.sessions) { const m = r.started_at.slice(0, 7); if (now.has(m)) now.get(m).push(r); else now.set(m, [r]); }
    for (const [m, rows] of now) { const was = pieces.get(m); if (was && was.length === rows.length && rows.every((r, i) => r === was[i])) now.set(m, was); else changes.push([m, rows]); }
    for (const m of pieces.keys()) if (!now.has(m)) changes.push([m, null]);
    pieces = now;
  }
  const meta = { cursor, loaded: state.loaded }, rows = whole.map((t) => state[t]); // picked now, since logging out empties them
  kv('readwrite', (s) => {
    whole.forEach((t, i) => s.put(rows[i], id + '/' + t));
    changes.forEach(([m, rows]) => (rows ? s.put(rows, id + '/sessions/' + m) : s.delete(id + '/sessions/' + m)));
    if (changes.length) s.delete(id + '/sessions'); // where an older version kept them
    s.put(meta, id + '/meta');
  }).catch(() => { // still not saved, so include these next time
    if (!state.user || state.user.id !== id) return;
    dirty.forEach((t) => { delete onDisk[t]; });
    changes.forEach(([m]) => pieces.set(m, []));
  });
  dirty.forEach((t) => { onDisk[t] = state[t]; });
}
const saveSoon = () => { if (!saving) saving = setTimeout(saveTables, 400); };

// ---- changing data
// True when two copies of a row mean the same thing. The database writes times a bit
// differently than the browser does, so times are compared as times.
const same = (a, b) => Object.keys(b).every((k) => k === 'updated_at' || a[k] === b[k]
  || (k.endsWith('_at') && a[k] && b[k] && Date.parse(a[k]) === Date.parse(b[k]))
  || (typeof b[k] === 'object' && b[k] && a[k] && sorted(a[k]) === sorted(b[k])));
const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k] && typeof o[k] === 'object' ? sorted(o[k]) : o[k]]));

// Both return true only if something really changed, so nothing redraws for no reason.
function applyPut(t, row) {
  const i = state[t].findIndex((r) => r.id === row.id);
  if (i >= 0 && same(state[t][i], row)) return false;
  const next = state[t].slice();
  if (i < 0) next.push(row); else next[i] = { ...next[i], ...row };
  state[t] = next;
  return true;
}
function applyDel(t, id) {
  if (!state[t].some((r) => r.id === id)) return false;
  state[t] = state[t].filter((r) => r.id !== id);
  // copy what the database does to rows that pointed at this one
  const clear = (table, col) => { if (state[table].some((r) => r[col] === id)) state[table] = state[table].map((r) => (r[col] === id ? { ...r, [col]: null } : r)); };
  if (t === 'journeys') {
    state.sub_journeys = state.sub_journeys.filter((r) => r.journey_id !== id);
    state.sessions = state.sessions.filter((r) => r.journey_id !== id);
    clear('tasks', 'journey_id');
  }
  if (t === 'sub_journeys') clear('sessions', 'sub_journey_id');
  if (t === 'tasks') clear('sessions', 'task_id');
  return true;
}
const idOf = (e) => (e.row ? e.row.id : e.id);
const apply = (e) => (e.op === 'put' ? applyPut(e.t, e.row) : applyDel(e.t, e.id));
const send = (e) => {
  apply(e); if (guard) e.guard = guard; outbox.push(e);
  if (touched) touched.add(e.t + idOf(e));
  saveOutbox(); saveSoon(); changed(); flush();
};
export function put(t, row) {
  const old = state[t].find((r) => r.id === row.id), next = { ...old, ...row, user_id: state.user.id };
  delete next.updated_at; // the database sets this one
  send({ t, op: 'put', row: next });
}
export const del = (t, id) => send({ t, op: 'del', id });

// ---- when a timer runs out by itself
// Another device may have ended, paused or replaced that timer while this one was asleep or
// offline. So these changes remember the timer they came from, and only go to the database if
// it still has that exact timer running. If not, the other device wins.
let guard = null;
export function onlyIf(d, f) { guard = d; try { f(); } finally { guard = null; } }
const SAME = ['kind', 'phase', 'sid', 'journey_id', 'sub', 'task', 'note', 'plan', 'acc', 'since', 'start'];
const sameTimer = (a, b) => !!a && SAME.every((k) => (a[k] || null) === (b[k] || null));
// Gives true to go ahead, or takes back what this device did and gives false.
async function stillRunning(sb, e, who) {
  const d = e.guard, uid = state.user.id, one = await sb.from('timer').select('*').eq('id', uid).retry(false);
  if (one.error) throw one.error;
  if (sameTimer((one.data[0] || {}).data, d)) return true;
  const saved = d.sid ? await sb.from('sessions').select('*').eq('id', d.sid).retry(false) : { data: [] };
  if (saved.error) throw saved.error;
  if (!state.user || state.user.id !== who) return false;
  // Later changes to that same timer or session go too, up to where a different timer was started here.
  let on = true, note = '', moved = false;
  outbox = outbox.filter((x) => {
    if (x.t === 'sessions' && d.sid && idOf(x) === d.sid) { if (x.row) note = x.row.note || ''; return false; }
    if (x.t !== 'timer') return true;
    const its = x.row.data;
    if (on && its && (its.sid !== d.sid || its.start !== d.start && !d.sid)) { on = false; moved = true; }
    return !on;
  });
  const theirs = saved.data[0];
  if (theirs) applyPut('sessions', theirs); else if (d.sid) applyDel('sessions', d.sid);
  if (!moved) applyPut('timer', one.data[0] || { id: uid, user_id: uid, data: null });
  saveOutbox(); saveSoon(); changed();
  if (theirs && note && !theirs.note) put('sessions', { id: d.sid, note }); // keep words typed here
  return false;
}

// If a change points at something that was deleted, the database refuses all of it.
// This lets go of the deleted thing so the rest still gets saved.
const LINKS = { sessions: { tasks: 'task_id', sub_journeys: 'sub_journey_id' }, tasks: { journeys: 'journey_id' } };
function unlink(e, error) {
  if (error.code !== '23503' || !e.row) return false;
  const gone = (/table "(\w+)"/.exec(error.details || '') || [])[1], col = (LINKS[e.t] || {})[gone];
  if (!col || !e.row[col]) return false;
  const id = e.row[col];
  for (const x of outbox) if (x.t === e.t && x.row && x.row[col] === id) x.row = { ...x.row, [col]: null };
  if (state[e.t].some((r) => r[col] === id)) state[e.t] = state[e.t].map((r) => (r[col] === id ? { ...r, [col]: null } : r));
  saveOutbox(); saveSoon(); changed();
  return true;
}

// ---- sending changes to Supabase
const notSetUp = (e) => ['PGRST202', 'PGRST205', '42P01', '42883'].includes(e.code) || /permission denied for (table|function)|Could not find the (table|function)/i.test(e.message || '');
const rejected = (e) => /^(22|23)/.test(e.code || '') || /row-level security/i.test(e.message || '');
export function flush() {
  if (flushing) return flushing;
  if (!outbox.length) return Promise.resolve(true);
  flushing = (async () => {
    while (outbox.length && state.user) {
      const e = outbox[0], who = state.user.id;
      let error;
      try {
        const sb = await client;
        if (e.guard && !(await stillRunning(sb, e, who))) { if (!state.user || state.user.id !== who) return false; good(); continue; }
        ({ error } = e.op === 'put' ? await sb.from(e.t).upsert(e.row) : await sb.from(e.t).delete().eq('id', e.id));
      } catch (x) { error = x; }
      if (!state.user || state.user.id !== who) return false;
      if (error && unlink(e, error)) continue;
      if (error && !rejected(error)) { fail(error); return false; }
      if (error) { console.error('Supabase turned down a change', e, error); toast("One change couldn't be saved. " + error.message); cursor = null; }
      outbox.shift(); saveOutbox(); good();
    }
    return true;
  })().finally(() => { flushing = null; });
  return flushing;
}
function good() { if (!state.online || state.problem) { state.online = true; state.problem = null; changed(); } }
function fail(error) {
  const problem = notSetUp(error) ? 'setup' : null;
  if (state.online || state.problem !== problem) { state.online = !!problem; state.problem = problem; changed(); }
  clearTimeout(retry);
  retry = setTimeout(sync, 15000);
}
export const waiting = () => outbox.length;

// ---- catching up with the database
// Asks one question: "what changed since last time?" The answer is usually tiny.
// It also gets row counts back. If those don't match, something was deleted on another
// device while this one was closed, so it downloads a fresh copy.
async function pull(since) {
  const from = since ? new Date(Date.parse(since) - 120000).toISOString() : null; // a little overlap so nothing slips through
  const sb = await client, t0 = Date.now();
  const { data, error } = await sb.rpc('changes', { since: from });
  if (error) throw error;
  const t1 = Date.now(), off = Date.parse(data.now) - (t0 + t1) / 2;
  skew = Math.abs(off) > 2000 + (t1 - t0) / 2 ? Math.round(off) : 0; // the second part is how wrong a slow answer could make this
  return data;
}
export function sync() {
  if (!state.user) return Promise.resolve();
  if (pulling) return pulling;
  const who = state.user.id;
  clearTimeout(retry);
  pulling = (async () => {
    await flush();
    touched = new Set();
    try {
      for (let full = !cursor; ; full = true) {
        const got = await pull(full ? null : cursor);
        if (!state.user || state.user.id !== who) return;
        const waitingIds = new Set(outbox.map((e) => e.t + idOf(e))), mine = (t, id) => touched.has(t + id) || waitingIds.has(t + id);
        let news = false, off = false;
        for (const t of TABLES) {
          const { rows, count } = got[t];
          if (full) {
            const here = new Map(state[t].map((r) => [r.id, r]));
            const next = rows.filter((r) => !mine(t, r.id)).map((r) => { const old = here.get(r.id); return old && same(old, r) ? old : r; }).concat(state[t].filter((r) => mine(t, r.id)));
            if (next.length !== state[t].length || next.some((r) => here.get(r.id) !== r)) { state[t] = next; news = true; }
          } else {
            for (const r of rows) if (!mine(t, r.id) && applyPut(t, r)) news = true;
            if (count !== state[t].length) off = true;
          }
        }
        cursor = got.now;
        if (!full && off && !outbox.length && !touched.size) continue;
        if (!state.loaded) { state.loaded = true; news = true; }
        fresh = true; good(); saveSoon(); if (news) changed();
        return;
      }
    } catch (error) { fail(error); }
  })().finally(() => { pulling = null; touched = null; if (state.online && !state.problem) flush(); }); // we're connected, so send anything still waiting
  return pulling;
}

// ---- hearing about changes from your other devices as they happen
async function listen() {
  const sb = await client;
  if (channel) sb.removeChannel(channel);
  channel = sb.channel('mine').on('postgres_changes', { event: '*', schema: 'public' }, (p) => {
    const t = p.table, id = (p.new && p.new.id) || (p.old && p.old.id);
    if (!TABLES.includes(t) || !id) return;
    if (outbox.some((e) => e.t === t && idOf(e) === id)) return;
    if (touched) touched.add(t + id);
    if (p.eventType === 'DELETE' ? applyDel(t, id) : applyPut(t, p.new)) { saveSoon(); changed(); }
  }).subscribe();
}

// ---- logging in and out
const REMEMBER = 'hourglass-user'; // just the id and email, so the app can open before Supabase answers
// The login check and Supabase's own login message can both land here at the same moment.
// The second one waits for the first instead of loading again over the top of it.
let entering = null;
function setUser(user) {
  const id = user ? user.id : null;
  if (entering && entering.id === id) return entering.done;
  if (!entering && state.ready && (state.user ? state.user.id : null) === id) return Promise.resolve();
  const mine = { id };
  entering = mine;
  mine.done = enter(user, () => entering === mine).finally(() => { if (entering === mine) entering = null; });
  return mine.done;
}
async function enter(user, current) {
  if (state.user) saveTables();
  state.user = user && { id: user.id, email: user.email };
  Object.assign(state, empty(), { loaded: false, problem: null }); outbox = []; cursor = null; onDisk = {}; pieces = new Map();
  if (user) {
    localStorage.setItem(REMEMBER, JSON.stringify(state.user));
    try {
      const saved = await loadLocal(user.id);
      if (!current()) return; // someone else logged in, or you logged out, while this was loading
      for (const t of TABLES) if (saved[t]) state[t] = onDisk[t] = saved[t];
      if (saved.pieces) pieces = saved.pieces; else if (saved.sessions) { delete onDisk.sessions; saveSoon(); } // move over from an older version
      if (saved.meta) { cursor = saved.meta.cursor; state.loaded = saved.meta.loaded; }
      outbox = saved.outbox || []; outbox.forEach(apply);
    } catch { /* no saved copy, download instead */ }
  } else localStorage.removeItem(REMEMBER);
  state.ready = true; changed();
}
export async function start() {
  addEventListener('online', sync);
  addEventListener('offline', () => { state.online = false; changed(); });
  addEventListener('pagehide', saveTables);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveTables(); else sync(); });
  let known = null;
  try { known = JSON.parse(localStorage.getItem(REMEMBER)); } catch { /* ignore */ }
  if (known) await setUser(known); // show your data first, check the login second
  if (known) await new Promise((r) => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 300); });
  loadLibrary();
  let sb;
  try { sb = await client; } catch { state.online = false; if (!known) await setUser(null); changed(); return; }
  sb.auth.onAuthStateChange((event, session) => {
    // Supabase asks that nothing slow runs inside this callback, so step out of it first.
    if (event === 'INITIAL_SESSION') return;
    setTimeout(async () => { if (session) { const fresh = !state.user; await setUser(session.user); if (fresh) { sync(); listen(); } } else if (event === 'SIGNED_OUT') { if (channel) { sb.removeChannel(channel); channel = null; } setUser(null); } }, 0);
  });
  let session = null, error = null;
  try { ({ data: { session }, error } = await sb.auth.getSession()); } catch (x) { error = x; }
  // No internet is not the same as being logged out, so only a clear "no" sends you to the login page.
  if (!session && !error) { await setUser(null); return; }
  if (session) await setUser(session.user);
  if (state.user) { sync(); listen(); } else await setUser(null);
}
export const signIn = async (email, password) => (await client).auth.signInWithPassword({ email, password });
export async function signOut(before) {
  const id = state.user.id;
  await flush();
  if (outbox.length) { toast("You have changes that haven't been sent yet. Get online first, then sign out."); return; }
  if (before) await before();
  await (await client).auth.signOut({ scope: 'local' });
  await setUser(null);
  kv('readwrite', (s) => { [...TABLES, 'meta', 'outbox'].forEach((k) => s.delete(id + '/' + k)); s.delete(months(id)); }).catch(() => {});
}

// ---- settings
export const settings = () => ({ ...DEFAULTS, ...((state.settings[0] || {}).data || {}) });
export const setSetting = (patch) => put('settings', { id: state.user.id, data: { ...settings(), ...patch } });
