// Night mode of the player's screen (owner 2026-12-22): «Авто / День / Ночь (серая) / Ночь (чёрная)» in the map's gear.
// The grey night follows Google Maps' night mode and Material Design's dark theme (dark grey surfaces, softened white
// text); the black one is the player's own choice (true black, dimmer text) for filming in the dark. «Авто» switches by
// the sun at the player's own position, as Google Maps and Waze do: the sun's altitude from SunCalc (BSD-2, Agafonkin).
import {getPosition} from '../vendor/suncalc/suncalc.js';

export const THEMES = Object.freeze(['auto', 'day', 'grey', 'black']);
/** Below this apparent altitude of the sun (degrees) it is night for «Авто» — just after sunset. */
export const SUNSET_ALTITUDE = -0.5;

/** Is it night at this place and time? null without a place (the caller falls back to the phone's own dark mode). */
export function isNight(at, lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return getPosition(new Date(at), lat, lon).altitude < SUNSET_ALTITUDE;
}

/** The theme to show: 'day' | 'grey' | 'black'. «Авто» → the grey night after sunset (the phone's dark mode without GPS). */
export function themeNow(pref, {at = Date.now(), lat, lon, prefersDark = false} = {}) {
  if (pref === 'day' || pref === 'grey' || pref === 'black') return pref;
  const night = isNight(at, lat, lon);
  return (night ?? prefersDark) ? 'grey' : 'day';
}
