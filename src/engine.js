/* Liloword · moteur du jeu (échelle de mots).
   Le même fichier tourne dans l'app et dans la fonction serveur : le serveur revérifie chaque échelle envoyée.
   Règle : passer du mot de départ au mot d'arrivée en changeant une seule lettre à la fois,
   chaque étape étant un mot du dictionnaire (prénoms et noms compris), sans repasser par un mot déjà écrit.
   Chaque mot validé compte pour un coup, même s'il est annulé ensuite ; un niveau a un nombre de coups maximum.
   Chaque niveau existe en plusieurs versions (même longueur, même objectif) : chaque joueur reçoit la sienne. */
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

  /* niveaux.txt : « n DEPART ARRIVEE objectif [DEPART ARRIVEE …] » (les autres versions du niveau),
     puis « #JOURS AAAA-MM-JJ » et « DEPART ARRIVEE objectif » par jour. */
  function parseLevels(text) {
    var out = { levels: [], days: [], epoch: '2026-12-01' }, inDays = false, lines = String(text).split('\n');
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l) continue;
      if (l.indexOf('#JOURS') === 0) { inDays = true; out.epoch = l.split(/\s+/)[1] || out.epoch; continue; }
      if (l.charAt(0) === '#') continue;
      var p = l.split(/\s+/);
      if (inDays) out.days.push({ a: p[0], b: p[1], par: +p[2] });
      else {
        var v = [[p[1], p[2]]];
        for (var j = 4; j + 1 < p.length; j += 2) v.push([p[j], p[j + 1]]);
        out.levels.push({ n: +p[0], a: p[1], b: p[2], par: +p[3], v: v });
      }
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

  /* Rejoue un journal de partie : « DEPART MOT MOT < MOT … » (« < » = annuler le dernier mot).
     Chaque mot validé compte pour un coup, même annulé ensuite. Le dernier mot est l'arrivée et n'apparaît pas avant.
     Renvoie { ok, start, end, moves, undos, chain } ou { ok:false, err, at }. */
  var UNDO = '<';
  function replay(dict, log) {
    var t = Array.isArray(log) ? log : String(log || '').trim().split(/\s+/);
    if (t.length < 2 || t.length > 2 * MAX_COUPS + 2) return { ok: false, err: 'longueur', at: -1 };
    var start = t[0];
    if (typeof start !== 'string' || start.length < MIN || start.length > MAX || !/^[A-Z]+$/.test(start) || !dict.has(start)) return { ok: false, err: 'depart', at: 0 };
    var chain = [start], moves = 0, undos = 0;
    for (var i = 1; i < t.length; i++) {
      var w = t[i];
      if (w === UNDO) {
        if (chain.length < 2 || i === t.length - 1) return { ok: false, err: 'annuler', at: i };
        chain.pop(); undos++;
        continue;
      }
      if (typeof w !== 'string' || w.length !== start.length || !/^[A-Z]+$/.test(w)) return { ok: false, err: 'mot', at: i };
      if (!dict.has(w)) return { ok: false, err: 'inconnu', at: i };
      if (chain.indexOf(w) >= 0) return { ok: false, err: 'repete', at: i };
      if (diff(chain[chain.length - 1], w) < 0) return { ok: false, err: 'lettre', at: i };
      chain.push(w);
      if (++moves > MAX_COUPS) return { ok: false, err: 'longueur', at: i };
    }
    var end = chain[chain.length - 1];
    if (t.indexOf(end) !== t.length - 1) return { ok: false, err: 'apres', at: t.indexOf(end) };   // la partie s'arrête à l'arrivée
    return { ok: true, start: start, end: end, moves: moves, undos: undos, chain: chain };
  }

  /* Étoiles : objectif atteint (ou battu) = 3 ; jusqu'à 2 coups de plus = 2 ; au-delà = 1. */
  function stars(moves, par) { return moves <= par ? 3 : moves <= par + 2 ? 2 : 1; }
  /* Coups permis dans un niveau : l'objectif, plus 3, plus la moitié de l'objectif (2 → 6, 4 → 9, 6 → 12, 9 → 17). */
  function maxMoves(par) { return par + 3 + Math.ceil(par / 2); }

  /* Version d'un niveau pour un joueur : tirée de sa graine (au hasard à la première ouverture de l'appli)
     et du nombre de fois où il a vu la solution de ce niveau (on change alors de version). */
  function mix(a, b, c) {
    var h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13) ^ (b | 0), 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 16) ^ (((c | 0) + 0x632be5ab) | 0), 0x27d4eb2f);
    h ^= h >>> 15;
    return h >>> 0;
  }
  function version(level, seed, t) {   // t = solutions vues : chaque fois, la version suivante (jamais la même deux fois de suite)
    var k = level.v ? level.v.length : 1;
    return k > 1 ? (mix(seed, level.n, 0) + (t || 0)) % k : 0;
  }
  function pick(level, seed, t) {
    var i = version(level, seed, t), p = level.v ? level.v[i] : [level.a, level.b];
    return { n: level.n, a: p[0], b: p[1], par: level.par, vi: i };
  }
  /* La paire (départ, arrivée) est-elle une des versions de ce niveau ? */
  function isVersion(level, a, b) {
    var v = level.v || [[level.a, level.b]];
    for (var i = 0; i < v.length; i++) if (v[i][0] === a && v[i][1] === b) return true;
    return false;
  }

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

  root.LW = { MIN: MIN, MAX: MAX, MAX_COUPS: MAX_COUPS, UNDO: UNDO, norm: norm, parseWords: parseWords, parseLevels: parseLevels, diff: diff,
    check: check, replay: replay, stars: stars, maxMoves: maxMoves, mix: mix, version: version, pick: pick, isVersion: isVersion,
    dayNumber: dayNumber, dayKey: dayKey, daily: daily, Graph: Graph };
})(typeof self !== 'undefined' ? self : globalThis);
