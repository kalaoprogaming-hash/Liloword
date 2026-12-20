"""Dessine les icônes de Liloword (style Bonbons : deux lettres-bonbons sur un ciel bleu) avec Chrome : python3 tools/icons.py"""
import os
import pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT = (ROOT / 'src/fonts/fredoka-latin-700-normal.woff2').as_uri()
OUT = ROOT / 'src/icons'
STAR = 'polygon(50% 0,62% 35%,100% 38%,70% 60%,80% 98%,50% 76%,20% 98%,30% 60%,0 38%,38% 35%)'


def html(size, pad, radius, letters):
    s = size
    one = len(letters) == 1
    cw = s * (0.56 if one else 0.38) * pad
    tiles = [('#ff5c8a', '#d63a6a'), ('#4d8bff', '#2e65d6')]
    cells = ''.join(
        f'<div class="t" style="background:{tiles[i][0]};box-shadow:inset 0 -{cw*0.1:.1f}px 0 {tiles[i][1]};'
        f'transform:rotate({-7 if i == 0 else 6}deg) translateY({0 if i == 0 else cw*0.12:.1f}px)">{c}'
        + ('<i class="s"></i>' if i == len(letters) - 1 else '') + '</div>' for i, c in enumerate(letters))
    return f"""<!doctype html><html><head><style>
@font-face{{font-family:F;src:url({FONT})}}
html,body{{margin:0;width:{s}px;height:{s}px;overflow:hidden;background:transparent}}
.bg{{position:absolute;inset:0;border-radius:{radius}px;overflow:hidden;background:
  radial-gradient(circle at 18% 20%,rgba(255,255,255,.35) 0 {s*0.07:.1f}px,transparent {s*0.07+1:.1f}px),
  radial-gradient(circle at 84% 82%,rgba(255,255,255,.28) 0 {s*0.09:.1f}px,transparent {s*0.09+1:.1f}px),
  linear-gradient(180deg,#49b6f5,#8ed3fb)}}
.row{{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;gap:{cw*0.08:.1f}px}}
.t{{position:relative;width:{cw:.1f}px;height:{cw*1.06:.1f}px;border-radius:28%;display:grid;place-items:center;
  font:700 {cw*0.66:.1f}px/1 F;color:#fff;text-shadow:0 {max(1, cw*0.04):.1f}px 0 rgba(0,0,0,.18)}}
.t::before{{content:"";position:absolute;left:15%;right:15%;top:8%;height:24%;border-radius:50%;background:rgba(255,255,255,.45)}}
.s{{position:absolute;top:-{cw*0.16:.1f}px;right:-{cw*0.16:.1f}px;width:{cw*0.42:.1f}px;height:{cw*0.42:.1f}px;background:#ffc93c;
  clip-path:{STAR};filter:drop-shadow(0 {max(1, cw*0.03):.1f}px 0 #b7791f)}}
</style></head><body><div class="bg"></div><div class="row">{cells}</div></body></html>"""


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox', '--allow-file-access-from-files'])
    for name, size, pad, radius, letters in [('icon-1024', 1024, 1, 0, 'LW'), ('icon-512', 512, 1, 112, 'LW'), ('icon-192', 192, 1, 42, 'LW'),
                                             ('icon-maskable-512', 512, 0.78, 0, 'LW'), ('apple-touch-icon', 180, 0.95, 0, 'LW'),
                                             ('favicon-32', 32, 1, 7, 'L')]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        path = ROOT / 'shots' / f'_icon_{name}.html'
        path.parent.mkdir(exist_ok=True)
        path.write_text(html(size, pad, radius, letters), encoding='utf-8')
        pg.goto(path.as_uri())
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT / f'{name}.png'), omit_background=radius > 0)
        pg.close()
    b.close()
print('icônes prêtes')
