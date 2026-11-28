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
        node.send({payload: {command: {map: {overlay: m.LAYERS.objects, geojson: geo, clickable: true,
          opt: {style: m.styleSource(), pointToLayer: m.POINT_SOURCE, onEachFeature: m.eachFeatureSource()}}}}});
        if (!fitted && view) node.send({payload: {command: {layer: 'OSM', ...view}}});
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
      for (const msg of m.planMessages(p, drawnLayers)) node.send(msg);
      drawnLayers = p.quests.map(q => q.layer);
    };
    const highlight = async (m, p) => {
      const geo = p ? {type: 'Feature', geometry: p.geometry, properties: {}} : {type: 'FeatureCollection', features: []};
      node.send({payload: {command: {map: {overlay: m.LAYERS.selected, geojson: geo, clickable: false,
        opt: {style: 'function () { return {color: "#d0021b", weight: 4, fillColor: "#ff6b5a", fillOpacity: 0.35}; }'}}}}});
    };

    node.on('input', async (msg, send, done) => {
      try {
        const p = msg.payload || {};
        const m = await lib;
        if (p.action === 'connected') {
          fitted = false;
          await node.drawObjects();
          await node.drawPlan();
        } else if (p.action === 'clickgeo' && p.name === m.LAYERS.objects) {
          const s = m.selectionFromClick(p);
          if (s) {
            selection = {...s, at: Date.now()};
            lastGeoAt = Date.now();
            await highlight(m, p);
            node.send({payload: {name: 'qg-selected', lat: s.lat, lon: s.lon, layer: m.LAYERS.selected, icon: 'fa-crosshairs',
              iconColor: '#d0021b', label: s.name || s.type || s.brokerId}});
          }
        } else if (p.action === 'click' && Date.now() - lastGeoAt > 700) {
          // A click on an object also reaches the map; only a click on an empty spot selects a point.
          const s = m.selectionFromPoint(p);
          if (s) {
            selection = {...s, at: Date.now()};
            await highlight(m, null);
            node.send({payload: {name: 'qg-selected', lat: s.lat, lon: s.lon, layer: m.LAYERS.selected, icon: 'fa-crosshairs',
              iconColor: '#d0021b', label: 'точка'}});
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
  RED.httpAdmin.get('/qg-map/areas', RED.auth.needsPermission('flows.read'), async (req, res) => {
    try { res.json(await (await lib).listAreas()); } catch (e) { res.status(502).json({error: e.message}); }
  });
};
