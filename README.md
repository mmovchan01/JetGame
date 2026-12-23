# JetGame

Игры про реактивные двигатели с общим меню.

| Папка | Игра |
|---|---|
| `games/jet-sandbox` | Реактивная мастерская (из `8-bit-ml-engineer-simulator.zip`) |
| `games/engine-workshop` | Jet Engine Workshop: 5 уровней, упрощённая физика (`src/sim/simple.ts`) |
| `games/pulsejet-stand` | Банка-ПуВРД |
| `games/reynst-jar` | Банка Рейнста (из `pulsejet-engine-sandbox-simulator (1).zip`) |

## Запуск

Нужны Node.js 22 и Python 3:

```
npm run preview
```

и открыть http://localhost:8080.

## Новая игра

Положите Vite-проект в `games/<id>/` и добавьте запись в `games.json`.
Игра должна собираться в один `dist/index.html` (`vite-plugin-singlefile`).

## Публикация

В настройках репозитория: Settings → Pages → Source → GitHub Actions.
После этого каждый push в `main` обновляет сайт.
