// Shared building blocks: icons, buttons, pop ups, page routing.
import { html, useState, useEffect, useRef, useLayoutEffect } from '../vendor/preact.js';
import { state, subscribe } from './store.js';
import { onTick } from './timer.js';
import { COLORS } from './config.js';

// ---- redraw a component when data changes, or every so often
// useLayoutEffect, not useEffect: it has to be listening before the first data shows up.
export function useStore() { const [, f] = useState(0); useLayoutEffect(() => subscribe(() => f((n) => n + 1)), []); return state; }
export function useClock() { const [, f] = useState(0); useLayoutEffect(() => onTick(() => f((n) => n + 1)), []); }
export function useTick(ms, on = true) { const [, f] = useState(0); useEffect(() => { if (!on) return; const t = setInterval(() => f((n) => n + 1), ms); return () => clearInterval(t); }, [ms, on]); }
// True on wide screens. Same width as the desktop part of app.css. Phones skip building what they'd only hide.
const wide = matchMedia('(min-width: 1000px)');
export function useDesk() { const [on, set] = useState(wide.matches); useLayoutEffect(() => { const f = () => set(wide.matches); f(); wide.addEventListener('change', f); return () => wide.removeEventListener('change', f); }, []); return on; }
// The width something had last time is the best first guess, so charts draw once instead of twice.
const widths = new Map();
export function useWidth(name) {
  const ref = useRef(null), key = name + innerWidth, [w, set] = useState(() => widths.get(key) || 0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const read = () => { if (ref.current) { const n = ref.current.clientWidth; widths.set(name + innerWidth, n); set(n); } };
    read();
    const o = new ResizeObserver(read);
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}

// ---- pages live after the # in the address, like #/habits
// The trail lets Back return to the same spot on the page you came from.
const trail = [location.hash], spots = new Map();
let swapping = false, leaving = 0;
history.scrollRestoration = 'manual';
// Runs on every page change. Returns how far down the new page should be scrolled.
export function moved(oldURL) {
  const from = new URL(oldURL).hash, to = location.hash;
  leaving = 0;
  spots.set(from, scrollY);
  if (swapping) { swapping = false; trail[trail.length - 1] = to; return 0; }
  if (trail.length > 1 && trail[trail.length - 2] === to) { trail.pop(); return spots.get(to) || 0; }
  trail.push(to); return 0;
}
export const parse = () => {
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  return { parts: path.split('/').filter(Boolean), q: new URLSearchParams(query || '') };
};
export const go = (path) => { location.hash = '#' + path; };
export const swap = (path) => { if (location.hash !== '#' + path) { swapping = true; location.replace('#' + path); } };
// A fast double tap would go back twice and leave the app, so the second one is ignored.
export const back = (fallback = '/') => { if (Date.now() - leaving < 800) return; leaving = Date.now(); if (trail.length > 1) history.back(); else swap(fallback); };

// ---- icons
const P = {
  book: '<path d="M12 6.5C10.3 5.2 7.8 4.5 4 4.5V18c3.800 0 6.300.7 8 2 1.700-1.300 4.200-2 8-2V4.500c-3.800 0-6.300.7-8 2zM12 6.500V20"/>',
  server: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.500h.01M8 16.500h.01M12 7.500h4M12 16.500h4"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>',
  shield: '<path d="M12 3l7.500 2.800V11c0 4.800-3.200 8.200-7.500 10-4.300-1.800-7.500-5.200-7.500-10V5.800z"/>',
  flag: '<path d="M6 21V4M6 5h11l-2.500 4L17 13H6"/>',
  school: '<path d="M2.500 9.500L12 5l9.500 4.500L12 14zM6.500 11.500V16c1.500 1.500 3.300 2 5.500 2s4-.5 5.500-2v-4.500M21.500 9.500V15"/>',
  music: '<path d="M9 18V5.500l10-2V16"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
  pen: '<path d="M4 20l1-4.500L16.500 4 20 7.500 8.500 19z"/>',
  chat: '<path d="M4 5h16v11H11l-4.500 4v-4H4z"/>',
  flask: '<path d="M9.500 3.500h5M10.500 3.500V10L5 18.500C4.300 19.700 5 21 6.300 21h11.400c1.300 0 2-1.300 1.300-2.500L13.500 10V3.500M7.500 15.500h9"/>',
  brush: '<path d="M20 4c-5 2-9 6-11 10l2.500 2.500C15.500 14.500 18.500 9.500 20 4zM8 15c-2.500 0-3 2-3 3.500 0 1-.5 1.500-1.500 2 4 .5 7-.5 7-3.500"/>',
  star: '<path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1.100 5.900L12 16.900l-5.300 2.800 1.100-5.900L3.500 9.700l5.900-.8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', x: '<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>',
  left: '<path d="M14.500 6l-6 6 6 6"/>', right: '<path d="M9.500 6l6 6-6 6"/>', down: '<path d="M6 9.500l6 6 6-6"/>', check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  all: '<path d="M12 4l8 4.500-8 4.500-8-4.500zM4 13l8 4.500 8-4.500"/>', none: '<circle cx="12" cy="12" r="8"/>',
  today: '<circle cx="12" cy="13" r="7.500"/><path d="M12 9v4l2.500 1.500M10 3h4"/>',
  habits: '<g fill="currentColor" stroke="none"><rect x="4" y="4" width="4.600" height="4.600" rx="1.300"/><rect x="9.700" y="4" width="4.600" height="4.600" rx="1.300"/><rect x="15.400" y="4" width="4.600" height="4.600" rx="1.300"/><rect x="4" y="9.700" width="4.600" height="4.600" rx="1.300"/><rect x="9.700" y="9.700" width="4.600" height="4.600" rx="1.300"/><rect x="4" y="15.400" width="4.600" height="4.600" rx="1.300"/><rect x="9.700" y="15.400" width="4.600" height="4.600" rx="1.300"/><rect x="15.400" y="15.400" width="4.600" height="4.600" rx="1.300"/></g>',
  todo: '<path d="M3.500 7L5 8.500 8 5.500M3.500 16L5 17.500l3-3M12 7h8.500M12 16h8.500"/>',
  stats: '<path d="M4 17l5-6 4 3.500L20 6"/>',
  gear: '<path d="M4 7.500h9M18.500 7.500H20M4 16.500h1.500M11 16.500h9"/><circle cx="15.750" cy="7.500" r="2.750"/><circle cx="8.250" cy="16.500" r="2.750"/>',
  cup: '<path d="M5 9h11v5.500A4.500 4.500 0 0 1 11.500 19h-2A4.500 4.500 0 0 1 5 14.500zM16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8.500 3.500v2M12.500 3.500v2"/>'
};
export const JOURNEY_ICONS = ['book', 'server', 'code', 'shield', 'flag', 'school', 'music', 'pen', 'chat', 'flask', 'brush', 'star'];
export const Icon = ({ n, s = 22, w = 1.9 }) => html`<svg width=${s} height=${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${w} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: P[n] || P.star }} />`;
export const Flame = ({ s = 16 }) => html`<svg width=${s} height=${s} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M10.5 1.5c.6 3.400 5 5.300 5 10a5.500 5.500 0 0 1-11 0c0-2.300 1.200-3.700 2.300-4.800.1 1.500.7 2.300 1.500 2.500C8 6.200 8.700 3.400 10.500 1.500z"/></svg>`;

export const colorOf = (j) => COLORS[j && j.color] || COLORS.blue;
export const ink = (j) => (j ? colorOf(j).ink : '#CBCBD1');

// ---- small parts
export const Round = ({ n, label, onClick, disabled }) => html`<button type="button" class="round" aria-label=${label} title=${label} onClick=${onClick} disabled=${disabled}><${Icon} n=${n} s=${20} w=${2.3} /></button>`;
export const Back = ({ to = '/', children }) => html`<button type="button" class="backlink" onClick=${() => back(to)}><${Icon} n="left" s=${20} w=${2.4} />${children}</button>`;
export const Stepper = ({ value, less, more, label }) => html`<div class="stepper"><${Round} n="minus" label=${'Less ' + label} onClick=${less} /><span class="num" aria-live="polite">${value}</span><${Round} n="plus" label=${'More ' + label} onClick=${more} /></div>`;
export const Switch = ({ on, set, label }) => html`<button type="button" role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${label} class="switch" onClick=${() => set(!on)}><span /></button>`;

// ---- pop up that slides from the bottom. Escape or tapping outside closes it.
export function Sheet({ title, onClose, children, danger }) {
  const box = useRef(null);
  useEffect(() => {
    const was = document.activeElement;
    const first = box.current.querySelector('button, a, input');
    if (first) first.focus({ preventScroll: true });
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const f = [...box.current.querySelectorAll('button, a, input')].filter((x) => !x.disabled);
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); if (was && was.focus) was.focus({ preventScroll: true }); };
  }, []);
  return html`<div class="shade" onClick=${(e) => { if (e.target === e.currentTarget) onClose(); }}><div class="card sheet" ref=${box} role=${danger ? 'alertdialog' : 'dialog'} aria-modal="true" aria-label=${title}><h2>${title}</h2>${children}</div></div>`;
}
export const Confirm = ({ title, text, yes, no = 'Keep it', onYes, onNo }) => html`<${Sheet} title=${title} onClose=${onNo} danger><p>${text}</p><div class="two"><button type="button" class="btn quiet" onClick=${onNo}>${no}</button><button type="button" class="btn danger" onClick=${onYes}>${yes}</button></div></${Sheet}>`;

// ---- the round start button with the weekly goal ring around it
export function StartRing({ part, color, label, onClick, live }) {
  const c = 2 * Math.PI * 28;
  return html`<button type="button" class="ring" aria-label=${label} onClick=${onClick}><svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="none" stroke="#3F3F45" stroke-width="5"/>${part > 0 && html`<circle cx="32" cy="32" r="28" fill="none" stroke=${color} stroke-width="5" stroke-linecap="round" stroke-dasharray=${Math.min(1, part) * c + ' ' + c} transform="rotate(-90 32 32)"/>`}<circle cx="32" cy="32" r="20.5" fill=${color}/>${live
    ? html`<path d="M32 23v9l5.500 3.500" fill="none" stroke="#141416" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/>`
    : html`<path d="M28 24.500v15l12-7.500z" fill="#141416" stroke="#141416" stroke-width="2" stroke-linejoin="round"/>`}</svg></button>`;
}

// Smooth line through points that never overshoots them.
export function smooth(p) {
  if (!p.length) return '';
  const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? d[0] || 0 : i === p.length - 1 ? d[i - 1] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  let s = 'M' + p[0].map((n) => n.toFixed(1)).join(' ');
  for (let i = 0; i < p.length - 1; i++) {
    const h = (p[i + 1][0] - p[i][0]) / 3;
    s += ' C' + [p[i][0] + h, p[i][1] + m[i] * h, p[i + 1][0] - h, p[i + 1][1] - m[i + 1] * h, p[i + 1][0], p[i + 1][1]].map((n) => n.toFixed(1)).join(' ');
  }
  return s;
}
