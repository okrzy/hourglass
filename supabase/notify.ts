// Hourglass "notify" function. The database decides what to send, this sends it.
// Paste this whole file into Supabase > Edge Functions, in a function named exactly: notify
//
// It takes no input from the outside. It only does work when called with the secret that
// the database made for itself, so a stranger calling it gets a 401 and nothing happens.

const URL_ = Deno.env.get('SUPABASE_URL');
const KEYS = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
const KEY = KEYS.default || Object.values(KEYS)[0] || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

// Only real notification services. Keeps this from being used to call anything else.
const HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

const enc = new TextEncoder();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { out.set(x, i); i += x.length; } return out; };

async function db(name, args) {
  const headers = { 'Content-Type': 'application/json', apikey: KEY };
  if (KEY.startsWith('eyJ')) headers.Authorization = 'Bearer ' + KEY; // older style key
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(args) });
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`${name}: ${text}`), { refused: text.includes('28000') });
  return text ? JSON.parse(text) : null;
}

async function makeKeys(secret) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  await db('push_save_keys', { secret, public_key: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), private_key: await crypto.subtle.exportKey('jwk', pair.privateKey) });
}

// Proves to Apple or Google that this came from the same app the person said yes to (RFC 8292).
async function signature(origin, publicKey, privateKey) {
  const key = await crypto.subtle.importKey('jwk', privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o) => b64(enc.encode(JSON.stringify(o)));
  const text = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: URL_ });
  return `vapid t=${text}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(text)))}, k=${publicKey}`;
}

const hkdf = async (salt, input, info, size) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', input, 'HKDF', false, ['deriveBits']), size * 8));

// Locks the message so only that one device can read it. Apple and Google just pass it along (RFC 8291).
async function lock(text, p256dh, auth) {
  const theirs = un64(p256dh), pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256));
  const base = await hkdf(un64(auth), shared, join(enc.encode('WebPush: info\0'), theirs, mine), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, base, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, base, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body);
}

async function send(item, keys) {
  const to = new URL(item.endpoint);
  if (to.protocol !== 'https:' || !HOSTS.some((h) => h.test(to.hostname))) return 'gone';
  const { title, body, tag, url } = item, timer = tag === 'timer';
  const go = async () => fetch(item.endpoint, {
    method: 'POST',
    headers: { Authorization: await signature(to.origin, keys.public_key, keys.private_key), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: timer ? '600' : '7200', Urgency: 'high' },
    body: await lock(JSON.stringify({ title, body, tag, url }), item.p256dh, item.auth)
  });
  let r = await go().catch(() => null);
  if (!r || r.status === 429 || r.status >= 500) { await new Promise((d) => setTimeout(d, 1500)); r = await go(); } // one more try if they had a hiccup
  if (r.ok) return 'sent';
  console.error(to.hostname, r.status, await r.text());
  return r.status === 404 || r.status === 410 ? 'gone' : 'failed';
}

Deno.serve(async (req) => {
  const reply = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  const secret = req.headers.get('x-push-secret');
  if (req.method !== 'POST' || !secret) return reply(401, { error: 'no' });
  try {
    const { until } = await req.json().catch(() => ({}));
    let work = await db('push_take', { secret });
    if (until && !work.need_keys && !work.items.length) { // a timer is about to end, so wait for the exact moment
      await new Promise((r) => setTimeout(r, Math.min(20000, Math.max(0, until - Date.now() + 100))));
      work = await db('push_take', { secret });
    }
    if (work.need_keys) { await makeKeys(secret); work = await db('push_take', { secret }); }
    const results = await Promise.all(work.items.map((i) => send(i, work).catch((e) => { console.error(e); return 'failed'; })));
    const gone = work.items.filter((_, i) => results[i] === 'gone').map((i) => i.id);
    if (gone.length) await db('push_gone', { secret, ids: gone });
    return reply(200, { sent: results.filter((r) => r === 'sent').length, of: results.length });
  } catch (e) {
    if (e.refused) return reply(401, { error: 'no' });
    console.error(e);
    return reply(500, { error: 'failed' });
  }
});
