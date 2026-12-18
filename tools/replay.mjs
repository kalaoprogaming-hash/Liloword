// Rejoue une partie comme le serveur (même moteur, même dictionnaire) : echo '{"level":1,"seed":"…","log":[…]}' | node tools/replay.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const LW = require('../src/engine.js');
const dict = LW.parseDict(fs.readFileSync(new URL('../src/mots.txt', import.meta.url), 'utf8'));
const { level, seed, log } = JSON.parse(fs.readFileSync(0, 'utf8'));
const g = LW.replay(dict, level, seed, log);
console.log(JSON.stringify(g ? { ok: true, over: g.over, won: g.won, score: g.score, stars: g.stars, words: g.words.length } : { ok: false }));
