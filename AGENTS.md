# «Эпоха королевств» · kingdoms-3d

Браузерная 3D-карта на TypeScript, Three.js и Vite. Игрок выбирает тип местности, размер и код карты, исследует ландшафт, осматривает источники ресурсов и задаёт персонажам маршруты. Код карты (`seed`) позволяет повторить генерацию при тех же настройках.

## Когда обновлять этот файл

При существенных изменениях проекта обновляй соответствующие разделы `AGENTS.md` в рамках той же задачи. Это касается игровых возможностей, структуры каталогов, обязанностей модулей и воркеров, сборки, тестирования и подготовки моделей.

Описывай текущее состояние проекта. Мелкие правки, которые не меняют описание, можно пропускать. Если изменились команды запуска или требования к окружению, обнови также [README.md](README.md).

## Структура проекта

| Путь | Назначение |
| --- | --- |
| [index.html](index.html), [src/main.ts](src/main.ts), [src/style.css](src/style.css) | Разметка, запуск интерфейса и стили |
| [src/ui/](src/ui/) | Меню, настройки карты, индикатор загрузки, панель ресурсов и населения, сведения о выбранном объекте или персонаже |
| [src/core/](src/core/) | Настройки карты, запасы поселения, данные жителей, каталог вещей, личный инвентарь и базовый класс менеджеров `ContextSingleton` |
| [src/threeApp/worker/](src/threeApp/worker/) | Запуск воркеров, обмен сообщениями, управление генерацией карты и отрисовкой |
| [src/threeApp/interaction/](src/threeApp/interaction/) | Обработка мыши, касаний и клавиатуры, определение объекта окружения под указателем |
| [src/threeApp/scene/](src/threeApp/scene/) | Камера, отрисовка ландшафта, растительность, материалы и мини-карта |
| [src/threeApp/terrain/](src/threeApp/terrain/) | Генерация рельефа, размещение объектов, запасы источников, сетка проходимости и поиск пути |
| [src/threeApp/units/](src/threeApp/units/) | Стартовая расстановка, связь игровых моделей с жителями, выбор, движение и анимация персонажей |
| [src/assets/](src/assets/) | Модели GLB, портреты WebP, текстуры JPG и [источники текстур](src/assets/credits.md) |
| [tools/](tools/) | Исходники Blender, экспорт библиотеки персонажей, сборка комплектов, рендер портретов и ходьбы, генератор окружения и скрипт автономной сборки |
| [test/](test/) | Тесты карты, персонажей, движения, управления, запасов и контекстов |
| [docs/](docs/) | [Проект игровой экономики](docs/game-design.md) |
| [docs/units/](docs/units/) | [Карточка и характеристики персонажей](docs/units/unit-characteristics.md), [модели и производительность](docs/units/unit-models.md), [план модульных персонажей и инвентаря](docs/units/modular-characters.md), изображения персонажей и анимация ходьбы |

## Как связаны интерфейс и сцена

1. В основном потоке `UiMain` управляет интерфейсом. `WorkerManager` передаёт в `RenderWorker` два холста `OffscreenCanvas`, адреса ресурсов и события ввода.
2. `RenderWorker` загружает ресурсы через `RendererManager`, управляет камерой, персонажами и отрисовкой. Для каждой генерации карты он запускает `TerrainWorker`.
3. `TerrainWorker` рассчитывает карту и передаёт в `RenderWorker` буферы рельефа, объектов, их запасов и сетки проходимости. При смене настроек `RenderWorker` отменяет незавершённую генерацию и повторно использует загруженные модели и текстуры.

Сообщения между интерфейсом и `RenderWorker` описаны в [WorkerTypes.ts](src/threeApp/worker/WorkerTypes.ts). У каждого потока свой реестр менеджеров `ContextSingleton`. Алиас `@/` указывает на `src/`.

## Управление на карте

[CameraManager](src/threeApp/scene/CameraManager.ts) при входе на карту сразу обновляет камеру, чтобы первый клик по отряду до отрисовки кадра использовал игровой ракурс.

[InputManager](src/threeApp/interaction/InputManager.ts) отличает клики и касания от перетаскивания. ЛКМ сразу переключает выделение на другого персонажа или источник ресурса. Клик по уже выбранному объекту или неинтерактивной части карты снимает выделение. ПКМ задаёт или меняет маршрут выбранного персонажа. Смена и снятие выделения сохраняют маршрут. Перетаскивание с ЛКМ поворачивает камеру, с ПКМ сдвигает её. На сенсорном экране касание выбирает объект или персонажа, касание земли задаёт маршрут.

## Жители, инвентарь и карточка

[Party.ts](src/threeApp/units/Party.ts) создаёт для каждой карты свой реестр [Residents](src/core/Residents.ts) в `RenderWorker`. [Roster.ts](src/threeApp/units/Roster.ts) задаёт расстановку и связь исходных моделей с [шаблонами жителей](src/core/StartingResidents.ts). Для обращения к конкретному жителю используй `UnitId`. У двух жителей с одной моделью общие геометрия и материал, отдельные скелеты, маршруты и имущество.

[ItemCatalog.ts](src/core/ItemCatalog.ts) задаёт варианты мешей и занятые слоты для каждого тела. [Inventory.ts](src/core/Inventory.ts) сохраняет `ItemId` вещи при замене и снятии. Состояние меняй через `Residents.change`. [Appearance.ts](src/core/Appearance.ts) определяет видимые части по внешности и экипировке. Игровая сцена пока использует готовые модели, сборка на карте и панель рюкзака предусмотрены на [этапах 5 и 6](docs/units/modular-characters.md#этапы-и-критерии-готовности).

В поле `unit` сообщения `order` приходят ID, версия, имя, профессия, возраст, характеристики и ключ портрета. [UnitCard.ts](src/ui/UnitCard.ts) обновляет карточку по ID и версии. При выборе и в ответ на команду `inventory` воркер также присылает содержимое рюкзака и экипировку. Смена состояния маршрута обновляет только подсказку. Крестик и Esc снимают выделение, сохраняя маршрут.

## Ресурсы и население

В основном потоке [ResourceManager](src/core/ResourceManager.ts) хранит запасы еды, древесины, камня, глины, железной руды и золота. [ResourceBar](src/ui/ResourceBar.ts) обновляет счётчики при изменении запасов и показывает подсказки при наведении, фокусе с клавиатуры или касании. [SVG-иконки](src/ui/resources.svg) встраиваются через Vite с помощью `?raw`.

После успешной генерации новой карты `UiMain` обнуляет запасы. Возврат из меню на ту же карту сохраняет запасы и личные вещи. Начальное население и число жилых мест берём из `ready.population` по числу жителей созданной карты. Добыча ресурсов и рост населения пока не реализованы.

Запасы источников на карте хранятся отдельно. В каждом участке `Patch` запись объекта занимает шесть чисел в `patch[kind]`, а остаток хранится в `patch.remaining[kind][instanceId]`. [Resources.ts](src/threeApp/terrain/Resources.ts) сопоставляет объекты с ресурсами и определяет начальный запас по размеру объекта.

[PropPicking.ts](src/threeApp/interaction/PropPicking.ts) проверяет видимые экземпляры с учётом прозрачности листвы. [Landscape](src/threeApp/scene/Landscape.ts) и [Party](src/threeApp/units/Party.ts) совместно определяют, что выбрано перед поверхностью земли или воды. `RenderWorker` передаёт сведения об объекте в поле `source` сообщения `order`. Осмотр не меняет заданный персонажу маршрут.

## Модели и Blender

Модели создаём и редактируем в **Blender 5.3**. Папка установки на этом компьютере — `C:\Program Files\Blender Foundation\Blender 5.3`.

- **Персонажи.** Из `tools/workers.blend` в `src/assets/workers.glb` экспортируй только активную сцену `Scene` с игровой пятёркой. Имена моделей соответствуют ключам [Roster.ts](src/threeApp/units/Roster.ts). Например, для модели `Farmer` скелет называется `FarmerRig`, а анимация ходьбы — `FarmerWalk`. Эти имена проверяет [workers.test.ts](test/workers.test.ts).
- **Базовые тела.** В сцене `Bases` объекты `Base_Male` и `Base_Female` содержат арматуры `MaleRig` и `FemaleRig` с одинаковой иерархией из 25 костей. После изменения внешности обнови [статический GLB](docs/units/base-bodies.glb), общий вид, [лица](docs/units/base-faces.webp) и три ракурса [мужчины](docs/units/base-male.webp) и [женщины](docs/units/base-female.webp) через [base_previews.py](tools/base_previews.py). Скрипт отсоединяет меши от арматур только в памяти.
- **Ходьба баз.** `MaleWalk` и `FemaleWalk` занимают кадры 0–24 при 24 кадрах/с. Цикл соответствует 1,26 м пути. После изменения баз, скелетов или движения запусти [base_walk.py](tools/base_walk.py). Он обновит [GLB с анимациями](docs/units/base-walk.glb) и виды [спереди](docs/units/base-walk-front.webp), [сбоку](docs/units/base-walk-side.webp) и [сзади](docs/units/base-walk-back.webp). Имена костей в Blender совпадают у обеих баз. Префиксы `Male_` и `Female_` добавляет экспортёр. Материалы для [обсуждения баз](docs/units/modular-characters.md) в игровую сборку не входят.
- **Библиотека деталей.** Сцена `Wardrobe` содержит `PartsMale` и `PartsFemale` с отдельными мешами тела, лица, волос, одежды и предметов. Кости и исходная поза соответствуют `Bases`. При правке баз синхронизируй обе сцены. [Описание слотов и скрываемых участков](docs/units/modular-characters.md#этап-3--библиотека-деталей) относится к [wardrobe.glb](docs/units/wardrobe.glb). Все варианты в нём находятся в начале координат.
- **Примерка.** [wardrobe.py](tools/wardrobe.py) собирает [пять комплектов](docs/units/outfits.glb) по одному мешу на персонажа, экспортирует библиотеку, обновляет [общий вид](docs/units/outfits.webp), [вид сзади](docs/units/outfits-back.webp), [смешанные комплекты](docs/units/outfits-mixed.webp), [анимацию](docs/units/outfits-walk.webp) и [демонстрационные портреты](docs/units/outfit-portraits/). [walk_webp.py](tools/walk_webp.py) собирает циклы WebP для `wardrobe.py` и `base_walk.py`. Игра продолжает загружать `src/assets/workers.glb` и исходные портреты.
- **Рабочие.** В [исходной позе](docs/units/workers.png) лесоруб держит топор, рудокоп — кирку, у фермерки руки свободны. У каждого один меш с цветами вершин. [Цикл ходьбы](docs/units/workers-walk.webp) занимает кадры 0–24 при 24 кадрах/с. Свободные руки сгибаются в локтях, кость `MinerHandR` ведёт кисть и кирку, `FarmerHemL` и `FarmerHemR` управляют задней частью юбки. Для экспорта временно помести все арматуры в начало координат, сохрани активные цвета вершин и анимации Actions. Материалы и нормали в GLB не нужны.
- **Портреты.** После изменения внешности запусти [portraits.py](tools/portraits.py). Скрипт открывает `tools/workers.blend`, отрисовывает пять портретов в [src/assets/portraits/](src/assets/portraits/) и оставляет исходник без изменений. Имена файлов совпадают с ключами моделей. Vite встраивает WebP в интерфейс через `?inline`, в том числе для автономной сборки.
- **Окружение.** Генератор [scenery.py](tools/scenery.py) при запуске перезаписывает `tools/scenery.blend` и `src/assets/scenery.glb`. [Foliage](src/threeApp/scene/Foliage.ts) использует из этой библиотеки модели `BerryBush`, `ClayDeposit`, `IronDeposit`, `GoldDeposit` и их упрощённые варианты с суффиксом `Low`. Геометрия моделей общая для всех карт. Деревья и обычные валуны создаются программно.

Команды для экспорта исходной позы и ходьбы базовых тел из корня проекта в PowerShell

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/base_previews.py
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/base_walk.py
```

Команда для обновления библиотеки, комплектов и рендеров в `docs/units/`. Для экспорта только двух GLB добавь в конец `-- --glb-only`.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/wardrobe.py
```

Команда для обновления игровых портретов из корня проекта в PowerShell

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/portraits.py
```

Команда для повторной генерации окружения из корня проекта в PowerShell

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --python-exit-code 1 --python tools/scenery.py
```

## Проверки и сборка

- `npm run typecheck` проверяет типы приложения и воркеров по [tsconfig.app.json](tsconfig.app.json) и [tsconfig.worker.json](tsconfig.worker.json).
- `npm test` запускает тесты Node.js. Тесты персонажей и движения читают `src/assets/workers.glb` напрямую. [workers.test.ts](test/workers.test.ts) также проверяет имена, характеристики и портреты отряда, состав и масштаб `docs/units/base-bodies.glb`, совместимость скелетов и опору стоп при ходьбе в `docs/units/base-walk.glb`. [sources.test.ts](test/sources.test.ts) проверяет `scenery.glb`, размещение, запасы и выбор объектов.
- [inventory.test.ts](test/inventory.test.ts) проверяет личные вещи, замену, снятие, удаление и отказ без изменения состояния. [movement.test.ts](test/movement.test.ts) проверяет в том числе двух жителей с одной моделью и смену экипировки на ходу.
- [wardrobe.test.ts](test/wardrobe.test.ts) сравнивает скелеты библиотеки с `base-walk.glb`, каталог с `wardrobe.glb` и стартовые комплекты с `outfits.glb`. Проверяет слоты, закрытые участки тела, объединение деталей, общий материал, портреты и ходьбу собранной пятёрки.
- `npm run build` проверяет типы, собирает сайт в `dist/` и создаёт автономный файл `dist/kingdoms.html` для открытия через `file://`.

[WorkerManager.ts](src/threeApp/worker/WorkerManager.ts) импортирует модели и текстуры из `src/assets/` через Vite. При изменении путей или форматов ресурсов проверь также [standalone.ts](tools/standalone.ts). Он встраивает воркер, GLB и JPG из `dist/assets/` в автономный HTML.
