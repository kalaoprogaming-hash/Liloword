# Liloword sur Google Play (appli Android qui affiche le site : Trusted Web Activity)

Prêt à servir, mais il faut d'abord **un nom de domaine** : Android vérifie le fichier `/.well-known/assetlinks.json`
à la racine du domaine, ce qu'une adresse `…github.io/Liloword/` ne permet pas.

1. Acheter le domaine (par exemple `liloword.com`), le relier à GitHub Pages (Settings → Pages → Custom domain),
   passer Pages en « GitHub Actions » (le site est alors à la racine), et mettre l'adresse dans `SITE` de `tools/build.mjs`.
2. Remplacer `liloword.example` par le domaine dans `twa-manifest.json` (et `com.groupekalao.liloword` si tu veux un autre nom de paquet).
3. Construire l'appli : `npm i -g @bubblewrap/cli`, puis dans ce dossier `bubblewrap build` (Java et le SDK Android sont installés
   au premier lancement). Garder `liloword.keystore` et son mot de passe en lieu sûr : sans eux, plus de mise à jour possible.
4. Dans la Play Console : créer l'appli, activer la signature par Google Play, envoyer `app-release-bundle.aab` en test fermé.
   Recopier l'empreinte SHA-256 de la clé de signature (Configuration → Intégrité de l'appli) dans `assetlinks.json`,
   puis le mettre dans `src/.well-known/assetlinks.json` : la construction le publie à la racine du site.
5. Compte personnel : 12 testeurs pendant 14 jours d'affilée avant la production. Un compte d'organisation n'y est pas soumis.
