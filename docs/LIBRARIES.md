# Библиотеки и проверенные решения

Принцип владельца (2026-11-30): **прежде чем изобретать своё — ищем готовое бесплатное решение и адаптируем.**
Только свободные лицензии (MIT, BSD, Apache, ISC); GPL в сайт не берём. Лицензии — по сведениям на дату записи,
перед подключением сверяются с проектом. В сайт файлы кладутся в `public/vendor` (или CDN с точной версией, как Leaflet).

## Уже используются
| Что | Лицензия | Где у нас |
|---|---|---|
| Leaflet 1.9.4 | BSD-2 | все карты (CDN unpkg) |
| Firebase JS SDK 13.1.0 | Apache 2.0 | вход, облако (CDN Google) |
| GameGIS Broker client 1.8.0 | свой (Broker) | `public/vendor/gamegis-client.js` |
| json-logic-js 2.0.5 | MIT | формулы К1 — `public/vendor/json-logic.js` |
| JS-Interpreter (+ acorn) | Apache 2.0 | песочница сценария — `public/vendor/js-interpreter.js` |
| Blockly 12.5.1 | Apache 2.0 | редактор блоков (CDN unpkg) |
| Leaflet-Geoman free 2.17.0 | MIT | рисование и правка зон в среде (CDN unpkg, русский интерфейс) — К3.2 |
| Node-RED + web-worldmap | Apache 2.0 | прежний редактор схем (заморожен) |
| Понятия Wherigo, GDevelop, MakeCode, RPG Maker, Radar Fox | — | модель сущностей, события, «Играть», защита от дрожания GPS |

## В плане (решения владельца 2026-11-30)
| Что | Лицензия | Зачем | Этап |
|---|---|---|---|
| Leaflet-Geoman — надписи, вырезание, поворот | MIT | остальные инструменты Geoman | К3.2 |
| Leaflet.TextPath | MIT | игровые надписи вдоль изогнутых линий, стрелки маршрута, подписи границ | К3 |
| Turf.js | MIT | площади, пересечения, буферы, «точка внутри», объединение фигур | К3 + участки |
| Leaflet.PolylineDecorator | MIT | стрелки и узоры вдоль линий | К3 |
| Leaflet.MiniMap | BSD-2 | карта-обзор в углу (вкладка «Логика») | К3 |
| Leaflet.fullscreen | MIT | карта на весь экран | К3 |
| Leaflet.Control.Geocoder | BSD-2 | поиск места по названию (Nominatim — редкие запросы) | участки Broker |
| CodeMirror 6 | MIT | режим кода | режим кода |
| acorn | MIT | код → блоки (как MakeCode) | позже |
| Leaflet.Locate | MIT | «где я», круг точности, следование | Э3 |
| Leaflet.RotatedMarker | MIT | стрелка игрока по компасу | Э3 |
| Leaflet.markercluster | MIT | «кто где» у организатора, много предметов | Э3–Э4 |
| leaflet-easyPrint | MIT | карта в картинку / PDF для печати | Э3–Э4 |
| Leaflet.heat | BSD-2 | тепловая карта после игры | Э5 |
| Leaflet.Motion | MIT | повтор движения игроков | Э5 |

## Не берём
- **leaflet-rotate** — GPL-3 (поворот всей карты): искать замену с MIT, если понадобится.
- **Массовое скачивание тайлов OSM** для офлайна — запрещено правилами серверов OSM; без связи — наша карта Broker.
