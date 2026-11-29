// Quest Game palette for Node-RED. The quest blocks only describe a quest: Node-RED is the window for drawing its
// logic (owner 2026-11-21) and its places (owner 2026-11-22). They do nothing at runtime — the scheme is exported
// and loaded into Quest Game, which converts it to quest format v2 (public/quest/nodered.js) and checks it.
// qg map is the one working block: between "worldmap in" and "worldmap" (node-red-contrib-web-worldmap) it shows the
// Broker area, remembers the object or spot clicked last (the task window takes it from there) and draws the
// quest's points, player names and labels.
module.exports = function (RED) {
  for (const type of ['qg-quest', 'qg-task', 'qg-choice', 'qg-parallel', 'qg-message', 'qg-finish']) {
    RED.nodes.registerType(type, function QuestGameBlock(config) {
      RED.nodes.createNode(this, config);
    });
  }

  const lib = import('./lib/qgmap.js');
  const checker = import('./lib/qgcheck.js');
  let selection = null;
  const maps = new Set();
  const configs = () => {
    const out = [];
    RED.nodes.eachNode(n => { if (n.type === 'qg-task' || n.type === 'qg-quest') out.push(n); });
    return out;
  };

  function QgMap(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const area = String(config.area || '').trim();
    let features = null;
    let lastGeoAt = 0;
    let fitted = false;
    // Layers the user switched off in the map's layer menu (worldmap in sends addlayer/dellayer when its events
    // include "layer"): every redraw keeps them off (scenario department 29.11).
    const hidden = new Set();
    // Our own "hide" makes the map report dellayer too; those reports are not the user's choice and are skipped.
    const ownHides = new Map(); // name → how many of our hides are still to be reported
    const shown = new Set();    // overlays that are on the page's map now (only those report a hide)
    node.sent = 0;
    const send = msg => { node.sent += 1; node.send(msg); };
    // Replace an overlay in web-worldmap 5.9.2: replacing in place loses its checkbox in the layer menu, and
    // "delete" alone drops it from the menu but leaves it ON the map (scenario department 29.11: selections piled
    // up). So: hide (really removes it from the map) → delete (menu) → add (with the visibility the user chose).
    const removeOverlay = names => {
      for (const n of names) if (shown.has(n)) { ownHides.set(n, (ownHides.get(n) || 0) + 1); shown.delete(n); }
      send({payload: {command: {hidelayer: names}}});
      send({payload: {command: {map: {delete: names}}}});
    };
    const overlay = (name, geojson, opt, extra = {}) => {
      removeOverlay([name]);
      send({payload: {command: {map: {overlay: name, geojson, opt, clickable: false, visible: !hidden.has(name), ...extra}}}});
      if (!hidden.has(name)) shown.add(name);
    };
    node.removeOverlay = removeOverlay;
    maps.add(node);

    const status = (fill, text) => node.status({fill, shape: 'dot', text});
    const loadObjects = async () => {
      if (!area) { status('yellow', 'участок не задан'); return null; }
      if (!features) {
        status('blue', 'загрузка Broker…');
        const m = await lib;
        features = m.loadArea(area).catch(e => { features = null; throw e; });
      }
      return features;
    };
    node.drawObjects = async () => {
      try {
        const m = await lib;
        const loaded = await loadObjects();
        if (!loaded) return;
        const {geo, view} = loaded;
        overlay(m.LAYERS.objects, geo, {style: m.styleSource(), pointToLayer: m.POINT_SOURCE, onEachFeature: m.eachFeatureSource()}, {clickable: true});
        if (!fitted && view) send({payload: {command: {layer: 'OSM', ...view}}});
        fitted = true;
        status('green', `${area}: ${geo.features.length} объектов`);
        node.info = {area, objects: geo.features.length, error: ''};
      } catch (e) {
        status('red', `Broker: ${e.message}`);
        node.info = {area, objects: 0, error: e.message};
        node.warn(`Broker area "${area}": ${e.message}`);
      }
    };
    let drawnLayers = [];
    node.drawPlan = async plan => {
      const m = await lib;
      const p = plan || m.planFrom(configs());
      const msgs = m.planMessages(p, drawnLayers, hidden);
      const drop = msgs[0]?.payload?.command?.map?.delete;
      if (drop) removeOverlay(drop);
      for (const msg of drop ? msgs.slice(1) : msgs) {
        send(msg);
        const o = msg.payload?.command?.map;
        if (o?.overlay && o.visible !== false) shown.add(o.overlay);
      }
      drawnLayers = p.quests.map(q => q.layer);
    };
    // «Выбрано»: the clicked object (or spot) and its name, one overlay.
    const highlight = async (m, p, s) => overlay(m.LAYERS.selected, m.selectedGeo(p, s), m.SELECTED_OPT);

    node.on('input', async (msg, send, done) => {
      try {
        const p = msg.payload || {};
        const m = await lib;
        node.events = (node.events || 0) + 1;
        if (p.action === 'dellayer' && p.name && ownHides.get(p.name)) ownHides.set(p.name, ownHides.get(p.name) - 1);
        else if (p.action === 'dellayer' && p.name) { hidden.add(p.name); shown.delete(p.name); }
        else if (p.action === 'addlayer' && p.name) { hidden.delete(p.name); shown.add(p.name); }
        else if (p.action === 'connected') {
          shown.clear(); // a fresh page has none of our overlays yet
          ownHides.clear();
          fitted = false;
          await node.drawObjects();
          await node.drawPlan();
        } else if (p.action === 'clickgeo' && p.name === m.LAYERS.objects) {
          const s = m.selectionFromClick(p);
          if (s) {
            selection = {...s, at: Date.now()};
            lastGeoAt = Date.now();
            await highlight(m, p, s);
          }
        } else if (p.action === 'click' && Date.now() - lastGeoAt > 700) {
          // A click on an object also reaches the map; only a click on an empty spot selects a point.
          const s = m.selectionFromPoint(p);
          if (s) {
            selection = {...s, at: Date.now()};
            await highlight(m, null, s);
          }
        }
        done();
      } catch (e) { done(e); }
    });
    node.on('close', () => maps.delete(node));
    setTimeout(() => { node.drawObjects().then(() => node.drawPlan()); }, 500); // after deploy
  }
  RED.nodes.registerType('qg-map', QgMap);

  // The task / quest windows ask for the last selection and redraw the plan right after Done (no Deploy needed).
  RED.httpAdmin.get('/qg-map/selection', RED.auth.needsPermission('flows.read'), (req, res) => res.json(selection || {}));
  RED.httpAdmin.post('/qg-map/draw', RED.auth.needsPermission('flows.write'), async (req, res) => {
    try {
      const m = await lib;
      const plan = m.planFrom(Array.isArray(req.body?.nodes) ? req.body.nodes : []);
      for (const map of maps) await map.drawPlan(plan);
      res.json({maps: maps.size, quests: plan.quests.map(q => ({layer: q.layer, tasks: q.tasks.length}))});
    } catch (e) { res.status(500).json({error: e.message}); }
  });
  // «Проверить квест»: the editor sends its current scheme (no Deploy needed) and gets problems per block.
  RED.httpAdmin.post('/qg/check', RED.auth.needsPermission('flows.read'), async (req, res) => {
    try {
      const result = (await checker).checkScheme(Array.isArray(req.body?.nodes) ? req.body.nodes : []);
      result.maps = [...maps].map(m => m.info || {area: '', objects: 0, error: 'карта ещё не загружена'});
      res.json(result);
    } catch (e) { res.status(500).json({error: e.message}); }
  });
  // For checks: how much each map block has sent and received (scenario department 29.11: "a message every second").
  RED.httpAdmin.get('/qg-map/stats', RED.auth.needsPermission('flows.read'), (req, res) => {
    res.json([...maps].map(m => ({sent: m.sent || 0, events: m.events || 0})));
  });
  RED.httpAdmin.get('/qg-map/areas', RED.auth.needsPermission('flows.read'), async (req, res) => {
    try { res.json(await (await lib).listAreas()); } catch (e) { res.status(502).json({error: e.message}); }
  });
};
