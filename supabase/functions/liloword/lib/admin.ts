// Liloword · administration (page admin.html) : tableau de bord, alertes anti-triche, signalements, messages,
// Liloword+, réglages et export de la base. Réservé aux comptes marqués « admin » dans liloword.accounts, et connectés
// (e-mail, Google, Facebook) : un code de sauvegarde ou un jeton d'invité ne suffit jamais. Chaque action est notée (liloword.admin_log).
import { sql, json, Body, intIn, isUuid, setConfig, config } from './core.ts';
import type { Who } from './auth.ts';

const TABLES = ['accounts', 'players', 'saves', 'levels', 'reveals', 'totals', 'daily', 'days', 'course', 'duels', 'duel_results', 'league',
  'gifts', 'reports', 'messages', 'flags', 'suspects', 'push_subs', 'config', 'events', 'errors', 'payments', 'admin_log'];
const WRITES = ['clear', 'report_done', 'message_done', 'plus', 'gift', 'config', 'export'];
async function log(who: Who, action: string, detail: Record<string, unknown>) {
  await sql`insert into liloword.admin_log (pid, action, detail) values (${who.pid}, ${action}, ${sql.json(detail)})`;
}

async function pidOf(b: Body): Promise<string | null> {
  if (isUuid(b.pid)) return b.pid;
  if (typeof b.pseudo === 'string') {
    const [p] = await sql`select pid from liloword.players where lower(pseudo) = lower(${b.pseudo.trim()})`;
    if (p) return p.pid;
  }
  return null;
}

export async function admin(req: Request, who: Who, b: Body) {
  if (!who.admin || !who.uid) return json(req, 403, { error: 'réservé à l’administration (compte connecté)' });
  if (WRITES.includes(b.action)) {
    const d: Record<string, unknown> = {};
    for (const k of ['pid', 'pseudo', 'id', 'days', 'amount', 'ref', 'key', 'value', 'bonbons', 'hints', 'plusN', 'rename']) if (b[k] !== undefined) d[k] = typeof b[k] === 'string' ? b[k].slice(0, 80) : b[k];
    await log(who, b.action, d);
  }
  switch (b.action) {
    case 'stats': {
      const [acc] = await sql`select count(*)::int as total, count(*) filter (where user_id is null)::int as guests,
                                count(*) filter (where created_at > now() - interval '1 day')::int as new1,
                                count(*) filter (where created_at > now() - interval '7 days')::int as new7,
                                count(*) filter (where seen_at > now() - interval '1 day')::int as dau,
                                count(*) filter (where seen_at > now() - interval '7 days')::int as wau,
                                count(*) filter (where seen_at > now() - interval '30 days')::int as mau,
                                count(*) filter (where plus_until > now())::int as plus
                              from liloword.accounts`;
      const [ret] = await sql`with c as (select pid, (created_at at time zone 'utc')::date as d0 from liloword.accounts
                                         where created_at between now() - interval '38 days' and now() - interval '8 days'),
                                   o as (select distinct pid, (at at time zone 'utc')::date as d from liloword.events where kind = 'open' and at > now() - interval '40 days')
                              select count(*)::int as n,
                                     count(*) filter (where exists (select 1 from o where o.pid = c.pid and o.d = c.d0 + 1))::int as d1,
                                     count(*) filter (where exists (select 1 from o where o.pid = c.pid and o.d = c.d0 + 7))::int as d7 from c`;
      const days = await sql`select (at at time zone 'utc')::date as d, count(distinct pid)::int as players, count(*)::int as opens
                             from liloword.events where kind = 'open' and at > now() - interval '14 days' group by 1 order by 1`;
      const lv = await sql`select n, count(*) filter (where kind = 'lvl_win')::int as wins, count(*) filter (where kind = 'lvl_fail')::int as fails,
                                  count(*) filter (where kind = 'lvl_reveal')::int as reveals, round(avg((v->>'hints')::numeric) filter (where kind = 'lvl_win'), 2) as hints
                           from liloword.events where kind in ('lvl_win', 'lvl_fail', 'lvl_reveal') and at > now() - interval '30 days' and n is not null
                           group by n having count(*) >= 5 order by (count(*) filter (where kind in ('lvl_fail', 'lvl_reveal')))::float / count(*) desc limit 25`;
      const inst = await sql`select v->>'step' as step, count(*)::int as n from liloword.events where kind = 'install' and at > now() - interval '30 days' group by 1`;
      const [perf] = await sql`select percentile_cont(0.5) within group (order by n)::int as median, percentile_cont(0.9) within group (order by n)::int as p90, count(*)::int as n
                               from liloword.events where kind = 'perf' and at > now() - interval '7 days' and n between 0 and 60000`;
      const [misc] = await sql`select (select count(*)::int from liloword.errors where at > now() - interval '7 days') as errors,
                                      (select count(*)::int from liloword.push_subs) as push,
                                      (select count(*)::int from liloword.messages where not handled) as messages,
                                      (select count(*)::int from liloword.reports where not handled) as reports,
                                      (select count(*)::int from liloword.suspects where n >= 3) as hidden,
                                      (select max(day)::int from liloword.days) as last_day`;
      return json(req, 200, { ok: true, accounts: acc, retention: ret, days, levels: lv, install: inst, perf, misc, tick: await config('tick'), rankMode: await config('rank_mode') || 'tous' });
    }
    case 'flags': {
      const rows = await sql`select f.id::int as id, f.at, f.kind, f.detail, f.pid, p.pseudo, coalesce(s.n, 0)::int as n
                             from liloword.flags f left join liloword.players p on p.pid = f.pid left join liloword.suspects s on s.pid = f.pid
                             order by f.at desc limit 100`;
      return json(req, 200, { ok: true, rows });
    }
    case 'clear': {   // réintégrer un joueur écarté des classements
      const pid = await pidOf(b);
      if (!pid) return json(req, 404, { error: 'joueur introuvable' });
      await sql`delete from liloword.suspects where pid = ${pid}`;
      await sql`insert into liloword.flags (pid, kind, detail) values (${pid}, 'reintegre', 'réintégré par l’administration')`;
      return json(req, 200, { ok: true });
    }
    case 'reports': {
      const rows = await sql`select r.id::int as id, r.at, r.pseudo, r.reason, r.handled, r.target, (select count(distinct reporter)::int from liloword.reports x where x.target = r.target and x.pseudo = r.pseudo) as n
                             from liloword.reports r order by r.handled, r.at desc limit 100`;
      return json(req, 200, { ok: true, rows });
    }
    case 'report_done': {
      if (!intIn(b.id, 1, 2 ** 52)) return json(req, 400, { error: 'paramètres' });
      const [r] = await sql`update liloword.reports set handled = true where id = ${b.id} returning target, pseudo`;
      if (r && b.rename) await sql`delete from liloword.players where pid = ${r.target} and pseudo = ${r.pseudo}`;
      if (r) await sql`update liloword.reports set handled = true where target = ${r.target} and pseudo = ${r.pseudo}`;
      return json(req, 200, { ok: true });
    }
    case 'messages': {
      const rows = await sql`select m.id::int as id, m.at, m.kind, m.email, m.body, m.handled, p.pseudo from liloword.messages m left join liloword.players p on p.pid = m.pid
                             order by m.handled, m.at desc limit 100`;
      return json(req, 200, { ok: true, rows });
    }
    case 'message_done': {
      if (!intIn(b.id, 1, 2 ** 52)) return json(req, 400, { error: 'paramètres' });
      await sql`update liloword.messages set handled = true where id = ${b.id}`;
      return json(req, 200, { ok: true });
    }
    case 'plus': {   // Liloword+ après un paiement Mobile Money reçu : montant et référence du reçu notés par le serveur (jamais par l'appli du joueur)
      const pid = await pidOf(b);
      if (!pid || !intIn(b.days, -3650, 3650)) return json(req, 400, { error: 'joueur ou durée invalide' });
      const amount = b.amount === undefined || b.amount === null || b.amount === '' ? null : Number(b.amount);
      if (amount !== null && !intIn(amount, 0, 10_000_000)) return json(req, 400, { error: 'montant invalide (en FCFA, nombre entier)' });
      const ref = typeof b.ref === 'string' ? b.ref.trim().slice(0, 80) : '';
      const [r] = await sql`update liloword.accounts set plus_until = greatest(coalesce(plus_until, now()), now()) + make_interval(days => ${b.days})
                            where pid = ${pid} returning plus_until`;
      await sql`insert into liloword.payments (pid, days, amount, currency, ref, by_pid) values (${pid}, ${b.days}, ${amount}, 'XAF', ${ref || null}, ${who.pid})`;
      await sql`insert into liloword.gifts (pid, kind, payload) values (${pid}, 'plus', ${sql.json({ why: 'Liloword+ activé', days: b.days })})`;
      return json(req, 200, { ok: true, until: r.plus_until });
    }
    case 'payments': {
      const rows = await sql`select y.id::int as id, y.at, y.days, y.amount, y.currency, y.ref, p.pseudo from liloword.payments y
                             left join liloword.players p on p.pid = y.pid order by y.at desc limit 100`;
      return json(req, 200, { ok: true, rows });
    }
    case 'log': {
      const rows = await sql`select l.id::int as id, l.at, l.action, l.detail, p.pseudo from liloword.admin_log l left join liloword.players p on p.pid = l.pid
                             order by l.at desc limit 100`;
      return json(req, 200, { ok: true, rows });
    }
    case 'gift': {
      const pid = await pidOf(b);
      if (!pid) return json(req, 404, { error: 'joueur introuvable' });
      const p = { why: String(b.why || 'Cadeau de l’équipe').slice(0, 80), bonbons: intIn(b.bonbons, 0, 10000) ? b.bonbons : 0, hints: intIn(b.hints, 0, 50) ? b.hints : 0,
        plus: intIn(b.plusN, 0, 50) ? b.plusN : 0 };
      await sql`insert into liloword.gifts (pid, kind, payload) values (${pid}, 'equipe', ${sql.json(p)})`;
      return json(req, 200, { ok: true });
    }
    case 'player': {
      const pid = await pidOf(b);
      if (!pid) return json(req, 404, { error: 'joueur introuvable' });
      const [a] = await sql`select a.pid, a.user_id is not null as compte, a.created_at, a.seen_at, a.plus_until, a.admin, p.pseudo,
                              t.stars, t.levels, t.gems, coalesce(s.n, 0)::int as alertes
                            from liloword.accounts a left join liloword.players p on p.pid = a.pid left join liloword.totals t on t.pid = a.pid
                            left join liloword.suspects s on s.pid = a.pid where a.pid = ${pid}`;
      return json(req, 200, { ok: true, player: a });
    }
    case 'errors': {
      const rows = await sql`select msg, count(*)::int as n, max(at) as last, max(ver) as ver, (array_agg(stack order by at desc))[1] as stack
                             from liloword.errors where at > now() - interval '14 days' group by msg order by n desc limit 50`;
      return json(req, 200, { ok: true, rows });
    }
    case 'config': {
      if (b.key === 'rank_mode' && ['tous', 'comptes', 'social'].includes(b.value)) { await setConfig('rank_mode', b.value); return json(req, 200, { ok: true }); }
      return json(req, 400, { error: 'réglage inconnu' });
    }
    case 'export': {   // copie de sauvegarde (JSON) : sans les empreintes de jetons
      const out: Record<string, unknown> = { at: new Date().toISOString() };
      for (const t of TABLES) {
        if (t === 'events' || t === 'errors') { out[t] = (await sql`select count(*)::int as n from ${sql('liloword.' + t)}`)[0]; continue; }
        const rows = t === 'accounts'
          ? await sql`select pid, user_id, seed, ref_code, referred_by, ref_paid, plus_until, admin, created_at, seen_at from liloword.accounts`
          : t === 'config' ? await sql`select key, case when key in ('vapid', 'cron', 'pepper', 'daily_seed') then '"(secret)"'::jsonb else value end as value from liloword.config`
          : t === 'push_subs' ? await sql`select id, pid, hour, tz, kinds, created_at from liloword.push_subs`
          : await sql`select * from ${sql('liloword.' + t)}`;
        out[t] = rows;
      }
      return json(req, 200, { ok: true, data: out });
    }
    default:
      return json(req, 400, { error: 'action inconnue' });
  }
}
