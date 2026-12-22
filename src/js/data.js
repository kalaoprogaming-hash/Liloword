/* Liloword · fichiers du jeu : niveaux (un fichier par monde), mots courants, dictionnaire compact (chargé après l'accueil),
   parties de la Course et des duels (chargées à la demande). */
import * as LW from '../../supabase/functions/_shared/engine.js';
import { C } from './util.js';

export const D = { levels: null, dict: null, common: null, course: null, duel: null };
const graphs = {};
function fetchText(url) { return fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url); return r.text(); }); }

let pLevels = null, pDict = null, pCommon = null, pPools = null;
export function loadLevels() {
  if (!pLevels) pLevels = Promise.all(C.levels.map(fetchText)).then(t => { D.levels = LW.parseLevels(t); return D.levels; }).catch(e => { pLevels = null; throw e; });
  return pLevels;
}
export function loadCommon() {
  if (!pCommon) pCommon = fetchText(C.common).then(t => { D.common = LW.parseWords(t); return D.common; }).catch(e => { pCommon = null; throw e; });
  return pCommon;
}
/* le dictionnaire complet (pour accepter tous les mots, prénoms et noms compris) arrive juste après l'accueil */
export function loadDict() {
  if (!pDict) pDict = fetchText(C.dict).then(t => { D.dict = LW.parseFC(t); return D.dict; }).catch(e => { pDict = null; throw e; });
  return pDict;
}
export function loadPools() {
  if (!pPools) pPools = Promise.all([fetchText(C.course), fetchText(C.duel)]).then(t => { D.course = LW.parsePairs(t[0]); D.duel = LW.parsePairs(t[1]); return D; })
    .catch(e => { pPools = null; throw e; });
  return pPools;
}
export const ready = () => !!(D.levels && D.common);
export function graph(L, full) {
  const k = (full ? 'f' : 'c') + L;
  if (!graphs[k]) graphs[k] = new LW.Graph(full ? D.dict : D.common, L);
  return graphs[k];
}
/* un plus court chemin qui respecte les règles de la partie, par des mots courants si possible */
/* chemin conseillé (indices, solution) : le plus court ; en mots courants quand c'est aussi court, pour ne jamais coûter d'étoile ni de coup */
export function solution(from, g, avoid) {
  const L = from.length, common = LW.solve([graph(L)], from, g, avoid);
  const full = D.dict ? LW.solve([graph(L, true)], from, g, avoid) : null;
  if (common && (!full || common.length <= full.length)) return common;
  return full || common;
}
export function isWord(w) { return D.dict ? D.dict.has(w) : D.common ? D.common.has(w) : false; }
export { LW };
