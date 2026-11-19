// Plain "truth" look of the object map in the constructor: what each OSM kind looks like. The game's own style
// (renamed, recoloured) will be a separate layer on top (owner decision 2026-11-19). Pure data — tested.

const AREAS = {
  landuse: {fillColor: '#e7e2d6', color: '#c9c1ad', weight: 0.6, fillOpacity: 0.55},
  paved: {fillColor: '#e3e1dd', color: '#b4b0a8', weight: 0.8, fillOpacity: 0.7},
  green: {fillColor: '#bfe0a6', color: '#86b86a', weight: 0.8, fillOpacity: 0.75},
  water: {fillColor: '#a8d2ee', color: '#5fa6d4', weight: 1, fillOpacity: 0.85},
  building: {fillColor: '#d8c8b2', color: '#8f7c64', weight: 1, fillOpacity: 0.95},
};
const LINES = {
  road: {color: '#e09a2c', weight: 6},
  street: {color: '#a59d8c', weight: 4},
  path: {color: '#b8562e', weight: 2, dashArray: '5 3'},
  rail: {color: '#4b4b4b', weight: 2, dashArray: '9 4'},
  waterway: {color: '#3f88c5', weight: 2.5},
  greenline: {color: '#5a9a45', weight: 3},
  barrier: {color: '#6e5f4e', weight: 1.4},
  power: {color: '#8a8a8a', weight: 1, dashArray: '2 4'},
  line: {color: '#8d8d8d', weight: 1.2},
};
const POINTS = {
  tree: {radius: 3.5, color: '#2f7a2c', fillColor: '#5fae4f', weight: 1, fillOpacity: 0.9},
  entrance: {radius: 3, color: '#a3271a', fillColor: '#e0533f', weight: 1, fillOpacity: 0.95},
  minor: {radius: 2.5, color: '#6f6f6f', fillColor: '#b9b9b9', weight: 1, fillOpacity: 0.9},
  poi: {radius: 4.5, color: '#4c3580', fillColor: '#8a6cc9', weight: 1.2, fillOpacity: 0.95},
};

export const KINDS = Object.freeze({area: Object.keys(AREAS), line: Object.keys(LINES), point: Object.keys(POINTS)});

/**
 * Leaflet path options for an object. overlay = the plain OSM map is shown underneath, so areas get thin fills
 * and the real map stays readable. state: '' | 'hover' | 'selected'.
 */
export function styleFor(o, {overlay = false, state = ''} = {}) {
  let s;
  if (o.shape === 'point') s = {...(POINTS[o.kind] || POINTS.poi)};
  else if (o.shape === 'line') s = {...(LINES[o.kind] || LINES.line), fill: false, lineCap: 'round', lineJoin: 'round'};
  else {
    s = {...(AREAS[o.kind] || AREAS.landuse)};
    if (overlay) s.fillOpacity = o.kind === 'building' ? 0.35 : 0.18;
  }
  if (state === 'hover') {
    s.color = '#14231c';
    s.weight = Math.max(2, (s.weight || 1) + 1.5);
    if (o.shape !== 'line') s.fillOpacity = Math.min(1, (s.fillOpacity ?? 0.5) + 0.15);
  } else if (state === 'selected') {
    s.color = '#d0021b';
    s.weight = Math.max(3, (s.weight || 1) + 2.5);
    s.dashArray = null;
    if (o.shape !== 'line') { s.fillColor = '#ff6b5a'; s.fillOpacity = 0.45; }
  }
  return s;
}
