// Built-in demo quest for the lab: every Э1 brick in one short story. Places are fractions of a Broker area's bbox,
// computed when the lab opens — no coordinates live in the repository.
import {FORMAT, FORMAT_VERSION_V2} from './v2.js';

export const DEMO_ID = 'demo-stone-forest';

export function demoQuest(bbox) {
  const q = demoQuestRaw(bbox);
  // every task carries its revision, as the validator wants (the robot and the build check the demo too)
  q.nodes = q.nodes.map(n => (n.type === 'task' && n.revision === undefined ? {...n, revision: 1} : n));
  return q;
}

function demoQuestRaw(bbox) {
  const at = (fy, fx, radiusM = 25) => ({
    kind: 'circle', radiusM, playerRadiusM: 15, exitBufferPct: 15,
    lat: +(bbox.south + (bbox.north - bbox.south) * fy).toFixed(6), lon: +(bbox.west + (bbox.east - bbox.west) * fx).toFixed(6),
  });
  const gps = (confirm = 'Я на месте') => ({kind: 'gps', confirm});
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION_V2, id: DEMO_ID, title: 'Демо: Каменный лес', status: 'draft',
    settings: {mode: 'event', scoring: 'timed', contact: 'Организатор: в чате игры'},
    vars: [{id: 'path', kind: 'flag', initial: null}, {id: 'trust', kind: 'counter', initial: 0}],
    participants: [],
    start: 't1',
    nodes: [
      {id: 't1', type: 'task', title: 'Сбор у Каменного леса', text: 'Дойдите до центра участка — там начинается легенда.',
        place: at(0.5, 0.5, 30), show: {mode: 'map-point'}, checks: {need: 'all', list: [gps()]},
        points: {base: 10, norm: '10m', late: -1, min: 3},
        hints: [{when: {idle: '3m'}, text: 'Центр участка — на пересечении больших улиц.'}, {cost: 5, text: 'Смотрите на точку на карте: она в середине.'}]},
      {id: 'c1', type: 'choice', title: 'Две тропы', text: 'Стражи предлагают выбор: к Читающей Деве или к Хранилищу Свитков.',
        options: ['t2', 't3']},
      {id: 't2', type: 'task', title: 'Читающая Дева', text: 'Сколько ступеней у входа к Деве? (ответ для теста: 7)',
        place: at(0.62, 0.35), show: {mode: 'distance'}, checks: {need: 'all', list: [{kind: 'answer', values: ['7', 'семь'], attempts: 3}]},
        points: {base: 15}, hints: [{cost: 5, text: 'Число меньше десяти.'}, {cost: 10, text: 'Ответ: 7.'}]},
      {id: 't3', type: 'task', title: 'Хранилище Свитков', text: 'Найдите табличку и введите надпись (для теста: Johannesplatz) — или просто дойдите.',
        place: at(0.38, 0.65), show: {mode: 'map-point'}, checks: {need: 'any', list: [gps('Я у Хранилища'), {kind: 'code', value: 'Johannesplatz'}]},
        points: {base: 15}},
      {id: 'p1', type: 'parallel', title: 'Три Великана', text: 'Разбудите любых двух из трёх Великанов — в любом порядке.',
        tasks: ['g1', 'g2', 'g3'], need: 2},
      {id: 'g1', type: 'task', title: 'Великан Север', text: 'Подойдите к Северному Великану.', place: at(0.8, 0.5), show: {mode: 'map-point'},
        checks: {need: 'all', list: [gps()]}, points: {base: 5}},
      {id: 'g2', type: 'task', title: 'Великан Запад', text: 'Подойдите к Западному Великану.', place: at(0.5, 0.15), show: {mode: 'map-point'},
        checks: {need: 'all', list: [gps()]}, points: {base: 5}},
      {id: 'g3', type: 'task', title: 'Великан Восток', text: 'Подойдите к Восточному Великану.', place: at(0.5, 0.85), show: {mode: 'map-point'},
        checks: {need: 'all', list: [gps()]}, points: {base: 5}},
      {id: 'm1', type: 'message', text: 'Великаны проснулись. Стражи решают вашу судьбу…'},
      {id: 'egg', type: 'task', title: 'Тайник', text: 'Вы нашли тайник стражей! +20', hidden: true, show: {mode: 'text'},
        place: at(0.2, 0.2), checks: {need: 'all', list: [gps('Забрать')]}, points: {base: 20}},
      {id: 'r1', type: 'task', title: 'Запасное задание', text: 'Организатор дал запасное задание: дойдите до южной точки.', reserve: true,
        place: at(0.15, 0.5), show: {mode: 'map-point'}, checks: {need: 'all', list: [gps()]}, points: {base: 5}},
      {id: 'endGood', type: 'finish', text: 'Стражи приняли вас. Каменный лес открыт!'},
      {id: 'endBad', type: 'finish', text: 'Стражи не поверили вам. Лес остался закрыт — попробуйте другую тропу.'},
    ],
    edges: [
      {from: 't1', to: 'c1'},
      {from: 'c1', to: 't2', do: {set: {path: 'maiden'}}},
      {from: 'c1', to: 't3', do: {set: {path: 'scrolls'}, add: {trust: 1}}},
      {from: 't2', to: 'p1', when: {answer: 'right'}, do: {add: {trust: 1}}},
      {from: 't2', to: 'p1'},
      {from: 't3', to: 'p1'},
      {from: 'p1', to: 'm1'},
      {from: 'm1', to: 'endGood', when: {counter: 'trust', '>=': 1}},
      {from: 'm1', to: 'endBad'},
    ],
    // The scenario script (docs/SCENARIO_LANGUAGE.md): the same game API the block editor will write.
    script: {code: [
      "onStart(function () {",
      "  say('Лес шепчет: стражи следят за каждым шагом. Будьте вежливы — доверие решит, откроется ли лес.');",
      "});",
      "onDone('t1', function () {",
      "  if (random() < 0.5) say('Под одним из камней — старая монета. Стражи это заметили.');",
      "});",
    ].join('\n')},
  };
}
