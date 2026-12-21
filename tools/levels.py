"""Construit les parties de Liloword : src/niveaux.txt (niveaux et défis du jour) et src/courants.txt (mots courants).

Une partie = un mot de départ et un mot d'arrivée de même longueur, tous deux courants.
L'objectif est le plus court chemin entre les deux en ne passant que par des mots courants ;
le joueur, lui, peut utiliser n'importe quel mot du dictionnaire (src/mots.txt), y compris prénoms et noms.

Sources (lues comme données, jamais exécutées) :
  - src/mots.txt (dictionnaire du jeu, construit par tools/data.py)
  - an-array-of-french-words 2.0.0 (MIT) : index.json, pour distinguer les noms communs des prénoms
  - FrequencyWords (Hermit Dave, contenu CC BY-SA 4.0) : fr_50k.txt, fréquence des mots

  python3 -I tools/levels.py MOTS.json fr_50k.txt [--stats]
"""
import argparse
import collections
import json
import pathlib
import random
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
LMIN, LMAX = 4, 6
JOURS_DEPUIS = '2026-12-01'
NB_JOURS = 400

# jamais proposés (ni en départ, ni en arrivée, ni en indice)
BLOQUES = set('''
PUTE PUTES PUTAIN MERDE MERDES CONNARD CONNE CONNES CONNERIE SALOPE SALOPES SALAUD BITE BITES CHATTE COUILLE COUILLES
NIQUE NIQUER ENCULE ENCULER BRANLE BRANLER ZIZI NAZI NAZIS VIOL VIOLS VIOLER VIOLEUR SUICIDE SEXE SEXES SEXY PORNO
DROGUE DROGUES COCAINE NEGRE NEGRES NEGRO PEDE PEDES GOUINE TAPETTE FION CHIER PISSE PISSER BAISE BAISER BAISES FOUTRE
FOUTU FOUTUE BORDEL BATARD BATARDE CUL CULS NICHON NICHONS SEINS TETON TETONS CADAVRE TUER TUEUR MEURTRE ARME ARMES
FUSIL BOMBE BOMBES SANG CANCER MOURIR MORTE MORTS HITLER SATAN DIABLE ALCOOL WHISKY VODKA BIERE PENIS VAGIN ANUS
CHIENNE GARCE GROSSE CREVE CREVER FDP NTM SHIT FUCK SUCER SUCE LECHE ORGIE STRIP NUDE NUES NUDITE ESCLAVE PRISON
'''.split())
# formes conjuguées ou mots peu parlants en départ/arrivée
PAS_EN_BOUT = set('''
SONT FONT VONT DOIT DOIS PEUT PEUX VEUT VEUX SAIS SAIT DITES FAITES ETES SOMMES AVEZ AVONS ALLEZ ALLONS SERA SERAI SERAS
SERONT AURA AURAI AURAS FERA FERAI FERAS IRAI IRAS IRONT AIENT AVAIT AVAIS ETAIT ETAIS ALORS AUSSI DONC MAIS VOILA
VOICI CELA CECI CELUI CELLE CEUX ELLES NOUS VOUS LEUR LEURS QUOI DONT AUTRE AVEC CHEZ DANS SANS SOUS VERS PARCE QUAND
COMME COMMENT POURQUOI JAMAIS TOUJOURS TOUT TOUTE TOUTES TOUS RIEN PERSONNE ENCORE DEJA BIEN TRES TROP PLUS MOINS
PEUT ASSEZ ENFIN ENTRE AVANT APRES DEPUIS PENDANT CONTRE PARMI SELON MALGRE QUELLE QUELLES QUELS LAQUELLE LEQUEL
OKAY YEAH HELLO SORRY THANK HEIN EUH OUAIS BAH HAHA HMMM OUAH MERCI SALUT BONJOUR BONSOIR ADIEU
SUIS VAIS FAIS FAUT VOIS SOIT SOIS AIME AIMES CROIS VIENS VIENT PENSE PARLE DONNE PLAIT AURAIT ARRIVE TROUVE LAISSE
ESPERE ECOUTE SEMBLE ESSAIE ESSAYE APPELE REGARDE APPELLE CONNAIS DEVRAIT CROYAIS PEUVENT REVIENS CHERCHE SUPPOSE
ENTENDU COMPRIS DESOLE DESOLEE PRIS VENU FINI DIRE VOIT CROIT DOIVE PUIS TANT TARD HIER LOIN AUCUN AUCUNE CHAQUE
PLUTOT AUTANT DESSUS DESSOUS DEHORS QUELQUE COMBIEN PRESQUE BIENTOT PARFOIS ENSUITE PARTOUT SURTOUT VRAIMENT
AINSI AUPRES AUTOUR AILLEURS DEDANS JADIS JUSQUE LORSQUE PUISQUE QUOIQUE TANDIS SINON SAUF HORS OUTRE VOILE
AIDE AIDES PARTI PERDU VENUE PRISE MISE DITE FAITE ETAIENT AVAIENT SERAIT SERAIS AURAIS FERAIT FERAIS VEUILLE
TIENS TIENT METS MONTE REVIENT DEVIENT PRENDS PRENEZ DONNEZ ALLEZ VENEZ PASSEZ ATTENDS ATTENDEZ DIRAIS DIRAIT
PETER CHIANT GAYS HOMO COKE DOPE VIOLEE VIOLE LECHER BANDER FESSEE TAREE TARE CONS MARK PALMER CARTER DORIS MARIA
LOUIS MARIE PARIS MARINA ROSA RENEE MOISE GEMMA HART SOUL TRIP DATA YARD PUNK TANK GANG HOME HALL MAIL DING SURF
BASKET POKER CASH BOUM POPE HERE HAIR TATE YENS MINUS SAKE COLT MIMI PAPI PAPY MORE AUREZ DIRAI VERRA VERRAI
DEVREZ MENERA PERDRA AIES AILLE FASSE SACHE DISE METTE PERDE RENDE SERVE MEURE PARTE AGIT SENT MENT FOUT MEURT
MEURS RECOIS RECOIT REVOIS REVOIT COUVRE DECOIS SUIT DORT CRAINT FURENT DEVINT PREDIT DECRIT SEDUIT DEFEND TAIT
HAIT PLAIS SERS BATS FUIS MENS REFAIS REND OSES DISANT VENANT CRIANT TENANT COURU PARU SUBI TENU VECU RECU SERVI
SENTI DORMI FAILLI MENTI CENSE CENSEE TUEE MENEE SUIVIE REMUE MATE DOUEE BASEE GAREE RATEE PLACEE RESTEE AIDEE
PAYEE FACHEE SAUVEE CACHEE CASSEE COUPEE FORCEE LEVEE JETEE MONTEE VIREE TIREE RANGEE POSEE DECUE RECUE SACREE
DONNEE PASSEE FERMEE RENDUE VENDUE TENDUE FICHUE PERDUE FINIE RAVIE RAVI SORTI JOUE JURE TIRE PRIE PARS SORS
ALLE ALLO FOUS PRETE GAGNE BOUGE MANGE PAYE LACHE SAUVE RATE PAIE JETE PETE LEVE MENE SAUTE BRULE GACHE COGNE
LOUE FUME GERE BLOQUE FILME RELIE RASE BUTE DEFIE DORE DECORE HANTE TESTE GOUTE DINE REVELE SALUE TRAINE RECULE
DECEDE REFAIT ETAIENT CRIS SACS RATS LITS BARS DONS RUES CLES MURS SURS DURS SECS VINS VOLS POTS PROS PUBS AIRS
ARTS FEES MERS NOMS MOTS BONS MECS LOIS JEUX HAUTS TAULE FRIC FLIC PIGE MARRER POTE GOSSE BOSSER BOSS COOL TRUC
MENU QUANT LORS DURANT DELA CERTES VOIRE TELLE AISE SOUS HERE TOPO GALA CINE TELE RADIO VIDEO DEPEND
BILL BOYS BUSH BOOM BANG LOVE MISS MAYA LORI JULES MARC TARA DONNA MOLLO REGLO GERBER PIPI NANA DEBILE MAFIA SURVIT
PARTIT RENDRA SUIVRA VENDRA DIRA PERD SERT FUIT BOIT HAIS TAIS DORS PLAINS LUIS TUES TUANT NOYE CHUT AMEN INDE MILE
FRITZ BAISEE CRISSE FUYEZ SAURA VIVRAI CROIRA PLAIRA TROUVA PLAISE PUISSE CRAINS REPARS DATANT BASANT BOUGRE
MINI LASER COCA BACON MOTEL LESTER NATALE PIPER CAPTE MATER VAUX TIRS SONS TELS VIES VUES LIES PRIMO SENTE SENSEE
SENTIE TORDUE PENDUE FONDEE CAUSEE SERREE GLACEE AIMEE LIEE BRULEE VOLEE GELE CREE CRIE COULE ROULE NOMME AMENE
RANGE TAPE VISE VIRE VERSE PESE CROISE DEFILE DEFAIT TRUQUE BATTU MORDU FONDU SOUMIS DETENU TIRANT MENANT LISANT
AIDANT SENSE CESSE PEINT DECIDE DIVISE CHANTE FONCE FICHU FUTE REVU PARIE MELE MELEE FOURRE BOURRE GENE GENANT
CACA CLOPE SLIP JUIVE ARABE DIANE JEAN YANG GREEN DRIVE CROSS FERRY DECIDA VIVRA IRAIT FINIT REMET CROIE REVOIE AGIS
MOQUE PENCHE CREANT ROSIE PIEGEE HANTEE GARDEE SATANE
'''.split())
PLURIEL_OK = {'BRAS', 'YEUX', 'TEMPS', 'CORPS', 'PRIX', 'VOIX', 'FOIS', 'PAYS', 'MOIS', 'BOIS', 'NOIX', 'CROIX', 'FILS',
              'POIS', 'RIZ', 'NEZ', 'PAIX', 'CHOIX', 'POIDS', 'COURS', 'DOS', 'REPAS', 'TAPIS', 'PALAIS', 'MARAIS', 'RADIS',
              'SOURIS', 'RELAIS', 'PROCES', 'SUCCES', 'ACCES', 'EXCES', 'PROGRES', 'BIAIS', 'AVIS', 'PARIS', 'DEVIS',
              'VERNIS', 'TAPIS', 'PRECIS', 'GRIS', 'GROS', 'GRAS', 'BAS', 'LAS', 'HAUTS', 'DOUX', 'ROUX', 'FAUX', 'HEUREUX',
              'JALOUX', 'CREUX', 'VIEUX', 'MIEUX', 'JEUX', 'FEUX', 'CHEVEUX', 'GENOUX', 'BIJOUX', 'CAILLOUX', 'CHOUX', 'POUX',
              'HIBOUX', 'JOUJOUX', 'CHEVAUX', 'CADEAUX', 'BATEAUX', 'GATEAUX', 'OISEAUX', 'CHATEAUX', 'BUREAUX', 'NIVEAUX',
              'ANIMAUX', 'JOURNAUX', 'METAUX', 'CANAUX', 'TRAVAUX', 'BIJOUX', 'LUNETTES', 'CISEAUX', 'VACANCES', 'FIANCAILLES'}


def norm(w):
    w = w.strip().lower().replace('œ', 'oe').replace('æ', 'ae')
    w = ''.join(c for c in unicodedata.normalize('NFD', w) if unicodedata.category(c) != 'Mn')
    return w.upper()


def read_dict():
    return set(l.strip() for l in (ROOT / 'src' / 'mots.txt').read_text('utf-8').splitlines() if l.strip() and not l.startswith('#'))


def conjugue(w, base):
    """Forme conjuguée probable (parlent, parlons, parlez, parlait…) : on ne la met pas en départ ni en arrivée."""
    for fin in ('AIENT', 'ERAIT', 'ERAIS', 'ERONT', 'ERONS', 'EREZ', 'IONS', 'IEZ', 'AIT', 'AIS', 'ENT', 'ONS', 'EZ', 'ONT'):
        if w.endswith(fin) and len(w) > len(fin) + 1:
            stem = w[:-len(fin)]
            if any(stem + e in base for e in ('ER', 'IR', 'RE', 'OIR', 'DRE', 'TRE')) or stem in base or stem + 'E' in base:
                return True
    return False


class Graphe:
    """Mots d'une longueur, reliés quand ils ne diffèrent que d'une lettre."""
    def __init__(self, words):
        self.words = set(words)
        self.buckets = collections.defaultdict(list)
        for w in self.words:
            for i in range(len(w)):
                self.buckets[w[:i] + '_' + w[i + 1:]].append(w)

    def voisins(self, w):
        out = []
        for i in range(len(w)):
            for v in self.buckets.get(w[:i] + '_' + w[i + 1:], ()):
                if v != w:
                    out.append(v)
        return out

    def distances(self, a):
        d = {a: 0}
        q = collections.deque([a])
        while q:
            w = q.popleft()
            for v in self.voisins(w):
                if v not in d:
                    d[v] = d[w] + 1
                    q.append(v)
        return d

    def chemins(self, a, b, cap=10**6):
        """Nombre de plus courts chemins de a à b (borné)."""
        da, db = self.distances(a), self.distances(b)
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
                count[w] = min(cap, sum(count.get(v, 0) for v in self.voisins(w) if da.get(v) == x - 1))
        return count.get(b, 0)


def plan(n):
    """Longueur et objectif du niveau n (1 à 300) : la difficulté monte doucement, avec des respirations."""
    k = n % 10
    if n <= 10:
        return 4, 2
    if n <= 30:
        return (5, 3) if n % 5 == 0 else (4, 3)
    if n <= 50:
        return (5, 3) if n % 4 == 0 else (4, 4)
    if n <= 100:
        return {0: (5, 4), 3: (5, 3), 5: (4, 5), 7: (5, 4), 9: (4, 5)}.get(k, (4, 4) if n <= 75 else (4, 5))
    if n <= 150:
        return {0: (6, 4), 2: (5, 4), 4: (5, 5), 6: (4, 6), 8: (5, 5)}.get(k, (4, 5) if n <= 125 else (5, 4))
    if n <= 200:
        return {0: (6, 5), 1: (4, 6), 3: (5, 5), 5: (6, 4), 7: (5, 6), 9: (4, 7)}.get(k, (5, 5) if n <= 175 else (6, 4))
    if n <= 250:
        return {0: (6, 6), 1: (5, 6), 3: (6, 5), 5: (4, 7), 7: (5, 7), 9: (4, 8)}.get(k, (6, 5) if n <= 225 else (5, 6))
    return {0: (6, 7), 1: (6, 6), 3: (5, 7), 5: (4, 8), 7: (6, 6), 9: (5, 8)}.get(k, (6, 5) if n <= 275 else (5, 7))


def plan_suite(n):
    """Niveaux 301 à 1000 : chaque monde de 50 niveaux monte en difficulté ; un niveau sur dix est plus facile."""
    w, i = (n - 1) // 50, (n - 1) % 50
    L = (4, 5, 6, 5, 4)[i % 5]
    base = min(9, 5 + (w - 6) // 3)          # monde 7 : 5 coups ; monde 20 : 9 coups
    par = base - 1 if i < 15 else base if i < 40 else base + 1
    if i % 10 == 9:
        par -= 2                              # respiration
    return L, max(3, min(9, par))


def plan_jour(i):
    """Défi du jour : même difficulté pour tous ; un peu plus corsé le week-end."""
    return [(4, 4), (5, 4), (4, 5), (5, 5), (6, 4), (5, 6), (6, 5)][i % 7]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mots_json')
    ap.add_argument('freq')
    ap.add_argument('--stats', action='store_true')
    ap.add_argument('--ajouter', type=int, default=0, help="garde src/niveaux.txt et ajoute des niveaux jusqu'à ce total")
    ap.add_argument('--variantes', type=int, default=0,
                    help="garde les niveaux et les défis, et donne à chaque niveau (sauf le 1) ce nombre de versions en tout : "
                         "même longueur, même objectif, mots différents ; chaque joueur reçoit la sienne")
    a = ap.parse_args()

    mots = read_dict()
    base = set()
    for w in json.load(open(a.mots_json, encoding='utf-8')):
        if any(ch in w for ch in "-' .0123456789"):
            continue
        n = norm(w)
        if n.isascii() and n.isalpha() and LMIN <= len(n) <= 9:
            base.add(n)
    rank = {}
    for i, line in enumerate(open(a.freq, encoding='utf-8')):
        parts = line.split()
        if len(parts) == 2:
            n = norm(parts[0])
            if n.isascii() and n.isalpha() and n not in rank:
                rank[n] = i

    courants = {w for w in rank if LMIN <= len(w) <= LMAX and w in base and w in mots and w not in BLOQUES}

    def bon_bout(w):
        if rank[w] >= {4: 9000, 5: 11000, 6: 16000}[len(w)] or w in PAS_EN_BOUT or conjugue(w, base):
            return False
        if w[-1] in 'SX' and w not in PLURIEL_OK and (w[:-1] in courants or w[:-1] in base):
            return False
        return True

    bouts = {L: sorted((w for w in courants if len(w) == L and bon_bout(w)), key=rank.get) for L in range(LMIN, LMAX + 1)}
    graphes = {L: Graphe(w for w in courants if len(w) == L) for L in range(LMIN, LMAX + 1)}

    if a.stats:
        for L in range(LMIN, LMAX + 1):
            g = graphes[L]
            b = [w for w in bouts[L]]
            hist = collections.Counter()
            for w in b[:300]:
                d = g.distances(w)
                for v in b[:600]:
                    if v in d and v != w:
                        hist[d[v]] += 1
            print(L, 'mots courants', len(g.words), 'bouts', len(b), 'distances', sorted(hist.items()))
            print('   ', ' '.join(b[:60]))
        return

    rng = random.Random(20261220)
    # distances entre tous les mots de départ/arrivée possibles, par longueur
    dist = {L: {w: graphes[L].distances(w) for w in bouts[L]} for L in bouts}
    paires = collections.defaultdict(list)
    for L in bouts:
        pos = {w: i for i, w in enumerate(bouts[L])}
        for w in bouts[L]:
            for v, d in dist[L][w].items():
                if v in pos and pos[v] > pos[w] and 2 <= d <= 9:
                    paires[(L, d)].append((max(pos[w], pos[v]), w, v))
    for k in paires:
        paires[k].sort()
    nb_chemins = {}

    def chemins(L, w, v):
        if (w, v) not in nb_chemins:
            g, da, db = graphes[L], dist[L][w], dist[L][v]
            n = da[v]
            layers = collections.defaultdict(list)
            for x, dx in da.items():
                if dx <= n and db.get(x, 99) == n - dx:
                    layers[dx].append(x)
            count = {w: 1}
            for k in range(1, n + 1):
                for x in layers[k]:
                    count[x] = min(10**6, sum(count.get(y, 0) for y in g.voisins(x) if da.get(y) == k - 1))
            nb_chemins[(w, v)] = count.get(v, 0)
        return nb_chemins[(w, v)]

    usage = collections.Counter()

    simples = collections.Counter()

    def tirer(L, par, interdites, plafonds=(1, 2, 3, 4), minimums=(3, 2), essais=300):
        cands = paires[(L, par)]
        for minimum in minimums:           # au moins 2 plus courts chemins si possible ; 1 seul en dernier recours
            for plafond in plafonds:          # d'abord des mots jamais vus en départ/arrivée, puis on accepte d'en revoir
                for fenetre in (150, 400, 1000, len(cands)):
                    libres = [c for c in cands[:fenetre] if usage[c[1]] < plafond and usage[c[2]] < plafond and (c[1], c[2]) not in interdites]
                    rng.shuffle(libres)
                    for _, w, v in libres[:essais]:
                        if chemins(L, w, v) >= minimum:
                            if minimum == 1:
                                simples[(L, par)] += 1
                            return (w, v) if rng.random() < 0.5 else (v, w)
        pris = sum(1 for c in cands if (c[1], c[2]) in interdites)
        pleins = sum(1 for c in cands if (c[1], c[2]) not in interdites and (usage[c[1]] >= plafonds[-1] or usage[c[2]] >= plafonds[-1]))
        raise SystemExit(f'aucune partie pour {L} lettres, objectif {par} : {len(cands)} paires, {pris} déjà prises, {pleins} avec un mot trop revu')

    variantes = {}
    if a.ajouter or a.variantes:
        anciens, jours, dans_jours = [], [], False
        for line in (ROOT / 'src' / 'niveaux.txt').read_text('utf-8').splitlines():
            if line.startswith('#JOURS'):
                dans_jours = True
                continue
            if not line or line.startswith('#'):
                continue
            p = line.split()
            if dans_jours:
                jours.append((p[0], p[1], int(p[2])))
            else:
                anciens.append((int(p[0]), p[1], p[2], int(p[3])))
                if a.ajouter and len(p) > 4:
                    variantes[int(p[0])] = [(p[i], p[i + 1]) for i in range(4, len(p) - 1, 2)]
        deja = set()
        for _, w, v, _ in anciens:
            usage.update([w, v]); deja.update({(w, v), (v, w)})
        for w, v, _ in jours:
            deja.update({(w, v), (v, w)})
        niveaux = list(anciens)
        for n in range(len(anciens) + 1, max(a.ajouter, len(anciens)) + 1):
            L, par = plan_suite(n)
            w, v = tirer(L, par, deja, plafonds=(2, 3, 4, 5, 6, 8))
            usage.update([w, v])
            deja.update({(w, v), (v, w)})
            niveaux.append((n, w, v, par))
        print('niveaux gardés', len(anciens), '| ajoutés', len(niveaux) - len(anciens), '| défis gardés', len(jours))
        if a.variantes:
            # mots devenus interdits en départ/arrivée : on remplace la paire, seulement là où personne n'a pu jouer
            # (niveaux après 300, défis à plus de 30 jours de l'origine)
            for i, (n, w, v, par) in enumerate(niveaux):
                if n > 300 and (w in PAS_EN_BOUT or v in PAS_EN_BOUT):
                    x, y = tirer(len(w), par, deja, plafonds=(2, 3, 4, 5, 6, 8))
                    usage.update([x, y]); deja.update({(x, y), (y, x)})
                    print('niveau', n, ':', w, v, '→', x, y)
                    niveaux[i] = (n, x, y, par)
            for i, (w, v, par) in enumerate(jours):
                if i > 30 and (w in PAS_EN_BOUT or v in PAS_EN_BOUT):
                    x, y = tirer(len(w), par, deja, plafonds=(2, 3, 4, 6))
                    usage.update([x, y]); deja.update({(x, y), (y, x)})
                    print('défi', i, ':', w, v, '→', x, y)
                    jours[i] = (x, y, par)
            # une version de plus pour chaque niveau, tour après tour : jamais une paire déjà vue (niveaux, versions, défis)
            variantes = {n: [] for n, *_ in niveaux}
            for k in range(1, a.variantes):
                for n, w0, v0, par in niveaux:
                    if n == 1:
                        continue                      # le niveau 1 (VOIR → SOIN) est le même pour tous : c'est l'exemple des règles
                    x, y = tirer(len(w0), par, deja, plafonds=(3, 4, 5, 6, 8, 10, 12, 16, 20), minimums=(2, 1), essais=None)
                    usage.update([x, y])
                    deja.update({(x, y), (y, x)})
                    variantes[n].append((x, y))
            print('versions par niveau', a.variantes, '| mot le plus revu en départ/arrivée :', max(usage.values()), 'fois',
                  '| mots revus plus de 8 fois :', sum(1 for c in usage.values() if c > 8), '| un seul plus court chemin :', dict(simples))
    else:
        niveaux = [(1, 'VOIR', 'SOIN', 2)]
        assert dist[4]['VOIR'].get('SOIN') == 2
        usage.update(['VOIR', 'SOIN'])
        for n in range(2, 301):
            L, par = plan(n)
            w, v = tirer(L, par, set())
            usage.update([w, v])
            niveaux.append((n, w, v, par))
        # défis du jour : jamais une paire déjà vue ; les mots peuvent revenir
        jours = []
        deja = {(w, v) for _, w, v, _ in niveaux} | {(v, w) for _, w, v, _ in niveaux}
        for i in range(NB_JOURS):
            L, par = plan_jour(i)
            w, v = tirer(L, par, deja, plafonds=(2, 3, 4, 6))
            usage.update([w, v])
            deja.update({(w, v), (v, w)})
            jours.append((w, v, par))
        print('mots revus en départ/arrivée :', sum(1 for c in usage.values() if c > 1), '| au plus', max(usage.values()), 'fois')


    lines = ['#LILOWORD-NIVEAUX 1', '# niveau départ arrivée objectif']
    lines[1] = '# niveau départ arrivée objectif [autres versions : départ arrivée ...]'
    lines += [' '.join([str(n), w, v, str(p)] + [x for c in variantes.get(n, []) for x in c]) for n, w, v, p in niveaux]
    lines += [f'#JOURS {JOURS_DEPUIS}', '# départ arrivée objectif (un par jour, en boucle)']
    lines += [f'{w} {v} {p}' for w, v, p in jours]
    (ROOT / 'src' / 'niveaux.txt').write_text('\n'.join(lines) + '\n', 'utf-8')
    (ROOT / 'src' / 'courants.txt').write_text('#LILOWORD-COURANTS 1\n' + '\n'.join(sorted(courants)) + '\n', 'utf-8')
    print('niveaux', len(niveaux), 'jours', len(jours), 'mots courants', len(courants))
    for n, w, v, p in niveaux[:12] + niveaux[95:100] + niveaux[-5:]:
        print(n, w, v, p)


if __name__ == '__main__':
    main()
