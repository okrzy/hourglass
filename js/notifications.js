// The Notifications tab in Settings, and signing this device up to get them.
// The choices are saved to your account. Supabase reads them and decides what to send
// and when, so notifications show up even with the app closed.
import { html, useState, useEffect } from '../vendor/preact.js';
import { settings, setSetting, api, state } from './store.js';
import { Switch } from './ui.js';

// What you get the first time you turn notifications on. Days go from 0, Sunday, to 6, Saturday.
const START = {
  timer: true,
  study: { on: true, time: '18:00', days: [1, 2, 3, 4, 5] },
  streak: { on: true, time: '20:30' },
  goal: { on: true, time: '12:00', days: [0, 6] },
  group: true
};
const prefs = () => { const n = settings().notify || {}; return { ...START, ...n, study: { ...START.study, ...n.study }, streak: { ...START.streak, ...n.streak }, goal: { ...START.goal, ...n.goal } }; };
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const save = (patch) => setSetting({ notify: { ...prefs(), ...patch, tz: zone() } });

// ---- this device
const FLAG = 'hourglass-push';
export const pushOn = () => localStorage.getItem(FLAG) === 'on' && Notification.permission === 'granted';
const works = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const text = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const say = (m) => Object.assign(new Error(m), { friendly: true });
const worker = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(say('The app is still finishing its install. Close it, open it again and retry.')), 8000))]);

async function register() {
  const db = await api();
  const { data: key, error } = await db.rpc('push_key');
  if (error && /PGRST202|42883/.test(error.code)) throw say('Notifications need to be set up in Supabase first. Run notifications.sql there.');
  if (error) throw error;
  if (!key) throw say("The notify function hasn't run yet. Check that it's deployed in Supabase with the name notify, then wait a minute.");
  const reg = await worker();
  let sub = await reg.pushManager.getSubscription();
  // A sign up made with an older key can't be used anymore, so start over.
  if (sub && sub.options.applicationServerKey && text(sub.options.applicationServerKey) !== key) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  const { endpoint, keys } = sub.toJSON();
  const label = iphone ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : /Win/.test(navigator.userAgent) ? 'Windows' : 'Computer';
  const saved = await db.from('push_devices').upsert({ user_id: state.user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, label }, { onConflict: 'endpoint' });
  if (saved.error) throw saved.error;
  localStorage.setItem(FLAG, 'on');
}
async function turnOn() {
  // This has to come first. iPhones only show the question right after a tap.
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') throw say(answer === 'denied' ? "Notifications are blocked for Hourglass. Allow them in your device's settings, then try again." : 'You need to tap Allow for this to work.');
  await register();
  if (!settings().notify) save({});
}
export async function turnOff() {
  localStorage.removeItem(FLAG);
  if (!works) return;
  const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription();
  if (!sub) return;
  const { error } = await (await api()).from('push_devices').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
  if (error) throw error;
}
// Runs when the app opens. Phones sometimes swap out a sign up on their own, and time zones change on trips.
export async function keepFresh() {
  if (!works || !pushOn() || !state.user) return;
  await register().catch(() => {});
  if (state.loaded && settings().notify && settings().notify.tz !== zone()) save({});
}

// ---- the tab
const DAYS = [['M', 'Monday', 1], ['T', 'Tuesday', 2], ['W', 'Wednesday', 3], ['T', 'Thursday', 4], ['F', 'Friday', 5], ['S', 'Saturday', 6], ['S', 'Sunday', 0]];
const Kind = ({ title, sub, on, set, children }) => html`<section class="card pad" style="display:flex;flex-direction:column;gap:14px"><div class="row" style="min-height:44px"><span><span style="font-size:16px;font-weight:500">${title}</span><span class="mute small" style="display:block">${sub}</span></span><${Switch} label=${title} on=${on} set=${set} /></div>${on && children}</section>`;
const Time = ({ v, set, label }) => html`<label class="row"><span class="mute">Time</span><input type="time" class="timebox" aria-label=${label + ' time'} value=${v} onChange=${(e) => e.target.value && set(e.target.value)} /></label>`;
const Days = ({ v, set, label }) => html`<div class="days7" role="group" aria-label=${label + ' days'}>${DAYS.map(([s, name, n]) => { const on = v.includes(n); return html`<button type="button" key=${n} aria-label=${name} aria-pressed=${on ? 'true' : 'false'} onClick=${() => set(on ? v.filter((x) => x !== n) : [...v, n].sort())}>${s}</button>`; })}</div>${!v.length && html`<span class="mute small">Pick at least one day or this one won't send.</span>`}`;

export function NotificationsTab() {
  const [on, setOn] = useState(works && pushOn()), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), p = prefs();
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(''), 9000); return () => clearTimeout(t); } }, [msg]);
  const run = async (f, ok) => {
    setBusy(true); setMsg('');
    try { await f(); setMsg(ok); } catch (e) { console.warn(e); setMsg(e.friendly ? e.message : /fetch|network|load failed/i.test(e.message || '') ? "Can't reach Supabase. Check your internet." : "That didn't work. " + (e.message || '')); }
    setOn(works && pushOn()); setBusy(false);
  };
  const test = async () => { const { data, error } = await (await api()).rpc('push_test'); if (error) throw error; if (!data) throw say('Wait a few seconds and try again.'); };
  const part = (k) => ({ on: p[k].on, set: (v) => save({ [k]: { ...p[k], on: v } }) }), edit = (k, f) => (v) => save({ [k]: { ...p[k], [f]: v } });
  const blocked = !works ? (iphone && !installed ? 'On iPhone, add Hourglass to your Home Screen and open it from there. Then this will work.' : "This browser can't get notifications.") : '';
  return html`
    <section class="card pad" style="display:flex;flex-direction:column;gap:14px"><div><h2 style="font-size:18px">This device</h2><p class="mute" style="font-size:14px;margin-top:2px">${blocked || (on ? 'Notifications are on, even when the app is closed.' : 'Notifications are off. Each device has its own switch.')}</p></div>
      ${!blocked && (on ? html`<div class="two"><button type="button" class="btn quiet" disabled=${busy} onClick=${() => run(turnOff, 'Turned off on this device.')}>Turn off</button><button type="button" class="btn" disabled=${busy} onClick=${() => run(test, 'Sent. It should show up in a few seconds.')}>Send a test</button></div>` : html`<button type="button" class="btn" disabled=${busy} onClick=${() => run(turnOn, 'Turned on for this device.')}>${busy ? 'Turning on...' : 'Turn on notifications'}</button>`)}
      ${msg && html`<span role="status" style="font-size:14px;line-height:20px;color:var(--soft)">${msg}</span>`}</section>
    <${Kind} title="Timer is done" sub="When a session or break ends" on=${p.timer} set=${(v) => save({ timer: v })} />
    <${Kind} title="Time to study" sub="A nudge on the days you pick" ...${part('study')}><${Days} label="Study" v=${p.study.days} set=${edit('study', 'days')} /><${Time} label="Study" v=${p.study.time} set=${edit('study', 'time')} /></${Kind}>
    <${Kind} title="Streak about to end" sub="Only if you haven't done a session that day" ...${part('streak')}><${Time} label="Streak" v=${p.streak.time} set=${edit('streak', 'time')} /></${Kind}>
    <${Kind} title="Behind on a weekly goal" sub="Tells you how much time is left" ...${part('goal')}><${Days} label="Goal" v=${p.goal.days} set=${edit('goal', 'days')} /><${Time} label="Goal" v=${p.goal.time} set=${edit('goal', 'time')} /></${Kind}>
    <${Kind} title="Group them together" sub="When a few things need you, get one notification that covers them all" on=${p.group} set=${(v) => save({ group: v })} />
    <p class="mute center" style="font-size:14px">Reminders stay quiet while a timer is running</p>`;
}
