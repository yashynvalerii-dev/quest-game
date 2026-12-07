// Runs the robot check off the page (public/engine/robot-worker.js, D-036): progress, «Стоп», the result.
// Without Worker (tests in Node) — the same robot right here.
import {explore} from '../engine/robot.js';

let next = 0;

/** → {done: Promise<run>, stop()} — a stopped run rejects with {stopped: true, states}. */
export function runRobot(quest, {onProgress = () => {}} = {}) {
  const data = JSON.parse(JSON.stringify(quest)); // what is checked is this very version of the quest
  if (typeof Worker === 'undefined') return {done: Promise.resolve().then(() => explore(data, {onProgress})), stop() {}};
  const id = ++next;
  const worker = new Worker(new URL('../engine/robot-worker.js', import.meta.url), {type: 'module'});
  let states = 0, finish = null;
  const done = new Promise((resolve, reject) => {
    finish = {resolve, reject};
    worker.onmessage = e => {
      const m = e.data || {};
      if (m.id !== id) return;
      if (m.type === 'progress') { states = m.states; onProgress(states); }
      else if (m.type === 'done') { worker.terminate(); resolve(m.run); }
      else if (m.type === 'error') { worker.terminate(); reject(new Error(m.message)); }
    };
    worker.onerror = e => { worker.terminate(); reject(new Error(e.message || 'robot worker')); };
  });
  worker.postMessage({id, quest: data});
  return {done, stop() { worker.terminate(); finish?.reject({stopped: true, states}); }};
}
