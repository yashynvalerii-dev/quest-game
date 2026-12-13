// D-063: the base map pictures of the player's map — carried over from Trip Group (yashynvalerii-dev/trip-group,
// public/js/layers.js, owner's project): only free sources whose terms allow a web app; nothing is pre-cached.
// The scenarist may narrow the choice for a quest (quest.settings.basemaps / basemap): a world renamed by the game
// (D-052) may hide the real labels of the picture.
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const ESRI_ATTR = 'Tiles &copy; <a href="https://www.esri.com">Esri</a> — Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';

/** The ids in the order of the menu. «none» — no picture: our own map of Broker objects only. */
export const BASEMAPS = Object.freeze(['osm', 'topo', 'sat', 'hybrid']);
export const NO_BASEMAP = 'none';

/** The Leaflet layer of a base map (L — the Leaflet namespace). */
export function makeBasemap(L, id) {
  if (id === 'topo') {
    return L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {maxZoom: 20, maxNativeZoom: 17, subdomains: 'abc',
      attribution: `${OSM_ATTR}, SRTM | &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`});
  }
  if (id === 'sat') return L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {maxZoom: 20, maxNativeZoom: 19, attribution: ESRI_ATTR});
  if (id === 'hybrid') {
    return L.layerGroup([
      L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {maxZoom: 20, maxNativeZoom: 19, attribution: ESRI_ATTR}),
      L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, {maxZoom: 20, maxNativeZoom: 19}),
      L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, {maxZoom: 20, maxNativeZoom: 19}),
    ]);
  }
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 20, maxNativeZoom: 19, attribution: OSM_ATTR});
}

/** The base maps this quest allows (the scenarist's list, else all; narrowed by the scenario now) and its default. */
export function allowedBasemaps(quest, scenario = null) {
  const list = Array.isArray(quest?.settings?.basemaps) ? quest.settings.basemaps.filter(id => BASEMAPS.includes(id)) : [];
  let allowed = list.length ? list : [...BASEMAPS];
  // D-065: the scenario narrows it for a while (mapBasemaps) — never wider than the quest allows
  if (Array.isArray(scenario) && scenario.some(id => allowed.includes(id))) allowed = allowed.filter(id => scenario.includes(id));
  const def = allowed.includes(quest?.settings?.basemap) ? quest.settings.basemap : allowed[0];
  return {allowed, def};
}

/** The picture to show: the player's choice when allowed (quest and scenario), else the default; «none» stays. */
export function pickBasemap(quest, chosen, scenario = null) {
  if (chosen === NO_BASEMAP) return NO_BASEMAP;
  const {allowed, def} = allowedBasemaps(quest, scenario);
  return allowed.includes(chosen) ? chosen : def;
}
