// Liloword · parties : progression, niveaux et défis rejoués coup par coup, Course, Duel, classements.
// Anti-triche : la version de chaque niveau est choisie par le serveur (graine du compte), les parties sont rejouées avec
// leurs règles, les niveaux se gagnent dans l'ordre, le temps est mesuré par le serveur, et les comptes suspects
// (trop rapides, trop réguliers, trop de niveaux d'un coup) disparaissent des classements.
import * as LW from '../../_shared/engine.js';
import { BANNED } from '../config.js';
import { sql, json, Body, secsOf, intIn, code, newSeed, config, randomBytes } from './core.ts';
import { devices, type Who } from './auth.ts';
import type { Data } from './data.ts';
import { leaguePoints, referral, giftsOf } from './social.ts';

export const SUSPECT = 3;                  // à partir de 3 alertes, le joueur n'apparaît plus aux classements
const MIN_SECS_PER_MOVE = 0.6;             // un mot = choisir la case, la lettre, valider : impossible en moins de 0,6 s
const BURST = 40;                          // au plus 40 nouveaux niveaux en 10 minutes
const COURSE_SECS = 180, NO_TIME = 2147483647;
export const today = () => LW.dayNumber(new Date());
const minSecs = (moves: number) => Math.max(1, Math.floor(moves * MIN_SECS_PER_MOVE));
function logOf(x: unknown, chain?: unknown): string | null {
  if (typeof x === 'string') return x.trim();
  if (Array.isArray(chain) && chain.every(w => typeof w === 'string')) return chain.join(' ');
  return null;
}
function ends(log: string) { const t = log.split(/\s+/); return { a: t[0], b: t[t.length - 1] }; }

/* ---------- classements : qui y apparaît ---------- */
export async function rankMode(): Promise<string> { return (await config('rank_mode')) || 'tous'; }
/* condition SQL : pas suspect, et compte du bon type (tous, comptes connectés, Google/Facebook seulement) */
function visible(pidCol: any, mode: string) {
  return sql`not exists (select 1 from liloword.suspects s where s.pid = ${pidCol} and s.n >= ${SUSPECT})
    and (${mode} = 'tous' or exists (select 1 from liloword.accounts a where a.pid = ${pidCol} and a.user_id is not null
      and (${mode} = 'comptes' or exists (select 1 from auth.users u where u.id = a.user_id and u.raw_app_meta_data->>'provider' in ('google', 'facebook')))))`;
}

/* ---------- pseudo ---------- */
const RESERVES = ['admin', 'administrateur', 'moderateur', 'liloword', 'kalword', 'kalao', 'groupekalao', 'support', 'oficiel', 'officiel', 'anonyme', 'joueur'];
export function pseudoError(p: unknown): string | null {
  if (typeof p !== 'string') return 'Pseudo manquant.';
  const s = p.trim();
  if (!/^[\p{L}\p{N}_.-]{3,16}$/u.test(s)) return 'De 3 à 16 caractères : lettres, chiffres, point, tiret ou tiret bas.';
  const f = LW.foldPseudo(s);
  if (RESERVES.some(r => f === LW.foldPseudo(r) || f.startsWith('joueur')) || BANNED.some((w: string) => w.length >= 4 ? f.includes(w) : f === w))
    return 'Ce pseudo n’est pas autorisé.';
  return null;
}
export async function setPseudo(req: Request, who: Who, b: Body) {
  const e = pseudoError(b.pseudo);
  if (e) return json(req, 400, { error: e });
  const pseudo = b.pseudo.trim();
  try {
    await sql`insert into liloword.players (pid, pseudo) values (${who.pid}, ${pseudo})
              on conflict (pid) do update set pseudo = excluded.pseudo, updated_at = now()`;
  } catch (err) {
    if (String(err).includes('players_pseudo_key')) return json(req, 409, { error: 'Ce pseudo est déjà pris.' });
    throw err;
  }
  return json(req, 200, { ok: true, pseudo });
}
/* sauvegarde des bonus, bonbons et thèmes : vérifiée avec les prix et plafonds du serveur (les mêmes que l'appli) ;
   une valeur impossible est corrigée, notée pour l'administration, et l'appli reçoit la version corrigée */
export async function save(req: Request, who: Who, b: Body) {
  const txt = JSON.stringify(b.data ?? null);
  if (!b.data || typeof b.data !== 'object' || Array.isArray(b.data) || txt.length > 65536) return json(req, 400, { error: 'sauvegarde invalide' });
  const c = LW.cleanSave(b.data, who.plus, Date.now());
  await sql`insert into liloword.saves (pid, data) values (${who.pid}, ${sql.json(c.save)})
            on conflict (pid) do update set data = excluded.data, updated_at = now()`;
  if (!c.bad.length) return json(req, 200, { ok: true });
  await flag(who.pid, 'inventaire', 'sauvegarde corrigée : ' + c.bad.join(', '), false);
  return json(req, 200, { ok: true, fixed: c.save });
}

/* ---------- anti-triche ---------- */
/* « count » : l'alerte compte pour écarter des classements (parties) ; sinon elle est seulement montrée à l'administration */
export async function flag(pid: string, kind: string, detail: string, count = true) {
  await sql`insert into liloword.flags (pid, kind, detail) values (${pid}, ${kind}, ${detail.slice(0, 300)})`;
  if (!count) return;
  await sql`insert into liloword.suspects (pid, n) values (${pid}, 1)
            on conflict (pid) do update set n = least(liloword.suspects.n + 1, 32000), updated_at = now()`;
}
export async function hidden(pid: string) {
  const [s] = await sql`select n from liloword.suspects where pid = ${pid}`;
  return !!s && s.n >= SUSPECT;
}
/* détection statistique (tous les 25 nouveaux niveaux) : chemin toujours optimal sur les niveaux difficiles,
   jamais d'annulation, et un rythme trop régulier pour un humain */
async function statsCheck(pid: string, d: Data) {
  const rows = await sql`select level, path, words, secs from liloword.levels where pid = ${pid} and level > 300 and secs is not null
                         order by created_at desc limit 60`;
  if (rows.length < 40) return;
  const optimal = rows.filter((r: any) => r.path <= d.levels[r.level - 1].par).length / rows.length;
  const undo = rows.reduce((s: number, r: any) => s + (r.words - r.path), 0);
  const pace = rows.map((r: any) => r.secs / Math.max(1, r.words)), mean = pace.reduce((s: number, x: number) => s + x, 0) / pace.length;
  const cv = Math.sqrt(pace.reduce((s: number, x: number) => s + (x - mean) ** 2, 0) / pace.length) / Math.max(0.01, mean);
  if (optimal >= 0.95 && undo === 0 && mean < 4 && cv < 0.25)
    await flag(pid, 'stats', `${rows.length} niveaux difficiles : ${Math.round(optimal * 100)} % parfaits, aucune annulation, ${mean.toFixed(1)} s par mot (écart ${cv.toFixed(2)})`);
}

/* ---------- progression ---------- */
export async function me(req: Request, who: Who) {
  const [p] = await sql`select pseudo from liloword.players where pid = ${who.pid}`;
  const [s] = await sql`select data from liloword.saves where pid = ${who.pid}`;
  const lv = await sql`select level, path, stars, chain, secs, log, gem, vi from liloword.levels where pid = ${who.pid} order by level`;
  const rv = await sql`select level, n from liloword.reveals where pid = ${who.pid}`;
  const [inv] = await sql`select count(*)::int as n, count(*) filter (where ref_paid)::int as ok from liloword.accounts where referred_by = ${who.pid}`;
  if (who.merged) await totals(who.pid);
  return json(req, 200, {
    pid: who.pid, seed: who.seed, guest: who.guest, merged: !!who.merged, admin: who.admin, plus: who.plus,
    player: p ? { pseudo: p.pseudo } : null, save: s ? LW.cleanSave(s.data, who.plus, Date.now()).save : null, hidden: await hidden(who.pid),
    levels: lv.map((r: any) => [r.level, r.path, r.stars, r.chain, r.secs, r.log || r.chain, r.gem, r.vi]),
    reveals: Object.fromEntries(rv.map((r: any) => [r.level, r.n])),
    ref: { code: who.refCode, invited: inv.n, rewarded: inv.ok }, gifts: await giftsOf(who.pid), devices: await devices(who.pid),
    vapid: (await config('vapid'))?.public || null, rankMode: await rankMode()
  });
}
/* solution vue : la version suivante du niveau devient permise, et ce niveau ne compte plus au classement */
export async function reveal(req: Request, who: Who, b: Body, d: Data) {
  if (!intIn(b.n, 1, d.levels.length)) return json(req, 400, { error: 'niveau inconnu' });
  const [r] = await sql`insert into liloword.reveals (pid, level, n) values (${who.pid}, ${b.n}, 1)
                        on conflict (pid, level) do update set n = least(liloword.reveals.n + 1, 99) returning n`;
  return json(req, 200, { ok: true, n: r.n });
}

type Checked = { ok: boolean; err?: string; path?: number; words?: number; stars?: number; gem?: boolean; vi?: number; chain?: string; log?: string; ranked?: boolean };
async function checkLevel(d: Data, who: Who, n: unknown, log: string | null, reveals?: number): Promise<Checked> {
  if (!intIn(n, 1, d.levels.length)) return { ok: false, err: 'niveau inconnu' };
  if (!log || log.length > 1200) return { ok: false, err: 'partie illisible' };
  const lv = d.levels[(n as number) - 1], e = ends(log), vi = LW.versionIndex(lv, e.a, e.b);
  if (vi < 0) return { ok: false, err: 'pas ce niveau' };
  if (reveals === undefined) {
    const [r] = await sql`select n from liloword.reveals where pid = ${who.pid} and level = ${n as number}`;
    reveals = r ? r.n : 0;
  }
  if (!LW.allowedVersions(lv, who.seed, reveals).has(vi)) return { ok: false, err: 'pas ta version' };
  const r = LW.replay(d.dict, log, LW.replayOpts(lv, vi));
  if (!r.ok) return { ok: false, err: r.err };
  return { ok: true, path: r.path, words: r.moves, stars: LW.stars(r.path, lv.par), gem: LW.gem(r.path, lv.par), vi,
    chain: r.chain.join(' '), log, ranked: !reveals };
}
async function topLevel(pid: string): Promise<number> {
  const [r] = await sql`select coalesce(max(level), 0)::int as m from liloword.levels where pid = ${pid}`;
  return r.m;
}
/* garde la meilleure partie ; renvoie les points de ligue gagnés (étoiles et gemme en plus) */
async function keepLevel(pid: string, n: number, c: Checked, secs: number | null): Promise<number> {
  const [old] = await sql`select stars, gem from liloword.levels where pid = ${pid} and level = ${n}`;
  await sql`insert into liloword.levels (pid, level, path, words, stars, gem, vi, ranked, chain, log, secs)
            values (${pid}, ${n}, ${c.path!}, ${c.words!}, ${c.stars!}, ${c.gem!}, ${c.vi!}, ${c.ranked!}, ${c.chain!}, ${c.log!}, ${secs})
            on conflict (pid, level) do update set
              stars = greatest(liloword.levels.stars, excluded.stars), gem = liloword.levels.gem or excluded.gem,
              ranked = liloword.levels.ranked or excluded.ranked,
              chain = case when excluded.path < liloword.levels.path then excluded.chain else liloword.levels.chain end,
              log = case when excluded.path < liloword.levels.path then excluded.log else liloword.levels.log end,
              words = case when excluded.path < liloword.levels.path then excluded.words else liloword.levels.words end,
              vi = case when excluded.path < liloword.levels.path then excluded.vi else liloword.levels.vi end,
              secs = case when excluded.secs is null then liloword.levels.secs when liloword.levels.secs is null then excluded.secs
                          else least(liloword.levels.secs, excluded.secs) end,
              updated_at = case when excluded.path < liloword.levels.path then now() else liloword.levels.updated_at end,
              path = least(liloword.levels.path, excluded.path)`;
  if (!c.ranked) return 0;
  return Math.max(0, c.stars! - (old ? old.stars : 0)) + (c.gem && !(old && old.gem) ? 2 : 0);
}
export async function totals(pid: string) {
  const mode = await rankMode();
  const [t] = await sql`insert into liloword.totals (pid, stars, levels, gems)
                        select ${pid}, coalesce(sum(stars) filter (where ranked), 0), count(*), count(*) filter (where gem and ranked)
                        from liloword.levels where pid = ${pid}
                        on conflict (pid) do update set stars = excluded.stars, levels = excluded.levels, gems = excluded.gems,
                          updated_at = case when liloword.totals.stars <> excluded.stars or liloword.totals.levels <> excluded.levels then now() else liloword.totals.updated_at end
                        returning stars, levels, gems, updated_at`;
  const [r] = await sql`select count(*)::int + 1 as r from liloword.totals t
                        where (t.stars > ${t.stars} or (t.stars = ${t.stars} and t.levels > ${t.levels})
                           or (t.stars = ${t.stars} and t.levels = ${t.levels} and t.updated_at < ${t.updated_at})) and ${visible(sql`t.pid`, mode)}`;
  return { stars: t.stars, levels: t.levels, gems: t.gems, rank: r.r };
}
async function startLevel(req: Request, who: Who, b: Body, d: Data) {
  if (!intIn(b.n, 1, d.levels.length)) return json(req, 400, { error: 'niveau inconnu' });
  await sql`insert into liloword.starts (pid, kind, ref) values (${who.pid}, 'niveau', ${b.n}) on conflict do nothing`;
  return json(req, 200, { ok: true });
}
export async function submitLevel(req: Request, who: Who, b: Body, d: Data) {
  const n = b.n as number, c = await checkLevel(d, who, n, logOf(b.log, b.chain));
  if (!c.ok) return json(req, 422, { error: 'partie refusée (' + c.err + ')' });
  const top = await topLevel(who.pid);
  if (n > top + 1) return json(req, 409, { error: 'niveau pas encore débloqué' });
  const secs = secsOf(b.secs), min = minSecs(c.words!);
  const [st] = await sql`select extract(epoch from now() - started_at)::int as e from liloword.starts where pid = ${who.pid} and kind = 'niveau' and ref = ${n}`;
  if (st && st.e < min) await flag(who.pid, 'rapide', `niveau ${n} : ${c.words} mots en ${st.e} s (mesuré par le serveur)`);
  else if (secs !== null && secs < min) await flag(who.pid, 'rapide', `niveau ${n} : ${c.words} mots en ${secs} s (selon l'appli)`);
  if (n > top) {
    const [r] = await sql`select count(*)::int as k from liloword.levels where pid = ${who.pid} and created_at > now() - interval '10 minutes'`;
    if (r.k >= BURST) await flag(who.pid, 'cadence', `${r.k + 1} nouveaux niveaux en 10 minutes`);
  }
  const pts = await keepLevel(who.pid, n, c, secs);
  await sql`delete from liloword.starts where pid = ${who.pid} and kind = 'niveau' and ref = ${n}`;
  if (pts) await leaguePoints(who.pid, pts);
  if (n > top && n >= 10) await referral(who.pid);
  if (n > top && n > 300 && n % 25 === 0) await statsCheck(who.pid, d);
  const t = await totals(who.pid);
  return json(req, 200, { ok: true, path: c.path, levelStars: c.stars, gem: c.gem, ranked: c.ranked, stars: t.stars, levels: t.levels,
    gems: t.gems, rank: t.rank, hidden: await hidden(who.pid), points: pts });
}
/* reprise d'une progression faite hors connexion : [[niveau, journal, secondes], …], dans l'ordre des niveaux */
export async function batch(req: Request, who: Who, b: Body, d: Data) {
  if (!Array.isArray(b.levels) || b.levels.length > 300) return json(req, 400, { error: 'paramètres' });
  const items = b.levels.filter((x: any) => Array.isArray(x) && Number.isInteger(x[0])).sort((x: any, y: any) => x[0] - y[0]);
  const rv = new Map((await sql`select level, n from liloword.reveals where pid = ${who.pid}`).map((r: any) => [r.level, r.n]));
  let top = await topLevel(who.pid), ok = 0, refused = 0, fast = 0, pts = 0;
  const errs: string[] = [];
  for (const x of items) {
    const c = await checkLevel(d, who, x[0], typeof x[1] === 'string' ? x[1].trim() : null, rv.get(x[0]) || 0);
    if (!c.ok || x[0] > top + 1) { refused++; if (errs.length < 5) errs.push(x[0] + ' : ' + (c.err || 'ordre')); continue; }
    const secs = secsOf(x[2]);
    if (secs !== null && secs < minSecs(c.words!)) fast++;
    pts += await keepLevel(who.pid, x[0], c, secs);
    top = Math.max(top, x[0]);
    ok++;
  }
  if (fast) await flag(who.pid, 'rapide', `${fast} niveau(x) trop rapide(s) dans une reprise hors connexion`);
  if (pts) await leaguePoints(who.pid, pts);
  if (top >= 10) await referral(who.pid);
  const t = await totals(who.pid);
  return json(req, 200, { ok: true, accepted: ok, refused, errors: errs, stars: t.stars, levels: t.levels, gems: t.gems, rank: t.rank, hidden: await hidden(who.pid) });
}

/* ---------- défi du jour : servi par le serveur le jour même ; le temps compte depuis le « start » du joueur ---------- */
async function secretSeed(): Promise<number> {
  let s = await config('daily_seed');
  if (!s) { s = { v: newSeed() }; await sql`insert into liloword.config (key, value) values ('daily_seed', ${sql.json(s)}) on conflict do nothing`; s = await config('daily_seed') || s; }
  return s.v;
}
export async function dayOf(d: Data, day: number) {
  const [r] = await sql`select a, b, par from liloword.days where day = ${day}`;
  if (r) return { day, key: LW.dayKey(day), a: r.a, b: r.b, par: r.par };
  // au-delà des défis préparés : une partie du réservoir des duels, tirée avec une graine secrète
  const p = d.duel[LW.mix(await secretSeed(), day, 7) % d.duel.length];
  return { day, key: LW.dayKey(day), a: p.a, b: p.b, par: p.par };
}
function dayOk(day: unknown) { const now = today(); return intIn(day, now - 1, now); }
export async function getDay(req: Request, b: Body, d: Data) {
  const day = b.day === undefined ? today() : b.day;
  if (!dayOk(day)) return json(req, 400, { error: 'Ce défi n’est pas disponible.' });
  return json(req, 200, { ok: true, ...(await dayOf(d, day as number)) });
}
export async function start(req: Request, who: Who, b: Body, d: Data) {
  if (b.kind === 'niveau') return await startLevel(req, who, b, d);
  if (!dayOk(b.day)) return json(req, 400, { error: 'Ce défi est terminé.' });
  const [row] = await sql`insert into liloword.daily (pid, day) values (${who.pid}, ${b.day})
                          on conflict (pid, day) do update set day = excluded.day returning started_at, path, secs`;
  return json(req, 200, { ok: true, startedAt: row.started_at, path: row.path, secs: row.secs });
}
async function dayRank(day: number, path: number, secs: number | null, doneAt: Date, mode: string) {
  const s = secs ?? NO_TIME;
  const [r] = await sql`select count(*)::int + 1 as r from liloword.daily x where x.day = ${day} and x.path is not null and x.ranked and (
                          x.path < ${path} or (x.path = ${path} and coalesce(x.secs, ${NO_TIME}) < ${s})
                          or (x.path = ${path} and coalesce(x.secs, ${NO_TIME}) = ${s} and x.done_at < ${doneAt})) and ${visible(sql`x.pid`, mode)}`;
  return r.r;
}
export async function submitDay(req: Request, who: Who, b: Body, d: Data) {
  if (!dayOk(b.day)) return json(req, 400, { error: 'Ce défi est terminé.' });
  const p = await dayOf(d, b.day), log = logOf(b.log, b.chain);
  const r = log && log.length <= 1200 ? LW.replay(d.dict, log, { end: p.b }) : { ok: false, err: 'partie illisible' } as any;
  if (!r.ok || r.start !== p.a) return json(req, 422, { error: 'partie refusée (' + (r.ok ? 'pas ce défi' : r.err) + ')' });
  const chain = r.chain.join(' '), play = secsOf(b.secs), min = minSecs(r.moves), ranked = !b.gave;
  const [st] = await sql`select extract(epoch from now() - started_at)::int as e, path from liloword.daily where pid = ${who.pid} and day = ${b.day}`;
  if (st && st.e < min) await flag(who.pid, 'rapide', `défi ${b.day} : ${r.moves} mots en ${st.e} s (mesuré par le serveur)`);
  else if (play !== null && play < min) await flag(who.pid, 'rapide', `défi ${b.day} : ${r.moves} mots en ${play} s (selon l'appli)`);
  const first = !st || st.path === null;
  // sans départ noté par le serveur, pas de temps mesuré : le résultat compte, mais après tous ceux qui ont un temps
  const [row] = await sql`insert into liloword.daily (pid, day, path, words, secs, chain, log, play_secs, ranked, done_at)
                          values (${who.pid}, ${b.day}, ${r.path}, ${r.moves}, null, ${chain}, ${log}, ${play}, ${ranked}, now())
                          on conflict (pid, day) do update set
                            secs = case when liloword.daily.path is null or excluded.path < liloword.daily.path
                                        then extract(epoch from now() - liloword.daily.started_at)::int else liloword.daily.secs end,
                            chain = case when liloword.daily.path is null or excluded.path < liloword.daily.path then excluded.chain else liloword.daily.chain end,
                            log = case when liloword.daily.path is null or excluded.path < liloword.daily.path then excluded.log else liloword.daily.log end,
                            words = case when liloword.daily.path is null or excluded.path < liloword.daily.path then excluded.words else liloword.daily.words end,
                            play_secs = case when liloword.daily.path is null or excluded.path < liloword.daily.path then excluded.play_secs else liloword.daily.play_secs end,
                            done_at = case when liloword.daily.path is null or excluded.path < liloword.daily.path then now() else liloword.daily.done_at end,
                            ranked = liloword.daily.ranked and excluded.ranked,
                            path = case when liloword.daily.path is null then excluded.path else least(liloword.daily.path, excluded.path) end
                          returning path, secs, done_at, ranked`;
  if (first && ranked) await leaguePoints(who.pid, 3);
  const mode = await rankMode();
  const rank = row.ranked ? await dayRank(b.day, row.path, row.secs, row.done_at, mode) : null;
  const [c] = await sql`select count(*)::int as n from liloword.daily x where x.day = ${b.day} and x.path is not null and x.ranked and ${visible(sql`x.pid`, mode)}`;
  return json(req, 200, { ok: true, path: row.path, secs: row.secs, rank, count: c.n, ranked: row.ranked, hidden: await hidden(who.pid) });
}

/* ---------- Course : le plus de parties en 3 minutes ---------- */
export async function courseStart(req: Request, who: Who) {
  const [r] = await sql`insert into liloword.course (pid, seed) values (${who.pid}, ${newSeed()}) returning id::int as id, seed, started_at`;
  return json(req, 200, { ok: true, id: r.id, seed: r.seed, startedAt: new Date(r.started_at).getTime(), secs: COURSE_SECS });
}
export async function courseSubmit(req: Request, who: Who, b: Body, d: Data) {
  if (!intIn(b.id, 1, 2 ** 52) || !Array.isArray(b.items) || b.items.length > 80) return json(req, 400, { error: 'paramètres' });
  const [run] = await sql`select id::int as id, seed, extract(epoch from now() - started_at)::float as e, score from liloword.course where id = ${b.id} and pid = ${who.pid}`;
  if (!run) return json(req, 404, { error: 'course inconnue' });
  if (run.score !== null) return json(req, 409, { error: 'course déjà comptée' });
  if (run.e > 3600) return json(req, 410, { error: 'course trop ancienne' });
  const set = LW.courseSet(d.course, run.seed, 80);
  let score = 0, solved = 0, moves = 0, clientSecs = 0;
  for (let i = 0; i < b.items.length; i++) {
    const it = b.items[i];
    if (!it) continue;   // partie passée
    const log = typeof it.log === 'string' ? it.log : '', p = d.course[set[i]];
    clientSecs = Math.max(clientSecs, Number(it.t) || 0);
    const r = LW.replay(d.dict, log, { end: p.b });
    if (!r.ok || r.start !== p.a) return json(req, 422, { error: `partie ${i + 1} refusée (${r.ok ? 'pas cette partie' : r.err})` });
    solved++; moves += r.moves;
    score += 10 * LW.stars(r.path, p.par) + 5 * p.par;
  }
  if (clientSecs > COURSE_SECS + 2) return json(req, 422, { error: 'temps dépassé' });
  if (run.e + 5 < Math.min(clientSecs, COURSE_SECS) || moves * MIN_SECS_PER_MOVE > run.e + 5) await flag(who.pid, 'course', `${solved} parties, ${moves} mots en ${Math.round(run.e)} s`);
  await sql`update liloword.course set score = ${score}, solved = ${solved}, done_at = now() where id = ${run.id}`;
  if (score) await leaguePoints(who.pid, Math.min(10, Math.floor(score / 50)));
  const mode = await rankMode();
  const [best] = await sql`select max(score)::int as s from liloword.course where pid = ${who.pid} and done_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`;
  const [r] = await sql`select count(*)::int + 1 as r from (select pid, max(score) as s from liloword.course
                          where score is not null and done_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' group by pid) x
                        where x.s > ${best.s} and ${visible(sql`x.pid`, mode)}`;
  return json(req, 200, { ok: true, score, solved, best: best.s, rank: r.r, hidden: await hidden(who.pid) });
}

/* ---------- Duel : la même échelle pour deux joueurs ---------- */
export async function duelNew(req: Request, who: Who, d: Data) {
  for (let i = 0; i < 5; i++) {
    const p = d.duel[(randomBytes(4).reduce((s: number, x: number) => s * 256 + x, 0)) % d.duel.length], c = code(6);
    try {
      await sql`insert into liloword.duels (code, creator, a, b, par) values (${c}, ${who.pid}, ${p.a}, ${p.b}, ${p.par})`;
      return json(req, 200, { ok: true, code: c, a: p.a, b: p.b, par: p.par });
    } catch (e) { if (!String(e).includes('duels_pkey')) throw e; }
  }
  return json(req, 500, { error: 'code indisponible' });
}
async function duelView(c: string, pid: string | null) {
  const [x] = await sql`select d.code, d.a, d.b, d.par, d.created_at, p.pseudo as creator from liloword.duels d
                        left join liloword.players p on p.pid = d.creator where d.code = ${c}`;
  if (!x) return null;
  const rows = await sql`select coalesce(p.pseudo, 'Joueur ' || upper(substr(md5(r.pid::text), 1, 4))) as pseudo, r.path, r.secs, r.pid = ${pid} as me
                         from liloword.duel_results r left join liloword.players p on p.pid = r.pid
                         where r.code = ${c} and r.path is not null order by r.path, r.secs nulls last, r.done_at limit 50`;
  return { code: x.code, a: x.a, b: x.b, par: x.par, creator: x.creator, results: rows.map((r: any) => ({ pseudo: r.pseudo, path: r.path, secs: r.secs, me: r.me })) };
}
export async function duelGet(req: Request, who: Who | null, b: Body) {
  const c = String(b.code || '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(c)) return json(req, 400, { error: 'code invalide' });
  if (who && b.start) await sql`insert into liloword.duel_results (code, pid) select ${c}, ${who.pid} where exists (select 1 from liloword.duels where code = ${c}) on conflict do nothing`;
  const v = await duelView(c, who ? who.pid : null);
  return v ? json(req, 200, { ok: true, ...v }) : json(req, 404, { error: 'Ce défi n’existe pas.' });
}
export async function duelSubmit(req: Request, who: Who, b: Body, d: Data) {
  const c = String(b.code || '').toUpperCase();
  const [x] = await sql`select a, b, par from liloword.duels where code = ${c}`;
  if (!x) return json(req, 404, { error: 'Ce défi n’existe pas.' });
  const log = logOf(b.log, b.chain), r = log && log.length <= 1200 ? LW.replay(d.dict, log, { end: x.b }) : { ok: false, err: 'partie illisible' } as any;
  if (!r.ok || r.start !== x.a) return json(req, 422, { error: 'partie refusée (' + (r.ok ? 'pas ce défi' : r.err) + ')' });
  await sql`insert into liloword.duel_results (code, pid, path, words, secs, chain, done_at)
            values (${c}, ${who.pid}, ${r.path}, ${r.moves}, null, ${r.chain.join(' ')}, now())
            on conflict (code, pid) do update set
              secs = case when liloword.duel_results.path is null or excluded.path < liloword.duel_results.path
                          then extract(epoch from now() - liloword.duel_results.started_at)::int else liloword.duel_results.secs end,
              chain = case when liloword.duel_results.path is null or excluded.path < liloword.duel_results.path then excluded.chain else liloword.duel_results.chain end,
              words = case when liloword.duel_results.path is null or excluded.path < liloword.duel_results.path then excluded.words else liloword.duel_results.words end,
              done_at = case when liloword.duel_results.path is null or excluded.path < liloword.duel_results.path then now() else liloword.duel_results.done_at end,
              path = case when liloword.duel_results.path is null then excluded.path else least(liloword.duel_results.path, excluded.path) end`;
  return json(req, 200, { ok: true, ...(await duelView(c, who.pid)) });
}

/* ---------- classements ---------- */
export async function top(req: Request, who: Who | null, b: Body) {
  const mode = await rankMode(), pid = who ? who.pid : null;
  const name = (col: any) => sql`coalesce(p.pseudo, 'Joueur ' || upper(substr(md5(${col}::text), 1, 4)))`;
  if (b.board === 'jour') {
    const day = intIn(b.day, today() - 7, today()) ? b.day : today();
    const rows = await sql`select ${name(sql`x.pid`)} as pseudo, x.path, x.secs, x.pid = ${pid} as me
                           from liloword.daily x left join liloword.players p on p.pid = x.pid
                           where x.day = ${day} and x.path is not null and x.ranked and ${visible(sql`x.pid`, mode)}
                           order by x.path, x.secs nulls last, x.done_at limit 50`;
    let mine: Record<string, unknown> | null = null;
    if (pid) {
      const [m] = await sql`select path, secs, done_at, ranked from liloword.daily where pid = ${pid} and day = ${day} and path is not null`;
      if (m) mine = await hidden(pid) ? { path: m.path, secs: m.secs, hidden: true }
        : { path: m.path, secs: m.secs, ranked: m.ranked, rank: m.ranked ? await dayRank(day, m.path, m.secs, m.done_at, mode) : null };
    }
    return json(req, 200, { board: 'jour', day, rows: rows.map((r: any) => ({ pseudo: r.pseudo, path: r.path, secs: r.secs, me: r.me })), mine });
  }
  if (b.board === 'course') {
    const rows = await sql`select ${name(sql`x.pid`)} as pseudo, x.s as score, x.pid = ${pid} as me from (
                             select pid, max(score) as s from liloword.course where score is not null
                               and done_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc' group by pid) x
                           left join liloword.players p on p.pid = x.pid where ${visible(sql`x.pid`, mode)}
                           order by x.s desc limit 50`;
    return json(req, 200, { board: 'course', rows: rows.map((r: any) => ({ pseudo: r.pseudo, score: r.score, me: r.me })) });
  }
  const rows = await sql`select ${name(sql`t.pid`)} as pseudo, t.stars, t.levels, t.gems, t.pid = ${pid} as me
                         from liloword.totals t left join liloword.players p on p.pid = t.pid
                         where t.levels > 0 and ${visible(sql`t.pid`, mode)}
                         order by t.stars desc, t.levels desc, t.updated_at limit 50`;
  let mine: Record<string, unknown> | null = null;
  if (pid) {
    const [m] = await sql`select stars, levels, gems, updated_at from liloword.totals where pid = ${pid} and levels > 0`;
    if (m && await hidden(pid)) mine = { stars: m.stars, levels: m.levels, hidden: true };
    else if (m) {
      const [r] = await sql`select count(*)::int + 1 as r from liloword.totals t where t.levels > 0 and (t.stars > ${m.stars} or (t.stars = ${m.stars} and t.levels > ${m.levels})
                              or (t.stars = ${m.stars} and t.levels = ${m.levels} and t.updated_at < ${m.updated_at})) and ${visible(sql`t.pid`, mode)}`;
      mine = { stars: m.stars, levels: m.levels, gems: m.gems, rank: r.r };
    }
  }
  return json(req, 200, { board: 'etoiles', rows: rows.map((r: any) => ({ pseudo: r.pseudo, stars: r.stars, levels: r.levels, gems: r.gems, me: r.me })), mine });
}

/* ---------- suppression : données Liloword, et le compte Supabase entier s'il ne sert pas à Kalword ---------- */
export async function remove(req: Request, who: Who) {
  // tout ce qui porte l'identifiant du joueur : statistiques, erreurs, messages envoyés, puis le compte (le reste suit par cascade)
  await sql`delete from liloword.events where pid = ${who.pid}`;
  await sql`delete from liloword.errors where pid = ${who.pid}`;
  await sql`delete from liloword.messages where pid = ${who.pid}`;
  await sql`delete from liloword.reports where reporter = ${who.pid}`;
  await sql`delete from liloword.accounts where pid = ${who.pid}`;
  let account = false;
  if (who.uid) {
    const [k] = await sql`select (select count(*) from public.scores where user_id = ${who.uid}) + (select count(*) from public.level_wins where user_id = ${who.uid})
                          + (select count(*) from public.purchases where user_id = ${who.uid}) as n`;
    if (Number(k.n) === 0) { await sql`delete from auth.users where id = ${who.uid}`; account = true; }
  }
  return json(req, 200, { ok: true, account });
}
