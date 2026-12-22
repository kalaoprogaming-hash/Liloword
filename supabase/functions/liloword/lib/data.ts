// Liloword · fichiers du jeu (dictionnaire, niveaux, Course, Duel, accents) : copiés dans la base, vérifiés par leur empreinte.
import * as LW from '../../_shared/engine.js';
import { FILES, DATA_URLS } from '../config.js';
import { sql, hex } from './core.ts';

async function digest(txt: string) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt))); }

/* lit plusieurs fichiers d'un coup : d'abord dans la base, sinon sur le site publié (et on garde la copie) */
async function pinned(names: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(), want = names.map(n => (FILES as Record<string, string>)[n]);
  const rows = await sql`select hash, body from liloword.dict where hash = any(${want})`;
  const byHash = new Map(rows.map((r: any) => [r.hash, r.body]));
  for (const n of names) {
    const h = (FILES as Record<string, string>)[n];
    let body = byHash.get(h) as string | undefined;
    if (!body) {
      for (const t of DATA_URLS) {
        const u = t.replace('{f}', n);
        try {
          const r = await fetch(u);
          if (!r.ok) continue;
          const txt = await r.text();
          if (await digest(txt) !== h) { console.error('fichier différent', u); continue; }
          await sql`insert into liloword.dict (hash, body) values (${h}, ${txt}) on conflict (hash) do nothing`;
          body = txt;
          break;
        } catch (e) { console.error(n, u, String(e)); }
      }
    }
    if (body) out.set(n, body);
  }
  return out;
}

export type Data = { dict: Set<string>; levels: any[]; course: any[]; duel: any[] };
let DATA: Data | null = null, loading: Promise<Data | null> | null = null;
const LEVEL_FILES = Object.keys(FILES).filter(f => /^niveaux-\d\d\.txt$/.test(f)).sort();

export function data(): Promise<Data | null> {
  if (DATA) return Promise.resolve(DATA);
  if (!loading) loading = (async () => {
    const f = await pinned(['mots.txt', 'course.txt', 'duel.txt', ...LEVEL_FILES]);
    if (f.size !== 3 + LEVEL_FILES.length) return null;
    DATA = {
      dict: LW.parseWords(f.get('mots.txt')!),
      levels: LW.parseLevels(LEVEL_FILES.map(n => f.get(n)!)),
      course: LW.parsePairs(f.get('course.txt')!),
      duel: LW.parsePairs(f.get('duel.txt')!)
    };
    return DATA;
  })().finally(() => { loading = null; });
  return loading;
}

let ACCENTS: Map<string, string[]> | null = null;
export async function accents(): Promise<Map<string, string[]>> {
  if (ACCENTS) return ACCENTS;
  const f = await pinned(['accents.txt']), m = new Map<string, string[]>();
  for (const line of (f.get('accents.txt') || '').split('\n')) {
    if (!line || line[0] === '#') continue;
    const p = line.trim().split(/\s+/);
    m.set(p[0], p.slice(1));
  }
  ACCENTS = m;
  return m;
}
