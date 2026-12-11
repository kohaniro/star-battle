// 盤面生成: 正解配置 → 領域成長 → 一意性チェック → 境界付け替えによる修正
import { makeRng, randInt, shuffle } from './rng.js';
import { countSolutions } from './solver.js';

const MAX_REPAIRS = 200;

// 隣接しない（斜め含む）1行1列の配置を作る。戻り値は行→列。
function randomSolution(n, rng) {
  const cols = new Array(n).fill(-1);
  const used = new Array(n).fill(false);
  function rec(r) {
    if (r === n) return true;
    const order = shuffle(rng, [...Array(n).keys()]);
    for (const c of order) {
      if (used[c]) continue;
      if (r > 0 && Math.abs(cols[r - 1] - c) <= 1) continue;
      cols[r] = c; used[c] = true;
      if (rec(r + 1)) return true;
      used[c] = false;
    }
    cols[r] = -1;
    return false;
  }
  rec(0);
  return cols;
}

function orthNeighbors(n, i) {
  const r = (i / n) | 0, c = i % n;
  const out = [];
  if (r > 0) out.push(i - n);
  if (r < n - 1) out.push(i + n);
  if (c > 0) out.push(i - 1);
  if (c < n - 1) out.push(i + 1);
  return out;
}

// 各駒を種に、上下左右の連結で領域を成長させる
function growRegions(n, solution, rng) {
  const N2 = n * n;
  const regions = new Int8Array(N2).fill(-1);
  const weight = [];
  for (let g = 0; g < n; g++) {
    const seed = g * n + solution[g];
    regions[seed] = g;
    weight.push(0.25 + rng() * rng() * 4); // 成長の速さを領域ごとにばらつかせる
  }
  let remaining = N2 - n;
  while (remaining > 0) {
    // 各領域の境界（未割り当ての隣接マス）
    const frontiers = Array.from({ length: n }, () => []);
    for (let i = 0; i < N2; i++) {
      if (regions[i] !== -1) continue;
      for (const j of orthNeighbors(n, i)) {
        const g = regions[j];
        if (g !== -1) frontiers[g].push(i);
      }
    }
    let total = 0;
    for (let g = 0; g < n; g++) if (frontiers[g].length) total += weight[g];
    let x = rng() * total, pick = -1;
    for (let g = 0; g < n; g++) {
      if (!frontiers[g].length) continue;
      pick = g;
      x -= weight[g];
      if (x <= 0) break;
    }
    // 選んだ領域を数マス続けて伸ばす（形にばらつきを出す）
    const steps = 1 + randInt(rng, 3);
    let f = frontiers[pick];
    for (let s = 0; s < steps && f.length; s++) {
      const cell = f[randInt(rng, f.length)];
      if (regions[cell] === -1) { regions[cell] = pick; remaining--; }
      f = [];
      for (let i = 0; i < N2; i++) {
        if (regions[i] !== pick) continue;
        for (const j of orthNeighbors(n, i)) if (regions[j] === -1) f.push(j);
      }
    }
  }
  return regions;
}

// 領域 g からマス skip を除いても連結か
function connectedWithout(n, regions, g, skip, seed) {
  const N2 = n * n;
  let size = 0;
  for (let i = 0; i < N2; i++) if (regions[i] === g && i !== skip) size++;
  const seen = new Uint8Array(N2);
  const stack = [seed];
  seen[seed] = 1;
  let reached = 0;
  while (stack.length) {
    const i = stack.pop();
    reached++;
    for (const j of orthNeighbors(n, i)) {
      if (!seen[j] && j !== skip && regions[j] === g) { seen[j] = 1; stack.push(j); }
    }
  }
  return reached === size;
}

// 別解の駒を1つ隣の領域へ移して、その別解を潰す
function repairOnce(n, regions, solution, alt, rng) {
  const seedCell = solution.map((c, r) => r * n + c);
  const isSeed = new Uint8Array(n * n);
  for (const s of seedCell) isSeed[s] = 1;
  const cands = [];
  for (let r = 0; r < n; r++) {
    const cell = r * n + alt[r];
    if (!isSeed[cell]) cands.push(cell);
  }
  shuffle(rng, cands);
  for (const cell of cands) {
    const g = regions[cell];
    const targets = shuffle(rng, [...new Set(orthNeighbors(n, cell).map((j) => regions[j]))].filter((h) => h !== g));
    if (!targets.length) continue;
    if (!connectedWithout(n, regions, g, cell, seedCell[g])) continue;
    regions[cell] = targets[0];
    return true;
  }
  return false;
}

export function generate(n, seed) {
  const rng = makeRng(seed);
  let restarts = 0, repairs = 0;
  for (;;) {
    const solution = randomSolution(n, rng);
    const regions = growRegions(n, solution, rng);
    let ok = false;
    for (let k = 0; k <= MAX_REPAIRS; k++) {
      const res = countSolutions(n, regions, 2);
      if (res.count === 1) { ok = true; break; }
      const alt = res.solutions.find((s) => s.some((c, r) => c !== solution[r]));
      if (!alt || !repairOnce(n, regions, solution, alt, rng)) break;
      repairs++;
    }
    if (ok) {
      // 領域番号＝正解の行、という対応が色から読み取れないよう番号を振り直す
      const perm = shuffle(rng, [...Array(n).keys()]);
      const relabeled = Array.from(regions, (g) => perm[g]);
      return { n, seed, regions: relabeled, solution, stats: { restarts, repairs } };
    }
    restarts++;
  }
}
