// 1つ星スターバトルの解を数えるソルバー。
// regions: 長さ n*n の配列（各マスの領域番号 0..n-1）
// 戻り値: { count, solutions }  count は limit で打ち切り。solutions[k] は行→列の配列。

export function countSolutions(n, regions, limit = 2) {
  const N2 = n * n;
  const regionCells = Array.from({ length: n }, () => []);
  for (let i = 0; i < N2; i++) regionCells[regions[i]].push(i);

  // 各マスの8近傍
  const neighbors = new Array(N2);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const list = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < n && cc >= 0 && cc < n) list.push(rr * n + cc);
        }
      }
      neighbors[r * n + c] = list;
    }
  }

  const blocked = new Int8Array(N2); // 隣接する駒の数
  let rowUsed = 0, colUsed = 0, regUsed = 0;
  const placed = new Int8Array(n).fill(-1); // 行→列
  const solutions = [];
  let count = 0;
  const full = (1 << n) - 1;

  function available(i) {
    const r = (i / n) | 0, c = i - r * n;
    return blocked[i] === 0 && !(rowUsed >> r & 1) && !(colUsed >> c & 1);
  }

  function rec(depth) {
    if (depth === n) {
      count++;
      solutions.push(Array.from(placed));
      return count >= limit;
    }
    // MRV: 候補が最も少ない未使用領域を選ぶ
    let best = -1, bestCount = 1e9;
    for (let g = 0; g < n; g++) {
      if (regUsed >> g & 1) continue;
      let k = 0;
      const cells = regionCells[g];
      for (let j = 0; j < cells.length; j++) if (available(cells[j])) k++;
      if (k === 0) return false;
      if (k < bestCount) { bestCount = k; best = g; }
    }
    // 枝刈り: 未使用の行・列それぞれに置けるマスが残っているか
    let rowOk = rowUsed, colOk = colUsed;
    for (let i = 0; i < N2; i++) {
      if (regUsed >> regions[i] & 1) continue;
      if (!available(i)) continue;
      const r = (i / n) | 0;
      rowOk |= 1 << r;
      colOk |= 1 << (i - r * n);
    }
    if (rowOk !== full || colOk !== full) return false;

    const cells = regionCells[best];
    for (let j = 0; j < cells.length; j++) {
      const i = cells[j];
      if (!available(i)) continue;
      const r = (i / n) | 0, c = i - r * n;
      rowUsed |= 1 << r; colUsed |= 1 << c; regUsed |= 1 << best;
      placed[r] = c;
      const nb = neighbors[i];
      for (let k = 0; k < nb.length; k++) blocked[nb[k]]++;
      const stop = rec(depth + 1);
      for (let k = 0; k < nb.length; k++) blocked[nb[k]]--;
      placed[r] = -1;
      rowUsed &= ~(1 << r); colUsed &= ~(1 << c); regUsed &= ~(1 << best);
      if (stop) return true;
    }
    return false;
  }

  rec(0);
  return { count, solutions };
}
