// Liloword · ligues de la semaine, parrainage, cadeaux, signalements, messages, statistiques, erreurs et définitions.
import * as LW from '../../_shared/engine.js';
import { sql, json, Body, intIn, limited, ipOf } from './core.ts';
import type { Who } from './auth.ts';
import type { Data } from './data.ts';
import { accents } from './data.ts';

/* ---------- ligues de la semaine : groupes de 30 joueurs du même palier ; les 5 premiers montent, les 5 derniers descendent ---------- */
export const TIERS = ['Bronze', 'Argent', 'Or', 'Saphir', 'Rubis', 'Émeraude', 'Améthyste', 'Diamant'];
const GROUP = 30, UP = 5, DOWN = 5;
async function join(pid: string, week: number) {
  const [cur] = await sql`select tier, grp from liloword.league where week = ${week} and pid = ${pid}`;
  if (cur) return cur;
  let tier = 0;
  const [prev] = await sql`select week, tier, grp, points, updated_at from liloword.league where pid = ${pid} and week < ${week} order by week desc limit 1`;
  if (prev) {
    tier = prev.tier;
    if (prev.week === week - 1) {
      const [r] = await sql`select (select count(*)::int + 1 from liloword.league x where x.week = ${prev.week} and x.tier = ${prev.tier} and x.grp = ${prev.grp}
                                     and (x.points > ${prev.points} or (x.points = ${prev.points} and x.updated_at < ${prev.updated_at}))) as rank,
                                   (select count(*)::int from liloword.league x where x.week = ${prev.week} and x.tier = ${prev.tier} and x.grp = ${prev.grp}) as size`;
      if (prev.points > 0 && r.rank <= UP) tier = Math.min(TIERS.length - 1, prev.tier + 1);
      else if (r.size >= 10 && r.rank > r.size - DOWN) tier = Math.max(0, prev.tier - 1);
    }
  }
  const [g] = await sql`select grp from liloword.league where week = ${week} and tier = ${tier} group by grp having count(*) < ${GROUP} order by grp limit 1`;
  const grp = g ? g.grp : (await sql`select coalesce(max(grp), 0)::int + 1 as g from liloword.league where week = ${week}`)[0].g;
  await sql`insert into liloword.league (week, pid, tier, grp) values (${week}, ${pid}, ${tier}, ${grp}) on conflict do nothing`;
  const [row] = await sql`select tier, grp from liloword.league where week = ${week} and pid = ${pid}`;
  return row;
}
export async function leaguePoints(pid: string, pts: number) {
  const week = LW.weekNumber(new Date());
  await join(pid, week);
  await sql`update liloword.league set points = points + ${pts}, updated_at = now() where week = ${week} and pid = ${pid}`;
}
export async function league(req: Request, who: Who) {
  const week = LW.weekNumber(new Date()), g = await join(who.pid, week);
  const rows = await sql`select coalesce(p.pseudo, 'Joueur ' || upper(substr(md5(l.pid::text), 1, 4))) as pseudo, l.points, l.pid = ${who.pid} as me
                         from liloword.league l left join liloword.players p on p.pid = l.pid
                         where l.week = ${week} and l.tier = ${g.tier} and l.grp = ${g.grp}
                           and not exists (select 1 from liloword.suspects s where s.pid = l.pid and s.n >= 3)
                         order by l.points desc, l.updated_at`;
  const ends = Date.UTC(2026, 10, 30) + (week + 1) * 7 * 864e5;
  return json(req, 200, { ok: true, week, tier: g.tier, name: TIERS[g.tier], up: g.tier < TIERS.length - 1 ? UP : 0, down: g.tier > 0 ? DOWN : 0,
    ends, rows: rows.map((r: any) => ({ pseudo: r.pseudo, points: r.points, me: r.me })) });
}

/* ---------- parrainage : un ami invité qui atteint le niveau 10 fait gagner un cadeau aux deux ---------- */
export const REF_GIFT = { bonbons: 100, hints: 2 };
export async function referral(pid: string) {
  const [r] = await sql`update liloword.accounts set ref_paid = true where pid = ${pid} and referred_by is not null and not ref_paid returning referred_by`;
  if (!r) return;
  await sql`insert into liloword.gifts (pid, kind, payload) values (${pid}, 'parrainage', ${sql.json({ ...REF_GIFT, why: 'Bienvenue : tu as atteint le niveau 10' })}),
                                                                    (${r.referred_by}, 'parrainage', ${sql.json({ ...REF_GIFT, why: 'Ton ami a atteint le niveau 10' })})`;
}
export async function giftsOf(pid: string) {
  const rows = await sql`select id::int as id, kind, payload from liloword.gifts where pid = ${pid} and claimed_at is null order by id limit 20`;
  return rows.map((r: any) => ({ id: r.id, kind: r.kind, ...r.payload }));
}
export async function claim(req: Request, who: Who, b: Body) {
  const ids = Array.isArray(b.ids) ? b.ids.filter((x: unknown) => intIn(x, 1, 2 ** 52)).slice(0, 20) : [];
  const rows = ids.length ? await sql`update liloword.gifts set claimed_at = now() where pid = ${who.pid} and claimed_at is null and id = any(${ids})
                                      returning id::int as id, kind, payload` : [];
  return json(req, 200, { ok: true, gifts: rows.map((r: any) => ({ id: r.id, kind: r.kind, ...r.payload })) });
}

/* ---------- signalement d'un pseudo : 3 signalements de joueurs différents le retirent en attendant l'administration ---------- */
export async function report(req: Request, who: Who, b: Body) {
  if (await limited('report:' + who.pid, 10, 86400)) return json(req, 429, { error: 'Trop de signalements aujourd’hui.' });
  const pseudo = typeof b.pseudo === 'string' ? b.pseudo.trim().slice(0, 16) : '';
  const [t] = await sql`select pid, pseudo from liloword.players where lower(pseudo) = lower(${pseudo})`;
  if (!t) return json(req, 404, { error: 'Pseudo introuvable.' });
  if (t.pid === who.pid) return json(req, 400, { error: 'C’est ton propre pseudo.' });
  await sql`insert into liloword.reports (reporter, target, pseudo, reason) values (${who.pid}, ${t.pid}, ${t.pseudo}, ${String(b.reason || '').slice(0, 200)})`;
  const [c] = await sql`select count(distinct reporter)::int as n from liloword.reports where target = ${t.pid} and pseudo = ${t.pseudo} and not handled`;
  if (c.n >= 3) await sql`delete from liloword.players where pid = ${t.pid} and pseudo = ${t.pseudo}`;
  return json(req, 200, { ok: true });
}

/* ---------- messages (contact, exercice des droits, Liloword+) ---------- */
export async function contact(req: Request, who: Who | null, b: Body) {
  const key = 'contact:' + (who ? who.pid : ipOf(req));
  if (await limited(key, 5, 3600)) return json(req, 429, { error: 'Trop de messages : réessaie dans une heure.' });
  const body = typeof b.body === 'string' ? b.body.trim() : '', email = typeof b.email === 'string' ? b.email.trim().slice(0, 200) : null;
  const kind = ['contact', 'droits', 'plus', 'bug'].includes(b.kind) ? b.kind : 'contact';
  if (body.length < 2 || body.length > 3000) return json(req, 400, { error: 'Message de 2 à 3 000 caractères.' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(req, 400, { error: 'Adresse e-mail invalide.' });
  await sql`insert into liloword.messages (pid, email, kind, body) values (${who ? who.pid : null}, ${email}, ${kind}, ${body})`;
  return json(req, 200, { ok: true });
}

/* ---------- statistiques anonymes et erreurs ---------- */
const KINDS = new Set(['open', 'install', 'tuto', 'lvl_start', 'lvl_win', 'lvl_fail', 'lvl_reveal', 'lvl_quit', 'hint', 'boost', 'shop', 'daily_win',
  'course_end', 'duel_end', 'duel_new', 'notif', 'share', 'perf', 'settings', 'def', 'ad', 'invite', 'zen_win', 'chest', 'combo', 'restore', 'signin']);
export async function events(req: Request, who: Who | null, b: Body) {
  if (await limited('ev:' + ipOf(req), 120, 60)) return json(req, 429, { error: 'trop de requêtes' });
  const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
  const rows: any[] = [];
  for (const x of items) {
    if (!Array.isArray(x) || !KINDS.has(x[0])) continue;
    const v = x[2] && typeof x[2] === 'object' ? x[2] : null, txt = v ? JSON.stringify(v) : '';
    if (txt.length > 400) continue;
    const at = intIn(x[3], Date.now() - 7 * 864e5, Date.now() + 60e3) ? new Date(x[3]) : new Date();
    rows.push({ pid: who ? who.pid : null, kind: x[0], n: intIn(x[1], -1e9, 1e9) ? x[1] : null, v, at });
  }
  if (rows.length) await sql`insert into liloword.events ${sql(rows, 'pid', 'kind', 'n', 'v', 'at')}`;
  return json(req, 200, { ok: true, n: rows.length });
}
export async function error(req: Request, who: Who | null, b: Body) {
  if (await limited('err:' + ipOf(req), 20, 60)) return json(req, 429, { error: 'trop de requêtes' });
  const s = (x: unknown, n: number) => typeof x === 'string' ? x.slice(0, n) : null;
  await sql`insert into liloword.errors (pid, msg, stack, ver, ua, url) values (${who ? who.pid : null}, ${s(b.msg, 500)}, ${s(b.stack, 2000)},
            ${s(b.ver, 40)}, ${s(req.headers.get('user-agent'), 300)}, ${s(b.url, 300)})`;
  return json(req, 200, { ok: true });
}

/* ---------- définitions (Wiktionnaire, CC BY-SA 4.0), gardées 90 jours ---------- */
const SKIP = new Set(['pron', 'm', 'f', 'mf', 'n', 'p', 's', 'réf', 'ref', 'note', 'siècle', 'siècle2', 'date', 'source', 'cf', 'R', 'pc', 'smcp', 'ws',
  'ouvrage', 'lang', 'term', 'info lex', 'lexique', 'nom w pc', 'pron-rég', 'phon', 'msing', 'fsing', 'mplur', 'fplur', 'sp', 'invar', 'équiv-pour', 'au pluriel']);
export function cleanDef(s: string): string {
  let x = s.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
  for (let i = 0; i < 8 && /\{\{[^{}]*\}\}/.test(x); i++) {
    x = x.replace(/\{\{([^{}]*)\}\}/g, (_m, inner: string) => {
      const p = inner.split('|').map(t => t.trim()), name = p[0];
      if (name === 'lien' || name === 'l' || name === 'lien-ancre' || name === 'lien web') return p[1] || '';
      if (name === 'w' || name === 'WP') return p[2] || p[1] || '';
      if (name === 'term' || name === 'info lex' || name === 'lexique' || name === 'figuré' && p.length > 2) return p[1] ? '(' + p[1] + ')' : '';
      if (SKIP.has(name) || /^ébauche/.test(name) || /^fr-/.test(name)) return '';
      if (/^[a-zà-ÿ][a-zà-ÿ -]{1,24}$/.test(name) && (p.length === 1 || (p.length === 2 && p[1] === 'fr')))
        return '(' + name.charAt(0).toUpperCase() + name.slice(1) + ')';
      return '';
    });
  }
  x = x.replace(/\[\[(?:Fichier|Image|File|Catégorie):[^\]]*\]\]/gi, '').replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2').replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/'''?/g, '').replace(/\s+/g, ' ').replace(/\(\s*\)/g, '').replace(/\s+([,.;:])/g, '$1').trim();
  return x.replace(/^[,;:.\s]+/, '');
}
const POS: Record<string, string> = { nom: 'nom', adjectif: 'adjectif', verbe: 'verbe', adverbe: 'adverbe', 'prénom': 'prénom', 'nom propre': 'nom propre',
  'nom de famille': 'nom de famille', interjection: 'interjection', pronom: 'pronom', 'préposition': 'préposition', conjonction: 'conjonction',
  'adjectif numéral': 'nombre', 'locution-phrase': 'expression', onomatopée: 'onomatopée' };
export function parseWikitext(w: string) {
  const out: { pos: string; defs: string[] }[] = [];
  const fr = w.split(/^==\s*\{\{langue\|/m).find(s => s.startsWith('fr}}'));
  if (!fr) return out;
  for (const sec of fr.split(/^===\s*\{\{S\|/m).slice(1)) {
    const name = sec.slice(0, sec.indexOf('|')).trim(), pos = POS[name];
    if (!pos) continue;
    const flex = /\|flexion/.test(sec.slice(0, sec.indexOf('}}')));
    const defs = sec.split('\n').filter(l => /^#(?![*:#])/.test(l)).map(l => cleanDef(l.slice(1))).filter(d => d.length > 2).slice(0, 3);
    if (defs.length) out.push({ pos: flex ? pos + ' (forme)' : pos, defs });
    if (out.length >= 3) break;
  }
  return out;
}
async function wiki(title: string) {
  const u = 'https://fr.wiktionary.org/w/api.php?action=parse&format=json&formatversion=2&prop=wikitext&redirects=1&page=' + encodeURIComponent(title);
  const r = await fetch(u, { headers: { 'User-Agent': 'Liloword/2 (jeu de mots ; https://kalaoprogaming-hash.github.io/Liloword/)', 'Api-User-Agent': 'Liloword/2' } });
  if (!r.ok) return null;
  const j = await r.json();
  return j && j.parse && typeof j.parse.wikitext === 'string' ? { title: j.parse.title as string, text: j.parse.wikitext as string } : null;
}
export async function define(req: Request, b: Body, d: Data) {
  if (await limited('def:' + ipOf(req), 60, 60)) return json(req, 429, { error: 'trop de requêtes' });
  const word = LW.norm(b.w);
  if (!d.dict.has(word)) return json(req, 404, { error: 'mot inconnu' });
  const [c] = await sql`select body from liloword.defs where word = ${word} and fetched_at > now() - interval '90 days'`;
  if (c) return json(req, 200, { ok: true, ...c.body });
  const forms = [...((await accents()).get(word) || []), word.toLowerCase()];
  const entries: any[] = [];
  for (const t of [...new Set(forms)].slice(0, 3)) {
    try {
      const p = await wiki(t);
      if (!p) continue;
      const parts = parseWikitext(p.text);
      if (parts.length) entries.push({ title: p.title, url: 'https://fr.wiktionary.org/wiki/' + encodeURIComponent(p.title), parts });
    } catch (e) { console.error('wiktionnaire', t, String(e)); }
    if (entries.length >= 2) break;
  }
  if (!entries.length) {   // prénoms et noms : avec une majuscule
    const t = word.charAt(0) + word.slice(1).toLowerCase();
    try { const p = await wiki(t); const parts = p ? parseWikitext(p.text) : []; if (parts.length) entries.push({ title: p!.title, url: 'https://fr.wiktionary.org/wiki/' + encodeURIComponent(p!.title), parts }); } catch { /* rien */ }
  }
  const body = { word, entries, source: 'Wiktionnaire', licence: 'CC BY-SA 4.0' };
  await sql`insert into liloword.defs (word, body) values (${word}, ${sql.json(body)}) on conflict (word) do update set body = excluded.body, fetched_at = now()`;
  return json(req, 200, { ok: true, ...body });
}
