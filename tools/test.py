"""Test de bout en bout de Liloword dans Chrome (format téléphone), serveur Supabase simulé.

  python3 tools/test.py

Le serveur simulé rejoue chaque partie comme la fonction Edge (mêmes fichiers de mots et de niveaux, versions comprises).
"""
import base64
import datetime
import json
import os
import pathlib
import re
import subprocess
import sys
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS, SHOTS = ROOT / 'docs', ROOT / 'shots'
SHOTS.mkdir(exist_ok=True)
PORT = 8766
URL = f'http://127.0.0.1:{PORT}/'
SB = 'https://kwocfntnpsambrdakjpi.supabase.co'
FN = SB + '/functions/v1/liloword'
fails, errors = [], []

WORDS = {l.strip() for l in (DOCS / 'mots.txt').read_text('utf-8').splitlines() if l.strip() and not l.startswith('#')}
LEVELS, VERSIONS, DAYS, EPOCH = [], [], [], None
for line in (DOCS / 'niveaux.txt').read_text('utf-8').splitlines():
    if line.startswith('#JOURS'):
        EPOCH = datetime.date.fromisoformat(line.split()[1])
    elif line and not line.startswith('#'):
        p = line.split()
        if EPOCH:
            DAYS.append((p[0], p[1], int(p[2])))
        else:
            LEVELS.append((p[1], p[2], int(p[3])))
            VERSIONS.append({(p[1], p[2])} | {(p[i], p[i + 1]) for i in range(4, len(p) - 1, 2)})
TODAY = (datetime.datetime.now(datetime.timezone.utc).date() - EPOCH).days


def check(a, b, chain):
    if not isinstance(chain, list) or not 2 <= len(chain) <= 61 or chain[0] != a or chain[-1] != b:
        return None
    seen = set()
    for i, w in enumerate(chain):
        if not isinstance(w, str) or len(w) != len(a) or w not in WORDS or w in seen:
            return None
        seen.add(w)
        if i and sum(x != y for x, y in zip(chain[i - 1], w)) != 1:
            return None
    return len(chain) - 1


def replay(log):
    """Comme LW.replay : « DEPART MOT < MOT … » → (départ, arrivée, coups, échelle) ou None."""
    toks = log.split() if isinstance(log, str) else log
    if not isinstance(toks, list) or not 2 <= len(toks) <= 122 or toks[0] not in WORDS:
        return None
    chain, moves = [toks[0]], 0
    for i, w in enumerate(toks[1:], 1):
        if w == '<':
            if len(chain) < 2 or i == len(toks) - 1:
                return None
            chain.pop()
            continue
        if not isinstance(w, str) or len(w) != len(chain[0]) or w not in WORDS or w in chain or sum(x != y for x, y in zip(chain[-1], w)) != 1:
            return None
        chain.append(w)
        moves += 1
        if moves > 60:
            return None
    if toks.index(chain[-1]) != len(toks) - 1:
        return None
    return chain[0], chain[-1], moves, chain


def stars(m, par):
    return 3 if m <= par else 2 if m <= par + 2 else 1


def ok(cond, msg):
    print(('PASS  ' if cond else 'FAIL  ') + msg)
    if not cond:
        fails.append(msg)


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip('=')


TOKEN = b64({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b64({'sub': 'u-1', 'exp': 4102444800, 'session_id': 's-1'}) + '.signature'
SESSION = {'access_token': TOKEN, 'token_type': 'bearer', 'expires_in': 3600, 'expires_at': 4102444800, 'refresh_token': 'r-1',
           'user': {'id': 'u-1', 'aud': 'authenticated', 'role': 'authenticated', 'email': 'koala@example.com', 'app_metadata': {'provider': 'email'}, 'user_metadata': {}}}


class FakeServer:
    """Imite la fonction Edge « liloword » : jeton exigé, échelles vérifiées, meilleurs scores gardés."""

    def __init__(self, levels=None, save=None, skew=0):
        self.player, self.save, self.levels, self.daily = None, save, dict(levels or {}), {}
        self.calls, self.batches, self.started, self.lstarted, self.skew = [], [], set(), set(), skew

    def totals(self):
        return sum(v[1] for v in self.levels.values()), len(self.levels)

    def handle(self, route, request):
        cors = {'Access-Control-Allow-Origin': f'http://127.0.0.1:{PORT}', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS'}
        if request.method == 'OPTIONS':
            return route.fulfill(status=204, headers=cors)
        b = json.loads(request.post_data or '{}')
        op, code, out = b.get('op'), 200, {}
        self.calls.append(op)
        authed = request.headers.get('authorization') == 'Bearer ' + TOKEN
        me = (self.player or {}).get('pseudo', 'Joueur 1A2B')
        if op == 'top':
            if b.get('board') == 'jour':
                rows = [{'pseudo': 'Mbappe237', 'moves': 3, 'secs': 41}]
                mine = None
                if authed and b.get('day') in self.daily:
                    d = self.daily[b['day']]
                    rows.append({'pseudo': me, 'moves': d['moves'], 'secs': d['secs']})
                    mine = {'moves': d['moves'], 'secs': d['secs'], 'rank': 2}
                out = {'board': 'jour', 'day': b.get('day'), 'rows': rows, 'mine': mine}
            else:
                s, n = self.totals()
                rows = [{'pseudo': 'Mbappe237', 'stars': 600, 'levels': 200}]
                if authed and n:
                    rows.append({'pseudo': me, 'stars': s, 'levels': n})
                out = {'board': 'etoiles', 'rows': rows, 'mine': {'stars': s, 'levels': n, 'rank': 2} if authed and n else None}
        elif not authed:
            code, out = 401, {'error': 'connexion requise'}
        elif op == 'me':
            out = {'player': self.player, 'save': self.save, 'hidden': False,
                   'levels': [[n, v[0], v[1], v[2], v[3] if len(v) > 3 else None, v[4] if len(v) > 4 and v[4] else v[2]] for n, v in sorted(self.levels.items())]}
        elif op == 'pseudo':
            p = b.get('pseudo', '')
            if p.lower() == 'pris':
                code, out = 409, {'error': 'Ce pseudo est déjà pris.'}
            else:
                self.player = {'pseudo': p}
                out = {'ok': True, 'pseudo': p}
        elif op == 'save':
            self.save = b.get('data')
            out = {'ok': True}
        elif op == 'start' and b.get('kind') == 'niveau':
            self.lstarted.add(b.get('n'))
            out = {'ok': True}
        elif op == 'start':
            self.started.add(b.get('day'))
            out = {'ok': True}
        elif op == 'submit' and b.get('kind') == 'jour':
            a, t, par = DAYS[b['day'] % len(DAYS)]
            r = replay(b.get('log') or b.get('chain')) if b.get('day') in (TODAY, TODAY - 1) else None
            m = r[2] if r and r[0] == a and r[1] == t else None
            if m is None:
                code, out = 422, {'error': 'échelle refusée'}
            else:
                old = self.daily.get(b['day'])
                if not old or m < old['moves']:
                    self.daily[b['day']] = {'moves': m, 'secs': 12 if b['day'] in self.started else None}
                out = {'ok': True, 'moves': self.daily[b['day']]['moves'], 'secs': self.daily[b['day']]['secs'], 'rank': 1 if m <= 3 else 2, 'count': 2}
        elif op == 'submit':
            n = b.get('n')
            r = replay(b.get('log') or b.get('chain'))
            if not (isinstance(n, int) and 1 <= n <= len(LEVELS)) or not r or (r[0], r[1]) not in VERSIONS[n - 1]:
                code, out = 422, {'error': 'partie refusée'}
            elif n > max(self.levels or [0]) + 1:
                code, out = 409, {'error': 'niveau pas encore débloqué'}
            else:
                m = r[2]
                self.keep(n, m, stars(m, LEVELS[n - 1][2]), ' '.join(r[3]), b.get('secs'), b.get('log'))
                s, k = self.totals()
                out = {'ok': True, 'moves': m, 'levelStars': stars(m, LEVELS[n - 1][2]), 'stars': s, 'levels': k, 'rank': 2}
        elif op == 'batch' and len(b.get('levels') or []) > 300:
            code, out = 400, {'error': 'paramètres'}
        elif op == 'batch':
            self.batches.append(b.get('levels'))
            top = max(self.levels or [0])
            for x in sorted((x for x in b.get('levels') or [] if isinstance(x, list) and isinstance(x[0], int)), key=lambda x: x[0]):
                r = replay(x[1]) if isinstance(x[1], str) else None
                if not r or not 1 <= x[0] <= len(LEVELS) or (r[0], r[1]) not in VERSIONS[x[0] - 1] or x[0] > top + 1:
                    continue
                self.keep(x[0], r[2], stars(r[2], LEVELS[x[0] - 1][2]), ' '.join(r[3]), x[2] if len(x) > 2 else None, x[1])
                top = max(top, x[0])
            s, k = self.totals()
            out = {'ok': True, 'stars': s, 'levels': k, 'rank': 2}
        elif op == 'delete':
            self.player, self.save, self.levels, self.daily = None, None, {}, {}
            out = {'ok': True, 'account': True}
        else:
            code, out = 404, {'error': 'opération inconnue'}
        out['now'] = int(time.time() * 1000) + self.skew
        route.fulfill(status=code, headers={**cors, 'Content-Type': 'application/json'}, body=json.dumps(out))

    def keep(self, n, m, s, c, secs=None, log=None):
        old = self.levels.get(n)
        if not old or m < old[0]:
            self.levels[n] = (m, max(s, old[1] if old else 0), c, secs, log or c)


def watch(p, tag):
    p.on('console', lambda m: errors.append(f'[{tag}] console.{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    p.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))


def new_page(b, server, tag, signed=False, init_state=None, settings=None, **kw):
    extra = {'user_agent': kw['ua']} if kw.get('ua') else {}
    ctx = b.new_context(viewport={'width': kw.get('w', 390), 'height': kw.get('h', 844)}, device_scale_factor=2, is_mobile=kw.get('mobile', True), has_touch=True,
                        locale='fr-FR', timezone_id='Europe/Moscow', reduced_motion=kw.get('motion', 'reduce'), **extra)
    if signed:
        ctx.add_init_script(f"try {{ if (!localStorage.getItem('liloword-auth')) localStorage.setItem('liloword-auth', {json.dumps(json.dumps(SESSION))}); }} catch (e) {{}}")
    if init_state is not None:
        ctx.add_init_script(f"try {{ if (!localStorage.getItem('liloword-v2')) localStorage.setItem('liloword-v2', {json.dumps(json.dumps(init_state))}); }} catch (e) {{}}")
    ctx.route(FN + '*', server.handle)
    def auth_route(r, q):
        h = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info, x-supabase-api-version'}
        if q.method == 'OPTIONS':
            return r.fulfill(status=204, headers=h)
        if '/auth/v1/settings' in q.url and settings is not None:
            return r.fulfill(status=200, headers={**h, 'Content-Type': 'application/json'}, body=json.dumps(settings))
        if '/auth/v1/authorize' in q.url:
            return r.fulfill(status=200, headers={'Content-Type': 'text/html'}, body='<!doctype html><title>Google</title><p>page de connexion simulée</p>')
        r.fulfill(status=200 if q.method == 'POST' and '/logout' in q.url else 401, headers=h, body='{}')
    ctx.route(SB + '/auth/**', auth_route)
    p = ctx.new_page()
    watch(p, tag)
    return ctx, p


def text(p, sel):
    return re.sub(r'[\u202f\u00a0]', ' ', p.text_content(sel) or '').strip()


def game(p):
    return p.evaluate('LILOAPP.game()')


def ready(p, timeout=30):
    """Attend que l'app ait chargé ses mots (sans wait_for_function, que la CSP de la page bloque)."""
    end = time.time() + timeout
    while time.time() < end:
        try:
            if p.evaluate('!!(window.LILOAPP && LILOAPP.data())'):
                return True
        except Exception:
            pass
        p.wait_for_timeout(100)
    raise TimeoutError('application non chargée')


def play_word(p, w):
    last = game(p)['chain'][-1]
    pos = next(i for i, (x, y) in enumerate(zip(last, w)) if x != y)
    p.click(f'#g-current [data-pos="{pos}"]')
    p.click(f'#g-kbd [data-k="{w[pos]}"]')
    p.click('#key-ok')
    p.wait_for_timeout(60)


def solve(p, extra=None):
    """Joue le plus court chemin restant ; « extra » = un détour d'abord."""
    if extra:
        play_word(p, extra)
    path = p.evaluate('(() => { const g = LILOAPP.game(); return LILOAPP.solution(g.chain[g.chain.length - 1], g.b, new Set(g.chain)); })()')
    for w in path[1:]:
        play_word(p, w)


def waste(p, until=None):
    """Joue des mots qui ne mènent pas au but (ou annule) jusqu'à la fin de la partie, ou jusqu'à « until » coups."""
    for _ in range(90):
        g = game(p)
        if g['done'] or (until is not None and g['moves'] >= until):
            return
        nxt = p.evaluate("""() => { const g = LILOAPP.game(), d = LILOAPP.dict(), cur = g.chain[g.chain.length - 1], A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
            for (let i = 0; i < cur.length; i++) for (const c of A) { const w = cur.slice(0, i) + c + cur.slice(i + 1);
              if (w !== cur && d.has(w) && !g.chain.includes(w) && w !== g.b) return w; } return null; }""")
        if nxt:
            play_word(p, nxt)
        else:
            p.click('#btn-undo')
            p.wait_for_timeout(60)


def no_overflow(p, label):
    w = p.evaluate('[document.documentElement.scrollWidth, innerWidth]')
    ok(w[0] <= w[1], f'{label} : pas de débordement horizontal ({w[0]} ≤ {w[1]})')


def inside(p, inner, outer, label):
    a, b = p.locator(inner).bounding_box(), p.locator(outer).bounding_box()
    good = a and b and a['x'] >= b['x'] - 1 and a['x'] + a['width'] <= b['x'] + b['width'] + 1
    ok(good, f'{label} ({a and round(a["width"])} px dans {b and round(b["width"])} px)')


srv = subprocess.Popen([sys.executable, str(ROOT / 'tools/serve.py'), str(DOCS), str(PORT)])
time.sleep(0.7)
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox'])

        # ---------- joueur sans compte ----------
        anon = FakeServer()
        ctx, p = new_page(br, anon, 'anonyme')
        p.goto(URL)
        ready(p)
        p.wait_for_timeout(300)
        ok(p.evaluate('LILOAPP.dict().size') == len(WORDS), f"dictionnaire chargé ({p.evaluate('LILOAPP.dict().size')} mots)")
        ok(p.evaluate("navigator.serviceWorker.ready.then(r => !!r.active)"), 'service worker actif')
        ok(text(p, '#play-sub') == 'Niveau 1', f"accueil : « {text(p, '#play-sub')} »")
        a, t, par = DAYS[TODAY % len(DAYS)]
        ok(f'{a} → {t}' in text(p, '#daily-sub'), f"défi du jour annoncé : {text(p, '#daily-sub')}")
        p.screenshot(path=str(SHOTS / '01-accueil.png'))
        no_overflow(p, 'accueil')

        p.click('#btn-play')
        p.wait_for_selector('#modal.on', timeout=3000)
        ok('Comment jouer' in text(p, '#sheet'), 'première partie : les règles s’affichent')
        p.screenshot(path=str(SHOTS / '02-regles.png'))
        p.click('#sheet .btn.go'); p.wait_for_timeout(200)
        ok(text(p, '#g-title') == 'Niveau 1' and text(p, '#g-challenge') == 'Passe de VOIR à SOIN', f"partie : {text(p, '#g-title')} · {text(p, '#g-challenge')}")
        ok(p.locator('#g-current .cell').count() == 4 and p.locator('#g-current .cell.match').count() == 2, 'VOIR dans 4 bonbons, étoile sur O et I')
        ok(text(p, '#g-target') == 'SOIN' and text(p, '#g-moves') == '0/6 coups' and text(p, '#g-goal') == 'objectif 2' and re.fullmatch(r'0:0\d', text(p, '#g-time')),
           f"mot à atteindre en vert, « 0/6 coups » (6 coups permis), chrono {text(p, '#g-time')}, « objectif 2 »")
        ok(p.is_disabled('#key-ok') and text(p, '#hint-count') == '3', 'Valider grisé au départ, 3 indices')
        ok([text(p, f'#g-kbd .kbd-row:nth-child({i}) ') for i in (1, 2)] == ['AZERTYUIOP', 'QSDFGHJKLM'] and text(p, '#g-kbd .kbd-row:nth-child(3)') == 'WXCVBNValider', 'clavier AZERTY avec effacement et Valider')
        p.screenshot(path=str(SHOTS / '03-partie.png'))

        p.click('#g-kbd [data-k="S"]'); p.wait_for_timeout(100)
        ok('Touche d’abord' in text(p, '#g-note'), 'lettre tapée sans case choisie : consigne')
        p.click('#g-current [data-pos="3"]'); p.click('#g-kbd [data-k="N"]')
        ok(p.locator('#g-current .cell.sel.changed').count() == 1 and not p.is_disabled('#key-ok'), 'case choisie et lettre écrite en bleu, Valider actif')
        p.click('#key-ok'); p.wait_for_timeout(100)
        ok('VOIN' in text(p, '#g-note') and 'dictionnaire' in text(p, '#g-note') and len(game(p)['chain']) == 1, 'VOIN refusé (pas dans le dictionnaire), aucun coup compté')
        p.screenshot(path=str(SHOTS / '04-refus.png'))
        p.click('#key-del'); p.wait_for_timeout(300)
        ok(''.join(game(p)['draft']) == 'VOIR' and p.is_disabled('#key-ok'), 'effacement : la lettre d’origine revient')
        # une seule lettre change par coup
        p.click('#g-current [data-pos="0"]'); p.click('#g-kbd [data-k="S"]'); p.click('#g-current [data-pos="3"]'); p.click('#g-kbd [data-k="N"]')
        ok(''.join(game(p)['draft']) == 'VOIN', 'changer une autre case remet la première lettre')
        p.click('#key-del'); p.wait_for_timeout(300)

        # indice : la case, puis la lettre
        p.click('#btn-hint'); p.wait_for_timeout(100)
        ok(p.locator('#g-current .cell.hint').count() == 1 and text(p, '#hint-count') == '2', 'indice : une case signalée, 2 indices restants')
        p.click('#btn-hint'); p.wait_for_timeout(100)
        d = ''.join(game(p)['draft'])
        ok(d in WORDS and d != 'VOIR' and text(p, '#hint-count') == '2', f'deuxième touche : la lettre est écrite ({d}), sans indice en plus')
        p.click('#key-ok'); p.wait_for_timeout(200)
        ok(len(game(p)['chain']) == 2 and p.locator('#g-ladder .row').count() == 1 and text(p, '#g-moves') == '1/6 coups', f'coup joué : {d}, VOIR passe au-dessus, « 1/6 coups »')
        p.screenshot(path=str(SHOTS / '05-un-coup.png'))
        p.click('#btn-undo'); p.wait_for_timeout(100)
        ok(len(game(p)['chain']) == 1 and text(p, '#g-moves') == '1/6 coups' and game(p)['log'][-1] == '<', 'annuler : retour à VOIR, mais le coup reste compté (1/6)')
        solve(p)
        p.wait_for_timeout(300)
        ok(p.locator('#g-target.won').count() == 1 and p.is_hidden('#g-current'), 'mot atteint : entouré en vert')
        p.screenshot(path=str(SHOTS / '06-gagne.png'))
        p.wait_for_selector('#modal.on', timeout=4000); p.wait_for_timeout(300)
        ok(text(p, '#sheet h3') == 'Bravo !' and p.locator('#sheet .big-stars .star-on').count() == 2, f"fin : {text(p, '#sheet h3')}, 2 étoiles (3 coups avec le mot annulé)")
        ok(re.search(r'objectif 2, en \d+ s', text(p, '#sheet .line')), f"temps de résolution : {text(p, '#sheet .line')}")
        ok('Connecte-toi' in text(p, '#end-rank'), 'joueur sans compte : invitation à se connecter')
        p.screenshot(path=str(SHOTS / '07-fin.png'))
        st = p.evaluate('LILOAPP.state()')
        ok(st['lv']['1']['m'] == 3 and st['lv']['1']['s'] == 2 and st['lv']['1']['g'].split()[2] == '<' and st['lv']['1']['t'] >= 1 and st['hints'] == 2,
           f"progression gardée sur le téléphone : {st['lv']['1']}, {st['hints']} indices")
        ok(st['combo'] == 0 and st['lives']['n'] == 5, 'combo à zéro (pas 3 étoiles), 5 vies')
        ok('submit' not in anon.calls, 'rien n’est envoyé sans compte')
        ok(p.locator('.confetti').count() == 0, 'réglage « moins d’animations » : pas de confettis')

        # niveau suivant, un détour, quitter puis reprendre
        p.click('#sheet .btn.go'); p.wait_for_timeout(300)
        g2 = game(p)
        mine = p.evaluate('LW.pick(LILOAPP.data().levels[1], LILOAPP.state().seed, 0)')
        ok(text(p, '#g-title') == 'Niveau 2' and (g2['a'], g2['b']) == (mine['a'], mine['b']) and (g2['a'], g2['b']) in VERSIONS[1] and g2['max'] == 6,
           f"niveau 2 : la version de ce joueur, {g2['a']} → {g2['b']}, 6 coups permis")
        first = p.evaluate('(() => { const g = LILOAPP.game(); return LILOAPP.solution(g.a, g.b)[1]; })()')
        play_word(p, first)
        p.click('#btn-leave'); p.wait_for_timeout(300)
        ok(p.evaluate('LILOAPP.screen()') == 'niveaux', 'retour : écran des niveaux')
        ok(p.locator('.lv[data-level="1"].done .star-on').count() == 2 and p.locator('.lv[data-level="2"].next').count() == 1 and p.is_disabled('.lv[data-level="3"]'),
           'niveaux : 1 fait (2 étoiles), 2 à jouer, 3 verrouillé')
        p.screenshot(path=str(SHOTS / '08-niveaux.png'))
        p.click('#s-levels [data-back]'); p.wait_for_timeout(200)
        ok(text(p, '#play-sub') == 'Reprendre le niveau 2', 'accueil : « Reprendre le niveau 2 »')
        p.click('#btn-play'); p.wait_for_timeout(300)
        ok(game(p)['chain'] == [g2['a'], first] and game(p)['moves'] == 1, 'partie reprise où elle en était')

        # abandon : solution montrée, niveau non validé
        p.click('#btn-more'); p.wait_for_selector('#modal.on')
        p.click('#sheet button:has-text("Voir une solution")'); p.wait_for_timeout(150)
        p.click('#sheet button:has-text("Abandonner")'); p.wait_for_timeout(300)
        ok('Une solution' in text(p, '#sheet') and p.locator('#sheet .path').count() == 1 and '2' not in p.evaluate('LILOAPP.state().lv'), 'abandon : une solution, niveau 2 non validé')
        ok(p.evaluate('LILOAPP.lives()') == 4 and p.evaluate("LILOAPP.state().reveal['2']") == 1 and 'reste 4 vies' in text(p, '#sheet'), 'voir la solution coûte une vie')
        p.screenshot(path=str(SHOTS / '09-solution.png'))
        p.click('#sheet button:has-text("Rejouer")'); p.wait_for_timeout(300)
        g2b = game(p)
        ok((g2b['a'], g2b['b']) != (g2['a'], g2['b']) and (g2b['a'], g2b['b']) in VERSIONS[1], f"rejoué : une autre version du niveau 2 ({g2b['a']} → {g2b['b']}), la solution vue ne sert plus")
        solve(p, extra=None)
        p.wait_for_selector('#modal.on', timeout=4000)
        ok('2' in p.evaluate('LILOAPP.state().lv'), 'niveau 2 réussi après avoir rejoué')
        p.click('#sheet .x'); p.wait_for_timeout(100)

        # défi du jour
        p.evaluate("location.hash = '#accueil'"); p.wait_for_timeout(300)
        p.click('#btn-daily'); p.wait_for_timeout(300)
        gd = game(p)
        ok(gd['mode'] == 'jour' and gd['a'] == a and gd['b'] == t and text(p, '#g-title') == 'Défi du jour', f"défi du jour : {a} → {t}, objectif {par}")
        solve(p)
        p.wait_for_selector('#modal.on', timeout=4000); p.wait_for_timeout(200)
        ok(p.locator('#sheet button:has-text("Partager")').count() == 1 and ' en ' in text(p, '#sheet .line'), f"fin du défi : {text(p, '#sheet .line')}")
        ok('Cadeau du jour' in text(p, '#sheet .gift') and p.evaluate('LILOAPP.state().streak.n') == 1, f"premier défi réussi : {text(p, '#sheet .gift')}")
        p.click('#sheet button:has-text("Partager")'); p.wait_for_timeout(300)
        shared = p.evaluate('LILOAPP.lastShare()')
        words_in = [w for w in game(p)['chain'] if w in shared]
        ok(shared.startswith('Liloword · défi du') and re.search('[🟩🟨]', shared) and not words_in, f"partage sans aucun mot : {shared!r}")
        p.screenshot(path=str(SHOTS / '10-defi-fini.png'))
        p.click('#sheet button:has-text("Accueil")'); p.wait_for_timeout(300)
        ok(text(p, '#daily-r') == 'fait' and 'série de 1 jour' in text(p, '#daily-sub'), f"accueil : défi du jour « fait », {text(p, '#daily-sub')}")

        # mot de 6 lettres sur un petit téléphone : tout tient dans l'ardoise
        n6 = next(i + 1 for i, lv in enumerate(LEVELS) if len(lv[0]) == 6)
        ctx6, q6 = new_page(br, FakeServer(), 'six-lettres', init_state={'v': 2, 'rules': True, 'lv': {str(k): {'m': 9, 's': 1, 'c': ''} for k in range(1, n6)}}, w=360, h=640)
        q6.goto(URL + '#niveaux'); ready(q6); q6.wait_for_timeout(300)
        q6.click(f'.lv[data-level="{n6}"]'); q6.wait_for_timeout(300)
        play_word(q6, q6.evaluate('(() => { const g = LILOAPP.game(); return LILOAPP.solution(g.a, g.b)[1]; })()'))
        inside(q6, '#g-current', '#g-board', f'niveau {n6} (6 lettres) sur 360 px : cases dans l’ardoise')
        inside(q6, '#g-ladder .row', '#g-board', 'ligne déjà écrite dans l’ardoise')
        kb = q6.locator('#g-kbd').bounding_box()
        ok(kb['y'] + kb['height'] <= 640 + 1, f"clavier entièrement visible ({kb['y'] + kb['height']:.0f} ≤ 640)")
        no_overflow(q6, 'six lettres')
        q6.screenshot(path=str(SHOTS / '11-six-lettres.png'))
        ctx6.close()

        # carte des mondes et coffre du niveau 10
        ctx10, q10 = new_page(br, FakeServer(), 'coffre', init_state={'v': 2, 'rules': True, 'lv': {str(k): {'m': 3, 's': 3, 'c': ''} for k in range(1, 10)}}, motion='no-preference')
        q10.goto(URL + '#niveaux'); ready(q10); q10.wait_for_timeout(500)
        ok(q10.locator('.world').count() == 20 and text(q10, '.world[data-w="0"] .world-head b') == 'Village Bonbon', f"carte : {q10.locator('.world').count()} mondes, le premier est « Village Bonbon »")
        ok(q10.locator('.lv[data-level="10"].next .pin').count() == 1 and q10.locator('.world[data-w="0"] .chest:not(.open)').count() == 5, 'carte : « Toi » sur le niveau 10, 5 coffres fermés dans le monde 1')
        bx, sc = q10.locator('.lv[data-level="10"]').bounding_box(), q10.locator('#lv-scroll').bounding_box()
        ok(bx and sc['y'] <= bx['y'] and bx['y'] + bx['height'] <= sc['y'] + sc['height'], 'carte : le niveau à jouer est à l’écran')
        q10.screenshot(path=str(SHOTS / '13-carte.png'))
        q10.click('.lv[data-level="10"]'); q10.wait_for_timeout(300)
        solve(q10)
        q10.wait_for_selector('#modal.on', timeout=4000); q10.wait_for_timeout(300)
        st10 = q10.evaluate('LILOAPP.state()')
        ok(q10.locator('#sheet .gift').count() == 1 and 'Coffre du niveau 10' in text(q10, '#sheet .gift') and st10['chests'].get('10') == 1 and st10['hints'] == 4,
           f"niveau 10 réussi : {text(q10, '#sheet .gift')}, {st10['hints']} indices")
        ok(q10.locator('.confetti i').count() > 20, 'confettis à la victoire')
        q10.screenshot(path=str(SHOTS / '14-coffre.png'))
        q10.click('#sheet button:has-text("Rejouer")'); q10.wait_for_timeout(300)
        solve(q10)
        q10.wait_for_selector('#modal.on', timeout=4000); q10.wait_for_timeout(300)
        ok(q10.locator('#sheet .gift').count() == 0 and q10.evaluate('LILOAPP.state().hints') == 4, 'niveau 10 rejoué : le coffre ne se rouvre pas')
        q10.click('#sheet button:has-text("Niveaux")'); q10.wait_for_timeout(500)
        ok(q10.locator('.world[data-w="0"] .chest.open').count() == 1 and q10.locator('.lv[data-level="11"].next').count() == 1, 'carte : coffre 10 ouvert, « Toi » passe au niveau 11')
        for _ in range(30):
            q10.evaluate("document.querySelector('#lv-scroll').scrollTop += 2500"); q10.wait_for_timeout(40)
        q10.evaluate("document.querySelector('#lv-scroll').scrollTop = 1e9"); q10.wait_for_timeout(400)
        ok(q10.locator('.lv[data-level="1000"]').count() == 1 and q10.is_disabled('.lv[data-level="1000"]'), 'carte : le niveau 1 000 est au bout, verrouillé')
        no_overflow(q10, 'carte des mondes')
        ctx10.close()

        # beaucoup de niveaux faits avant la connexion : envoyés par paquets de 100
        many = FakeServer()
        many.player = {'pseudo': 'Lilo'}
        ctxm, qm = new_page(br, many, 'paquets', signed=True, init_state={'v': 2, 'rules': True, 'lv': {str(k): {'m': 9, 's': 1, 'c': 'VOIR SOIR SOIN'} for k in range(1, 231)}})
        qm.goto(URL); ready(qm)
        for _ in range(50):
            if len(many.batches) >= 3:
                break
            qm.wait_for_timeout(100)
        ok([len(x) for x in many.batches] == [100, 100, 30], f"230 niveaux faits hors ligne : envoyés en paquets {[len(x) for x in many.batches]}")
        ctxm.close()

        # ---------- coups permis, vies, rallonge, recommencer, combo, chrono ----------
        base = {'v': 2, 'rules': True, 'seed': 4242, 'combo': 2, 'plus': 1, 'lv': {str(k): {'m': 2, 's': 3, 'c': ''} for k in range(1, 3)}}
        cv, v = new_page(br, FakeServer(), 'vies', init_state=base, w=360, h=740)
        v.goto(URL); ready(v); v.wait_for_timeout(300)
        ok(text(v, '#btn-inv .js-lives') == '5' and text(v, '#btn-inv .js-hints') == '3' and text(v, '#btn-inv .js-plus') == '1' and 'combo ×2' in text(v, '#play-sub'),
           f"accueil : 5 vies, 3 indices, 1 rallonge, « {text(v, '#play-sub')} »")
        no_overflow(v, 'accueil avec les vies sur 360 px')
        v.click('#btn-play'); v.wait_for_timeout(300)
        g3 = game(v)
        ok(g3['n'] == 3 and g3['max'] == v.evaluate(f"LW.maxMoves({g3['par']})") and text(v, '#g-moves') == f"0/{g3['max']} coups", f"niveau 3 : {g3['max']} coups permis pour l’objectif {g3['par']}")
        v.wait_for_timeout(1300)
        e1 = v.evaluate('LILOAPP.elapsed()')
        v.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))")
        v.wait_for_timeout(1500)
        e2 = v.evaluate('LILOAPP.elapsed()')
        v.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange'))")
        v.wait_for_timeout(1200)
        e3 = v.evaluate('LILOAPP.elapsed()')
        ok(e1 >= 1100 and abs(e2 - e1) < 150 and e3 - e2 >= 1000 and re.fullmatch(r'0:0[2-9]', text(v, '#g-time')), f"chrono : {e1} ms, arrêté en arrière-plan ({e2} ms), reparti ({e3} ms), affiché {text(v, '#g-time')}")
        solve(v)
        v.wait_for_selector('#modal.on', timeout=4000); v.wait_for_timeout(300)
        st = v.evaluate('LILOAPP.state()')
        ok(st['combo'] == 3 and 'Combo ×3' in text(v, '#sheet .gift') and st['hints'] == 4, f"combo ×3 (3 nouveaux niveaux d’affilée en 3 étoiles) : {text(v, '#sheet .gift')}")
        v.screenshot(path=str(SHOTS / '15-combo.png'))
        # niveau 4 : tous les coups joués → vie perdue, rallonge proposée
        v.click('#sheet .btn.go'); v.wait_for_timeout(300)
        g4 = game(v)
        waste(v, until=g4['max'] - 2)
        ok('warn' in v.get_attribute('#g-moves', 'class') and 'Plus que 2 coups' in text(v, '#g-note'), f"plus que 2 coups : {text(v, '#g-moves')} en orange")
        waste(v)
        v.wait_for_selector('#modal.on #fail-plus', timeout=4000)
        ok(v.evaluate('LILOAPP.lives()') == 4 and v.evaluate('LILOAPP.state().combo') == 0 and v.evaluate('LILOAPP.state().cur') is None and 'Plus de coups' in text(v, '#sheet'),
           'coups épuisés : une vie perdue tout de suite, combo remis à zéro')
        v.screenshot(path=str(SHOTS / '16-plus-de-coups.png'))
        v.click('#fail-plus'); v.wait_for_timeout(300)
        g4b = game(v)
        ok(not g4b['done'] and g4b['max'] == g4['max'] + 3 and v.evaluate('LILOAPP.lives()') == 5 and v.evaluate('LILOAPP.state().plus') == 0 and v.evaluate('LILOAPP.state().combo') == 3,
           f"rallonge : {g4b['moves']}/{g4b['max']} coups, la vie et le combo sont rendus")
        waste(v)
        v.wait_for_selector('#modal.on', timeout=4000)
        ok(v.locator('#fail-plus').count() == 0 and 'Pas de rallonge' in text(v, '#sheet') and v.evaluate('LILOAPP.lives()') == 4, 'plus de rallonge : la vie est perdue')
        v.click('#sheet button:has-text("Réessayer")'); v.wait_for_timeout(300)
        g4c = game(v)
        ok(g4c['moves'] == 0 and (g4c['a'], g4c['b']) == (g4['a'], g4['b']), 'réessayer : même version du niveau, coups remis à zéro')
        # recommencer un niveau commencé : une vie
        waste(v, until=1)
        v.click('#btn-more'); v.wait_for_selector('#modal.on')
        v.click('#sheet button:has-text("Recommencer (−1 vie)")'); v.wait_for_selector('#modal.on #restart-ok'); v.click('#restart-ok'); v.wait_for_timeout(300)
        ok(v.evaluate('LILOAPP.lives()') == 3 and game(v)['moves'] == 0, 'recommencer un niveau commencé coûte une vie')
        # laisser un niveau commencé pour un autre : une vie aussi
        waste(v, until=1)
        v.click('#btn-leave'); v.wait_for_timeout(300)
        v.click('.lv[data-level="1"]'); v.wait_for_selector('#modal.on #switch-ok')
        ok('Niveau 4 en cours' in text(v, '#sheet'), 'autre niveau demandé : la partie en cours est signalée')
        v.click('#switch-ok'); v.wait_for_timeout(300)
        ok(v.evaluate('LILOAPP.lives()') == 2 and game(v)['n'] == 1, 'laisser le niveau 4 pour le niveau 1 coûte une vie')
        # plus de vies : on attend, ou le défi du jour
        v.evaluate("(() => { const s = LILOAPP.state(); s.lives = { n: 0, at: Date.now() }; s.cur = null; })()")
        v.click('#btn-leave'); v.wait_for_timeout(300)
        v.click('.lv[data-level="2"]'); v.wait_for_selector('#modal.on')
        ok('Plus de vies' in text(v, '#sheet') and re.search(r'Prochaine vie dans (19|20):\d\d', text(v, '#sheet')) and v.locator('#sheet button:has-text("défi du jour")').count() == 1,
           f"plus de vies : {text(v, '#sheet .line')} et le défi du jour proposé")
        v.screenshot(path=str(SHOTS / '17-plus-de-vies.png'))
        v.click('#sheet .x')
        v.evaluate("LILOAPP.state().lives = { n: 0, at: Date.now() - 41 * 60000 }")
        ok(v.evaluate('LILOAPP.lives()') == 2, 'les vies reviennent toutes seules (2 vies en 41 minutes)')
        v.evaluate("LILOAPP.state().lives = { n: 1, at: Date.now() + 3600000 }")
        ok(v.evaluate('LILOAPP.lives()') == 1, 'heure du téléphone reculée : aucune vie en plus')
        cv.close()

        # heure du téléphone avancée : connecté, les vies suivent l'heure du serveur
        early = FakeServer(skew=-2 * 3600 * 1000)
        early.player = {'pseudo': 'Lilo'}
        cl, w = new_page(br, early, 'horloge', signed=True, init_state={'v': 2, 'rules': True, 'lives': {'n': 1, 'at': int(time.time() * 1000) - 50 * 60000}})
        w.goto(URL); ready(w)
        for _ in range(40):
            if w.evaluate('LILOAPP.skew()') < -7000000:
                break
            w.wait_for_timeout(100)
        ok(w.evaluate('LILOAPP.lives()') == 1, f"téléphone en avance de 2 h : toujours 1 vie (heure du serveur, écart {w.evaluate('LILOAPP.skew()') // 60000} min)")
        cl.close()

        # écrans secondaires
        for h in ('classement', 'compte', 'niveaux'):
            p.evaluate(f"location.hash = '#{h}'"); p.wait_for_timeout(600)
            p.screenshot(path=str(SHOTS / f'12-{h}.png'))
            no_overflow(p, h)
        p.evaluate("location.hash = '#classement'"); p.wait_for_timeout(500)
        ok('Mbappe237' in text(p, '#rk-list') and 'Connecte-toi' in text(p, '#rk-me'), 'classement du jour affiché, invitation à se connecter')
        p.click('#tab-stars'); p.wait_for_timeout(400)
        ok('600' in text(p, '#rk-list'), 'classement des étoiles affiché')
        p.evaluate("location.hash = '#compte'"); p.wait_for_timeout(300)
        ok('Continuer avec Google' in text(p, '#acc-box') and 'Continuer avec Facebook' in text(p, '#acc-box'), 'compte : Google, Facebook, e-mail')
        p.click('#acc-box [data-signin="email"]'); p.wait_for_selector('#modal.on')
        p.fill('#em-in', 'pas-une-adresse'); p.click('#em-send'); p.wait_for_timeout(100)
        ok('invalide' in text(p, '#em-err'), 'e-mail invalide refusé')
        p.click('#sheet .x')

        # sauvegarde sur le téléphone, sans compte : automatique, aucun bouton
        acc = text(p, '#acc-box')
        ok('sauvegardée automatiquement sur ce téléphone' in acc and not any(w in acc for w in ('Exporter', 'Importer', 'Sauvegarder maintenant')), 'compte : sauvegarde automatique annoncée, aucun bouton de sauvegarde')
        p.screenshot(path=str(SHOTS / '20-sauvegarde-locale.png'))
        # deux copies sur le téléphone : la sauvegarde principale abîmée, la copie prend le relais
        p.evaluate("localStorage.setItem('liloword-v2', '{abîmé')"); p.reload(); ready(p)
        ok(set(p.evaluate('Object.keys(LILOAPP.state().lv)')) >= {'1', '2'}, 'sauvegarde principale abîmée : la copie de secours reprend tout')
        # navigateur qui n'enregistre rien (navigation privée) : prévenir
        c6, s6 = new_page(br, FakeServer(), 'prive')
        c6.add_init_script("Storage.prototype.setItem = function () { throw new Error('QuotaExceededError'); };")
        s6.goto(URL); ready(s6); s6.wait_for_timeout(400)
        ok('n’enregistre pas' in text(s6, '#toast') and 'n’enregistre pas' in text(s6, '#home-foot'), 'navigation privée : le joueur est prévenu')
        c6.close()

        # pages d'information (exigées par Google et Facebook)
        for page in ('confidentialite.html', 'suppression.html'):
            p.goto(URL + page); p.wait_for_timeout(300)
            ok(p.locator('.doc h2').count() >= 3 and p.locator('a.icon-btn[href="./"]').count() == 1, f'{page} : page lisible, retour au jeu')
            no_overflow(p, page)
            p.screenshot(path=str(SHOTS / f'18-{page[:-5]}.png'))
        p.goto(URL); ready(p)

        # hors connexion
        p.evaluate("location.hash = '#accueil'"); p.wait_for_timeout(200)
        ctx.set_offline(True)
        p.reload(); ready(p)
        ok(p.evaluate('LILOAPP.dict().size') == len(WORDS) and text(p, '#play-sub') == 'Niveau 3', 'hors connexion : le jeu et les mots se chargent, progression retrouvée')
        p.click('#btn-play'); p.wait_for_timeout(300)
        ok(text(p, '#g-title') == 'Niveau 3', 'hors connexion : partie jouable')
        ctx.set_offline(False)
        ctx.close()

        # ---------- connexion Google et Facebook ----------
        c3, s3 = new_page(br, FakeServer(), 'fournisseurs-off', init_state={'v': 2, 'rules': True}, settings={'external': {'google': False, 'facebook': False, 'email': True}})
        s3.goto(URL + '#compte'); ready(s3); s3.wait_for_timeout(700)
        ok(s3.locator('#acc-box .btn.soon').count() == 2 and 'bientôt' in text(s3, '#acc-box'), 'Google et Facebook pas encore activés : marqués « bientôt »')
        s3.click('#acc-box [data-signin="google"]'); s3.wait_for_timeout(600)
        ok('pas encore activée' in text(s3, '#toast') and s3.url.startswith(URL), 'toucher Google : un message, on reste dans le jeu (pas de page d’erreur)')
        s3.screenshot(path=str(SHOTS / '19-fournisseurs-off.png'))
        c3.close()
        for prov in ('google', 'facebook'):
            c4, s4 = new_page(br, FakeServer(), prov, init_state={'v': 2, 'rules': True}, settings={'external': {'google': True, 'facebook': True, 'email': True}})
            s4.goto(URL + '#compte'); ready(s4); s4.wait_for_timeout(700)
            ok(s4.locator('#acc-box .btn.soon').count() == 0, f'{prov} activé : bouton normal')
            with s4.expect_navigation(url=re.compile(r'/auth/v1/authorize'), timeout=8000):
                s4.click(f'#acc-box [data-signin="{prov}"]')
            from urllib.parse import unquote
            u = unquote(s4.url)
            ok(f'provider={prov}' in u and 'code_challenge=' in u and 'redirect_to=http://127.0.0.1:8766/' in u, f'{prov} : départ vers Supabase avec retour sur le jeu ({u.split("?")[0]})')
            c4.close()

        # ---------- joueur connecté (session e-mail simulée) ----------
        l1 = LEVELS[0]
        server = FakeServer(levels={1: (3, 2, 'VOIR SOIR SOIT SOIN')}, save={'hints': 5, 'days': {}})
        local = {'v': 2, 'rules': True, 'lv': {'1': {'m': 2, 's': 3, 'c': 'VOIR SOIR SOIN'}}}
        ctx, q = new_page(br, server, 'connecté', signed=True, init_state=local)
        q.goto(URL)
        q.wait_for_selector('#modal.on #ps-in', timeout=30000)
        ok(True, 'connecté sans pseudo : choix du pseudo demandé')
        q.fill('#ps-in', 'ab'); q.click('#ps-ok'); q.wait_for_timeout(150)
        ok('3 à 16' in text(q, '#ps-err'), 'pseudo trop court refusé')
        q.fill('#ps-in', 'pris'); q.click('#ps-ok'); q.wait_for_timeout(300)
        ok('déjà pris' in text(q, '#ps-err'), 'pseudo déjà pris signalé')
        q.fill('#ps-in', 'Lilo237')
        q.screenshot(path=str(SHOTS / '13-pseudo.png'))
        q.click('#ps-ok'); q.wait_for_timeout(500)
        ok(server.player == {'pseudo': 'Lilo237'}, 'pseudo enregistré sur le serveur')
        ok(server.batches and server.batches[0] == [[1, 'VOIR SOIR SOIN', None]] and server.levels[1][0] == 2, 'progression faite sans compte envoyée et vérifiée (meilleure échelle du niveau 1)')
        ok(q.evaluate('LILOAPP.state().hints') == 5, 'indices repris du serveur')
        q.wait_for_timeout(1800)
        ok(server.save and server.save.get('hints') == 5, 'sauvegarde renvoyée au serveur')

        # partie classée
        q.click('#btn-play'); q.wait_for_timeout(300)
        ok(text(q, '#g-title') == 'Niveau 2', 'niveau 2')
        solve(q)
        q.wait_for_selector('#modal.on', timeout=4000)
        for _ in range(40):
            if 'Classement des étoiles' in text(q, '#end-rank'):
                break
            q.wait_for_timeout(100)
        ok(2 in server.levels and 'Classement des étoiles : 2e avec 6 étoiles' in text(q, '#end-rank'), f"score vérifié par le serveur : {text(q, '#end-rank')}")
        q.screenshot(path=str(SHOTS / '14-fin-classee.png'))
        q.click('#sheet .x')
        q.evaluate("location.hash = '#accueil'"); q.wait_for_timeout(200)
        q.click('#btn-daily'); q.wait_for_timeout(300)
        ok(TODAY in server.started and 2 in server.lstarted, 'départs notés par le serveur (niveau 2 et défi du jour)')
        solve(q)
        q.wait_for_selector('#modal.on', timeout=4000)
        for _ in range(40):
            if 'aujourd' in text(q, '#end-rank'):
                break
            q.wait_for_timeout(100)
        ok('sur 2 aujourd’hui' in text(q, '#end-rank'), f"défi classé : {text(q, '#end-rank')}")
        q.click('#sheet button:has-text("Classement")'); q.wait_for_timeout(600)
        ok('Lilo237' in text(q, '#rk-list') and 'Ta place : 2e' in text(q, '#rk-me'), 'classement du jour : le joueur et sa place')
        q.screenshot(path=str(SHOTS / '15-classement.png'))
        q.evaluate("location.hash = '#compte'"); q.wait_for_timeout(300)
        ok('Lilo237' in text(q, '#acc-box') and 'koala@example.com' in text(q, '#acc-box'), 'compte : pseudo et adresse affichés')
        acc = text(q, '#acc-box').replace('\u00a0', ' ')
        ok('Sauvegarde automatique en ligne : à jour' in acc and not any(w in acc for w in ('Exporter', 'Importer', 'Sauvegarder maintenant')), f"compte connecté : {text(q, '.acct-sync')}")
        # l'appli passe en arrière-plan : la sauvegarde part tout de suite, sans attendre
        q.evaluate("location.hash = '#accueil'"); q.wait_for_timeout(200)
        q.click('#btn-play'); q.wait_for_timeout(300)
        h0 = q.evaluate('LILOAPP.state().hints')
        q.click('#btn-hint'); q.wait_for_timeout(50)
        q.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))")
        q.wait_for_timeout(400)
        ok(server.save and server.save.get('hints') == h0 - 1, f"appli en arrière-plan : sauvegarde envoyée aussitôt ({h0} → {server.save and server.save.get('hints')} indices)")
        q.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange'))")
        q.click('#btn-leave'); q.wait_for_timeout(200)
        q.evaluate("location.hash = '#compte'"); q.wait_for_timeout(300)
        q.screenshot(path=str(SHOTS / '16-compte.png'))
        q.click('#acc-del'); q.wait_for_selector('#modal.on'); q.click('#del-ok'); q.wait_for_timeout(800)
        ok('delete' in server.calls and server.player is None and 'Continuer avec Google' in text(q, '#acc-box'), 'données supprimées et déconnexion')
        ctx.close()

        # ---------- mise à jour automatique, jamais au milieu d'une partie ----------
        c7, s7 = new_page(br, FakeServer(), 'mise-a-jour', init_state={'v': 2, 'rules': True})
        s7.goto(URL); ready(s7)
        for _ in range(60):
            if s7.evaluate('!!navigator.serviceWorker.controller'):
                break
            s7.wait_for_timeout(100)
        s7.evaluate('window.__marque = 1'); s7.wait_for_timeout(500)
        ok(s7.evaluate('window.__marque === 1'), 'première installation : pas de rechargement')
        s7.click('#btn-play'); s7.wait_for_timeout(300)
        play_word(s7, 'SOIR')
        swf = DOCS / 'sw.js'
        orig = swf.read_text('utf-8')
        try:
            swf.write_text(orig + '\n// nouvelle version\n', 'utf-8')
            s7.evaluate('navigator.serviceWorker.getRegistration().then(r => r.update())')
            s7.wait_for_timeout(2500)
            ok(s7.evaluate('window.__marque === 1') and game(s7)['chain'] == ['VOIR', 'SOIR'], 'nouvelle version prête pendant une partie : la partie continue')
            s7.click('#btn-leave')
            for _ in range(50):
                try:
                    if s7.evaluate('window.__marque === undefined && !!window.LILOAPP && !!LILOAPP.data()'):
                        break
                except Exception:
                    pass
                s7.wait_for_timeout(100)
            ok(s7.evaluate('window.__marque === undefined') and s7.evaluate("LILOAPP.state().cur && LILOAPP.state().cur.log.join(' ')") == 'VOIR SOIR',
               'en quittant la partie : nouvelle version chargée toute seule, partie gardée')
            ok('Mettre à jour' not in text(s7, '#toast'), 'aucun bouton « Mettre à jour »')
        finally:
            swf.write_text(orig, 'utf-8')
        c7.close()

        # ---------- iPhone : astuce unique pour installer, raccourci « Défi du jour » ----------
        ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
        c8, s8 = new_page(br, FakeServer(), 'iphone', init_state={'v': 2, 'rules': True, 'lv': {'1': {'m': 2, 's': 3, 'c': 'VOIR SOIR SOIN'}}}, ua=ua)
        s8.goto(URL); ready(s8); s8.wait_for_timeout(300)
        ok(s8.is_visible('#ios-tip') and 'Sur l’écran d’accueil' in text(s8, '#ios-tip'), 'iPhone dans Safari : astuce pour installer l’appli')
        s8.screenshot(path=str(SHOTS / '21-astuce-iphone.png'))
        s8.click('#ios-tip-x'); s8.reload(); ready(s8); s8.wait_for_timeout(300)
        ok(s8.is_hidden('#ios-tip'), 'astuce fermée : elle ne revient plus')
        s8.goto(URL + '?go=defi'); ready(s8); s8.wait_for_timeout(400)
        ok(s8.evaluate('LILOAPP.screen()') == 'jeu' and game(s8)['mode'] == 'jour' and '?go' not in s8.url, 'raccourci de l’icône : le défi du jour s’ouvre directement')
        c8.close()

        # ---------- ordinateur ----------
        c2, r = new_page(br, FakeServer(), 'ordinateur', init_state={'v': 2, 'rules': True}, w=1280, h=800, mobile=False)
        r.goto(URL); ready(r)
        r.click('#btn-play'); r.wait_for_timeout(300)
        r.keyboard.press('ArrowRight'); r.keyboard.type('s'); r.keyboard.press('Enter'); r.wait_for_timeout(100)
        ok(game(r)['chain'][-1] == 'SOIR', 'clavier de l’ordinateur : flèche, lettre, Entrée')
        no_overflow(r, 'ordinateur')
        r.screenshot(path=str(SHOTS / '17-ordinateur.png'))
        c2.close()
        br.close()
finally:
    srv.terminate()

csp = [e for e in errors if 'Content Security Policy' in e or 'Refused to' in e]
print('\n--- console ---')
for e in errors:
    print(e)
ok(not csp, f'aucune violation CSP ({len(csp)})')
ok(not [e for e in errors if 'pageerror' in e], 'aucune erreur JavaScript')
print(f'\n{len(fails)} échec(s)')
sys.exit(1 if fails else 0)
