# Node-RED — эксперимент Quest Game (2026-10-30)
## Наблюдаемые факты
- Windows 10 build 19043.1165; Node.js v24.19.0; npm 11.17.0.
- Каталог: `C:\QuestGame-Sandbox`; `npm init -y`; `npm install node-red@5.0.9 --save-exact`.
- npm сообщил о **7 уязвимостях** (1 moderate, 6 high) — не проводилась проверка подробностей; `npm audit fix --force` не запускать автоматически.
- Данные: `C:\QuestGame-Sandbox\node-red-data`.
- Запуск: `npx --no-install node-red --userDir "C:\QuestGame-Sandbox\node-red-data" --port 1880 --safe`.
- Локальный интерфейс: `http://127.0.0.1:1880`, сервер сообщил Node-RED v5.0.9 и safe mode.
- На предоставленном скриншоте три узла `inject → function → debug` правильно соединены.
- Предложено переименовать inject в «Quest Game — Старт», function в «Создать игровое задание», задать `msg.payload` со структурой `QUEST_TEST_001 / QUEST_STARTED / ALPHA / TASK_001`, затем экспортировать JSON.
- **Не доказано:** настройка функции завершена; JSON экспортирован; сценарий запущен; симулятор существует.

## Безопасность
Испытание локальное и отделено каталогом, но каталог Windows — не полноценная security sandbox. Safe mode предотвращает старт flow до deploy; не обеспечивает изоляции ОС. Не подключать личные токены, Firebase, GitHub и действующие проекты. Для запуска чужих функций/узлов нужна более строгая изоляция.

## Следующий шаг
Получить экспорт flow JSON, проверить схему, построить адаптер в версионированный формат Quest Game; создать узловой тест «два разведчика — капитан», затем формальную валидацию и синтетическое воспроизведение.

## Первый фактический экспорт flow JSON (получен от заказчика)
- Узел tab: `f0b7e69bf8ff57ca`, «Поток 1».
- `inject` id `79ae4d832314c807`: payloadType=`date`, без имени, запускается вручную.
- `function` id `c160ee4e8f80b581`: имя `function 1`, код `\nreturn msg;` (логика Quest Game ещё не введена).
- `debug` id `17a05f2eaf87ae7c`: активен, выводит msg.payload в sidebar.
- Связи: inject → function → debug. Экспорт имеет валидную структуру массива Node-RED; формат сценария Quest Game ещё не определён.
- Следующий шаг: изменить код function на тестовое событие QUEST_STARTED, повторить экспорт, сравнить JSON. Развёртывание/исполнение и работа валидатора пока не подтверждены.

## Второй экспорт: игровое событие сохранено (получено от заказчика)
- Экспорт содержит три узла (без tab): inject `79ae4d832314c807` → function `c160ee4e8f80b581` → debug `17a05f2eaf87ae7c`.
- Function переименован в «Создать игровое задание»; поле `func` содержит присваивание `msg.payload` с `questId=QUEST_TEST_001`, `event=QUEST_STARTED`, `team=ALPHA`, `task.id=TASK_001`, `title=Два разведчика`, `type=team_gps`, `status=waiting`, `requiredPlayers=2`, `reward=100`; завершает `return msg;`.
- JSON доказывает сериализацию узлов, связей и кода, **но не выполнение flow** и не реальную механику GPS/очков.
- Запрошен локальный runtime-тест: Deploy → inject → проверка debug. Ожидается объект с `QUEST_STARTED`.
- Для канонического Quest Game JSON нужен явный структурированный сценарий, не исполнение произвольного `func` из импортированного Node-RED JSON.
