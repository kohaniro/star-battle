// 盤面状態・Undo/Redo・仮説マーカー
// レイヤー: 0 = 通常（判定対象）, 1 = 仮説A, 2 = 仮説B（メモ。判定には使わない）
// マスの値: 0 = 空, 1 = 点（置けない印。内部名 CROSS）, 2 = 駒, 3 = 自動で付いた点（行灯を外すと消える）

export const EMPTY = 0, CROSS = 1, STAR = 2, AUTO = 3;
export const isCross = (v) => v === CROSS || v === AUTO;
import { countSolutions } from './solver.js';

const UNDO_LIMIT = 500;

export class Game {
  constructor(puzzle) {
    this.n = puzzle.n;
    this.regions = puzzle.regions;
    this.seed = puzzle.seed;
    // 正解（行→列）。古い保存データなどで無い場合はソルバーで求める（解は1通り）
    this.solution = puzzle.solution ? Array.from(puzzle.solution)
      : countSolutions(this.n, this.regions, 1).solutions[0] || null;
    const N2 = this.n * this.n;
    this.layers = [new Uint8Array(N2), new Uint8Array(N2), new Uint8Array(N2)];
    this.snapshots = [null, null, null]; // 仮説モードに入った時点の盤面
    this.mode = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.action = null;
    this.elapsed = 0;
    this.misses = 0;
    this.cleared = false;
    this.autoCross = true;
  }

  // --- 編集 ---
  begin() { this.action = []; }
  end() {
    const a = this.action;
    this.action = null;
    if (a && a.length) {
      this.undoStack.push(a);
      if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
      this.redoStack = [];
      return true;
    }
    return false;
  }
  set(layer, i, v) {
    const arr = this.layers[layer];
    if (arr[i] === v) return;
    if (this.action) this.action.push([layer, i, arr[i], v]);
    arr[i] = v;
  }
  // そのレイヤーで編集できるマスか（仮説の印は通常の印がない所だけ）
  editable(layer, i) {
    return layer === 0 || this.layers[0][i] === EMPTY;
  }
  // 行灯が影響するマス（同じ行・列・区画と周囲8マス）
  peers(i) {
    const n = this.n, r = (i / n) | 0, c = i % n, g = this.regions[i];
    const out = [];
    for (let j = 0; j < n * n; j++) {
      if (j === i) continue;
      const rr = (j / n) | 0, cc = j % n;
      if (rr === r || cc === c || this.regions[j] === g || (Math.abs(rr - r) <= 1 && Math.abs(cc - c) <= 1)) out.push(j);
    }
    return out;
  }
  // タップ: 点を付ける／消す（行灯なら外す）
  toggleCross(i) {
    const l = this.mode;
    if (!this.editable(l, i)) return;
    const v = this.layers[l][i];
    if (v === STAR) this.removeStar(i);
    else this.set(l, i, isCross(v) ? EMPTY : CROSS);
  }
  // 正解の行灯の位置か
  isSolutionCell(i) {
    if (!this.solution) return true;
    return this.solution[(i / this.n) | 0] === i % this.n;
  }
  // ダブルタップ: 行灯を置く／外す。
  // 通常レイヤーでは正解の位置以外には置けず、ミスとして数えて false を返す（仮説レイヤーはどこでも置ける）
  toggleStar(i) {
    const l = this.mode;
    if (!this.editable(l, i)) return true;
    if (this.layers[l][i] === STAR) { this.removeStar(i); return true; }
    if (l === 0 && !this.isSolutionCell(i)) { this.misses++; return false; }
    this.placeStar(l, i);
    return true;
  }
  placeStar(l, i) {
    this.set(l, i, STAR);
    if (this.autoCross) {
      for (const j of this.peers(i)) {
        if (this.layers[l][j] === EMPTY && this.editable(l, j)) this.set(l, j, AUTO);
      }
    }
  }
  removeStar(i) {
    const l = this.mode;
    this.set(l, i, EMPTY);
    this.cleanupAuto(l);
  }
  // どの行灯にも由来しなくなった自動の点を消す
  cleanupAuto(l) {
    const arr = this.layers[l];
    const covered = new Uint8Array(arr.length);
    arr.forEach((v, i) => { if (v === STAR) for (const j of this.peers(i)) covered[j] = 1; });
    arr.forEach((v, i) => { if (v === AUTO && !covered[i]) this.set(l, i, EMPTY); });
  }
  // なぞり: add=true なら空マスに点、false なら点を消す
  paint(i, add) {
    const l = this.mode;
    if (!this.editable(l, i)) return;
    const v = this.layers[l][i];
    if (add && v === EMPTY) this.set(l, i, CROSS);
    else if (!add && isCross(v)) this.set(l, i, EMPTY);
  }

  undo() {
    const a = this.undoStack.pop();
    if (!a) return false;
    for (let k = a.length - 1; k >= 0; k--) {
      const [l, i, f] = a[k];
      this.layers[l][i] = f;
    }
    this.redoStack.push(a);
    return true;
  }
  redo() {
    const a = this.redoStack.pop();
    if (!a) return false;
    for (const [l, i, , t] of a) this.layers[l][i] = t;
    this.undoStack.push(a);
    return true;
  }

  // --- 仮説 ---
  setMode(m) {
    if (m === this.mode) return;
    this.mode = m;
    if (m !== 0) {
      this.snapshots[m] = { main: Array.from(this.layers[0]), hypo: Array.from(this.layers[m]) };
    }
  }
  clearHypo(m) {
    this.begin();
    this.layers[m].forEach((v, i) => { if (v) this.set(m, i, EMPTY); });
    return this.end();
  }
  // 仮説の印を通常の印に変える。正解でない行灯は通常の盤面に置かず、ミスとして数える
  // 戻り値: { changed, missed }  missed は置けなかったマスの番号
  commitHypo(m) {
    this.begin();
    const missed = [];
    const arr = this.layers[m];
    arr.forEach((v, i) => {
      if (v === STAR && this.layers[0][i] === EMPTY && !this.isSolutionCell(i)) missed.push(i);
    });
    this.misses += missed.length;
    arr.forEach((v, i) => {
      if (!v) return;
      if (this.layers[0][i] === EMPTY && !missed.includes(i)) this.set(0, i, v);
      this.set(m, i, EMPTY);
    });
    // 置かなかった行灯に由来する自動の点は消す
    this.cleanupAuto(0);
    return { changed: this.end(), missed };
  }
  // 仮説モードに入った時点まで戻す
  revertToSnapshot(m) {
    const s = this.snapshots[m];
    if (!s) return false;
    this.begin();
    s.main.forEach((v, i) => this.set(0, i, v));
    s.hypo.forEach((v, i) => this.set(m, i, v));
    return this.end();
  }

  reset() {
    this.layers.forEach((a) => a.fill(0));
    this.snapshots = [null, null, null];
    this.mode = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.elapsed = 0;
    this.misses = 0;
    this.cleared = false;
  }

  // --- 判定（通常レイヤーのみ） ---
  // badStars: ルール違反の駒, badCells: 駒が2つ以上ある行・列・領域のマス
  violations() {
    const n = this.n, main = this.layers[0];
    const rows = new Array(n).fill(0), cols = new Array(n).fill(0), regs = new Array(n).fill(0);
    const stars = [];
    for (let i = 0; i < n * n; i++) {
      if (main[i] !== STAR) continue;
      const r = (i / n) | 0, c = i % n;
      rows[r]++; cols[c]++; regs[this.regions[i]]++;
      stars.push(i);
    }
    const badStars = new Set(), badCells = new Set();
    for (const i of stars) {
      const r = (i / n) | 0, c = i % n;
      if (rows[r] > 1 || cols[c] > 1 || regs[this.regions[i]] > 1) badStars.add(i);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < n && cc >= 0 && cc < n && main[rr * n + cc] === STAR) badStars.add(i);
      }
    }
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n;
      if (rows[r] > 1 || cols[c] > 1 || regs[this.regions[i]] > 1) badCells.add(i);
    }
    return { badStars, badCells, starCount: stars.length };
  }
  // 解は1通りなので「N個置かれて違反なし」＝正解
  isSolved() {
    const v = this.violations();
    return v.starCount === this.n && v.badStars.size === 0;
  }

  // --- 保存 ---
  toJSON() {
    return {
      n: this.n, regions: Array.from(this.regions), seed: this.seed, solution: this.solution,
      layers: this.layers.map((a) => Array.from(a)),
      snapshots: this.snapshots, mode: this.mode,
      undo: this.undoStack, redo: this.redoStack,
      elapsed: this.elapsed, misses: this.misses, cleared: this.cleared,
    };
  }
  static fromJSON(o) {
    const g = new Game({ n: o.n, regions: o.regions, seed: o.seed, solution: o.solution });
    g.layers = o.layers.map((a) => Uint8Array.from(a));
    g.snapshots = o.snapshots || [null, null, null];
    g.mode = o.mode || 0;
    g.undoStack = o.undo || [];
    g.redoStack = o.redo || [];
    g.elapsed = o.elapsed || 0;
    g.misses = o.misses || 0;
    g.cleared = !!o.cleared;
    return g;
  }
}
