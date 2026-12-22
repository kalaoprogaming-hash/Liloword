"""Liloword · générateur des niveaux : chaque niveau est plus difficile que le précédent, pour tous les joueurs.

  python3 -I tools/gen/niveaux.py MOTS.json fr_50k.txt [--etape candidats|effort|choix|tout]

Difficulté d'une partie = « effort » : le nombre moyen de coups qu'un joueur simulé joue avant de la gagner,
en recommençant chaque fois qu'il épuise les coups permis (voir tools/gen/effort.c). Il tient compte de la longueur
du chemin, des pièges (mots qui rapprochent en apparence), des mots rares à trouver, des coups permis et des règles.

Chaque niveau a 6 versions (même objectif, même règle) dont l'effort tient dans une bande étroite ; les bandes de deux
niveaux qui se suivent ne se chevauchent pas : la version la plus dure d'un niveau reste plus facile que la plus facile
du niveau suivant. L'objectif (le plus court chemin par des mots courants) ne baisse jamais d'un niveau à l'autre.

Sources (lues comme données, jamais exécutées) :
  - src/data/mots.txt (dictionnaire du jeu) ; data/mots-interdits.txt, data/pas-en-bout.txt, data/pluriels-ok.txt
  - an-array-of-french-words 2.0.0 (MIT) : index.json, pour reconnaître les noms communs et les accents
  - FrequencyWords (Hermit Dave, CC BY-SA 4.0) : fr_50k.txt, fréquence des mots dans les sous-titres
"""
import argparse
import collections
import json
import math
import pathlib
import pickle
import random
import subprocess
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
CACHE = ROOT / 'tools' / 'gen' / 'cache'
LMIN, LMAX = 4, 6


def norm(w):
    w = w.strip().lower().replace('œ', 'oe').replace('æ', 'ae')
    w = ''.join(c for c in unicodedata.normalize('NFD', w) if unicodedata.category(c) != 'Mn')
    return w.upper()


def liste(name):
    return {l.strip() for l in (ROOT / 'data' / name).read_text('utf-8').splitlines() if l.strip() and not l.startswith('#')}


def conjugue(w, base):
    """Forme conjuguée probable (parlent, parlons, parlez, parlait…) : jamais en départ ni en arrivée."""
    for fin in ('AIENT', 'ERAIT', 'ERAIS', 'ERONT', 'ERONS', 'EREZ', 'IONS', 'IEZ', 'AIT', 'AIS', 'ENT', 'ONS', 'EZ', 'ONT'):
        if w.endswith(fin) and len(w) > len(fin) + 1:
            stem = w[:-len(fin)]
            if any(stem + e in base for e in ('ER', 'IR', 'RE', 'OIR', 'DRE', 'TRE')) or stem in base or stem + 'E' in base:
                return True
    return False


class Graphe:
    """Mots d'une longueur, reliés quand ils ne diffèrent que d'une lettre ; « lock » : la lettre de cette position ne change pas."""
    def __init__(self, words):
        self.words = set(words)
        self.buckets = collections.defaultdict(list)
        for w in self.words:
            for i in range(len(w)):
                self.buckets[w[:i] + '_' + w[i + 1:]].append(w)

    def voisins(self, w, lock=-1):
        out = []
        for i in range(len(w)):
            if i == lock:
                continue
            for v in self.buckets.get(w[:i] + '_' + w[i + 1:], ()):
                if v != w:
                    out.append(v)
        return out

    def distances(self, a, lock=-1, sans=None):
        d = {a: 0}
        q = collections.deque([a])
        while q:
            w = q.popleft()
            for v in self.voisins(w, lock):
                if v not in d and v != sans:
                    d[v] = d[w] + 1
                    q.append(v)
        return d

    def chemins(self, a, b, lock=-1, cap=10**6):
        """Nombre de plus courts chemins de a à b (borné)."""
        da, db = self.distances(a, lock), self.distances(b, lock)
        if b not in da:
            return 0
        n = da[b]
        layers = collections.defaultdict(list)
        for w, x in da.items():
            if x <= n and db.get(w, 99) == n - x:
                layers[x].append(w)
        count = {a: 1}
        for x in range(1, n + 1):
            for w in layers[x]:
                count[w] = min(cap, sum(count.get(v, 0) for v in self.voisins(w, lock) if da.get(v) == x - 1))
        return count.get(b, 0)

    def sur_un_plus_court(self, a, b, lock=-1):
        """Mots (hors a et b) qui sont sur au moins un plus court chemin de a à b."""
        da, db = self.distances(a, lock), self.distances(b, lock)
        n = da.get(b)
        if n is None:
            return set()
        return {w for w, x in da.items() if w not in (a, b) and db.get(w, 99) == n - x}


# ---------------------------------------------------------------- données
def charger(mots_json, freq):
    mots = {l.strip() for l in (ROOT / 'src' / 'data' / 'mots.txt').read_text('utf-8').splitlines() if l.strip() and not l.startswith('#')}
    base = set()
    for w in json.load(open(mots_json, encoding='utf-8')):
        if any(ch in w for ch in "-' .0123456789"):
            continue
        n = norm(w)
        if n.isascii() and n.isalpha() and LMIN <= len(n) <= 9:
            base.add(n)
    rank = {}
    for i, line in enumerate(open(freq, encoding='utf-8')):
        parts = line.split()
        if len(parts) == 2:
            n = norm(parts[0])
            if n.isascii() and n.isalpha() and n not in rank:
                rank[n] = i
    interdits, pas_en_bout, pluriels = liste('mots-interdits.txt'), liste('pas-en-bout.txt'), liste('pluriels-ok.txt')
    courants = {w for w in rank if LMIN <= len(w) <= LMAX and w in base and w in mots and w not in interdits}

    def bon_bout(w):
        if rank[w] >= {4: 14000, 5: 17000, 6: 22000}[len(w)] or w in pas_en_bout or conjugue(w, base):
            return False
        if w[-1] in 'SX' and w not in pluriels and (w[:-1] in courants or w[:-1] in base):
            return False
        return True

    bouts = {L: sorted((w for w in courants if len(w) == L and bon_bout(w)), key=rank.get) for L in range(LMIN, LMAX + 1)}
    return mots, base, rank, courants, bouts, interdits


def familiarite(w, rank):
    """Probabilité relative qu'un joueur pense à ce mot (d'après sa fréquence dans les sous-titres)."""
    r = rank.get(w)
    if r is None:
        return 0.12
    for seuil, f in ((2000, 1.0), (5000, 0.85), (10000, 0.65), (20000, 0.45), (50000, 0.28)):
        if r < seuil:
            return f
    return 0.12


# ---------------------------------------------------------------- effort (programme C)
EFFORT_BIN = CACHE / 'effort'


def compiler():
    CACHE.mkdir(parents=True, exist_ok=True)
    src = ROOT / 'tools' / 'gen' / 'effort.c'
    if not EFFORT_BIN.exists() or EFFORT_BIN.stat().st_mtime < src.stat().st_mtime:
        subprocess.run(['gcc', '-O3', '-march=native', '-o', str(EFFORT_BIN), str(src), '-lm'], check=True)


SLACKS = (2, 3, 4, 5, 6, 12)   # coups permis = objectif + marge ; 12 = « sans limite » (premiers niveaux)


def lancer_effort(L, mots_L, fam, requetes):
    """requetes : [(cible, départ, lock, interdit, sans_annuler, objectif, M, complet)] avec des mots (interdit = None ou un mot).
    complet : renvoie (S, F), répartitions cumulées (k = 0..M) ; sinon : {marge: (A, P)} pour les marges de SLACKS
    (A = coups joués par essai, P = probabilité de gagner dans les coups permis)."""
    compiler()
    idx = {w: i for i, w in enumerate(mots_L)}
    lignes = [f'{L} {len(mots_L)}'] + [f'{w} {fam[w]:.4f}' for w in mots_L] + [str(len(requetes))]
    for c, d, lock, interdit, sans, par, M, complet in requetes:
        lignes.append(f'{idx[c]} {idx[d]} {lock} {idx[interdit] if interdit else -1} {1 if sans else 0} {par} {M} {1 if complet else 0}')
    out = subprocess.run([str(EFFORT_BIN)], input='\n'.join(lignes) + '\n', capture_output=True, text=True, check=True).stdout.splitlines()
    assert len(out) == len(requetes), (len(out), len(requetes))
    res = []
    for (c, d, lock, interdit, sans, par, M, complet), line in zip(requetes, out):
        v = [float(x) for x in line.split()]
        if complet:
            res.append(([0.0] + v[:M], [0.0] + v[M:2 * M]))
        else:
            res.append({m: (v[2 * i], v[2 * i + 1]) for i, m in enumerate(SLACKS)})
    return res


def mesure(S, F, M):
    """(A, P) : coups joués par essai et probabilité de gagner dans les M coups permis."""
    return sum(1 - S[k] - F[k] for k in range(M)), S[M]


REPRISE = 4.0   # recommencer après un échec (vie perdue, relire l'échelle) coûte autant que 4 coups


def effort(AP, facteur=1.0):
    """Effort = coups joués jusqu'à la victoire, essais ratés compris (chaque reprise coûte REPRISE coups), × facteur de la règle."""
    A, P = AP
    if P < 1e-6:
        return None
    return facteur * (A / P + REPRISE * (1 / P - 1))


def composer(S1, S2, M):
    """Passage obligé : d'abord le mot imposé (S1), puis l'arrivée depuis le mot imposé (S2) ; renvoie la répartition de la somme."""
    h1 = [S1[k] - (S1[k - 1] if k else 0) for k in range(M + 1)]
    S = [sum(h1[k] * S2[t - k] for k in range(1, t + 1)) if t else 0.0 for t in range(M + 1)]
    return S, [0.0] * (M + 1)


def efforts_via(S1, S2, par, M):
    """(A, P) d'une partie à mot imposé pour chaque marge, à partir des deux étapes."""
    S, F = composer(S1, S2, M)
    return {m: mesure(S, F, min(M, par + m)) for m in SLACKS}


# ---------------------------------------------------------------- étape 1 : candidats et leur effort
def candidats(mots, rank, courants, bouts, graine=20261222, par_cible=60, verrou_cibles=100000, via_groupes=7000):
    rng = random.Random(graine)
    fam = {w: familiarite(w, rank) for w in mots}
    out = []   # dicts : L, a, b, par, regle ('', 'verrou', 'passage', 'sans'), k (verrou), w (passage), eff {marge: effort}
    for L in (LMIN, 5, LMAX):
        ml = sorted(w for w in mots if len(w) == L)
        gc = Graphe(w for w in courants if len(w) == L)
        B = bouts[L]
        dist = {b: gc.distances(b) for b in B}
        Bset = set(B)
        req, meta = [], []
        # parties simples et sans annulation : pour chaque arrivée, quelques départs par objectif
        for b in B:
            par_obj = collections.defaultdict(list)
            for a, d in dist[b].items():
                if a in Bset and 2 <= d <= 13:
                    par_obj[d].append(a)
            for d, starts in par_obj.items():
                rng.shuffle(starts)
                for a in starts[:par_cible]:
                    M = min(64, d + 12)
                    req.append((b, a, -1, None, False, d, M, False)); meta.append(dict(L=L, a=a, b=b, par=d, regle=''))
                for a in starts[:par_cible // 2]:
                    M = min(64, d + 12)
                    req.append((b, a, -1, None, True, d, M, False)); meta.append(dict(L=L, a=a, b=b, par=d, regle='sans'))
        # case verrouillée : la lettre de la position k ne change jamais (départ et arrivée la partagent)
        cibles = B[:]
        rng.shuffle(cibles)
        for b in cibles[:verrou_cibles]:
            for k in range(L):
                dl = gc.distances(b, lock=k)
                par_obj = collections.defaultdict(list)
                for a, d in dl.items():
                    if a in Bset and a[k] == b[k] and 2 <= d <= 13 and d > dist[b].get(a, 99) - 1:
                        par_obj[d].append(a)
                for d, starts in par_obj.items():
                    rng.shuffle(starts)
                    for i, a in enumerate(starts[:par_cible // 2]):
                        req.append((b, a, k, None, False, d, min(64, d + 12), False))
                        meta.append(dict(L=L, a=a, b=b, par=d, regle='verrou', k=k, libre=dist[b].get(a)))
                        if i % 2 == 0:
                            req.append((b, a, k, None, True, d, min(64, d + 12), False))
                            meta.append(dict(L=L, a=a, b=b, par=d, regle='verrou+sans', k=k, libre=dist[b].get(a)))
        res = lancer_effort(L, ml, fam, req)
        for m, r in zip(meta, res):
            m['eff'] = r
            out.append(m)
        # mot imposé : d'abord W (l'arrivée interdite tant que W n'est pas passé), puis l'arrivée ; W n'est sur aucun plus court chemin
        req1, meta1, req2 = [], [], {}
        for _ in range(via_groupes):
            b = rng.choice(B)
            proches = [w for w, d in dist[b].items() if w in Bset and w != b and 1 <= d <= 6]
            if not proches:
                continue
            W = rng.choice(proches)
            dW = gc.distances(W, sans=b)
            starts = [a for a, d1 in dW.items() if a in Bset and a not in (W, b) and 1 <= d1 <= 8 and 2 <= dist[b].get(a, 99) <= 13
                      and d1 + dist[b][W] >= dist[b][a] + 1 and 4 <= d1 + dist[b][W] <= 16]
            rng.shuffle(starts)
            for a in starts[:24]:
                par = dW[a] + dist[b][W]
                M = min(64, par + 12)
                req1.append((W, a, -1, b, False, dW[a], M, True))
                meta1.append(dict(L=L, a=a, b=b, par=par, regle='passage', w=W, libre=dist[b][a], M=M))
                key = (b, W)
                req2[key] = max(req2.get(key, 0), M)
        k2 = sorted(req2)
        r2 = lancer_effort(L, ml, fam, [(b, W, -1, None, False, 1, req2[(b, W)], True) for b, W in k2])
        cdf2 = {k: r[0] for k, r in zip(k2, r2)}
        r1 = lancer_effort(L, ml, fam, req1)
        for m, (S1, _) in zip(meta1, r1):
            S2 = cdf2[(m['b'], m['w'])]
            M = m.pop('M')
            m['eff'] = efforts_via(S1, S2[:M + 1] + [S2[-1]] * max(0, M + 1 - len(S2)), m['par'], M)
            out.append(m)
        print(L, 'candidats', sum(1 for x in out if x['L'] == L), flush=True)
    return out


# ---------------------------------------------------------------- étape 2 : choix des niveaux
NB_NIVEAUX, PAR_MONDE, VERSIONS = 1000, 50, 6
# objectif par tranche de niveaux : il ne baisse jamais
TRANCHES = [(2, 1, 10), (3, 11, 40), (4, 41, 100), (5, 101, 180), (6, 181, 280), (7, 281, 400), (8, 401, 540),
            (9, 541, 700), (10, 701, 870), (11, 871, 1000)]
FACTEUR = {'verrou': 1.05, 'sans': 1.12, 'chrono': 1.25, 'passage': 1.05, 'or': 1.0}
USAGE_MAX = 14         # un mot sert au plus 14 fois de départ ou d'arrivée dans les 6 000 versions
ECART = 0.04           # les 6 versions d'un niveau tiennent dans 4 % d'effort (10 % en dernier recours)


def marge(n):
    """Coups permis = objectif + marge ; les 4 premiers niveaux n'ont pas de limite (12 = « sans limite »)."""
    return 12 if n <= 4 else 6 if n <= 50 else 5 if n <= 150 else 4 if n <= 400 else 3


def objectif(n):
    return next(p for p, a, b in TRANCHES if a <= n <= b)


def regle(n):
    """Règle du niveau : '' (simple), 'or' (mot doré), 'verrou', 'passage', 'sans', 'chrono' et leurs combinaisons ;
    une nouvelle règle tous les 2 mondes ; le dernier niveau de chaque monde est un boss à mot imposé."""
    w, i = (n - 1) // PAR_MONDE, (n - 1) % PAR_MONDE
    if i == PAR_MONDE - 1:
        return 'passage+chrono' if w >= 9 else 'passage'
    if w == 0:
        return ''
    if w == 1:
        return 'or' if i % 5 == 2 and n >= 56 else ''
    if w == 2:
        return 'verrou' if i % 3 == 0 else 'or' if i % 5 == 2 else ''
    if w == 3:
        return 'verrou' if i % 2 == 0 else 'or' if i % 5 == 2 else ''
    if w == 4:
        return 'passage' if i % 4 == 0 else 'verrou' if i % 3 == 1 else 'or' if i % 5 == 2 else ''
    if w == 5:
        return ('passage', 'verrou', 'or', '', 'verrou', 'passage')[i % 6]
    if w == 6:
        return 'sans' if i % 3 == 0 else 'verrou' if i % 3 == 1 else 'or' if i % 5 == 2 else ''
    if w == 7:
        return ('sans', 'passage', 'verrou', 'or')[i % 4]
    if w == 8:
        return ('chrono', 'sans', 'verrou', 'passage', 'or')[i % 5]
    return ('', 'verrou', 'sans', 'passage', 'chrono', 'verrou+sans', 'or', 'chrono+verrou', 'chrono+sans', 'passage')[i % 10]


def base_regle(r):
    """Réserve de candidats d'une règle : le chrono et le mot doré ne changent pas le chemin."""
    parts = [x for x in r.split('+') if x not in ('chrono', 'or')]
    return '+'.join(parts)


def facteur(r):
    f = 1.0
    for x in r.split('+'):
        if x:
            f *= FACTEUR.get(x, 1.0)
    return f


def chrono_secs(par):
    return 30 + 12 * par


def mot_dore(g, a, b, interdits, pas_en_bout, bons=None):
    """Un mot courant sur un plus court chemin, mais pas sur tous : il faut le chercher (bonus facultatif)."""
    da, db = g.distances(a), g.distances(b)
    n = da.get(b)
    if n is None:
        return None
    total = g.chemins(a, b)
    if total < 2:
        return None
    best = None
    for w, x in da.items():
        if w in (a, b) or db.get(w, 99) != n - x or w in interdits or w in pas_en_bout or (bons is not None and w not in bons):
            continue
        through = g.chemins(a, w) * g.chemins(w, b)
        if through < total:
            frac = through / total
            if best is None or frac < best[0]:
                best = (frac, w)
    return best[1] if best else None


def choisir(C, courants, interdits, pas_en_bout, bons=None, graine=20261222):
    """Choisit les 1 000 niveaux : bandes d'effort qui montent sans se chevaucher, objectif qui ne baisse jamais."""
    rng = random.Random(graine)
    graphes = {L: Graphe(w for w in courants if len(w) == L) for L in (LMIN, 5, LMAX)}
    reserves = collections.defaultdict(list)   # (règle de base, objectif) -> candidats
    for c in C:
        reserves[(c['regle'], c['par'])].append(c)
    tri = {}

    def triee(cle, m):
        if (cle, m) not in tri:
            lst = [(effort(c['eff'][m]), i) for i, c in enumerate(reserves[cle])]
            tri[(cle, m)] = sorted((e, i) for e, i in lst if e)
        return tri[(cle, m)]

    def med(cle, m):
        t = triee(cle, m)
        return t[len(t) // 2][0]

    # effort visé : au milieu de chaque tranche, l'effort médian des parties de cet objectif ; entre deux tranches, le point de rencontre
    cible = {}
    for p, a, b in TRANCHES:
        lo = math.sqrt(med(('', max(2, p - 1)), marge(a)) * med(('', p), marge(a))) if p > 2 else 3.7
        hi = math.sqrt(med(('', p), marge(b)) * med(('', p + 1) if ('', p + 1) in reserves else ('', p), marge(b)))
        for n in range(a, b + 1):
            t = (n - a) / (b - a + 1)   # la fin de la tranche approche « hi » sans l'atteindre : c'est le début de la suivante
            cible[n] = math.exp(math.log(lo) + t * (math.log(hi) - math.log(lo)))
    # bandes : le niveau n prend ses 6 versions dans [B(n), B(n+1)[ ; deux bandes qui se suivent ne se chevauchent pas
    B = [0.0] + [cible[n] for n in range(1, NB_NIVEAUX + 1)]
    B.append(B[-1] * (B[-1] / B[-2]))
    usage = collections.Counter()
    paires = set()
    niveaux = []
    import bisect
    for n in range(1, NB_NIVEAUX + 1):
        par, m, r = objectif(n), marge(n), regle(n)
        if n == 1:   # VOIR → SOIN : l'exemple des règles, le même pour tous
            e = next((effort(c['eff'][m]) for c in reserves[('', 2)] if c['a'] == 'VOIR' and c['b'] == 'SOIN'), 3.7)
            niveaux.append(dict(n=1, par=2, marge=m, regle='', voulue='', versions=[dict(a='VOIR', b='SOIN', L=4, eff=e)], lo=e, hi=e))
            usage.update(['VOIR', 'SOIN']); paires.update({('VOIR', 'SOIN'), ('SOIN', 'VOIR')})
            B[2] = max(B[2], e * 1.001)
            continue
        lo, hi = B[n], B[n + 1]
        # si la règle voulue manque de parties dans la bande : une autre règle déjà connue du joueur
        connues = ['', 'or'] + (['verrou'] if n > 100 else []) + (['passage'] if n > 200 else []) + (['sans'] if n > 300 else []) \
            + (['chrono', 'verrou+sans', 'chrono+verrou', 'chrono+sans'] if n > 400 else [])
        essais = [r] + [x for x in connues if x != r]
        if n % PAR_MONDE == 0:   # boss : mot imposé si possible ; dans les premiers mondes, un mot imposé rend l'échelle trop facile
            essais = [r, 'passage', 'passage+chrono', ''] if n > 400 else [r, 'passage', '']
        choix = None
        for rr in essais:
            cle = (base_regle(rr), par)
            if cle not in reserves:
                continue
            f = facteur(rr)
            t = triee(cle, m)
            j = bisect.bisect_left(t, (lo / f, -1))
            dans = []
            while j < len(t) and t[j][0] * f < hi:
                dans.append(t[j])
                j += 1
            # dans la bande, d'abord les mots les moins revus : les mots « carrefours » restent disponibles pour la suite
            dans.sort(key=lambda x: (usage[reserves[cle][x[1]]['a']] + usage[reserves[cle][x[1]]['b']], rng.random()))
            pris, mots_niveau = [], set()
            for e, i in dans:
                if len(pris) == VERSIONS:
                    break
                c = reserves[cle][i]
                a, b = c['a'], c['b']
                if (a, b) in paires or usage[a] >= USAGE_MAX or usage[b] >= USAGE_MAX or a in mots_niveau or b in mots_niveau:
                    continue
                if 'passage' in rr and (c['w'] in interdits or c['w'] in pas_en_bout or usage[c['w']] >= USAGE_MAX):
                    continue
                if 'passage' in rr:
                    if 'verifie' not in c:
                        c['verifie'] = passage_ok(graphes[c['L']], a, c['w'], b, par)
                    if not c['verifie']:
                        continue
                v = dict(a=a, b=b, L=c['L'], eff=e * f)
                if 'verrou' in rr:
                    v['k'] = c['k']
                if 'passage' in rr:
                    v['w'] = c['w']
                if 'or' in rr.split('+'):
                    g = mot_dore(graphes[c['L']], a, b, interdits, pas_en_bout, bons)
                    if not g:
                        continue
                    v['or'] = g
                pris.append(v)
                mots_niveau.update([a, b])
            if len(pris) == VERSIONS:
                choix = (rr, pris)
                break
        if not choix:
            raise SystemExit(f'niveau {n} : pas assez de parties (objectif {par}, règle {r}, effort entre {lo:.2f} et {hi:.2f})')
        rr, pris = choix
        rng.shuffle(pris)
        for v in pris:
            usage.update([v['a'], v['b']])
            paires.update({(v['a'], v['b']), (v['b'], v['a'])})
        niveaux.append(dict(n=n, par=par, marge=m, regle=rr, voulue=r, versions=pris,
                            lo=min(v['eff'] for v in pris), hi=max(v['eff'] for v in pris), bande=(lo, hi)))
    return niveaux, usage, paires


# ---------------------------------------------------------------- étape 3 : défis du jour, Course, Duel
JOURS_DEPUIS = '2026-12-01'
NB_JOURS = 1500            # jusqu'en janvier 2031 ; le serveur en tire d'autres au-delà
JOURS_GARDES = 23          # jours 0 à 22 : déjà publiés dans l'ancien fichier, gardés tels quels
# objectif du défi selon le jour de la semaine (lundi = 0) : plus corsé en fin de semaine, sans limite de coups
OBJ_JOUR = {0: 4, 1: 4, 2: 5, 3: 5, 4: 5, 5: 6, 6: 6}


def anciens_jours():
    jours, dedans = [], False
    p = ROOT / 'src' / 'niveaux.txt'
    if not p.exists():
        return jours
    for line in p.read_text('utf-8').splitlines():
        if line.startswith('#JOURS'):
            dedans = True
            continue
        if dedans and line and not line.startswith('#'):
            a, b, par = line.split()
            jours.append((a, b, int(par)))
    return jours


def reserve_libre(C, regle, pars, paires, m=12):
    out = collections.defaultdict(list)
    for c in C:
        if c['regle'] == regle and c['par'] in pars and (c['a'], c['b']) not in paires:
            e = effort(c['eff'][m])
            if e:
                out[c['par']].append((e, c))
    for p in out:
        out[p].sort(key=lambda x: x[0])
    return out


def jours(C, paires, graine=20261222):
    import datetime
    rng = random.Random(graine + 1)
    anciens = anciens_jours()[:JOURS_GARDES]
    pris = set(paires)
    for a, b, _ in anciens:
        pris.update({(a, b), (b, a)})
    res = reserve_libre(C, '', set(OBJ_JOUR.values()), pris)
    usage = collections.Counter()
    out = [dict(a=a, b=b, par=p, eff=None) for a, b, p in anciens]
    t0 = datetime.date.fromisoformat(JOURS_DEPUIS)
    for i in range(len(out), NB_JOURS):
        jour = t0 + datetime.timedelta(days=i)
        par = OBJ_JOUR[jour.weekday()]
        lst = res[par]
        # autour de la médiane de l'objectif du jour (entre 30 % et 70 %), mots peu revus
        lo, hi = int(len(lst) * 0.3), int(len(lst) * 0.7)
        essais = list(range(lo, hi))
        rng.shuffle(essais)
        choix = None
        for j in sorted(essais[:4000], key=lambda j: usage[lst[j][1]['a']] + usage[lst[j][1]['b']]):
            e, c = lst[j]
            if (c['a'], c['b']) in pris or usage[c['a']] >= 4 or usage[c['b']] >= 4:
                continue
            choix = (e, c)
            break
        if not choix:
            raise SystemExit(f'défi {i} : plus de parties libres')
        e, c = choix
        pris.update({(c['a'], c['b']), (c['b'], c['a'])})
        usage.update([c['a'], c['b']])
        out.append(dict(a=c['a'], b=c['b'], par=par, eff=round(e, 2)))
    return out, pris


def reserve_courte(C, pars, combien, pris, graine, quantile=0.4, cap=2):
    """Parties rapides (Course, Duel) : les plus faciles de chaque objectif, jamais déjà prises ailleurs."""
    rng = random.Random(graine)
    res = reserve_libre(C, '', set(pars), pris)
    usage, out = collections.Counter(), []
    for par, n in zip(pars, combien):
        lst = res[par][: int(len(res[par]) * quantile)]
        rng.shuffle(lst)
        k = 0
        for e, c in lst:
            if k >= n:
                break
            if (c['a'], c['b']) in pris or usage[c['a']] >= cap or usage[c['b']] >= cap:
                continue
            pris.update({(c['a'], c['b']), (c['b'], c['a'])})
            usage.update([c['a'], c['b']])
            out.append(dict(a=c['a'], b=c['b'], par=par, eff=round(e, 2)))
            k += 1
    return out


# ---------------------------------------------------------------- étape 4 : fichiers
def regle_txt(r, par, boss):
    """Règle d'un niveau dans le fichier : « - » ou une liste « verrou,sans,chrono126,passage,or,boss »."""
    out = []
    for x in r.split('+'):
        if x == 'chrono':
            out.append(f'chrono{chrono_secs(par)}')
        elif x:
            out.append(x)
    if boss:
        out.append('boss')
    return ','.join(out) or '-'


def version_txt(v):
    s = f"{v['a']}-{v['b']}"
    if 'k' in v:
        s += f"/k{v['k']}"
    if v.get('w'):
        s += f"/v{v['w']}"
    if v.get('or'):
        s += f"/o{v['or']}"
    return s


def indices_difficulte(niv):
    """Difficulté affichée : de 1 à 1 000, sur une échelle logarithmique de l'effort ; elle monte à chaque niveau."""
    e1, e2 = math.log(niv[0]['hi']), math.log(niv[-1]['hi'])
    out, last = [], 0
    for x in niv:
        mid = math.log(math.sqrt(x['lo'] * x['hi']))
        d = max(last + 1, 1 + round(999 * (mid - e1) / (e2 - e1)))
        out.append(d)
        last = d
    return out


def ecrire(niv, J, course, duel, courants, mots_json, mots):
    data = ROOT / 'src' / 'data'
    data.mkdir(parents=True, exist_ok=True)
    diffs = indices_difficulte(niv)
    for w in range(NB_NIVEAUX // PAR_MONDE):
        lignes = ['#LILOWORD-NIVEAUX 2',
                  '# niveau objectif coups_permis(0 = sans limite) difficulté(1-1000) règle versions',
                  '# version : DEPART-ARRIVEE[/kN case verrouillée][/vMOT mot imposé][/oMOT mot doré]']
        for x in niv[w * PAR_MONDE:(w + 1) * PAR_MONDE]:
            n, par = x['n'], x['par']
            mx = 0 if x['marge'] >= 12 else par + x['marge']
            lignes.append(' '.join([str(n), str(par), str(mx), str(diffs[n - 1]), regle_txt(x['regle'], par, n % PAR_MONDE == 0)]
                                   + [version_txt(v) for v in x['versions']]))
        (data / f'niveaux-{w + 1:02d}.txt').write_text('\n'.join(lignes) + '\n', 'utf-8')
    (data / 'course.txt').write_text('#LILOWORD-COURSE 1\n# départ arrivée objectif (parties rapides, de la plus facile à la plus dure)\n'
                                     + '\n'.join(f"{c['a']} {c['b']} {c['par']}" for c in sorted(course, key=lambda c: (c['par'], c['eff']))) + '\n', 'utf-8')
    (data / 'duel.txt').write_text('#LILOWORD-DUEL 1\n# départ arrivée objectif (défis entre amis)\n'
                                   + '\n'.join(f"{c['a']} {c['b']} {c['par']}" for c in duel) + '\n', 'utf-8')
    (data / 'courants.txt').write_text('#LILOWORD-COURANTS 1\n' + '\n'.join(sorted(courants)) + '\n', 'utf-8')
    # accents : pour chercher la définition d'un mot (MEME → même, mémé)
    formes = collections.defaultdict(set)
    for w in json.load(open(mots_json, encoding='utf-8')):
        if any(ch in w for ch in "-' .0123456789"):
            continue
        n = norm(w)
        if n in mots and w.lower() != n.lower():
            formes[n].add(w.lower())
    (data / 'accents.txt').write_text('#LILOWORD-ACCENTS 1\n# MOT forme1 [forme2…] : orthographes avec accents\n'
                                      + '\n'.join(f"{k} {' '.join(sorted(v))}" for k, v in sorted(formes.items())) + '\n', 'utf-8')
    # défis du jour : secrets (base du serveur), jamais publiés
    CACHE.mkdir(parents=True, exist_ok=True)
    (CACHE / 'jours.tsv').write_text('\n'.join(f"{i}\t{j['a']}\t{j['b']}\t{j['par']}" for i, j in enumerate(J)) + '\n', 'utf-8')
    return diffs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mots_json')
    ap.add_argument('freq')
    ap.add_argument('--etape', default='tout', choices=['candidats', 'passages', 'choix', 'fichiers', 'tout'])
    a = ap.parse_args()
    mots, base, rank, courants, bouts, interdits = charger(a.mots_json, a.freq)
    pas = liste('pas-en-bout.txt')
    if a.etape in ('candidats', 'tout'):
        C = candidats(mots, rank, courants, bouts)
        C += candidats_passage(mots, rank, courants, bouts)
        pickle.dump(C, open(CACHE / 'candidats.pkl', 'wb'))
    if a.etape == 'passages':   # ajoute seulement les passages courts au cache existant
        C = [c for c in pickle.load(open(CACHE / 'candidats.pkl', 'rb')) if not c.get('exact')]
        C += candidats_passage(mots, rank, courants, bouts)
        pickle.dump(C, open(CACHE / 'candidats.pkl', 'wb'))
    if a.etape in ('choix', 'tout', 'passages'):
        C = pickle.load(open(CACHE / 'candidats.pkl', 'rb'))
        niv, usage, paires = choisir(C, courants, interdits, pas, set().union(*bouts.values()))
        J, pris = jours(C, paires)
        course = reserve_courte(C, (2, 3, 4), (400, 500, 300), pris, 7)
        duel = reserve_courte(C, (3, 4, 5, 6), (150, 200, 150, 100), pris, 8, quantile=0.6)
        pickle.dump((niv, usage, paires), open(CACHE / 'niveaux.pkl', 'wb'))
        pickle.dump((J, course, duel), open(CACHE / 'extras.pkl', 'wb'))
    if a.etape in ('fichiers', 'choix', 'tout', 'passages'):
        niv, usage, paires = pickle.load(open(CACHE / 'niveaux.pkl', 'rb'))
        J, course, duel = pickle.load(open(CACHE / 'extras.pkl', 'rb'))
        diffs = ecrire(niv, J, course, duel, courants, a.mots_json, mots)
        assert all(niv[i]['lo'] > niv[i - 1]['hi'] for i in range(1, len(niv))), 'bandes qui se chevauchent'
        assert all(niv[i]['par'] >= niv[i - 1]['par'] for i in range(1, len(niv))), 'objectif en baisse'
        assert all(diffs[i] > diffs[i - 1] for i in range(1, len(diffs)))
        print('niveaux', len(niv), '| défis', len(J), '| course', len(course), '| duel', len(duel), '| difficulté', diffs[0], '→', diffs[-1])



# ---------------------------------------------------------------- objectif exact d'une partie à mot imposé
def par_passage(g, a, W, b, lock=-1):
    """Plus court chemin a → W → b sans repasser par un mot (les deux moitiés ne partagent que W, et b n'est pas
    traversé avant W) : deux chemins disjoints depuis W, l'un vers a, l'autre vers b, de longueur totale minimale
    (flot de coût minimal, sommets dédoublés). None s'il n'y en a pas."""
    words = list(g.words | {a, b, W})
    idx = {w: i for i, w in enumerate(words)}
    n = 2 * len(words) + 1
    T = n - 1
    adj = [[] for _ in range(n)]

    def arc(u, v, cap, cost):
        adj[u].append([v, cap, cost, len(adj[v])])
        adj[v].append([u, 0, -cost, len(adj[u]) - 1])
    for w, i in idx.items():
        arc(2 * i, 2 * i + 1, 2 if w == W else 1, 0)
    for w, i in idx.items():
        for v in g.voisins(w, lock):
            if v in idx:
                arc(2 * i + 1, 2 * idx[v], 1, 1)
    arc(2 * idx[a] + 1, T, 1, 0)
    arc(2 * idx[b] + 1, T, 1, 0)
    S = 2 * idx[W]
    total, flow = 0, 0
    while flow < 2:
        dist = [None] * n
        prev = [None] * n
        dist[S] = 0
        inq = [False] * n
        q = collections.deque([S])
        while q:
            u = q.popleft()
            inq[u] = False
            for k, (v, cap, cost, _) in enumerate(adj[u]):
                if cap > 0 and (dist[v] is None or dist[u] + cost < dist[v]):
                    dist[v] = dist[u] + cost
                    prev[v] = (u, k)
                    if not inq[v]:
                        inq[v] = True
                        q.append(v)
        if dist[T] is None:
            return None
        v = T
        while v != S:
            u, k = prev[v]
            e = adj[u][k]
            e[1] -= 1
            adj[v][e[3]][1] += 1
            v = u
        total += dist[T]
        flow += 1
    return total


def passage_ok(g, a, W, b, par):
    """Vrai si l'objectif « par » (premier tronçon + second tronçon) est vraiment atteignable sans repasser par un mot."""
    d1 = g.distances(a, sans=b).get(W)
    d2 = g.distances(W).get(b)
    if d1 is None or d2 is None or d1 + d2 != par:
        return False
    # essai rapide : un plus court chemin pour une moitié, puis l'autre moitié sans ses mots (dans les deux sens)
    for premier in ('a', 'b'):
        if premier == 'a':
            p = chemin(g, a, W, interdits={b})
            if p and len(p) - 1 == d1:
                q = chemin(g, W, b, interdits=set(p[:-1]))
                if q and len(q) - 1 == d2:
                    return True
        else:
            q = chemin(g, W, b, interdits={a})   # la seconde moitié ne repasse pas par le départ
            if q and len(q) - 1 == d2:
                p = chemin(g, a, W, interdits=set(q[1:]))
                if p and len(p) - 1 == d1:
                    return True
    return par_passage(g, a, W, b) == par


def chemin(g, a, b, interdits=frozenset(), lock=-1):
    prev = {a: None}
    q = collections.deque([a])
    while q:
        w = q.popleft()
        if w == b:
            out = []
            while w is not None:
                out.append(w)
                w = prev[w]
            return out[::-1]
        for v in g.voisins(w, lock):
            if v not in prev and v not in interdits:
                prev[v] = w
                q.append(v)
    return None


def candidats_passage(mots, rank, courants, bouts, graine=20261223, cibles=700, par_max=7):
    """Parties à mot imposé d'objectif 4 à 7 (pour les boss des premiers mondes) ; objectif exact vérifié."""
    rng = random.Random(graine)
    fam = {w: familiarite(w, rank) for w in mots}
    out = []
    for L in (LMIN, 5, LMAX):
        ml = sorted(w for w in mots if len(w) == L)
        gc = Graphe(w for w in courants if len(w) == L)
        B = bouts[L]
        Bset = set(B)
        cib = B[:]
        rng.shuffle(cib)
        req1, meta1, req2 = [], [], {}
        for b in cib[:cibles]:
            db = gc.distances(b)
            Ws = [w for w, d in db.items() if w in Bset and w != b and 1 <= d <= 3]
            rng.shuffle(Ws)
            for W in Ws[:3]:
                dW = gc.distances(W, sans=b)
                starts = [a for a, d1 in dW.items() if a in Bset and a not in (W, b) and 2 <= db.get(a, 99)
                          and 4 <= d1 + db[W] <= par_max and d1 + db[W] > db[a]]
                rng.shuffle(starts)
                k = 0
                for a in starts:
                    if k >= 6:
                        break
                    par = dW[a] + db[W]
                    if not passage_ok(gc, a, W, b, par):
                        continue
                    M = min(64, par + 12)
                    req1.append((W, a, -1, b, False, dW[a], M, True))
                    meta1.append(dict(L=L, a=a, b=b, par=par, regle='passage', w=W, libre=db[a], M=M, exact=True))
                    req2[(b, W)] = max(req2.get((b, W), 0), M)
                    k += 1
        k2 = sorted(req2)
        r2 = lancer_effort(L, ml, fam, [(b, W, -1, None, False, 1, req2[(b, W)], True) for b, W in k2])
        cdf2 = {k: r[0] for k, r in zip(k2, r2)}
        r1 = lancer_effort(L, ml, fam, req1)
        for m, (S1, _) in zip(meta1, r1):
            S2 = cdf2[(m['b'], m['w'])]
            M = m.pop('M')
            m['eff'] = efforts_via(S1, S2[:M + 1] + [S2[-1]] * max(0, M + 1 - len(S2)), m['par'], M)
            out.append(m)
        print(L, 'passages courts', sum(1 for x in out if x['L'] == L), flush=True)
    return out


if __name__ == '__main__':
    main()
