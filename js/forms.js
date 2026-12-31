// The timer screen, plus the pages where you add or change things.
import { html, useState, useEffect, useRef } from '../vendor/preact.js';
import { state, put, del, settings, setSetting, signIn, signOut, sync, toast } from './store.js';
import * as T from './timer.js';
import { useClock, Icon, Round, Back, Sheet, Confirm, Stepper, Switch, JOURNEY_ICONS, colorOf, ink, back, go, swap, parse } from './ui.js';
import { journeys } from './pages.js';
import { COLORS, QUICK_LENGTHS, MAX_LENGTH, MAX_EXTRA_HOURS } from './config.js';
import { uuid, fmtLen, fmtTimer, fmtClock, fmtDate, fmtHours, level, finishDate, totals, pace } from './util.js';
import { chime, unlockSound, keepAwake } from './alerts.js';

const jOf = (id) => state.journeys.find((j) => j.id === id);
const leave = () => swap('/');

// ---------------------------------------------------------------- Timer
export function TimerPage() {
  const d = T.timer();
  useClock();
  const extra = T.over(d) !== null, awake = !!d && (d.phase === 'run' || extra) && settings().awake;
  useEffect(() => { keepAwake(awake); return () => keepAwake(false); }, [awake]);
  useEffect(() => { if (!d) leave(); }, [!d]);
  if (!d) return null;
  if (d.kind === 'break') return html`<${BreakView} d=${d} />`;
  if (d.extra) return html`<${Extra} key=${d.sid} d=${d} />`;
  return (d.phase === 'done' && !extra) || d.phase === 'review' ? html`<${Review} d=${d} />` : html`<${Running} d=${d} />`;
}

function Dial({ d, color, dark }) {
  const e = T.elapsed(d), x = T.over(d), text = x !== null ? '+' + fmtTimer(x) : fmtTimer(d.plan ? Math.ceil(d.plan - e) : e);
  return html`<div class="dial"><div class="sand" style=${{ transform: `translateY(${100 - (d.plan ? e / d.plan : (e % 3600) / 3600) * 100}%)`, background: dark }} /><div class=${'time' + (text.length > 5 ? ' long' : '')} role="timer">${text}</div></div>`;
}

// A stray thought goes straight to the to do list, so you can forget it and stay focused.
// The box is always there because iPhones only open the keyboard when you tap a real one.
let thought = ''; // kept if the timer screen closes while you're typing
function Jot() {
  const [text, setText] = useState(thought), box = useRef(null), set = (t) => { thought = t; setText(t); };
  const add = (e) => {
    e.preventDefault(); const title = text.trim(); if (!title) return;
    put('tasks', { id: uuid(), title, note: '', journey_id: null, done_at: null, created_at: new Date().toISOString() });
    set(''); box.current.blur(); toast('Saved to your to do list');
  };
  return html`<form class="jot" onSubmit=${add}><input ref=${box} type="text" maxlength="200" autocomplete="off" enterkeyhint="done" aria-label="Jot down a thought" placeholder="Jot down a thought" value=${text} onInput=${(e) => set(e.target.value)} />${text.trim() && html`<button type="submit">Save</button>`}</form>`;
}

// Also shows the extra time after a timer runs out, so nothing jumps while you're typing a thought.
function Running({ d }) {
  const j = jOf(d.journey_id), [pick, setPick] = useState(false), [ask, setAsk] = useState(false);
  const task = state.tasks.find((t) => t.id === d.task), sub = state.sub_journeys.find((s) => s.id === d.sub), paused = d.phase === 'pause', extra = T.over(d) !== null;
  // Ending within the first 10 seconds is almost always a mistake tap, so there is nothing to save.
  const stop = () => (T.elapsed(d) < 10 ? setAsk(true) : T.end());
  return html`<div class="timer"><div class="row" style="width:100%"><${Back} to="/">Back</${Back}></div>
    <div class="title"><h1 style=${{ color: ink(j) }}><${Icon} n=${j ? j.icon : 'star'} s=${24} />${j ? j.name : ''}</h1><button type="button" class="pickline" onClick=${() => setPick(true)}><span class="clip">${[sub && sub.name, task && task.title].filter(Boolean).join(', ') || "Pick what you're working on"}</span><${Icon} n="down" s=${16} w=${2.4} /></button></div>
    <${Dial} d=${d} color=${ink(j)} dark=${colorOf(j).heat[1]} />
    <span class="mute center">${extra ? `${fmtLen(d.acc)} saved. Counting extra time.` : html`Started ${fmtClock(d.start)}${paused ? ', paused' : d.plan ? ', ends ' + fmtClock(d.since + (d.plan - d.acc) * 1000) : ''}`}</span>
    <div class="controls">${extra ? html`<button type="button" class="btn" style=${{ background: ink(j) }} onClick=${T.stopExtra}>Stop</button>` : html`<button type="button" class="btn" style=${{ background: ink(j) }} onClick=${paused ? T.resume : T.pause}>${paused ? 'Resume' : 'Pause'}</button><button type="button" class="btn quiet" onClick=${stop}>End</button>`}</div>
    <${Jot} />
    ${pick && html`<${WorkSheet} d=${d} onClose=${() => setPick(false)} />`}
    ${ask && html`<${Confirm} title="Cancel this timer?" text="It just started, so there's nothing to save yet." yes="Cancel timer" no="Keep going" onNo=${() => setAsk(false)} onYes=${() => { T.throwOut(); leave(); }} />`}</div>`;
}

function WorkSheet({ d, onClose }) {
  const j = jOf(d.journey_id), subs = state.sub_journeys.filter((s) => s.journey_id === d.journey_id), tasks = state.tasks.filter((t) => t.journey_id === d.journey_id && !t.done_at);
  const Row = ({ on, name, pick }) => html`<button type="button" class="opt" aria-pressed=${on ? 'true' : 'false'} style=${on ? { borderColor: ink(j) } : {}} onClick=${pick}><span class="swatch" style=${{ background: on ? ink(j) : '#55555C' }} /><span>${name}</span>${on && html`<${Icon} n="check" s=${20} w=${2.8} />`}</button>`;
  return html`<${Sheet} title="What are you working on?" onClose=${onClose}>
    ${subs.length > 0 && html`<span class="mute small">Sub journeys</span>${subs.map((s) => html`<${Row} key=${s.id} on=${d.sub === s.id} name=${s.name} pick=${() => T.choose({ sub: d.sub === s.id ? null : s.id })} />`)}`}
    ${tasks.length > 0 && html`<span class="mute small">Tasks</span>${tasks.map((t) => html`<${Row} key=${t.id} on=${d.task === t.id} name=${t.title} pick=${() => T.choose({ task: d.task === t.id ? null : t.id })} />`)}`}
    ${!subs.length && !tasks.length && html`<p>${j ? j.name : 'This journey'} has no tasks or sub journeys yet. You can add tasks on the To do page.</p>`}
    <button type="button" class="btn quiet" onClick=${onClose}>Done</button></${Sheet}>`;
}

// The note box on the end screen. It saves on its own shortly after you stop typing,
// and right away when you leave the box, press a button or close the app.
const UNSENT = 'hourglass-note';
function useNote(d) {
  const [draft, setDraft] = useState(null), box = useRef({});
  const commit = () => { const b = box.current; clearTimeout(b.wait); if (b.text != null) { localStorage.removeItem(UNSENT); const t = b.text.trim(); b.text = null; b.last = t; T.setNote(d.sid, t); } };
  useEffect(() => {
    // A normal save can get cut off while the app closes, so the last words also go somewhere instant.
    let lost = null; try { lost = JSON.parse(localStorage.getItem(UNSENT)); } catch { /* ignore */ }
    if (lost && lost.sid === d.sid) { box.current.text = lost.text; commit(); }
    const hide = () => { if (document.hidden) commit(); };
    const close = () => { commit(); const text = box.current.last; if (text != null) localStorage.setItem(UNSENT, JSON.stringify({ sid: d.sid, text })); };
    document.addEventListener('visibilitychange', hide); addEventListener('pagehide', close);
    return () => { document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', close); commit(); localStorage.removeItem(UNSENT); };
  }, [d.sid]);
  const field = html`<label class="field">What did you get done?<textarea rows="2" maxlength="2000" placeholder="Optional" value=${draft === null ? T.noteOf(d) : draft} onInput=${(e) => { const b = box.current; b.text = e.target.value; setDraft(b.text); clearTimeout(b.wait); b.wait = setTimeout(commit, 800); }} onBlur=${() => { commit(); setDraft(null); }} /></label>`;
  return [field, (then) => () => { commit(); then(); }];
}

// After Stop: how much of the extra time was real? Nothing is added until you answer.
function Extra({ d }) {
  const j = jOf(d.journey_id), all = Math.floor(d.extra / 60), [text, setText] = useState(String(all)), n = +text, bad = !text || n < 1 || n > all, color = ink(j);
  return html`<form class="review" onSubmit=${(e) => { e.preventDefault(); if (!bad) T.countExtra(n); }}><div style="display:flex;flex-direction:column;gap:8px"><span style=${{ color, font: '800 20px/26px var(--head)', display: 'flex', alignItems: 'center', gap: '8px' }}><${Icon} n=${j ? j.icon : 'star'} s=${22} />${j ? j.name : ''}</span><h1>Count the extra ${fmtLen(all * 60)}?</h1></div>
    <div class="card pad col-gap"><span style="color:var(--soft)">${fmtLen(d.acc)} is already saved. You stopped ${fmtLen(all * 60)} after time was up.</span><label class="field">Minutes to count<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" value=${text} onInput=${(e) => { const t = e.target.value.replace(/\D/g, ''); e.target.value = t; setText(t); }} /></label>${bad && html`<span class="error" role="alert">Pick something from 1 to ${all}, or leave it out.</span>`}</div>
    <div class="col-gap" style="gap:12px"><button type="submit" class="btn" style=${{ background: color }} disabled=${bad}>Count ${bad ? 'it' : fmtLen(n * 60)}</button><button type="button" class="btn quiet" onClick=${() => T.countExtra(0)}>Leave it out</button></div></form>`;
}

function Review({ d }) {
  const j = jOf(d.journey_id), over = d.phase === 'done', [ask, setAsk] = useState(false), [full, setFull] = useState(false);
  const task = state.tasks.find((t) => t.id === d.task), color = ink(j), s = settings(), [note, noted] = useNote(d);
  const left = !over && d.plan && d.acc < d.plan ? Math.ceil((d.plan - d.acc) / 60) : 0, long = T.isLong(d);
  const again = noted(T.keepGoing);
  const finish = noted(() => { if (over) T.clear(); else T.save(); leave(); });
  return html`<div class="review"><div style="display:flex;flex-direction:column;gap:8px"><span style=${{ color, font: '800 20px/26px var(--head)', display: 'flex', alignItems: 'center', gap: '8px' }}><${Icon} n=${j ? j.icon : 'star'} s=${22} />${j ? j.name : ''}</span><h1>${over ? 'Session saved' : 'Session ended'}</h1></div>
    <div class="card pad" style="display:flex;flex-direction:column;gap:14px"><div><span class="mute" style="font-size:14px">${over ? 'Logged' : 'Time focused'}</span><div class="big">${d.acc < 3600 && !over ? Math.floor(d.acc / 60) + 'm ' + String(Math.floor(d.acc % 60)).padStart(2, '0') + 's' : fmtLen(d.acc)}</div><span style="color:var(--soft)">${fmtClock(d.start)} to ${fmtClock(d.stop)}</span></div>
      ${over && d.extra == null && html`<span class="mute" style="font-size:14px;line-height:20px">Extra time ran past ${MAX_EXTRA_HOURS} hours, so none was added. If you did keep working, change the times below.</span>`}
      ${task && html`<label class="row" style="min-height:44px"><span style="overflow-wrap:anywhere">Finished "${task.title}"</span><${Switch} label=${'Finished ' + task.title} on=${!!task.done_at} set=${(on) => put('tasks', { id: task.id, done_at: on ? new Date().toISOString() : null })} /></label>`}
      ${note}
      ${over && html`<button type="button" style=${{ color, minHeight: '44px', textAlign: 'left', margin: '-8px 0' }} onClick=${noted(() => { const k = new Date(d.start); T.clear(); swap('/day/' + k.getFullYear() + '-' + String(k.getMonth() + 1).padStart(2, '0') + '-' + String(k.getDate()).padStart(2, '0') + '?s=' + d.sid); })}>Edit start and end times</button>`}</div>
    <div class="col-gap" style="gap:12px">${over
      ? html`<button type="button" class="btn" style=${{ background: color }} onClick=${again}>${d.plan ? 'Keep going, ' + T.focusLength(d.journey_id) + ' more' : 'Keep going'}</button><div class="two"><button type="button" class="btn quiet" onClick=${noted(T.startBreak)}>${long ? s.longRest + ' min long break' : s.rest + ' min break'}</button><button type="button" class="btn quiet" onClick=${finish}>I'm done</button></div>`
      : html`<button type="button" class="btn" style=${{ background: color }} onClick=${finish}>Save session</button><button type="button" class="btn quiet" onClick=${again}>${left ? 'Keep going, ' + left + 'm left' : 'Keep going'}</button><button type="button" class="btn text" onClick=${() => setAsk(true)}>Throw it out</button>`}</div>
    ${ask && html`<${Confirm} title="Throw out this session?" text=${fmtLen(d.acc) + " won't count toward " + (j ? j.name : 'this journey') + ". You can't undo this."} yes="Throw it out" onNo=${() => setAsk(false)} onYes=${() => { T.throwOut(); leave(); }} />`}</div>`;
}

function BreakView({ d }) {
  const last = jOf(d.last && d.last.journey_id), over = d.phase === 'done', color = COLORS.green.ink;
  const next = () => (last ? T.startFocus(last.id, { sub: d.last.sub, task: d.last.task }) : (T.clear(), leave()));
  if (over) return html`<div class="review"><div><span style=${{ color, font: '800 20px/26px var(--head)' }}>Break</span><h1>Break's over</h1></div><div class="col-gap" style="gap:12px"><button type="button" class="btn" style=${{ background: ink(last) }} onClick=${next}>${last ? 'Start ' + last.name : 'Back to Today'}</button><button type="button" class="btn quiet" onClick=${() => { T.clear(); leave(); }}>I'm done</button></div></div>`;
  return html`<div class="timer"><div class="row" style="width:100%"><${Back} to="/">Back</${Back}></div><div class="title"><h1 style=${{ color }}><${Icon} n="cup" s=${24} />${d.long ? 'Long break' : 'Break'}</h1><span class="mute">Step away for a bit</span></div><${Dial} d=${d} color=${color} dark=${COLORS.green.heat[1]} /><span class="mute">Ends ${fmtClock(d.since + (d.plan - d.acc) * 1000)}</span><div class="controls"><button type="button" class="btn" style=${{ background: ink(last) }} onClick=${next}>Skip break</button><button type="button" class="btn quiet" onClick=${() => { T.clear(); leave(); }}>End</button></div></div>`;
}

// Small bar that shows a running timer on every other page.
export function LiveBar() {
  const d = T.timer();
  useClock();
  if (!d) return null;
  const j = jOf(d.journey_id), e = T.elapsed(d), brk = d.kind === 'break', color = brk ? COLORS.green.ink : ink(j);
  const x = T.over(d), label = x !== null ? 'Extra time' : d.extra ? 'Count the extra time?' : d.phase === 'done' ? (brk ? "Break's over" : "Time's up") : d.phase === 'review' ? 'Not saved yet' : d.phase === 'pause' ? 'Paused' : '';
  return html`<button type="button" class="card livebar" style=${{ borderColor: color }} onClick=${() => go('/timer')}><span style=${{ color }}><${Icon} n=${brk ? 'cup' : j ? j.icon : 'star'} /></span><span class="clip" style="flex:1;font-weight:500">${brk ? 'Break' : j ? j.name : ''}${label && html`<span class="mute small" style="display:block">${label}</span>`}</span>${x !== null ? html`<b>+${fmtTimer(x)}</b>` : (d.phase === 'run' || d.phase === 'pause') && html`<b>${fmtTimer(d.plan ? Math.ceil(d.plan - e) : e)}</b>`}<span class="mute"><${Icon} n="right" s=${18} w=${2.4} /></span></button>`;
}

// ---------------------------------------------------------------- Add or edit a journey
function paceText(p, weekly) {
  if (p.left <= 0) return 'You already hit this goal.';
  if (p.late) return p.by + ' has passed with ' + fmtLen(p.left) + ' to go. Pick a new date.';
  if (p.left > p.days * 86400) return "There aren't enough hours before " + p.by + '. Pick a later date.';
  if (!p.week) return fmtLen(p.left) + ' to go by ' + p.by + ', ' + (p.days === 1 ? 'which is today.' : 'with ' + p.days + ' days left counting today.');
  const need = 'You need ' + fmtLen(p.week) + ' a week to finish by ' + p.by + '.';
  return !weekly ? need : need + (weekly * 60 >= p.week ? ' Your weekly goal covers it.' : ' Your weekly goal is ' + fmtHours(weekly) + ', so raise it or pick a later date.');
}
export function JourneyPage({ id }) {
  const old = jOf(id);
  const [f, set] = useState(() => ({ name: '', icon: 'book', color: Object.keys(COLORS).find((c) => !state.journeys.some((j) => j.color === c)) || 'blue', weekly_minutes: 180, target_minutes: null, target_date: null, ...old }));
  const [newId] = useState(uuid), [subs, setSubs] = useState(() => state.sub_journeys.filter((s) => s.journey_id === id)), [name, setName] = useState(''), [ask, setAsk] = useState(false);
  // Your own focus length: a quick pick, or whatever is typed in the box. Empty means use Settings.
  const [len, setLen] = useState(() => String((old && T.ownLength(id)) || '')), [typed, setTyped] = useState(() => !!len && !QUICK_LENGTHS.includes(+len)), badLen = !!len && (+len < 1 || +len > MAX_LENGTH), s = settings();
  const up = (p) => set({ ...f, ...p }), tint = COLORS[f.color].ink, addSub = () => { const n = name.trim(); if (n) { setSubs([...subs, { id: uuid(), name: n, fresh: true }]); setName(''); } };
  const save = (e) => {
    e.preventDefault(); if (!f.name.trim() || badLen) return;
    const jid = old ? old.id : newId, now = new Date().toISOString();
    put('journeys', { id: jid, name: f.name.trim(), icon: f.icon, color: f.color, weekly_minutes: f.weekly_minutes, target_minutes: f.target_minutes || null, target_date: (f.target_minutes && f.target_date) || null, position: old ? old.position : Math.max(-1, ...state.journeys.map((j) => j.position)) + 1, created_at: old ? old.created_at : now });
    T.setLength(jid, +len || null);
    const list = name.trim() ? [...subs, { id: uuid(), name: name.trim(), fresh: true }] : subs;
    list.filter((s) => s.fresh).forEach((s) => put('sub_journeys', { id: s.id, journey_id: jid, name: s.name, created_at: now }));
    state.sub_journeys.filter((s) => s.journey_id === jid && !list.some((x) => x.id === s.id)).forEach((s) => del('sub_journeys', s.id));
    back('/');
  };
  const lv = old && level(state, id), eta = old && finishDate(state, { ...f, id }), sum = old ? totals(state.sessions).journeys.get(id) || 0 : 0, plan = pace(state, { ...f, id });
  return html`<form class="page full" onSubmit=${save}><div class="row"><h1>${old ? 'Edit journey' : 'New journey'}</h1><${Round} n="x" label="Close" onClick=${() => back('/')} /></div>
    ${old && html`<div class="card pad" style="display:flex;flex-direction:column;gap:10px"><div class="row"><b style="font:800 20px/26px var(--head)">Level ${lv.n}</b><span class="mute">${fmtLen(sum)} total</span></div><div class="track"><i style=${{ width: lv.part * 100 + '%', background: tint }} /></div><span class="mute small">${fmtLen(lv.left)} to level ${lv.n + 1}${eta === 'done' ? '. You hit your big goal!' : eta ? '. At your pace you hit ' + fmtHours(f.target_minutes) + ' around ' + fmtDate(eta, { month: 'long', day: 'numeric', year: 'numeric' }) : ''}</span></div>`}
    <div class="card pad col-gap" style="gap:18px"><label class="field">Name<input type="text" maxlength="60" required placeholder="Security+" value=${f.name} onInput=${(e) => up({ name: e.target.value })} /></label>
      <div class="field"><span>Icon</span><div class="icons">${JOURNEY_ICONS.map((n) => html`<button type="button" key=${n} aria-label=${n + ' icon'} aria-pressed=${f.icon === n ? 'true' : 'false'} style=${{ color: f.icon === n ? 'var(--dark)' : 'var(--text)', ...(f.icon === n ? { background: tint } : {}) }} onClick=${() => up({ icon: n })}><${Icon} n=${n} s=${24} /></button>`)}</div></div>
      <div class="field"><span>Color</span><div class="colors">${Object.keys(COLORS).map((c) => html`<button type="button" key=${c} aria-label=${c} aria-pressed=${f.color === c ? 'true' : 'false'} style=${f.color === c ? { borderColor: 'var(--text)' } : {}} onClick=${() => up({ color: c })}><span style=${{ background: COLORS[c].ink }} /></button>`)}</div></div></div>
    <div class="card pad col-gap"><div class="row"><span style="font-size:16px;font-weight:500">Weekly goal</span><${Stepper} label="hours per week" value=${f.weekly_minutes ? fmtHours(f.weekly_minutes) : 'Off'} less=${() => up({ weekly_minutes: Math.max(0, f.weekly_minutes - 30) })} more=${() => up({ weekly_minutes: Math.min(6000, f.weekly_minutes + 30) })} /></div>
      <div class="row"><span><span style="font-size:16px;font-weight:500">Big goal</span><span class="mute small" style="display:block">Total hours to reach</span></span><${Stepper} label="total hours" value=${f.target_minutes ? fmtHours(f.target_minutes) : 'Off'} less=${() => up({ target_minutes: (f.target_minutes || 0) - 600 > 0 ? f.target_minutes - 600 : null })} more=${() => up({ target_minutes: Math.min(600000, (f.target_minutes || 0) + 600) })} /></div>
      ${f.target_minutes && html`<div class="row"><span><span style="font-size:16px;font-weight:500">Target date</span><span class="mute small" style="display:block">Optional</span></span><span style="display:flex;align-items:center;gap:8px">${f.target_date && html`<button type="button" class="round" style="border:0;background:none;color:var(--mute)" aria-label="Clear target date" onClick=${() => up({ target_date: null })}><${Icon} n="x" s=${18} w=${2.4} /></button>`}<input type="date" class="timebox date" aria-label="Target date" max="2099-12-31" value=${f.target_date || ''} onInput=${(e) => up({ target_date: e.target.value || null })} /></span></div>`}
      ${plan && html`<p style="font-size:14px;line-height:20px;color:var(--soft)">${paceText(plan, f.weekly_minutes)}</p>`}</div>
    ${state.loaded && html`<div class="card pad" style="display:flex;flex-direction:column;gap:12px"><span><span style="font-size:16px;font-weight:500">Focus length</span><span class="mute small" style="display:block">Default is ${s.noLimit ? 'no time limit' : s.focus + ' min'}, from Settings</span></span>
      <div class="lens" role="group" aria-label="Focus length">${['', ...QUICK_LENGTHS].map((m) => { const on = !typed && len === String(m); return html`<button type="button" key=${m} aria-label=${m ? m + ' minutes' : 'Default'} aria-pressed=${on ? 'true' : 'false'} style=${on ? { background: tint, color: 'var(--dark)' } : {}} onClick=${() => { setLen(String(m)); setTyped(false); }}>${m || 'Default'}</button>`; })}</div>
      <label class="field own">Custom minutes<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" placeholder=${'1 to ' + MAX_LENGTH} value=${typed ? len : ''} style=${typed && len && !badLen ? { borderColor: tint } : {}} onInput=${(e) => { const n = e.target.value.replace(/\D/g, ''); e.target.value = n; setLen(n); setTyped(!!n); }} /></label>${badLen && html`<span class="error" role="alert">Pick something from 1 to ${MAX_LENGTH} minutes.</span>`}</div>`}
    <div class="card pad" style="display:flex;flex-direction:column;gap:8px"><span style="font-size:16px;font-weight:500">Sub journeys</span>${subs.map((s) => html`<div class="row" key=${s.id}><span style="overflow-wrap:anywhere">${s.name}</span><button type="button" class="round" style="border:0;background:none;color:var(--mute)" aria-label=${'Remove ' + s.name} onClick=${() => setSubs(subs.filter((x) => x.id !== s.id))}><${Icon} n="x" s=${18} w=${2.4} /></button></div>`)}
      <div style="display:flex;gap:8px"><label class="field" style="flex:1"><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">New sub journey</span><input type="text" maxlength="60" placeholder="Practice questions" value=${name} onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); addSub(); } }} /></label><button type="button" class="btn quiet" style="width:76px;min-height:52px;border-radius:16px" onClick=${addSub}>Add</button></div></div>
    <button type="submit" class="btn" style=${{ background: tint, minHeight: '60px' }} disabled=${!f.name.trim() || badLen}>${old ? 'Save' : 'Create journey'}</button>
    ${old && html`<button type="button" class="btn text" onClick=${() => setAsk(true)}>Delete journey</button>`}
    ${ask && html`<${Confirm} title=${'Delete ' + old.name + '?'} text=${sum ? 'This also deletes all ' + fmtLen(sum) + " of its sessions. You can't undo this." : "You can't undo this."} yes="Delete" onNo=${() => setAsk(false)} onYes=${() => { const d = T.timer(); if (d && d.kind === 'focus' && d.journey_id === id) T.clear(); T.setLength(id, null); del('journeys', id); back('/'); }} />`}</form>`;
}

// ---------------------------------------------------------------- Add or edit a task
export function TaskPage({ id }) {
  const old = state.tasks.find((t) => t.id === id), list = journeys();
  const [f, set] = useState(() => old ? { title: old.title, note: old.note, j: old.journey_id } : { title: '', note: '', j: parse().q.get('j') || (list[0] ? list[0].id : null) }), [ask, setAsk] = useState(false);
  const [newId] = useState(uuid), j = jOf(f.j), up = (p) => set({ ...f, ...p }), ok = !!f.title.trim();
  const save = () => { const tid = old ? old.id : newId; put('tasks', { id: tid, title: f.title.trim(), note: f.note.trim(), journey_id: j ? j.id : null, done_at: old ? old.done_at : null, created_at: old ? old.created_at : new Date().toISOString() }); return tid; };
  const run = () => { const d = T.timer(), tid = save(); if (T.busy(d)) { toast('Task saved. Finish the timer you have going first.'); back('/todo'); return; } T.startFocus(j.id, { task: tid }); swap('/timer'); };
  return html`<form class="page full" onSubmit=${(e) => { e.preventDefault(); if (ok) { save(); back('/todo'); } }}><div class="row"><h1>${old ? 'Edit task' : 'New task'}</h1><${Round} n="x" label="Close" onClick=${() => back('/todo')} /></div>
    <div class="card pad"><label class="field">What needs to get done?<input type="text" maxlength="200" required value=${f.title} onInput=${(e) => up({ title: e.target.value })} /></label></div>
    <div class="card pad" style="display:flex;flex-direction:column;gap:10px" role="group" aria-label="Journey"><span class="mute" style="font-size:14px">Journey</span>${[...list, null].map((x) => { const on = x ? f.j === x.id : !j; return html`<button type="button" class="opt" key=${x ? x.id : 'none'} aria-pressed=${on ? 'true' : 'false'} style=${on ? { borderColor: ink(x) } : {}} onClick=${() => up({ j: x ? x.id : null })}><span style=${{ color: ink(x) }}><${Icon} n=${x ? x.icon : 'none'} /></span><span>${x ? x.name : 'No journey'}</span>${on && html`<span style=${{ color: ink(x) }}><${Icon} n="check" s=${20} w=${2.8} /></span>`}</button>`; })}</div>
    <div class="card pad"><label class="field">Note<textarea rows="2" maxlength="2000" placeholder="Links, page numbers, anything" value=${f.note} onInput=${(e) => up({ note: e.target.value })} /></label></div>
    <button type="submit" class="btn" style=${{ background: ink(j), minHeight: '60px' }} disabled=${!ok}>${old ? 'Save' : 'Add task'}</button>
    ${j && !(old && old.done_at) && html`<button type="button" class="btn quiet" style="min-height:60px" disabled=${!ok} onClick=${run}>${old ? 'Save and start timer' : 'Add and start timer'}</button>`}
    ${old && html`<button type="button" class="btn text" onClick=${() => setAsk(true)}>Delete task</button>`}
    ${ask && html`<${Confirm} title="Delete this task?" text="Any time you logged on it stays." yes="Delete" onNo=${() => setAsk(false)} onYes=${() => { del('tasks', id); back('/todo'); }} />`}</form>`;
}

// ---------------------------------------------------------------- Settings
// The Notifications code loads the first time it's needed, so it doesn't slow down opening the app.
const loadNotifications = () => import('./notifications.js');
function NotificationsPage() {
  const [mod, set] = useState(null);
  useEffect(() => { loadNotifications().then(set, () => toast("Couldn't load this page. Check your internet.")); }, []);
  return mod && html`<${mod.NotificationsTab} />`;
}
export function SettingsPage() {
  const s = settings(), tab = parse().parts[1] === 'notifications' ? 1 : 0;
  const Num = ({ k, t, step = 5, min = 5, max = 120, unit = 'm' }) => html`<div class="row"><span style="font-size:16px">${t}</span><${Stepper} label=${t} value=${s[k] + unit} less=${() => setSetting({ [k]: Math.max(min, s[k] - step) })} more=${() => setSetting({ [k]: Math.min(max, s[k] + step) })} /></div>`;
  const Flip = ({ k, t, sub }) => html`<div class="row" style="min-height:44px"><span><span style="font-size:16px">${t}</span>${sub && html`<span class="mute small" style="display:block">${sub}</span>`}</span><${Switch} label=${t} on=${s[k]} set=${(v) => { setSetting({ [k]: v }); if (k === 'sound' && v) { unlockSound(); chime(); } }} /></div>`;
  const download = () => {
    const data = Object.fromEntries(['journeys', 'sub_journeys', 'tasks', 'sessions', 'settings'].map((t) => [t, state[t]]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = 'hourglass-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return html`<div class="page full"><div class="row"><h1>Settings</h1><${Round} n="x" label="Close" onClick=${() => back('/')} /></div>
    <div class="tabs">${['General', 'Notifications'].map((t, i) => html`<button type="button" key=${t} class=${tab === i ? 'on' : ''} aria-pressed=${tab === i ? 'true' : 'false'} style=${tab === i ? { borderColor: 'var(--accent)' } : {}} onClick=${() => swap(i ? '/settings/notifications' : '/settings')}>${t}</button>`)}</div>
    ${!state.loaded ? html`<div class="card pad mute">${state.online && !state.problem ? 'Loading your settings...' : 'Your settings will show up once the app can reach the database.'}</div>` : tab === 1 ? html`<${NotificationsPage} />` : html`
    <section class="card pad col-gap"><h2 style="font-size:18px">Timer</h2><${Flip} k="noLimit" t="No time limit" sub="Counts up until you end it" />${!s.noLimit && html`<${Num} k="focus" t="Focus" />`}<${Num} k="rest" t="Break" step=${1} min=${1} max=${60} /><${Num} k="longRest" t="Long break" /><${Num} k="longEvery" t="Long break after" step=${1} min=${2} max=${12} unit="" /></section>
    <section class="card pad col-gap"><h2 style="font-size:18px">Sound and screen</h2><${Flip} k="sound" t="Sound when time is up" /><${Flip} k="awake" t="Keep the screen on" sub="Only while the timer screen is open" /></section>`}
    ${(!state.loaded || tab === 0) && html`<section class="card pad col-gap"><h2 style="font-size:18px">Account</h2><span class="mute" style="overflow-wrap:anywhere">Signed in as ${state.user.email}</span><button type="button" class="btn quiet" onClick=${download}>Download my data</button><button type="button" class="btn quiet" onClick=${async () => { await signOut(() => localStorage.getItem('hourglass-push') && loadNotifications().then((m) => m.turnOff()).catch(() => {})); swap('/'); }}>Sign out</button></section>`}</div>`;
}

// ---------------------------------------------------------------- Login
export function Login() {
  const [f, set] = useState({ email: '', password: '' }), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    let error; try { ({ error } = await signIn(f.email.trim(), f.password)); } catch (x) { error = x; }
    setBusy(false);
    if (error) setErr(/invalid login/i.test(error.message) ? "That email and password don't match." : /fetch|network|load failed/i.test(error.message) ? "Can't reach the database. Check your internet." : error.message);
  };
  return html`<form class="login" onSubmit=${submit}><div class="center" style="display:flex;flex-direction:column;align-items:center;gap:12px"><img src="icons/icon-192.png" width="84" height="84" alt="" style="border-radius:22px" /><h1>Hourglass</h1><p class="mute">Sign in to pick up where you left off</p></div>
    <div class="card pad col-gap"><label class="field">Email<input type="email" autocomplete="username" required value=${f.email} onInput=${(e) => set({ ...f, email: e.target.value })} /></label><label class="field">Password<input type="password" autocomplete="current-password" required value=${f.password} onInput=${(e) => set({ ...f, password: e.target.value })} /></label>${err && html`<span class="error" role="alert">${err}</span>`}<button type="submit" class="btn" disabled=${busy}>${busy ? 'Signing in...' : 'Sign in'}</button></div></form>`;
}
