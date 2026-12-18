"""Premier essai dans Chrome : carte, niveau 1, quelques coups, captures. python3 tools/smoke.py"""
import json, os, pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / 'shots'; SHOTS.mkdir(exist_ok=True)
FN = 'https://kwocfntnpsambrdakjpi.supabase.co/functions/v1/liloword'
errors = []
srv = subprocess.Popen([sys.executable, str(ROOT / 'tools/serve.py'), str(ROOT / 'docs'), '8766'])
time.sleep(0.6)
def fn(route, request):
    cors = {'Access-Control-Allow-Origin': 'http://127.0.0.1:8766', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS'}
    if request.method == 'OPTIONS': return route.fulfill(status=204, headers=cors)
    b = json.loads(request.post_data or '{}')
    out = {'top': {'level': 0, 'rows': [], 'mine': None}}.get(b.get('op'), {'error': 'connexion requise'})
    route.fulfill(status=200 if b.get('op') == 'top' else 401, headers={**cors, 'Content-Type': 'application/json'}, body=json.dumps(out))
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox'])
        ctx = br.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='fr-FR', reduced_motion='reduce')
        ctx.route(FN + '*', fn)
        ctx.route('https://kwocfntnpsambrdakjpi.supabase.co/auth/**', lambda r, q: r.fulfill(status=401, body='{}'))
        p = ctx.new_page()
        p.on('console', lambda m: errors.append(f'console.{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
        p.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
        p.goto('http://127.0.0.1:8766/')
        try:
            p.wait_for_selector('#s-carte:not([hidden])', timeout=20000)
        except Exception:
            print('écran :', p.evaluate('current'), '| s-map caché :', p.evaluate("document.querySelector('#s-carte').hidden"), '| taille :', p.evaluate("JSON.stringify(document.querySelector('#s-carte').getBoundingClientRect())"))
            print('\n'.join(errors)); raise
        p.wait_for_timeout(500)
        p.screenshot(path=str(SHOTS / 'l01-carte.png'))
        p.click('#playNext'); p.wait_for_selector('#dLevel[open]'); p.wait_for_timeout(300)
        p.screenshot(path=str(SHOTS / 'l02-niveau.png'))
        p.click('#dLevelPlay'); p.wait_for_selector('#s-jeu:not([hidden])'); p.wait_for_timeout(700)
        p.screenshot(path=str(SHOTS / 'l03-partie.png'))
        for k in range(3):
            mv = p.evaluate('LW.validMoves(game.grid, DICT)[0]')
            a, b = mv
            ea = p.locator(f'#board .t[data-id="{p.evaluate(f"view[{a}]")}"]').bounding_box()
            eb = p.locator(f'#board .t[data-id="{p.evaluate(f"view[{b}]")}"]').bounding_box()
            p.mouse.move(ea['x'] + ea['width'] / 2, ea['y'] + ea['height'] / 2); p.mouse.down()
            p.mouse.move(eb['x'] + eb['width'] / 2, eb['y'] + eb['height'] / 2, steps=6); p.mouse.up()
            if k == 0:
                p.wait_for_timeout(260); p.screenshot(path=str(SHOTS / 'l04-mot.png'))
            for _ in range(60):
                if not p.evaluate('busy'): break
                p.wait_for_timeout(100)
            print('coup', k + 1, '→ coups restants', p.evaluate('game.moves'), '| score', p.evaluate('game.score'), '| mots', p.evaluate('game.words.join(" ")'))
        p.screenshot(path=str(SHOTS / 'l05-apres.png'))
        p.click('#guessBtn'); p.wait_for_selector('#dGuess[open]'); p.fill('#gIn', 'Z' * p.evaluate('game.diamond.length'))
        p.screenshot(path=str(SHOTS / 'l06-deviner.png'))
        before = p.evaluate('game.moves'); p.click('#fGuess button[type=submit]'); p.wait_for_timeout(400)
        print('mauvaise réponse : coups', before, '→', p.evaluate('game.moves'))
        p.keyboard.press('Escape')
        for t in ('aide', 'profil', 'classement'):
            p.evaluate(f"game = null; location.hash = '#{t}'"); p.wait_for_timeout(500)
            p.screenshot(path=str(SHOTS / f'l07-{t}.png'), full_page=False)
        br.close()
finally:
    srv.terminate()
print('\n'.join(errors) or 'aucune erreur dans la console')
