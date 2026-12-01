// Rubik's cube solver: Kociemba's two-phase algorithm, searched past the first solution for shorter ones,
// on six views of each cube (three rotations about the URF-DBL diagonal, each also inverted), with pre-moves
// (as in Chen Shuang's min2phase) so that the phase-2 stretch of a solution may sit anywhere in it, not only at its end.
// Deterministic: every search stops on a node count, never on the clock.
// Usage: node main.ts   (reads /input/<id>/cube.txt, writes /output/<id>/solution.txt)
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Total node budget for the whole set, split across the cubes (work, not time, so both runs match).
const TOTAL_NODES = Number(process.env.SOLVER_NODES ?? 0) || 300_000_000;

// ---------------------------------------------------------------- cubie model
// Faces U R F D L B; move m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const ident = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
const clone = (c) => ({ cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() });
// a*b: apply a, then b (orientations mod 3 / mod 2; valid for face turns and rotations).
function mul(a, b) {
  const r = ident();
  for (let i = 0; i < 8; i++) { r.cp[i] = a.cp[b.cp[i]]; r.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[i] = a.ep[b.ep[i]]; r.eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return r;
}
function inv(a) {
  const r = ident();
  for (let i = 0; i < 8; i++) { r.cp[a.cp[i]] = i; }
  for (let i = 0; i < 8; i++) { r.co[i] = (3 - a.co[r.cp[i]]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[a.ep[i]] = i; }
  for (let i = 0; i < 12; i++) { r.eo[i] = a.eo[r.ep[i]]; }
  return r;
}
const MOVES = [];
const MOVE_EP = [];
for (let f = 0; f < 6; f++) { let c = BASIC[f]; for (let p = 0; p < 3; p++) { MOVES.push(c); c = mul(c, BASIC[f]); } }
for (const mv of MOVES) MOVE_EP.push(Int8Array.from(mv.ep));
const eq = (a, b) => a.cp.every((v, i) => v === b.cp[i]) && a.co.every((v, i) => v === b.co[i]) && a.ep.every((v, i) => v === b.ep[i]) && a.eo.every((v, i) => v === b.eo[i]);

const NAMES = 'URFDLB';
const moveName = (m) => NAMES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Facelet string -> cubie (Kociemba's order U R F D L B).
const fi = (face, n) => 9 * NAMES.indexOf(face) + n - 1;
const CF = [[fi('U', 9), fi('R', 1), fi('F', 3)], [fi('U', 7), fi('F', 1), fi('L', 3)], [fi('U', 1), fi('L', 1), fi('B', 3)], [fi('U', 3), fi('B', 1), fi('R', 3)],
  [fi('D', 3), fi('F', 9), fi('R', 7)], [fi('D', 1), fi('L', 9), fi('F', 7)], [fi('D', 7), fi('B', 9), fi('L', 7)], [fi('D', 9), fi('R', 9), fi('B', 7)]];
const EF = [[fi('U', 6), fi('R', 2)], [fi('U', 8), fi('F', 2)], [fi('U', 4), fi('L', 2)], [fi('U', 2), fi('B', 2)], [fi('D', 6), fi('R', 8)], [fi('D', 2), fi('F', 8)],
  [fi('D', 4), fi('L', 8)], [fi('D', 8), fi('B', 8)], [fi('F', 6), fi('R', 4)], [fi('F', 4), fi('L', 6)], [fi('B', 6), fi('L', 4)], [fi('B', 4), fi('R', 6)]];
const CC = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EC = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
function fromFacelets(s) {
  const c = ident();
  for (let i = 0; i < 8; i++) {
    let o = 0;
    while (o < 3 && s[CF[i][o]] !== 'U' && s[CF[i][o]] !== 'D') o++;
    if (o === 3) throw new Error('bad corner');
    const a = s[CF[i][o]], b = s[CF[i][(o + 1) % 3]], d = s[CF[i][(o + 2) % 3]];
    const j = CC.findIndex((x) => x[0] === a && x[1] === b && x[2] === d);
    if (j < 0) throw new Error('bad corner');
    c.cp[i] = j; c.co[i] = o;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EF[i][0]], b = s[EF[i][1]];
    let j = EC.findIndex((x) => x[0] === a && x[1] === b), o = 0;
    if (j < 0) { j = EC.findIndex((x) => x[0] === b && x[1] === a); o = 1; }
    if (j < 0) throw new Error('bad edge');
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------- coordinates
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_PERM8 = 40320, N_SP = 24, NM = 18;
const binom = [];
for (let n = 0; n <= 12; n++) { binom.push([]); for (let k = 0; k <= 12; k++) binom[n].push(k === 0 ? 1 : n === 0 ? 0 : binom[n - 1][k - 1] + (k <= n - 1 ? binom[n - 1][k] : 0)); }
const getTwist = (c) => { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; };
function setTwist(c, t) { let s = 0; for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; s += c.co[i]; t = (t / 3) | 0; } c.co[7] = (15 - s) % 3; }
const getFlip = (c) => { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + c.eo[i]; return t; };
function setFlip(c, t) { let s = 0; for (let i = 10; i >= 0; i--) { c.eo[i] = t & 1; s += c.eo[i]; t >>= 1; } c.eo[11] = s & 1; }
// Slice: which of the 12 positions hold the slice edges (8..11), combination rank.
function getSlice(c) { let r = 0, k = 0; for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) { k++; r += binom[i][k]; } return r; }
function setSlice(c, r) {
  // Place slice edges 8..11 at the positions encoded by r, other edges 0..7 elsewhere.
  const pos = []; let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) if (binom[i][k] <= r) { r -= binom[i][k]; pos.push(i); k--; }
  const isS = new Array(12).fill(false); for (const p of pos) isS[p] = true;
  let a = 0, b = 8; for (let i = 0; i < 12; i++) c.ep[i] = isS[i] ? b++ : a++;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permRank(p, n) { let r = 0; for (let i = 0; i < n; i++) { let s = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) s++; r += s * FACT[n - 1 - i]; } return r; }
function permUnrank(r, n) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  const p = [];
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const q = (r / f) | 0; r %= f; p.push(avail.splice(q, 1)[0]); }
  return p;
}
const getCP = (c) => permRank(c.cp, 8);
const getEP = (c) => permRank(c.ep.slice(0, 8), 8);
const getSP = (c) => permRank(c.ep.slice(8).map((x) => x - 8), 4);

// ---------------------------------------------------------------- move tables
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
const isP2 = new Uint8Array(18); for (const m of P2MOVES) isP2[m] = 1;
const twistMove = new Uint16Array(N_TWIST * NM), flipMove = new Uint16Array(N_FLIP * NM), sliceMove = new Uint16Array(N_SLICE * NM);
const cpMove = new Uint16Array(N_PERM8 * NM), epMove = new Uint16Array(N_PERM8 * NM), spMove = new Uint8Array(N_SP * NM);
function buildMoves() {
  const c = ident();
  for (let t = 0; t < N_TWIST; t++) { setTwist(c, t); for (let m = 0; m < NM; m++) twistMove[t * NM + m] = getTwist(mul(c, MOVES[m])); }
  for (let t = 0; t < N_FLIP; t++) { setFlip(c, t); for (let m = 0; m < NM; m++) flipMove[t * NM + m] = getFlip(mul(c, MOVES[m])); }
  const e = ident();
  for (let t = 0; t < N_SLICE; t++) { setSlice(e, t); for (let m = 0; m < NM; m++) sliceMove[t * NM + m] = getSlice(mul(e, MOVES[m])); }
  // corner perms: fast path with plain arrays
  for (let t = 0; t < N_PERM8; t++) {
    const p = permUnrank(t, 8);
    for (let m = 0; m < NM; m++) { const mc = MOVES[m].cp; const q = [0, 0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < 8; i++) q[i] = p[mc[i]]; cpMove[t * NM + m] = permRank(q, 8); }
  }
  for (let t = 0; t < N_PERM8; t++) {
    const p = permUnrank(t, 8).concat([8, 9, 10, 11]);
    for (const m of P2MOVES) { const me = MOVES[m].ep; const q = [0, 0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < 8; i++) q[i] = p[me[i]]; epMove[t * NM + m] = permRank(q, 8); }
  }
  for (let t = 0; t < N_SP; t++) {
    const p = [0, 1, 2, 3, 4, 5, 6, 7].concat(permUnrank(t, 4).map((x) => x + 8));
    for (const m of P2MOVES) { const me = MOVES[m].ep; const q = []; for (let i = 8; i < 12; i++) q.push(p[me[i]] - 8); spMove[t * NM + m] = permRank(q, 4); }
  }
}

// ---------------------------------------------------------------- pruning tables
function bfs(size, start, moves, next) {
  const d = new Int8Array(size).fill(-1);
  d[start] = 0; let filled = 1, depth = 0;
  while (filled < size) {
    let added = 0;
    for (let i = 0; i < size; i++) {
      if (d[i] !== depth) continue;
      for (const m of moves) { const j = next(i, m); if (d[j] < 0) { d[j] = depth + 1; added++; } }
    }
    if (added === 0) break;
    filled += added; depth++;
  }
  return d;
}
const ALL = [...Array(18).keys()];
let SOLVED_SLICE = 0;
let pTS, pFS, pCS, pES;
function buildPrune() {
  SOLVED_SLICE = getSlice(ident());
  pTS = bfs(N_TWIST * N_SLICE, SOLVED_SLICE, ALL, (i, m) => twistMove[((i / N_SLICE) | 0) * NM + m] * N_SLICE + sliceMove[(i % N_SLICE) * NM + m]);
  pFS = bfs(N_FLIP * N_SLICE, SOLVED_SLICE, ALL, (i, m) => flipMove[((i / N_SLICE) | 0) * NM + m] * N_SLICE + sliceMove[(i % N_SLICE) * NM + m]);
  pCS = bfs(N_PERM8 * N_SP, 0, P2MOVES, (i, m) => cpMove[((i / N_SP) | 0) * NM + m] * N_SP + spMove[(i % N_SP) * NM + m]);
  pES = bfs(N_PERM8 * N_SP, 0, P2MOVES, (i, m) => epMove[((i / N_SP) | 0) * NM + m] * N_SP + spMove[(i % N_SP) * NM + m]);
  cpDist = bfs(N_PERM8, 0, ALL, (i, m) => cpMove[i * NM + m]);
}

// ---------------------------------------------------------------- search
// canAfter[last*6+face]: face may follow face `last` (not the same face; opposite faces only in order U D, R L, F B).
const canAfter = new Uint8Array(7 * 6);
for (let l = 0; l < 7; l++) for (let f = 0; f < 6; f++) canAfter[l * 6 + f] = l === 6 ? 1 : (f !== l && f !== l + 3) ? 1 : 0;

let nodes = 0, nodeLimit = 0, aborted = false;
let preLen = 0; const preMv = new Int8Array(40);
const MINP1 = Number(process.env.SOLVER_MINP1 ?? 5), MAXPRE = Number(process.env.SOLVER_MAXPRE ?? 20), PRECOST = Number(process.env.SOLVER_PRECOST ?? 5);
let best = 99, bestMoves = null; // in view coordinates; converted by caller
const path1 = new Int8Array(32), path2 = new Int8Array(32);
let curView = null, viewStartEdges = null, viewCP = 0;

function phase2(cp, ep, sp, togo, last, d2) {
  if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
  for (let k = 0; k < 10; k++) {
    const m = P2MOVES[k], f = (m / 3) | 0;
    if (!canAfter[last * 6 + f]) continue;
    const c2 = cpMove[cp * NM + m], s2 = spMove[sp * NM + m], e2 = epMove[ep * NM + m];
    nodes++;
    if (pCS[c2 * N_SP + s2] >= togo || pES[e2 * N_SP + s2] >= togo) continue;
    path2[d2] = m;
    if (phase2(c2, e2, s2, togo - 1, f, d2 + 1)) return true;
  }
  return false;
}

// Called at a phase-1 leaf of depth d1: finish with phase 2 within best-1-d1 moves.
const epA = new Int8Array(12), epB = new Int8Array(12), e8buf = new Int8Array(8), spbuf = new Int8Array(4);
function rankN(p, n) { let r = 0; for (let i = 0; i < n; i++) { let s = 0; const v = p[i]; for (let j = i + 1; j < n; j++) if (p[j] < v) s++; r += s * FACT[n - 1 - i]; } return r; }
function leaf(d1, cp, last) {
  const maxLen = Math.min(best - 1 - d1 - preLen, 18);
  if (maxLen < 0) return;
  // edges: apply the phase-1 path to the view's starting edges
  let ep = epA, q = epB;
  for (let j = 0; j < 12; j++) ep[j] = viewStartEdges[j];
  for (let i = 0; i < d1; i++) { const me = MOVE_EP[path1[i]]; for (let j = 0; j < 12; j++) q[j] = ep[me[j]]; const t = ep; ep = q; q = t; }
  for (let j = 0; j < 8; j++) e8buf[j] = ep[j];
  for (let j = 0; j < 4; j++) spbuf[j] = ep[8 + j] - 8;
  const e8 = rankN(e8buf, 8), sp = rankN(spbuf, 4);
  const h = Math.max(pCS[cp * N_SP + sp], pES[e8 * N_SP + sp]);
  if (h > maxLen) return;
  for (let d2 = h; d2 <= maxLen; d2++) {
    if (phase2(cp, e8, sp, d2, last, 0)) {
      best = d1 + d2 + preLen;
      bestMoves = [...path1.slice(0, d1), ...path2.slice(0, d2), ...[...preMv.slice(0, preLen)].reverse()];
      curView.found = true;
      return;
    }
  }
}

let MAXH = 0; // no bound below this can prune: every lower-bound table's maximum
function phase1(tw, fl, sl, t1, f1, s1, t2, f2, s2, cp, togo, last, d) {
  if (togo === 0) {
    if (tw === 0 && fl === 0 && sl === SOLVED_SLICE) leaf(d, cp, last);
    return;
  }
  const tg = togo - 1;
  const rem = best - 2 - d - preLen; // moves left for a solution shorter than best, after this move
  const tight = rem < MAXH;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (!canAfter[last * 6 + f]) continue;
    if (togo === 1 && isP2[m]) continue; // the last phase-1 move must not be a phase-2 move
    const T = twistMove[tw * NM + m], F = flipMove[fl * NM + m], S = sliceMove[sl * NM + m];
    nodes++;
    if (pTS[T * N_SLICE + S] > tg || pFS[F * N_SLICE + S] > tg) continue;
    if (hBig(T, F, S) > tg) continue;
    const c2 = cpMove[cp * NM + m];
    const y = AX1[m], T1 = twistMove[t1 * NM + y], F1 = flipMove[f1 * NM + y], S1 = sliceMove[s1 * NM + y];
    const z = AX2[m], T2 = twistMove[t2 * NM + z], F2 = flipMove[f2 * NM + z], S2 = sliceMove[s2 * NM + z];
    if (tight) {
      if (cpDist[c2] > rem) continue;
      if (pTS[T1 * N_SLICE + S1] > rem || pFS[F1 * N_SLICE + S1] > rem || pTS[T2 * N_SLICE + S2] > rem || pFS[F2 * N_SLICE + S2] > rem) continue;
      if (hBig(T1, F1, S1) > rem || hBig(T2, F2, S2) > rem) continue;
    }
    path1[d] = m;
    phase1(T, F, S, T1, F1, S1, T2, F2, S2, c2, tg, f, d + 1);
    if (nodes > nodeLimit) { aborted = true; return; }
  }
}

// ---------------------------------------------------------------- views (symmetry + inverse)
// Rotation by 120 degrees about the URF-DBL axis.
const S3 = { cp: [0, 4, 5, 1, 3, 7, 6, 2], co: [1, 2, 1, 2, 2, 1, 2, 1], ep: [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2], eo: [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1] };
// Each view: cube' = R^-1 * C * R (C possibly inverted); moveMap maps a move of the view back to the original.
function conjMoveMap(R) {
  const Ri = inv(R);
  const map = new Array(18);
  for (let m = 0; m < 18; m++) {
    const x = mul(mul(Ri, MOVES[m]), R); // view move m corresponds to original move x... find it
    const j = MOVES.findIndex((y) => eq(y, x));
    if (j < 0) throw new Error('symmetry mismatch');
    map[m] = j;
  }
  return map;
}

// Phase 1 on q*C for pre-move sequences q (solution p1 p2 q): the G1 stretch may sit inside the solution, not only at its end.
const S3i = inv(S3), S3b = mul(S3, S3), S3bi = inv(S3b);
// Pre-move cubes in flat buffers: slot (k, axis) holds axis's view of q*C after k pre-moves, as
// cp[0..7] co[8..15] ep[16..27] eo[28..39]; PC holds its twist, flip and slice.
const PB = new Int8Array(42 * 3 * 40), PC = new Int32Array(42 * 3 * 3), MV = new Int8Array(18 * 40);
for (let m = 0; m < 18; m++) { const x = MOVES[m]; for (let i = 0; i < 8; i++) { MV[m * 40 + i] = x.cp[i]; MV[m * 40 + 8 + i] = x.co[i]; } for (let i = 0; i < 12; i++) { MV[m * 40 + 16 + i] = x.ep[i]; MV[m * 40 + 28 + i] = x.eo[i]; } }
const BN = new Int32Array(12 * 5); for (let i = 0; i < 12; i++) for (let k = 0; k <= 4; k++) BN[i * 5 + k] = binom[i][k];
function putCube(slot, c) {
  const o = slot * 40;
  for (let i = 0; i < 8; i++) { PB[o + i] = c.cp[i]; PB[o + 8 + i] = c.co[i]; }
  for (let i = 0; i < 12; i++) { PB[o + 16 + i] = c.ep[i]; PB[o + 28 + i] = c.eo[i]; }
  PC[slot * 3] = getTwist(c); PC[slot * 3 + 1] = getFlip(c); PC[slot * 3 + 2] = getSlice(c);
}
// slot dst = move m times slot src, with its coordinates
function mulLeft(m, src, dst) {
  const s = src * 40, t = dst * 40, a = m * 40;
  let tw = 0;
  for (let i = 0; i < 8; i++) { const c = PB[s + i]; PB[t + i] = MV[a + c]; let o = MV[a + 8 + c] + PB[s + 8 + i]; if (o >= 3) o -= 3; PB[t + 8 + i] = o; if (i < 7) tw = tw * 3 + o; }
  let fl = 0, sl = 0, kk = 0;
  for (let i = 0; i < 12; i++) { const e = PB[s + 16 + i], e2 = MV[a + 16 + e]; PB[t + 16 + i] = e2; const o = MV[a + 28 + e] ^ PB[s + 28 + i]; PB[t + 28 + i] = o; if (i < 11) fl = fl * 2 + o; if (e2 >= 8) { kk++; sl += BN[i * 5 + kk]; } }
  PC[dst * 3] = tw; PC[dst * 3 + 1] = fl; PC[dst * 3 + 2] = sl;
}
const pcp = new Int8Array(8);
function preRec(k, lastM, L1) {
  const depth1 = L1 - k, s0 = k * 3, b0 = s0 * 3;
  const tw = PC[b0], fl = PC[b0 + 1], sl = PC[b0 + 2];
  const t1 = PC[b0 + 3], f1 = PC[b0 + 4], s1 = PC[b0 + 5], t2 = PC[b0 + 6], f2 = PC[b0 + 7], s2 = PC[b0 + 8];
  if (k > 0 && (hBig(t1, f1, s1) > best - 1 - k || hBig(t2, f2, s2) > best - 1 - k)) return;
  if (k === 0 || !isP2[lastM]) {
    preLen = k; viewStartEdges = PB.subarray(s0 * 40 + 16, s0 * 40 + 28);
    for (let i = 0; i < 8; i++) pcp[i] = PB[s0 * 40 + i];
    const cp = rankN(pcp, 8);
    if (depth1 === 0) { if (tw === 0 && fl === 0 && sl === SOLVED_SLICE) leaf(0, cp, 6); }
    else phase1(tw, fl, sl, t1, f1, s1, t2, f2, s2, cp, depth1, 6, 0);
    if (aborted) return;
  }
  if (k >= MAXPRE || depth1 - 1 < MINP1) return;
  const lastOnly = k + 1 >= MAXPRE || depth1 - 2 < MINP1;
  const n0 = s0 + 3, lim = depth1 - 1;
  for (let m = 0; m < 18; m++) {
    if (lastM >= 0 && !canAfter[((m / 3) | 0) * 6 + ((lastM / 3) | 0)]) continue;
    if (lastOnly && isP2[m]) continue;
    nodes += PRECOST;
    mulLeft(m, s0, n0);
    const T = PC[n0 * 3], F = PC[n0 * 3 + 1], S = PC[n0 * 3 + 2];
    if (pTS[T * N_SLICE + S] > lim || pFS[F * N_SLICE + S] > lim || hBig(T, F, S) > lim) continue;
    mulLeft(AX1[m], s0 + 1, n0 + 1); mulLeft(AX2[m], s0 + 2, n0 + 2);
    preMv[k] = m;
    preRec(k + 1, m, L1);
    if (aborted || nodes > nodeLimit) { aborted = true; return; }
  }
}

function solveCube(c0, budget) {
  // Build views
  const views = [];
  let R = ident();
  const rots = [];
  for (let k = 0; k < 3; k++) { rots.push(R); R = mul(R, S3); }
  for (const inverse of [false, true]) {
    for (const Rk of rots) {
      const base = inverse ? inv(c0) : c0;
      // view cube: Rk * base * Rk^-1 ; a solution s of view satisfies Rk*base*Rk^-1*s = I => base * (Rk^-1 s Rk) = I
      const v = mul(mul(Rk, base), inv(Rk));
      const map = new Array(18);
      for (let m = 0; m < 18; m++) {
        const x = mul(mul(inv(Rk), MOVES[m]), Rk);
        const j = MOVES.findIndex((y) => eq(y, x));
        if (j < 0) throw new Error('symmetry mismatch');
        map[m] = j;
      }
      views.push({ cube: v, map, inverse, found: false });
    }
  }
  best = 99; bestMoves = null; let bestView = null;
  nodes = 0; nodeLimit = budget; aborted = false;
  const result = () => {
    const v = bestView; let ms = bestMoves.map((m) => v.map[m]);
    if (v.inverse) ms = ms.reverse().map((m) => ((m / 3) | 0) * 3 + (2 - (m % 3)));
    return ms;
  };
  let answer = null;
  for (let d1 = 0; d1 < best && !aborted; d1++) {
    for (const v of views) {
      curView = v; v.found = false;
      { const q = v.cube, tw = getTwist(q), fl = getFlip(q), sl = getSlice(q);
        if (Math.max(pTS[tw * N_SLICE + sl], pFS[fl * N_SLICE + sl], hBig(tw, fl, sl)) <= d1) { putCube(0, q); putCube(1, mul(mul(S3, q), S3i)); putCube(2, mul(mul(S3b, q), S3bi)); preRec(0, -1, d1); } }
      if (v.found && process.env.SOLVER_VERBOSE) process.stderr.write(`  found ${best} at ${nodes} d1=${d1} pre=${preLen}
`);
      if (v.found) { bestView = v; answer = result(); }
      if (aborted) break;
    }
  }
  return { moves: answer, nodes, optimalProven: !aborted };
}

// ---------------------------------------------------------------- the other two axes
// AX[k][m]: the move of the k-th rotated view that move m of the cube becomes (R_k m R_k^-1).
const AX = [];
{
  let R = ident();
  for (let k = 0; k < 3; k++) {
    const Ri = inv(R); const map = new Uint8Array(18);
    for (let m = 0; m < 18; m++) { const x = mul(mul(R, MOVES[m]), Ri); const j = MOVES.findIndex((y) => eq(y, x)); if (j < 0) throw new Error('axis'); map[m] = j; }
    AX.push(map); R = mul(R, S3);
  }
}
const AX1 = AX[1], AX2 = AX[2];
let cpDist;

// ---------------------------------------------------------------- the full phase-1 table
// Phase-1 distance of (flip, slice, twist), with (flip, slice) reduced by the 16 symmetries that keep the U-D axis:
// exact up to BIGD, BIGD+1 for every state further away.
const N_FS = N_SLICE * N_FLIP;
const BIGD = Number(process.env.SOLVER_BIGD ?? 8);
let fsClass, twConj, big, nClasses = 0;
// Facelet geometry: sticker centres (x, y, z), each coordinate in {-2, 0, 2}, the face's own axis at +-3.
function stickerPos(face, r, c) {
  switch (face) {
    case 0: return [2 * (c - 1), 3, 2 * (r - 1)];
    case 1: return [3, 2 * (1 - r), 2 * (1 - c)];
    case 2: return [2 * (c - 1), 2 * (1 - r), 3];
    case 3: return [2 * (c - 1), -3, 2 * (1 - r)];
    case 4: return [-3, 2 * (1 - r), 2 * (c - 1)];
    default: return [2 * (1 - c), 2 * (1 - r), -3];
  }
}
const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const mat = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
const matMul = (A, B) => { const r = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]); return r; };
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = NAMES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CF[i][(n + c.co[i]) % 3]] = CC[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EF[i][(n + c.eo[i]) % 2]] = EC[c.ep[i]][n];
  return out.join('');
}
function buildBig() {
  // the 16 symmetries keeping U-D: generated by a quarter turn about y, a half turn about z, and the x mirror
  const gens = [[0, 0, 1, 0, 1, 0, -1, 0, 0], [-1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, 1, 0, 0, 0, 1]];
  const syms = [[1, 0, 0, 0, 1, 0, 0, 0, 1]];
  for (let i = 0; i < syms.length; i++) for (const g of gens) { const p = matMul(g, syms[i]); if (!syms.some((q) => q.every((x, k) => x === p[k]))) syms.push(p); }
  if (syms.length !== 16) throw new Error('syms ' + syms.length);
  const posKey = (v) => v.join(',');
  const where = new Map();
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) where.set(posKey(stickerPos(f, r, c)), 9 * f + 3 * r + c);
  const fmap = [], cmap = [];
  for (const M of syms) {
    const fm = new Int32Array(54);
    for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) fm[9 * f + 3 * r + c] = where.get(posKey(mat(M, stickerPos(f, r, c))));
    const cm = {};
    for (let f = 0; f < 6; f++) { const n = mat(M, NORMALS[f]); cm[NAMES[f]] = NAMES[NORMALS.findIndex((x) => x.every((y, k) => y === n[k]))]; }
    fmap.push(fm); cmap.push(cm);
  }
  const inverseOf = syms.map((M) => { const T = [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]]; return syms.findIndex((q) => q.every((x, k) => x === T[k])); });
  const transform = (s, k) => { const out = new Array(54); for (let p = 0; p < 54; p++) out[fmap[k][p]] = cmap[k][s[p]]; return out.join(''); };
  // twist under each symmetry
  twConj = new Uint16Array(16 * N_TWIST);
  for (let k = 0; k < 16; k++) for (let t = 0; t < N_TWIST; t++) { const c = ident(); setTwist(c, t); twConj[k * N_TWIST + t] = getTwist(fromFacelets(transform(toFacelets(c), k))); }
  // edge (position, class, orientation) under each symmetry -> new position and orientation
  const eDst = new Int8Array(16 * 12 * 2 * 2), eOri = new Int8Array(16 * 12 * 2 * 2);
  for (let k = 0; k < 16; k++) for (let i = 0; i < 12; i++) for (let cls = 0; cls < 2; cls++) for (let o = 0; o < 2; o++) {
    const e = cls ? 8 : 0; const a = EC[e][o], b = EC[e][1 - o];
    const q0 = fmap[k][EF[i][0]], q1 = fmap[k][EF[i][1]];
    const na = cmap[k][a], nb = cmap[k][b];
    const j = EF.findIndex((x) => (x[0] === q0 && x[1] === q1) || (x[0] === q1 && x[1] === q0));
    const at0 = EF[j][0] === q0 ? na : nb;
    const prim = 'UD'.includes(na) || 'UD'.includes(nb) ? ('UD'.includes(na) ? na : nb) : ('FB'.includes(na) ? na : nb);
    const idx = ((k * 12 + i) * 2 + cls) * 2 + o; eDst[idx] = j; eOri[idx] = at0 === prim ? 0 : 1;
  }
  const sliceOf = new Array(N_SLICE);
  { const c = ident(); for (let r = 0; r < N_SLICE; r++) { setSlice(c, r); sliceOf[r] = c.ep.map((x) => (x >= 8 ? 1 : 0)); } }
  const cls2 = new Int8Array(12), o2 = new Int8Array(12);
  const fsT = (fs, k) => {
    const sl = (fs / N_FLIP) | 0; let fl = fs % N_FLIP; const cl = sliceOf[sl];
    const fo = new Array(12); let par = 0; for (let i = 10; i >= 0; i--) { fo[i] = fl & 1; par ^= fo[i]; fl >>= 1; } fo[11] = par;
    for (let i = 0; i < 12; i++) { const idx = ((k * 12 + i) * 2 + cl[i]) * 2 + fo[i]; cls2[eDst[idx]] = cl[i]; o2[eDst[idx]] = eOri[idx]; }
    let r = 0, kk = 0; for (let i = 0; i < 12; i++) if (cls2[i]) { kk++; r += binom[i][kk]; }
    let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + o2[i];
    return r * N_FLIP + f;
  };
  fsClass = new Int32Array(N_FS).fill(-1);
  const repFs = [], stab = [];
  for (let fs = 0; fs < N_FS; fs++) {
    if (fsClass[fs] >= 0) continue;
    const c = repFs.length; repFs.push(fs); const st = [];
    for (let k = 0; k < 16; k++) {
      const y = k === 0 ? fs : fsT(fs, k);
      if (y === fs && k > 0) st.push(k);
      if (fsClass[y] < 0) fsClass[y] = (c << 4) | inverseOf[k];
    }
    stab.push(st);
  }
  nClasses = repFs.length;
  // breadth-first search, class by class, to depth BIGD; every state not reached by then is BIGD+1
  const nb = new Int32Array(nClasses * 18);
  for (let c = 0; c < nClasses; c++) {
    const fs = repFs[c], sl = (fs / N_FLIP) | 0, fl = fs - sl * N_FLIP;
    for (let m = 0; m < 18; m++) nb[c * 18 + m] = fsClass[sliceMove[sl * NM + m] * N_FLIP + flipMove[fl * NM + m]];
  }
  const stabF = new Int32Array(nClasses + 1); const stabL = [];
  for (let c = 0; c < nClasses; c++) { stabF[c] = stabL.length; for (const k of stab[c]) stabL.push(k * N_TWIST); }
  stabF[nClasses] = stabL.length; const stabA = Int32Array.from(stabL);
  const B = new Uint8Array(nClasses * N_TWIST).fill(255); big = B;
  const TC = twConj, TM = twistMove;
  B[(fsClass[SOLVED_SLICE * N_FLIP] >> 4) * N_TWIST] = 0;
  const lvl = new Int8Array(nClasses).fill(-1); lvl[fsClass[SOLVED_SLICE * N_FLIP] >> 4] = 0;
  const NB = new Int32Array(18), SY = new Int32Array(18), C2 = new Int32Array(18);
  for (let d = 0; d < BIGD; d++) {
    let cnt = 0; const d1 = d + 1;
    for (let c = 0; c < nClasses; c++) {
      if (lvl[c] < d) continue;
      const base = c * N_TWIST;
      for (let m = 0; m < 18; m++) { const cs = nb[c * 18 + m]; C2[m] = cs >> 4; NB[m] = (cs >> 4) * N_TWIST; SY[m] = (cs & 15) * N_TWIST; }
      for (let tw = 0; tw < N_TWIST; tw++) {
        if (B[base + tw] !== d) continue;
        const t18 = tw * 18;
        for (let m = 0; m < 18; m++) {
          const b2 = NB[m], t3 = TC[SY[m] + TM[t18 + m]];
          if (B[b2 + t3] !== 255) continue;
          B[b2 + t3] = d1; cnt++; const c2 = C2[m]; lvl[c2] = d1;
          for (let u = stabF[c2], e = stabF[c2 + 1]; u < e; u++) { const j = b2 + TC[stabA[u] + t3]; if (B[j] === 255) { B[j] = d1; cnt++; } }
        }
      }
    }
    if (process.env.SOLVER_VERBOSE) process.stderr.write(`big d${d1}: ${cnt}\n`);
  }
  for (let j = 0; j < B.length; j++) if (B[j] === 255) B[j] = BIGD + 1;
}
function hBig(tw, fl, sl) {
  const cs = fsClass[sl * N_FLIP + fl];
  return big[(cs >> 4) * N_TWIST + twConj[(cs & 15) * N_TWIST + tw]];
}

function check(c0, ms) {
  let c = clone(c0); for (const m of ms) c = mul(c, MOVES[m]); return eq(c, ident());
}

// ---------------------------------------------------------------- main
buildMoves();
buildPrune();
buildBig();
{ const mx = (t) => { let x = 0; for (let i = 0; i < t.length; i++) if (t[i] > x) x = t[i]; return x; }; MAXH = Math.max(mx(pTS), mx(pFS), mx(cpDist), BIGD + 1) + 1; }
if (process.env.SOLVER_VERBOSE) process.stderr.write(`MAXH ${MAXH} big table: ${nClasses} classes\n`);
const ids = readdirSync(IN).filter((d) => /^i\d+$/.test(d)).sort();
let pool = TOTAL_NODES, left = ids.length; // nodes a cube leaves unused go to the cubes after it
const verbose = !!process.env.SOLVER_VERBOSE;
for (const id of ids) {
  const s = readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim();
  let text = '';
  try {
    const c = fromFacelets(s);
    const r = solveCube(c, Math.floor(pool / left));
    pool -= r.nodes; left--;
    const moves = r.moves && check(c, r.moves) ? r.moves : null;
    const info = `nodes=${r.nodes} proven=${r.optimalProven}`;
    if (moves) text = moves.map(moveName).join(' ');
    if (verbose) process.stderr.write(`${id} len=${moves ? moves.length : -1} ${info}\n`);
  } catch (e) {
    if (verbose) process.stderr.write(`${id} error ${e}\n`);
  }
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), text + '\n');
}
