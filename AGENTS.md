# «Эпоха королевств» · kingdoms-3d

Браузерная 3D-карта на TypeScript, Three.js и Vite. Игрок выбирает тип местности, размер и код карты, исследует ландшафт и задаёт персонажам маршруты. Код карты (`seed`) позволяет повторить генерацию при тех же настройках.

## Когда обновлять этот файл

При существенных изменениях проекта обновляй соответствующие разделы `AGENTS.md` в рамках той же задачи. Это касается игровых возможностей, структуры каталогов, обязанностей модулей и воркеров, сборки, тестирования и подготовки моделей.

Описывай текущее состояние проекта. Мелкие правки, которые не меняют описание, можно пропускать. Если изменились команды запуска или требования к окружению, обнови также [README.md](README.md).

## Структура проекта

| Путь | Назначение |
| --- | --- |
| [index.html](index.html), [src/main.ts](src/main.ts), [src/style.css](src/style.css) | Разметка, запуск интерфейса и стили |
| [src/ui/](src/ui/) | Меню, настройки карты, индикатор загрузки, панель ресурсов и населения, состояние выбранного персонажа |
| [src/core/](src/core/) | Настройки карты, запасы поселения и базовый класс менеджеров `ContextSingleton` |
| [src/threeApp/worker/](src/threeApp/worker/) | Запуск воркеров, обмен сообщениями, управление генерацией карты и отрисовкой |
| [src/threeApp/interaction/](src/threeApp/interaction/) | Обработка мыши, касаний и клавиатуры |
| [src/threeApp/scene/](src/threeApp/scene/) | Камера, отрисовка ландшафта, растительность, материалы и мини-карта |
| [src/threeApp/terrain/](src/threeApp/terrain/) | Генерация рельефа, размещение объектов, сетка проходимости и поиск пути |
| [src/threeApp/units/](src/threeApp/units/) | Состав отряда, выбор, движение и анимация персонажей |
| [src/assets/](src/assets/) | Модели GLB, текстуры JPG и [источники текстур](src/assets/credits.md) |
| [tools/](tools/) | Исходники Blender, генератор окружения и скрипт автономной сборки |
| [test/](test/) | Тесты карты, персонажей, движения, управления, запасов и контекстов |
| [docs/](docs/) | [Проект игровой экономики](docs/game-design.md) и изображения персонажей |

## Как связаны интерфейс и сцена

1. В основном потоке `UiMain` управляет интерфейсом. `WorkerManager` передаёт в `RenderWorker` два холста `OffscreenCanvas`, адреса ресурсов и события ввода.
2. `RenderWorker` загружает ресурсы через `RendererManager`, управляет камерой, персонажами и отрисовкой. Для каждой генерации карты он запускает `TerrainWorker`.
3. `TerrainWorker` рассчитывает карту и передаёт буферы в `RenderWorker`. При смене настроек `RenderWorker` отменяет незавершённую генерацию и повторно использует загруженные модели и текстуры.

Сообщения между интерфейсом и `RenderWorker` описаны в [WorkerTypes.ts](src/threeApp/worker/WorkerTypes.ts). У каждого потока свой реестр менеджеров `ContextSingleton`. Алиас `@/` указывает на `src/`.

## Ресурсы и население

В основном потоке [ResourceManager](src/core/ResourceManager.ts) хранит запасы еды, древесины, камня, глины, железной руды и золота. [ResourceBar](src/ui/ResourceBar.ts) обновляет счётчики при изменении запасов и показывает подсказки при наведении, фокусе с клавиатуры или касании. [SVG-иконки](src/ui/resources.svg) встраиваются через Vite с помощью `?raw`.

После успешной генерации новой карты `UiMain` обнуляет запасы. Возврат из меню на ту же карту их сохраняет. Начальное население и число жилых мест соответствуют размеру стартового отряда. Добыча ресурсов и рост населения пока не реализованы.

## Модели и Blender

Модели создаём и редактируем в **Blender 5.3**. Папка установки на этом компьютере — `C:\Program Files\Blender Foundation\Blender 5.3`.

- **Персонажи.** Исходник — `tools/workers.blend`, результат экспорта — `src/assets/workers.glb`. Имена моделей соответствуют ключам [Roster.ts](src/threeApp/units/Roster.ts). Например, для модели `Farmer` скелет называется `FarmerRig`, а анимация ходьбы — `FarmerWalk`. Эти имена проверяет [workers.test.ts](test/workers.test.ts).
- **Окружение.** Генератор [scenery.py](tools/scenery.py) при запуске перезаписывает `tools/scenery.blend` и `src/assets/scenery.glb`. Сейчас игра не загружает `scenery.glb`.

Команда для повторной генерации окружения из корня проекта в PowerShell

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --python-exit-code 1 --python tools/scenery.py
```

## Проверки и сборка

- `npm run typecheck` проверяет типы приложения и воркеров по [tsconfig.app.json](tsconfig.app.json) и [tsconfig.worker.json](tsconfig.worker.json).
- `npm test` запускает тесты Node.js. Тесты персонажей и движения читают `src/assets/workers.glb` напрямую.
- `npm run build` проверяет типы, собирает сайт в `dist/` и создаёт автономный файл `dist/kingdoms.html` для открытия через `file://`.

[WorkerManager.ts](src/threeApp/worker/WorkerManager.ts) импортирует модели и текстуры из `src/assets/` через Vite. При изменении путей или форматов ресурсов проверь также [standalone.ts](tools/standalone.ts). Он встраивает воркер, GLB и JPG из `dist/assets/` в автономный HTML.
