# Библиотеки и проверенные решения

Принцип владельца (2026-11-30): **прежде чем изобретать своё — ищем готовое бесплатное решение и адаптируем.**
Только свободные лицензии (MIT, BSD, Apache, ISC); GPL в сайт не берём. Лицензии — по сведениям на дату записи,
перед подключением сверяются с проектом. В сайт файлы кладутся в `public/vendor` (или CDN с точной версией, как Leaflet).

## Уже используются
| Что | Лицензия | Где у нас |
|---|---|---|
| Leaflet 1.9.4 | BSD-2 | все карты (CDN unpkg) |
| Firebase JS SDK 13.1.0 | Apache 2.0 | вход, облако (CDN Google) |
| GameGIS Broker client 1.9.0 | свой (Broker) | `public/vendor/gamegis-client.js` |
| Microsoft Fluent Emoji (Flat, 1595 SVG) | MIT | `public/assets/emoji/` + `public/ui/emoji-map.js`, каталог `public/editor/emoji-catalog.js` — значки картинками (владелец 2026-12-06) |
| Kenney Interface Sounds (100 звуков, mp3 64 кбит/с) | CC0 | `public/assets/sounds/` + `public/engine/sounds.js`, проигрыватель `public/ui/sounds.js` (Web Audio) — звуки интерфейса (владелец 2026-12-06) |
| inkjs 2.4.0 (ES-модуль `ink-full.js`: движок + компилятор Ink) | MIT | `public/vendor/inkjs/`, обёртка `public/engine/dialog.js` — диалоги персонажей (владелец 2026-12-06: «Да, Ink»). Взят из npm через временный workflow (npm недоступен из песочницы) |
| CodeMirror 6 (codemirror 6.0.2, theme-one-dark 6.1.3, @codemirror/view 6.44.3, state 6.7.6, lang-javascript 6.2.5, autocomplete 6.20.4, lint 6.9.8, search 6.7.3; Lezer) | MIT | редактор кода сценария — `public/vendor/codemirror/codemirror.js` (один ES-модуль, лицензии в `LICENSE.txt`, версии в `BUILD.txt`), обёртка `public/editor/code-editor.js`, подсказки `public/editor/code-assist.js`; собирается workflow «Build CodeMirror» из `tools/codemirror/` (версии закреплены `package-lock.json`) — владелец 2026-12-11, стадия А |
| Simon Tatham's Portable Puzzle Collection (коммит 616da16, Emscripten 3.1.74) | MIT | мини-игры — `public/vendor/puzzles/` (WASM), страница `public/minigame/tatham.html`; собирается workflow «Build puzzles» из `tools/puzzles/` (владелец 2026-12-07, D-024) |
| json-logic-js 2.0.5 | MIT | формулы К1 — `public/vendor/json-logic.js` |
| JS-Interpreter (+ acorn) | Apache 2.0 | песочница сценария — `public/vendor/js-interpreter.js` |
| Blockly 12.5.1 | Apache 2.0 | редактор блоков (CDN unpkg) |
| Leaflet-Geoman free 2.17.0 | MIT | рисование и правка зон в среде (CDN unpkg, русский интерфейс) — К3.2; «Мои пометки» игрока (D-100, инструмент Trip Group) |
| leaflet.fullscreen 5.3.3 | MIT | карта среды на весь экран — `public/vendor/leaflet-plugins` |
| Leaflet-MiniMap 3.6.1 | BSD-2 | обзорная карта в углу среды — там же |
| Leaflet.PolylineDecorator 1.6.0 | MIT | стрелки порядка заданий на карте среды — там же |
| Leaflet.TextPath 1.3.2 | MIT | название линейной зоны (улица, тропа, река) вдоль линии — там же (1.0.1 был для Leaflet 0.7 и ломал карту, 2026-12-11) |
| vector-tile-js 3.0.0, pbf 5.2.1, point-geometry 1.1.0 (Mapbox) | BSD-3-Clause, ISC | чтение векторных плиток OpenFreeMap в редакторе (D-066) — `public/vendor/vector-tile/` |
| Node-RED + web-worldmap | Apache 2.0 | прежний редактор схем (заморожен) |
| Понятия Wherigo, GDevelop, MakeCode, RPG Maker, Radar Fox | — | модель сущностей, события, «Играть», защита от дрожания GPS |

## В плане (решения владельца 2026-11-30)
| Что | Лицензия | Зачем | Этап |
|---|---|---|---|
| Leaflet-Geoman — надписи, вырезание, поворот | MIT | остальные инструменты Geoman | К3.2 |
| Turf.js | MIT | площади, пересечения, буферы, «точка внутри», объединение фигур | К3 + участки |
| Leaflet.Control.Geocoder | BSD-2 | поиск места по названию (Nominatim — редкие запросы) | участки Broker |
| CodeMirror 6 | MIT | режим кода | режим кода |
| acorn | MIT | код → блоки (как MakeCode) | позже |
| Leaflet.Locate | MIT | «где я», круг точности, следование | Э3 |
| Leaflet.RotatedMarker | MIT | стрелка игрока по компасу | Э3 |
| Leaflet.markercluster | MIT | «кто где» у организатора, много предметов | Э3–Э4 |
| leaflet-easyPrint | MIT | карта в картинку / PDF для печати | Э3–Э4 |
| Leaflet.heat | BSD-2 | тепловая карта после игры | Э5 |
| Leaflet.Motion | MIT | повтор движения игроков | Э5 |
| webaudio-controls (g200kg; запасной — precision-inputs, MIT) | Apache 2.0 | мини-игра «Настрой прибор» (D-095, черновик): ручки и переключатели советского осциллографа; звук — Web Audio + Kenney (CC0); экран — Canvas, приём послесвечения по образцу woscope (лицензию сверить). Черновик: `quest-game-scenarios-private/IDEAS/OSCILLOSCOPE_MINIGAME/` |
| jsPlumb Community (берём MIT из двойной MIT/GPLv2) · OpenGost Type A / Draughtsman A (OFL) | MIT · OFL | головоломка «Монтажная схема» (D-096, черновик): провода между клеммами, чертёжный шрифт ГОСТ 2.304-81; механика NET — Tatham (уже в проекте) |
| SunCalc 2.1.4 (Vladimir Agafonkin) | BSD-2-Clause | ночной режим «Авто»: высота солнца на месте игрока (`public/vendor/suncalc/`, `public/player/theme.js`) |
| driver.js (Kamran Ahmed) | MIT | подсветка любого места экрана в обучении («ткнуть носом»: вкладка, кнопка рюкзака, прибор; затемнение остального, подсказка рядом) — владелец 2027-01-01, к новому обучению | новое обучение |
| latlon-geohash 2.x (Chris Veness, коммит fd4d0cb) | MIT | сетка Geohash на карте игрока и в студии, D-105 (`public/vendor/latlon-geohash/`, `public/player/grid.js`) |

## Не берём
- **leaflet-rotate** — GPL-3 (поворот всей карты): искать замену с MIT, если понадобится.
- **Массовое скачивание тайлов OSM** для офлайна — запрещено правилами серверов OSM; без связи — наша карта Broker.
