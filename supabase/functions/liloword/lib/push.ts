// Liloword · rappels (Web Push, RFC 8291 et 8292) : défi du jour, série en danger, vies pleines ; entretien de la base.
// Les clés VAPID sont créées par la fonction elle-même et gardées dans la base (liloword.config) : elles ne passent nulle part ailleurs.
import { sql, json, Body, config, setConfig, b64url, unb64url, intIn, randomBytes, sameSecret, DEV } from './core.ts';
import type { Who } from './auth.ts';
import { today } from './game.ts';

const enc = new TextEncoder();
function cat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function hmac(key: Uint8Array, data: Uint8Array) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

export async function vapid(): Promise<{ public: string; private: JsonWebKey }> {
  const v = await config('vapid');
  if (v && v.public && v.private) return v;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const val = { public: b64url(pub), private: await crypto.subtle.exportKey('jwk', kp.privateKey) };
  await sql`insert into liloword.config (key, value) values ('vapid', ${sql.json(val)}) on conflict (key) do nothing`;
  return (await config('vapid')) || val;
}

/* chiffrement du message pour un abonnement (aes128gcm, un seul enregistrement) */
export async function encrypt(p256dh: string, authSecret: string, payload: Uint8Array, salt = randomBytes(16)) {
  const ua = unb64url(p256dh), auth = unb64url(authSecret);
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
  const prkKey = await hmac(auth, secret);
  const ikm = await hmac(prkKey, cat(enc.encode('WebPush: info\0'), ua, as, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(payload, new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);   // 4096
  return cat(salt, rs, new Uint8Array([as.length]), as, ct);
}
async function vapidHeader(endpoint: string) {
  const v = await vapid(), aud = new URL(endpoint).origin;
  const head = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://kalaoprogaming-hash.github.io/Liloword/' })));
  const key = await crypto.subtle.importKey('jwk', v.private, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body)));
  return `vapid t=${head}.${body}.${b64url(sig)}, k=${v.public}`;
}
export async function send(sub: any, msg: Record<string, unknown>): Promise<number> {
  const body = await encrypt(sub.p256dh, sub.auth, enc.encode(JSON.stringify(msg)));
  const r = await fetch(sub.endpoint, { method: 'POST', body,
    headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'normal', Authorization: await vapidHeader(sub.endpoint) } });
  return r.status;
}

/* ---------- abonnements ---------- */
const KINDS = ['jour', 'serie', 'vies'];
/* le serveur n'envoie des rappels qu'aux services de notification des navigateurs (pas à une adresse choisie par le joueur) */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/, /^[a-z0-9.-]+\.push\.apple\.com$/, /^[a-z0-9.-]+\.notify\.windows\.com$/, ...(DEV ? [/^push\.test$/] : [])];
export function pushHostOk(endpoint: string) {
  try { const u = new URL(endpoint); return u.protocol === 'https:' && !u.port && !u.username && PUSH_HOSTS.some(r => r.test(u.hostname)); } catch { return false; }
}
export async function subscribe(req: Request, who: Who, b: Body) {
  const s = b.sub || {}, keys = s.keys || {};
  if (typeof s.endpoint !== 'string' || !pushHostOk(s.endpoint) || s.endpoint.length > 1000 || typeof keys.p256dh !== 'string'
    || typeof keys.auth !== 'string' || keys.p256dh.length > 200 || keys.auth.length > 100) return json(req, 400, { error: 'abonnement invalide' });
  const hour = intIn(b.hour, 0, 23) ? b.hour : 18, tz = intIn(b.tz, -840, 840) ? b.tz : 0;
  const kinds = Array.isArray(b.kinds) ? b.kinds.filter((k: string) => KINDS.includes(k)) : KINDS;
  await sql`insert into liloword.push_subs (pid, endpoint, p256dh, auth, hour, tz, kinds) values (${who.pid}, ${s.endpoint}, ${keys.p256dh}, ${keys.auth}, ${hour}, ${tz}, ${kinds})
            on conflict (endpoint) do update set pid = excluded.pid, p256dh = excluded.p256dh, auth = excluded.auth, hour = excluded.hour, tz = excluded.tz,
              kinds = excluded.kinds, failures = 0`;
  await sql`delete from liloword.push_subs where pid = ${who.pid} and id not in (select id from liloword.push_subs where pid = ${who.pid} order by created_at desc limit 5)`;
  return json(req, 200, { ok: true });
}
export async function unsubscribe(req: Request, who: Who, b: Body) {
  await sql`delete from liloword.push_subs where pid = ${who.pid} and endpoint = ${String(b.endpoint || '')}`;
  return json(req, 200, { ok: true });
}
export async function livesAt(req: Request, who: Who, b: Body) {
  const at = intIn(b.at, Date.now() - 3600e3, Date.now() + 3 * 3600e3) ? new Date(b.at) : null;
  await sql`update liloword.push_subs set lives_full_at = ${at} where pid = ${who.pid}`;
  return json(req, 200, { ok: true });
}

/* ---------- minuteur (pg_cron toutes les 15 minutes) : rappels dus, puis entretien ---------- */
export async function tick(req: Request) {
  const c = await config('cron');
  if (!c || typeof c.token !== 'string' || !(await sameSecret(req.headers.get('x-lilo-cron') || '', c.token))) return json(req, 403, { error: 'interdit' });
  const now = Date.now(), day = today();
  const subs = await sql`select s.*, exists (select 1 from liloword.daily x where x.pid = s.pid and x.day = ${day} and x.path is not null) as done
                         from liloword.push_subs s where s.failures < 5`;
  let sent = 0, gone = 0;
  for (const s of subs) {
    if (!pushHostOk(s.endpoint)) { await sql`delete from liloword.push_subs where id = ${s.id}`; gone++; continue; }
    const hour = new Date(now + s.tz * 60000).getUTCHours(), kinds: string[] = s.kinds || [];
    let msg: Record<string, unknown> | null = null, field = '';
    if (kinds.includes('jour') && hour === s.hour && s.last_jour !== day && !s.done) {
      msg = { title: 'Liloword', body: 'Le défi du jour t’attend : une nouvelle échelle, la même pour tout le monde.', url: './?go=defi', tag: 'jour' };
      field = 'jour';
    } else if (kinds.includes('serie') && hour === Math.min(21, s.hour + 3) && s.last_serie !== day && !s.done) {
      const rows = await sql`select day from liloword.daily where pid = ${s.pid} and path is not null and day < ${day} and day >= ${day - 60} order by day desc`;
      let k = 0;
      for (const r of rows) { if (r.day === day - 1 - k) k++; else break; }
      if (k >= 2) { msg = { title: 'Ta série est en danger', body: `${k} jours d’affilée : joue le défi du jour avant minuit pour la garder.`, url: './?go=defi', tag: 'serie' }; field = 'serie'; }
    } else if (kinds.includes('vies') && s.lives_full_at && new Date(s.lives_full_at).getTime() <= now && now - new Date(s.lives_full_at).getTime() < 2 * 3600e3
      && (!s.last_vies || new Date(s.last_vies) < new Date(s.lives_full_at))) {
      msg = { title: 'Vies pleines', body: 'Tes 5 vies sont revenues : le niveau suivant t’attend.', url: './?go=jouer', tag: 'vies' };
      field = 'vies';
    }
    if (!msg) continue;
    try {
      const st = await send(s, msg);
      if (st === 404 || st === 410) { await sql`delete from liloword.push_subs where id = ${s.id}`; gone++; continue; }
      if (st >= 400) { await sql`update liloword.push_subs set failures = failures + 1 where id = ${s.id}`; continue; }
      sent++;
      if (field === 'jour') await sql`update liloword.push_subs set last_jour = ${day}, failures = 0 where id = ${s.id}`;
      else if (field === 'serie') await sql`update liloword.push_subs set last_serie = ${day}, failures = 0 where id = ${s.id}`;
      else await sql`update liloword.push_subs set last_vies = now(), failures = 0 where id = ${s.id}`;
    } catch (e) { console.error('notification', String(e)); await sql`update liloword.push_subs set failures = failures + 1 where id = ${s.id}`; }
  }
  // entretien : durées de conservation annoncées dans la page de confidentialité
  await sql`delete from liloword.events where at < now() - interval '13 months'`;
  await sql`delete from liloword.errors where at < now() - interval '90 days'`;
  await sql`delete from liloword.messages where at < now() - interval '12 months'`;
  await sql`delete from liloword.reports where at < now() - interval '12 months'`;
  await sql`delete from liloword.ratelimit where win < ${Math.floor(now / 1000) - 2 * 86400}`;
  await sql`delete from liloword.starts where started_at < now() - interval '30 days'`;
  await sql`delete from liloword.course where score is null and started_at < now() - interval '2 days'`;
  await sql`delete from liloword.accounts a where a.user_id is null and a.seen_at < now() - interval '400 days'
            and not exists (select 1 from liloword.levels l where l.pid = a.pid)`;
  await setConfig('tick', { at: now, sent, gone });
  return json(req, 200, { ok: true, sent, gone, subs: subs.length });
}
