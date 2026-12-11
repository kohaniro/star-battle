// UI・入力・タイマー
import { Game, STAR, AUTO, isCross } from './board.js';
import { load, save } from './storage.js';
import { randomSeed } from './rng.js';

const $ = (id) => document.getElementById(id);
const boardEl = $('board');
const timerEl = $('timer');

let game = null;
let cells = [];
let settings = { size: 8, autoCross: true, theme: 'auto', markSize: 'normal', ...load('settings', {}) };

// ---------- テーマ（ライト／ダーク） ----------
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const t = settings.theme === 'light' || settings.theme === 'dark' ? settings.theme : (darkQuery.matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').setAttribute('content', t === 'dark' ? '#12161f' : '#f4efe4');
  // 押すと切り替わる先のアイコンを表示する
  document.getElementById('theme-icon').setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon');
  document.getElementById('btn-theme').setAttribute('aria-label', t === 'dark' ? 'ライトモードにする' : 'ダークモードにする');
}
function setTheme(t) {
  settings.theme = t;
  save('settings', settings);
  applyTheme();
}
darkQuery.addEventListener('change', () => { if (settings.theme === 'auto') applyTheme(); });
applyTheme();
let best = load('best', {});

// ---------- 生成（Web Worker） ----------
let worker = null;
let reqId = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data.puzzle);
    };
    worker.onerror = () => {
      // モジュール Worker 非対応などで失敗したら、待っている要求を代替処理へ回す
      worker = null;
      for (const p of pending.values()) p.reject(new Error('worker error'));
      pending.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
}

async function generatePuzzle(n) {
  const seed = randomSeed();
  const w = getWorker();
  if (w) {
    try {
      return await new Promise((resolve, reject) => {
        const id = ++reqId;
        pending.set(id, { resolve, reject });
        w.postMessage({ id, n, seed });
        setTimeout(() => {
          if (pending.delete(id)) reject(new Error('timeout'));
        }, 8000);
      });
    } catch { /* 下の代替処理へ */ }
  }
  // Worker が使えない環境ではメインスレッドで生成
  const { generate } = await import('./generator.js');
  const p = generate(n, seed);
  return { n: p.n, seed: p.seed, regions: p.regions, solution: p.solution };
}

let generating = false;
async function newPuzzle() {
  if (generating) return;
  generating = true;
  $('generating').hidden = false;
  pauseTimer();
  try {
    const n = settings.size;
    // 表示が出るまで1フレーム待つ
    await new Promise((r) => requestAnimationFrame(() => r()));
    const puzzle = await generatePuzzle(n);
    game = new Game(puzzle);
    game.autoCross = settings.autoCross;
    buildBoard();
    render();
    persist();
  } finally {
    $('generating').hidden = true;
    generating = false;
    resumeTimer();
  }
}

// ---------- 描画 ----------
function buildBoard() {
  const n = game.n;
  boardEl.style.setProperty('--n', n);
  boardEl.textContent = '';
  boardEl.classList.remove('solved');
  cells = [];
  for (let i = 0; i < n * n; i++) {
    const r = (i / n) | 0, c = i % n;
    const g = game.regions[i];
    const el = document.createElement('div');
    el.className = 'cell';
    el.style.setProperty('--rc', `var(--r${g})`);
    el.style.setProperty('--d', r + c);
    if (r > 0 && game.regions[i - n] !== g) el.classList.add('bt');
    if (c > 0 && game.regions[i - 1] !== g) el.classList.add('bl');
    el.setAttribute('role', 'gridcell');
    el.dataset.state = '';
    boardEl.appendChild(el);
    cells.push(el);
  }
  $('size-label').textContent = `${n}×${n}`;
}

const svgCache = {};
function markSvg(key) {
  if (!svgCache[key]) {
    const [kind, mono] = key.split(':');
    const id = kind === 'star' ? (mono ? 'lantern-mono' : 'lantern') : 'dot';
    svgCache[key] = `<svg class="mk-${kind}"><use href="#${id}"/></svg>`;
  }
  return svgCache[key];
}

function render() {
  if (!game) return;
  const n = game.n;
  const v = game.violations();
  const [main, ha, hb] = game.layers;
  for (let i = 0; i < n * n; i++) {
    let kind = '', hyp = '', auto = false;
    if (main[i] === STAR) kind = 'star';
    else if (isCross(main[i])) { kind = 'cross'; auto = main[i] === AUTO; }
    else {
      // 仮説の印（選択中の仮説を優先）
      const order = game.mode === 2 ? [[hb, 'b'], [ha, 'a']] : [[ha, 'a'], [hb, 'b']];
      for (const [arr, name] of order) {
        if (arr[i]) { kind = arr[i] === STAR ? 'star' : 'cross'; auto = arr[i] === AUTO; hyp = name; break; }
      }
    }
    const state = `${kind}|${hyp}|${auto ? 1 : 0}|${v.badStars.has(i) ? 1 : 0}|${v.badCells.has(i) ? 1 : 0}`;
    const el = cells[i];
    if (el.dataset.state === state) continue;
    el.dataset.state = state;
    el.innerHTML = kind ? markSvg(`${kind}:${hyp ? 'mono' : ''}`) : '';
    el.classList.toggle('auto', auto);
    el.classList.toggle('hyp-a', hyp === 'a');
    el.classList.toggle('hyp-b', hyp === 'b');
    el.classList.toggle('bad-star', v.badStars.has(i));
    el.classList.toggle('bad-area', v.badCells.has(i));
    const label = kind === 'star' ? '行灯' : kind === 'cross' ? '点' : '空';
    el.setAttribute('aria-label', `${(i / n | 0) + 1}行${i % n + 1}列 ${hyp ? '仮説' + hyp.toUpperCase() + ' ' : ''}${label}`);
  }
  boardEl.classList.toggle('solved', game.cleared);
  renderMeter(v.starCount);
  renderMisses();
  renderToolbar();
}

function renderMeter(count) {
  const n = game.n, wrap = $('meter-lights');
  if (wrap.children.length !== n) {
    wrap.innerHTML = '<svg><use href="#lantern"/></svg>'.repeat(n);
  }
  [...wrap.children].forEach((el, k) => el.setAttribute('class', k < count ? 'on' : 'off'));
  const over = count > n;
  wrap.classList.toggle('over', over);
  const t = $('meter-text');
  t.classList.toggle('over', over);
  t.textContent = game.cleared ? '完成' : over ? `${count - n} 個多い` : `あと ${n - count} 個`;
}

let shownMisses = 0;
function renderMisses() {
  const el = $('misses');
  el.textContent = game.misses;
  el.classList.toggle('has-miss', game.misses > 0);
  if (game.misses > shownMisses) {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
  shownMisses = game.misses;
}

function renderToolbar() {
  const m = game ? game.mode : 0;
  document.querySelectorAll('.mode-btn').forEach((b) => {
    b.setAttribute('aria-checked', String(Number(b.dataset.mode) === m));
  });
  const locked = !game || game.cleared;
  document.querySelector('.toolbar').classList.toggle('cleared', !!(game && game.cleared));
  $('clear-panel').hidden = !(game && game.cleared);
  $('btn-undo').disabled = locked || !game.undoStack.length;
  $('btn-redo').disabled = locked || !game.redoStack.length;
  const row = $('hypo-row');
  row.classList.toggle('a', m === 1);
  row.classList.toggle('b', m === 2);
  const hypoOff = locked || m === 0;
  $('btn-revert').disabled = hypoOff || !game.snapshots[m];
  $('btn-hclear').disabled = hypoOff || !game.layers[m].some((x) => x);
  $('btn-commit').disabled = hypoOff || !game.layers[m].some((x) => x);
}

// ---------- 入力 ----------
let drag = null; // { start, last, add, moved }

function cellAt(e) {
  const rect = boardEl.getBoundingClientRect();
  const n = game.n;
  const c = Math.floor(((e.clientX - rect.left) / rect.width) * n);
  const r = Math.floor(((e.clientY - rect.top) / rect.height) * n);
  if (r < 0 || r >= n || c < 0 || c >= n) return -1;
  return r * n + c;
}

// 2マスの間のマスを順に塗る（速くなぞったときの取りこぼし防止）
function paintLine(a, b, add) {
  const n = game.n;
  const r0 = (a / n) | 0, c0 = a % n, r1 = (b / n) | 0, c1 = b % n;
  const steps = Math.max(Math.abs(r1 - r0), Math.abs(c1 - c0));
  for (let s = 1; s <= steps; s++) {
    const r = Math.round(r0 + ((r1 - r0) * s) / steps);
    const c = Math.round(c0 + ((c1 - c0) * s) / steps);
    game.paint(r * n + c, add);
  }
}

boardEl.addEventListener('pointerdown', (e) => {
  if (!game || game.cleared || generating || !e.isPrimary) return;
  const i = cellAt(e);
  if (i < 0) return;
  e.preventDefault();
  boardEl.setPointerCapture(e.pointerId);
  const v = game.layers[game.mode][i];
  drag = { start: i, last: i, add: !isCross(v), moved: false, id: e.pointerId };
});

boardEl.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const i = cellAt(e);
  if (i < 0 || i === drag.last) return;
  if (!drag.moved) {
    drag.moved = true;
    lastTap = null;
    game.begin();
    game.paint(drag.start, drag.add);
  }
  paintLine(drag.last, i, drag.add);
  drag.last = i;
  render();
});

// 正解でない場所に行灯を置こうとしたときのエフェクト
let pendingMiss = [];
function showMissEffect(i) {
  const el = cells[i];
  if (!el) return;
  el.querySelector('.miss-fx')?.remove();
  const fx = document.createElement('span');
  fx.className = 'miss-fx';
  fx.innerHTML = '<svg class="fx-lantern"><use href="#lantern-mono"/></svg><svg class="fx-x" viewBox="0 0 100 100"><path d="M28 28 L72 72 M72 28 L28 72"/></svg>';
  el.appendChild(fx);
  fx.addEventListener('animationend', (e) => { if (e.target === fx) fx.remove(); });
  setTimeout(() => fx.remove(), 1200);
  if (navigator.vibrate) navigator.vibrate([40, 40, 60]);
}
function flushMissEffects() {
  const list = pendingMiss;
  pendingMiss = [];
  list.forEach(showMissEffect);
}

function endPointer(e, cancelled) {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.moved) {
    game.end();
  } else if (!cancelled) {
    handleTap(drag.start);
  }
  drag = null;
  afterEdit();
  flushMissEffects();
}

// タップ: 点（置けない印）を付ける／消す。同じマスをすばやく2回タップすると行灯を置く／外す。
// 1回目のタップはすぐ反映し、2回目が来たら1回目を取り消してから行灯の操作をする。
const DOUBLE_TAP_MS = 350;
let lastTap = null; // { i, t, pushed }
function handleTap(i) {
  const now = performance.now();
  if (lastTap && lastTap.i === i && now - lastTap.t < DOUBLE_TAP_MS) {
    if (lastTap.pushed) game.undo();
    game.begin();
    const placed = game.toggleStar(i);
    game.end();
    // 置けなかったときは、取り消した1回目のタップをやり直しの対象に残さない
    if (!placed && lastTap.pushed) game.redoStack.pop();
    if (!placed) pendingMiss.push(i);
    lastTap = null;
    return;
  }
  game.begin();
  game.toggleCross(i);
  lastTap = { i, t: now, pushed: game.end() };
}
boardEl.addEventListener('pointerup', (e) => endPointer(e, false));
boardEl.addEventListener('pointercancel', (e) => endPointer(e, true));
boardEl.addEventListener('contextmenu', (e) => e.preventDefault());

function afterEdit() {
  if (game.cleared) return;
  render();
  if (!game.cleared && game.isSolved()) onClear();
  persist();
}

document.querySelectorAll('.mode-btn').forEach((b) => {
  b.addEventListener('click', () => {
    if (!game || game.cleared) return;
    game.setMode(Number(b.dataset.mode));
    render();
    persist();
  });
});
// ボタン操作のあとは直前のタップをダブルタップと見なさない
document.querySelectorAll('.toolbar button').forEach((b) => b.addEventListener('click', () => { lastTap = null; }, true));
$('btn-undo').addEventListener('click', () => { if (game && !game.cleared && game.undo()) afterEdit(); });
$('btn-redo').addEventListener('click', () => { if (game && !game.cleared && game.redo()) afterEdit(); });
$('btn-revert').addEventListener('click', () => { if (game.revertToSnapshot(game.mode)) afterEdit(); });
$('btn-hclear').addEventListener('click', () => { if (game.clearHypo(game.mode)) afterEdit(); });
$('btn-commit').addEventListener('click', () => {
  const { changed, missed } = game.commitHypo(game.mode);
  if (!changed && !missed.length) return;
  afterEdit();
  missed.forEach(showMissEffect);
});

// ---------- タイマー ----------
let runningSince = null;

function timerShouldRun() {
  return game && !game.cleared && !generating && document.visibilityState === 'visible';
}
function pauseTimer() {
  if (runningSince != null && game) game.elapsed += performance.now() - runningSince;
  runningSince = null;
}
function resumeTimer() {
  if (runningSince == null && timerShouldRun()) runningSince = performance.now();
}
function currentElapsed() {
  if (!game) return 0;
  return game.elapsed + (runningSince != null ? performance.now() - runningSince : 0);
}
function fmt(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`;
}
setInterval(() => { timerEl.textContent = fmt(currentElapsed()); }, 250);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') resumeTimer();
  else { pauseTimer(); persist(); }
});
window.addEventListener('pagehide', () => { pauseTimer(); persist(); });

// ---------- 保存 ----------
function persist() {
  if (!game) return;
  const snap = game.toJSON();
  snap.result = game.result || null;
  snap.elapsed = currentElapsed();
  save('current', snap);
}

// ---------- クリア ----------
function onClear() {
  pauseTimer();
  game.cleared = true;
  game.mode = 0;
  const t = game.elapsed;
  const key = String(game.n);
  const prev = best[key];
  const record = prev == null || t < prev;
  if (record) { best[key] = Math.round(t); save('best', best); }
  game.result = { time: t, record, prev: prev ?? null };
  render();
  renderClearPanel();
  persist();
}

function renderClearPanel() {
  const res = game.result || { time: game.elapsed, record: false, prev: best[String(game.n)] ?? null };
  $('clear-time').textContent = fmt(res.time);
  $('clear-misses').textContent = game.misses;
  const el = $('clear-best');
  el.classList.toggle('record', !!res.record);
  el.textContent = res.record ? (res.prev == null ? '· 初クリア！' : '· 新記録！') : (res.prev != null ? `· ベスト ${fmt(res.prev)}` : '');
}

$('btn-next').addEventListener('click', () => newPuzzle());

// ---------- メニュー ----------
function renderBest() {
  const tbl = $('best-table');
  tbl.innerHTML = '';
  for (let n = 5; n <= 10; n++) {
    const tr = document.createElement('tr');
    const t = best[String(n)];
    tr.innerHTML = `<td>${n}×${n}</td><td>${t == null ? '—' : fmt(t)}</td>`;
    tbl.appendChild(tr);
  }
}

// 点の大きさ
function applyMarkStyle() {
  boardEl.classList.toggle('mark-large', settings.markSize === 'large');
}
applyMarkStyle();
$('mark-size').addEventListener('change', (e) => {
  settings.markSize = e.target.value;
  save('settings', settings);
  applyMarkStyle();
});

$('btn-menu').addEventListener('click', () => {
  $('mark-size').value = settings.markSize;
  $('size-select').value = String(settings.size);
  $('auto-cross').checked = settings.autoCross;
  $('theme-select').value = settings.theme;
  renderBest();
  $('menu').showModal();
});
$('size-select').addEventListener('change', (e) => {
  settings.size = Number(e.target.value);
  save('settings', settings);
});
$('btn-new').addEventListener('click', () => { $('menu').close(); newPuzzle(); });
$('auto-cross').addEventListener('change', (e) => {
  settings.autoCross = e.target.checked;
  save('settings', settings);
  if (game) game.autoCross = settings.autoCross;
});
$('btn-reset').addEventListener('click', () => {
  if (!game) return;
  if (!confirm('この盤面を最初からやり直しますか？')) return;
  $('menu').close();
  pauseTimer();
  game.reset();
  game.result = null;
  cells.forEach((el) => (el.dataset.state = ''));
  render();
  resumeTimer();
  persist();
});
$('btn-help').addEventListener('click', () => { $('menu').close(); $('help').showModal(); });
$('btn-help-top').addEventListener('click', () => $('help').showModal());
$('btn-theme').addEventListener('click', () => {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});
$('theme-select').addEventListener('change', (e) => setTheme(e.target.value));
document.querySelectorAll('dialog').forEach((d) => {
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  // 背景タップで閉じる
  d.addEventListener('click', (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
});

// ---------- 起動 ----------
function start() {
  const saved = load('current', null);
  if (saved && saved.regions && saved.layers) {
    try {
      game = Game.fromJSON(saved);
      game.autoCross = settings.autoCross;
      game.result = saved.result || null;
      buildBoard();
      render();
      if (game.cleared) renderClearPanel();
      resumeTimer();
      return;
    } catch { game = null; }
  }
  newPuzzle();
}
start();
