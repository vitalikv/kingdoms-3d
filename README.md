# kingdoms-3d

Трёхмерная карта «Эпоха королевств» на TypeScript, Three.js и Vite.

[Структура проекта, работа с моделями в Blender и правила обновления документации](AGENTS.md)

## Запуск

Проект проверен на Node.js 24.11. Тесты и скрипт автономной сборки используют встроенную поддержку TypeScript в Node.js. Для игры нужен браузер с WebGL 2, Web Workers и передачей холстов через `transferControlToOffscreen()`.

```sh
npm ci
npm run dev
```

| Команда | Что делает |
| --- | --- |
| `npm run typecheck` | Проверяет типы интерфейса и воркеров в отдельных окружениях |
| `npm test` | Проверяет генерацию карт, навигацию, сборку персонажей, инвентарь, управление и контексты |
| `npm run build` | Проверяет типы, собирает сайт в `dist/` и создаёт автономный `dist/kingdoms.html` |
| `npm run preview` | Запускает собранный сайт локально |

## Где выполняется код

- [UiMain](src/ui/UiMain.ts) управляет меню, карточкой жителя и [инвентарём](docs/units/modular-characters.md). [WorkerManager](src/threeApp/worker/WorkerManager.ts) передаёт основной холст и мини-карту воркеру, затем пересылает команды с вещами, события мыши, касаний, клавиатуры и изменения размера.
- [RenderWorker](src/threeApp/worker/RenderWorker.ts) загружает модели и текстуры, управляет кадрами, камерой, выбором персонажей, экипировкой, поиском пути и анимацией. [RendererManager](src/threeApp/scene/RendererManager.ts) рисует сцену и мини-карту.
- [TerrainWorker](src/threeApp/worker/TerrainWorker.ts) рассчитывает высоты, растительность, стартовые позиции и сетку проходимости. Буферы передаются сразу в `RenderWorker`. При смене настроек незавершённая генерация отменяется.

## Как подключить менеджер

Алиас `@/` указывает на `src/`. Менеджеры наследуют [ContextSingleton](src/core/ContextSingleton.ts). Вызов `.inst()` создаёт экземпляр при первом обращении и затем возвращает его в пределах того же контекста.

```ts
import { ContextSingleton } from '@/core/ContextSingleton';

export class ScoreManager extends ContextSingleton {
  public points = 0;
}

ScoreManager.inst().points += 1;
ScoreManager.inst('preview').points = 10;
```

У каждого потока свой реестр менеджеров. Для команд между интерфейсом и сценой добавьте тип сообщения в [WorkerTypes.ts](src/threeApp/worker/WorkerTypes.ts), отправьте его через `WorkerManager.inst().send(...)` и обработайте в `RenderWorker`. Ответы воркера принимает `UiMain`.
