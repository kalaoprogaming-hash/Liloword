"""Construit le site publié (docs/) et prépare la fonction serveur.

  python3 tools/build.py            # docs/ + supabase/functions/liloword/{engine.js,config.js}

- versionne les fichiers (?v=empreinte) pour que l'app installée se mette à jour ;
- copie le moteur de jeu tel quel dans la fonction serveur (même moteur des deux côtés) ;
- inscrit l'empreinte SHA-256 du dictionnaire, que le serveur vérifie avant de l'utiliser.
"""
import hashlib
import json
import pathlib
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, OUT, FN = ROOT / 'src', ROOT / 'docs', ROOT / 'supabase' / 'functions' / 'liloword'
REPO = 'kalaoprogaming-hash/Liloword'
DICT_URLS = [
    f'https://raw.githubusercontent.com/{REPO}/main/docs/mots.txt',
    f'https://cdn.jsdelivr.net/gh/{REPO}@main/docs/mots.txt',
    'https://kalaoprogaming-hash.github.io/Liloword/mots.txt',
]


def main():
    dict_hash = hashlib.sha256((SRC / 'mots.txt').read_bytes()).hexdigest()
    # configuration lue par l'app
    (SRC / 'config.js').write_text(
        '/* Généré par tools/build.py : ne pas modifier à la main. */\n'
        'self.LILO = ' + json.dumps({
            'supabase': 'https://kwocfntnpsambrdakjpi.supabase.co',
            'key': 'sb_publishable_TR4NXVv2c32gRfjRyfhGOQ_5FT6mc55',
            'fn': 'https://kwocfntnpsambrdakjpi.supabase.co/functions/v1/liloword',
            'dict': dict_hash,
        }, indent=2) + ';\n', encoding='utf-8')

    h = hashlib.sha256()
    for p in sorted(SRC.rglob('*')):
        if p.is_file():
            h.update(p.relative_to(SRC).as_posix().encode())
            h.update(p.read_bytes())
    version = h.hexdigest()[:10]
    cname = (OUT / 'CNAME').read_text('utf-8') if (OUT / 'CNAME').is_file() else None
    shutil.rmtree(OUT, ignore_errors=True)
    shutil.copytree(SRC, OUT)
    for name in ('index.html', 'sw.js'):
        p = OUT / name
        p.write_text(p.read_text('utf-8').replace('__V__', version), 'utf-8')
    for p in OUT.rglob('*'):
        if p.suffix in {'.html', '.js', '.css', '.webmanifest'} and '__V__' in p.read_text('utf-8'):
            raise SystemExit(f'__V__ restant dans {p}')
    json.loads((OUT / 'manifest.webmanifest').read_text('utf-8'))
    (OUT / '.nojekyll').write_text('', 'utf-8')
    if cname:
        (OUT / 'CNAME').write_text(cname, 'utf-8')

    # fonction serveur : même moteur, même empreinte de dictionnaire
    shutil.copyfile(SRC / 'engine.js', FN / 'engine.js')
    (FN / 'config.js').write_text(
        '// Généré par tools/build.py : empreinte du dictionnaire publié et adresses où le trouver.\n'
        f'export const DICT_HASH = {json.dumps(dict_hash)};\n'
        f'export const DICT_URLS = {json.dumps(DICT_URLS, indent=2)};\n', encoding='utf-8')
    print(version, 'dictionnaire', dict_hash[:16])
    return version


if __name__ == '__main__':
    main()
