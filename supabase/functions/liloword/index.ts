// Liloword · fonction serveur : comptes (invités ou Supabase), progression, parties rejouées coup par coup (même moteur que
// l'appli), défi du jour secret, Course, Duel, ligues, parrainage, notifications, définitions, statistiques et administration.
// Données dans le schéma privé « liloword » (projet Supabase partagé avec Kalword), lu par connexion Postgres directe.
import { sql, json, Body, tooMany, limited, ipOf, cors, readBody } from './lib/core.ts';
import { FILES } from './config.js';
import { data } from './lib/data.ts';
import { identify, newGuest, restore, newRecovery, logoutOthers } from './lib/auth.ts';
import * as game from './lib/game.ts';
import * as social from './lib/social.ts';
import * as push from './lib/push.ts';
import { admin } from './lib/admin.ts';

const GETS = ['ping', 'health', 'data', 'top', 'day', 'duel'];
const PUBLIC = ['top', 'day', 'duel', 'def', 'ev', 'err', 'contact', 'guest', 'restore', 'tick'];

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  let b: Body;
  if (req.method === 'GET') {
    // lecture seule : ?op=ping, ?op=health (sonde), ?op=data, ?op=day, ?op=top&board=jour, ?op=duel&code=ABC123
    const q = new URL(req.url).searchParams, day = Number(q.get('day'));
    b = { op: q.get('op') || 'ping', board: q.get('board') || undefined, code: q.get('code') || undefined,
      day: Number.isInteger(day) && q.has('day') ? day : undefined };
    if (!GETS.includes(b.op)) return json(req, 405, { error: 'POST attendu' });
  } else if (req.method === 'POST') {
    const t = await readBody(req);
    if (t === null) return json(req, 413, { error: 'trop volumineux' });
    try { b = JSON.parse(t || '{}'); } catch { return json(req, 400, { error: 'JSON invalide' }); }
    if (!b || typeof b !== 'object') b = {};
  } else return json(req, 405, { error: 'POST attendu' });
  const op = String(b.op || ''), ip = ipOf(req);
  if (op !== 'tick' && tooMany('ip:' + ip, 300)) return json(req, 429, { error: 'trop de requêtes : attends une minute' });
  try {
    if (op === 'ping') return json(req, 200, { ok: true, files: Object.keys(FILES).length });
    if (op === 'health') { const [r] = await sql`select count(*)::int as n from liloword.days`; return json(req, 200, { ok: true, db: true, days: r.n }); }
    if (op === 'tick') return await push.tick(req);
    if (op === 'guest') {
      if (await limited('guest:' + ip, 20, 3600)) return json(req, 429, { error: 'trop de comptes créés depuis ce réseau : réessaie dans une heure' });
      return json(req, 200, { ok: true, ...(await newGuest(b)) });
    }
    if (op === 'restore') {
      // 10 essais par heure et par réseau, et 2 000 par heure en tout (même avec beaucoup d'adresses, deviner un code reste impossible)
      if (await limited('restore:' + ip, 10, 3600) || await limited('restore:tous', 2000, 3600)) return json(req, 429, { error: 'trop d’essais : réessaie dans une heure' });
      const r = await restore(b.code);
      return r ? json(req, 200, { ok: true, ...r }) : json(req, 404, { error: 'Code inconnu.' });
    }
    const d = await data();
    if (!d) return json(req, 503, { error: 'fichiers du jeu indisponibles sur le serveur' });
    if (op === 'data') return json(req, 200, { ok: true, words: d.dict.size, levels: d.levels.length, course: d.course.length, duel: d.duel.length, today: game.today() });
    if (op === 'day') return await game.getDay(req, b, d);
    const who = await identify(req, b).catch(e => { console.error('identité', String(e)); return null; });
    if (who && tooMany('u:' + who.pid, 200)) return json(req, 429, { error: 'trop de requêtes : attends une minute' });
    if (PUBLIC.includes(op)) {
      switch (op) {
        case 'top': return await game.top(req, who, b);
        case 'duel': return await game.duelGet(req, who, b);
        case 'def': return await social.define(req, b, d);
        case 'ev': return await social.events(req, who, b);
        case 'err': return await social.error(req, who, b);
        case 'contact': return await social.contact(req, who, b);
      }
    }
    if (!who) return json(req, 401, { error: 'connexion requise' });
    switch (op) {
      case 'me': return await game.me(req, who);
      case 'pseudo': return await game.setPseudo(req, who, b);
      case 'save': return await game.save(req, who, b);
      case 'reveal': return await game.reveal(req, who, b, d);
      case 'start': return await game.start(req, who, b, d);
      case 'submit': return b.kind === 'jour' ? await game.submitDay(req, who, b, d) : await game.submitLevel(req, who, b, d);
      case 'batch': return await game.batch(req, who, b, d);
      case 'course': return await game.courseStart(req, who);
      case 'course_end': return await game.courseSubmit(req, who, b, d);
      case 'duel_new': return await game.duelNew(req, who, d);
      case 'duel_end': return await game.duelSubmit(req, who, b, d);
      case 'league': return await social.league(req, who);
      case 'claim': return await social.claim(req, who, b);
      case 'report': return await social.report(req, who, b);
      case 'recovery': return json(req, 200, { ok: true, recovery: await newRecovery(who.pid) });
      case 'logout_others': return json(req, 200, { ok: true, gone: await logoutOthers(who) });
      case 'push_on': return await push.subscribe(req, who, b);
      case 'push_off': return await push.unsubscribe(req, who, b);
      case 'push_lives': return await push.livesAt(req, who, b);
      case 'vapid': return json(req, 200, { ok: true, key: (await push.vapid()).public });
      case 'admin': return await admin(req, who, b);
      case 'delete': return await game.remove(req, who);
      default: return json(req, 404, { error: 'opération inconnue' });
    }
  } catch (e) {
    console.error(op, String(e), (e as Error)?.stack);
    return json(req, 500, { error: 'erreur serveur' });
  }
});
