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
  // What the map page shows survives a Deploy (Node-RED recreates the block, not the palette): per qg map block id.
  const pages = new Map();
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
    // What the open map page already has, kept per block id at palette level (Deploy recreates the block, not the
    // palette): the Broker objects overlay (sent once per page — replacing an overlay in web-worldmap 5.9.2 detaches
    // its checkbox) and the names of quest items drawn (deleted by name when gone).
    // hidden: layers the user switched off (worldmap in "layer" events); everDrawn: some map tab got our picture.
    // tokens: one-time marks in the reload link — a page opened by it is fresh, not a reconnect.
    if (!pages.has(node.id)) pages.set(node.id, {objectsArea: null, drawn: {}, hidden: new Set(), everDrawn: false, tokens: new Set()});
    const page = pages.get(node.id);
    const startedAt = Date.now();
    node.sent = 0;
    const send = msg => { node.sent += 1; node.send(msg); };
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
    /** session: a freshly connected tab gets everything, only it (web-worldmap: msg._sessionid); else only what changed. */
    node.drawObjects = async (session = null) => {
      try {
        const m = await lib;
        const loaded = await loadObjects();
        if (!loaded) return;
        const {geo, view} = loaded;
        if (session || page.objectsArea !== area) {
          const to = session ? {_sessionid: session} : {};
          send({...to, payload: {command: {map: {overlay: m.LAYERS.objects, geojson: geo, clickable: true,
            opt: {style: m.styleSource(), pointToLayer: m.POINT_SOURCE, onEachFeature: m.eachFeatureSource()}}}}});
          if (view) send({...to, payload: {command: {layer: 'OSM', ...view}}});
          if (!session) page.objectsArea = area;
        }
        status('green', `${area}: ${geo.features.length} объектов`);
        node.info = {area, objects: geo.features.length, error: ''};
      } catch (e) {
        status('red', `Broker: ${e.message}`);
        node.info = {area, objects: 0, error: e.message};
        node.warn(`Broker area "${area}": ${e.message}`);
      }
    };
    node.drawPlan = async (plan, session = null) => {
      const m = await lib;
      if (session) { // a new tab: all current items, to it only; the other tabs keep theirs
        const {messages} = m.planMessages(plan || m.planFrom(configs()), {});
        for (const msg of messages) send({...msg, _sessionid: session});
        return;
      }
      const src = plan ? 'editor' : 'runtime';
      const p = plan || m.planFrom(configs());
      const {messages, drawn} = m.planMessages(p, page.drawn);
      for (const msg of messages) send(msg);
      page.drawn = drawn;
      node.lastPlan = {src, at: new Date().toISOString(), quests: p.quests.map(q => `${q.layer}: ${q.tasks.length}`), configs: plan ? null : configs().length};
    };
    const highlight = async (m, click, s) => send({payload: m.selectedItems(click, s)});

    node.on('input', async (msg, send_, done) => {
      try {
        const p = msg.payload || {};
        const m = await lib;
        node.events = (node.events || 0) + 1;
        if (p.action === 'dellayer' && p.name) page.hidden.add(p.name);
        else if (p.action === 'addlayer' && p.name) page.hidden.delete(p.name);
        else if (p.action === 'connected') {
          const session = msg._sessionid || null;
          // A tab that reconnects right after Deploy (web-worldmap restarted) still has our drawings, but web-worldmap
          // wiped its layer menu on reconnect (init: overlays = {}) — drawing again would double them, and the menu
          // cannot be rebuilt by commands. So that tab is asked to reload; a fresh tab gets the full picture.
          const token = p.parameters?.qg;
          const fresh = token && page.tokens.delete(token);
          if (!fresh && page.everDrawn && Date.now() - startedAt < RECONNECT_MS) {
            const t = Math.random().toString(36).slice(2, 10);
            page.tokens.add(t);
            send({...(session ? {_sessionid: session} : {}), payload: {command: {showdialog: RED._('node-red-contrib-quest-game/quest-game:map.reload', {token: t})}}});
          } else {
            if (!session) { page.objectsArea = null; page.drawn = {}; } // no tab id: draw for everybody
            await node.drawObjects(session);
            await node.drawPlan(null, session);
            const off = [...page.hidden];
            if (off.length) send({...(session ? {_sessionid: session} : {}), payload: {command: {hidelayer: off}}});
            page.everDrawn = true;
          }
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
    // After Deploy / start: the open tabs keep their layers; only changed items are sent. The objects overlay is sent
    // only when no tab has this area yet (first start or a new area).
    setTimeout(() => { node.drawObjects().then(() => node.drawPlan()); }, 500);
    const RECONNECT_MS = 8000; // web-worldmap retries the socket every 2.5 s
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
    res.json([...maps].map(m => ({sent: m.sent || 0, events: m.events || 0, lastPlan: m.lastPlan || null})));
  });
  RED.httpAdmin.get('/qg-map/areas', RED.auth.needsPermission('flows.read'), async (req, res) => {
    try { res.json(await (await lib).listAreas()); } catch (e) { res.status(502).json({error: e.message}); }
  });
};
