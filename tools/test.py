"""Test de bout en bout de Liloword dans Chrome (format téléphone), contre la VRAIE fonction serveur et un Postgres local.

  bash tools/serveur/pg-local.sh && node tools/build.mjs && node tools/serveur/build-fn.mjs && python3 tools/test.py

Le site construit (docs/) est servi en local ; les appels à la fonction Supabase sont redirigés vers tools/serveur/http.mjs,
qui exécute le code de la fonction (anti-triche compris) contre la base locale. Captures d'écran dans shots/.
"""
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS, SHOTS = ROOT / '.test-site', ROOT / 'shots'   # la version de test : le site publié (docs/) n'a pas les crochets LILOAPP
SHOTS.mkdir(exist_ok=True)
PORT, FNPORT = 8766, 8787
URL = f'http://127.0.0.1:{PORT}/'
SB = 'https://kwocfntnpsambrdakjpi.supabase.co'
FN = SB + '/functions/v1/liloword'
LOCAL = f'http://127.0.0.1:{FNPORT}'
fails, errors = [], []


def ok(cond, msg):
    print(('PASS  ' if cond else 'FAIL  ') + msg, flush=True)
    if not cond:
        fails.append(msg)
    return cond


def local(path):
    with urllib.request.urlopen(LOCAL + path, timeout=30) as r:
        return json.loads(r.read())


OFFLINE = {'on': False}   # le mode hors connexion de Chrome ne coupe pas les requêtes interceptées : on les coupe ici


def fwd(route, req):
    """Appel à la fonction Supabase → fonction locale (mêmes en-têtes, même corps)."""
    if OFFLINE['on']:
        return route.abort('internetdisconnected')
    data = req.post_data_buffer if req.method not in ('GET', 'HEAD', 'OPTIONS') else None
    h = {k: v for k, v in req.headers.items() if k.lower() not in ('host', 'content-length')}
    h['origin'] = URL.rstrip('/')
    r = urllib.request.Request(LOCAL + req.url[len(FN):], data=data, method=req.method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            body, st, hd = resp.read(), resp.status, dict(resp.headers)
    except urllib.error.HTTPError as e:
        body, st, hd = e.read(), e.code, dict(e.headers)
    except Exception:
        return route.abort()
    route.fulfill(status=st, headers=hd, body=body)


SESSION = {}   # jeton de connexion simulé (signé par la clé que la fonction locale reconnaît)


def auth_route(route, req):
    h = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json'}
    if req.method == 'OPTIONS':
        return route.fulfill(status=204, headers=h)
    if '/settings' in req.url:
        return route.fulfill(status=200, headers=h, body=json.dumps({'external': {'google': False, 'facebook': False, 'email': True}}))
    if '/logout' in req.url:
        return route.fulfill(status=204, headers=h)
    if '/otp' in req.url:
        return route.fulfill(status=200, headers=h, body='{}')
    if '/user' in req.url and SESSION:
        return route.fulfill(status=200, headers=h, body=json.dumps(SESSION['user']))
    route.fulfill(status=401, headers=h, body='{"error":"non connecté"}')


EXPECTED = re.compile(r'Failed to load resource: the server responded with a status of (401|403|404|409|429)|net::ERR_INTERNET_DISCONNECTED|ERR_FAILED')


def watch(p, tag):
    p.on('console', lambda m: m.type == 'error' and not EXPECTED.search(m.text) and errors.append(f'[{tag}] {m.text}'))
    p.on('pageerror', lambda e: errors.append(f'[{tag}] PAGEERROR {e}'))


def new_ctx(b, w=390, h=844, offline=False, **kw):
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='fr-FR',
                        timezone_id='Europe/Paris', **kw)
    ctx.route(FN + '*', fwd)
    ctx.route(SB + '/auth/**', auth_route)
    return ctx


def open_page(ctx, tag, path='', wait=True):
    p = ctx.new_page()
    watch(p, tag)
    p.goto(URL + path)
    if wait:
        ready(p)
    return p


def ready(p, timeout=30):
    p.wait_for_function('() => window.LILOAPP && LILOAPP.data() && LILOAPP.screen()', timeout=timeout * 1000)


def js(p, expr, arg=None):
    return p.evaluate(expr, arg) if arg is not None else p.evaluate(expr)


def screen(p):
    return js(p, 'LILOAPP.screen()')


def game(p):
    return js(p, '(() => { const g = LILOAPP.game(); return g && { mode: g.mode, n: g.n, a: g.a, b: g.b, par: g.par, k: g.k, w: g.w, o: g.o, chain: g.chain, moves: g.moves, max: g.max, done: g.done, won: g.won, noundo: g.noundo, chrono: g.chrono, boss: g.boss, limit: g.limit }; })()')


def wait_dict(p):
    p.wait_for_function('() => LILOAPP.dict()', timeout=30000)


def close_modal(p):
    """Ferme les fenêtres ouvertes (il peut y en avoir plusieurs à la suite : une règle, puis un bouton)."""
    for _ in range(6):
        if not p.locator('#modal.on').count():
            p.wait_for_timeout(150)
            if not p.locator('#modal.on').count():
                return
        p.keyboard.press('Escape')
        p.wait_for_timeout(300)


def play_word(p, w):
    close_modal(p)   # carte d'explication (nouvelle règle, nouveau bouton)
    g = game(p)
    prev = g['chain'][-1]
    pos = next(i for i in range(len(w)) if w[i] != prev[i])
    p.click(f'#g-current [data-pos="{pos}"]')
    p.click(f'#g-kbd [data-k="{w[pos]}"]')
    p.click('#key-ok')
    p.wait_for_timeout(60)


def best_path(p):
    return js(p, '(() => { const g = LILOAPP.game(); return LILOAPP.solution(g.chain[g.chain.length - 1], g, new Set(g.chain)); })()')


def solve(p):
    path = best_path(p)
    for w in path[1:]:
        play_word(p, w)
    p.wait_for_timeout(300)
    return path


def text(p, sel):
    return p.locator(sel).first.inner_text()


def no_overflow(p, label):
    w = js(p, '[document.documentElement.scrollWidth, innerWidth]')
    ok(w[0] <= w[1] + 1, f'{label} : pas de défilement horizontal ({w[0]} ≤ {w[1]})')


def shot(p, name):
    p.screenshot(path=str(SHOTS / f'{name}.png'))


def go(p, hash_):
    js(p, f'location.hash = "{hash_}"')
    p.wait_for_timeout(250)


def pid_of(p):
    return js(p, '(() => { try { return JSON.parse(localStorage.getItem("liloword-id")).pid; } catch (e) { return null; } })()')


def h1_count(p):
    return js(p, '[...document.querySelectorAll("h1")].filter(h => h.offsetParent !== null).length')


def unnamed_buttons(p):
    return js(p, '''[...document.querySelectorAll("button, a[href]")].filter(b => b.offsetParent !== null && !b.closest("[aria-hidden=true]"))
      .filter(b => !(b.getAttribute("aria-label") || b.innerText.trim() || b.title)).map(b => b.outerHTML.slice(0, 80))''')


# ------------------------------------------------------------------------------------------------
subprocess.run(['node', str(ROOT / 'tools/build.mjs'), '--test'], check=True, stdout=subprocess.DEVNULL)
prod_js = ''.join(f.read_text(encoding='utf-8') for f in (ROOT / 'docs' / 'js').glob('*.js'))
ok(prod_js and 'LILOAPP' not in prod_js and 'LILOAPP' in ''.join(f.read_text(encoding='utf-8') for f in (DOCS / 'js').glob('*.js')),
   'site publié sans crochet de test (LILOAPP seulement dans la version de test)')
procs = [subprocess.Popen(['node', str(ROOT / 'tools/serveur/http.mjs'), str(FNPORT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT),
         subprocess.Popen([sys.executable, str(ROOT / 'tools/serve.py'), str(DOCS), str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
for _ in range(60):
    try:
        local('/__test/count?t=accounts')
        urllib.request.urlopen(URL, timeout=2)
        break
    except Exception:
        time.sleep(0.5)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox'])

        # ======================= 1. premier lancement : accueil, compte invité =======================
        print('\n— Premier lancement')
        ctx = new_ctx(b)
        p = open_page(ctx, 'accueil')
        p.wait_for_function('() => localStorage.getItem("liloword-id")', timeout=15000)
        pid = pid_of(p)
        ok(screen(p) == 'accueil', 'l’accueil s’affiche')
        ok(bool(pid) and local(f'/__test/count?t=accounts')['n'] == 1, 'compte invité créé sur le serveur, sans e-mail')
        ok(h1_count(p) == 1, 'un seul titre h1 à l’écran')
        ok(unnamed_buttons(p) == [], 'chaque bouton a un nom lisible par les lecteurs d’écran')
        ok('Niveau 1' in text(p, '#play-sub'), 'le bouton Jouer propose le niveau 1')
        p.wait_for_function('() => document.querySelector("#daily-sub").textContent.includes("→")', timeout=15000)
        ok('→' in text(p, '#daily-sub'), 'le défi du jour vient du serveur')
        ok(p.locator('#cal li').count() == 7, 'calendrier des 7 cadeaux du défi')
        no_overflow(p, 'accueil')
        shot(p, '01-accueil')

        # ======================= 2. niveau 1 : tutoriel, victoire =======================
        print('\n— Niveau 1')
        p.click('#btn-play')
        p.wait_for_function('() => LILOAPP.screen() === "jeu" && LILOAPP.game()', timeout=15000)
        wait_dict(p)
        g = game(p)
        ok(g['a'] == 'VOIR' and g['b'] == 'SOIN', 'niveau 1 : VOIR → SOIN')
        p.wait_for_timeout(600)
        ok(p.locator('.finger').count() == 1 or p.locator('.tuto-bubble').count() == 1, 'tutoriel : le doigt montre quoi toucher')
        shot(p, '02-tutoriel')
        play_word(p, 'SOIR')
        play_word(p, 'SOIN')
        p.wait_for_selector('#modal.on', timeout=8000)
        ok((p.locator('#modal .big-stars').get_attribute('aria-label') or '').startswith('3'), 'niveau 1 gagné en 3 étoiles')
        shot(p, '03-gagne')
        p.wait_for_timeout(1500)
        ok(local(f'/__test/count?t=levels&pid={pid}')['n'] == 1, 'la victoire est enregistrée et vérifiée par le serveur')
        p.click('#end-next')
        p.wait_for_timeout(500)

        # ======================= 3. niveaux 2 à 12 : de plus en plus difficiles, coffre au niveau 10 =======================
        print('\n— Niveaux 2 à 12')
        diffs = []
        for n in range(2, 13):
            close_modal(p)
            if screen(p) != 'jeu' or game(p)['n'] != n or game(p)['done']:
                js(p, f'LILOAPP.startLevel({n})')
                p.wait_for_function(f'() => LILOAPP.screen() === "jeu" && LILOAPP.game() && LILOAPP.game().n === {n} && !LILOAPP.game().done', timeout=15000)
            close_modal(p)
            diffs.append(js(p, f'LILOAPP.data()[{n - 1}].diff'))
            solve(p)
            p.wait_for_selector('#modal.on', timeout=8000)
            if n == 10:
                ok('Coffre' in p.locator('#modal').inner_text(), 'niveau 10 : coffre ouvert')
                shot(p, '04-coffre')
            p.click('#end-next') if p.locator('#end-next').count() else close_modal(p)
            p.wait_for_timeout(250)
        ok(all(diffs[i] < diffs[i + 1] for i in range(len(diffs) - 1)), f'difficulté affichée strictement croissante : {diffs}')
        p.wait_for_timeout(1500)
        n_srv = local(f'/__test/count?t=levels&pid={pid}')['n']
        ok(n_srv == 12, f'12 niveaux gagnés enregistrés sur le serveur ({n_srv})')
        st = js(p, 'LILOAPP.state()')
        ok(st['bonbons'] > 0 and len(st['lv']) == 12, f'bonbons gagnés ({st["bonbons"]}) et 12 niveaux sur le téléphone')

        # ======================= 4. annuler, indice, coups permis, vies =======================
        print('\n— Annuler, indice, vies')
        close_modal(p)
        js(p, 'LILOAPP.startLevel(13)')
        p.wait_for_function('() => LILOAPP.game() && LILOAPP.game().n === 13', timeout=15000)
        close_modal(p)
        g = game(p)
        path = best_path(p)
        play_word(p, path[1])
        p.click('#btn-undo')
        p.wait_for_timeout(200)
        g2 = game(p)
        ok(len(g2['chain']) == 1 and g2['moves'] == 1, 'annuler : le mot disparaît de l’échelle, le coup reste compté')
        hints0 = js(p, 'LILOAPP.state().hints')
        p.click('#btn-hint')
        p.wait_for_timeout(200)
        ok(js(p, 'LILOAPP.state().hints') == hints0 - 1, 'indice : un indice dépensé')
        p.click('#btn-hint')
        p.wait_for_timeout(200)
        p.click('#key-ok')
        p.wait_for_timeout(200)
        ok(game(p)['chain'][1] == best_path(p)[0] if len(game(p)['chain']) > 1 else False, 'indice : la lettre montrée mène au but')
        lives0 = js(p, 'LILOAPP.lives()')
        # épuiser les coups permis en tournant en rond (mot, annuler, mot…)
        g = game(p)
        ok(g['limit'] and g['max'] < 60, f'coups permis limités au niveau 13 ({g["max"]})')
        guard = 0
        while not game(p)['done'] and guard < 80:
            guard += 1
            cur = game(p)['chain'][-1]
            alt = js(p, '''(w => { const d = LILOAPP.dict(), g = LILOAPP.game(); for (let i = 0; i < w.length; i++) for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
                const x = w.slice(0, i) + c + w.slice(i + 1); if (x !== w && d.has(x) && !g.chain.includes(x) && x !== g.b && i !== g.k) return x; } return null; })''', cur)
            if alt:
                play_word(p, alt)
            if not game(p)['done'] and len(game(p)['chain']) > 1:
                p.click('#btn-undo')
                p.wait_for_timeout(50)
        p.wait_for_selector('#modal.on', timeout=8000)
        ok(game(p)['done'] and not game(p)['won'], 'coups permis épuisés : niveau raté')
        ok(js(p, 'LILOAPP.lives()') == lives0 - 1, 'niveau raté : une vie perdue')
        shot(p, '05-rate')
        close_modal(p)

        # ======================= 5. règles des mondes suivants =======================
        print('\n— Règles des mondes')
        levels = js(p, 'LILOAPP.data().map(l => ({ n: l.n, par: l.par, max: l.max, limit: l.limit, diff: l.diff, rules: l.rules }))')
        first = lambda key: next(l['n'] for l in levels if l['rules'].get(key))
        ok(first('gold') >= 56 and first('lock') >= 101 and first('noundo') >= 301 and first('chrono') >= 401, f'règles introduites dans l’ordre : doré {first("gold")}, verrou {first("lock")}, passage {first("via")}, sans annulation {first("noundo")}, chrono {first("chrono")}')
        ok(all(levels[i]['par'] <= levels[i + 1]['par'] for i in range(999)) and all(levels[i]['diff'] < levels[i + 1]['diff'] for i in range(999)),
           'les 1 000 niveaux : objectif jamais en baisse, difficulté strictement croissante')
        for key, label in [('gold', 'mot doré'), ('lock', 'case verrouillée'), ('via', 'mot de passage'), ('noundo', 'sans annulation'), ('chrono', 'chrono')]:
            n = first(key)
            close_modal(p)
            js(p, f'LILOAPP.startLevel({n})')
            p.wait_for_function(f'() => LILOAPP.game() && LILOAPP.game().n === {n}', timeout=15000)
            p.wait_for_timeout(300)
            intro = p.locator('#modal.on').count() > 0
            shot(p, f'06-regle-{key}')
            close_modal(p)
            g = game(p)
            chips = p.locator('#g-chips').inner_text()
            ok(intro and len(chips) > 0, f'niveau {n} ({label}) : carte d’explication, puis la règle affichée ({chips.strip().replace(chr(10), " · ")[:60]})')
            if key == 'lock':
                p.click(f'#g-current [data-pos="{g["k"]}"]')
                ok('verrouillée' in p.locator('#g-note').inner_text(), 'case verrouillée : on ne peut pas la changer')
            if key == 'noundo':
                path = best_path(p)
                play_word(p, path[1])
                undo = p.locator('#btn-undo')
                if undo.is_visible() and undo.is_enabled():
                    undo.click()
                    p.wait_for_timeout(150)
                ok(len(game(p)['chain']) == 2 and (undo.is_hidden() or undo.is_disabled()), 'sans annulation : pas de bouton Annuler, le mot reste')
            path = solve(p)
            ok(game(p)['won'], f'niveau {n} gagné avec le chemin le plus court ({len(path) - 1} coups, objectif {g["par"]}' + (', gemme' if len(path) - 1 < g['par'] else '') + ')')
            if key == 'via':
                ok(g['w'] in path, 'le chemin passe par le mot imposé')
            close_modal(p)
        # boss
        bn = next(l['n'] for l in levels if l['rules'].get('boss') and l['rules'].get('via'))
        js(p, f'LILOAPP.startLevel({bn})')
        p.wait_for_function(f'() => LILOAPP.game() && LILOAPP.game().n === {bn}', timeout=15000)
        p.wait_for_timeout(300)
        close_modal(p)
        ok(js(p, 'document.querySelector("#s-game").classList.contains("boss")'), f'boss du niveau {bn} : écran de boss')
        shot(p, '07-boss')
        close_modal(p)

        # ======================= 6. carte des niveaux =======================
        print('\n— Carte')
        go(p, '#niveaux')
        p.wait_for_timeout(500)
        ok(screen(p) == 'niveaux', 'la carte s’ouvre')
        ok(p.locator('#lv-list .lv').count() >= 50, 'les niveaux du premier monde sont dessinés')
        ok(p.locator('#lv-list .lv.boss').count() >= 1, 'le boss du monde est marqué')
        no_overflow(p, 'carte')
        shot(p, '08-carte')

        # ======================= 7. défi du jour =======================
        print('\n— Défi du jour')
        go(p, '#accueil')
        p.click('#btn-daily')
        p.wait_for_function('() => LILOAPP.game() && LILOAPP.game().mode === "jour"', timeout=15000)
        p.wait_for_timeout(300)
        close_modal(p)
        solve(p)
        p.wait_for_selector('#modal.on', timeout=8000)
        p.wait_for_function('() => (document.querySelector("#end-rank") || {}).textContent && !/Envoi/.test(document.querySelector("#end-rank").textContent)', timeout=15000)
        ok(local(f'/__test/count?t=daily&pid={pid}')['n'] == 1, 'défi du jour enregistré par le serveur')
        ok(re.search(r'\d', text(p, '#end-rank')) is not None, f'place au classement du jour : {text(p, "#end-rank")[:60]}')
        shot(p, '09-defi')
        close_modal(p)

        # ======================= 8. pseudo, classements, ligue =======================
        print('\n— Pseudo et classements')
        go(p, '#compte')
        p.click('#acc-pseudo')
        p.fill('#ps-in', 'Testeur')
        p.click('#ps-ok')
        p.wait_for_timeout(1200)
        ok(local(f'/__test/count?t=players&pid={pid}')['n'] == 1, 'pseudo enregistré')
        go(p, '#classement')
        for t in ['jour', 'etoiles', 'course', 'ligue']:
            p.click(f'#tab-{t}')
            p.wait_for_function('() => !/Chargement/.test(document.querySelector("#rk-msg").textContent)', timeout=15000)
            ok(p.locator('#rk-list li').count() >= 1 or t == 'course', f'classement « {t} » : {p.locator("#rk-list li").count()} ligne(s)')
            if t == 'ligue':
                ok('Ligue' in p.locator('#rk-sub').inner_text(), 'ligue de la semaine affichée')
                shot(p, '10-ligue')
        no_overflow(p, 'classements')

        # ======================= 9. Zen, Course =======================
        print('\n— Zen et Course')
        go(p, '#accueil')
        lives0 = js(p, 'LILOAPP.lives()')
        p.click('#btn-zen')
        p.wait_for_function('() => LILOAPP.game() && LILOAPP.game().mode === "zen"', timeout=15000)
        p.wait_for_timeout(300)
        close_modal(p)
        solve(p)
        ok(game(p)['won'] and js(p, 'LILOAPP.lives()') == lives0, 'Zen : échelle réussie, sans vie en jeu')
        close_modal(p)
        go(p, '#accueil')
        p.click('#btn-course')
        p.wait_for_function('() => LILOAPP.course() && LILOAPP.game() && LILOAPP.game().mode === "course"', timeout=15000)
        p.wait_for_timeout(300)
        close_modal(p)
        ok(js(p, 'LILOAPP.course().ranked'), 'Course classée : partie ouverte par le serveur')
        for _ in range(2):
            i0 = js(p, 'LILOAPP.course().i')
            solve(p)
            p.wait_for_function(f'() => LILOAPP.course().i > {i0} && LILOAPP.game() && !LILOAPP.game().done', timeout=8000)
        p.click('#btn-skip')
        p.wait_for_timeout(200)
        js(p, '(() => { const R = LILOAPP.course(); R.secs = 1; })()')
        p.wait_for_selector('#modal.on', timeout=8000)
        p.wait_for_function('() => !/Envoi/.test((document.querySelector("#course-rank") || {}).textContent || "Envoi")', timeout=15000)
        ok('points' in p.locator('#modal').inner_text() and js(p, 'LILOAPP.course().solved') == 2, 'fin de la Course : 2 échelles, score affiché')
        ok('Score refusé' not in text(p, '#course-rank'), f'score de la Course accepté par le serveur : {text(p, "#course-rank")[:60]}')
        shot(p, '11-course')
        p.locator('#sheet').get_by_role('button', name='Accueil').click()
        p.wait_for_timeout(300)

        # ======================= 10. Duel entre deux joueurs =======================
        print('\n— Duel')
        go(p, '#duel')
        p.click('#du-new')
        p.wait_for_function('() => /^[A-Z0-9]{6}$/.test((LILOAPP.state().duels[0] || {}).code || "")', timeout=15000)
        code = js(p, 'LILOAPP.state().duels[0].code')
        ok(bool(code), f'duel créé : code {code}')
        p.wait_for_selector('#modal.on #m-title', timeout=10000)
        p.locator('#sheet .btn.go').click()
        p.wait_for_function('() => LILOAPP.game() && LILOAPP.game().mode === "duel"', timeout=15000)
        p.wait_for_timeout(300)
        solve(p)
        p.wait_for_selector('#modal.on', timeout=8000)
        p.wait_for_timeout(800)
        close_modal(p)
        ctx2 = new_ctx(b)
        p2 = open_page(ctx2, 'ami', f'?duel={code}')
        p2.wait_for_selector('#modal.on #m-title', timeout=20000)
        ok(code in p2.locator('#m-title').inner_text() and p2.locator('#sheet .duel-res li').count() == 1, 'lien de duel : l’ami voit le duel et le résultat du premier joueur')
        p2.locator('#sheet .btn.go').click()
        p2.wait_for_function('() => LILOAPP.game() && LILOAPP.game().mode === "duel"', timeout=20000)
        wait_dict(p2)
        p2.wait_for_timeout(300)
        solve(p2)
        p2.wait_for_selector('#modal.on', timeout=8000)
        p2.wait_for_function('() => document.querySelectorAll("#duel-res li").length >= 2', timeout=15000)
        ok(p2.locator('#duel-res li').count() >= 2, 'fin du duel : les deux joueurs sont classés')
        shot(p2, '12-duel')
        ctx2.close()

        # ======================= 11. boutique, réglages, profil =======================
        print('\n— Boutique, réglages, profil')
        go(p, '#boutique')
        bon0, h0 = js(p, 'LILOAPP.state().bonbons'), js(p, 'LILOAPP.state().hints')
        btn = p.locator('[data-buy="hint"]').first
        if bon0 >= 25:
            btn.click()
            p.wait_for_timeout(300)
            ok(js(p, 'LILOAPP.state().hints') == h0 + 1 and js(p, 'LILOAPP.state().bonbons') == bon0 - 25, 'boutique : un indice acheté pour 25 bonbons')
        else:
            ok(btn.is_disabled(), 'boutique : pas assez de bonbons, achat impossible')
        shot(p, '13-boutique')
        go(p, '#reglages')
        p.locator('[data-set="theme"][data-v="sombre"]').click()
        p.wait_for_timeout(200)
        ok(js(p, 'document.documentElement.hasAttribute("data-dark")'), 'réglages : couleurs sombres')
        p.locator('[data-set="text"][data-v="2"]').click()
        ok(js(p, 'document.documentElement.getAttribute("data-text")') == '2', 'réglages : grand texte')
        shot(p, '14-reglages-sombre')
        p.reload()
        ready(p)
        ok(js(p, 'document.documentElement.hasAttribute("data-dark") && LILOAPP.state().settings.text === 2'), 'réglages gardés après rechargement')
        go(p, '#jeu') if False else None
        js(p, 'LILOAPP.startLevel(14)')
        p.wait_for_function('() => LILOAPP.game() && LILOAPP.game().n === 14', timeout=15000)
        p.wait_for_timeout(300)
        close_modal(p)
        shot(p, '15-partie-sombre')
        go(p, '#reglages')
        p.locator('[data-set="theme"][data-v="clair"]').click()
        p.locator('[data-set="text"][data-v="0"]').click()
        go(p, '#profil')
        p.wait_for_timeout(300)
        ok(p.locator('.badges li.on').count() >= 1, f'profil : {p.locator(".badges li.on").count()} badge(s) gagné(s)')
        shot(p, '16-profil')

        # ======================= 12. message, code de sauvegarde, autre téléphone =======================
        print('\n— Message et code de sauvegarde')
        go(p, '#compte')
        p.get_by_role('button', name='Nous écrire').click()
        p.fill('#ct-body', 'Bonjour, le mot KIWI manque !')
        p.click('#ct-ok')
        p.wait_for_timeout(1000)
        ok(local(f'/__test/count?t=messages&pid={pid}')['n'] == 1, 'message envoyé à l’équipe')
        go(p, '#accueil')
        go(p, '#compte')
        code_txt = p.locator('.code-box .code').first.inner_text() if p.locator('.code-box .code').count() else None
        ok(code_txt and re.match(r'^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$', code_txt), f'code de sauvegarde affiché : {code_txt}')
        shot(p, '17-compte')
        ctx3 = new_ctx(b)
        p3 = open_page(ctx3, 'autre téléphone')
        p3.wait_for_function('() => localStorage.getItem("liloword-id")', timeout=15000)
        go(p3, '#compte')
        p3.get_by_role('button', name=re.compile('déjà un code')).click()
        p3.fill('#rc-in', code_txt.lower().replace('-', ' '))
        p3.click('#rc-ok')
        p3.wait_for_function(f'() => Object.keys(LILOAPP.state().lv).length >= 12', timeout=20000)
        ok(pid_of(p3) == pid, 'autre téléphone : le code rend le même compte')
        ok(len(js(p3, 'LILOAPP.state().lv')) >= 12, 'autre téléphone : les niveaux reviennent')
        # le premier téléphone déconnecte les autres (téléphone perdu) : l'autre perd l'accès, le code de sauvegarde change
        go(p, '#accueil')
        js(p, 'LILOAPP.net().me && (LILOAPP.net().me.devices = 2)')   # sans attendre la prochaine synchronisation
        go(p, '#compte')
        p.wait_for_selector('#acc-others', timeout=8000)
        p.click('#acc-others')
        p.click('#others-ok')
        p.wait_for_function(f'() => document.querySelector(".code-box .code") && document.querySelector(".code-box .code").textContent !== "{code_txt}"', timeout=10000)
        ok(local(f'/__test/count?t=tokens&pid={pid}')['n'] == 1, 'déconnecter mes autres appareils : seul ce téléphone garde un jeton, et un nouveau code est affiché')
        ctx3.close()

        # ======================= 13. connexion avec un compte (simulée) =======================
        print('\n— Connexion avec un compte')
        u = local('/__test/user?email=koala')
        now = int(time.time())
        SESSION.update({'user': {'id': u['uid'], 'aud': 'authenticated', 'role': 'authenticated', 'email': u['email'], 'app_metadata': {'provider': 'email'}, 'user_metadata': {},
                                 'created_at': '2026-12-22T00:00:00Z'}})
        sess = {'access_token': u['jwt'], 'refresh_token': 'r', 'token_type': 'bearer', 'expires_in': 86400 * 30, 'expires_at': now + 86400 * 30, 'user': SESSION['user']}
        js(p, '(s => localStorage.setItem("liloword-auth", JSON.stringify(s)))', sess)
        p.reload()
        ready(p)
        p.wait_for_timeout(2500)
        go(p, '#compte')
        p.wait_for_timeout(500)
        ok('Connecté' in p.locator('#acc-box').inner_text(), 'compte connecté affiché')
        acc = local('/__test/rows?t=accounts')
        mine = [a for a in acc if a['pid'] == pid]
        ok(mine and mine[0]['user_id'] == u['uid'], 'l’invité devient le compte connecté (même progression) ' + str([(a['pid'][:8], a['user_id']) for a in acc]))
        shot(p, '18-connecte')

        # ======================= 14. hors connexion =======================
        print('\n— Hors connexion')
        go(p, '#accueil')
        ctx.set_offline(True)
        OFFLINE['on'] = True
        p.reload()
        ready(p)
        ok(screen(p) == 'accueil', 'hors connexion : le jeu s’ouvre quand même (service worker)')
        js(p, 'LILOAPP.startLevel(13)')   # le niveau suivant (raté plus haut) : le serveur exige l'ordre
        p.wait_for_function('() => LILOAPP.game() && LILOAPP.game().n === 13 && !LILOAPP.game().done', timeout=15000)
        wait_dict(p)
        p.wait_for_timeout(300)
        close_modal(p)
        solve(p)
        p.wait_for_selector('#modal.on', timeout=8000)
        ok(len(js(p, 'LILOAPP.state().pend')) >= 1, 'hors connexion : la victoire attend dans la file')
        close_modal(p)
        ctx.set_offline(False)
        OFFLINE['on'] = False
        js(p, 'dispatchEvent(new Event("online"))')
        p.wait_for_function('() => LILOAPP.state().pend.length === 0', timeout=20000)
        # la file se vide dès le début de l'envoi : on attend que le serveur ait vraiment enregistré la victoire
        n13 = 0
        for _ in range(60):
            n13 = local(f'/__test/count?t=levels&pid={pid}')['n']
            if n13 >= 13:
                break
            p.wait_for_timeout(250)
        ok(n13 >= 13, 'de retour en ligne : la victoire part au serveur')

        # ======================= 15. administration =======================
        print('\n— Administration')
        local(f'/__test/admin?pid={pid}')
        pa = ctx.new_page()
        watch(pa, 'admin')
        pa.goto(URL + 'admin.html')
        pa.wait_for_selector('.ad-sec', timeout=20000)
        ok(pa.locator('.ad-sec').count() >= 4, f'page d’administration : {pa.locator(".ad-sec").count()} sections')
        shot(pa, '19-admin')
        pa.close()

        # ======================= 16. suppression des données =======================
        print('\n— Suppression')
        go(p, '#compte')
        p.click('#acc-del')
        p.click('#del-ok')
        p.wait_for_url(re.compile(r'supprime=1|#accueil'), timeout=15000)
        ready(p)
        p.wait_for_timeout(1500)
        ok(local(f'/__test/count?t=accounts&pid={pid}')['n'] == 0 and local(f'/__test/count?t=messages&pid={pid}')['n'] == 0, 'serveur : compte, parties et messages effacés')
        ok(len(js(p, 'LILOAPP.state().lv')) == 0 and pid_of(p) != pid, 'téléphone : tout repart de zéro')
        ctx.close()

        # ======================= 17. accessibilité (axe-core, WCAG 2.1 A et AA) =======================
        print('\n— Accessibilité')
        AXE = (ROOT / 'node_modules/axe-core/axe.min.js').read_text('utf-8')
        ctx = new_ctx(b, bypass_csp=True)
        p = open_page(ctx, 'axe')
        def axe(label):
            v = p.evaluate('''async src => { if (!window.axe) { const s = document.createElement('script'); s.textContent = src; document.head.append(s); }
                const r = await axe.run(document, { resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
                return r.violations.map(v => v.id + ' (' + v.nodes.length + ') ' + v.nodes[0].target.join(' ')); }''', AXE)
            ok(not v, f'{label} : aucun défaut WCAG 2.1 A/AA détecté' + ('' if not v else ' ' + '; '.join(v)[:200]))
        p.wait_for_timeout(800)
        axe('accueil')
        p.click('#btn-play')
        p.wait_for_function('() => LILOAPP.screen() === "jeu" && LILOAPP.game()', timeout=15000)
        wait_dict(p)
        p.wait_for_timeout(800)
        js(p, 'document.querySelectorAll(".finger, .tuto-bubble").forEach(e => e.remove())')
        axe('partie')
        play_word(p, 'SOIR')
        play_word(p, 'SOIN')
        p.wait_for_selector('#modal.on', timeout=8000)
        p.wait_for_timeout(2500)
        axe('fin de niveau')
        close_modal(p)
        for h, label in [('#niveaux', 'carte'), ('#classement', 'classements'), ('#boutique', 'boutique'), ('#reglages', 'réglages'), ('#compte', 'compte'), ('#profil', 'profil')]:
            go(p, h)
            p.wait_for_timeout(1000)
            axe(label)
        go(p, '#reglages')
        p.locator('[data-set="theme"][data-v="sombre"]').click()
        go(p, '#accueil')
        p.wait_for_timeout(500)
        axe('accueil en couleurs sombres')
        ctx.close()

        # ======================= 18. pages, petits écrans, tablette =======================
        print('\n— Pages et tailles d’écran')
        ctx = new_ctx(b, 360, 640)
        for page in ['confidentialite.html', 'conditions.html', 'suppression.html', 'a-propos.html']:
            q = open_page(ctx, page, page, wait=False)
            q.wait_for_load_state('load')
            ok(h1_count(q) == 1 and len(q.locator('.doc').inner_text()) > 400, f'{page} : un titre et du contenu')
            no_overflow(q, page)
            q.close()
        p = open_page(ctx, 'petit écran')
        no_overflow(p, 'accueil 360 × 640')
        js(p, 'LILOAPP.startLevel(1)')
        p.wait_for_function('() => LILOAPP.screen() === "jeu"', timeout=15000)
        p.wait_for_timeout(600)
        kb = js(p, '(() => { const r = document.querySelector("#g-kbd").getBoundingClientRect(); return [r.bottom, innerHeight]; })()')
        ok(kb[0] <= kb[1] + 1, f'petit écran : le clavier tient à l’écran ({kb[0]:.0f} ≤ {kb[1]})')
        shot(p, '20-petit-ecran')
        ctx.close()
        ctx = new_ctx(b, 1024, 768)
        p = open_page(ctx, 'tablette')
        no_overflow(p, 'tablette')
        shot(p, '21-tablette')
        ctx.close()
        b.close()
finally:
    for pr in procs:
        pr.terminate()

print(f'\n{len(errors)} erreur(s) dans la console')
for e in errors[:20]:
    print('  ' + e)
print(f'{len(fails)} échec(s)')
for f in fails:
    print('  ' + f)
sys.exit(1 if fails or errors else 0)
