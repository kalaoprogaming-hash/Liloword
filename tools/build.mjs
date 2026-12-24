// Liloword · construction : site (appli + pages), fichiers de données, fonction serveur.
//   node tools/build.mjs            → docs/ (publié par GitHub Pages depuis la branche) + fonction serveur
//   node tools/build.mjs --racine   → dist/ (site à la racine, déployé par GitHub Actions ; redirige l'ancienne adresse /docs/)
// - l'appli (src/js) est assemblée par esbuild : un seul moteur (supabase/functions/_shared/engine.js) pour l'appli et le serveur ;
// - la connexion (auth-js) est un morceau à part, chargé seulement quand il sert ;
// - chaque fichier est versionné par son empreinte : l'appli installée se met à jour, et seul ce qui change est retéléchargé ;
// - la fonction serveur reçoit les empreintes des fichiers de données (elle les vérifie avant de s'en servir).
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, dirname } from 'node:path';
import * as esbuild from 'esbuild';
import * as LW from '../supabase/functions/_shared/engine.js';

const ROOT = new URL('..', import.meta.url).pathname;
const RACINE = process.argv.includes('--racine');
const TEST = process.argv.includes('--test');   // version de test (crochets LILOAPP), dans .test-site/ : jamais publiée
const OUT = join(ROOT, TEST ? '.test-site' : RACINE ? 'dist' : 'docs'), SRC = join(ROOT, 'src'), FN = join(ROOT, 'supabase/functions/liloword');
const REPO = 'kalaoprogaming-hash/Liloword';
const SITE = 'https://kalaoprogaming-hash.github.io/Liloword/';
const sha = b => createHash('sha256').update(b).digest('hex');
const read = p => readFileSync(p, 'utf-8');

// ---------- données ----------
const dataDir = join(SRC, 'data');
const dict = LW.parseWords(read(join(dataDir, 'mots.txt')));
const fc = LW.encodeFC(dict);
const dataFiles = readdirSync(dataDir).filter(f => f.endsWith('.txt')).sort();
const FILES = Object.fromEntries(dataFiles.map(f => [f, sha(readFileSync(join(dataDir, f)))]));
const levelFiles = dataFiles.filter(f => /^niveaux-\d\d\.txt$/.test(f));

// ---------- fonction serveur : empreintes, adresses de secours, pseudos interdits ----------
const fold = s => LW.foldPseudo(s);
const banned = new Set();
for (const f of ['data/mots-interdits.txt', 'data/pseudos-interdits.txt'])
  for (const l of read(join(ROOT, f)).split('\n')) if (l.trim() && !l.startsWith('#')) for (const w of l.trim().split(/\s+/)) banned.add(fold(w));
writeFileSync(join(FN, 'config.js'),
  '// Généré par tools/build.mjs : empreintes des fichiers du jeu, adresses où les trouver ({f} = nom du fichier), pseudos interdits.\n' +
  `export const FILES = ${JSON.stringify(FILES, null, 2)};\n` +
  `export const DATA_URLS = ${JSON.stringify([SITE + 'data/{f}', SITE + 'docs/data/{f}', `https://raw.githubusercontent.com/${REPO}/main/src/data/{f}`,
    `https://cdn.jsdelivr.net/gh/${REPO}@main/src/data/{f}`], null, 2)};\n` +
  `export const BANNED = ${JSON.stringify([...banned].filter(Boolean).sort())};\n`);
// paquet unique pour le déploiement (dist/fonction/index.js) : moteur et modules réunis, postgres.js chargé par Deno
await esbuild.build({
  entryPoints: [join(FN, 'index.ts')], bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', outfile: join(ROOT, 'dist/fonction/index.js'),
  logLevel: 'warning', legalComments: 'none',
  plugins: [{ name: 'url', setup(b) { b.onResolve({ filter: /^https:\/\// }, a => ({ path: a.path, external: true })); } }]
});

if (process.argv.includes('--fonction')) { console.log('fonction : config.js et dist/fonction/index.js'); process.exit(0); }

// ---------- site ----------
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const copyDirs = ['fonts', 'icons', 'screens', '.well-known'];   // .well-known : assetlinks.json de l'appli Android (voir twa/)
for (const d of copyDirs) if (existsSync(join(SRC, d))) cpSync(join(SRC, d), join(OUT, d), { recursive: true });
mkdirSync(join(OUT, 'data'), { recursive: true });
for (const f of dataFiles) cpSync(join(dataDir, f), join(OUT, 'data', f));
writeFileSync(join(OUT, 'data/mots.fc'), fc);
const assets = {};   // nom publié → empreinte courte (pour les « ?v= »)
const short = b => sha(b).slice(0, 10);
assets['data/mots.fc'] = short(fc);
for (const f of dataFiles) assets['data/' + f] = FILES[f].slice(0, 10);

// version : empreinte de toutes les sources publiées (code, styles, pages, données) et des outils qui les assemblent
const hv = createHash('sha256');
const walkSrc = d => { for (const f of readdirSync(d).sort()) { const p = join(d, f); if (statSync(p).isDirectory()) walkSrc(p); else hv.update(relative(ROOT, p)).update(readFileSync(p)); } };
walkSrc(SRC);
// seulement ce qui change le résultat : esbuild et la bibliothèque de connexion assemblée dans l'appli (pas les outils de test,
// pour qu'une mise à jour de Dependabot sur ceux-ci ne change pas le site publié)
const authVersion = JSON.parse(readFileSync(join(ROOT, 'node_modules/@supabase/auth-js/package.json'), 'utf8')).version;
hv.update(readFileSync(join(ROOT, 'supabase/functions/_shared/engine.js'))).update('esbuild ' + esbuild.version).update('auth-js ' + authVersion);
const V = hv.digest('hex').slice(0, 10);
// configuration publique de l'appli
const appConfig = {
  version: V,
  supabase: 'https://kwocfntnpsambrdakjpi.supabase.co', key: 'sb_publishable_TR4NXVv2c32gRfjRyfhGOQ_5FT6mc55',
  fn: 'https://kwocfntnpsambrdakjpi.supabase.co/functions/v1/liloword', site: SITE,
  levels: levelFiles.map(f => 'data/' + f + '?v=' + assets['data/' + f]),
  dict: 'data/mots.fc?v=' + assets['data/mots.fc'], common: 'data/courants.txt?v=' + assets['data/courants.txt'],
  course: 'data/course.txt?v=' + assets['data/course.txt'], duel: 'data/duel.txt?v=' + assets['data/duel.txt'],
  ads: null   // publicité récompensée : { client: 'ca-pub-…' } quand le compte AdSense sera validé
};
// appli : modules assemblés, connexion à part
const res = await esbuild.build({
  entryPoints: { app: join(SRC, 'js/main.js'), admin: join(SRC, 'js/admin.js') }, bundle: true, splitting: true, format: 'esm', target: 'es2020',
  outdir: join(OUT, 'js'), entryNames: '[name]-[hash]', chunkNames: 'part-[hash]', minify: true, sourcemap: false, metafile: true, logLevel: 'warning',
  define: { __CONFIG__: JSON.stringify(appConfig), __TEST__: TEST ? 'true' : 'false' }, legalComments: 'none'
});
const outs = Object.keys(res.metafile.outputs).map(p => relative(OUT, join(ROOT, p)).split('\\').join('/'));
const appJs = outs.find(p => /^js\/app-/.test(p)), adminJs = outs.find(p => /^js\/admin-/.test(p));
const parts = outs.filter(p => /^js\/part-/.test(p));
// feuilles de style
const css = read(join(SRC, 'app.css'));
writeFileSync(join(OUT, 'app.css'), css);
assets['app.css'] = short(css);
// publicité récompensée : la politique de sécurité des pages ne s'ouvre aux domaines de Google que si elle est configurée
const ADS_CSP = { script: ' https://pagead2.googlesyndication.com https://*.adtrafficquality.google', frame: ' https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://*.adtrafficquality.google',
  connect: ' https://pagead2.googlesyndication.com https://*.adtrafficquality.google', img: ' https://pagead2.googlesyndication.com https://*.googlesyndication.com' };
const withAds = t => !appConfig.ads ? t : t.replace(/script-src 'self'/, "script-src 'self'" + ADS_CSP.script)
  .replace(/connect-src 'self'/, "connect-src 'self'" + ADS_CSP.connect).replace(/img-src 'self' data:/, "img-src 'self' data:" + ADS_CSP.img)
  .replace(/frame-src 'none'/, "frame-src" + ADS_CSP.frame);
// pages
const pages = readdirSync(SRC).filter(f => f.endsWith('.html'));
for (const f of pages) {
  let t = withAds(read(join(SRC, f))).replaceAll('__V__', V).replaceAll('__APP__', appJs).replaceAll('__ADMIN__', adminJs).replaceAll('__CSS__', 'app.css?v=' + assets['app.css'])
    .replaceAll('__SITE__', SITE);
  if (/__[A-Z]+__/.test(t)) throw new Error('marque restante dans ' + f + ' : ' + t.match(/__[A-Z]+__/)[0]);
  writeFileSync(join(OUT, f), t);
}
cpSync(join(SRC, 'manifest.webmanifest'), join(OUT, 'manifest.webmanifest'));
JSON.parse(read(join(OUT, 'manifest.webmanifest')));
for (const f of ['LICENCES.txt', 'robots.txt']) if (existsSync(join(SRC, f))) cpSync(join(SRC, f), join(OUT, f));
// service worker : la liste exacte de ce qu'il faut garder hors connexion
const precache = ['./', 'index.html', 'app.css?v=' + assets['app.css'], appJs, ...parts, 'manifest.webmanifest',
  ...readdirSync(join(SRC, 'fonts')).filter(f => f.endsWith('.woff2')).map(f => 'fonts/' + f),
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png', 'icons/apple-touch-icon.png'];
const dataCache = [appConfig.dict, appConfig.common, ...appConfig.levels, appConfig.course, appConfig.duel];
writeFileSync(join(OUT, 'sw.js'), read(join(SRC, 'sw.js')).replace('__V__', V).replace('__PRECACHE__', JSON.stringify(precache)).replace('__DATA__', JSON.stringify(dataCache)));
writeFileSync(join(OUT, '.nojekyll'), '');
writeFileSync(join(OUT, '404.html'), '<!DOCTYPE html><meta charset="utf-8"><title>Liloword</title><meta http-equiv="refresh" content="0;url=' + SITE + '"><a href="' + SITE + '">Liloword</a>\n');
if (RACINE) {   // ancienne adresse …/Liloword/docs/ : page qui renvoie à la racine, et service worker qui se retire
  mkdirSync(join(OUT, 'docs'), { recursive: true });
  writeFileSync(join(OUT, 'docs/index.html'), '<!DOCTYPE html><meta charset="utf-8"><title>Liloword</title><meta http-equiv="refresh" content="0;url=../"><a href="../">Liloword a déménagé : touche ici.</a>\n');
  writeFileSync(join(OUT, 'docs/sw.js'), "self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', e => e.waitUntil((async () => {\n  await self.registration.unregister();\n  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('../');\n})()));\n");
}
// taille publiée
let total = 0;
const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else total += statSync(p).size; } };
walk(OUT);
console.log(`site ${relative(ROOT, OUT)}/ version ${V} · ${(total / 1024).toFixed(0)} Ko · appli ${appJs} · ${parts.length} morceau(x) · ${levelFiles.length} fichiers de niveaux`);
