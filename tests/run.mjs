// Node で動くテスト: node tests/run.mjs [--quick]
import { countSolutions } from '../js/solver.js';
import { generate } from '../js/generator.js';
import { makeRng } from '../js/rng.js';
import { Game } from '../js/board.js';

const quick = process.argv.includes('--quick');
let failures = 0;
function check(cond, msg) {
  if (!cond) { failures++; console.error('  NG: ' + msg); }
}

// --- ブルートフォース（全順列）で解の数を数える ---
function bruteCount(n, regions) {
  let count = 0;
  const cols = [], used = new Array(n).fill(false);
  function rec(r) {
    if (r === n) {
      const seen = new Set(cols.map((c, rr) => regions[rr * n + c]));
      if (seen.size === n) count++;
      return;
    }
    for (let c = 0; c < n; c++) {
      if (used[c]) continue;
      if (r > 0 && Math.abs(cols[r - 1] - c) <= 1) continue;
      used[c] = true; cols[r] = c;
      rec(r + 1);
      used[c] = false;
    }
  }
  rec(0);
  return count;
}

// ランダムな（一意とは限らない）連結領域を作る
function randomRegions(n, rng) {
  const N2 = n * n, reg = new Array(N2).fill(-1);
  const seeds = new Set();
  while (seeds.size < n) seeds.add(Math.floor(rng() * N2));
  [...seeds].forEach((s, g) => (reg[s] = g));
  let left = N2 - n;
  while (left) {
    const i = Math.floor(rng() * N2);
    if (reg[i] !== -1) continue;
    const r = (i / n) | 0, c = i % n;
    const nb = [r > 0 && i - n, r < n - 1 && i + n, c > 0 && i - 1, c < n - 1 && i + 1].filter((x) => x !== false && reg[x] !== -1);
    if (!nb.length) continue;
    reg[i] = reg[nb[Math.floor(rng() * nb.length)]];
    left--;
  }
  return reg;
}

function isConnected(n, regions, g) {
  const cells = regions.map((v, i) => (v === g ? i : -1)).filter((i) => i >= 0);
  if (!cells.length) return false;
  const seen = new Set([cells[0]]), stack = [cells[0]];
  while (stack.length) {
    const i = stack.pop(), r = (i / n) | 0, c = i % n;
    for (const j of [r > 0 && i - n, r < n - 1 && i + n, c > 0 && i - 1, c < n - 1 && i + 1]) {
      if (j !== false && regions[j] === g && !seen.has(j)) { seen.add(j); stack.push(j); }
    }
  }
  return seen.size === cells.length;
}

function validatePuzzle(p) {
  const { n, regions, solution } = p;
  check(regions.length === n * n, `regions length (seed ${p.seed})`);
  for (let g = 0; g < n; g++) check(isConnected(n, regions, g), `region ${g} connected (n=${n} seed ${p.seed})`);
  check(new Set(solution).size === n, `solution one per column (seed ${p.seed})`);
  for (let r = 1; r < n; r++) check(Math.abs(solution[r] - solution[r - 1]) > 1, `solution non-adjacent (seed ${p.seed})`);
  const regs = new Set(solution.map((c, r) => regions[r * n + c]));
  check(regs.size === n, `one star per region (seed ${p.seed})`);
  const res = countSolutions(n, regions, 2);
  check(res.count === 1, `unique solution (n=${n} seed ${p.seed}) got ${res.count}`);
  check(res.count === 1 && res.solutions[0].every((c, r) => c === solution[r]), `solver finds stored solution (seed ${p.seed})`);
}

// 1. ソルバー vs ブルートフォース
console.log('[1] ソルバーとブルートフォースの比較');
{
  const rng = makeRng(12345);
  let cases = 0;
  for (const n of [5, 6, 7]) {
    for (let t = 0; t < (quick ? 50 : 300); t++) {
      const reg = randomRegions(n, rng);
      const b = bruteCount(n, reg);
      const s = countSolutions(n, reg, 1000).count;
      check(b === s, `n=${n} brute=${b} solver=${s}`);
      // limit=2 の打ち切り
      check(countSolutions(n, reg, 2).count === Math.min(b, 2), `limit 2 n=${n}`);
      cases++;
    }
  }
  console.log(`  ${cases} ケース確認`);
}

// 2. 生成盤面の検証と生成時間
console.log('[2] 生成盤面の検証と生成時間');
const per = quick ? 5 : 30;
let leaksRowIndex = 0, total = 0;
for (let n = 5; n <= 10; n++) {
  const times = [];
  let restarts = 0, repairs = 0;
  for (let k = 0; k < per; k++) {
    const seed = n * 100000 + k * 7919;
    const t0 = performance.now();
    const p = generate(n, seed);
    times.push(performance.now() - t0);
    restarts += p.stats.restarts; repairs += p.stats.repairs;
    validatePuzzle(p);
    total++;
    if (p.solution.every((c, r) => p.regions[r * n + c] === r)) leaksRowIndex++;
  }
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const max = Math.max(...times);
  console.log(`  ${n}x${n}: 平均 ${mean.toFixed(1)}ms / 最大 ${max.toFixed(1)}ms  (作り直し平均 ${(restarts / per).toFixed(2)}, 付け替え平均 ${(repairs / per).toFixed(1)})`);
  check(max < 3000, `${n}x${n} の最大生成時間が 3 秒未満`);
}

// 領域番号から正解の行が分からないこと（番号の振り直し）
check(leaksRowIndex < total / 4, `領域番号が正解の行と一致する盤面が多すぎる (${leaksRowIndex}/${total})`);

// 3. 同じ seed で同じ盤面
console.log('[3] seed の再現性');
{
  const a = generate(8, 42), b = generate(8, 42);
  check(JSON.stringify(a.regions) === JSON.stringify(b.regions), 'same seed same puzzle');
}

// 4. ミス判定: 通常モードでは正解の位置以外に行灯を置けず、ミスとして数える
console.log('[4] ミス判定');
{
  const p = generate(6, 7);
  const n = p.n;
  const g = new Game(p);
  const ok = p.solution[0];
  check(g.toggleStar(ok) === true && g.layers[0][ok] === 2 && g.misses === 0, '正解の位置には置け、ミスにならない');
  const wrong = [...Array(n * n).keys()].find((i) => p.solution[(i / n) | 0] !== i % n && g.layers[0][i] === 0);
  check(g.toggleStar(wrong) === false && g.layers[0][wrong] === 0 && g.misses === 1, '正解以外の位置には置けず、ミスになる');
  g.toggleStar(wrong);
  check(g.misses === 2 && g.layers[0][wrong] === 0, '何度試してもミスになり、置けない');
  // 仮説ではどこにでも置け、ミスにならない
  g.setMode(1);
  check(g.toggleStar(wrong) === true && g.layers[1][wrong] === 2 && g.misses === 2, '仮説では正解以外にも置ける');
  const ok2 = 3 * n + p.solution[3];
  g.toggleStar(ok2);
  // 確定: 正解でない行灯は置かれずミス、正解の行灯は置かれる
  const r = g.commitHypo(1);
  check(r.missed.length === 1 && r.missed[0] === wrong && g.misses === 3, '確定時の正解でない行灯はミス');
  check(g.layers[0][wrong] !== 2 && g.layers[0][ok2] === 2, '確定時は正解の行灯だけ置かれる');
  check(g.layers[1].every((v) => v === 0), '確定後に仮説の印は消える');
  g.setMode(0);
  // 保存データに解が無くても求められる
  const g2 = Game.fromJSON({ ...new Game({ n, regions: p.regions, seed: p.seed }).toJSON(), solution: undefined });
  check(JSON.stringify(g2.solution) === JSON.stringify(p.solution), '古い保存データでも解を復元');
  check(JSON.stringify(Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON()))).solution) === JSON.stringify(p.solution), '解を保存・復元');
}

if (failures) { console.error(`\n失敗: ${failures}`); process.exit(1); }
console.log('\nすべて成功');
