// The sound, the pop up alert and keeping the screen on.
let audio = null, lock = null, wantLock = false;

// Browsers only allow sound after a tap, so this runs on every tap until it works.
export function unlockSound() {
  const A = window.AudioContext || window.webkitAudioContext;
  if (!A) return;
  audio = audio || new A();
  if (audio.state !== 'running') audio.resume().catch(() => {});
}
export function chime() {
  if (!audio) return;
  [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) => {
    const t = audio.currentTime + i * 0.22, o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 1.2);
  });
}
// Shows right away when the app is open in the background. Uses the same tag as the one from
// Supabase, so if both arrive the second just replaces the first.
export async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title, { body, icon: 'icons/icon-192.png', tag: 'timer' });
  } catch { /* alerts are a bonus, the timer still works */ }
}
export async function keepAwake(on) {
  wantLock = on;
  if (!('wakeLock' in navigator)) return;
  if (!on) { if (lock) { lock.release().catch(() => {}); lock = null; } return; }
  if (lock || document.hidden) return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!wantLock) { l.release().catch(() => {}); return; }
    lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; });
  } catch { /* low battery mode can refuse this */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && wantLock) keepAwake(true); });
