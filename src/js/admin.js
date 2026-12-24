/* Liloword · page d'administration : tableau de bord, alertes anti-triche, signalements, messages, erreurs,
   Liloword+, cadeaux, réglage des classements et export de la base. Réservée aux comptes « admin ». */
import { $, el, toast, nf, duree } from './util.js';
import { getId } from './store.js';
import { api, loadAuth, hasSession, N } from './net.js';
if (window.top !== window.self) { document.documentElement.hidden = true; try { window.top.location.replace(location.href); } catch (e) { /* bloqué */ } }

const box = () => $('#ad-box');
function section(title, ...kids) { return el('section', { class: 'ad-sec' }, el('h2', null, title), ...kids); }
function table(rows, cols) {
  if (!rows || !rows.length) return el('p', { class: 'muted' }, 'Rien pour l’instant.');
  return el('div', { class: 'tbl' }, el('table', null, el('thead', null, el('tr', null, cols.map(c => el('th', null, c[0])))),
    el('tbody', null, rows.map(r => el('tr', null, cols.map(c => el('td', null, c[1](r))))))));
}
const when = s => { try { return new Date(s).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); } catch (e) { return s; } };
function call(action, body) { return api('admin', Object.assign({ action }, body || {})); }

async function render() {
  const b = box();
  b.textContent = '';
  const st = await call('stats');
  if (st.status === 403 || st.status === 401) {
    const id = getId();
    b.append(el('h1', { class: 'h-board' }, 'Administration'),
      el('p', null, 'Cette page est réservée à l’administration du jeu, avec un compte connecté (e-mail, Google ou Facebook) : un code de sauvegarde ne suffit pas.'),
      el('p', { class: 'muted' }, id ? 'Code joueur de ce téléphone : ' + id.pid + '. Pour l’autoriser : connecte-toi dans le jeu (Mon compte), puis dans Supabase, mets « admin » à vrai pour ce code dans la table liloword.accounts.' : 'Ouvre d’abord le jeu sur ce téléphone.'));
    return;
  }
  if (st.status !== 200) { b.append(el('p', null, 'Serveur indisponible.')); return; }
  const a = st.accounts, r = st.retention, m = st.misc;
  b.append(el('h1', { class: 'h-board' }, 'Administration'));
  b.append(section('Joueurs',
    el('ul', { class: 'stats' }, [[a.total, 'comptes'], [a.guests, 'invités'], [a.total - a.guests, 'connectés'], [a.new1, 'nouveaux (24 h)'], [a.new7, 'nouveaux (7 j)'],
      [a.dau, 'actifs (24 h)'], [a.wau, 'actifs (7 j)'], [a.mau, 'actifs (30 j)'], [a.plus, 'Liloword+'],
      [r.n ? Math.round(100 * r.d1 / r.n) + ' %' : '—', 'retour J1'], [r.n ? Math.round(100 * r.d7 / r.n) + ' %' : '—', 'retour J7'], [m.push, 'abonnés aux rappels']]
      .map(([v, l]) => el('li', null, el('b', null, typeof v === 'number' ? nf(v) : v), el('span', null, l)))),
    table(st.days, [['Jour', x => String(x.d).slice(0, 10)], ['Joueurs', x => x.players], ['Ouvertures', x => x.opens]])));
  b.append(section('Niveaux les plus ratés (30 jours)', el('p', { class: 'muted' }, 'Pour régler les coups permis et les vies : échecs et solutions vues sur les parties jouées.'),
    table(st.levels, [['Niveau', x => x.n], ['Gagnés', x => x.wins], ['Ratés', x => x.fails], ['Solutions vues', x => x.reveals], ['Indices par victoire', x => x.hints ?? '—']])));
  b.append(section('Installation et vitesse',
    table(st.install, [['Étape', x => x.step], ['Nombre', x => x.n]]),
    el('p', null, 'Chargement (7 jours) : médiane ' + (st.perf.median ?? '—') + ' ms, 90 % sous ' + (st.perf.p90 ?? '—') + ' ms, sur ' + st.perf.n + ' ouvertures.'),
    el('p', { class: 'muted' }, 'Minuteur : ' + (st.tick ? 'dernier passage ' + when(st.tick.at) + ', ' + st.tick.sent + ' rappel(s) envoyé(s)' : 'jamais passé') + '. Défis préparés jusqu’au jour ' + m.last_day + '.')));
  // classements
  const mode = el('select', { id: 'ad-mode' }, [['tous', 'Tous les joueurs'], ['comptes', 'Comptes connectés seulement'], ['social', 'Google et Facebook seulement']]
    .map(([v, t]) => el('option', { value: v, selected: st.rankMode === v }, t)));
  b.append(section('Classements', el('p', null, 'Qui apparaît dans les classements et les ligues :'), mode,
    el('button', { type: 'button', class: 'btn small', onclick: () => call('config', { key: 'rank_mode', value: mode.value }).then(x => toast(x.ok ? 'Enregistré.' : 'Refusé.', x.ok ? 'good' : 'bad')) }, 'Enregistrer')));
  // alertes
  const fl = await call('flags');
  b.append(section('Alertes anti-triche (' + m.hidden + ' compte(s) écarté(s))', table(fl.rows, [['Quand', x => when(x.at)], ['Joueur', x => x.pseudo || x.pid.slice(0, 8)], ['Type', x => x.kind],
    ['Détail', x => x.detail], ['Alertes', x => x.n], ['', x => x.n ? el('button', { type: 'button', class: 'btn small', onclick: () => call('clear', { pid: x.pid }).then(() => { toast('Réintégré.', 'good'); render(); }) }, 'Réintégrer') : '']])));
  // signalements
  const rp = await call('reports');
  b.append(section('Pseudos signalés (' + m.reports + ' à voir)', table(rp.rows, [['Quand', x => when(x.at)], ['Pseudo', x => x.pseudo], ['Signalements', x => x.n], ['Raison', x => x.reason],
    ['', x => x.handled ? 'traité' : el('span', null,
      el('button', { type: 'button', class: 'btn small danger', onclick: () => call('report_done', { id: x.id, rename: true }).then(render) }, 'Retirer le pseudo'),
      el('button', { type: 'button', class: 'btn small', onclick: () => call('report_done', { id: x.id }).then(render) }, 'Garder'))]])));
  // messages
  const ms = await call('messages');
  b.append(section('Messages (' + m.messages + ' à lire)', table(ms.rows, [['Quand', x => when(x.at)], ['Type', x => x.kind], ['De', x => [x.pseudo, x.email].filter(Boolean).join(' · ') || 'anonyme'],
    ['Message', x => x.body], ['', x => x.handled ? 'lu' : el('button', { type: 'button', class: 'btn small', onclick: () => call('message_done', { id: x.id }).then(render) }, 'Lu')]])));
  // Liloword+ et cadeaux
  const ps = el('input', { placeholder: 'Pseudo ou code joueur', id: 'ad-who' }), days = el('input', { type: 'number', value: '30', min: '-3650', max: '3650', id: 'ad-days' });
  const bon = el('input', { type: 'number', value: '50', min: '0', max: '10000', id: 'ad-bon' });
  const amt = el('input', { type: 'number', min: '0', max: '10000000', placeholder: 'Montant reçu (FCFA)', id: 'ad-amount' }), ref = el('input', { placeholder: 'Référence du reçu Mobile Money', maxlength: '80', id: 'ad-ref' });
  const who = () => /^[0-9a-f-]{36}$/.test(ps.value.trim()) ? { pid: ps.value.trim() } : { pseudo: ps.value.trim() };
  b.append(section('Liloword+ et cadeaux', el('p', { class: 'muted' }, 'Après un paiement Mobile Money reçu : activer Liloword+ pour la durée payée. Le montant et la référence du reçu sont gardés (comptabilité).'),
    el('div', { class: 'row' }, ps, days, amt, ref, el('button', { type: 'button', class: 'btn small go', onclick: () => call('plus', Object.assign(who(), { days: +days.value, amount: amt.value === '' ? null : +amt.value, ref: ref.value })).then(x => { toast(x.ok ? 'Liloword+ jusqu’au ' + when(x.until) : x.error, x.ok ? 'good' : 'bad'); if (x.ok) render(); }) }, 'Activer Liloword+ (jours)')),
    el('div', { class: 'row' }, bon, el('button', { type: 'button', class: 'btn small', onclick: () => call('gift', Object.assign(who(), { bonbons: +bon.value, why: 'Cadeau de l’équipe' })).then(x => toast(x.ok ? 'Cadeau envoyé.' : x.error, x.ok ? 'good' : 'bad')) }, 'Offrir des bonbons'))));
  // paiements et journal de l'administration
  const py = await call('payments');
  b.append(section('Paiements Liloword+', table(py.rows, [['Quand', x => when(x.at)], ['Joueur', x => x.pseudo || '—'], ['Jours', x => x.days], ['Montant', x => x.amount === null ? '—' : nf(x.amount) + ' ' + x.currency], ['Référence', x => x.ref || '—']])));
  const lg = await call('log');
  b.append(section('Journal de l’administration', el('p', { class: 'muted' }, 'Chaque action faite ici est notée, avec le compte qui l’a faite.'),
    table(lg.rows, [['Quand', x => when(x.at)], ['Par', x => x.pseudo || '—'], ['Action', x => x.action], ['Détail', x => JSON.stringify(x.detail || {}).slice(0, 120)]])));
  // erreurs
  const er = await call('errors');
  b.append(section('Erreurs de l’appli (14 jours)', table(er.rows, [['Erreur', x => x.msg], ['Fois', x => x.n], ['Dernière', x => when(x.last)], ['Version', x => x.ver]])));
  // export
  b.append(section('Sauvegarde', el('p', null, 'Télécharge une copie de la base du jeu (sans les jetons secrets). À garder dans un endroit privé.'),
    el('button', { type: 'button', class: 'btn small', onclick: exportDb }, 'Télécharger la copie (JSON)')));
  void duree;
}
function exportDb() {
  call('export').then(r => {
    if (r.status !== 200) { toast('Export impossible.', 'bad'); return; }
    const blob = new Blob([JSON.stringify(r.data)], { type: 'application/json' }), a = el('a', { href: URL.createObjectURL(blob), download: 'liloword-' + new Date().toISOString().slice(0, 10) + '.json' });
    document.body.append(a); a.click(); a.remove();
  });
}
(hasSession() ? loadAuth().catch(() => null) : Promise.resolve()).then(() => render());
void N;
