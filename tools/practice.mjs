// Score main.ts (or SOLVER_FILE) on the kit's practice set: node tools/practice.mjs <kitdir>
import { readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const kit = process.argv[2];
const man = JSON.parse(readFileSync(join(kit, 'practice/reference/manifest.json'), 'utf8'));
const out = join(root, 'tmp-eval', 'pout'); rmSync(out, { recursive: true, force: true });
const t0 = Date.now();
execFileSync('node', ['--no-warnings', join(root, process.env.SOLVER_FILE ?? 'main.ts')], { env: { ...process.env, MAKEFUN_INPUT_DIR: join(kit, 'practice/input'), MAKEFUN_OUTPUT_DIR: out }, stdio: ['ignore', 'ignore', 'inherit'] });
let total = 0; const lens = [];
for (const it of man.instances) {
  const n = readFileSync(join(out, it.id, 'solution.txt'), 'utf8').split(/\s+/).filter(Boolean).length;
  lens.push(n); total += 200 + 800 * Math.min(1, it.key.par / n) ** 2;
}
console.log(`practice ${Math.round(total * 100)} lens ${lens.join(',')} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
