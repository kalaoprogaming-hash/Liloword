"""Dessine les icônes de Liloword (l'ardoise du jeu : deux cases dessinées, point vert) avec Chrome : python3 tools/icons.py"""
import os
import pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT = (ROOT / 'src/fonts/patrick-hand-latin-400-normal.woff2').as_uri()
OUT = ROOT / 'src/icons'
SKETCH = '255px 14px 225px 14px / 14px 225px 14px 255px'


def html(size, inset, radius, letters):
    s = size
    cw = s * (0.27 if len(letters) > 1 else 0.42) * (1 - 2 * inset) / 0.72
    fs, bw, dot = cw * 0.86, max(1.5, cw * 0.05), max(3, cw * 0.12)
    cells = ''.join(
        f'<div class="cell{" m" if i == 0 else " b"}">{c}</div>' for i, c in enumerate(letters))
    return f"""<!doctype html><html><head><style>
@font-face{{font-family:P;src:url({FONT})}}
html,body{{margin:0;width:{s}px;height:{s}px;overflow:hidden;background:transparent}}
.bg{{position:absolute;inset:0;border-radius:{radius}px;background:
  repeating-linear-gradient(92deg,rgba(255,255,255,.05) 0 {s*0.006}px,transparent {s*0.006}px {s*0.025}px),
  repeating-linear-gradient(88deg,rgba(0,0,0,.07) 0 {s*0.003}px,transparent {s*0.003}px {s*0.06}px),
  linear-gradient(180deg,#8a5d3c,#6b4629 65%)}}
.frame{{position:absolute;inset:{s*inset}px;border-radius:{s*0.03}px;padding:{s*0.035}px;
  background:repeating-linear-gradient(90deg,rgba(120,72,30,.08) 0 {s*0.003}px,transparent {s*0.003}px {s*0.018}px),
  linear-gradient(180deg,#e3c196,#d9b387 45%,#b98d5f);box-shadow:0 {s*0.02}px {s*0.04}px rgba(0,0,0,.4)}}
.board{{position:relative;width:100%;height:100%;border-radius:{s*0.008}px;background:
  linear-gradient(118deg,transparent 40%,rgba(255,255,255,.9) 48%,transparent 56%),#f7f8f5;
  box-shadow:inset 0 {s*0.004}px {s*0.012}px rgba(0,0,0,.2)}}
.cells{{position:absolute;left:50%;top:49%;transform:translate(-50%,-50%);display:flex}}
.cell{{position:relative;width:{cw}px;height:{cw*1.14}px;display:grid;place-items:center;font:400 {fs}px/1 P;color:#20262e;
  text-shadow:0 0 {max(0.5, s*0.002)}px currentColor;padding-top:{cw*0.04}px}}
.cell::before{{content:"";position:absolute;inset:6% 7%;border:{bw}px solid #c3c9cf;border-radius:{SKETCH}}}
.cell.b{{color:#1d4ed8}}
.cell.b::before{{border-color:#1d4ed8;border-width:{bw*1.35}px;transform:rotate(-3deg) scale(1.04)}}
.cell.m::after{{content:"";position:absolute;left:50%;bottom:11%;width:{dot}px;height:{dot}px;margin-left:-{dot/2}px;border-radius:50%;background:#12804f}}
</style></head><body><div class="bg"></div><div class="frame"><div class="board"><div class="cells">{cells}</div></div></div></body></html>"""


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox', '--allow-file-access-from-files'])
    for name, size, inset, radius, letters in [('icon-1024', 1024, 0.1, 0, 'LW'), ('icon-512', 512, 0.1, 112, 'LW'), ('icon-192', 192, 0.1, 42, 'LW'),
                                               ('icon-maskable-512', 512, 0.17, 0, 'LW'), ('apple-touch-icon', 180, 0.1, 0, 'LW'),
                                               ('favicon-32', 32, 0.06, 7, 'L')]:
        pg = b.new_page(viewport={'width': size, 'height': size})
        path = ROOT / 'shots' / f'_icon_{name}.html'
        path.parent.mkdir(exist_ok=True)
        path.write_text(html(size, inset, radius, letters), encoding='utf-8')
        pg.goto(path.as_uri())
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT / f'{name}.png'), omit_background=radius > 0)
        pg.close()
    b.close()
print('icônes prêtes')
