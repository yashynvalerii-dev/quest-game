// Quest Game side of a puzzle page (D-024). The collection's front end (emccpre.js / emcclib.js / emcc.c, upstream)
// runs the puzzle; one hook of ours (tools/puzzles/build.sh) calls Module.qgStatus(status) after every move.
// To the game (postMessage to the parent page, same origin): ready, status (1 — solved), save (the collection's own
// save file — the progress). From the game: load (a saved progress to restore).
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var puzzle = params.get('puzzle') || '';
  if (!/^[a-z]+$/.test(puzzle)) return;
  var labels = {restart: 'Заново', undo: 'Назад', redo: 'Вперёд'};
  document.querySelectorAll('[data-t]').forEach(function (el) { el.textContent = labels[el.dataset.t] || el.textContent; });
  var parentWin = window.parent !== window ? window.parent : null;
  function tell(msg) { msg.qg = 'minigame'; if (parentWin) parentWin.postMessage(msg, location.origin); }

  var ready = false, solved = false, saveTimer = null;
  function currentSave() {
    var get = Module.cwrap('get_save_file', 'number', []);
    var free = Module.cwrap('free_save_file', 'void', ['number']);
    var p = get();
    var text = UTF8ToString(p);
    free(p);
    return text;
  }
  // a phone, not a desk: the puzzle fills the frame (the collection's own resize, as its resize handle does)
  function fit() {
    var menu = document.getElementById('gamemenu'), bar = document.getElementById('statusbar');
    var dpr = window.devicePixelRatio || 1;
    var w = Math.max(120, window.innerWidth - 16);
    var h = Math.max(120, window.innerHeight - (menu ? menu.offsetHeight : 0) - (bar ? bar.offsetHeight : 0) - 24);
    Module.cwrap('resize_puzzle', 'void', ['number', 'number'])(w * dpr, h * dpr);
  }
  function onStatus(status) {
    if (!ready) { ready = true; fit(); window.addEventListener('resize', fit); tell({type: 'ready'}); }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { tell({type: 'save', save: currentSave()}); }, 800);
    if (status === 1 && !solved) { solved = true; tell({type: 'status', status: 1}); }
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || e.source !== parentWin || !e.data || e.data.qg !== 'minigame') return;
    if (e.data.type === 'load' && typeof e.data.save === 'string' && ready) {
      var bytes = new TextEncoder().encode(e.data.save), pos = 0;
      savefile_read_callback = function (buf, len) {
        if (pos + len > bytes.length) return false;
        writeArrayToMemory(bytes.subarray(pos, pos + len), buf);
        pos += len;
        return true;
      };
      Module.cwrap('load_game', 'void', [])();
      savefile_read_callback = null;
    }
  });
  // the scenarist's colours (D-050): the collection's own override <PUZZLE>_COLOUR_<n>=rrggbb (midend.c), passed
  // to its front end the documented way — a JSON <script id="environment"> read by emccpre.js before the puzzle starts
  // the page around the puzzle takes the background; its text stays readable on a dark one
  function page(hex) {
    var n = parseInt(hex, 16), lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    document.documentElement.style.background = document.body.style.background = '#' + hex;
    var bar = document.getElementById('statusbar');
    if (bar) bar.style.color = lum < 0.5 ? '#e8ece9' : '#444';
  }
  var col = params.get('col') || '';
  if (/^\d{1,2}:[0-9a-f]{6}(,\d{1,2}:[0-9a-f]{6}){0,9}$/.test(col)) {
    var env = {};
    col.split(',').forEach(function (pair) { var kv = pair.split(':'); env[puzzle.toUpperCase() + '_COLOUR_' + kv[0]] = kv[1]; if (kv[0] === '0') page(kv[1]); });
    var es = document.createElement('script');
    es.type = 'application/json'; es.id = 'environment'; es.textContent = JSON.stringify(env);
    document.head.appendChild(es);
  }
  var s = document.createElement('script');
  s.src = '../vendor/puzzles/' + puzzle + '.js';
  s.onload = function () { Module.qgStatus = onStatus; };
  document.body.appendChild(s);
})();
