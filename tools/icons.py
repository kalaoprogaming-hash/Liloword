"""Dessine les icônes de Liloword (deux lettres-tuiles sur fond violet) avec Chrome : python3 tools/icons.py"""
import os
import pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT = (ROOT / 'src/fonts/fredoka-latin-700-normal.woff2').as_uri()
OUT = ROOT / 'src/icons'


def html(size, pad, radius):
    s = size
    return f"""<!doctype html><html><head><style>
@font-face{{font-family:F;src:url({FONT})}}
html,body{{margin:0;width:{s}px;height:{s}px;overflow:hidden;background:transparent}}
.bg{{position:absolute;inset:0;border-radius:{radius}px;background:radial-gradient(90% 90% at 30% 20%,#7a3cdb 0%,#3a1a76 55%,#1d1140 100%)}}
.t{{position:absolute;width:{s*0.44*pad}px;height:{s*0.44*pad}px;border-radius:{s*0.11*pad}px;display:grid;place-items:center;
  font:700 {s*0.3*pad}px F;color:#fff;box-shadow:inset 0 -{s*0.025*pad}px 0 rgba(0,0,0,.22),inset 0 {s*0.012*pad}px 0 rgba(255,255,255,.3),0 {s*0.03*pad}px {s*0.05*pad}px rgba(0,0,0,.35)}}
.a{{left:{s*(0.5-0.36*pad)}px;top:{s*(0.5-0.27*pad)}px;background:linear-gradient(160deg,#ff9a5c,#ff4f7b);transform:rotate(-9deg);z-index:2}}
.b{{left:{s*(0.5+0.0*pad)}px;top:{s*(0.5-0.12*pad)}px;background:linear-gradient(160deg,#58b4ff,#6b5cff);transform:rotate(8deg)}}
.s{{position:absolute;left:{s*(0.5+0.22*pad)}px;top:{s*(0.5-0.38*pad)}px;width:{s*0.13*pad}px;height:{s*0.13*pad}px;background:#ffe28a;
  clip-path:polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%);filter:drop-shadow(0 0 {s*0.02*pad}px #ffd36b)}}
</style></head><body><div class="bg"></div><div class="t a">L</div><div class="t b">W</div><div class="s"></div></body></html>"""


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox', '--allow-file-access-from-files'])
    for name, size, pad, radius in [('icon-512', 512, 1, 112), ('icon-192', 192, 1, 42), ('icon-maskable-512', 512, 0.78, 0),
                                    ('apple-touch-icon', 180, 0.92, 0), ('favicon-32', 32, 1.02, 7)]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        path = ROOT / 'shots' / f'_icon_{name}.html'
        path.parent.mkdir(exist_ok=True)
        path.write_text(html(size, pad, radius), encoding='utf-8')
        pg.goto(path.as_uri())
        pg.wait_for_timeout(300)
        pg.screenshot(path=str(OUT / f'{name}.png'), omit_background=radius > 0)
        pg.close()
    b.close()
print('icônes prêtes')
