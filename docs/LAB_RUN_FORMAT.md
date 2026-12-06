# Тест-прогон лаборатории (формат файла)

Статус: **действует с v0.7.0 b0008** (лаборатория → «Тест-файл»). Файл описывает, что делают
виртуальные игроки и чего мы ждём; лаборатория проигрывает его на настоящем движке без экрана и выдаёт PASS/FAIL
по каждой проверке. Координат в файле нет: игрок ставится «в зону задания» по его id.

```json
{
  "format": "quest-game/lab-run", "version": 1,
  "title": "Хорошая концовка через Хранилище",
  "quest": "demo-stone-forest",
  "players": ["p1"],
  "steps": [
    {"player": "p1", "do": "start"},
    {"player": "p1", "do": "at", "node": "t1"},
    {"player": "p1", "do": "confirm", "node": "t1"},
    {"player": "p1", "do": "choose", "node": "c1", "option": "t3"},
    {"player": "p1", "do": "submit", "node": "t3", "kind": "code", "value": "johannes platz"},
    {"player": "p1", "expect": {"open": ["g1", "g2", "g3"], "vars": {"trust": 1}}},
    {"player": "p1", "do": "at", "node": "g1"}, {"player": "p1", "do": "confirm", "node": "g1"},
    {"player": "p1", "do": "at", "node": "g3"}, {"player": "p1", "do": "confirm", "node": "g3"},
    {"player": "p1", "expect": {"finished": "endGood", "points": 35}}
  ]
}
```

## Действия (`do`)
| do | Поля | Что делает |
|---|---|---|
| `start` | — | «Начать квест» |
| `at` | node | игрок встаёт в центр зоны задания (хороший GPS 3 с) |
| `away` | node | игрок уходит за пределы зоны |
| `confirm` | node | кнопка «на месте» |
| `submit` | node, kind (code/qr/answer), value | ввод кода/ответа |
| `choose` | node, option | вариант выбора |
| `wait` | minutes | игровое время вперёд (таймеры, лимиты времени) |

## Ожидания (`expect`) — все поля необязательны
| Поле | Пример | PASS, если |
|---|---|---|
| open | ["c1"] | эти шаги сейчас открыты (могут быть и другие) |
| closed | ["g2"] | эти шаги сейчас не открыты |
| done | ["t1"] | эти задания выполнены |
| finished | "endGood" / null | игра закончилась этой концовкой (null — ещё идёт) |
| points | 35 | баллы ровно столько |
| vars | {"trust": 1} | флажки/счётчики равны |
| refused | "not-inside" | последнее действие отклонено с этой причиной |
