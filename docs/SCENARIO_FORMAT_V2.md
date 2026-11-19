# Quest Game — формат квеста v2 (черновик на утверждение)

Статус: **черновик, 2026-11-19, на утверждение владельцу.** Заменит v0/v1 (`SCENARIO_FORMAT.md`) после «да».
Основа — утверждённая сводка `ENGINE_REQUIREMENTS.md` и сценарии `SCENARIOS.md`. Имена полей — английские (их читает
программа), пояснения — русские. Координаты в примерах условные.

## 1. Что меняется по сравнению с v1
1. **Хранится по-прежнему JSON** (так его читают база, движок и валидатор). **Код на JS — вторая запись того же
   квеста** (раздел 6): редактор переводит туда и обратно без потерь.
2. Новые кирпичики: проверки (`checks`), условия (`when`), действия (`do`), флажки и счётчики (`vars`), узлы
   «выбор», «параллельно», «сбор», «сообщение»; баллы и время; кому задание; подсказки; запасные и скрытые задания.
3. Настройки квеста (`settings`): режим, баллы, команды, вход, старт и конец, гонка — всё со значениями по умолчанию.
4. Старые квесты v1 редактор переводит в v2 сам: точка → `place: circle`, «пришёл и нажал» → `checks: gps`.
5. Принцип v0 «никакого кода в квесте» смягчён решением владельца: вставки-скрипты разрешены (раздел 5).

## 2. Квест целиком
```
Квест
├── format: "quest-game/scenario", formatVersion: 2, id, title, status (draft / active / off)
├── settings   — настройки (раздел 3), у каждой — значение по умолчанию; preset — готовый набор
├── vars       — флажки и счётчики: id, kind (flag / counter), initial, scope (player / team / game)
├── start      — узел старта; для «круга» — список входов
├── nodes      — task · choice · parallel · gather · message · finish
├── edges      — стрелки {from, to, when?, do?}
├── scripts    — вставки-скрипты {id, code}
└── names      — словарь игровых имён: {osm: 'way/123', name: 'Хранилище Свитков'} (этап Э2)
```

## 3. Настройки квеста (`settings`)
| Поле | Варианты | По умолчанию |
|---|---|---|
| `preset` | `walk` (семейная прогулка), `corporate`, `contest` … | — |
| `mode` | `event` (в назначенное время) / `self` (на период) | `event` |
| `scoring` | `none` / `fixed` / `timed` | `fixed` |
| `teams.mode` | `solo` / `teams` | `solo` |
| `teams.join` | `self` (код команды) / `organizer` / `random` | `self` |
| `teams.size` | `{min, max}` | `{1, 6}` |
| `teams.captain` | `creator` / `vote` / `organizer` / `none`; `powers` | `creator`, все полномочия |
| `teams.seeEachOther` | да / нет | да |
| `entry` | `code`, `link`, `qr` (любые вместе), `limit` мест | `code` |
| `race` | `none` / `ladder` [100, 70, 50] / `first` / `firstN` | `none` |
| `start` | `together` / `spread` (круг) / `interval` | `together` |
| `end` | `allFinished` / `atTime` / `firstN`; предупреждение за N мин; «вне зачёта» | `atTime`, 15 мин |
| `contact` | контакт организатора — **обязателен** для включения | — |

## 4. Узлы
### 4.1. Задание `task`
| Поле | Что это |
|---|---|
| `title`, `text`, `images` | что видит игрок |
| `place` | где засчитывается: `circle` (точка + радиус) / `object` (объект Broker `way/123`) / `polygon` / `line` |
| `show` | что видно по пути: `text` / `map-point` / `distance` / `search-area` / `route` / `none` |
| `who` | `team` / `some` (`count`, `pick: captain / claim`, `release: self / captain / timeout`) / `each` |
| `checks` | `{need: all / any / N, list: […]}` — проверки, раздел 4.2 |
| `points` | `{base, norm: '15m', late: −1 за мин, early: +1 за мин, min}` (по `settings.scoring`) |
| `hints` | лесенка: `[{when, cost, text}]`, последняя — ответ |
| `hidden` | скрытое (пасхалка), в счётчике «найдено X из N» |
| `reserve` | запасное: в игру его выдаёт стрелка с условием или организатор |
| `revision` | номер правки (правки на ходу) |

### 4.2. Проверки (`checks.list`)
| Вид | Поля |
|---|---|
| `gps` | по схеме Radar Fox; `confirm` — кнопка (текст) |
| `code` | `value`; сравнение без регистра, пробелов, ё/е, дефисов |
| `qr` | `value` (по умолчанию создаёт система) |
| `answer` | `values` (несколько верных), `attempts` |
| `minigame` | `game`, `pass` (порог) |
| `review` | `kind: selfie / link`, `wait`, `then: approve / reject / hold` — если организатор молчит |

### 4.3. Остальные узлы
| Узел | Поля |
|---|---|
| `choice` — выбор одного | `options`, `by: player / captain`, `closeOthers` |
| `parallel` — несколько сразу | `tasks`, `need: all / N`, `order: any` (для «круга») |
| `gather` — сбор / «ждать всех» | `place`, `rule: together / visited / atLeast N`, `toleranceS` |
| `message` — сюжет / объявление | `text`, `images`, `to: player / team / all`, `burn` (исчезающее) |
| `finish` — концовка | `text`; концовок может быть несколько |

## 5. Стрелки, условия, действия, скрипты
Стрелка без условия — «после выполнения дальше». С условием `when` — развилка. Действие `do` — что поменять при переходе.
```
when: {all: […]} | {any: […]} | {not: …}
      {check: 'code', is: 'ok'}       {answer: 'wrong'}          {review: 'accepted'}
      {flag: 'amulet', is: 'given'}   {counter: 'trust', '>=': 3}
      {time: {from: '10:00', to: '18:00', days: [6, 7]}}         {idle: '10m'}
      {near: 50}                      {teamSize: {'<': 3}}       {script: 'luck'}
do:   {set: {amulet: 'given'}}        {add: {trust: 1}}          {points: 5}       {message: 'm3'}
```
**Скрипт** — `{id, code}`: функция получает только данные квеста и игрока (ответ, флажки, счётчики, время, место) и
возвращает да/нет или число. Песочница: без сети, экрана и памяти телефона, лимит времени; ошибка → журнал организатора.

## 6. Тот же квест кодом на JS
Каждый элемент — отдельный блок в скобках; комментарий внутри блока принадлежит ему. Без циклов.
```js
quest('Каменный лес', {mode: 'event', scoring: 'timed', contact: 'Telegram @org'});

counter('trust', 0);    // доверие стражей
flag('amulet');         // что игрок сделал с амулетом

task('t1', {
  // Хранилище Свитков — библиотека; первое задание лёгкое.
  title: 'Хранилище Свитков',
  place: object('way/123456'),
  checks: any(gps(), code('Johannesplatz 7')),
  points: {base: 10, norm: '15m', late: -1, min: 3},
  hints: [hint({idle: '10m'}, 'Ищи вывеску у входа'), hint({cost: 5}, 'Ответ: Johannesplatz 7')],
});

choice('c1', {
  // Отдать амулет незнакомцу?
  options: ['give', 'keep'],
});

go('t1', 'c1');
go('c1', 'give', {do: {set: {amulet: 'given'}, add: {trust: 1}}});
go('c1', 'keep', {do: {set: {amulet: 'kept'}}});
go('final', 'endGood', {when: {counter: 'trust', '>=': 3}});
go('final', 'endBad');

finish('endGood', {text: 'Стражи приняли вас.'});
finish('endBad', {text: 'Лес остался закрыт.'});
```

## 7. Что дополнительно проверяет валидатор
- Каждая концовка достижима; нет тупиков ни при каком значении флажков (очевидные случаи; сложные — прогоном
  в лаборатории); у циклов есть выход.
- Командное задание без запасного варианта на недобор → предупреждение.
- `mode: self` + то, что требует организатора (`review`, выбывание) → предупреждение.
- Нет контакта организатора → нельзя включить.
- Скрипты проходят пробный прогон; ссылки на флажки, счётчики и узлы существуют.
- Прогноз расхода бесплатных лимитов Firebase для заданного числа игроков.

## 8. Что входит в Э1 (лаборатория)
Всё из разделов 2–6, кроме: `object`-места и словаря `names` (Э2), команд и `gather` (Э4), гонки (Э5),
`review`, `minigame`, `images`, скриптов и JS-записи (Э6). Формат с самого начала — v2, чтобы не переделывать.
