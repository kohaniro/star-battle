// 盤面生成を UI スレッドの外で行う
import { generate } from './generator.js';

self.onmessage = (e) => {
  const { id, n, seed } = e.data;
  try {
    const p = generate(n, seed);
    self.postMessage({ id, puzzle: { n: p.n, seed: p.seed, regions: p.regions, solution: p.solution } });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
