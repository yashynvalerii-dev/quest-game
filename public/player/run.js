// A playthrough (D-053): its id and the seed of its random stream, drawn from the browser's crypto source
// (crypto.getRandomValues — unpredictable, the standard seed source on the web). Used on a new game and «Начать заново».
import {randomId} from '../quest/edit.js';

export function newRun(randomBytes = n => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  const b = randomBytes(4);
  return {id: randomId('r-', 8, randomBytes), seed: ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0};
}
