// The main screens: Today, Habits, a single day, To do and Analytics.
import { html, useState, useEffect, useRef, useMemo } from '../vendor/preact.js';
import { state, put, del, waiting } from './store.js';
import { timer, startFocus, busy, follow, unanswered } from './timer.js';
import { useWidth, useDesk, Icon, Flame, Round, Back, Sheet, Confirm, StartRing, colorOf, ink, go, swap, smooth, parse } from './ui.js';
import { buckets, LineChart, BarChart } from './chart.js';
import { COLORS } from './config.js';
import { uuid, today, monday, addDays, dayKey, fromKey, daySeconds, weekSeconds, totals, split, dayRows, streak, heatLevel, level, dayOf, fmtLen, fmtBig, fmtClock, fmtDate, fmtHours, pad, pace, dueLine, hhmm, clockOf, typedTimes, offsetAt } from './util.js';

export const journeys = () => [...state.journeys].sort((a, b) => a.position - b.position || (a.created_at < b.created_at ? -1 : 1));
const jOf = (id) => state.journeys.find((j) => j.id === id);
const openTasks = () => state.tasks.filter((t) => !t.done_at).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
const toggleTask = (t) => put('tasks', { id: t.id, done_at: t.done_at ? null : new Date().toISOString() });

// ---------------------------------------------------------------- Today
export function JourneyCard({ j }) {
  const [ask, setAsk] = useState(false);
  const done = weekSeconds(state.sessions, j.id), goal = j.weekly_minutes * 60, d = timer();
  const live = d && d.kind === 'focus' && d.journey_id === j.id;
  const start = () => {
    if (live) return go('/timer');
    if (busy(d)) return setAsk(true);
    startFocus(j.id); go('/timer');
  };
  const other = d && jOf(d.journey_id), due = dueLine(pace(state, j));
  return html`<div class="card journey"><button type="button" class="open" onClick=${() => go('/journey/' + j.id)} aria-label=${'Open ' + j.name}><span class="tile" style=${{ color: ink(j) }}><${Icon} n=${j.icon} s=${24} /></span><span style="min-width:0"><span class="name">${j.name}</span><span class="mute" style="font-size:14px">${goal ? fmtLen(done) + ' of ' + fmtHours(j.weekly_minutes) : fmtLen(done) + ' this week'}</span>${due && html`<span class="mute small" style="display:block">${due}</span>`}</span></button>
    <${StartRing} part=${goal ? done / goal : 0} color=${ink(j)} live=${live} label=${(live ? 'Go to the running timer for ' : 'Start ') + j.name} onClick=${start} />
    ${ask && html`<${Sheet} title="A timer is already going" onClose=${() => setAsk(false)}><p>${other ? other.name : 'Another journey'} has a session that isn't finished. Finish it first, then start ${j.name}.</p><div class="two"><button type="button" class="btn quiet" onClick=${() => setAsk(false)}>Not now</button><button type="button" class="btn" onClick=${() => go('/timer')}>Go to timer</button></div></${Sheet}>`}</div>`;
}

const starter = () => [['Literature CLEP', 'book', 'blue'], ['Homelab building', 'server', 'orange']].forEach(([name, icon, color], i) => put('journeys', { id: uuid(), name, icon, color, weekly_minutes: 180, target_minutes: null, position: i, created_at: new Date().toISOString() }));

export function Notices() {
  if (state.problem === 'setup') return html`<div class="note">The database isn't set up yet. Open the SQL Editor in Supabase, paste in setup.sql and press Run. Then reload this page.</div>`;
  if (!state.online) return html`<div class="note">You're offline. ${waiting() ? 'Your changes are saved here and will sync when you reconnect.' : 'You can keep using the app.'}</div>`;
  return null;
}

export function Today() {
  const desk = useDesk(), list = journeys(), n = streak(state.sessions), did = daySeconds(state.sessions, dayKey(new Date())) > 0, tasks = openTasks();
  const week = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday(today()), i)).filter((d) => d <= today()).map((d) => daySeconds(state.sessions, dayKey(d)));
  const total = week.reduce((a, b) => a + b, 0), top = Math.max(1, ...week), pts = week.map((v, i) => [6 + i * 21, 38 - (v / top) * 28]);
  const line = !n ? 'Do one session to start it' : did ? "You're good for today" : 'One session today makes it ' + (n + 1);
  return html`<div class="page home"><div class="col-gap" style="gap:18px;min-width:0">
    <${Notices} />
    <div class="row"><button type="button" class="card streak" onClick=${() => go('/habits')}><span style="color:var(--flame)"><${Flame} s=${32} /></span><span><b>${n} day streak</b><span class="mute" style="font-size:14px">${line}</span></span></button><button type="button" class="card square" aria-label="Settings" onClick=${() => go('/settings')}><${Icon} n="gear" s=${26} /></button></div>
    <div class="row"><h1>Journeys</h1><${Round} n="plus" label="Add a journey" onClick=${() => go('/journey/new')} /></div>
    ${list.length ? html`<div class="grid-j" style="margin-top:-4px">${list.map((j) => html`<${JourneyCard} key=${j.id} j=${j} />`)}</div>`
      : state.loaded ? html`<div class="card pad col-gap"><h2>Add your first journey</h2><p class="mute">A journey is anything you want to put hours into. Each one gets its own timer button.</p><button type="button" class="btn" onClick=${() => go('/journey/new')}>Make a journey</button><button type="button" class="btn quiet" onClick=${starter}>Use Literature CLEP and Homelab building</button></div>`
      : html`<div class="card pad mute">${state.online && !state.problem ? 'Loading your journeys...' : 'Your journeys will show up once the app can reach the database.'}</div>`}
    ${list.length > 0 && !desk && html`<div class="two phone"><button type="button" class="card widget" onClick=${() => go('/analytics')}><span class="mute" style="font-size:14px">This week</span><b>${fmtLen(total)}</b><svg viewBox="0 0 140 44" width="100%" height="36" aria-hidden="true">${pts.length > 1 && html`<path d=${smooth(pts)} fill="none" stroke="#9CC2FF" stroke-width="3" stroke-linecap="round"/>`}<circle cx=${pts[pts.length - 1][0]} cy=${pts[pts.length - 1][1]} r="4.5" fill="#9CC2FF"/></svg></button>
      <button type="button" class="card widget" onClick=${() => go('/todo')}><span class="mute" style="font-size:14px">To do</span><b>${tasks.length ? tasks.length + ' left' : 'All done'}</b><span style="font-size:14px;line-height:18px;color:var(--soft);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${tasks.length ? 'Next up, ' + tasks[0].title : 'Nothing on the list'}</span></button></div>`}
    ${list.length > 0 && desk && html`<div class="card pad desk"><div class="row" style="margin-bottom:6px"><h2 style="font-size:18px">This week</h2><b style="font:800 18px/24px var(--head);color:var(--accent)">${fmtLen(total)}</b></div><${LineChart} b=${buckets(state.sessions, 'Week', 0)} color="#9CC2FF" height=${190} id="home" /></div>
    <div class="card pad desk"><div class="row"><h2 style="font-size:18px">To do</h2><${Round} n="plus" label="Add a task" onClick=${() => go('/task/new')} /></div>${tasks.length ? html`<div class="tasks2">${tasks.slice(0, 8).map((t) => html`<${Task} key=${t.id} t=${t} />`)}</div>` : html`<p class="mute">Nothing on the list.</p>`}</div>`}
  </div>${desk && html`<div class="aside">${list.map((j) => html`<${Habit} key=${j.id} j=${j} />`)}${list.length > 0 && html`<div style="align-self:flex-end"><${Legend} /></div>`}</div>`}</div>`;
}

// ---------------------------------------------------------------- Habits
const Legend = () => html`<div class="legend"><span style="margin-right:4px">Less</span>${COLORS.blue.heat.map((c) => html`<i style=${{ background: c }} />`)}<span style="margin-left:4px">More time</span></div>`;

// The days in a grid are the same for every journey, so they are worked out once.
let calendar = { key: '' };
function days(weeks) {
  const now = today(), key = weeks + dayKey(now);
  if (calendar.key === key) return calendar;
  const start = addDays(monday(now), -7 * (weeks - 1)), list = [], months = [];
  for (let d = start; d <= now; d = addDays(d, 1)) list.push({ k: dayKey(d), t: fmtDate(d, { month: 'short', day: 'numeric' }) });
  let last = -1;
  for (let i = 0; i < weeks - 1; i++) { const m = addDays(start, i * 7); if (m.getMonth() !== last) { last = m.getMonth(); if (months.length && i - months[months.length - 1].i < 3) months.pop(); months.push({ i, t: fmtDate(m, { month: 'short' }) }); } }
  return (calendar = { key, list, months });
}
const openDay = (e) => { const k = e.target.dataset.d; if (k) go('/day/' + k); };
const arrows = (e) => {
  const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key]; if (!step) return;
  const all = [...e.currentTarget.children], to = all[all.indexOf(document.activeElement) + step];
  if (to) { e.preventDefault(); to.focus(); }
};
function Heat({ j }) {
  const [ref, w] = useWidth('heat'), weeks = Math.max(12, Math.min(53, Math.floor((w - 28) / 16.1))), cal = w ? days(weeks) : null;
  // Hundreds of squares get built as one piece of text, and only when a number in them changed.
  const secs = cal ? cal.list.map((d) => daySeconds(state.sessions, d.k, j.id)) : [];
  const squares = useMemo(() => ({ __html: secs.map((s, i) => `<button type="button" class="l${heatLevel(s)}" tabindex="${i === secs.length - 1 ? 0 : -1}" data-d="${cal.list[i].k}" title="${cal.list[i].t}, ${s ? fmtLen(s) : '0m'}"></button>`).join('') }), [cal, secs.join()]);
  const heat = colorOf(j).heat, vars = Object.fromEntries(heat.map((c, i) => ['--l' + i, c]));
  return html`<div class="heat" ref=${ref} style=${vars}>${cal && html`<div class="months">${cal.months.map((m) => html`<span style=${{ left: (m.i / weeks) * 100 + '%' }}>${m.t}</span>`)}</div>
    <div class="wrap"><div class="days"><span>Mon</span><span/><span>Wed</span><span/><span>Fri</span><span/><span/></div><div class="cells" onClick=${openDay} onKeyDown=${arrows} style=${{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }} dangerouslySetInnerHTML=${squares} /></div>`}</div>`;
}

export function Habit({ j }) {
  const n = streak(state.sessions, j.id), done = daySeconds(state.sessions, dayKey(new Date()), j.id) > 0;
  return html`<section class="card habit"><div class="row"><div style="display:flex;align-items:center;gap:10px;min-width:0"><span style=${{ color: ink(j) }}><${Icon} n=${j.icon} s=${24} /></span><div style="min-width:0"><h2 class="clip">${j.name}</h2><span class="mute small">${fmtLen(totals(state.sessions).journeys.get(j.id) || 0)} total, level ${level(state, j.id).n}</span></div></div>
    <div class="status"><span style=${{ color: ink(j), fontWeight: 600 }}><${Flame} />${n} ${n === 1 ? 'day' : 'days'}</span>${done ? html`<span style=${{ color: ink(j) }}><${Icon} n="check" s=${16} w=${2.6} />Done</span>` : html`<span class="mute">Not yet today</span>`}</div></div><${Heat} j=${j} /></section>`;
}

export function Habits() {
  const list = journeys();
  return html`<div class="page wide"><div class="row"><h1>Habits</h1><${Legend} /></div>
    ${list.map((j) => html`<${Habit} key=${j.id} j=${j} />`)}
    <button type="button" class="card row" style="min-height:68px;padding:10px 14px 10px 18px;text-align:left" onClick=${() => go('/day/' + dayKey(new Date()))}><span><b style="display:block;font:800 17px/22px var(--head)">Today</b><span class="mute" style="font-size:14px">${fmtLen(daySeconds(state.sessions, dayKey(new Date())))} so far</span></span><span class="mute"><${Icon} n="right" s=${20} w=${2.4} /></span></button>
    <p class="mute center" style="font-size:14px">${list.length ? 'Tap any square to see or edit that day' : 'Add a journey and its habit grid shows up here'}</p></div>`;
}

// ---------------------------------------------------------------- One day
const at = (key, t) => { const [h, m] = t.split(':').map(Number), d = fromKey(key); d.setHours(h, m, 0, 0); return d; };

function SessionRow({ s, day, open, setOpen, fresh }) {
  const [f, set] = useState(null), [ask, setAsk] = useState(false), box = useRef(null);
  useEffect(() => { set(open ? { a: hhmm(clockOf(s, s.started_at)), b: hhmm(clockOf(s, s.ended_at)), j: s.journey_id, note: s.note || '' } : null); if (open && box.current) box.current.scrollIntoView({ block: 'nearest' }); }, [open]);
  const j = jOf(f ? f.j : s.journey_id);
  let A = new Date(s.started_at), B = new Date(s.ended_at), sec = s.seconds, bad = '';
  const moved = f && (fresh || f.a !== hhmm(clockOf(s, A)) || f.b !== hhmm(clockOf(s, B)));
  if (moved) {
    if (!f.a || !f.b) bad = 'Fill in both times.';
    else {
      const pause = Math.max(0, (B - A) / 1000 - s.seconds);
      [A, B] = typedTimes(s, day, f.a, f.b);
      const len = (B - A) / 1000;
      sec = Math.round(len > pause ? len - pause : len);
      if (len === 0) bad = 'The start and end are the same time.';
      else if (len > 43200) bad = 'That would be over 12 hours. Check the times.';
      else if (B > Date.now() + 60000) bad = "That ends in the future.";
    }
  }
  const save = () => { if (bad) return; put('sessions', { ...s, journey_id: f.j, sub_journey_id: f.j === s.journey_id ? s.sub_journey_id : null, task_id: f.j === s.journey_id ? s.task_id : null, note: f.note.trim(), started_at: A.toISOString(), ended_at: B.toISOString(), seconds: sec, ...(fresh && { utc_offset: offsetAt(A) }) }); follow(s.id); setOpen(null); };
  const task = state.tasks.find((t) => t.id === s.task_id), sub = state.sub_journeys.find((x) => x.id === s.sub_journey_id);
  const d = timer(), counting = d && d.sid === s.id && unanswered(d) > 0;
  const more = [sub && sub.name, task && task.title, s.note].filter(Boolean).join(', ');
  return html`<div class="card" ref=${box} style=${open ? { borderColor: ink(j) } : {}}><button type="button" class="sess" aria-expanded=${open ? 'true' : 'false'} onClick=${() => setOpen(open ? null : s.id)}><span class="swatch" style=${{ background: ink(j) }} /><span style="flex:1;min-width:0"><span style="display:block;font-size:16px;line-height:22px;font-weight:500">${j ? j.name : ''}</span><span class="mute small" style="display:block">${fmtClock(clockOf(s, A))} to ${fmtClock(clockOf(s, B))}</span>${more && !open && html`<span class="mute small" style="display:block;overflow-wrap:anywhere">${more}</span>`}</span><b>${bad ? '...' : fmtLen(sec)}</b><span class="mute" style=${{ transform: open ? 'rotate(180deg)' : 'none' }}><${Icon} n="down" s=${18} w=${2.4} /></span></button>
    ${open && f && html`<div class="editor"><div class="two"><label class="field">Started<input type="time" value=${f.a} onInput=${(e) => set({ ...f, a: e.target.value })} /></label><label class="field">Ended<input type="time" value=${f.b} onInput=${(e) => set({ ...f, b: e.target.value })} /></label></div>
      <div class="two" role="group" aria-label="Journey">${journeys().map((x) => html`<button type="button" class="pick" key=${x.id} aria-pressed=${f.j === x.id ? 'true' : 'false'} style=${f.j === x.id ? { borderColor: ink(x) } : {}} onClick=${() => set({ ...f, j: x.id })}><${Icon} n=${x.icon} s=${18} />${x.name}</button>`)}</div>
      <label class="field">Note<textarea rows="2" maxlength="2000" placeholder="What did you get done?" value=${f.note} onInput=${(e) => set({ ...f, note: e.target.value })} /></label>
      ${bad && html`<span class="error" role="alert">${bad}</span>`}
      <div class="two"><button type="button" class="btn quiet" style="min-height:48px;color:var(--redtext)" onClick=${() => (fresh ? setOpen(null) : setAsk(true))}>${fresh ? 'Cancel' : 'Delete'}</button><button type="button" class="btn" style=${{ minHeight: '48px', background: ink(j) }} disabled=${!!bad} onClick=${save}>Save</button></div></div>`}
    ${ask && html`<${Confirm} title="Delete this session?" text=${fmtLen(s.seconds) + ' will come off your ' + (jOf(s.journey_id) || {}).name + " total." + (counting ? ' The extra time counting for it stops too.' : '') + " You can't undo this."} yes="Delete" onNo=${() => setAsk(false)} onYes=${() => { setAsk(false); setOpen(null); del('sessions', s.id); follow(s.id); }} />`}</div>`;
}

export function Day({ day }) {
  const { q } = parse(), [open, setOpen] = useState(q.get('s')), [fresh, setFresh] = useState(null);
  const d = fromKey(day), now = today();
  const rows = [...dayRows(state.sessions, day)].sort((a, b) => (a.started_at < b.started_at ? -1 : 1));
  const choose = (id) => { setOpen(id); if (!id) setFresh(null); };
  const move = (n) => swap('/day/' + dayKey(addDays(d, n)));
  const add = () => {
    const isNow = day === dayKey(new Date()), end = isNow ? new Date(Math.floor(Date.now() / 60000) * 60000) : at(day, '12:25');
    const begin = new Date(Math.max(+fromKey(day), end - 1500000)), id = uuid();
    setFresh({ id, journey_id: journeys()[0].id, sub_journey_id: null, task_id: null, started_at: begin.toISOString(), ended_at: end.toISOString(), seconds: (end - begin) / 1000, utc_offset: offsetAt(begin), note: '', created_at: new Date().toISOString() });
    setOpen(id);
  };
  const total = daySeconds(state.sessions, day);
  return html`<div class="page"><div class="row"><${Back} to="/habits">Back</${Back}><div style="display:flex;gap:8px"><${Round} n="left" label="Day before" onClick=${() => move(-1)} /><${Round} n="right" label="Day after" disabled=${d >= now} onClick=${() => move(1)} /></div></div>
    <div class="row" style="align-items:flex-end"><div><span class="mute">${fmtDate(d, { weekday: 'long' })}${+d === +now ? ', today' : ''}</span><h1>${fmtDate(d, { month: 'long', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })}</h1></div><div style="text-align:right;flex:none"><b style="display:block;font:800 26px/32px var(--head)">${fmtLen(total)}</b><span class="mute small">${total ? 'focused' : 'nothing logged'}</span></div></div>
    ${rows.map((s) => html`<${SessionRow} key=${s.id} s=${s} day=${day} open=${open === s.id} setOpen=${choose} />`)}
    ${fresh && !rows.some((r) => r.id === fresh.id) && html`<${SessionRow} key=${fresh.id} s=${fresh} day=${day} open=${open === fresh.id} setOpen=${choose} fresh />`}
    ${!fresh && journeys().length > 0 && html`<button type="button" class="dashed" onClick=${add}><${Icon} n="plus" s=${18} w=${2.4} />Add a session</button>`}</div>`;
}

// ---------------------------------------------------------------- To do
export function Task({ t }) {
  const done = !!t.done_at;
  return html`<div class=${'task' + (done ? ' done' : '')}><button type="button" class="tick" role="checkbox" aria-checked=${done ? 'true' : 'false'} aria-label=${t.title} onClick=${() => toggleTask(t)}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke="#85858E"/>${done && html`<path d="M7.5 12.5l3 3 6-6.5" stroke="#F1F1F3"/>`}</svg></button><button type="button" class="words" onClick=${() => go('/task/' + t.id)} aria-label=${'Edit ' + t.title}>${t.title}${t.note && html`<span class="mute small clip" style="display:block">${t.note}</span>`}</button></div>`;
}

export function Todo() {
  const [old, setOld] = useState(false), now = dayKey(new Date());
  const live = state.tasks.filter((t) => !t.done_at || dayKey(t.done_at) === now).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const past = state.tasks.filter((t) => t.done_at && dayKey(t.done_at) !== now).sort((a, b) => (a.done_at < b.done_at ? 1 : -1));
  const groups = [...journeys(), null].map((j) => ({ j, tasks: live.filter((t) => (j ? t.journey_id === j.id : !jOf(t.journey_id))) })).filter((g) => g.tasks.length);
  return html`<div class="page"><div class="row"><h1>To do</h1><${Round} n="plus" label="Add a task" onClick=${() => go('/task/new')} /></div>
    ${groups.map((g) => html`<section class="card" style="padding:14px 18px 6px" key=${g.j ? g.j.id : 'none'}><h2 style=${{ fontSize: '16px', lineHeight: '22px', color: ink(g.j) }}>${g.j ? g.j.name : 'No journey'}</h2>${g.tasks.map((t) => html`<${Task} key=${t.id} t=${t} />`)}</section>`)}
    ${!groups.length && html`<div class="card pad col-gap"><p class="mute">Nothing on the list. Add something you want to get done.</p><button type="button" class="btn" onClick=${() => go('/task/new')}>Add a task</button></div>`}
    ${past.length > 0 && html`<button type="button" class="backlink" style="align-self:center" aria-expanded=${old ? 'true' : 'false'} onClick=${() => setOld(!old)}>${old ? 'Hide' : 'Show'} ${past.length} finished</button>`}
    ${old && html`<section class="card" style="padding:6px 18px">${past.slice(0, 200).map((t) => html`<${Task} key=${t.id} t=${t} />`)}</section>`}</div>`;
}

// ---------------------------------------------------------------- Analytics
function JourneyMenu({ who, setWho }) {
  const [open, set] = useState(false), j = jOf(who);
  useEffect(() => { if (!open) return; const k = (e) => e.key === 'Escape' && set(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [open]);
  const opts = [{ id: null, name: 'All journeys', icon: 'all' }, ...journeys()];
  return html`<div class="menu"><button type="button" class="card" aria-haspopup="true" aria-expanded=${open ? 'true' : 'false'} onClick=${() => set(!open)}><span style=${{ color: j ? ink(j) : 'inherit' }}><${Icon} n=${j ? j.icon : 'all'} s=${18} /></span><span class="clip">${j ? j.name : 'All journeys'}</span><span class="mute" style=${{ transform: open ? 'rotate(180deg)' : 'none' }}><${Icon} n="down" s=${16} w=${2.6} /></span></button>
    ${open && html`<button type="button" class="cover" tabindex="-1" aria-label="Close menu" onClick=${() => set(false)} /><div class="drop">${opts.map((o) => { const on = (j ? j.id : null) === o.id; return html`<button type="button" key=${o.id || 'all'} class=${on ? 'on' : ''} aria-pressed=${on ? 'true' : 'false'} onClick=${() => { setWho(o.id); set(false); }}><span class="tile" style=${{ color: o.id ? ink(o) : 'inherit' }}><${Icon} n=${o.icon} s=${20} /></span><span>${o.name}</span>${on && html`<${Icon} n="check" s=${18} w=${2.8} />`}</button>`; })}</div>`}</div>`;
}

// Where the time in the chart went. All journeys lists each journey, and tapping one looks inside it.
function Bars({ title, map, all, color, name, open, rest }) {
  const rows = [...map].filter(([id]) => id).map(([id, sec]) => ({ id, sec, name: name(id) })).sort((a, b) => b.sec - a.sec), left = map.get(null);
  const [more, setMore] = useState(false);
  if (!rows.length) return null;
  if (left) rows.push({ id: null, sec: left, name: rest });
  const Row = ({ r }) => { const inside = html`<span class="row"><span style=${{ overflowWrap: 'anywhere', color: r.id ? 'inherit' : 'var(--mute)' }}>${r.name}</span><b>${fmtLen(r.sec)}</b></span><span class="track"><i style=${{ width: (r.sec / all) * 100 + '%', background: r.id ? color(r.id) : '#6E6E77' }} /></span>`; return open ? html`<button type="button" class="went" onClick=${() => open(r.id)}>${inside}</button>` : html`<div class="went">${inside}</div>`; };
  return html`<section class="card went-card"><h3>${title}</h3>${(more ? rows : rows.slice(0, 6)).map((r) => Row({ r }))}${rows.length > 6 && html`<button type="button" class="backlink" style="align-self:center" aria-expanded=${more ? 'true' : 'false'} onClick=${() => setMore(!more)}>${more ? 'Show less' : 'Show all ' + rows.length}</button>`}</section>`;
}
function Went({ b, j, setWho }) {
  const w = split(state.sessions, b.from, b.to, j && j.id);
  if (!w.all) return null;
  if (!j) return html`<h2>Where your time went</h2><${Bars} title="Journeys" map=${w.journeys} all=${w.all} color=${(id) => ink(jOf(id))} name=${(id) => (jOf(id) || {}).name} open=${setWho} />`;
  const tint = () => ink(j), find = (t, k) => (id) => (state[t].find((x) => x.id === id) || {})[k] || 'Deleted';
  const subs = w.subs.get(null) !== w.all, tasks = w.tasks.get(null) !== w.all;
  return html`<h2>Where your time went</h2>
    ${subs && html`<${Bars} key="s" title="Sub journeys" map=${w.subs} all=${w.all} color=${tint} name=${find('sub_journeys', 'name')} rest="No sub journey" />`}
    ${tasks && html`<${Bars} key="t" title="Tasks" map=${w.tasks} all=${w.all} color=${tint} name=${find('tasks', 'title')} rest="No task" />`}
    ${!subs && !tasks && html`<p class="mute">Nothing tagged here yet. While a timer runs, tap "Pick what you're working on" and that time gets added up here.</p>`}`;
}

const view = { range: 'Week', off: 0, who: null, tab: 'Time' }; // remembered while the app is open
export function Analytics() {
  const [v, setV] = useState({ ...view }), [pick, setPick] = useState(null), [show, setShow] = useState(40);
  const set = (patch) => { Object.assign(view, patch); setV({ ...view }); setPick(null); setShow(40); };
  const j = jOf(v.who), jid = j ? j.id : null, color = j ? ink(j) : '#9CC2FF', b = buckets(state.sessions, v.range, v.off, jid);
  const known = b.vals.filter((x) => x !== null), total = known.reduce((a, x) => a + x, 0), avg = known.length ? total / known.length : 0, peak = Math.max(0, ...known), day = v.range === 'Day';
  const sel = pick !== null && pick < known.length ? pick : known.length - 1;
  const per = v.range === 'Year' ? 'month' : 'day';
  const nav = html`<div class="row"><${Round} n="left" label="Earlier" disabled=${!b.prev} onClick=${() => set({ off: v.off - 1 })} /><span style="font-weight:500;color:var(--soft)">${b.period}</span><${Round} n="right" label="Later" disabled=${v.off >= 0} onClick=${() => set({ off: v.off + 1 })} /></div>`;
  const Sum = ({ n, t, c }) => html`<div class="card"><b style=${{ color: c }}>${n}</b><span class="mute" style="font-size:14px">${t}</span></div>`;
  const list = useMemo(() => (v.tab === 'Sessions' ? state.sessions.filter((s) => !jid || s.journey_id === jid).sort((a, x) => (a.started_at < x.started_at ? 1 : -1)) : []), [state.sessions, jid, v.tab]);
  return html`<div class="page"><div class="row"><h1>Analytics</h1><${JourneyMenu} who=${v.who} setWho=${(who) => set({ who })} /></div>
    ${v.tab !== 'Sessions' && html`<div class="ranges">${['Day', 'Week', 'Month', 'Year'].map((r) => html`<button type="button" key=${r} aria-pressed=${v.range === r ? 'true' : 'false'} style=${v.range === r ? { background: color, color: 'var(--dark)' } : {}} onClick=${() => set({ range: r, off: 0 })}>${r}</button>`)}</div>`}
    <div class="tabs">${['Time', 'Trend', 'Sessions'].map((t) => html`<button type="button" key=${t} class=${v.tab === t ? 'on' : ''} aria-pressed=${v.tab === t ? 'true' : 'false'} style=${v.tab === t ? { borderColor: color } : {}} onClick=${() => set({ tab: t })}>${t}</button>`)}</div>
    ${v.tab === 'Time' && html`<h2>${b.title}</h2>${nav}<div class="card" style="padding:8px 10px 6px 12px"><${LineChart} b=${b} color=${color} id=${v.range + v.off + jid} /></div><h2>${v.range} summary</h2><div class="sums"><${Sum} n=${fmtBig(total)} t="Total" c="#9CC2FF" />${day ? html`<${Sum} n=${b.count} t=${b.count === 1 ? 'Session' : 'Sessions'} c="#8FD6A8" /><${Sum} n=${fmtBig(b.longest)} t="Longest" c="#F3B65F" />` : html`<${Sum} n=${fmtBig(avg)} t=${'Per ' + per} c="#8FD6A8" /><${Sum} n=${fmtBig(peak)} t="Peak" c="#F3B65F" />`}</div><${Went} key=${v.range + v.off + jid} b=${b} j=${j} setWho=${(who) => set({ who })} />`}
    ${v.tab === 'Trend' && html`<div class="row"><h2>Focus trend</h2><span style=${{ fontWeight: 600, color }}>${known.length ? b.names[sel] + ', ' + fmtBig(known[sel]) : ''}</span></div>${nav}<div class="card" style="padding:16px 16px 12px"><div class="row" style="margin-bottom:14px"><div><span class="mute" style="font-size:14px">Total</span><b style="display:block;font:800 28px/34px var(--head)">${fmtBig(total)}</b></div><div><span class="mute" style="font-size:14px">${day ? 'Longest session' : 'Average per ' + per}</span><b style="display:block;font:800 28px/34px var(--head)">${fmtBig(day ? b.longest : avg)}</b></div></div><${BarChart} b=${b} color=${color} pick=${sel} setPick=${setPick} /></div>`}
    ${v.tab === 'Sessions' && (list.length ? html`<div class="card" style="padding:4px 4px">${list.slice(0, show).map((s) => { const x = jOf(s.journey_id), k = dayOf(s); return html`<button type="button" class="sess" style="min-height:60px" key=${s.id} onClick=${() => go('/day/' + k + '?s=' + s.id)}><span class="swatch" style=${{ background: ink(x) }} /><span style="flex:1;min-width:0"><span style="display:block">${x ? x.name : ''}</span><span class="mute small">${fmtDate(clockOf(s, s.started_at), { weekday: 'short', month: 'short', day: 'numeric' })}, ${fmtClock(clockOf(s, s.started_at))}</span></span><b style="font-size:16px">${fmtLen(s.seconds)}</b></button>`; })}</div>${list.length > show && html`<button type="button" class="btn quiet" onClick=${() => setShow(show + 80)}>Show more</button>`}` : html`<p class="mute">No sessions yet. Start a timer and they show up here.</p>`)}</div>`;
}
