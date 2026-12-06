// The phone's compass for the navigation arrow. Taken from Radar Fox (our own field-tested SensorService, 2026-10/11):
// «deviceorientationabsolute» first, then «deviceorientation»; iOS gives webkitCompassHeading, Android an absolute
// alpha (heading = 360 − alpha). iOS asks permission on a touch. Here a short circular smoothing is added so the arrow
// does not shake. No compass → heading stays null and the arrow points north-up (the screen says so).
const norm = v => ((v % 360) + 360) % 360;
let heading = null;
let started = false;
const listeners = new Set();

function onOrientation(event) {
  let h = null;
  if (Number.isFinite(event.webkitCompassHeading)) h = event.webkitCompassHeading;
  else if (Number.isFinite(event.alpha) && event.absolute === true) h = norm(360 - event.alpha);
  if (!Number.isFinite(h)) return;
  // circular smoothing: move a third of the way along the shorter arc
  heading = heading === null ? h : norm(heading + ((((h - heading) % 360) + 540) % 360 - 180) / 3);
  for (const f of listeners) f(heading);
}

/** Start listening (once); on iOS the first touch asks for permission. */
export function startCompass() {
  if (started || !('DeviceOrientationEvent' in globalThis)) return;
  started = true;
  globalThis.addEventListener('deviceorientationabsolute', onOrientation, true);
  globalThis.addEventListener('deviceorientation', onOrientation, true);
  const ask = globalThis.DeviceOrientationEvent?.requestPermission;
  if (typeof ask === 'function') globalThis.document?.addEventListener('pointerdown', () => { ask.call(globalThis.DeviceOrientationEvent).catch(() => {}); }, {once: true});
}
export const compassHeading = () => heading;
export function onHeading(f) { listeners.add(f); return () => listeners.delete(f); }
