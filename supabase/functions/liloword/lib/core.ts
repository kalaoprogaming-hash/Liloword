// Liloword · outils communs de la fonction : base de données, réponses, limites de requêtes, empreintes, codes.
import postgres from 'https://deno.land/x/postgresjs@v3.4.5/mod.js';

export const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 3, idle_timeout: 20 });
export const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || 'https://kwocfntnpsambrdakjpi.supabase.co';
export const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
/* LILO_DEV=1 : essais sur l'ordinateur (adresses locales et services de test acceptés) ; jamais sur le serveur en ligne */
export const DEV = Deno.env.get('LILO_DEV') === '1';
export const ORIGINS = ['https://kalaoprogaming-hash.github.io', 'https://liloword.com', 'https://www.liloword.com', 'https://liloword.app',
  ...(DEV ? ['http://127.0.0.1:8766', 'http://localhost:8766'] : [])];
export type Body = Record<string, any>;

export function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info, x-lilo-id, x-lilo-cron',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
/* en-têtes de sécurité de chaque réponse : HTTPS imposé, pas d'affichage dans un cadre, pas de devinette du type, pas de référent */
const SECURITY = { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" };
/* « now » : l'heure du serveur, pour que l'appli ne dépende pas de l'horloge du téléphone (vies, défi du jour) */
export const json = (req: Request, status: number, data: Record<string, unknown>) =>
  new Response(JSON.stringify({ ...data, now: Date.now() }), { status, headers: { ...cors(req), ...SECURITY, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/* corps de requête lu par morceaux : au-delà de la limite, on arrête de lire (pas de requête géante gardée en mémoire) */
export const BODY_MAX = 200_000;
export async function readBody(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length') || 0) > BODY_MAX) return null;
  if (!req.body) return '';
  const reader = req.body.getReader(), parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_MAX) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let o = 0;
  for (const x of parts) { all.set(x, o); o += x.byteLength; }
  return new TextDecoder().decode(all);
}

/* ---------- limites de requêtes ---------- */
const hits = new Map<string, number[]>();
/* en mémoire (premier filtre, propre à l'instance) */
export function tooMany(key: string, max: number, ms = 60_000) {
  const now = Date.now(), a = (hits.get(key) || []).filter(x => now - x < ms);
  a.push(now);
  hits.set(key, a);
  if (hits.size > 20_000) hits.clear();
  return a.length > max;
}
/* partagée entre toutes les instances (table Postgres) : pour les opérations sensibles */
export async function limited(key: string, max: number, windowSecs: number): Promise<boolean> {
  const win = Math.floor(Date.now() / 1000 / windowSecs) * windowSecs;   // début de la fenêtre (secondes)
  const [r] = await sql`insert into liloword.ratelimit (key, win, n) values (${key}, ${win}, 1)
                        on conflict (key, win) do update set n = liloword.ratelimit.n + 1 returning n`;
  return r.n > max;
}

/* ---------- empreintes et codes ---------- */
export const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export async function sha256(s: string) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
/* comparaison de deux secrets en temps constant (on compare leurs empreintes, octet par octet, sans s'arrêter au premier écart) */
export async function sameSecret(a: string, b: string) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
export function b64url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(s: string) {
  const t = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i);
  return out;
}
export const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const token = () => b64url(randomBytes(32));
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/* code lisible (sans I, L, O, U) : parrainage (6), code de sauvegarde (12, affiché XXXX-XXXX-XXXX) */
export function code(n: number) {
  const b = randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += CROCKFORD[b[i] & 31];
  return s;
}
export const normCode = (s: unknown) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
export const intIn = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;
export const secsOf = (x: unknown) => intIn(x, 0, 86400) ? x as number : null;
/* adresse du joueur : posée par Cloudflare et la passerelle de Supabase (le joueur ne peut pas la choisir) */
export const ipOf = (req: Request) => (req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') ||
  (req.headers.get('x-forwarded-for') || '').split(',')[0]).trim().slice(0, 64) || 'ip';
export const newSeed = () => (crypto.getRandomValues(new Uint32Array(1))[0] >>> 1) || 1;

/* ---------- réglages gardés dans la base (clés VAPID, jeton du minuteur, mode des classements) ---------- */
const cfg = new Map<string, { v: any; until: number }>();
export async function config(key: string): Promise<any> {
  const hit = cfg.get(key);
  if (hit && hit.until > Date.now()) return hit.v;
  const [r] = await sql`select value from liloword.config where key = ${key}`;
  const v = r ? r.value : null;
  cfg.set(key, { v, until: Date.now() + 60_000 });
  return v;
}
/* poivre : secret du serveur, créé une fois dans la base et jamais envoyé ; les codes de sauvegarde sont gardés en HMAC avec lui */
let pepperKey: CryptoKey | null = null;
async function pepper(): Promise<CryptoKey> {
  if (pepperKey) return pepperKey;
  let p = await config('pepper');
  if (!p || typeof p.v !== 'string') {
    await sql`insert into liloword.config (key, value) values ('pepper', ${sql.json({ v: hex(randomBytes(32).buffer) })}) on conflict (key) do nothing`;
    cfg.delete('pepper');
    p = await config('pepper');
  }
  pepperKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(p.v), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return pepperKey;
}
export async function hmac(s: string) { return 'h1:' + hex(await crypto.subtle.sign('HMAC', await pepper(), new TextEncoder().encode(s))); }

export async function setConfig(key: string, value: unknown) {
  await sql`insert into liloword.config (key, value) values (${key}, ${sql.json(value)}) on conflict (key) do update set value = excluded.value`;
  cfg.delete(key);
}
