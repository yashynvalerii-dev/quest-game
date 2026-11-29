// Leaflet glue for public/map/text.js: one canvas over the map, redrawn after every move and zoom.
// Game texts: bold, larger, own colour; real names: smaller, quiet; all with a white halo so they read on any map.
import {placeTexts} from './text.js';

const STYLE = {
  label: {size: 15, weight: '700', style: 'normal', color: '#6a1b86'},
  game: {size: 15, weight: '700', style: 'normal', color: '#6a1b86'},
  street: {size: 12, weight: '400', style: 'italic', color: '#33413a'},
  place: {size: 12, weight: '600', style: 'normal', color: '#24302a'},
  house: {size: 10, weight: '400', style: 'normal', color: '#5b5b5b'},
};
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** scale — text size multiplier (the player's size setting, step 3). obstacles() → px boxes texts keep away from. */
export function createTextLayer(L, map, {pane = 'qg-texts', zIndex = 595, scale = 1, obstacles = () => []} = {}) {
  if (!map.getPane(pane)) map.createPane(pane).style.zIndex = String(zIndex);
  const box = map.getPane(pane);
  box.style.pointerEvents = 'none';
  const canvas = L.DomUtil.create('canvas', 'qg-texts', box);
  const ctx = canvas.getContext('2d');
  let game = [];
  let real = [];
  let showReal = true;
  let placed = [];

  const font = kind => { const s = STYLE[kind]; return `${s.style} ${s.weight} ${Math.round(s.size * scale)}px ${FONT}`; };
  const widths = new Map();
  const width = (text, kind) => {
    const k = `${kind}\u0000${text}`;
    if (!widths.has(k)) { ctx.font = font(kind); widths.set(k, ctx.measureText(text).width); }
    return widths.get(k);
  };

  function draw() {
    const size = map.getSize();
    const dpr = globalThis.devicePixelRatio || 1;
    canvas.width = Math.round(size.x * dpr); canvas.height = Math.round(size.y * dpr);
    canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`;
    L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    placed = placeTexts([...game, ...real], {
      zoom: map.getZoom(), w: size.x, h: size.y, real: showReal,
      toPx: ([lat, lon]) => { const p = map.latLngToContainerPoint([lat, lon]); return [p.x, p.y]; },
      width, height: kind => Math.round(STYLE[kind].size * scale * 1.2),
      obstacles: obstacles().map(b => ({...b, game: true})),
    });
    const count = {};
    for (const p of placed) count[p.kind] = (count[p.kind] || 0) + 1;
    canvas.dataset.placed = JSON.stringify(count); // for checks: how many texts of each kind are drawn
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const p of placed) {
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.angle);
      ctx.font = font(p.kind);
      ctx.lineWidth = p.kind === 'game' || p.kind === 'label' ? 4 : 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText(p.text, 0, 0);
      ctx.fillStyle = STYLE[p.kind].color;
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
  }
  let frame = 0;
  const redraw = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
  // During the zoom animation the old picture would slide wrongly: hide it, draw again when the zoom ends.
  map.on('zoomstart', () => { canvas.style.visibility = 'hidden'; });
  map.on('zoomend', () => { canvas.style.visibility = ''; });
  map.on('moveend resize viewreset', redraw);
  redraw();

  return {
    /** Scenario texts (gameTexts) — always shown. */
    setGame(list) { game = list || []; redraw(); },
    /** Real names (realTexts) — shown when on. */
    setReal(list) { real = list || []; redraw(); },
    setShowReal(on) { showReal = Boolean(on); redraw(); },
    setScale(s) { scale = s; widths.clear(); redraw(); },
    redraw,
    /** What is drawn now (for checks): [{text, kind}] */
    get placed() { return placed.map(({text, kind}) => ({text, kind})); },
  };
}
