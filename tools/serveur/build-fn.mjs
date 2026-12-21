// Construit la fonction Edge pour Node (postgres.js de npm à la place de deno.land, Deno simulé)
import * as esbuild from 'esbuild';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
await esbuild.build({
  entryPoints: [new URL('../../supabase/functions/liloword/index.ts', import.meta.url).pathname],
  bundle: true, format: 'esm', platform: 'node', outfile: new URL('./fn.mjs', import.meta.url).pathname, logLevel: 'warning',
  banner: { js: "globalThis.Deno = { env: { get: (k) => process.env[k] }, serve: (h) => { globalThis.__handler = h; } };" },
  plugins: [{ name: 'deno-pg', setup(b) { b.onResolve({ filter: /^https:\/\/deno\.land\/x\/postgresjs/ }, () => ({ path: 'postgres', external: true })); } }]
});
console.log('fonction construite');
