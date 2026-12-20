"""Test de bout en bout de Liloword dans Chrome (format téléphone), serveur Supabase simulé.

  python3 tools/test.py

Le serveur simulé vérifie chaque échelle comme la fonction Edge (mêmes fichiers de mots et de niveaux).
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
LEVELS, DAYS, EPOCH = [], [], None
for line in (DOCS / 'niveaux.txt').read_text('utf-8').splitlines():
    if line.startswith('#JOURS'):
        EPOCH = datetime.date.fromisoformat(line.split()[1])
    elif line and not line.startswith('#'):
        p = line.split()
        (DAYS if EPOCH else LEVELS).append((p[-3], p[-2], int(p[-1])))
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

    def __init__(self, levels=None, save=None):
        self.player, self.save, self.levels, self.daily = None, save, dict(levels or {}), {}
        self.calls, self.batches, self.started = [], [], set()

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
            out = {'player': self.player, 'save': self.save, 'levels': [[n, v[0], v[1], v[2]] for n, v in sorted(self.levels.items())]}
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
        elif op == 'start':
            self.started.add(b.get('day'))
            out = {'ok': True}
        elif op == 'submit' and b.get('kind') == 'jour':
            a, t, par = DAYS[b['day'] % len(DAYS)]
            m = check(a, t, b.get('chain')) if b.get('day') in (TODAY, TODAY - 1) else None
            if m is None:
                code, out = 422, {'error': 'échelle refusée'}
            else:
                old = self.daily.get(b['day'])
                if not old or m < old['moves']:
                    self.daily[b['day']] = {'moves': m, 'secs': 12 if b['day'] in self.started else None}
                out = {'ok': True, 'moves': self.daily[b['day']]['moves'], 'secs': self.daily[b['day']]['secs'], 'rank': 1 if m <= 3 else 2, 'count': 2}
        elif op == 'submit':
            n = b.get('n')
            m = check(*LEVELS[n - 1][:2], b.get('chain')) if isinstance(n, int) and 1 <= n <= len(LEVELS) else None
            if m is None:
                code, out = 422, {'error': 'échelle refusée'}
            else:
                self.keep(n, m, stars(m, LEVELS[n - 1][2]), ' '.join(b['chain']))
                s, k = self.totals()
                out = {'ok': True, 'moves': m, 'levelStars': stars(m, LEVELS[n - 1][2]), 'stars': s, 'levels': k, 'rank': 2}
        elif op == 'batch':
            self.batches.append(b.get('levels'))
            for n, c in b.get('levels') or []:
                m = check(*LEVELS[n - 1][:2], c.split(' '))
                if m is not None:
                    self.keep(n, m, stars(m, LEVELS[n - 1][2]), c)
            s, k = self.totals()
            out = {'ok': True, 'stars': s, 'levels': k, 'rank': 2}
        elif op == 'delete':
            self.player, self.save, self.levels, self.daily = None, None, {}, {}
            out = {'ok': True, 'account': True}
        else:
            code, out = 404, {'error': 'opération inconnue'}
        route.fulfill(status=code, headers={**cors, 'Content-Type': 'application/json'}, body=json.dumps(out))

    def keep(self, n, m, s, c):
        old = self.levels.get(n)
        if not old or m < old[0]:
            self.levels[n] = (m, max(s, old[1] if old else 0), c)


def watch(p, tag):
    p.on('console', lambda m: errors.append(f'[{tag}] console.{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    p.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))


def new_page(b, server, tag, signed=False, init_state=None, settings=None, **kw):
    ctx = b.new_context(viewport={'width': kw.get('w', 390), 'height': kw.get('h', 844)}, device_scale_factor=2, is_mobile=kw.get('mobile', True), has_touch=True,
                        locale='fr-FR', timezone_id='Europe/Moscow', reduced_motion='reduce')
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
        ok(p.locator('#g-current .cell').count() == 4 and p.locator('#g-current .cell.match').count() == 2, 'VOIR dans 4 cases, point vert sous O et I')
        ok(text(p, '#g-target') == 'SOIN' and text(p, '#g-moves') == '0 coup' and text(p, '#g-goal') == 'objectif 2', 'mot à atteindre en vert, « 0 coup », « objectif 2 »')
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
        ok(len(game(p)['chain']) == 2 and p.locator('#g-ladder .row').count() == 1 and text(p, '#g-moves') == '1 coup', f'coup joué : {d}, VOIR passe au-dessus, « 1 coup »')
        p.screenshot(path=str(SHOTS / '05-un-coup.png'))
        p.click('#btn-undo'); p.wait_for_timeout(100)
        ok(len(game(p)['chain']) == 1 and text(p, '#g-moves') == '0 coup', 'annuler : retour à VOIR')
        solve(p)
        p.wait_for_timeout(300)
        ok(p.locator('#g-target.won').count() == 1 and p.is_hidden('#g-current'), 'mot atteint : entouré en vert')
        p.screenshot(path=str(SHOTS / '06-gagne.png'))
        p.wait_for_selector('#modal.on', timeout=4000); p.wait_for_timeout(300)
        ok(text(p, '#sheet h3') == 'Parfait !' and p.locator('#sheet .big-stars .star-on').count() == 3, f"fin : {text(p, '#sheet h3')}, 3 étoiles")
        ok('Connecte-toi' in text(p, '#end-rank'), 'joueur sans compte : invitation à se connecter')
        p.screenshot(path=str(SHOTS / '07-fin.png'))
        st = p.evaluate('LILOAPP.state()')
        ok(st['lv']['1']['m'] == 2 and st['lv']['1']['s'] == 3 and st['hints'] == 3, f"progression gardée sur le téléphone : {st['lv']['1']}, {st['hints']} indices (+1 pour 3 étoiles)")
        ok('submit' not in anon.calls, 'rien n’est envoyé sans compte')

        # niveau suivant, un détour, quitter puis reprendre
        p.click('#sheet .btn.go'); p.wait_for_timeout(300)
        g2 = game(p)
        ok(text(p, '#g-title') == 'Niveau 2' and g2['a'] == LEVELS[1][0], f"niveau 2 : {g2['a']} → {g2['b']}")
        first = p.evaluate('(() => { const g = LILOAPP.game(); return LILOAPP.solution(g.a, g.b)[1]; })()')
        play_word(p, first)
        p.click('#btn-leave'); p.wait_for_timeout(300)
        ok(p.evaluate('LILOAPP.screen()') == 'niveaux', 'retour : écran des niveaux')
        ok(p.locator('.lv[data-level="1"].done .star-on').count() == 3 and p.locator('.lv[data-level="2"].next').count() == 1 and p.is_disabled('.lv[data-level="3"]'),
           'niveaux : 1 fait (3 étoiles), 2 à jouer, 3 verrouillé')
        p.screenshot(path=str(SHOTS / '08-niveaux.png'))
        p.click('#s-levels [data-back]'); p.wait_for_timeout(200)
        ok(text(p, '#play-sub') == 'Reprendre le niveau 2', 'accueil : « Reprendre le niveau 2 »')
        p.click('#btn-play'); p.wait_for_timeout(300)
        ok(game(p)['chain'] == [g2['a'], first], 'partie reprise où elle en était')

        # abandon : solution montrée, niveau non validé
        p.click('#btn-more'); p.wait_for_selector('#modal.on')
        p.click('#sheet button:has-text("Voir une solution")'); p.wait_for_timeout(150)
        p.click('#sheet button:has-text("Abandonner")'); p.wait_for_timeout(300)
        ok('Une solution' in text(p, '#sheet') and p.locator('#sheet .path').count() == 1 and '2' not in p.evaluate('LILOAPP.state().lv'), 'abandon : une solution, niveau 2 non validé')
        p.screenshot(path=str(SHOTS / '09-solution.png'))
        p.click('#sheet button:has-text("Rejouer")'); p.wait_for_timeout(300)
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
        p.screenshot(path=str(SHOTS / '10-defi-fini.png'))
        p.click('#sheet button:has-text("Accueil")'); p.wait_for_timeout(300)
        ok(text(p, '#daily-r') == 'fait', 'accueil : défi du jour « fait »')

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

        # sauvegarde sur le téléphone, sans compte
        ok('Enregistrée sur ce téléphone, aujourd’hui à' in text(p, '#acc-box').replace('\u00a0', ' '), f"compte : {text(p, '.acct-sync.local')}")
        p.screenshot(path=str(SHOTS / '20-sauvegarde-locale.png'))
        with p.expect_download() as dl:
            p.click('#acc-export')
        path = SHOTS / 'sauvegarde-test.json'
        dl.value.save_as(str(path))
        exp = json.loads(path.read_text('utf-8'))
        ok(exp.get('jeu') == 'Liloword' and {'1', '2'} <= set(exp['lv']) and exp['days'], f"exporter : fichier {dl.value.suggested_filename} ({len(exp['lv'])} niveaux, défi du jour)")
        # deux copies sur le téléphone : la sauvegarde principale abîmée, la copie prend le relais
        p.evaluate("localStorage.setItem('liloword-v2', '{abîmé')"); p.reload(); ready(p)
        ok(set(p.evaluate('Object.keys(LILOAPP.state().lv)')) >= {'1', '2'}, 'sauvegarde principale abîmée : la copie de secours reprend tout')
        # reprendre la sauvegarde sur un autre téléphone, sans compte
        c5, s5 = new_page(br, FakeServer(), 'import', init_state={'v': 2, 'rules': True})
        s5.goto(URL + '#compte'); ready(s5); s5.wait_for_timeout(300)
        bad = SHOTS / 'pas-une-sauvegarde.json'
        bad.write_text('{"bonjour": 1}', 'utf-8')
        s5.set_input_files('#acc-file', str(bad)); s5.wait_for_timeout(400)
        ok('pas une sauvegarde' in text(s5, '#toast') and not s5.evaluate('Object.keys(LILOAPP.state().lv).length'), 'importer un mauvais fichier : refusé')
        s5.set_input_files('#acc-file', str(path)); s5.wait_for_timeout(600)
        ok('2 niveaux ajoutés' in text(s5, '#toast') and set(s5.evaluate('Object.keys(LILOAPP.state().lv)')) >= {'1', '2'} and s5.evaluate(f"!!LILOAPP.state().days['{p.evaluate('LILOAPP.data().epoch')}'] || Object.keys(LILOAPP.state().days).length > 0"),
           f"importer : {text(s5, '#toast')}")
        s5.evaluate("location.hash = '#accueil'"); s5.wait_for_timeout(300)
        ok(text(s5, '#play-sub') == 'Niveau 3', 'après import : on reprend au niveau 3')
        c5.close()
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
        ok(server.batches and server.batches[0] == [[1, 'VOIR SOIR SOIN']] and server.levels[1][0] == 2, 'progression faite sans compte envoyée et vérifiée (meilleure échelle du niveau 1)')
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
        ok(TODAY in server.started, 'défi du jour : départ noté par le serveur')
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
        nb = len(server.batches)
        q.click('#acc-sync'); q.wait_for_timeout(900)
        last = server.batches[-1] if server.batches else []
        ok(len(server.batches) == nb + 1 and {x[0] for x in last} >= {1, 2} and 'aujourd’hui à' in text(q, '#acc-box').replace('\u00a0', ' ') and 'sauvegardée' in text(q, '#toast'),
           f"« Sauvegarder maintenant » : {len(last)} niveaux renvoyés, {text(q, '.acct-sync')}")
        q.screenshot(path=str(SHOTS / '16-compte.png'))
        q.click('#acc-del'); q.wait_for_selector('#modal.on'); q.click('#del-ok'); q.wait_for_timeout(800)
        ok('delete' in server.calls and server.player is None and 'Continuer avec Google' in text(q, '#acc-box'), 'données supprimées et déconnexion')
        ctx.close()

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
