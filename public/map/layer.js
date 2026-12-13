// Leaflet glue for the object map: draws public/map/osm.js objects on one canvas, in their order (the last drawn
// wins a click), with hover and selection. Objects live in their own pane under the task pins and circles.
import {styleFor} from './style.js';

export const OBJECTS_MIN_ZOOM = 14; // below this the area is a smear of thousands of shapes

export function createObjectLayer(L, map, {onHover = () => {}, onPick = () => {}, interactive = true, pane = 'qg-objects', minZoom = OBJECTS_MIN_ZOOM} = {}) {
  if (!map.getPane(pane)) map.createPane(pane).style.zIndex = '350';
  const renderer = L.canvas({pane, padding: 0.3, tolerance: 4});
  const group = L.layerGroup();
  const layers = new Map(); // key → {o, layer}
  let overlay = false;
  let visible = false;
  let hovered = null;
  let selected = null;

  const state = key => (key === selected ? 'selected' : key === hovered ? 'hover' : '');
  const restyle = key => {
    const it = layers.get(key);
    if (it) it.layer.setStyle(styleFor(it.o, {overlay, state: state(key)}));
  };

  function make(o) {
    // bubblingMouseEvents: false — a click on an object never reaches the map (the map click adds a task).
    const opts = {...styleFor(o, {overlay}), renderer, pane, interactive, bubblingMouseEvents: !interactive};
    const layer = o.shape === 'point' ? L.circleMarker(o.latlngs, opts)
      : o.shape === 'line' ? L.polyline(o.latlngs, opts) : L.polygon(o.latlngs, opts);
    if (!interactive) return layer; // the lab: clicks go to the map (walk there), objects are only scenery
    layer.on('mouseover', () => { hovered = o.key; restyle(o.key); onHover(o); });
    layer.on('mouseout', () => { if (hovered === o.key) hovered = null; restyle(o.key); onHover(null); });
    layer.on('click', e => onPick(o, e.latlng));
    return layer;
  }

  function sync() {
    const want = visible && map.getZoom() >= minZoom;
    if (want && !map.hasLayer(group)) group.addTo(map);
    if (!want && map.hasLayer(group)) group.remove();
    // a hidden layer's canvas stays in its pane and would catch the clicks meant for the layers under it (D-066)
    map.getPane(pane).style.display = want ? '' : 'none';
  }
  map.on('zoomend', sync);

  return {
    /** Replace everything with these objects (already in drawing order). */
    setObjects(objects) {
      group.clearLayers();
      layers.clear();
      hovered = null;
      for (const o of objects) {
        const layer = make(o);
        layers.set(o.key, {o, layer});
        group.addLayer(layer);
      }
      if (selected && !layers.has(selected)) selected = null;
      sync();
    },
    setVisible(on) { visible = Boolean(on); sync(); },
    setOverlay(on) {
      overlay = Boolean(on);
      for (const key of layers.keys()) restyle(key);
    },
    select(key) {
      const before = selected;
      selected = key && layers.has(key) ? key : null;
      if (before) restyle(before);
      if (selected) restyle(selected);
    },
    get selected() { return selected; },
    get count() { return layers.size; },
    get shown() { return map.hasLayer(group); },
  };
}
