// The fog of war on a Leaflet map (Free Play stage 3): darkness over the map with the known cells cut out —
// explored fully open, seen mostly open, inferred a little (STALKER GPS mask alphas 1.0 / 0.63 / 0.22, b0162).
// A canvas grid layer: it redraws only when the player's knowledge changed. Used by the player's map.
import {FOG, KNOWLEDGE, fogCells} from '../engine/fog.js';

const OPEN = {[KNOWLEDGE.EXPLORED]: 1, [KNOWLEDGE.SEEN]: 0.63, [KNOWLEDGE.INFERRED]: 0.22};
const DARK = 'rgba(8, 18, 11, 0.86)';

export function createFogLayer(L, map, {pane = 'pmap-fog', zIndex = 410} = {}) {
  if (!map.getPane(pane)) { map.createPane(pane).style.zIndex = String(zIndex); map.getPane(pane).style.pointerEvents = 'none'; }
  let cells = [], sig = '';
  const Layer = L.GridLayer.extend({
    createTile(coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x; tile.height = size.y;
      const g = tile.getContext('2d');
      g.fillStyle = DARK;
      g.fillRect(0, 0, size.x, size.y);
      const nw = coords.scaleBy(size);
      const zoom = coords.z;
      g.globalCompositeOperation = 'destination-out';
      for (const c of cells) {
        const a = map.project([c.lat, c.lon], zoom).subtract(nw);
        const b = map.project([c.lat + c.dLat, c.lon + c.dLon], zoom).subtract(nw);
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x) + 0.6, h = Math.abs(b.y - a.y) + 0.6;
        if (x > size.x || y > size.y || x + w < 0 || y + h < 0) continue;
        g.fillStyle = `rgba(0,0,0,${OPEN[c.rank] || 0})`;
        g.fillRect(x, y, w, h);
      }
      return tile;
    },
  });
  const layer = new Layer({pane, opacity: 1, updateWhenIdle: true, keepBuffer: 1});
  return {
    /** fog — st.fog of the player (or null / off → no layer) */
    set(fog) {
      const on = Boolean(fog?.on);
      const ranks = on ? Object.values(fog.cells || {}) : [];
      const next = on ? `${ranks.length}|${ranks.reduce((s, r) => s + r, 0)}|${fog.origin?.lat}` : 'off';
      if (next === sig) return;
      sig = next;
      if (!on) { if (map.hasLayer(layer)) layer.remove(); return; }
      const dLat = FOG.cellM / 6378137 * 180 / Math.PI;
      cells = fogCells(fog).map(c => ({...c, dLat, dLon: dLat / Math.cos(c.lat * Math.PI / 180)}));
      if (!map.hasLayer(layer)) layer.addTo(map); else layer.redraw();
    },
  };
}
