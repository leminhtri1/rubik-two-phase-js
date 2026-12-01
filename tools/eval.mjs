// Local evaluation: draws random scrambles the way the contest's generator does (16-18 face turns, no cancelling
// neighbours), runs main.ts on them in sets of 10, and scores each answer as the checker does.
// Usage: node tools/eval.mjs <sets> <seed> [extra env as KEY=VALUE ...]   (SOLVER_FILE picks another solver file, EVAL_DIR the work directory)
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sets = Number(process.argv[2] ?? 1);
let seed = Number(process.argv[3] ?? 1) >>> 0;
const extraEnv = Object.fromEntries(process.argv.slice(4).map((a) => a.split('=')));
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));

// cubie model (same conventions as the checker)
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const ident = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: Array(12).fill(0) });
function mul(a, b) {
  const r = ident();
  for (let i = 0; i < 8; i++) { r.cp[i] = a.cp[b.cp[i]]; r.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[i] = a.ep[b.ep[i]]; r.eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return r;
}
const turn = (c, m) => { for (let k = 0; k <= m % 3; k++) c = mul(c, BASIC[(m / 3) | 0]); return c; };
const N = 'URFDLB';
const fi = (f, n) => 9 * N.indexOf(f) + n - 1;
const CF = [[fi('U', 9), fi('R', 1), fi('F', 3)], [fi('U', 7), fi('F', 1), fi('L', 3)], [fi('U', 1), fi('L', 1), fi('B', 3)], [fi('U', 3), fi('B', 1), fi('R', 3)],
  [fi('D', 3), fi('F', 9), fi('R', 7)], [fi('D', 1), fi('L', 9), fi('F', 7)], [fi('D', 7), fi('B', 9), fi('L', 7)], [fi('D', 9), fi('R', 9), fi('B', 7)]];
const EF = [[fi('U', 6), fi('R', 2)], [fi('U', 8), fi('F', 2)], [fi('U', 4), fi('L', 2)], [fi('U', 2), fi('B', 2)], [fi('D', 6), fi('R', 8)], [fi('D', 2), fi('F', 8)],
  [fi('D', 4), fi('L', 8)], [fi('D', 8), fi('B', 8)], [fi('F', 6), fi('R', 4)], [fi('F', 4), fi('L', 6)], [fi('B', 6), fi('L', 4)], [fi('B', 4), fi('R', 6)]];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'], EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function facelets(c) {
  const out = Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = N[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CF[i][(n + c.co[i]) % 3]] = CC[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EF[i][(n + c.eo[i]) % 2]] = EC[c.ep[i]][n];
  return out.join('');
}
const solved = (c) => c.cp.every((v, i) => v === i) && c.co.every((v) => v === 0) && c.ep.every((v, i) => v === i) && c.eo.every((v) => v === 0);

let total = 0, count = 0, lenSum = 0, parGap = 0;
const hist = {};
for (let s = 0; s < sets; s++) {
  const dir = join(root, process.env.EVAL_DIR ?? 'tmp-eval');
  rmSync(dir, { recursive: true, force: true });
  const cubes = [];
  for (let k = 1; k <= 10; k++) {
    const L = rint(16, 18); const moves = []; let last = -1;
    while (moves.length < L) { const m = rint(0, 17), f = (m / 3) | 0; if (last !== -1 && (f === last || f === last - 3)) continue; moves.push(m); last = f; }
    let c = ident(); for (const m of moves) c = turn(c, m);
    const id = 'i' + String(k).padStart(3, '0');
    mkdirSync(join(dir, 'in', id), { recursive: true });
    writeFileSync(join(dir, 'in', id, 'cube.txt'), facelets(c) + '\n');
    cubes.push({ id, c, L, par: L - 2 });
  }
  const t0 = process.hrtime.bigint();
  execFileSync('node', ['--no-warnings', join(root, process.env.SOLVER_FILE ?? 'main.ts')], { env: { ...process.env, ...extraEnv, MAKEFUN_INPUT_DIR: join(dir, 'in'), MAKEFUN_OUTPUT_DIR: join(dir, 'out') }, stdio: ['ignore', 'ignore', 'inherit'] });
  const secs = Number(process.hrtime.bigint() - t0) / 1e9;
  let setScore = 0;
  for (const q of cubes) {
    const txt = readFileSync(join(dir, 'out', q.id, 'solution.txt'), 'utf8');
    const toks = txt.split(/\s+/).filter(Boolean);
    let c = q.c; for (const t of toks) c = turn(c, N.indexOf(t[0]) * 3 + (t.length === 1 ? 0 : t[1] === '2' ? 1 : 2));
    const pts = solved(c) ? 200 + 800 * Math.min(1, q.par / toks.length) ** 2 : 0;
    if (process.env.EVAL_LOG) console.error(`${q.id} L=${q.L} len=${toks.length} ${facelets(q.c)}`);
    setScore += pts; lenSum += toks.length; parGap += toks.length - q.L; count++;
    const key = `${toks.length - q.L}`; hist[key] = (hist[key] ?? 0) + 1;
  }
  total += setScore * 100;
  console.log(`set ${s}: score ${Math.round(setScore * 100)} time ${secs.toFixed(1)}s`);
}
console.log(`mean score ${Math.round(total / sets)}, mean len ${(lenSum / count).toFixed(2)}, mean len-L ${(parGap / count).toFixed(2)}, len-L histogram ${JSON.stringify(hist)}`);
