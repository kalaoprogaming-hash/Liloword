/* Liloword · moteur du jeu (échelle de mots).
   Le même fichier tourne dans l'app et dans la fonction serveur : le serveur revérifie chaque échelle envoyée.
   Règle : passer du mot de départ au mot d'arrivée en changeant une seule lettre à la fois,
   chaque étape étant un mot du dictionnaire (prénoms et noms compris), sans repasser par un mot déjà écrit. */
(function (root) {
  'use strict';
  var MIN = 4, MAX = 6, MAX_COUPS = 60;

  /* Majuscules sans accents : « Même » → « MEME ». */
  function norm(s) {
    return String(s || '').toUpperCase().replace(/Œ/g, 'OE').replace(/Æ/g, 'AE')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z]/g, '');
  }

  /* Un mot par ligne ; les lignes « # » sont des en-têtes. */
  function parseWords(text) {
    var set = new Set(), lines = String(text).split('\n');
    for (var i = 0; i < lines.length; i++) {
      var w = lines[i].trim();
      if (w && w.charAt(0) !== '#') set.add(w);
    }
    return set;
  }

  /* niveaux.txt : « n DEPART ARRIVEE objectif », puis « #JOURS AAAA-MM-JJ » et « DEPART ARRIVEE objectif » par jour. */
  function parseLevels(text) {
    var out = { levels: [], days: [], epoch: '2026-12-01' }, inDays = false, lines = String(text).split('\n');
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      if (l.indexOf('#JOURS') === 0) { inDays = true; out.epoch = l.split(/\s+/)[1] || out.epoch; continue; }
      if (l.charAt(0) === '#') continue;
      var p = l.split(/\s+/);
      if (inDays) out.days.push({ a: p[0], b: p[1], par: +p[2] });
      else out.levels.push({ n: +p[0], a: p[1], b: p[2], par: +p[3] });
    }
    return out;
  }

  /* Position de l'unique lettre qui change de a à b ; -1 sinon (longueurs différentes, 0 ou plusieurs lettres). */
  function diff(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return -1;
    var at = -1;
    for (var i = 0; i < a.length; i++) {
      if (a.charCodeAt(i) !== b.charCodeAt(i)) { if (at >= 0) return -1; at = i; }
    }
    return at;
  }

  /* Vérifie une échelle complète. Renvoie { ok, moves } ou { ok:false, err, at }. */
  function check(dict, a, b, chain) {
    if (!Array.isArray(chain) || chain.length < 2 || chain.length > MAX_COUPS + 1) return { ok: false, err: 'longueur', at: -1 };
    if (chain[0] !== a) return { ok: false, err: 'depart', at: 0 };
    if (chain[chain.length - 1] !== b) return { ok: false, err: 'arrivee', at: chain.length - 1 };
    var seen = new Set();
    for (var i = 0; i < chain.length; i++) {
      var w = chain[i];
      if (typeof w !== 'string' || w.length !== a.length || !/^[A-Z]+$/.test(w)) return { ok: false, err: 'mot', at: i };
      if (!dict.has(w)) return { ok: false, err: 'inconnu', at: i };
      if (seen.has(w)) return { ok: false, err: 'repete', at: i };
      seen.add(w);
      if (i > 0 && diff(chain[i - 1], w) < 0) return { ok: false, err: 'lettre', at: i };
    }
    return { ok: true, moves: chain.length - 1 };
  }

  /* Étoiles : objectif atteint (ou battu) = 3 ; jusqu'à 2 coups de plus = 2 ; au-delà = 1. */
  function stars(moves, par) { return moves <= par ? 3 : moves <= par + 2 ? 2 : 1; }

  /* Jours comptés en temps universel depuis l'origine du fichier de niveaux. */
  function ymd(d) { return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
  function dayNumber(data, date) {
    var e = data.epoch.split('-').map(Number), d = date || new Date();
    return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(e[0], e[1] - 1, e[2])) / 864e5);
  }
  function dayKey(data, n) {
    var e = data.epoch.split('-').map(Number);
    return ymd(new Date(Date.UTC(e[0], e[1] - 1, e[2]) + n * 864e5));
  }
  function daily(data, n) {
    var k = data.days.length, d = data.days[((n % k) + k) % k];
    return { day: n, key: dayKey(data, n), a: d.a, b: d.b, par: d.par };
  }

  /* Graphe des mots d'une longueur : deux mots sont voisins s'ils ne diffèrent que d'une lettre. */
  function Graph(words, L) {
    this.L = L;
    this.buckets = new Map();
    var self = this;
    words.forEach(function (w) {
      if (w.length !== L) return;
      for (var i = 0; i < L; i++) {
        var k = w.slice(0, i) + '_' + w.slice(i + 1), b = self.buckets.get(k);
        if (b) b.push(w); else self.buckets.set(k, [w]);
      }
    });
  }
  Graph.prototype.neighbors = function (w) {
    var out = [];
    for (var i = 0; i < w.length; i++) {
      var b = this.buckets.get(w.slice(0, i) + '_' + w.slice(i + 1));
      if (b) for (var j = 0; j < b.length; j++) if (b[j] !== w) out.push(b[j]);
    }
    return out;
  };
  /* Plus court chemin de a à b (a peut être hors du graphe) en évitant les mots de « avoid ». */
  Graph.prototype.path = function (a, b, avoid) {
    if (a === b) return [a];
    var prev = new Map([[a, null]]), q = [a];
    for (var h = 0; h < q.length; h++) {
      var w = q[h], nb = this.neighbors(w);
      for (var j = 0; j < nb.length; j++) {
        var v = nb[j];
        if (prev.has(v) || (avoid && avoid.has(v) && v !== b)) continue;
        prev.set(v, w);
        if (v === b) {
          var out = [v], c = w;
          while (c !== null) { out.unshift(c); c = prev.get(c); }
          return out;
        }
        q.push(v);
      }
    }
    return null;
  };

  root.LW = { MIN: MIN, MAX: MAX, MAX_COUPS: MAX_COUPS, norm: norm, parseWords: parseWords, parseLevels: parseLevels, diff: diff,
    check: check, stars: stars, dayNumber: dayNumber, dayKey: dayKey, daily: daily, Graph: Graph };
})(typeof self !== 'undefined' ? self : globalThis);
