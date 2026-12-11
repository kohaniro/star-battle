// localStorage の読み書き（使えない環境でも落ちないようにする）
const PREFIX = 'hitotsubi:v1:';

export function load(key, fallback) {
  try {
    const s = localStorage.getItem(PREFIX + key);
    return s == null ? fallback : JSON.parse(s);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* 容量超過などは無視 */
  }
}
