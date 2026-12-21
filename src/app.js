/* Liloword · l'application : accueil, niveaux, partie, défi du jour, comptes et classements. */
(function () {
  'use strict';
  var C = self.LILO, LW = self.LW;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var SVGNS = 'http://www.w3.org/2000/svg';
  var SITE = 'https://kalaoprogaming-hash.github.io/Liloword/';

  /* ================= petits outils ================= */
  function append(e, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(e, x); }); return; }
    e.append(c.nodeType ? c : String(c));
  }
  function el(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') e.className = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(e, arguments[i]);
    return e;
  }
  function icon(id, cls) {
    var s = document.createElementNS(SVGNS, 'svg'), u = document.createElementNS(SVGNS, 'use');
    s.setAttribute('class', cls || 'ic');
    s.setAttribute('aria-hidden', 'true');
    u.setAttribute('href', '#' + id);
    s.append(u);
    return s;
  }
  function star(on) { return icon('i-star', on ? 'star-on' : 'star-off'); }
  var KMAP = '02654132104612305625504163';   // A→0 (fraise), B→2 (citron)… : 7 couleurs de bonbons
  function kc(ch) { var i = ch.charCodeAt(0) - 65; return 'k' + (i >= 0 && i < 26 ? KMAP[i] : 0); }
  var HMAX = 15, PMAX = 9;            // indices et rallonges au plus
  var LMAX = 5, REGEN = 20 * 60000;   // 5 vies ; une revient toutes les 20 minutes
  var PLUS = 3;                       // une rallonge ajoute 3 coups
  function plural(n, one, many) { return n + ' ' + (n > 1 ? many : one); }
  function rankTxt(n) { return n === 1 ? '1er' : n + 'e'; }
  function duree(s) {
    if (s === null || s === undefined) return '';
    s = Math.max(0, Math.round(s));
    if (s < 60) return s + ' s';
    var m = Math.floor(s / 60);
    if (m < 60) return m + ' min ' + String(s % 60).padStart(2, '0');
    return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0');
  }
  function mmss(s) {   // chrono : 0:42, 12:05, 1:02:03
    s = Math.max(0, Math.floor(s));
    var m = Math.floor(s / 60), h = Math.floor(m / 60);
    return (h ? h + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
  }
  var fmtDate = null;
  function dateLabel(key) {
    var p = key.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    try { fmtDate = fmtDate || new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' }); return fmtDate.format(d); }
    catch (e) { return key; }
  }

  /* ================= progression locale ================= */
  var KEY = 'liloword-v2', COPY = 'liloword-v2-copie';
  /* le navigateur garde-t-il quelque chose ? (non en navigation privée sur certains téléphones, ou stockage plein) */
  var localOk = (function () { try { localStorage.setItem('liloword-essai', '1'); localStorage.removeItem('liloword-essai'); return true; } catch (e) { return false; } })();
  var state = loadState();
  function readSave(k) {
    try { var s = JSON.parse(localStorage.getItem(k) || 'null'); return s && typeof s === 'object' && s.v === 2 ? s : null; } catch (e) { return null; }
  }
  function loadState() {
    // deux copies sur le téléphone : on prend la plus récente des deux qui se lisent
    var a = readSave(KEY), b = readSave(COPY), s = a && b ? ((b.saved || 0) > (a.saved || 0) ? b : a) : a || b;
    if (!s) s = {};
    s.v = 2;
    if (!s.lv || typeof s.lv !== 'object') s.lv = {};
    if (!s.days || typeof s.days !== 'object') s.days = {};
    if (typeof s.hints !== 'number') s.hints = 3;
    if (typeof s.sound !== 'boolean') s.sound = true;
    if (!Array.isArray(s.pend)) s.pend = [];
    if (!s.chests || typeof s.chests !== 'object') s.chests = {};
    if (typeof s.plus !== 'number') s.plus = 1;
    if (!s.lives || typeof s.lives.n !== 'number') s.lives = { n: LMAX, at: 0 };
    if (typeof s.combo !== 'number') s.combo = 0;
    if (!s.streak || typeof s.streak.n !== 'number') s.streak = { n: 0, last: -9 };
    if (!s.reveal || typeof s.reveal !== 'object') s.reveal = {};
    if (typeof s.invAt !== 'number') s.invAt = 0;
    if (!(s.seed > 0)) s.seed = newSeed();
    if (s.cur && s.cur.mode === 'jour') { s.curDay = s.cur; s.cur = null; }   // un niveau et un défi peuvent attendre en même temps
    return s;
  }
  /* graine du joueur : elle choisit sa version de chaque niveau (tirée au hasard une fois pour toutes) */
  function newSeed() {
    var x = 0;
    try { x = crypto.getRandomValues(new Uint32Array(1))[0]; } catch (e) { x = Math.floor(Math.random() * 4294967296); }
    return (x >>> 1) || 1;
  }
  var warnedLocal = false;
  function persist(sync) {
    state.saved = Date.now();
    var txt = JSON.stringify(state);
    try {
      localStorage.setItem(KEY, txt);
      localStorage.setItem(COPY, txt);
      localOk = true;
    } catch (e) {
      localOk = false;
      if (!warnedLocal) { warnedLocal = true; toast('Ta progression ne peut pas être enregistrée sur ce téléphone (stockage plein ou navigation privée).', 'bad', 7000); }
    }
    if (sync) saveSoon();
  }
  /* demande au navigateur de ne jamais effacer la sauvegarde de lui-même (une seule fois, après une première réussite) */
  function keepForever() {
    if (state.persistAsked || !navigator.storage || !navigator.storage.persist) return;
    state.persistAsked = true;
    navigator.storage.persisted().then(function (p) { return p || navigator.storage.persist(); }).catch(function () { /* pas pris en charge */ });
  }
  function when(ts) {
    var d = new Date(ts), now = new Date(), hm = String(d.getHours()).padStart(2, '0') + '\u00a0h\u00a0' + String(d.getMinutes()).padStart(2, '0');
    return d.toDateString() === now.toDateString() ? 'aujourd’hui à ' + hm : 'le ' + d.getDate() + '/' + (d.getMonth() + 1) + ' à ' + hm;
  }
  function localTxt() {
    if (!localOk) return 'Ce navigateur n’enregistre rien sur le téléphone (navigation privée ?) : connecte-toi pour ne rien perdre.';
    return 'Ta progression est sauvegardée automatiquement sur ce téléphone.';
  }
  function totalStars() { var t = 0; Object.keys(state.lv).forEach(function (k) { t += state.lv[k].s || 0; }); return t; }
  function levelsDone() { return Object.keys(state.lv).length; }
  function nextLevel() {
    for (var n = 1; n <= DATA.levels.length; n++) if (!state.lv[n]) return n;
    return 0;
  }
  function unlocked(n) { return n === 1 || !!state.lv[n] || !!state.lv[n - 1]; }

  /* ================= vies, rallonges, combos et cadeaux ================= */
  var skew = 0;   // heure du serveur moins heure du téléphone (connecté) : changer l'heure du téléphone ne rend pas de vies
  function clock() { return Date.now() + skew; }
  /* les vies revenues avec le temps sont calculées sans rien enregistrer : quand l'heure du serveur arrive, elle corrige tout */
  function lives() {
    var L = state.lives, now = clock(), n = Math.min(LMAX, L.n);
    if (n < LMAX && now > L.at) n = Math.min(LMAX, n + Math.floor((now - L.at) / REGEN));
    return { n: n, at: L.at };
  }
  function nextLifeMs() {
    var L = lives();
    return L.n >= LMAX ? 0 : Math.max(0, state.lives.at + REGEN * (L.n - state.lives.n + 1) - clock());
  }
  /* avant de changer les vies : on garde celles revenues avec le temps */
  function settleLives() {
    var L = state.lives, now = clock();
    if (L.n >= LMAX) { L.n = LMAX; return L; }
    if (now > L.at) {
      var k = Math.floor((now - L.at) / REGEN);
      if (k > 0) { L.n = Math.min(LMAX, L.n + k); L.at = L.n >= LMAX ? now : L.at + k * REGEN; }
    }
    return L;
  }
  function touchInv() { state.invAt = Date.now(); persist(true); }
  function loseLife() {
    var L = settleLives();
    if (L.n >= LMAX) L.at = clock();
    L.n = Math.max(0, L.n - 1);
    state.combo = 0;
    touchInv();
  }
  function give(list) {
    list.forEach(function (g) {
      if (g.k === 'hint') state.hints = Math.min(HMAX, state.hints + g.n);
      else if (g.k === 'plus') state.plus = Math.min(PMAX, state.plus + g.n);
      else if (g.k === 'lives') state.lives = { n: LMAX, at: clock() };
    });
  }
  function giftTxt(list) {
    return list.map(function (g) {
      return g.k === 'hint' ? '+' + plural(g.n, 'indice', 'indices') : g.k === 'plus' ? '+' + plural(g.n, 'rallonge', 'rallonges') : 'vies pleines';
    }).join(', ');
  }
  /* coffre tous les 10 niveaux ; grand coffre à la fin de chaque monde */
  function chestGift(n) { return n % 50 === 0 ? [{ k: 'hint', n: 2 }, { k: 'plus', n: 1 }, { k: 'lives' }] : (n / 10) % 2 ? [{ k: 'hint', n: 1 }] : [{ k: 'plus', n: 1 }]; }
  /* combo : nouveaux niveaux gagnés d'affilée en 3 étoiles */
  function comboGift(c) {
    if (c === 3) return [{ k: 'hint', n: 1 }];
    if (c === 5) return [{ k: 'plus', n: 1 }];
    if (c === 10) return [{ k: 'hint', n: 1 }, { k: 'lives' }];
    if (c > 10 && c % 5 === 0) return [{ k: 'hint', n: 1 }, { k: 'plus', n: 1 }];
    return null;
  }
  function nextCombo(c) { var k = c + 1; while (!comboGift(k)) k++; return k; }
  /* cadeau du défi du jour, selon la série de jours (un calendrier de 7 jours qui recommence) */
  var DAILY_GIFTS = [[{ k: 'hint', n: 1 }], [{ k: 'plus', n: 1 }], [{ k: 'hint', n: 2 }], [{ k: 'lives' }, { k: 'hint', n: 1 }],
    [{ k: 'plus', n: 2 }], [{ k: 'hint', n: 3 }], [{ k: 'hint', n: 3 }, { k: 'plus', n: 2 }, { k: 'lives' }]];
  function dailyGift(n) { return DAILY_GIFTS[(Math.max(1, n) - 1) % 7]; }
  function streakNow() { var s = state.streak; return DATA && s.last >= today().day - 1 ? s.n : 0; }

  /* ================= mots et parties ================= */
  var DATA = null, DICT = null, COMMON = null, graphs = {};
  function fetchText(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }); }
  function loadData() {
    return Promise.all([
      fetchText('mots.txt?d=' + C.dict.slice(0, 12)),
      fetchText('courants.txt?d=' + C.common.slice(0, 12)),
      fetchText('niveaux.txt?d=' + C.levels.slice(0, 12))
    ]).then(function (t) {
      DICT = LW.parseWords(t[0]);
      COMMON = LW.parseWords(t[1]);
      DATA = LW.parseLevels(t[2]);
    });
  }
  function graph(L, full) {
    var k = (full ? 'f' : 'c') + L;
    if (!graphs[k]) graphs[k] = new LW.Graph(full ? DICT : COMMON, L);
    return graphs[k];
  }
  function today() { return LW.daily(DATA, LW.dayNumber(DATA, new Date())); }
  /* un plus court chemin, par des mots courants si possible */
  function solution(from, to, avoid) {
    var L = from.length;
    return graph(L).path(from, to, avoid) || graph(L, true).path(from, to, avoid);
  }

  /* ================= son ================= */
  var actx = null;
  function tone(f, t, d, type, vol) {
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = type || 'triangle';
    o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.06, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(actx.destination);
    o.start(t); o.stop(t + d + 0.02);
  }
  function sound(kind) {
    if (!state.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      var t = actx.currentTime;
      if (kind === 'write') tone(1500, t, 0.035, 'triangle', 0.02);
      else if (kind === 'erase') tone(320, t, 0.09, 'sine', 0.03);
      else if (kind === 'ok') { tone(523, t, 0.09); tone(784, t + 0.07, 0.13); }
      else if (kind === 'bad') tone(165, t, 0.2, 'sawtooth', 0.035);
      else if (kind === 'win') [523, 659, 784, 1047].forEach(function (f, i) { tone(f, t + i * 0.09, 0.24); });
      else if (kind === 'hint') tone(880, t, 0.12, 'sine', 0.04);
    } catch (e) { /* pas de son sur cet appareil */ }
  }
  function buzz() { try { if (navigator.vibrate) navigator.vibrate(25); } catch (e) { /* rien */ } }

  /* ================= navigation ================= */
  var SCREENS = { accueil: 's-home', niveaux: 's-levels', jeu: 's-game', classement: 's-ranks', compte: 's-account' };
  var stack = [], current = '', replacing = false;
  function go(name) { if (location.hash.slice(1) === name) show(name); else location.hash = name; }
  function back(parent) {
    if (stack.length > 1 && stack[stack.length - 2] === parent) history.back();
    else { replacing = true; location.replace('#' + parent); }
  }
  function route() {
    var name = location.hash.slice(1);
    if (!SCREENS[name] || (name === 'jeu' && !G)) {
      name = 'accueil';
      if (location.hash.slice(1) !== name) { replacing = true; location.replace('#' + name); return; }
    }
    if (replacing) { replacing = false; if (stack.length) stack[stack.length - 1] = name; else stack.push(name); }
    else if (stack.length > 1 && stack[stack.length - 2] === name) stack.pop();
    else if (stack[stack.length - 1] !== name) stack.push(name);
    show(name);
  }
  function show(name) {
    if (reloadWhenFree && name !== 'jeu') { location.reload(); return; }
    closeModal();
    if (name !== 'jeu' && current === 'jeu' && G && !G.done) { clockStop(); saveCur(); }
    current = name;
    $$('.screen').forEach(function (s) { s.classList.toggle('on', s.id === SCREENS[name]); });
    if (!DATA) return;
    if (name === 'accueil') renderHome();
    else if (name === 'niveaux') renderLevels();
    else if (name === 'jeu') { renderGame(); clockRun(); }
    else if (name === 'classement') renderRanks();
    else if (name === 'compte') renderAccount();
  }

  /* ================= accueil ================= */
  var DEMOS = [['VOIR', 'SOIR', 'SOIN'], ['MAIN', 'PAIN', 'PAIX'], ['BRAS', 'GRAS', 'GRIS'], ['LOUP', 'LOUE', 'ROUE'], ['CHAT', 'CHAR', 'CHER']];
  var demoI = 0, demoT = 0;
  function renderDemo(anim) {
    var box = $('#demo-ladder');
    if (!box) return;
    var ok = DEMOS.filter(function (d) { return LW.check(DICT, d[0], d[2], d).ok; });
    if (!ok.length) return;
    var d = ok[demoI % ok.length];
    box.textContent = '';
    d.forEach(function (w, i) {
      var pos = i ? LW.diff(d[i - 1], w) : -1;
      var row = el('div', { class: 'demo-word' + (i === 2 ? ' t' : '') + (anim && i ? ' in' : '') });
      for (var k = 0; k < w.length; k++) row.append(el('span', { class: 'tile ' + kc(w[k]) + (k === pos ? ' u' : '') }, w[k]));
      box.append(row);
    });
  }
  function renderHome() {
    var cur = state.cur, n = nextLevel();
    $('#play-sub').textContent = (cur ? 'Reprendre le niveau ' + cur.n : n ? 'Niveau ' + n : 'Tous les niveaux sont finis !') + (state.combo >= 2 ? ' · combo ×' + state.combo : '');
    var d = today(), rec = state.days[d.key], cd = state.curDay, sn = streakNow(), serie = sn > 0 ? ' · série de ' + plural(sn, 'jour', 'jours') : '';
    if (rec && rec.m) { $('#daily-sub').textContent = 'Réussi en ' + plural(rec.m, 'coup', 'coups') + ', objectif ' + d.par + serie; $('#daily-r').textContent = 'fait'; }
    else { $('#daily-sub').textContent = d.a + ' → ' + d.b + ', objectif ' + d.par + serie; $('#daily-r').textContent = cd && cd.n === d.day ? 'en cours' : rec && rec.gave ? 'vu' : ''; }
    renderInv();
    var lr = $('#levels-r'); lr.textContent = '';
    lr.append(star(true), ' ' + totalStars());
    $('#home-foot').textContent = session
      ? (player ? 'Connecté : ' + player.pseudo + '. Ta progression est enregistrée en ligne.' : 'Connecté. Choisis un pseudo dans « Mon compte ».')
      : (localOk ? 'Ta progression est enregistrée sur ce téléphone, même sans compte. Connecte-toi pour la retrouver partout et entrer au classement.'
        : 'Ce navigateur n’enregistre pas la progression (navigation privée ?). Connecte-toi pour ne rien perdre.');
    $('#acc-dot').hidden = !session;
    renderSoundBtn();
    $('#ios-tip').hidden = !(isIOS() && !standalone() && levelsDone() >= 1 && !state.iosTip);
    renderDemo(false);
    clearInterval(demoT);
    demoT = setInterval(function () { if (current === 'accueil' && !document.hidden) { demoI++; renderDemo(true); } }, 4200);
  }
  /* vies (avec le temps avant la prochaine), indices et rallonges, dans les barres du haut */
  function renderInv() {
    var L = lives(), ms = nextLifeMs();
    $$('.js-lives').forEach(function (e) { e.textContent = String(L.n); });
    $$('.js-hints').forEach(function (e) { e.textContent = String(state.hints); });
    $$('.js-plus').forEach(function (e) { e.textContent = String(state.plus); });
    $$('.js-ltimer').forEach(function (e) { e.textContent = L.n < LMAX ? mmss(ms / 1000) : ''; e.hidden = L.n >= LMAX; });
    $$('.js-timer').forEach(function (e) { e.textContent = mmss(ms / 1000); });
  }
  function tick() {
    if (current === 'jeu' && G) { var tm = $('#g-time'); if (tm) tm.textContent = mmss(elapsed() / 1000); }
    renderInv();
  }
  function openNoLives() {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Plus de vies'));
      sh.append(el('div', { class: 'lives-big', 'aria-hidden': 'true' }, icon('i-heart', 'ic fill'), el('b', null, '0')));
      sh.append(el('p', { class: 'line' }, 'Prochaine vie dans ', el('b', { class: 'js-timer' }, mmss(nextLifeMs() / 1000)), '.'));
      sh.append(el('p', null, 'Une vie revient toutes les 20 minutes, jusqu’à 5. Les grands coffres, les combos et le cadeau du défi du jour remplissent aussi tes vies.'));
      var d = today(), done = state.days[d.key] && (state.days[d.key].m || state.days[d.key].gave);
      var act = el('div', { class: 'actions' });
      if (!done) act.append(el('button', { type: 'button', class: 'btn go', onclick: function () { closeModal(); startDaily(); } }, icon('i-cal'), 'Jouer le défi du jour'));
      act.append(el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'OK'));
      sh.append(act);
    });
  }
  function openInventory() {
    openModal(function (sh) {
      var L = lives();
      sh.append(el('h3', { id: 'm-title' }, 'Vies et bonus'));
      sh.append(el('ul', { class: 'inv' },
        el('li', { class: 'k0' }, icon('i-heart', 'ic fill'), el('b', null, L.n + '/' + LMAX),
          el('span', null, L.n < LMAX ? ['Vies : la prochaine revient dans ', el('b', { class: 'js-timer' }, mmss(nextLifeMs() / 1000)), '. '] : 'Vies : c’est plein. ',
            'Rater un niveau, le recommencer ou voir sa solution en coûte une.')),
        el('li', { class: 'k2' }, icon('i-bulb'), el('b', null, String(state.hints)), el('span', null, 'Indices : l’ampoule montre la lettre à changer, puis la nouvelle lettre.')),
        el('li', { class: 'k3' }, icon('i-plus3'), el('b', null, String(state.plus)), el('span', null, 'Rallonges : 3 coups de plus dans un niveau, même quand ils sont tous joués.')),
        el('li', { class: 'k1' }, icon('i-flame'), el('b', null, '×' + state.combo), el('span', null, 'Combo : nouveaux niveaux d’affilée en 3 étoiles. Prochain cadeau à ×' + nextCombo(state.combo) + '.')),
        el('li', { class: 'k4' }, icon('i-cal'), el('b', null, String(streakNow())), el('span', null, 'Série du défi du jour : un cadeau chaque jour, un grand cadeau le 7e jour.'))));
      sh.append(el('p', { class: 'muted' }, 'Coffres : un tous les 10 niveaux sur la carte, et un grand coffre à la fin de chaque monde.'));
      sh.append(el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn go', onclick: closeModal }, 'OK')));
    });
  }
  function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function standalone() { return navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches); }
  function renderSoundBtn() {
    var b = $('#btn-sound');
    b.textContent = '';
    b.append(icon(state.sound ? 'i-sound' : 'i-mute'));
    b.setAttribute('aria-label', state.sound ? 'Couper le son' : 'Remettre le son');
  }

  /* ================= niveaux ================= */
  var WORLDS = [
    ['Village Bonbon', '#ff7aa8'], ['Plage Sucrée', '#f6a821'], ['Forêt Menthe', '#22b8a0'], ['Lac Myrtille', '#4d8bff'],
    ['Colline Caramel', '#d9893f'], ['Jardin Fraise', '#f0516f'], ['Grotte Réglisse', '#7b6a8f'], ['Île Citron', '#e0b000'],
    ['Vallée Pistache', '#72b33a'], ['Montagne Glacée', '#3fb0e6'], ['Désert Miel', '#e8933a'], ['Volcan Cannelle', '#e0613f'],
    ['Prairie Guimauve', '#e77fbf'], ['Rivière Sirop', '#2f9fbf'], ['Château Chocolat', '#8d5a3b'], ['Marais Pomme', '#4fb35f'],
    ['Ciel Nuage', '#64a9e8'], ['Port Praline', '#c2705a'], ['Palais Sucre d’orge', '#e5446d'], ['Royaume Étoile', '#9b5de5']
  ];
  var PER = 50, STEP = 112, worldObs = null;
  function worldOf(n) { return Math.floor((n - 1) / PER); }
  function nodeX(i) { return 50 + 30 * Math.sin(i * 0.9); }
  function renderLevels() {
    var list = $('#lv-list'), sc = $('#lv-scroll'), next = nextLevel(), total = 0, nw = Math.ceil(DATA.levels.length / PER);
    list.textContent = '';
    if (worldObs) worldObs.disconnect();
    worldObs = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) fillWorld(e.target); });
    }, { root: sc, rootMargin: '1200px 0px' }) : null;
    for (var w = 0; w < nw; w++) {
      var from = w * PER + 1, to = Math.min(DATA.levels.length, from + PER - 1), got = 0;
      for (var n = from; n <= to; n++) if (state.lv[n]) got += state.lv[n].s;
      total += got;
      var W = WORLDS[w % WORLDS.length];
      var sec = el('section', { class: 'world', 'data-w': w, 'aria-label': 'Monde ' + (w + 1) + ' : ' + W[0] });
      sec.style.setProperty('--wc', W[1]);
      var trail = el('div', { class: 'trail' });
      trail.style.height = ((to - from + 1) * STEP + 40) + 'px';
      sec.append(el('div', { class: 'world-head' }, el('span', { class: 'wn' }, 'Monde ' + (w + 1)), el('b', null, W[0]),
        el('span', { class: 'ws' }, star(true), got + '/' + (to - from + 1) * 3)), trail);
      list.append(sec);
      if (worldObs) worldObs.observe(sec); else fillWorld(sec);
    }
    var t = $('#lv-total');
    t.textContent = '';
    t.append(star(true), ' ' + total);
    renderInv();
    var target = next || DATA.levels.length, ws = list.children[worldOf(target)];
    if (ws) {
      fillWorld(ws);
      if (ws.previousElementSibling) fillWorld(ws.previousElementSibling);
      setTimeout(function () {
        var b = ws.querySelector('[data-level="' + target + '"]');
        if (b) sc.scrollTop += b.getBoundingClientRect().top - sc.getBoundingClientRect().top - sc.clientHeight / 2;
      }, 0);
    }
  }
  /* un monde ne se dessine que quand il approche de l'écran : 1 000 niveaux restent fluides */
  function fillWorld(sec) {
    if (!sec || sec.dataset.ok) return;
    sec.dataset.ok = '1';
    var w = +sec.dataset.w, from = w * PER + 1, to = Math.min(DATA.levels.length, from + PER - 1), trail = sec.querySelector('.trail');
    var next = nextLevel(), h = (to - from + 1) * STEP + 40, d = '';
    for (var n = from; n <= to; n++) {
      var i = n - from, x = nodeX(i), y = 46 + i * STEP;
      d += (i ? ' L' : 'M') + x.toFixed(1) + ' ' + y;
      var rec = state.lv[n], open = unlocked(n), st = el('span', { class: 'st', 'aria-hidden': 'true' });
      if (rec) for (var k = 0; k < 3; k++) st.append(star(k < rec.s));
      else if (!open) st.append(icon('i-lock', 'ic lk'));
      var b = el('button', {
        type: 'button', class: 'lv' + (rec ? ' done' : '') + (n === next ? ' next' : ''), 'data-level': n, disabled: !open,
        'aria-label': 'Niveau ' + n + (rec ? ', ' + plural(rec.s, 'étoile', 'étoiles') : open ? '' : ', verrouillé')
      }, el('span', { class: 'n' }, String(n)), st, n === next ? el('span', { class: 'pin', 'aria-hidden': 'true' }, 'Toi') : null);
      b.style.left = x + '%';
      b.style.top = y + 'px';
      trail.append(b);
      if (n % 10 === 0) {
        var c = el('span', { class: 'chest' + (state.chests[n] ? ' open' : ''), title: state.chests[n] ? 'Coffre ouvert' : 'Coffre : réussis le niveau ' + n }, icon('i-gift'));
        c.style.left = (x > 50 ? x - 24 : x + 24) + '%';
        c.style.top = y + 'px';
        trail.append(c);
      }
    }
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'road');
    svg.setAttribute('viewBox', '0 0 100 ' + h);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    ['bed', 'dash'].forEach(function (cls) {
      var p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('class', cls);
      p.setAttribute('d', d);
      svg.append(p);
    });
    trail.prepend(svg);
  }

  /* ================= la partie ================= */
  var G = null;
  /* la version du niveau pour ce joueur (ou celle de la partie en cours, si elle est toujours valable) */
  function levelPair(n, cur) {
    var lv = DATA.levels[n - 1];
    if (cur && cur.a && LW.isVersion(lv, cur.a, cur.b)) return { n: n, a: cur.a, b: cur.b, par: lv.par };
    if (cur && !cur.a) return { n: n, a: lv.a, b: lv.b, par: lv.par };   // partie commencée avant les versions personnelles
    return LW.pick(lv, state.seed, state.reveal[n] || 0);
  }
  function newGame(mode, n, cur) {
    var p = mode === 'niveau' ? levelPair(n, cur) : LW.daily(DATA, n);
    G = {
      mode: mode, n: n, key: mode === 'jour' ? p.key : null, a: p.a, b: p.b, par: p.par, L: p.a.length,
      max: mode === 'niveau' ? LW.maxMoves(p.par) : LW.MAX_COUPS, extra: 0, moves: 0,
      log: [p.a], chain: [p.a], changed: [-1], draft: p.a.split(''), sel: -1, hint: null,
      done: false, won: false, failed: false, gaveUp: false,
      t0: (cur && cur.t0) || Date.now(), act: (cur && cur.act) || 0, run: 0
    };
    var log = cur && (cur.log || cur.chain);
    if (Array.isArray(log)) {
      for (var i = 1; i < log.length; i++) {
        var w = log[i];
        if (w === LW.UNDO) { if (G.chain.length > 1) { G.chain.pop(); G.changed.pop(); G.log.push(w); } continue; }
        var pos = LW.diff(G.chain[G.chain.length - 1], w);
        if (pos < 0 || !DICT.has(w) || G.chain.indexOf(w) >= 0 || w === G.b) break;
        G.chain.push(w); G.changed.push(pos); G.log.push(w); G.moves++;
      }
      G.draft = G.chain[G.chain.length - 1].split('');
    }
    if (cur && cur.extra > 0) { G.extra = cur.extra; G.max += cur.extra; }
    if (G.moves >= G.max) G.max = G.moves + 1;   // partie commencée avec les anciennes règles : encore un coup
    saveCur();
  }
  /* la partie en cours est enregistrée à chaque coup : un niveau et un défi du jour peuvent attendre */
  function saveCur() {
    if (!G) return;
    var c = G.done ? null : { mode: G.mode, n: G.n, a: G.a, b: G.b, log: G.log.slice(), t0: G.t0, act: Math.round(elapsed()), extra: G.extra };
    if (G.mode === 'niveau') state.cur = c; else state.curDay = c;
    persist(false);
  }
  function hasMoves(c) { return !!c && ((c.log && c.log.length > 1) || (c.chain && c.chain.length > 1)); }
  /* chrono de la partie : il ne tourne que quand la partie est à l'écran */
  function elapsed() { return G ? G.act + (G.run ? Date.now() - G.run : 0) : 0; }
  function clockRun() { if (G && !G.done && !G.run && current === 'jeu' && !document.hidden) G.run = Date.now(); }
  function clockStop() { if (G && G.run) { G.act += Date.now() - G.run; G.run = 0; } }
  function startLevel(n, force) {
    if (!DATA.levels[n - 1]) return;
    var open = state.cur, c = open && open.n === n ? open : null;
    if (!c && !force && hasMoves(open) && DATA.levels[open.n - 1]) { confirmSwitch(open.n, n); return; }
    if (!c && !force && lives().n <= 0) { openNoLives(); return; }
    newGame('niveau', n, c);
    if (session && !c) api('start', { kind: 'niveau', n: n });
    go('jeu');
    if (!state.rules) { state.rules = true; persist(false); setTimeout(openRules, 250); }
  }
  /* un autre niveau est commencé : le quitter compte comme un abandon */
  function confirmSwitch(from, to) {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Niveau ' + from + ' en cours'));
      sh.append(el('p', null, 'Tu as commencé le niveau ' + from + '. Le laisser pour le niveau ' + to + ' compte comme un abandon : tu perds une vie.'));
      sh.append(el('div', { class: 'actions' },
        el('button', { type: 'button', class: 'btn go', onclick: function () { closeModal(); startLevel(from); } }, 'Reprendre le niveau ' + from),
        el('button', { type: 'button', class: 'btn small', id: 'switch-ok', onclick: function () {
          closeModal(); loseLife(); state.cur = null; persist(true); startLevel(to, true);
        } }, 'Jouer le niveau ' + to + ' (−1 vie)')));
    });
  }
  function startDaily() {
    var d = today(), c = state.curDay && state.curDay.n === d.day ? state.curDay : null;
    newGame('jour', d.day, c);
    if (session && !c) api('start', { day: d.day });
    go('jeu');
  }
  function last() { return G.chain[G.chain.length - 1]; }
  function changedPos() { var b = last(); for (var i = 0; i < G.L; i++) if (G.draft[i] !== b[i]) return i; return -1; }

  function renderGame(o) {
    o = o || {};
    if (!G) return;
    $('#s-game').style.setProperty('--L', String(G.L));
    $('#g-title').textContent = G.mode === 'niveau' ? 'Niveau ' + G.n : 'Défi du jour';
    var ch = $('#g-challenge');
    ch.textContent = '';
    ch.append('Passe de ', el('b', null, G.a), ' à ', el('b', null, G.b));
    renderLadder(o.newRow);
    renderCurrent(o.animPos);
    renderTarget();
    var left = G.max - G.moves, mv = $('#g-moves');
    mv.textContent = G.mode === 'niveau' ? G.moves + '/' + G.max + ' coups' : plural(G.moves, 'coup', 'coups');
    mv.className = G.mode === 'niveau' && !G.won ? (left <= 1 ? 'last' : left <= 2 ? 'warn' : '') : '';
    mv.setAttribute('aria-label', G.mode === 'niveau' ? G.moves + ' coups joués sur ' + G.max + ' permis' : plural(G.moves, 'coup joué', 'coups joués'));
    $('#g-time').textContent = mmss(elapsed() / 1000);
    $('#g-goal').textContent = 'objectif ' + G.par;
    $('#btn-undo').disabled = G.done || G.chain.length < 2;
    $('#btn-hint').disabled = G.done;
    $('#hint-count').textContent = String(state.hints);
    renderKeys();
    var sc = $('#g-scroll');
    requestAnimationFrame(function () { sc.scrollTop = sc.scrollHeight; });
  }
  function rowEl(i, isNew) {
    var w = G.chain[i];
    var r = el('li', { class: 'row' + (i === 0 ? ' first' : '') + (isNew ? ' new' : ''), 'aria-label': (i ? 'Coup ' + i + ' : ' : 'Départ : ') + w });
    if (i > 0) r.append(el('span', { class: 'n', 'aria-hidden': 'true' }, String(i)));
    for (var k = 0; k < w.length; k++) r.append(el('span', { class: 'c ' + kc(w[k]) + (k === G.changed[i] ? ' u' : ''), 'aria-hidden': 'true' }, w[k]));
    return r;
  }
  function renderLadder(newRow) {
    var lad = $('#g-ladder'), upto = G.chain.length - 1;
    lad.textContent = '';
    for (var i = 0; i < upto; i++) lad.append(rowEl(i, newRow && i === upto - 1));
  }
  function renderCurrent(animPos) {
    var cur = $('#g-current');
    cur.textContent = '';
    cur.hidden = G.won;
    $('#g-gap').hidden = G.won;
    if (G.won) return;
    var b = last();
    for (var i = 0; i < G.L; i++) {
      var letter = G.draft[i], hinted = G.hint && G.hint.pos === i;
      var cls = 'cell ' + kc(letter) + (i === G.sel ? ' sel' : '') + (letter !== b[i] ? ' changed' : '') + (letter === G.b[i] ? ' match' : '') + (hinted ? ' hint' : '');
      var lab = 'Lettre ' + (i + 1) + ' : ' + letter + (letter === G.b[i] ? ', bien placée' : '') + (i === G.sel ? ', sélectionnée' : '') + (hinted ? ', à changer' : '');
      var c = el('button', { type: 'button', class: cls, 'data-pos': i, 'aria-label': lab, 'aria-pressed': String(i === G.sel), disabled: G.done });
      c.append(el('span', { class: 'l' + (i === animPos ? ' write' : '') }, letter));
      cur.append(c);
    }
  }
  function renderTarget() {
    var t = $('#g-target');
    t.textContent = '';
    t.classList.toggle('won', G.won);
    t.setAttribute('aria-label', 'Mot à atteindre : ' + G.b + (G.won ? ', atteint' : ''));
    for (var i = 0; i < G.L; i++) t.append(el('span', { class: 'c', 'aria-hidden': 'true' }, G.b[i]));
    var svg = document.createElementNS(SVGNS, 'svg'), p = document.createElementNS(SVGNS, 'path');
    svg.setAttribute('class', 'circle');
    svg.setAttribute('viewBox', '0 0 200 60');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', 'M26 37 C 9 20, 58 5, 104 6 C 150 7, 195 15, 192 32 C 189 50, 128 57, 86 55 C 44 53, 7 45, 12 29 C 15 19, 31 12, 48 9');
    p.setAttribute('pathLength', '100');
    svg.append(p);
    t.append(svg);
  }
  function buildKeyboard() {
    var k = $('#g-kbd');
    k.textContent = '';
    ['AZERTYUIOP', 'QSDFGHJKLM'].forEach(function (row) {
      var r = el('div', { class: 'kbd-row' });
      row.split('').forEach(function (c) { r.append(el('button', { type: 'button', class: 'key', 'data-k': c }, c)); });
      k.append(r);
    });
    var r3 = el('div', { class: 'kbd-row' });
    r3.append(el('button', { type: 'button', class: 'key wide', id: 'key-del', 'aria-label': 'Effacer' }, icon('i-bksp')));
    'WXCVBN'.split('').forEach(function (c) { r3.append(el('button', { type: 'button', class: 'key', 'data-k': c }, c)); });
    r3.append(el('button', { type: 'button', class: 'key ok', id: 'key-ok' }, 'Valider'));
    k.append(r3);
  }
  function renderKeys() {
    var off = !G || G.done;
    $('#key-ok').disabled = off || changedPos() < 0;
    $$('#g-kbd .key').forEach(function (b) { if (b.id !== 'key-ok') b.disabled = off; });
  }

  var noteT = 0;
  function note(msg, good) {
    var n = $('#g-note'), board = $('#g-board'), cur = $('#g-current');
    n.textContent = msg;
    n.classList.toggle('good', !!good);
    var br = board.getBoundingClientRect(), top = 12;
    if (!cur.hidden) {
      var cr = cur.getBoundingClientRect();
      top = cr.top - br.top - n.offsetHeight - 6;
      if (top < 8) top = Math.min(cr.bottom - br.top + 6, br.height - n.offsetHeight - 44);
    }
    n.style.top = Math.max(8, top) + 'px';
    n.style.bottom = 'auto';
    n.classList.add('on');
    clearTimeout(noteT);
    noteT = setTimeout(function () { n.classList.remove('on'); }, 2800);
  }
  function hideNote() { clearTimeout(noteT); $('#g-note').classList.remove('on'); }
  function shake() {
    var c = $('#g-current');
    c.classList.remove('shake');
    void c.offsetWidth;
    c.classList.add('shake');
  }

  function selectCell(i) {
    if (!G || G.done) return;
    G.sel = G.sel === i ? -1 : i;
    hideNote();
    renderCurrent();
  }
  function typeKey(k) {
    if (!G || G.done) return;
    if (G.sel < 0) {
      var ch = changedPos();
      if (ch < 0) { note('Touche d’abord la lettre à changer.'); return; }
      G.sel = ch;
    }
    var b = last();
    for (var i = 0; i < G.L; i++) if (i !== G.sel) G.draft[i] = b[i];   // une seule lettre change par coup
    if (G.draft[G.sel] === k) { renderCurrent(); renderKeys(); return; }
    G.draft[G.sel] = k;
    hideNote();
    sound('write');
    renderCurrent(G.sel);
    renderKeys();
  }
  function erase() {
    if (!G || G.done) return;
    var b = last(), pos = G.sel >= 0 && G.draft[G.sel] !== b[G.sel] ? G.sel : changedPos();
    if (pos < 0) return;
    var cell = $('#g-current [data-pos="' + pos + '"]');
    if (cell) {
      var sp = el('span', { class: 'sponge', 'aria-hidden': 'true' });
      sp.style.left = cell.offsetLeft + 'px';
      sp.style.top = (cell.offsetTop + cell.offsetHeight * 0.28) + 'px';
      $('#g-current').append(sp);
      setTimeout(function () { sp.remove(); }, 380);
    }
    sound('erase');
    G.draft[pos] = b[pos];
    G.sel = pos;
    setTimeout(function () { if (G && !G.done) { renderCurrent(); renderKeys(); } }, 150);
  }
  function validate() {
    if (!G || G.done) return;
    var b = last(), w = G.draft.join(''), pos = LW.diff(b, w);
    if (pos < 0) { note('Change une lettre, puis valide.'); return; }
    if (!DICT.has(w)) { note('« ' + w + ' » n’est pas dans le dictionnaire.'); shake(); sound('bad'); buzz(); return; }
    if (G.chain.indexOf(w) >= 0) { note('« ' + w + ' » est déjà écrit plus haut.'); shake(); sound('bad'); buzz(); return; }
    G.chain.push(w);
    G.changed.push(pos);
    G.log.push(w);
    G.moves++;
    G.sel = -1;
    G.hint = null;
    hideNote();
    if (w === G.b) { win(); return; }
    if (G.moves >= G.max) { fail(); return; }
    saveCur();
    sound('ok');
    renderGame({ newRow: true, animPos: -1 });
    var left = G.max - G.moves;
    if (G.mode === 'niveau' && left <= 2) note(left === 1 ? 'Dernier coup !' : 'Plus que 2 coups !');
  }
  function undo() {
    if (!G || G.done || G.chain.length < 2) return;
    G.chain.pop(); G.changed.pop();
    G.log.push(LW.UNDO);
    G.draft = last().split('');
    G.sel = -1; G.hint = null;
    saveCur();
    sound('erase');
    renderGame();
    if (!state.tipUndo) { state.tipUndo = true; persist(false); note('Mot annulé : le coup joué reste compté.'); }
  }
  function useHint() {
    if (!G || G.done) return;
    var b = last(), avoid = new Set(G.chain);
    var path = solution(b, G.b, avoid);
    if (!path) { note('Ce mot ne mène plus au but : annule le dernier coup.'); return; }
    var next = path[1], pos = LW.diff(b, next);
    if (G.hint && G.hint.word === next && G.hint.stage === 1) {
      G.hint.stage = 2;
      G.draft = b.split('');
      G.draft[pos] = next[pos];
      G.sel = pos;
      sound('hint');
      renderCurrent(pos); renderKeys();
      note('Valide pour écrire « ' + next + ' ».', true);
      return;
    }
    if (state.hints <= 0) { note('Plus d’indice : les coffres, les combos et le défi du jour en donnent.'); return; }
    state.hints--;
    persist(true);
    G.hint = { word: next, pos: pos, stage: 1 };
    G.draft = b.split('');
    G.sel = pos;
    sound('hint');
    renderGame();
    note('Change cette lettre. Touche encore l’ampoule pour la voir.', true);
  }

  function win() {
    var g = G, moves = g.moves, st = LW.stars(moves, g.par);
    clockStop();
    g.done = true; g.won = true;
    var secs = Math.max(1, Math.round(elapsed() / 1000)), gifts = [], record = false, combo = 0, comboLost = false, unranked = false;
    if (g.mode === 'niveau') {
      var old = state.lv[g.n], better = !old || moves < old.m;
      if (g.n % 10 === 0 && !state.chests[g.n]) {
        state.chests[g.n] = 1;
        gifts.push({ why: g.n % 50 === 0 ? 'Grand coffre du monde' : 'Coffre du niveau ' + g.n, list: chestGift(g.n) });
      }
      if (!old) {   // nouveau niveau : 3 étoiles font monter le combo, sinon il repart de zéro
        if (st === 3) {
          combo = ++state.combo;
          var cg = comboGift(combo);
          if (cg) gifts.push({ why: 'Combo ×' + combo, list: cg });
        } else { comboLost = state.combo >= 2; state.combo = 0; }
      }
      record = !!(old && old.t && secs < old.t);
      state.lv[g.n] = {
        m: better ? moves : old.m, s: Math.max(st, old ? old.s : 0),
        c: better ? g.chain.join(' ') : old.c, g: better ? g.log.join(' ') : (old.g || old.c),
        t: old && old.t ? Math.min(old.t, secs) : secs
      };
    } else {
      var od = state.days[g.key];
      unranked = !!(od && od.gave);
      if (!od || (!od.m && !od.gave)) {   // premier défi réussi aujourd'hui : la série continue, et un cadeau
        var s = state.streak;
        s.n = s.last === g.n - 1 ? s.n + 1 : s.last === g.n ? s.n : 1;
        s.last = g.n;
        gifts.push({ why: 'Cadeau du jour (série de ' + plural(s.n, 'jour', 'jours') + ')', list: dailyGift(s.n) });
      }
      record = !!(od && od.p && secs < od.p);
      if (!od || !od.m || moves < od.m) state.days[g.key] = { m: moves, s: st, p: od && od.p ? Math.min(od.p, secs) : secs, c: g.chain.join(' '), gave: unranked || undefined };
      else if (secs < (od.p || 1e9)) od.p = secs;
      trimDays();
    }
    gifts.forEach(function (x) { give(x.list); });
    state.invAt = Date.now();
    saveCur();
    persist(true);
    keepForever();
    sound('win');
    renderGame();
    var res = { g: g, moves: moves, stars: st, secs: secs, gifts: gifts, record: record, combo: combo, comboLost: comboLost, unranked: unranked };
    confetti();
    var sent = unranked ? null : submitResult(g, secs);
    setTimeout(function () { if (G === g) openEnd(res, sent); }, 950);
  }
  /* plus de coups : une vie perdue tout de suite (même si l'appli se ferme), sauf si on prend une rallonge */
  function fail() {
    var g = G;
    clockStop();
    g.done = true; g.failed = true;
    g.comboWas = state.combo;
    if (g.mode === 'niveau') loseLife();
    saveCur();
    sound('bad'); buzz();
    renderGame();
    setTimeout(function () { if (G === g) openFail(g); }, 450);
  }
  function openFail(g) {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Plus de coups !'));
      if (g.mode === 'jour') {
        sh.append(el('p', null, 'Tu as joué les ' + g.max + ' coups permis. Recommence le défi : seul ton meilleur résultat compte.'));
        sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
          el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); restartGame(true); } }, 'Recommencer'),
          el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); leaveGame(); } }, 'Accueil'))));
        return;
      }
      sh.append(el('p', null, 'Les ' + g.max + ' coups du niveau ' + g.n + ' sont joués : tu perds une vie.'));
      if (state.plus > 0) {
        sh.append(el('button', { type: 'button', class: 'btn go boost', id: 'fail-plus', onclick: function () { closeModal(); useBoost(); } },
          icon('i-plus3'), el('span', null, 'Rallonge : +3 coups', el('small', null, 'Tu en as ' + state.plus + '. Ta vie est rendue.'))));
      } else sh.append(el('p', { class: 'muted' }, 'Pas de rallonge (+3 coups) : les coffres, les combos et le défi du jour en donnent.'));
      sh.append(livesLine());
      sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); startLevel(g.n); } }, 'Réessayer'),
        el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); leaveGame(); } }, 'Niveaux'))));
    }, { lock: true });
  }
  function livesLine() {
    var L = lives(), p = el('p', { class: 'lives-line' }, icon('i-heart', 'ic fill'));
    if (L.n) p.append(el('span', null, 'Il te reste ' + plural(L.n, 'vie', 'vies') + '.'));
    else p.append(el('span', null, 'Plus de vies : la prochaine revient dans ', el('b', { class: 'js-timer' }, mmss(nextLifeMs() / 1000)), '.'));
    return p;
  }
  /* rallonge : +3 coups ; après « Plus de coups », la vie perdue est rendue et la partie continue */
  function useBoost() {
    var g = G;
    if (!g || g.mode !== 'niveau' || g.won || g.gaveUp || state.plus <= 0) return;
    state.plus--;
    g.extra += PLUS; g.max += PLUS;
    if (g.failed) {
      g.failed = false; g.done = false;
      var L = settleLives();
      L.n = Math.min(LMAX, L.n + 1);
      state.combo = g.comboWas || 0;
    }
    touchInv();
    saveCur();
    renderGame();
    clockRun();
    sound('hint');
    note('Rallonge : +3 coups !', true);
  }
  /* recommencer : gratuit pour le défi du jour ; pour un niveau commencé, une vie (déjà payée si les coups sont épuisés) */
  function restartGame(free) {
    var g = G;
    if (!g) return;
    if (g.mode === 'niveau') {
      if (!free && g.moves > 0 && !g.done) loseLife();
      state.cur = null;
      persist(true);
      startLevel(g.n, true);
    } else {
      newGame('jour', g.n, { t0: g.t0, act: elapsed() });
      renderGame();
      clockRun();
    }
  }
  var CONF = ['#ff5c8a', '#ff9f1c', '#ffd23f', '#2ec4b6', '#4d8bff', '#a066e8', '#6ccb3f'];
  function confetti() {
    if (document.documentElement.hasAttribute('data-reduce-motion') || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    var box = el('div', { class: 'confetti', 'aria-hidden': 'true' });
    for (var i = 0; i < 70; i++) {
      var p = el('i');
      p.style.left = (Math.random() * 100) + '%';
      p.style.background = CONF[i % CONF.length];
      p.style.setProperty('--d', (1.4 + Math.random() * 1.2).toFixed(2) + 's');
      p.style.setProperty('--w', (Math.random() * 0.5).toFixed(2) + 's');
      p.style.setProperty('--x', Math.round(Math.random() * 160 - 80) + 'px');
      p.style.setProperty('--r', Math.round(Math.random() * 720 - 360) + 'deg');
      box.append(p);
    }
    document.body.append(box);
    setTimeout(function () { box.remove(); }, 3400);
  }
  function trimDays() {
    var keys = Object.keys(state.days).sort();
    while (keys.length > 60) delete state.days[keys.shift()];
  }
  function pathEl(chain, opts) {
    var p = el('div', { class: 'path', 'aria-label': chain.join(', ') });
    chain.forEach(function (w, i) {
      if (i) p.append(el('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'));
      p.append(el('span', { class: i === 0 ? 's' : i === chain.length - 1 && (!opts || !opts.open) ? 't' : 'p0', 'aria-hidden': 'true' }, w));
    });
    return p;
  }
  function openEnd(res, sent) {
    var g = res.g;
    openModal(function (sh) {
      var title = res.moves < g.par ? 'Mieux que l’objectif !' : res.moves === g.par ? 'Parfait !' : 'Bravo !';
      sh.append(el('h3', { id: 'm-title' }, title));
      var bs = el('div', { class: 'big-stars', 'aria-label': plural(res.stars, 'étoile', 'étoiles') });
      for (var k = 0; k < 3; k++) { var s = star(k < res.stars); if (k < res.stars) s.classList.add('pop'); bs.append(s); }
      sh.append(bs);
      sh.append(el('p', { class: 'line' }, 'En ', el('b', null, plural(res.moves, 'coup', 'coups')), ', objectif ' + g.par + ', en ' + duree(res.secs) + '.'));
      if (res.record) sh.append(el('p', { class: 'record' }, icon('i-clock'), 'Nouveau record de temps !'));
      sh.append(pathEl(g.chain));
      if (g.mode === 'niveau' && res.moves > g.par) {
        var best = solution(g.a, g.b);
        if (best) { sh.append(el('p', { class: 'muted' }, 'Le chemin le plus court :')); sh.append(pathEl(best)); }
      }
      res.gifts.forEach(function (x) { sh.append(el('div', { class: 'gift' }, icon('i-gift'), el('span', null, el('b', null, x.why), ' : ' + giftTxt(x.list)))); });
      if (res.combo && !comboGift(res.combo)) sh.append(el('p', { class: 'combo-line' }, icon('i-flame'), 'Combo ×' + res.combo + ' : prochain cadeau à ×' + nextCombo(res.combo) + '.'));
      if (res.comboLost) sh.append(el('p', { class: 'combo-line off' }, icon('i-flame'), 'Combo perdu : il faut 3 étoiles pour le garder.'));
      var rank = el('p', { class: 'rank', id: 'end-rank' }, res.unranked ? 'Pas classé : tu as vu la solution de ce défi.' : session ? 'Envoi du score…' : '');
      if (!session && !res.unranked) rank.append(el('span', { class: 'saved-here' }, localOk ? 'Enregistré sur ce téléphone. ' : ''), el('button', { type: 'button', class: 'link soft', onclick: function () { closeModal(); go('compte'); } }, 'Connecte-toi pour garder tes scores en ligne et entrer au classement.'));
      sh.append(rank);
      var act = el('div', { class: 'actions' });
      if (g.mode === 'niveau') {
        var nx = g.n + 1;
        if (nx <= DATA.levels.length) act.append(el('button', { type: 'button', class: 'btn go', onclick: function () { closeModal(); startLevel(nx); } }, 'Niveau suivant'));
        act.append(el('div', { class: 'two' },
          el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); startLevel(g.n); } }, 'Rejouer'),
          el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); leaveGame(); } }, 'Niveaux')));
      } else {
        act.append(el('button', { type: 'button', class: 'btn go', onclick: function () { shareDaily(g, res); } }, icon('i-share'), 'Partager'));
        act.append(el('div', { class: 'two' },
          el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); rkTab = 'jour'; go('classement'); } }, 'Classement'),
          el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); leaveGame(); } }, 'Accueil')));
      }
      sh.append(act);
    });
    if (sent) sent.then(function (r) {
      var box = $('#end-rank');
      if (!box) return;
      if (!r) { box.textContent = 'Pas de réseau : le score sera envoyé plus tard.'; return; }
      if (r.status !== 200) { box.textContent = r.error ? 'Score refusé : ' + r.error : 'Le serveur n’a pas pu enregistrer ce score.'; return; }
      if (r.hidden) box.textContent = 'Score enregistré. Ton compte est en vérification : tu n’apparais pas au classement pour l’instant.';
      else if (g.mode === 'jour') box.textContent = rankTxt(r.rank) + ' sur ' + r.count + ' aujourd’hui.';
      else box.textContent = 'Classement des étoiles : ' + rankTxt(r.rank) + ' avec ' + r.stars + ' étoiles.';
    });
  }
  function fit(w, b) { var k = 0; for (var i = 0; i < w.length; i++) if (w[i] === b[i]) k++; return k; }
  /* une case par mot joué : vert = une lettre de plus à sa place, jaune = détour, blanc = mot annulé */
  function shareGrid(g) {
    var marks = [], stack = [{ w: g.a, i: -1 }];
    g.log.slice(1).forEach(function (w) {
      if (w === LW.UNDO) { var top = stack.pop(); if (top && top.i >= 0) marks[top.i] = '⬜'; return; }
      marks.push(fit(w, g.b) > fit(stack[stack.length - 1].w, g.b) ? '🟩' : '🟨');
      stack.push({ w: w, i: marks.length - 1 });
    });
    return marks.join('');
  }
  var lastShare = '';
  function shareDaily(g, res) {
    var stars = '', s = streakNow();
    for (var k = 0; k < 3; k++) stars += k < res.stars ? '★' : '☆';
    var text = 'Liloword · défi du ' + dateLabel(g.key) + '\n' + shareGrid(g) + '\n' + plural(res.moves, 'coup', 'coups') + ' (objectif ' + g.par + ') ' + stars + ' · ' + mmss(res.secs)
      + (s > 1 ? '\nSérie : ' + s + ' jours' : '');
    lastShare = text;
    if (navigator.share) { navigator.share({ title: 'Liloword', text: text, url: SITE }).catch(function () { /* partage annulé */ }); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(text + '\n' + SITE).then(function () { toast('Résultat copié : colle-le où tu veux.', 'good'); }, function () { toast(text); });
    else toast(text);
  }
  function giveUp() {
    var g = G;
    if (!g || g.done) return;
    clockStop();
    g.done = true; g.gaveUp = true;
    if (g.mode === 'jour' && !(state.days[g.key] && state.days[g.key].m)) state.days[g.key] = { gave: true };
    if (g.mode === 'niveau') { state.reveal[g.n] = (state.reveal[g.n] || 0) + 1; loseLife(); }
    saveCur();
    persist(true);
    renderGame();
    var sol = solution(g.a, g.b);
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Une solution'));
      if (sol) {
        sh.append(el('p', { class: 'line' }, 'En ', el('b', null, plural(sol.length - 1, 'coup', 'coups')), ' :'));
        sh.append(pathEl(sol));
      }
      sh.append(el('p', { class: 'muted' }, g.mode === 'jour' ? 'Ce défi ne compte plus pour toi au classement du jour.' : 'Le niveau n’est pas validé. La prochaine fois, ce sera une autre version du niveau : cette solution ne marchera plus.'));
      if (g.mode === 'niveau') sh.append(livesLine());
      sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); if (g.mode === 'niveau') startLevel(g.n); else startDaily(); } }, 'Rejouer'),
        el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); leaveGame(); } }, g.mode === 'niveau' ? 'Niveaux' : 'Accueil'))));
    });
  }
  function leaveGame() { back(G && G.mode === 'niveau' ? 'niveaux' : 'accueil'); }
  function openMore() {
    openModal(function (sh) {
      var lvl = G.mode === 'niveau', started = lvl && G.moves > 0 && !G.done;
      sh.append(el('h3', { id: 'm-title' }, lvl ? 'Niveau ' + G.n : 'Défi du jour'));
      sh.append(el('p', null, 'Passe de ' + G.a + ' à ' + G.b + ' : objectif ' + plural(G.par, 'coup', 'coups') + (lvl ? ', ' + G.max + ' coups permis.' : '.')));
      var act = el('div', { class: 'actions' });
      if (lvl && !G.done) act.append(el('button', { type: 'button', class: 'btn small', id: 'more-plus', disabled: state.plus <= 0, onclick: function () { closeModal(); useBoost(); } },
        icon('i-plus3'), 'Rallonge : +3 coups (' + state.plus + ')'));
      act.append(
        el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); if (started) confirmRestart(); else restartGame(true); } }, icon('i-retry'), started ? 'Recommencer (−1 vie)' : 'Recommencer'),
        el('button', { type: 'button', class: 'btn small', disabled: G.done, onclick: function () { closeModal(); confirmGiveUp(); } }, icon('i-flag'), lvl ? 'Voir une solution (−1 vie)' : 'Voir une solution'),
        el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); openRules(); } }, icon('i-help'), 'Comment jouer'),
        el('button', { type: 'button', class: 'btn small', onclick: function () { closeModal(); leaveGame(); } }, icon('i-back'), 'Quitter (la partie est gardée)'));
      sh.append(act);
    });
  }
  function confirmRestart() {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Recommencer ?'));
      sh.append(el('p', null, 'Recommencer un niveau commencé coûte une vie.'));
      sh.append(livesLine());
      sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small danger', id: 'restart-ok', onclick: function () { closeModal(); restartGame(false); } }, 'Recommencer'),
        el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Continuer'))));
    });
  }
  function confirmGiveUp() {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Abandonner ?'));
      sh.append(el('p', null, G.mode === 'jour' ? 'Tu verras une solution, mais le défi du jour ne comptera pas pour toi au classement.' : 'Tu verras une solution, mais tu perds une vie, et le niveau passera à une autre version.'));
      sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small danger', onclick: function () { closeModal(); giveUp(); } }, 'Abandonner'),
        el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Continuer'))));
    });
  }
  function openRules() {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Comment jouer'));
      var ex = el('div', { class: 'ex', 'aria-hidden': 'true' }, el('span', { class: 'cellx' }), el('span', { class: 't' }, 'SOIN'));
      'VOIR'.split('').forEach(function (c, i) { ex.firstChild.append(el('span', { class: 'tile ' + kc(c) + (c === 'SOIN'[i] ? ' m' : '') }, c)); });
      ex.lastChild.textContent = '';
      'SOIN'.split('').forEach(function (c) { ex.lastChild.append(el('span', null, c)); });
      sh.append(el('ol', { class: 'rules' },
        el('li', null, 'Touche la lettre à changer, tape la nouvelle lettre, puis ', el('b', null, 'Valider'), '.'),
        el('li', null, 'Chaque mot doit être un vrai mot français, un prénom ou un nom. Les accents sont ignorés.'),
        el('li', null, 'Arrive au mot en vert en un minimum de coups. L’objectif est le chemin le plus court avec des mots courants : avec des mots rares, on peut parfois le battre.'),
        el('li', null, 'Une étoile sur un bonbon veut dire que la lettre est déjà à sa place.', ex),
        el('li', null, 'Objectif atteint : 3 étoiles. Jusqu’à 2 coups de plus : 2 étoiles. Au-delà : 1 étoile.'),
        el('li', null, 'Chaque mot validé compte pour un coup, même si tu l’annules. Un niveau a un nombre de coups permis : s’ils sont tous joués, tu perds une vie.'),
        el('li', null, 'Tu as 5 vies ; une revient toutes les 20 minutes. Recommencer un niveau commencé ou voir sa solution coûte aussi une vie.'),
        el('li', null, 'Bonus : l’ampoule montre la lettre à changer (touche-la encore pour la nouvelle lettre), la rallonge donne 3 coups de plus. Tu les gagnes dans les coffres (tous les 10 niveaux), avec les combos (nouveaux niveaux d’affilée en 3 étoiles) et avec le cadeau du défi du jour.'),
        el('li', null, 'Chaque joueur a sa propre version de chaque niveau : donner ses réponses n’aide pas les autres.')));
      sh.append(el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn go', onclick: closeModal }, 'C’est parti')));
    });
  }

  /* ================= feuilles et petits mots ================= */
  var modalLock = false;
  function openModal(build, opts) {
    var m = $('#modal'), sh = $('#sheet');
    modalLock = !!(opts && opts.lock);
    sh.textContent = '';
    if (!modalLock) sh.append(el('button', { type: 'button', class: 'x', 'aria-label': 'Fermer', onclick: closeModal }, icon('i-close')));
    build(sh);
    m.classList.add('on');
    sh.scrollTop = 0;
    setTimeout(function () { sh.focus(); }, 0);
  }
  function closeModal() { modalLock = false; $('#modal').classList.remove('on'); }
  var toastT = 0;
  function toast(msg, kind, ms, action) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast on' + (kind ? ' ' + kind : '');
    if (action) t.append(el('button', { type: 'button', onclick: action.run }, action.label));
    clearTimeout(toastT);
    if (ms !== 0) toastT = setTimeout(function () { t.classList.remove('on'); }, ms || 3400);
  }

  /* ================= serveur : comptes, sauvegarde, classements ================= */
  var meHidden = false;
  var auth = null, session = null, player = null, saveT = 0, signedFor = null, justSigned = /[?&]code=/.test(location.search);
  function api(op, body, ms, keepalive) {
    var headers = { 'Content-Type': 'application/json' };
    var ready = session && auth ? auth.getSession().then(function (r) { session = r.data.session; }, function () { /* hors ligne */ }) : Promise.resolve();
    return ready.then(function () {
      if (session) headers.Authorization = 'Bearer ' + session.access_token;
      var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, ms || 10000);
      return fetch(C.fn, { method: 'POST', headers: headers, body: JSON.stringify(Object.assign({ op: op }, body || {})), signal: ctl.signal, keepalive: !!keepalive })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; if (typeof j.now === 'number') skew = j.now - Date.now(); return j; }); })
        .catch(function () { return { status: 0 }; })
        .then(function (j) { clearTimeout(t); return j; });
    });
  }
  var saveDirty = false, netFail = false;
  function saved(r) {
    if (r && r.status === 200) { state.synced = Date.now(); netFail = false; persist(false); }
    else if (r && (r.status === 0 || r.status >= 500)) netFail = true;
    if (current === 'compte') renderAccount();
    return r;
  }
  function saveSoon() {
    if (!session) return;
    saveDirty = true;
    clearTimeout(saveT);
    saveT = setTimeout(sendSave, 1500);
  }
  /* envoie la sauvegarde légère (indices, défis) ; « keepalive » la laisse partir même si l'appli se ferme */
  function sendSave(keepalive) {
    clearTimeout(saveT);
    if (!session || !saveDirty) return Promise.resolve(null);
    saveDirty = false;
    return api('save', { data: saveBlob() }, 10000, keepalive === true).then(function (r) {
      if (r.status !== 200) saveDirty = true;   // repartira toute seule au retour du réseau ou à la prochaine ouverture
      return saved(r);
    });
  }
  /* ce qui part en ligne en plus des niveaux : bonus, vies, combo, série, coffres, versions vues, graine, défis */
  function saveBlob() {
    return { hints: state.hints, plus: state.plus, lives: state.lives, combo: state.combo, streak: state.streak, invAt: state.invAt,
      chests: state.chests, reveal: state.reveal, seed: state.seed, days: state.days };
  }
  function syncTxt() {
    if (!session) return localTxt();
    if (netFail || state.pend.length) return 'Sauvegarde automatique : en attente du réseau, elle partira toute seule.';
    return 'Sauvegarde automatique en ligne : à jour' + (state.synced ? ', ' + when(state.synced) : '') + '.';
  }
  function submitResult(g, secs) {
    var item = { kind: g.mode, log: g.log.join(' '), chain: g.chain.slice(), secs: secs };
    if (g.mode === 'niveau') item.n = g.n; else item.day = g.n;
    if (!session) return null;
    return api('submit', item).then(function (r) {
      if (r.status === 0 || r.status >= 500) { queue(item); return null; }
      return saved(r);
    });
  }
  function queue(item) {
    state.pend = state.pend.filter(function (p) { return !(p.kind === item.kind && p.n === item.n && p.day === item.day); });
    state.pend.push(item);
    if (state.pend.length > 50) state.pend.shift();
    persist(false);
  }
  function flushPending() {
    if (!session || !state.pend.length) return Promise.resolve();
    netFail = false;
    var items = state.pend.slice();
    state.pend = [];
    persist(false);
    return items.reduce(function (p, item) {
      return p.then(function () { return api('submit', item).then(function (r) { if (r.status === 0 || r.status >= 500) { netFail = true; queue(item); } }); });
    }, Promise.resolve());
  }
  function authUrlError() {
    var q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
    var msg = q.get('error_description') || h.get('error_description');
    if (msg) {
      toast(/not enabled/i.test(msg) ? 'Cette connexion n’est pas encore activée sur le serveur.' : 'Connexion refusée : ' + msg.slice(0, 120), 'bad', 6000);
      history.replaceState(null, '', location.pathname + '#compte');
    }
  }
  function initAuth() {
    try {
      auth = new self.SupabaseAuth.AuthClient({
        url: C.supabase + '/auth/v1', headers: { apikey: C.key }, storageKey: 'liloword-auth', storage: localStorage,
        persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce'
      });
    } catch (e) { auth = null; return Promise.resolve(); }
    authUrlError();
    auth.onAuthStateChange(function (ev, s) {
      session = s;
      if (s && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION')) setTimeout(maybeSignedIn, 0);
      if (ev === 'SIGNED_OUT') { player = null; signedFor = null; refresh(); }
    });
    return auth.getSession().then(function (r) { session = r.data.session; }, function () { session = null; }).then(function () {
      if (/[?&]code=/.test(location.search)) {
        history.replaceState(null, '', location.pathname + '#compte');
        if (DATA) { replacing = true; route(); }
      }
      maybeSignedIn();
    });
  }
  /* une seule fois par compte : au démarrage, au retour de Google ou Facebook, ou après le code reçu par e-mail */
  function maybeSignedIn() {
    if (!session || !session.user || signedFor === session.user.id || !DATA) return;
    signedFor = session.user.id;
    var quiet = !justSigned;
    justSigned = false;
    onSignedIn(quiet);
  }
  var lastPull = 0;
  function onSignedIn(quiet, resume) {
    lastPull = Date.now();
    api('me').then(function (r) {
      if (r.status !== 200) { if (r.status === 0 || r.status >= 500) netFail = true; if (!quiet) toast('Connecté. Le serveur ne répond pas pour l’instant.'); return; }
      player = r.player;
      var srv = {};
      meHidden = !!r.hidden;
      (r.levels || []).forEach(function (x) {
        srv[x[0]] = x;
        var loc = state.lv[x[0]], tm = x[4] && loc && loc.t ? Math.min(x[4], loc.t) : (x[4] || (loc && loc.t) || undefined);
        if (!loc || x[1] < loc.m || (x[1] === loc.m && x[2] > loc.s)) state.lv[x[0]] = { m: x[1], s: Math.max(x[2], loc ? loc.s : 0), c: x[3], g: x[5] || x[3], t: tm };
        else if (tm) loc.t = tm;
      });
      var up = [];
      Object.keys(state.lv).forEach(function (n) {
        var loc = state.lv[n], s = srv[n];
        if ((loc.g || loc.c) && (!s || loc.m < s[1])) up.push([+n, loc.g || loc.c, loc.t || null]);
      });
      up.sort(function (a, b) { return a[0] - b[0]; });
      if (r.save && typeof r.save === 'object') {
        var sv = r.save;
        if (sv.seed > 0) state.seed = sv.seed;   // les mêmes versions des niveaux sur tous les appareils
        if (typeof sv.invAt === 'number' && sv.invAt > state.invAt) {   // bonus et vies : la sauvegarde la plus récente gagne
          if (typeof sv.hints === 'number') state.hints = Math.min(HMAX, Math.max(0, sv.hints));
          if (typeof sv.plus === 'number') state.plus = Math.min(PMAX, Math.max(0, sv.plus));
          if (sv.lives && typeof sv.lives.n === 'number') state.lives = { n: Math.min(LMAX, Math.max(0, sv.lives.n)), at: +sv.lives.at || 0 };
          if (typeof sv.combo === 'number') state.combo = Math.max(0, sv.combo);
          state.invAt = sv.invAt;
        } else if (typeof sv.invAt !== 'number' && typeof sv.hints === 'number') state.hints = Math.max(state.hints, Math.min(HMAX, sv.hints));
        if (sv.streak && typeof sv.streak.n === 'number' && (sv.streak.last > state.streak.last || (sv.streak.last === state.streak.last && sv.streak.n > state.streak.n))) state.streak = { n: sv.streak.n, last: sv.streak.last };
        if (sv.reveal && typeof sv.reveal === 'object') Object.keys(sv.reveal).forEach(function (k) { var v = +sv.reveal[k]; if (/^\d+$/.test(k) && v > (state.reveal[k] || 0)) state.reveal[k] = Math.min(v, 99); });
        if (r.save.chests && typeof r.save.chests === 'object') Object.keys(r.save.chests).forEach(function (k) { if (/^\d+$/.test(k)) state.chests[k] = 1; });
        if (r.save.days && typeof r.save.days === 'object') Object.keys(r.save.days).forEach(function (k) {
          var a = state.days[k], b = r.save.days[k];
          if (b && (!a || (b.m && (!a.m || b.m < a.m)))) state.days[k] = b;
        });
        trimDays();
      }
      persist(true);
      var p = sendLevels(up);
      p.then(function () { return flushPending(); }).then(function () { if (!netFail && !state.pend.length) { state.synced = Date.now(); persist(false); } });
      if (!quiet) toast(player ? 'Re-bonjour, ' + player.pseudo + ' !' : 'Connexion réussie !', 'good');
      if (!player && !resume) openPseudo();
      refresh();
    });
  }
  /* niveaux faits avant la connexion : envoyés par paquets de 100 (le serveur revérifie chaque échelle) */
  function sendLevels(up) {
    if (!up.length) return Promise.resolve(null);
    return api('batch', { levels: up.slice(0, 100) }, 20000).then(saved).then(function (r) {
      return r && r.status === 200 && up.length > 100 ? sendLevels(up.slice(100)) : r;
    });
  }
  function refresh() {
    if (!DATA) return;
    if (current === 'accueil') renderHome();
    else if (current === 'compte') renderAccount();
    else if (current === 'niveaux') renderLevels();
    else if (current === 'classement') renderRanks();
  }
  var authSettings = null;
  function loadAuthSettings() {
    if (authSettings) return Promise.resolve(authSettings);
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 6000);
    return fetch(C.supabase + '/auth/v1/settings', { headers: { apikey: C.key }, signal: ctl.signal })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.external) authSettings = j; return authSettings; })
      .catch(function () { return null; })
      .then(function (s) { clearTimeout(t); return s; });
  }
  function providerOff(p) { return !!(authSettings && authSettings.external && authSettings.external[p] === false); }
  var PROVIDERS = { google: 'Google', facebook: 'Facebook' };
  function signIn(provider) {
    if (!auth) { toast('Connexion indisponible pour le moment.', 'bad'); return; }
    loadAuthSettings().then(function () {
      if (providerOff(provider)) { toast('La connexion avec ' + PROVIDERS[provider] + ' n’est pas encore activée. En attendant, connecte-toi par e-mail.', 'bad', 6000); return; }
      justSigned = true;
      auth.signInWithOAuth({ provider: provider, options: { redirectTo: location.origin + location.pathname } }).then(function (r) {
        if (r.error) { justSigned = false; toast('Connexion impossible : ' + r.error.message, 'bad', 6000); }
      });
    });
  }
  function openEmail() {
    if (!auth) { toast('Connexion indisponible pour le moment.', 'bad'); return; }
    var emailTo = '';
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Connexion par e-mail'));
      var step1 = el('form', { novalidate: true },
        el('p', null, 'On t’envoie un code. Pas de mot de passe à retenir.'),
        el('div', { class: 'field' }, el('label', { for: 'em-in' }, 'Ton adresse e-mail'),
          el('input', { id: 'em-in', type: 'email', autocomplete: 'email', inputmode: 'email', required: true, maxlength: '200' })),
        el('p', { class: 'err', id: 'em-err' }),
        el('button', { type: 'submit', class: 'btn go', id: 'em-send' }, 'Recevoir le code'));
      var step2 = el('form', { novalidate: true, hidden: true },
        el('p', { id: 'code-msg' }),
        el('div', { class: 'field' }, el('label', { for: 'code-in' }, 'Code reçu'),
          el('input', { id: 'code-in', class: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '10' })),
        el('p', { class: 'err', id: 'code-err' }),
        el('button', { type: 'submit', class: 'btn go', id: 'code-ok' }, 'Valider'),
        el('p', null, el('button', { type: 'button', class: 'link soft', onclick: function () { step2.hidden = true; step1.hidden = false; } }, 'Changer d’adresse')));
      step1.addEventListener('submit', function (e) {
        e.preventDefault();
        var email = $('#em-in').value.trim(), err = $('#em-err');
        err.textContent = '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'Adresse e-mail invalide.'; return; }
        $('#em-send').disabled = true;
        auth.signInWithOtp({ email: email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } }).then(function (r) {
          $('#em-send').disabled = false;
          if (r.error) { err.textContent = /rate|seconds/i.test(r.error.message) ? 'Trop de demandes : réessaie dans une minute.' : 'Envoi impossible : ' + r.error.message; return; }
          emailTo = email;
          step1.hidden = true; step2.hidden = false;
          $('#code-msg').textContent = 'E-mail envoyé à ' + email + '. Tape le code reçu, ou ouvre le lien de l’e-mail sur ce téléphone.';
          $('#code-in').value = '';
          $('#code-in').focus();
        });
      });
      step2.addEventListener('submit', function (e) {
        e.preventDefault();
        var token = $('#code-in').value.replace(/\s/g, ''), err = $('#code-err');
        err.textContent = '';
        if (!/^\d{6,10}$/.test(token)) { err.textContent = 'Le code contient 6 chiffres ou plus.'; return; }
        $('#code-ok').disabled = true;
        justSigned = true;
        auth.verifyOtp({ email: emailTo, token: token, type: 'email' }).then(function (r) {
          $('#code-ok').disabled = false;
          if (r.error) { justSigned = false; err.textContent = 'Code incorrect ou expiré.'; return; }
          closeModal();
        });
      });
      sh.append(step1, step2);
      setTimeout(function () { $('#em-in').focus(); }, 50);
    });
  }
  function openPseudo() {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Ton pseudo'));
      var f = el('form', { novalidate: true },
        el('p', null, 'C’est le nom qui apparaîtra dans les classements.'),
        el('div', { class: 'field' }, el('label', { for: 'ps-in' }, 'Pseudo (3 à 16 caractères)'),
          el('input', { id: 'ps-in', type: 'text', maxlength: '16', autocomplete: 'nickname', autocapitalize: 'off', spellcheck: 'false', value: player ? player.pseudo : '' })),
        el('p', { class: 'err', id: 'ps-err' }),
        el('button', { type: 'submit', class: 'btn go', id: 'ps-ok' }, 'Valider'));
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var pseudo = $('#ps-in').value.trim(), err = $('#ps-err');
        err.textContent = '';
        if (!/^[\p{L}\p{N}_.-]{3,16}$/u.test(pseudo)) { err.textContent = 'De 3 à 16 caractères : lettres, chiffres, point, tiret ou tiret bas.'; return; }
        $('#ps-ok').disabled = true;
        api('pseudo', { pseudo: pseudo }).then(function (r) {
          $('#ps-ok').disabled = false;
          if (r.status !== 200) { err.textContent = r.error || 'Le serveur ne répond pas : réessaie.'; return; }
          player = { pseudo: r.pseudo };
          closeModal();
          toast('Bienvenue, ' + player.pseudo + ' !', 'good');
          refresh();
        });
      });
      sh.append(f);
      setTimeout(function () { $('#ps-in').focus(); }, 50);
    });
  }
  function renderAccount() {
    var box = $('#acc-box');
    box.textContent = '';
    var prog = el('p', { class: 'acct-line' }, 'Progression : ', el('b', null, plural(levelsDone(), 'niveau', 'niveaux')), ', ', el('b', null, plural(totalStars(), 'étoile', 'étoiles')),
      '. Bonus : ' + plural(state.hints, 'indice', 'indices') + ', ' + plural(state.plus, 'rallonge', 'rallonges') + ', ' + lives().n + ' vies sur ' + LMAX + '.');
    var status = el('p', { class: 'acct-sync' + (localOk ? '' : ' bad') + (session && (netFail || state.pend.length) ? ' wait' : '') }, icon(session ? 'i-cloud' : 'i-phone'), syncTxt());
    if (!session) {
      box.append(el('h3', { class: 'h-board' }, 'Mon compte'),
        el('p', { class: 'sub-board' }, 'Connecte-toi pour retrouver ta progression sur tous tes appareils et entrer au classement. Pas de mot de passe : un pseudo suffit.'),
        el('div', { class: 'stack' },
          ['google', 'facebook'].map(function (p) {
            return el('button', { type: 'button', class: 'btn' + (providerOff(p) ? ' soon' : ''), 'data-signin': p },
              'Continuer avec ' + PROVIDERS[p], providerOff(p) ? el('small', null, 'bientôt') : null);
          }),
          el('button', { type: 'button', class: 'btn', 'data-signin': 'email' }, icon('i-mail'), 'Recevoir un code par e-mail')),
        status, prog);
      if (!authSettings) loadAuthSettings().then(function (s) { if (s && current === 'compte' && !session) renderAccount(); });
    } else {
      var u = session.user || {}, prov = (u.app_metadata && u.app_metadata.provider) || 'email';
      var how = { google: 'Google', facebook: 'Facebook', email: 'e-mail' }[prov] || prov;
      box.append(el('h3', { class: 'h-board' }, player ? player.pseudo : 'Sans pseudo'),
        el('p', { class: 'sub-board' }, 'Connecté avec ' + how + (u.email ? ' · ' + u.email : '') + '. Sur un autre téléphone, connecte-toi avec le même compte : tout revient.'),
        status, prog,
        el('div', { class: 'stack' },
          el('button', { type: 'button', class: 'btn', id: 'acc-pseudo' }, icon('i-pencil'), player ? 'Changer de pseudo' : 'Choisir mon pseudo'),
          el('button', { type: 'button', class: 'btn', id: 'acc-out' }, icon('i-out'), 'Se déconnecter')),
        el('p', null, el('button', { type: 'button', class: 'link', id: 'acc-del' }, 'Supprimer mes données')));
    }
    box.append(el('p', { class: 'foot-note links' }, el('a', { href: 'confidentialite.html' }, 'Confidentialité'), ' · ', el('a', { href: 'suppression.html' }, 'Supprimer mes données (aide)')));
  }
  function signOut() {
    if (!auth) return;
    auth.signOut().then(function () { session = null; player = null; signedFor = null; toast('Déconnecté. Ta progression reste sur ce téléphone.'); refresh(); });
  }
  function confirmDelete() {
    openModal(function (sh) {
      sh.append(el('h3', { id: 'm-title' }, 'Supprimer mes données ?'));
      sh.append(el('p', null, 'Ton pseudo, tes scores et ta progression en ligne seront effacés, et tu disparaîtras des classements. Sur ce téléphone, ta progression reste.'));
      sh.append(el('div', { class: 'actions' }, el('div', { class: 'two' },
        el('button', { type: 'button', class: 'btn small danger', id: 'del-ok', onclick: function () {
          this.disabled = true;
          api('delete').then(function (r) {
            closeModal();
            if (r.status !== 200) { toast('Suppression impossible pour le moment : réessaie.', 'bad'); return; }
            toast('Tes données en ligne sont supprimées.', 'good');
            signOut();
          });
        } }, 'Supprimer'),
        el('button', { type: 'button', class: 'btn small', onclick: closeModal }, 'Annuler'))));
    });
  }

  /* --- classements --- */
  var rkTab = 'jour', rkSeq = 0;
  function renderRanks() {
    var d = today(), seq = ++rkSeq, list = $('#rk-list'), msg = $('#rk-msg'), me = $('#rk-me');
    $('#tab-day').setAttribute('aria-selected', String(rkTab === 'jour'));
    $('#tab-stars').setAttribute('aria-selected', String(rkTab === 'etoiles'));
    $('#rk-sub').textContent = rkTab === 'jour'
      ? 'Défi du ' + dateLabel(d.key) + ' : ' + d.a + ' → ' + d.b + '. Le moins de coups gagne ; à égalité, le plus rapide.'
      : 'Toutes les étoiles gagnées dans les niveaux.';
    list.textContent = '';
    msg.textContent = 'Chargement…';
    me.hidden = true;
    api('top', rkTab === 'jour' ? { board: 'jour', day: d.day } : { board: 'etoiles' }).then(function (r) {
      if (seq !== rkSeq || current !== 'classement') return;
      if (r.status !== 200) { msg.textContent = 'Classement indisponible : vérifie ta connexion.'; return; }
      msg.textContent = r.rows.length ? '' : rkTab === 'jour' ? 'Personne n’a encore réussi le défi du jour. À toi !' : 'Le classement est vide pour l’instant : sois le premier !';
      r.rows.forEach(function (x, i) {
        var v = rkTab === 'jour'
          ? el('span', { class: 'v' }, plural(x.moves, 'coup', 'coups'), x.secs !== null && x.secs !== undefined ? el('small', null, ' · ' + duree(x.secs)) : null)
          : el('span', { class: 'v' }, star(true), ' ' + x.stars, el('small', null, ' · ' + plural(x.levels, 'niveau', 'niveaux')));
        list.append(el('li', { class: 'rk' + (i < 3 ? ' top' : '') + (player && x.pseudo === player.pseudo ? ' me' : '') },
          el('span', { class: 'p' }, String(i + 1)), el('span', { class: 'nm' }, x.pseudo), v));
      });
      me.textContent = '';
      if (r.mine && r.mine.hidden) {
        me.hidden = false;
        me.append(el('span', null, 'Ton compte est en vérification : tu n’apparais pas au classement pour l’instant.'));
      } else if (r.mine) {
        me.hidden = false;
        me.append(el('span', null, 'Ta place : ' + rankTxt(r.mine.rank)),
          el('span', null, rkTab === 'jour' ? plural(r.mine.moves, 'coup', 'coups') : plural(r.mine.stars, 'étoile', 'étoiles')));
      } else if (!session) {
        me.hidden = false;
        me.append(el('span', null, 'Connecte-toi pour être classé.'), el('button', { type: 'button', class: 'btn small primary', onclick: function () { go('compte'); } }, 'Me connecter'));
      } else if (!player) {
        me.hidden = false;
        me.append(el('span', null, 'Choisis un pseudo pour apparaître.'), el('button', { type: 'button', class: 'btn small primary', onclick: openPseudo }, 'Pseudo'));
      }
    });
  }

  /* ================= installation et mises à jour ================= */
  var swReg = null, reloadWhenFree = false;
  function busy() { return current === 'jeu' && G && !G.done || $('#modal').classList.contains('on'); }
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    var activate = function (w) { if (w && navigator.serviceWorker.controller) w.postMessage('skipWaiting'); };
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      swReg = reg;
      activate(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        if (w) w.addEventListener('statechange', function () { if (w.state === 'installed') activate(w); });
      });
    }).catch(function () { /* pas de mise en cache */ });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) { hadController = true; return; }   // première installation : rien à recharger
      if (reloaded) return;
      if (busy() && !document.hidden) { reloadWhenFree = true; return; }   // on attend la fin de la partie
      reloaded = true;
      location.reload();
    });
  }
  var hiddenAt = 0;
  function onVisibility() {
    if (document.hidden) {
      hiddenAt = Date.now();
      if (G && !G.done) { clockStop(); saveCur(); }
      sendSave(true);
      if (reloadWhenFree) location.reload();   // la nouvelle version se charge sans qu'on le voie
      return;
    }
    clockRun();
    renderInv();
    if (Date.now() - hiddenAt > 60000) {
      if (swReg) swReg.update().catch(function () { /* hors ligne */ });
      if (session && Date.now() - lastPull > 60000) onSignedIn(true, true);   // ce qui a été joué sur un autre appareil
    }
  }

  /* ================= branchements ================= */
  function wire() {
    addEventListener('hashchange', route);
    document.addEventListener('click', function (e) {
      var t = e.target.closest('button');
      if (!t || t.disabled) return;
      if (t.dataset.k) { typeKey(t.dataset.k); return; }
      if (t.dataset.pos !== undefined && t.classList.contains('cell')) { selectCell(+t.dataset.pos); return; }
      if (t.dataset.level) { startLevel(+t.dataset.level); return; }
      if (t.dataset.back) { back(t.dataset.back); return; }
      if (t.dataset.signin) { if (t.dataset.signin === 'email') openEmail(); else signIn(t.dataset.signin); return; }
      switch (t.id) {
        case 'key-ok': validate(); break;
        case 'key-del': erase(); break;
        case 'btn-undo': undo(); break;
        case 'btn-hint': useHint(); break;
        case 'btn-more': openMore(); break;
        case 'btn-leave': leaveGame(); break;
        case 'btn-play': {
          var c = state.cur;
          if (c && c.mode === 'niveau') startLevel(c.n);
          else { var n = nextLevel(); if (n) startLevel(n); else go('niveaux'); }
          break;
        }
        case 'btn-daily': startDaily(); break;
        case 'btn-inv': case 'btn-inv2': openInventory(); break;
        case 'btn-levels': go('niveaux'); break;
        case 'btn-ranks': go('classement'); break;
        case 'btn-rules': openRules(); break;
        case 'btn-account': go('compte'); break;
        case 'btn-sound': state.sound = !state.sound; persist(false); renderSoundBtn(); if (state.sound) sound('ok'); break;
        case 'tab-day': rkTab = 'jour'; renderRanks(); break;
        case 'tab-stars': rkTab = 'etoiles'; renderRanks(); break;
        case 'acc-pseudo': openPseudo(); break;
        case 'ios-tip-x': state.iosTip = true; persist(false); $('#ios-tip').hidden = true; break;
        case 'acc-out': signOut(); break;
        case 'acc-del': confirmDelete(); break;
      }
    });
    $('#modal').addEventListener('click', function (e) { if (e.target === e.currentTarget && !modalLock) closeModal(); });
    document.addEventListener('keydown', function (e) {
      if ($('#modal').classList.contains('on')) { if (e.key === 'Escape' && !modalLock) closeModal(); return; }
      if (current !== 'jeu' || !G || e.ctrlKey || e.metaKey || e.altKey) return;
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT') return;
      var k = e.key;
      if (/^[a-zA-Z]$/.test(k)) { typeKey(k.toUpperCase()); e.preventDefault(); }
      else if (k === 'Backspace' || k === 'Delete') { erase(); e.preventDefault(); }
      else if (k === 'Enter') { validate(); e.preventDefault(); }
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        if (G.done) return;
        var s = G.sel < 0 ? (k === 'ArrowLeft' ? G.L : -1) : G.sel;
        G.sel = (s + (k === 'ArrowLeft' ? -1 : 1) + G.L) % G.L;
        renderCurrent();
        e.preventDefault();
      }
    });
    addEventListener('online', function () { netFail = false; flushPending(); sendSave(); });
    document.addEventListener('visibilitychange', onVisibility);
    addEventListener('pagehide', function () { sendSave(true); });
  }

  function init() {
    buildKeyboard();
    wire();
    registerSW();
    var authReady = self.SupabaseAuth ? initAuth() : Promise.resolve();
    loadData().then(function () {
      if (state.curDay && state.curDay.n !== today().day) { state.curDay = null; persist(false); }
      setInterval(tick, 1000);
      route();
      var g0 = new URLSearchParams(location.search).get('go');
      if (g0) {
        history.replaceState(null, '', location.pathname + location.hash);
        if (g0 === 'defi') startDaily(); else if (g0 === 'niveaux') go('niveaux');
      }
      if (!localOk) toast('Ce navigateur n’enregistre pas la progression (navigation privée ?). Connecte-toi pour ne rien perdre.', 'bad', 7000);
      return authReady;
    }).then(function () { maybeSignedIn(); }).catch(function (e) {
      console.error(e);
      toast('Impossible de charger les mots. Vérifie ta connexion, puis recharge la page.', 'bad', 0, { label: 'Recharger', run: function () { location.reload(); } });
    });
  }
  /* accès en lecture pour les tests automatiques */
  self.LILOAPP = { game: function () { return G; }, state: function () { return state; }, dict: function () { return DICT; }, data: function () { return DATA; }, solution: solution, screen: function () { return current; },
    lives: function () { return lives().n; }, nextLife: nextLifeMs, elapsed: elapsed, skew: function () { return skew; }, lastShare: function () { return lastShare; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
