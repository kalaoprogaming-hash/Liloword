"""Construit le dictionnaire de Liloword : src/data/mots.txt (un mot par ligne, A à Z, 4 à 6 lettres).

Sources (lues comme données, jamais exécutées) :
  - an-array-of-french-words 2.0.0 (MIT, dérivée de la liste Letterpress) : index.json
  - prénoms et noms de famille de data.gouv.fr (« Liste de prénoms et patronymes »), tirés de
    @socialgouv/match-entities 1.1.18 (Apache-2.0) : extraits par tools/names.py dans un JSON
  - data/noms-propres.txt (ajouts à la main : noms camerounais, pays, villes)

  python3 -I tools/data.py MOTS.json NOMS.json [--prenoms 0.0005] [--noms-min 0.01]
"""
import argparse
import collections
import hashlib
import json
import pathlib
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIN, MAX = 4, 6
EXCLUS = {'ALLAH'}


def norm(w):
    w = w.strip().lower().replace('œ', 'oe').replace('æ', 'ae')
    w = ''.join(c for c in unicodedata.normalize('NFD', w) if unicodedata.category(c) != 'Mn')
    return w.upper()


def ok(w):
    return w.isascii() and w.isalpha() and MIN <= len(w) <= MAX


def lines(p):
    for line in p.read_text(encoding='utf-8').splitlines():
        line = line.strip()
        if line and not line.startswith('#'):
            yield line


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mots')
    ap.add_argument('noms_json')
    ap.add_argument('--prenoms', type=float, default=0.0005, help='fréquence minimale des prénoms')
    ap.add_argument('--noms-min', type=float, default=0.01, help='fréquence minimale des noms de famille')
    ap.add_argument('--out', default=str(ROOT / 'src' / 'data' / 'mots.txt'))
    a = ap.parse_args()

    src = collections.Counter()
    words = set()
    for w in json.load(open(a.mots, encoding='utf-8')):
        if any(ch in w for ch in "-' .0123456789"):
            continue
        n = norm(w)
        if ok(n):
            words.add(n); src['dictionnaire'] += 1
    names = json.load(open(a.noms_json, encoding='utf-8'))
    for key, seuil, label in (('prenoms_default', a.prenoms, 'prénoms'), ('noms_default', a.noms_min, 'noms de famille')):
        for v, f in names[key]:
            n = norm(v)
            if f >= seuil and ok(n) and n not in words:
                words.add(n); src[label] += 1
    for v in lines(ROOT / 'data' / 'noms-propres.txt'):
        n = norm(v)
        if ok(n) and n not in words:
            words.add(n); src['ajouts à la main'] += 1
    words -= EXCLUS

    body = '\n'.join(sorted(words))
    head = '#LILOWORD 2\n'
    text = head + body + '\n'
    pathlib.Path(a.out).write_text(text, encoding='utf-8')
    by_len = collections.Counter(len(w) for w in words)
    print(f'{len(words)} mots ({dict(src)}) ; par longueur {sorted(by_len.items())}')
    print('empreinte', hashlib.sha256(text.encode()).hexdigest()[:16], '| taille', len(text.encode()), 'octets')


if __name__ == '__main__':
    main()
