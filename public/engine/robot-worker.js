// The robot check in a background thread (owner 2026-12-07, D-036): as game engines bake and build in the background,
// the page never freezes while the robot plays hundreds of states. Messages: {id, quest} in; {id, type: 'progress',
// states} and {id, type: 'done', run} | {id, type: 'error', message} out. The page stops a run by terminating the worker.
import {explore} from './robot.js';

self.onmessage = e => {
  const {id, quest} = e.data || {};
  let last = 0;
  try {
    const run = explore(quest, {onProgress: states => {
      const now = Date.now();
      if (now - last > 200) { last = now; self.postMessage({id, type: 'progress', states}); }
    }});
    self.postMessage({id, type: 'done', run});
  } catch (err) {
    self.postMessage({id, type: 'error', message: String(err?.message || err)});
  }
};
