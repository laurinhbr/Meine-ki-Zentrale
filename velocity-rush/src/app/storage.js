/**
 * Speichern im Browser (localStorage). In manchen Umgebungen ist der Zugriff
 * gesperrt – dann wird still im Arbeitsspeicher weitergearbeitet.
 */
const memory = new Map();
const PREFIX = 'velocity-rush:';

export function load(key, fallback) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw != null) return JSON.parse(raw);
  } catch (e) { /* gesperrt oder kaputt */ }
  return memory.has(key) ? memory.get(key) : fallback;
}

export function save(key, value) {
  memory.set(key, value);
  try { window.localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) { /* ignorieren */ }
}

export function remove(key) {
  memory.delete(key);
  try { window.localStorage.removeItem(PREFIX + key); } catch (e) { /* ignorieren */ }
}
