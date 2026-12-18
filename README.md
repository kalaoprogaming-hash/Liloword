# Liloword

Jeu de mots en application web installable (PWA) : sur une grille de 9 × 9 lettres, on **échange deux lettres voisines** pour former un mot de **4 lettres ou plus**, en ligne (de gauche à droite) ou en colonne (de haut en bas). Les mots disparaissent, les lettres tombent, de nouvelles arrivent… et les combos s'enchaînent.

**Jouer : https://kalaoprogaming-hash.github.io/Liloword/**

## Règles

- Tous les mots français comptent (conjugaisons et pluriels compris), ainsi que les **prénoms**, les **noms de famille**, des pays et des villes. Les accents ne comptent pas.
- Un échange qui ne forme aucun mot est annulé et ne coûte rien.
- **Combo** : quand les lettres qui tombent forment un mot toutes seules ; chaque combo dévoile une lettre du **mot diamant**.
- Mot de 6 lettres : lettre **éclair** (vide sa ligne et sa colonne quand elle sert dans un mot). Mot de 7 lettres ou plus : **bombe** (vide les 8 cases autour).
- **Mot diamant** : le trouver rapporte 3 coups et des points ; une erreur coûte 1 coup.
- Cinq objectifs de niveau tournent : nombre de mots, score, mots longs, lettres d'or, mot diamant. 1 étoile pour l'objectif, 2 ou 3 selon le score (chaque coup restant vaut 50 points). La difficulté monte par paliers de cinq niveaux ; les niveaux sont illimités.
- Aucune partie n'est identique : la grille est tirée au hasard à chaque essai.

## Comptes, progression et classements

- Connexion **sans mot de passe** : Google, Facebook ou e-mail (code ou lien), puis un **pseudo** et un avatar.
- La progression (niveaux, étoiles, records) est enregistrée en ligne : on la retrouve en se connectant sur un autre téléphone.
- **Classements** général et par niveau. Pour chaque partie classée, le serveur donne une graine à usage unique, puis **rejoue toute la partie** avec le même moteur et le même dictionnaire pour vérifier le score.
- Sans compte ou hors connexion, on joue normalement ; la partie n'est simplement pas classée.

## Serveur (Supabase)

Projet Supabase « app » (partagé avec Kalword), dans un **schéma séparé** `liloword` que seule la fonction Edge peut lire (RLS activé, aucun accès par l'API publique) :

- `players` (pseudo unique, avatar), `saves` (progression), `seeds` (graines à usage unique), `scores` (meilleur score validé par niveau), `totals` (classement général), `dict` (copie vérifiée du dictionnaire).
- Fonction Edge `liloword` (`supabase/functions/liloword/`) : `me`, `pseudo`, `save`, `start`, `submit`, `top`, `delete`. Le jeton de connexion est vérifié auprès de Supabase Auth. La fonction télécharge le dictionnaire publié et vérifie son empreinte SHA-256 avant de l'utiliser.
- `supabase/schema.sql` : schéma de référence (déjà appliqué).

Les comptes sont ceux de Supabase Auth du projet « app » : un même compte sert à Kalword et à Liloword. « Supprimer mes données » efface tout ce qui concerne Liloword, et le compte lui-même s'il n'a jamais servi à Kalword.

### À régler dans Supabase pour la connexion

1. **Authentication → URL Configuration → Redirect URLs** : ajouter `https://kalaoprogaming-hash.github.io/Liloword/**`.
2. **E-mail** : le service d'e-mails par défaut n'écrit qu'aux membres de l'équipe Supabase. Pour tout le monde, brancher un service d'envoi (SMTP) dans Authentication → Emails. Pour que l'app installée sur iPhone puisse se connecter, ajouter le code `{{ .Token }}` dans les modèles « Magic Link » et « Confirm signup ».
3. **Google** : créer un identifiant OAuth « Application Web » dans Google Cloud, avec l'URI de redirection `https://kwocfntnpsambrdakjpi.supabase.co/auth/v1/callback`, puis coller l'ID et le secret dans Authentication → Providers → Google.
4. **Facebook** : créer une application sur Meta for Developers (produit « Facebook Login »), avec la même URI de redirection, puis coller l'ID et la clé secrète dans Authentication → Providers → Facebook.

## Organisation du dépôt

- `docs/` : le site publié par GitHub Pages (généré par `tools/build.py`, à ne pas modifier à la main).
- `src/` : l'application. `engine.js` est le moteur de jeu déterministe (même graine + mêmes coups = même partie), partagé avec le serveur ; `app.js` l'interface ; `mots.txt` le dictionnaire (136 674 mots de 4 à 9 lettres, sans accents).
- `supabase/` : la fonction Edge et le schéma.
- `data/` : ajouts au dictionnaire (noms camerounais, pays, villes) et mots diamant.
- `tools/` : construction, dictionnaire, icônes, calibrage des niveaux, tests.

## Développement

```sh
python3 tools/build.py                       # src/ → docs/, et copie du moteur dans la fonction serveur
node tools/engine.test.mjs                   # tests du moteur (règles, rejeu identique)
node tools/sim.mjs 24 30                     # calibrage : deux robots jouent les 30 premiers niveaux
pip install playwright && python3 -m playwright install chromium
python3 tools/test.py                        # test de bout en bout (serveur simulé qui rejoue les parties)
```

Le dictionnaire se reconstruit avec `tools/data.py` (voir l'en-tête du fichier). Après un changement du moteur ou du dictionnaire, redéployer la fonction Edge **en même temps** que le site, sinon les parties classées ne seraient plus validées.

## Crédits

Mots : « an-array-of-french-words » (MIT). Prénoms et noms : data.gouv.fr (Licence Ouverte), via @socialgouv/match-entities (Apache 2.0). Police Fredoka (SIL OFL 1.1). Connexion : @supabase/auth-js (MIT). Détails dans `src/LICENCES.txt`.
