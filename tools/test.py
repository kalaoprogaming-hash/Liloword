"""Test de bout en bout de Liloword dans Chrome (format téléphone), serveur Supabase simulé.

  CHROME_PATH=/usr/bin/google-chrome python3 tools/test.py

Le serveur simulé rejoue chaque partie classée avec le vrai moteur (tools/replay.mjs), comme la fonction Edge.
"""
import base64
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
CFG = json.loads(re.search(r'self\.LILO = (\{.*\});', (DOCS / 'config.js').read_text('utf-8'), re.S).group(1))
fails, errors = [], []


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
    """Imite la fonction Edge « liloword » : jeton exigé, graines à usage unique, parties rejouées."""

    def __init__(self, save=None):
        self.player, self.save, self.seeds, self.scores, self.calls, self.submits = None, save, {}, {}, [], []

    def handle(self, route, request):
        cors = {'Access-Control-Allow-Origin': f'http://127.0.0.1:{PORT}', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS'}
        if request.method == 'OPTIONS':
            return route.fulfill(status=204, headers=cors)
        b = json.loads(request.post_data or '{}')
        op, code, out = b.get('op'), 200, {}
        self.calls.append(op)
        authed = request.headers.get('authorization') == 'Bearer ' + TOKEN
        if op == 'top':
            rows = [{'pseudo': 'Mbappe237', 'avatar': 4, 'score': 99999, 'stars': 3}]
            if self.player and self.scores:
                rows.append({'pseudo': self.player['pseudo'], 'avatar': self.player['avatar'], 'score': sum(self.scores.values()), 'stars': 3})
            out = {'level': b.get('level', 0), 'rows': rows, 'mine': {'score': sum(self.scores.values()), 'stars': 1, 'rank': 2} if self.scores and authed else None}
        elif not authed:
            code, out = 401, {'error': 'connexion requise'}
        elif op == 'me':
            out = {'player': self.player, 'save': self.save, 'total': sum(self.scores.values()), 'stars': 0}
        elif op == 'pseudo':
            p = b.get('pseudo', '')
            if p.lower() == 'pris':
                code, out = 409, {'error': 'Ce pseudo est déjà pris.'}
            else:
                self.player = {'pseudo': p, 'avatar': b.get('avatar', 0)}
                out = {'ok': True, **self.player}
        elif op == 'save':
            self.save = b.get('data')
            out = {'ok': True}
        elif op == 'start':
            sid = f'00000000-0000-4000-8000-{len(self.seeds):012d}'
            self.seeds[sid] = {'level': b['level'], 'seed': f'graine-{len(self.seeds)}', 'used': False}
            out = {'id': sid, 'seed': self.seeds[sid]['seed'], 'dict': CFG['dict']}
        elif op == 'submit':
            s = self.seeds.get(b.get('id'))
            if not s or s['used']:
                code, out = 409, {'error': 'déjà envoyée'}
            else:
                s['used'] = True
                r = json.loads(subprocess.run(['node', str(ROOT / 'tools/replay.mjs')], input=json.dumps({'level': s['level'], 'seed': s['seed'], 'log': b.get('log')}),
                                              capture_output=True, text=True, check=True).stdout)
                self.submits.append({'claimed': b.get('score'), **r})
                if not r['ok'] or not r['over']:
                    code, out = 422, {'error': 'partie invalide'}
                else:
                    if r['won']:
                        self.scores[s['level']] = max(self.scores.get(s['level'], 0), r['score'])
                    out = {'won': r['won'], 'score': r['score'], 'stars': r['stars'], 'best': self.scores.get(s['level'], 0), 'rank': 1, 'checked': b.get('score') == r['score']}
        elif op == 'delete':
            self.player, self.save, self.scores = None, None, {}
            out = {'ok': True, 'account': True}
        else:
            code, out = 404, {'error': 'opération inconnue'}
        route.fulfill(status=code, headers={**cors, 'Content-Type': 'application/json'}, body=json.dumps(out))


def watch(p, tag):
    p.on('console', lambda m: errors.append(f'[{tag}] console.{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    p.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))


def new_page(b, server, tag, signed=False, **kw):
    ctx = b.new_context(viewport={'width': kw.get('w', 390), 'height': kw.get('h', 844)}, device_scale_factor=2, is_mobile=kw.get('mobile', True), has_touch=True,
                        locale='fr-FR', timezone_id='Europe/Moscow', reduced_motion='reduce')
    if signed:
        ctx.add_init_script(f"try {{ if (!localStorage.getItem('liloword-auth')) localStorage.setItem('liloword-auth', {json.dumps(json.dumps(SESSION))}); }} catch (e) {{}}")
    ctx.route(FN + '*', server.handle)
    ctx.route(SB + '/auth/**', lambda r, q: r.fulfill(status=200 if q.method == 'POST' and '/logout' in q.url else 401, headers={'Access-Control-Allow-Origin': '*'}, body='{}'))
    p = ctx.new_page()
    watch(p, tag)
    return ctx, p


def text(p, sel):
    return re.sub(r'[\u202f\u00a0]', ' ', p.text_content(sel) or '').strip()


def idle(p, timeout=20):
    end = time.time() + timeout
    while time.time() < end:
        if not p.evaluate('busy'):
            return True
        p.wait_for_timeout(80)
    return False


def drag(p, a, b):
    box = lambda i: p.locator(f'#board .t[data-id="{p.evaluate(f"view[{i}]")}"]').bounding_box()
    ea, eb = box(a), box(b)
    p.mouse.move(ea['x'] + ea['width'] / 2, ea['y'] + ea['height'] / 2)
    p.mouse.down()
    p.mouse.move(eb['x'] + eb['width'] / 2, eb['y'] + eb['height'] / 2, steps=5)
    p.mouse.up()


def play_until_over(p, limit=40, tap=False):
    for k in range(limit):
        if p.evaluate('!game || game.over'):
            return
        mv = p.evaluate('LW.bestMove(game, DICT)')
        if tap and k % 2:   # une fois sur deux : toucher une lettre puis sa voisine
            p.locator(f'#board .t[data-id="{p.evaluate(f"view[{mv[0]}]")}"]').click()
            p.locator(f'#board .t[data-id="{p.evaluate(f"view[{mv[1]}]")}"]').click()
        else:
            drag(p, mv[0], mv[1])
        p.wait_for_timeout(60)
        idle(p)


def no_overflow(p, label):
    w = p.evaluate('[document.documentElement.scrollWidth, innerWidth]')
    ok(w[0] <= w[1], f'{label} : pas de débordement horizontal ({w[0]} ≤ {w[1]})')


srv = subprocess.Popen([sys.executable, str(ROOT / 'tools/serve.py'), str(DOCS), str(PORT)])
time.sleep(0.7)
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox'])

        # ---------- joueur sans compte ----------
        anon = FakeServer()
        ctx, p = new_page(br, anon, 'anonyme')
        p.goto(URL)
        p.wait_for_selector('#s-carte:not([hidden])', timeout=30000)
        ok(p.evaluate('DICT && DICT.size > 130000'), f"dictionnaire chargé ({p.evaluate('DICT.size')} mots)")
        ok(p.evaluate("navigator.serviceWorker.ready.then(r => !!r.active)"), 'service worker actif')
        ok(p.locator('.node.current').count() == 1 and text(p, '#playNextT') == 'Jouer le niveau 1', 'carte : niveau 1 en cours')
        p.screenshot(path=str(SHOTS / '01-carte.png'))
        p.click('#playNext'); p.wait_for_selector('#dLevel[open]')
        ok('Écris 10 mots, en 15 coups' in text(p, '#dLevelGoal'), f"objectif du niveau 1 : {text(p, '#dLevelGoal')}")
        p.click('#dLevelPlay'); p.wait_for_selector('#s-jeu:not([hidden])'); p.wait_for_timeout(500)
        ok(p.locator('#board .t').count() == 81, 'grille de 81 lettres')
        ok(text(p, '#movesVal') == '15' and text(p, '#goalVal') == '0 / 10', f"tableau de bord : {text(p, '#movesVal')} coups, {text(p, '#goalVal')}")
        ok(p.evaluate('game.shown[0] && game.shown.filter(Boolean).length === 1'), 'mot diamant : première lettre visible')
        board_box = p.locator('#board').bounding_box()
        ok(board_box['width'] >= 340, f"grille assez grande sur téléphone ({board_box['width']:.0f} px)")
        p.screenshot(path=str(SHOTS / '02-partie.png'))

        # échange sans mot : rien ne change
        bad = p.evaluate("""(() => { const ok = new Set(LW.validMoves(game.grid, DICT).map(m => m.join())); for (let i = 0; i < 80; i++) for (const j of [i + 1, i + 9]) if (LW.adjacent(i, j) && !ok.has(i + ',' + j)) return [i, j]; })()""")
        before = p.evaluate('view.join()')
        drag(p, bad[0], bad[1]); p.wait_for_timeout(700)
        ok(p.evaluate('game.moves') == 15 and p.evaluate('view.join()') == before, 'échange sans mot refusé : aucun coup compté, lettres remises en place')

        # un vrai coup, capturé pendant l'animation du mot
        mv = p.evaluate('LW.bestMove(game, DICT)')
        drag(p, mv[0], mv[1]); p.wait_for_timeout(250)
        p.screenshot(path=str(SHOTS / '03-mot-forme.png'))
        idle(p)
        ok(p.evaluate('game.moves') == 14 and p.evaluate('game.words.length') >= 1, f"coup joué : {p.evaluate('game.words.join(\", \")')}")
        ok(p.evaluate('LW.findWords(game.grid, DICT).length') == 0 and p.locator('#board .t').count() == 81, 'après le coup : grille pleine, aucun mot restant')
        ok(p.evaluate("view.every((id, i) => game.grid[i].id === id)"), 'affichage identique à la grille du moteur')

        # indice
        p.click('#hintBtn'); p.wait_for_timeout(100)
        ok(p.locator('#board .t.hint').count() == 2 and text(p, '#hintN') == '2', 'indice : deux lettres signalées, 2 indices restants')

        # mot diamant : mauvaise réponse puis bonne réponse
        m0 = p.evaluate('game.moves')
        p.click('#guessBtn'); p.wait_for_selector('#dGuess[open]')
        p.fill('#gIn', 'z' * p.evaluate('game.diamond.length'))
        ok(p.input_value('#gIn') == 'Z' * p.evaluate('game.diamond.length'), 'saisie en majuscules sans accents')
        p.click('#fGuess button[type=submit]'); p.wait_for_timeout(300)
        ok(p.evaluate('game.moves') == m0 - 1, 'mauvaise réponse : −1 coup')
        p.fill('#gIn', p.evaluate('game.diamond.toLowerCase()'))
        p.screenshot(path=str(SHOTS / '04-diamant.png'))
        p.click('#fGuess button[type=submit]'); p.wait_for_timeout(400)
        ok(p.evaluate('game.found') and p.evaluate('game.moves') == m0 - 1 + 3, 'bonne réponse : +3 coups, mot dévoilé')
        ok(text(p, '#guessBtn') == 'Trouvé !', 'bouton « Trouvé ! »')

        # finir le niveau 1 en jouant (glisser et toucher)
        play_until_over(p, tap=True)
        p.wait_for_selector('#dEnd[open]', timeout=8000); p.wait_for_timeout(700)
        won = p.evaluate('game.won')
        ok(won, f"niveau 1 gagné ({p.evaluate('game.words.length')} mots, {p.evaluate('game.score')} points, {p.evaluate('game.stars')} étoile(s))")
        ok(p.locator('#dEndStars .i.on').count() == p.evaluate('game.stars') and p.locator('#dEndWords span').count() >= 5, 'fin de niveau : étoiles et mots trouvés affichés')
        ok('Connecte-toi' in text(p, '#dEndRank'), 'joueur sans compte : invitation à se connecter')
        p.screenshot(path=str(SHOTS / '05-fin-niveau.png'))
        saved = p.evaluate("JSON.parse(localStorage.getItem('liloword.v1'))")
        ok(saved['unlocked'] == 2 and saved['levels']['1']['stars'] >= 1, f"progression enregistrée sur le téléphone : niveau {saved['unlocked']} débloqué")
        ok(not anon.submits, 'aucune partie envoyée sans compte')

        # niveau suivant puis quitter (confirmation)
        p.click('#dEndNext'); p.wait_for_timeout(600)
        ok(text(p, '#lvlTitle') == 'Niveau 2' and 'Marque' in p.evaluate("LW.level(2).type === 'score' ? 'Marque' : ''"), 'niveau suivant : niveau 2 (score)')
        p.click('#quitBtn'); p.wait_for_selector('#dQuit[open]')
        p.click('#dQuitOk'); p.wait_for_selector('#s-carte:not([hidden])')
        ok(p.locator('.node.current button').text_content().startswith('2') and p.locator('.node:not(.locked) .st .i.on').count() >= 1, 'carte : niveau 2 en cours, étoiles du niveau 1')
        p.screenshot(path=str(SHOTS / '06-carte-apres.png'))
        # bouton retour du téléphone pendant une partie : confirmation
        p.click('#playNext'); p.click('#dLevelPlay'); p.wait_for_timeout(500)
        p.go_back(); p.wait_for_timeout(400)
        ok(p.evaluate("document.querySelector('#dQuit').open") and text(p, '#lvlTitle') == 'Niveau 2', 'retour arrière pendant une partie : confirmation demandée')
        p.click('#dQuit [data-close]'); p.wait_for_timeout(200)

        # rechargement puis hors connexion
        p.evaluate("location.hash = '#carte'"); p.reload(); p.wait_for_selector('#s-carte:not([hidden])', timeout=20000)
        ok(text(p, '#playNextT') == 'Jouer le niveau 2', 'progression retrouvée après rechargement')
        ctx.set_offline(True)
        p.reload(); p.wait_for_selector('#s-carte:not([hidden])', timeout=20000)
        ok(p.evaluate('DICT.size') > 130000, 'hors connexion : le jeu et le dictionnaire se chargent depuis le téléphone')
        p.click('#playNext'); p.click('#dLevelPlay'); p.wait_for_timeout(500)
        ok(p.locator('#board .t').count() == 81, 'hors connexion : partie jouable')
        ctx.set_offline(False)
        for t in ('aide', 'profil', 'classement'):
            p.evaluate(f"game = null; location.hash = '#{t}'"); p.wait_for_timeout(600)
            p.screenshot(path=str(SHOTS / f'07-{t}.png'))
            no_overflow(p, t)
        ok('Mbappe237' in text(p, '#ranks'), 'classement général affiché')
        ctx.close()

        # ---------- joueur connecté (session e-mail simulée) ----------
        server = FakeServer(save={'v': 1, 'levels': {'1': {'stars': 2, 'best': 1500}, '2': {'stars': 1, 'best': 2300}}, 'unlocked': 3})
        ctx, q = new_page(br, server, 'connecté', signed=True)
        q.goto(URL)
        q.wait_for_selector('#dPseudo[open]', timeout=30000)
        ok(True, 'connecté sans pseudo : choix du pseudo demandé')
        q.fill('#pIn', 'ab'); q.click('#fPseudo button[type=submit]'); q.wait_for_timeout(200)
        ok(q.is_visible('#pErr'), 'pseudo trop court refusé')
        q.fill('#pIn', 'pris'); q.click('#fPseudo button[type=submit]'); q.wait_for_timeout(400)
        ok('déjà pris' in text(q, '#pErr'), 'pseudo déjà pris signalé')
        q.fill('#pIn', 'Lilo237'); q.click('#avatars [data-av="3"]')
        q.screenshot(path=str(SHOTS / '08-pseudo.png'))
        q.click('#fPseudo button[type=submit]'); q.wait_for_timeout(500)
        ok(server.player == {'pseudo': 'Lilo237', 'avatar': 3}, 'pseudo et avatar enregistrés sur le serveur')
        ok(text(q, '#playNextT') == 'Jouer le niveau 3', 'progression du serveur fusionnée (niveau 3 débloqué)')
        q.wait_for_timeout(1800)
        ok(server.save and server.save.get('unlocked') == 3, 'progression fusionnée renvoyée au serveur')
        q.evaluate("location.hash = '#profil'"); q.wait_for_timeout(400)
        ok('Lilo237' in text(q, '#accountBox') and 'koala@example.com' in text(q, '#accountBox'), 'profil : pseudo et adresse affichés')
        q.screenshot(path=str(SHOTS / '09-profil-connecte.png'))

        # partie classée : graine du serveur, partie rejouée par le serveur
        q.evaluate("location.hash = '#carte'"); q.wait_for_timeout(300)
        q.locator('.node button[data-level="1"]').click(); q.click('#dLevelPlay'); q.wait_for_timeout(700)
        ok('start' in server.calls and q.evaluate('!!ranked'), 'partie classée : graine fournie par le serveur')
        ok('classée' in text(q, '#tip'), 'indication « partie classée »')
        q.click('#guessBtn'); q.fill('#gIn', 'ERREUR'[:q.evaluate('game.diamond.length')].ljust(q.evaluate('game.diamond.length'), 'Z')); q.click('#fGuess button[type=submit]'); q.wait_for_timeout(300); q.keyboard.press('Escape')
        play_until_over(q)
        q.wait_for_selector('#dEnd[open]', timeout=8000)
        for _ in range(60):
            if server.submits and 'vérifié' in text(q, '#dEndRank'):
                break
            q.wait_for_timeout(150)
        sub = server.submits[-1] if server.submits else {}
        ok(sub.get('ok') and sub.get('score') == sub.get('claimed'), f"le serveur rejoue la partie et trouve le même score ({sub.get('claimed')} = {sub.get('score')})")
        ok('Score vérifié' in text(q, '#dEndRank') or 'record' in text(q, '#dEndRank'), f"fin de partie classée : {text(q, '#dEndRank')}")
        q.screenshot(path=str(SHOTS / '10-fin-classee.png'))
        q.click('#dEndMap'); q.wait_for_timeout(300)
        q.evaluate("location.hash = '#classement'"); q.wait_for_timeout(800)
        ok('Lilo237' in text(q, '#ranks') and not q.is_hidden('#meRank'), 'classement : le joueur apparaît avec sa place')
        q.screenshot(path=str(SHOTS / '11-classement.png'))

        # suppression des données
        q.evaluate("location.hash = '#profil'"); q.wait_for_timeout(300)
        q.click('#delData'); q.wait_for_selector('#dConfirm[open]'); q.click('#dConfirmOk'); q.wait_for_timeout(800)
        ok('delete' in server.calls and server.player is None and 'Continuer avec Google' in text(q, '#accountBox'), 'données supprimées et déconnexion')
        ctx.close()

        # ---------- petit écran et ordinateur ----------
        for tag, kw in (('petit', {'w': 360, 'h': 640}), ('ordinateur', {'w': 1280, 'h': 800, 'mobile': False})):
            c2, r = new_page(br, FakeServer(), tag, **kw)
            r.goto(URL); r.wait_for_selector('#s-carte:not([hidden])', timeout=30000)
            r.click('#playNext'); r.click('#dLevelPlay'); r.wait_for_timeout(700)
            bb = r.locator('#board').bounding_box(), r.locator('.game-foot').bounding_box()
            ok(bb[0]['y'] + bb[0]['height'] <= bb[1]['y'] + 2, f"{tag} : grille entière visible au-dessus du pied de page ({bb[0]['width']:.0f} px)")
            no_overflow(r, tag)
            r.screenshot(path=str(SHOTS / f'12-{tag}.png'))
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
