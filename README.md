# Liloword

Jeu de mots en application web installable (PWA), en **style Bonbons** : chaque lettre est un bonbon brillant (toujours la même couleur pour une même lettre), avec confettis à chaque victoire. L'interface est en cartes (« widgets »), avec des icônes au trait (Lucide), la police Plus Jakarta Sans et une barre d'onglets en bas (Accueil, Niveaux, bouton Jouer au centre, Classement, Compte) ; thème clair « ciel » et thème sombre vert profond (réglage Couleurs). On passe d'un mot à un autre en **changeant une seule lettre à la fois** : « Passe de VOIR à SOIN » → VOIR, SOIR, SOIN.

**Jouer : https://kalaoprogaming-hash.github.io/Liloword/** · présentation : `a-propos.html`

## Règles

- Touche la lettre à changer, tape la nouvelle lettre, puis **Valider**. Un seul changement par coup. Chaque étape doit être un mot du dictionnaire (mots français, conjugaisons et pluriels compris, prénoms et noms de famille ; les accents ne comptent pas), et on ne repasse pas par un mot déjà écrit. Toucher un mot de l'échelle montre sa définition (Wiktionnaire).
- **Objectif** : le plus court chemin en mots courants. **Étoiles** : objectif atteint = 3, jusqu'à 2 coups de plus = 2, au-delà = 1. Elles comptent l'échelle finale : annuler ne coûte pas d'étoile. Faire **mieux que l'objectif** (avec des mots rares) donne une **gemme**.
- **Coups permis** : chaque mot validé compte, même annulé ensuite. Pas de limite aux niveaux 1 à 4 ; ensuite l'objectif + 6 jusqu'au niveau 50, + 5 jusqu'au 150, + 4 jusqu'au 400, puis + 3. Tous joués : niveau raté.
- **Vies** : 5 au plus, une revient toutes les 20 minutes ; on en perd une en ratant un niveau ou en abandonnant un niveau commencé. Le défi du jour, le mode Zen, la Course et les duels n'en demandent pas.
- **1 000 niveaux, chacun plus difficile que le précédent** (20 mondes de 50 niveaux, mots de 4 à 6 lettres). La difficulté affichée va de 1 à 1 327 sans jamais redescendre, et l'objectif ne baisse jamais (2 coups au début, 11 à la fin). Elle est calculée pour chaque version : effort d'un joueur simulé qui choisit plutôt des mots connus et qui rapprochent du but (programmation dynamique exacte, `tools/gen/effort.c`).
- **Une règle nouvelle par monde**, présentée par une petite carte : **mot doré** (bonus, dès le monde 2), **case verrouillée** (monde 3), **mot de passage** imposé (monde 5, et les boss dès le niveau 150), **sans annulation** (monde 7), **chrono** (monde 9 : 30 s + 12 s par coup d'objectif), puis des combinaisons. Un **boss** tous les 50 niveaux, avec un grand coffre.
- **Versions** : à part le niveau 1, chaque niveau existe en 6 versions de même difficulté ; la graine du joueur, gardée par le serveur, choisit la sienne. Le serveur n'accepte que celle-là : donner ses réponses n'aide pas les autres. Voir la solution d'un niveau le fait passer à une autre version, hors classement.

## Modes

- **Défi du jour** : la même échelle pour tout le monde, donnée par le serveur le jour même (rien n'est écrit d'avance dans le site), nouvelle à minuit (temps universel). Classement : le moins de coups, puis le plus rapide (temps mesuré par le serveur). Un calendrier de 7 cadeaux récompense la série de jours.
- **Zen** : des échelles au hasard, sans vies ni coups permis.
- **Course** : 3 minutes pour enchaîner le plus d'échelles (10 points par étoile + 5 par coup d'objectif), classement du jour.
- **Duel** : un code de 6 caractères ou un lien ; la même échelle, le chemin le plus court gagne, puis le plus rapide.
- **Ligue de la semaine** : 8 ligues (Bronze à Diamant), groupes de 30 joueurs ; les 5 premiers montent, les 5 derniers descendent.

## Bonbons, bonus et cadeaux

- **Bonbons** (la monnaie) : étoiles d'un nouveau niveau, gemme (+5), mots rares (+1 ou +2), mot doré (+5), médailles de temps (bronze +1, argent +2, or +3), coffres, calendrier du défi, Zen (+1 par partie, 20 par jour).
- **Boutique** : indice 25, rallonge (+3 coups) 35, une vie 20, toutes les vies 60 ; thèmes Ardoise et Jardin 300, Nuit 400 (décoratifs, sans effet sur le jeu).
- **Indices** (15 au plus) et **rallonges** (9 au plus) : au-delà du plafond, un cadeau devient des bonbons, jamais perdu.
- **Coffres** tous les 10 niveaux (+1 indice ou +1 rallonge, +10 bonbons) ; grand coffre des boss (+2 indices, +1 rallonge, vies pleines, +40 bonbons et plus).
- **Combos** : nouveaux niveaux gagnés d'affilée en 3 étoiles, ou anciens améliorés jusqu'à 3 étoiles.
- **Médailles de temps** : or ≤ 5 + 6 × objectif secondes, argent ≤ 10 + 10 ×, bronze ≤ 20 + 16 ×. **24 badges**, statistiques dans le profil.
- **Liloword+** : vies illimitées, thème Or, sans publicité. Activé pour l'instant par l'administration (demande depuis le jeu) ; paiement Mobile Money à brancher.
- **Parrainage** : un ami invité qui atteint le niveau 10 fait gagner 100 bonbons et 2 indices à chacun. **Saisons** : Noël, Pâques, Ramadan, rentrée (cadeaux doublés le week-end).

## Comme une vraie appli

- **Aucun compte à créer** : au premier lancement, le jeu crée un **compte invité** (jeton secret sur le téléphone, rien d'autre). La progression part en ligne toute seule, après chaque partie et au retour du réseau ; hors connexion, tout se joue et attend dans une file.
- **Code de sauvegarde** (12 caractères, montré une fois) : il rend la progression sur un autre téléphone, qui garde ensuite son propre accès (10 appareils par compte au plus).
- Connexion **facultative** avec Google, Facebook ou un code par e-mail : l'invité devient ce compte ; un autre téléphone déjà joué y est fusionné.
- **Rappels** (notifications, avec accord) : défi du jour à l'heure choisie, série en danger, vies pleines.
- Réglages : son, vibrations, taille du texte, couleurs sombres, animations réduites. Tutoriel guidé (un doigt montre quoi toucher), puis chaque mécanique présentée au moment où elle arrive.
- Installable (Android, iPhone par « Sur l'écran d'accueil »), hors connexion, mises à jour automatiques jamais au milieu d'une partie. Le dictionnaire compact et les niveaux (un fichier par monde) se chargent après l'accueil ; la bibliothèque de connexion seulement si elle sert.

## Anti-triche (serveur)

- Chaque partie est **rejouée coup par coup** par la fonction serveur, avec le même moteur et les mêmes fichiers (vérifiés par empreinte) : coups, étoiles, gemme, règles (case verrouillée, mot imposé, sans annulation).
- Seule la **version du joueur** est acceptée ; les niveaux se gagnent **dans l'ordre** ; le **temps est mesuré par le serveur** depuis le départ qu'il a noté.
- Alertes : trop rapide, trop de niveaux d'un coup, profil statistique d'un robot (toujours optimal, jamais d'annulation, rythme régulier), Course impossible. À 3 alertes, le compte disparaît des classements (« en vérification ») ; l'administration peut le réintégrer.
- Limite de requêtes partagée (table Postgres), pseudos filtrés (accents, chiffres lus comme des lettres) et **signalés** par les joueurs (3 signalements : pseudo retiré). Classements réglables : tous, comptes connectés seulement, ou Google et Facebook seulement.
- Jetons de connexion vérifiés sur place avec les clés publiques de Supabase.

## Serveur (Supabase)

Projet « app » (partagé avec Kalword), schéma privé `liloword` (RLS activé, aucun accès par l'API publique) ; seule la fonction Edge `liloword` s'y connecte.

- Tables : `accounts` (graine, code de sauvegarde, parrainage, Liloword+), `tokens` (un jeton par appareil, empreinte seulement), `players` (pseudo), `saves`, `levels`, `reveals`, `starts`, `totals`, `days` (défis du jour, secrets), `daily`, `course`, `duels`, `duel_results`, `league`, `gifts`, `reports`, `messages`, `events` (statistiques d'usage), `errors`, `push_subs`, `flags`, `suspects`, `ratelimit`, `config`, `defs` (définitions en cache), `dict` (fichiers de mots et de niveaux).
- Migrations : `supabase/migrations/`. L'historique des migrations du projet est partagé avec Kalword : **ne pas utiliser `supabase db push`** ; appliquer un nouveau fichier à la main (éditeur SQL ou outil MCP).
- Fonction : `supabase/functions/liloword/` (`index.ts` et `lib/`), moteur partagé `supabase/functions/_shared/engine.js` (le même fichier que l'appli). `config.js` est généré par la construction (empreintes des fichiers).
- En ligne depuis le 22 décembre 2026 : la fonction (version 7) charge exactement le code du dépôt au commit `3bd0f37`. Pour une nouvelle version : le workflow `Fonction` (avec le secret `SUPABASE_ACCESS_TOKEN`) ou `supabase functions deploy liloword --no-verify-jwt`. Les données (mots, niveaux) sont relues par empreinte depuis le dépôt, puis gardées dans `liloword.dict`.
- Tâche programmée (pg_cron, toutes les 15 minutes) : rappels, puis ménage (statistiques 13 mois, erreurs 90 jours, messages et signalements 12 mois, départs 30 jours, invités sans niveau inactifs 400 jours). Les clés des notifications sont créées par la fonction et gardées dans `liloword.config`.
- Administration : `admin.html` (comptes **connectés** — e-mail, Google ou Facebook — dont `admin` vaut vrai dans `liloword.accounts` ; un jeton d'invité ou un code de sauvegarde ne suffit pas) : joueurs actifs, retour J1 et J7, niveaux les plus ratés, alertes, signalements, messages, erreurs, Liloword+ (montant et référence du reçu Mobile Money notés dans `liloword.payments`), cadeaux, export ; chaque action est notée dans `liloword.admin_log`.
- Sécurité (24 décembre 2026, les « 20 protections ») : schéma `liloword` fermé (RLS partout, aucun droit pour `anon` et `authenticated`) ; tout passe par la fonction, qui vérifie chaque jeton (Supabase : signature JWKS, audience, émetteur, pas de session anonyme ; invité : jeton de 256 bits gardé en SHA-256) ; codes de sauvegarde en HMAC avec un secret du serveur (`liloword.config`, clé `pepper`, jamais envoyé) ; « Déconnecter mes autres appareils » ; sauvegardes vérifiées avec les prix et plafonds du moteur partagé (`CAPS`, `PRICES`, `SKINS`, `cleanSave`) ; requêtes SQL toujours paramétrées ; corps limité à 200 Ko ; adresse du joueur prise chez Cloudflare ; rappels seulement vers les services de notification ; en-têtes HSTS, `nosniff`, pas de cadre ; appli sans `innerHTML`, CSP stricte, sans crochet de test (`node tools/build.mjs --test` construit la version de test dans `.test-site/`). Le workflow `Sécurité` lance `npm audit` et gitleaks (tout l'historique) à chaque envoi et chaque lundi. Limite connue : les bonbons se gagnent aussi hors connexion, donc le serveur vérifie leurs plafonds, pas leur montant exact ; avant de vendre des bonbons, il faudra un portefeuille tenu par le serveur.

## Ce qui reste à régler (comptes de l'éditeur)

1. **Pages** : Settings → Pages → Source « GitHub Actions » pour publier `dist/` à la racine après les tests (le workflow `Site` attend ce réglage ; d'ici là, `docs/` est publié par la branche `main`).
2. **Secrets du dépôt** : `SUPABASE_ACCESS_TOKEN` (déploiement de la fonction), `SUPABASE_DB_URL` (adresse « Session pooler ») et `BACKUP_PASSPHRASE` (sauvegarde quotidienne chiffrée).
3. **E-mail** : brancher un service d'envoi (SMTP) dans Supabase → Authentication → Emails, et mettre `{{ .Token }}` dans les modèles « Magic Link » et « Confirm signup ». Sans lui, les codes ne partent qu'aux membres de l'équipe Supabase.
4. **Google** puis **Facebook** : écran de consentement / application avec la page de confidentialité (`confidentialite.html`), la page de suppression (`suppression.html`), la redirection `https://kwocfntnpsambrdakjpi.supabase.co/auth/v1/callback` ; activer chaque fournisseur dans Supabase. Redirect URL Supabase : `https://kalaoprogaming-hash.github.io/Liloword/**`.
5. **Plan Pro** Supabase au lancement (pas de mise en pause, sauvegardes), ou au moins la sonde et la sauvegarde ci-dessus.
6. **Nom de domaine**, puis **Google Play** (dossier `twa/`), recherche de marque, avis d'un juriste (loi camerounaise n° 2024/017, hébergement en Irlande), compte AdSense pour la publicité récompensée (`ads` dans `tools/build.mjs`), agrégateur Mobile Money pour Liloword+.

## Organisation du dépôt

- `src/` : l'appli (`index.html`, `app.css`, `sw.js`, `js/` en modules), les pages (confidentialité, conditions, suppression, à propos, administration) et `data/` (mots, mots courants, niveaux par monde, Course, Duel, accents).
- `docs/` : le site construit (publié par la branche), généré par `node tools/build.mjs` ; ne pas modifier à la main.
- `supabase/` : migrations, fonction Edge, moteur partagé.
- `data/` : listes relues (mots interdits, mots à ne pas prendre en départ ou arrivée, pluriels acceptés, pseudos interdits) et ajouts au dictionnaire.
- `tools/` : construction, générateur de niveaux (`gen/`), dictionnaire, icônes et image de partage, tests ; `tools/serveur/` : Postgres local et vraie fonction pour les tests.
- `twa/` : appli Android pour Google Play (en attente du domaine).

## Développement

```sh
npm ci
node tools/build.mjs                    # src/ → docs/ (et dist/fonction/index.js) ; --racine : dist/ pour la publication par Actions
npx tsc -p tsconfig.json                # vérification des types (JavaScript commenté)
node tools/engine.test.mjs              # moteur, et les 5 995 versions des 1 000 niveaux
bash tools/serveur/pg-local.sh          # Postgres 16 local avec les migrations
node tools/serveur/build-fn.mjs && node tools/serveur/server-test.mjs     # la vraie fonction serveur
pip install playwright && python3 -m playwright install chromium
python3 tools/test.py                   # le jeu dans Chrome contre la vraie fonction (captures dans shots/)
```

Les niveaux se régénèrent avec `tools/gen/niveaux.py` (voir son en-tête) ; les défis du jour secrets sont écrits dans `tools/gen/cache/jours.tsv` (hors dépôt) puis chargés dans `liloword.days`. Après un changement des fichiers de données, redéployer la fonction **en même temps** que le site : elle vérifie l'empreinte des fichiers.

Tout envoi sur `main` lance les tests (GitHub Actions) ; la publication du site et le déploiement de la fonction ne se font que s'ils passent. Une sonde vérifie le serveur toutes les 30 minutes.

## Crédits

Mots : « an-array-of-french-words » (MIT). Prénoms et noms : data.gouv.fr (Licence Ouverte), via @socialgouv/match-entities (Apache 2.0). Mots courants : FrequencyWords d'Hermit Dave (CC BY-SA 4.0). Définitions : Wiktionnaire (CC BY-SA 4.0). Polices Fredoka et Plus Jakarta Sans (SIL OFL 1.1). Icônes : Lucide (ISC). Connexion : @supabase/auth-js (MIT). Détails dans `src/LICENCES.txt`.
