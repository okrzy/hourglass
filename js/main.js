// Starts the app and picks which page to show.
import { html, render, useState, useLayoutEffect, useRef } from '../vendor/preact.js';
import { state, start, toast, redraw } from './store.js';
import { timer } from './timer.js';
import { useStore, Icon, parse, moved } from './ui.js';
import { Today, Habits, Day, Todo, Analytics } from './pages.js';
import { TimerPage, LiveBar, JourneyPage, TaskPage, SettingsPage, Login } from './forms.js';
import { fmtClock, fmtDate, dayKey, addDays, today } from './util.js';
import { unlockSound } from './alerts.js';

const TABS = [['', 'Today', 'today'], ['habits', 'Habits', 'habits'], ['todo', 'To do', 'todo'], ['analytics', 'Analytics', 'stats']];

function App() {
  useStore();
  const [turn, setTurn] = useState(0), spot = useRef(0);
  useLayoutEffect(() => { const f = (e) => { spot.current = moved(e.oldURL); setTurn((n) => n + 1); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useLayoutEffect(() => { scrollTo(0, spot.current); if (spot.current) requestAnimationFrame(() => scrollTo(0, spot.current)); }, [turn]);
  const note = state.toast && html`<div class="toast" role="status">${state.toast}</div>`;
  if (!state.ready) return null;
  if (!state.user) return html`<${Login} />${note}`;
  const { parts } = parse(), [p, id] = parts, page = p || '';
  if (page === 'timer') return html`<${TimerPage} />${note}`;
  const missing = (page === 'journey' && id !== 'new' && !state.journeys.some((j) => j.id === id)) || (page === 'task' && id !== 'new' && !state.tasks.some((t) => t.id === id)) || (page === 'day' && !/^\d{4}-\d{2}-\d{2}$/.test(id || ''));
  const body = missing ? html`<${Today} />`
    : page === 'habits' ? html`<${Habits} />`
    : page === 'day' ? html`<${Day} key=${id} day=${id} />`
    : page === 'todo' ? html`<${Todo} />`
    : page === 'task' ? html`<${TaskPage} key=${id} id=${id} />`
    : page === 'analytics' ? html`<${Analytics} />`
    : page === 'journey' ? html`<${JourneyPage} key=${id} id=${id} />`
    : page === 'settings' ? html`<${SettingsPage} />`
    : html`<${Today} />`;
  const tab = page === 'day' ? 'habits' : page === 'task' ? 'todo' : TABS.some((t) => t[0] === page) ? page : '';
  const form = ['journey', 'task', 'settings'].includes(page) && !missing;
  return html`<div class=${'shell' + (timer() && !form ? ' haslive' : '')}><nav class=${'nav' + (form ? ' desk' : '')} aria-label="Main"><div class="brand">Hourglass</div>${TABS.map(([k, t, i]) => html`<a key=${k} href=${'#/' + k} class=${tab === k ? 'on' : ''} aria-current=${tab === k ? 'page' : null}><${Icon} n=${i} />${t}</a>`)}</nav><main>${body}</main></div>${!form && html`<${LiveBar} />`}${note}`;
}

// Today, streaks and grids depend on the date, so draw them again when a new day starts,
// even if the app was left open or in the background all night.
let day = dayKey(new Date()), midnight = null;
function newDay() {
  clearTimeout(midnight);
  midnight = setTimeout(newDay, addDays(today(), 1) - Date.now() + 500);
  const k = dayKey(new Date());
  if (k !== day) { day = k; redraw(); }
}
newDay();
document.addEventListener('visibilitychange', () => { if (!document.hidden) newDay(); });

addEventListener('pointerdown', unlockSound);
addEventListener('keydown', unlockSound);

render(html`<${App} />`, document.getElementById('app'));
// Setting up the first date format is slow on a phone, so do it in a quiet moment instead of on your first tap.
setTimeout(() => { fmtClock(0); fmtDate(0, { weekday: 'short' }); fmtDate(0, { month: 'short', day: 'numeric' }); }, 1200);
start().then(() => { if (localStorage.getItem('hourglass-push')) setTimeout(() => import('./notifications.js').then((m) => m.keepFresh()), 3000); });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data === 'updated') toast('Update downloaded. It loads next time you open the app.');
    if (e.data && e.data.go) location.hash = '#' + e.data.go; // you tapped a notification
  });
}
