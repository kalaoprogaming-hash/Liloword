"""Dessine l'image de partage de Liloword (1200 × 630, aperçu des liens sur WhatsApp, Facebook, X…) avec Chrome :
python3 tools/og.py  →  src/icons/og.png"""
import os
import pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT = (ROOT / 'src/fonts/fredoka-latin-700-normal.woff2').as_uri()
FONT5 = (ROOT / 'src/fonts/plus-jakarta-sans-latin-600-normal.woff2').as_uri()   # le texte ; les lettres restent en Fredoka
COL = [('#e8457a', '#c22d62'), ('#d97706', '#b45f00'), ('#ffc93c', '#e0a800'), ('#14968a', '#0e7a70'),
       ('#3f7cf0', '#2a5fc9'), ('#9b5de5', '#7a3fc4'), ('#43a11e', '#33801a')]


def tile(c, i, size, rot=0, txt='#fff'):
    t, e = COL[i % len(COL)]
    color = '#5a3d00' if t == '#ffc93c' else txt
    return (f'<span class="t" style="width:{size}px;height:{size*1.06:.0f}px;font-size:{size*0.66:.0f}px;background:{t};color:{color};'
            f'box-shadow:inset 0 -{size*0.1:.0f}px 0 {e};transform:rotate({rot}deg)">{c}</span>')


def ladder(words, size):
    rows = []
    for k, w in enumerate(words):
        prev = words[k - 1] if k else w
        cells = ''.join(tile(c, 4 if (k and c != prev[j]) else (6 if k == len(words) - 1 else 3), size) for j, c in enumerate(w))
        rows.append(f'<div class="w">{cells}</div>')
    return '<div class="lad">' + ''.join(rows) + '</div>'


HTML = f"""<!doctype html><html><head><style>
@font-face{{font-family:F;src:url({FONT});font-weight:700}}
@font-face{{font-family:F;src:url({FONT5});font-weight:500}}
html,body{{margin:0;width:1200px;height:630px;overflow:hidden}}
body{{position:relative;background:
  radial-gradient(circle at 8% 14%,rgba(255,255,255,.35) 0 40px,transparent 41px),
  radial-gradient(circle at 92% 86%,rgba(255,255,255,.28) 0 64px,transparent 65px),
  radial-gradient(circle at 70% 8%,rgba(255,255,255,.25) 0 22px,transparent 23px),
  linear-gradient(180deg,#49b6f5,#8ed3fb);font-family:F}}
.t{{position:relative;display:inline-grid;place-items:center;border-radius:26%;font-weight:700;line-height:1;
  text-shadow:0 3px 0 rgba(0,0,0,.16)}}
.t::before{{content:"";position:absolute;left:15%;right:15%;top:8%;height:22%;border-radius:50%;background:rgba(255,255,255,.42)}}
.logo{{position:absolute;left:60px;top:84px;display:flex;gap:7px}}
.tag{{position:absolute;left:64px;top:220px;width:600px;font:500 46px/1.18 F;color:#fff;text-shadow:0 3px 0 rgba(20,80,140,.25)}}
.pill{{position:absolute;left:64px;bottom:74px;display:flex;gap:14px}}
.pill span{{padding:12px 22px 14px;border-radius:999px;background:#fff;color:#1d3a5c;font:700 28px/1 F;box-shadow:inset 0 -5px 0 #cfe3f5}}
.card{{position:absolute;right:60px;top:70px;width:350px;height:490px;border-radius:44px;background:#fff;
  box-shadow:inset 0 -10px 0 #d7e9f8,0 18px 40px rgba(20,80,140,.28);display:grid;place-items:center}}
.lad{{display:flex;flex-direction:column;gap:14px}}
.w{{display:flex;gap:9px}}
.arrow{{position:absolute;right:248px;top:28px;font:700 30px/1 F;color:#1d3a5c}}
</style></head><body>
<div class="logo">{''.join(tile(c, i, 78, (-5, 4, -3, 5, -4, 3, -5, 4)[i]) for i, c in enumerate('LILOWORD'))}</div>
<div class="tag">Change une lettre à la fois pour passer d'un mot à l'autre.</div>
<div class="pill"><span>1 000 niveaux</span><span>Défi du jour</span><span>Duels</span></div>
<div class="card">{ladder(['VOIR', 'SOIR', 'SOIN'], 66)}</div>
</body></html>"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--no-sandbox', '--allow-file-access-from-files'])
    pg = b.new_page(viewport={'width': 1200, 'height': 630})
    path = ROOT / 'shots' / '_og.html'
    path.parent.mkdir(exist_ok=True)
    path.write_text(HTML, encoding='utf-8')
    pg.goto(path.as_uri())
    pg.wait_for_timeout(500)
    pg.screenshot(path=str(ROOT / 'src/icons/og.png'))
    b.close()
print('image de partage prête : src/icons/og.png')
