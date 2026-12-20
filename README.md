# Liloword

Jeu de mots en application web installable (PWA), en **style Bonbons** : chaque lettre est un bonbon brillant (toujours la même couleur pour une même lettre), sur un ciel bleu, avec confettis à chaque victoire. On passe d'un mot à un autre en **changeant une seule lettre à la fois** : « Passe de VOIR à SOIN » → VOIR, SOIR, SOIN.

**Jouer : https://kalaoprogaming-hash.github.io/Liloword/**

## Règles

- Touche la lettre à changer, tape la nouvelle lettre, puis **Valider**. Un seul changement par coup.
- Chaque étape doit être un mot du dictionnaire : mots français (conjugaisons et pluriels compris), **prénoms** et **noms de famille**. Les accents ne comptent pas. On ne repasse pas par un mot déjà écrit.
- Une **étoile** sur un bonbon : la lettre est déjà à sa place dans le mot à atteindre (les bulles vertes).
- **Objectif** : le plus court chemin en ne passant que par des mots courants. Avec des mots rares, on peut parfois faire mieux.
- Étoiles : objectif atteint = 3 ; jusqu'à 2 coups de plus = 2 ; au-delà = 1.
- **Indices** (ampoule) : une première touche montre la lettre à changer, une deuxième écrit la nouvelle lettre. 3 au départ, +1 à chaque niveau réussi pour la première fois en 3 étoiles, +1 par coffre ouvert (15 au plus).
- **1 000 niveaux** sur une **carte de 20 mondes** de 50 niveaux (Village Bonbon, Plage Sucrée… Royaume Étoile), de 4 à 6 lettres, de plus en plus longs (objectif de 2 à 9 coups). Le niveau 1 est VOIR → SOIN. Un **coffre tous les 10 niveaux** (+1 indice, une seule fois). La carte ne dessine que les mondes proches de l'écran, pour rester fluide.
- Les niveaux 1 à 300 et les défis du jour n'ont pas changé en passant à 1 000 niveaux : la progression des joueurs reste valable.
- **Défi du jour** : la même échelle pour tout le monde (nouvelle à minuit, temps universel). Classement : le moins de coups, puis le plus rapide (le temps est compté par le serveur depuis l'ouverture du défi).

## Comptes, progression et classements

- Connexion **sans mot de passe** : Google, Facebook ou e-mail (code), puis un **pseudo**.
- **Tout est automatique, comme une appli** : aucun bouton de sauvegarde. Sans compte, la progression est enregistrée sur le téléphone à chaque coup (deux copies dans le navigateur, et une demande de stockage durable après la première réussite) ; en navigation privée, le joueur est prévenu.
- Connecté, la progression part aussi en ligne toute seule : après chaque niveau et chaque défi, dès que l'appli passe en arrière-plan, et au retour du réseau. À chaque ouverture (ou retour dans l'appli), ce qui a été joué sur un autre appareil est récupéré. La progression faite avant de se connecter est envoyée (et revérifiée) ; sur un autre téléphone, elle revient avec le même compte.
- Mises à jour automatiques : la nouvelle version se charge d'elle-même, jamais au milieu d'une partie.
- Comportement d'appli : plein écran une fois installée, pas de sélection de texte ni de menu au long appui, raccourcis sur l'icône (« Défi du jour », « Niveaux »), captures d'écran dans la fenêtre d'installation d'Android, astuce unique pour l'installer sur iPhone.
- Pages publiques demandées par Google et Facebook : `docs/confidentialite.html` (confidentialité) et `docs/suppression.html` (suppression des données).
- Chaque échelle envoyée est **revérifiée par le serveur** avec le même moteur et les mêmes fichiers de mots et de niveaux (vérifiés par leur empreinte SHA-256).
- Classements : **étoiles** (total des niveaux) et **défi du jour**.

## Serveur (Supabase)

Projet Supabase « app » (partagé avec Kalword), dans un **schéma séparé** `liloword` que seule la fonction Edge peut lire (RLS activé, aucun accès par l'API publique) :

- `players` (pseudo unique), `saves` (indices, défis récents), `levels` (meilleure échelle par niveau), `totals` (classement des étoiles), `daily` (défi du jour : départ, coups, temps), `dict` (copies vérifiées de `mots.txt` et `niveaux.txt`).
- Fonction Edge `liloword` (`supabase/functions/liloword/`) : `me`, `pseudo`, `save`, `start`, `submit`, `batch`, `top`, `delete` (et `ping`, `data` pour les contrôles). Le jeton de connexion est vérifié auprès de Supabase Auth.
- `supabase/schema.sql` : schéma de référence (déjà appliqué).

Les comptes sont ceux de Supabase Auth du projet « app » : un même compte sert à Kalword et à Liloword. « Supprimer mes données » efface tout ce qui concerne Liloword, et le compte lui-même s'il n'a jamais servi à Kalword.

### À régler pour la mise en ligne

1. **GitHub Pages** (compte kalaoprogaming-hash) : Settings → Pages → Source « Deploy from a branch », branche `main`. Avec le dossier `/docs`, le jeu s'ouvre directement à l'adresse du site ; avec le dossier `/ (root)` (réglage actuel), le petit `index.html` de la racine renvoie vers `docs/`. Le fichier `.nojekyll` de la racine évite que GitHub transforme les fichiers.
2. **Supabase → Authentication → URL Configuration → Redirect URLs** : ajouter `https://kalaoprogaming-hash.github.io/Liloword/**`.
3. **E-mail** : le service d'e-mails par défaut n'écrit qu'aux membres de l'équipe Supabase. Pour tout le monde, brancher un service d'envoi (SMTP) dans Authentication → Emails, et ajouter le code `{{ .Token }}` dans les modèles « Magic Link » et « Confirm signup ».
4. **Google** (console.cloud.google.com) :
   - écran de consentement OAuth, type « Externe » : nom « Liloword », page d'accueil `https://kalaoprogaming-hash.github.io/Liloword/`, règles de confidentialité `https://kalaoprogaming-hash.github.io/Liloword/docs/confidentialite.html`, domaines autorisés `kalaoprogaming-hash.github.io` et `kwocfntnpsambrdakjpi.supabase.co`, champs d'accès par défaut (e-mail, profil), puis « Publier l'application ». Ne pas ajouter de logo : il déclencherait une vérification par Google ;
   - identifiant OAuth « Application Web » : origine JavaScript `https://kalaoprogaming-hash.github.io`, URI de redirection `https://kwocfntnpsambrdakjpi.supabase.co/auth/v1/callback` ;
   - dans Supabase → Authentication → Sign In / Providers → Google : activer, coller l'ID client et le code secret.
5. **Facebook** (developers.facebook.com) :
   - créer une application, cas d'usage « Authentifier et demander des données aux utilisateurs avec Facebook Login », autorisation `email` ;
   - Paramètres → Général : URL de la politique de confidentialité `https://kalaoprogaming-hash.github.io/Liloword/docs/confidentialite.html`, URL des instructions de suppression des données `https://kalaoprogaming-hash.github.io/Liloword/docs/suppression.html`, icône 1024 × 1024 `docs/icons/icon-1024.png`, catégorie « Jeux » ;
   - Facebook Login → Paramètres : URI de redirection OAuth valide `https://kwocfntnpsambrdakjpi.supabase.co/auth/v1/callback` ;
   - passer l'application en mode « En ligne » ;
   - dans Supabase → Authentication → Sign In / Providers → Facebook : activer, coller l'ID de l'application et la clé secrète.

Tant qu'un fournisseur n'est pas activé, le jeu le marque « bientôt » et propose l'e-mail au lieu d'ouvrir une page d'erreur.

## Organisation du dépôt

- `docs/` : le site publié par GitHub Pages (généré par `tools/build.py`, à ne pas modifier à la main).
- `src/` : l'application. `engine.js` est le moteur (règles, vérification d'une échelle, plus court chemin), partagé avec le serveur ; `app.js` l'interface ; `mots.txt` le dictionnaire (23 940 mots de 4 à 6 lettres, sans accents) ; `courants.txt` les mots courants (objectifs et indices) ; `niveaux.txt` les 1 000 niveaux et 400 défis du jour (`tools/levels.py --ajouter N` ajoute des niveaux sans toucher aux anciens).
- `supabase/` : la fonction Edge et le schéma.
- `data/` : ajouts au dictionnaire (noms camerounais, pays, villes).
- `tools/` : construction, dictionnaire, niveaux, icônes, tests.

## Développement

```sh
python3 tools/build.py                       # src/ → docs/, et copie du moteur dans la fonction serveur
node tools/engine.test.mjs                   # tests du moteur et de toutes les parties (objectif = plus court chemin)
pip install playwright && python3 -m playwright install chromium
python3 tools/test.py                        # test de bout en bout (serveur simulé qui revérifie les échelles)
```

Le dictionnaire se reconstruit avec `tools/data.py`, les niveaux avec `tools/levels.py` (voir l'en-tête des fichiers). Après un changement du moteur, du dictionnaire ou des niveaux, redéployer la fonction Edge **en même temps** que le site : elle vérifie l'empreinte des fichiers publiés.

## Crédits

Mots : « an-array-of-french-words » (MIT). Prénoms et noms : data.gouv.fr (Licence Ouverte), via @socialgouv/match-entities (Apache 2.0). Mots courants : FrequencyWords d'Hermit Dave (CC BY-SA 4.0). Polices Fredoka et Atkinson Hyperlegible (SIL OFL 1.1). Connexion : @supabase/auth-js (MIT). Détails dans `src/LICENCES.txt`.
