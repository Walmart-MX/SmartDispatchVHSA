/**
 * utils/timeout.js
 * Una espera con tope: si `promise` no contesta en `ms`, falla diciendo QUÉ no respondió. Sirve para que una
 * pantalla nunca quede muda esperando a algo del navegador que se atoró (p. ej. IndexedDB).
 */
export function withTimeout(promise, ms, what) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} no respondió en ${ms / 1000} s`)), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}
