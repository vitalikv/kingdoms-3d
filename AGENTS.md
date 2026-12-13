# «Эпоха королевств» · kingdoms-3d

Браузерная 3D-карта на TypeScript, Three.js и Vite. Игрок выбирает тип местности, размер и код карты, указывает место для ратуши, основывает поселение, задаёт жителям маршруты и поручает им добывать ресурсы и доставлять их в ратушу. Код карты (`seed`) позволяет повторить генерацию при тех же настройках.

## Когда обновлять этот файл

При существенных изменениях проекта обновляй соответствующие разделы `AGENTS.md` в рамках той же задачи. Это касается игровых возможностей, структуры каталогов, обязанностей модулей и воркеров, сборки, тестирования и подготовки моделей.

Описывай текущее состояние проекта. Мелкие правки, которые не меняют описание, можно пропускать. Если изменились команды запуска или требования к окружению, обнови также [README.md](README.md).

## Структура проекта

| Путь | Назначение |
| --- | --- |
| [index.html](index.html), [src/main.ts](src/main.ts), [src/style.css](src/style.css) | Разметка, запуск интерфейса и стили |
| [src/ui/](src/ui/) | Меню, настройки карты, индикатор загрузки, выбор места для ратуши, панель ресурсов и населения, сведения об объекте, карточка жителя, инвентарь и каталог |
| [src/core/](src/core/) | Настройки карты, запасы поселения, данные жителей, каталог вещей, личный инвентарь и базовый класс менеджеров `ContextSingleton` |
| [src/threeApp/worker/](src/threeApp/worker/) | Запуск воркеров, обмен сообщениями, игровые часы, управление генерацией карты и отрисовкой |
| [src/threeApp/interaction/](src/threeApp/interaction/) | Обработка мыши, касаний и клавиатуры, определение объекта окружения под указателем |
| [src/threeApp/scene/](src/threeApp/scene/) | Камера, отрисовка ландшафта, растительность, материалы и мини-карта |
| [src/threeApp/terrain/](src/threeApp/terrain/) | Генерация рельефа, размещение объектов, запасы источников, сетка проходимости и поиск пути |
| [src/threeApp/units/](src/threeApp/units/) | Расстановка, сборка персонажей, кеш геометрии, выбор, движение, добыча, доставка и анимация |
| [src/threeApp/benchmark/](src/threeApp/benchmark/) | Тестовые поселения, автоматические маршруты, сбор и обработка замеров производительности |
| [src/assets/](src/assets/) | Модели GLB, портреты и иконки WebP, текстуры JPG и [источники текстур](src/assets/credits.md) |
| [tools/](tools/) | Исходники Blender, экспорт библиотеки персонажей, сборка комплектов, рендер портретов и ходьбы, генератор окружения, автоматические замеры и скрипт автономной сборки |
| [test/](test/) | Тесты карты, персонажей, движения, управления, добычи, запасов и контекстов |
| [docs/](docs/) | [Проект игровой экономики](docs/game-design.md) и [архитектура поселения](docs/settlement-architecture.md) для игрового времени, запасов, поручений, проходимости и генерации |
| [docs/buildings/](docs/buildings/) | [Ратуша в игре и план разработки зданий](docs/buildings/plan.md), рендер модели и снимки с карты |
| [docs/units/](docs/units/) | [Карточка и характеристики персонажей](docs/units/unit-characteristics.md), [модели и производительность](docs/units/unit-models.md), [модульные персонажи и инвентарь](docs/units/modular-characters.md), [испытания большого поселения](docs/units/settlement-performance.md), изображения персонажей и анимация ходьбы |

## Как связаны интерфейс и сцена

1. В основном потоке `UiMain` управляет интерфейсом. `WorkerManager` передаёт в `RenderWorker` три холста `OffscreenCanvas` (сцена, мини-карта и разметка площадки), адреса ресурсов и события ввода.
2. `RenderWorker` загружает ресурсы через `RendererManager`, управляет камерой, персонажами, добычей, запасами и отрисовкой. Для каждой генерации карты он запускает `TerrainWorker`.
3. `TerrainWorker` рассчитывает карту и передаёт в `RenderWorker` предложенную площадку, буферы рельефа, объектов, их запасов и сетки проходимости. При смене настроек `RenderWorker` отменяет незавершённую генерацию и повторно использует загруженные модели и текстуры.

Сообщения между интерфейсом и `RenderWorker` описаны в [WorkerTypes.ts](src/threeApp/worker/WorkerTypes.ts). У каждого потока свой реестр менеджеров `ContextSingleton`. Алиас `@/` указывает на `src/`.

## Управление на карте

[CameraManager](src/threeApp/scene/CameraManager.ts) при входе на карту сразу обновляет камеру, чтобы первый клик по отряду до отрисовки кадра использовал игровой ракурс.

[InputManager](src/threeApp/interaction/InputManager.ts) отличает клики и касания от перетаскивания. ЛКМ сразу переключает выделение на другого персонажа, ратушу или источник ресурса. Клик по уже выбранному объекту или неинтерактивной части карты снимает выделение. Для выбранного жителя ПКМ по источнику задаёт добычу, по ратуше — подход к крыльцу и разгрузку, по земле — обычный маршрут. Смена и снятие выделения сохраняют поручение. Перетаскивание с ЛКМ по земле поворачивает камеру, с ПКМ сдвигает её. На сенсорном экране выбери жителя касанием, затем коснись цели для приказа. Чтобы осмотреть источник или здание, сначала сними выделение жителя.

## Размещение зданий

[BuildingPlacement.ts](src/threeApp/terrain/BuildingPlacement.ts) хранит исходные координаты и угол, результат последней проверки и версию выбора. Для нового здания опиши свою проверку `evaluate(point, yaw)`. Перенос сохраняет угол. Поворот `turn(radians)` сохраняет центр, а вызов без аргументов добавляет 90° по часовой стрелке. Перед установкой `recheck` сверяет версию и заново проверяет место.

Во время размещения [Landscape.pickPreview](src/threeApp/scene/Landscape.ts) проверяет попадание в видимую часть модели с учётом рельефа и окружения. При наведении воркер меняет курсор. При нажатии ЛКМ `InputManager` запоминает цель до конца жеста. Если нажать на макет, движение мыши влево и вправо поворачивает здание. Поворот продолжается и при выходе указателя за контур. Короткий щелчок по модели оставляет её на месте. После установки снова действует обычное управление картой.

## Стартовая ратуша

На обычной карте [Environment.ts](src/threeApp/terrain/Environment.ts) предлагает поляну `env.suggestion`. До подтверждения `env.hall` отсутствует, `env.start.workers` пуст, рельеф и проходимость не изменены под здание. [HallPlacement](src/threeApp/terrain/Placement.ts) в `RenderWorker` проверяет основание, крыльцо, перепад высот до 1,3 м, свободные места для пятерых и пути к входу на локальной копии сетки.

[PlacementPanel.ts](src/ui/PlacementPanel.ts) показывает [выбор места](docs/buildings/plan.md#выбор-места-для-ратуши) и причину отказа. Щелчок ЛКМ по земле или касание переносит полупрозрачную ратушу. R или кнопка «Повернуть» добавляет 90° к выбранному углу. Home возвращает камеру к текущей точке, «На поляну» восстанавливает исходное предложение. [PlacementGuide.ts](src/threeApp/scene/PlacementGuide.ts) рисует основание, направление входа и пять меток поверх сцены. Возврат из меню на ту же карту сохраняет выбор или готовое поселение.

Команда `found` содержит ID карты и версию выбора из сообщения `placement`. Воркер проверяет их, видимость участка и пригодность места. При успехе [TownHall.ts](src/threeApp/terrain/TownHall.ts) выравнивает площадку. Воркер обновляет геометрию, заново рассчитывает проходимость с учётом стен и крыльца и один раз вызывает `Party.spawnInitialParty()`. Здание готово сразу, ресурсы не расходуются. При повторном расчёте `walkableGrid` передавай `env.hall` четвёртым аргументом.

После основания поселения и по Home камера показывает ратушу и пятерых жителей. На [узком экране](docs/buildings/town-hall-mobile.webp) она смотрит на фасад со стороны отряда. При выборе жителя рядом с ратушей камера учитывает место под карточку. В режиме испытаний сохранён прежний ракурс для сравнения замеров.

[Landscape.ts](src/threeApp/scene/Landscape.ts) проверяет попадание в меш ратуши с учётом расстояния до других объектов. ЛКМ или касание без выбранного жителя выделяет здание и открывает [карточку](docs/buildings/town-hall-selected.webp). Воркер передаёт число мест в `order.hallPlaces`. При ручном приказе идти к ратуше житель сдаёт даже неполный груз и ждёт нового поручения. [Minimap.ts](src/threeApp/scene/Minimap.ts) отмечает ратушу на мини-карте.

## Статистика WebGL

[WebGLStats.ts](src/ui/WebGLStats.ts) показывает FPS и Draw calls в правом верхнем углу меню и карты. Кнопка открывает [перемещаемое окно](docs/units/webgl-stats.webp) с числом треугольников и временем подготовки карты из `ready.readyMs`. Esc закрывает окно, сохраняя выбор и маршрут.

[RenderStatistics.ts](src/threeApp/scene/RenderStatistics.ts) учитывает отрисованные кадры в `RenderWorker` и передаёт изменения сообщением `statistics` с ID карты. Вызовы `requestAnimationFrame`, пропущенные ограничителем, в FPS не входят. При управлении камерой ограничитель снимается. Когда отрисовка идёт только по событиям, каждый кадр учитывается, а через секунду без кадров индикатор показывает 0 FPS. В [RendererManager.ts](src/threeApp/scene/RendererManager.ts) отключён `renderer.info.autoReset`. Сбрасывай счётчики один раз перед всеми проходами кадра, чтобы учесть тени и отражение вместе с основной камерой.

## Жители, инвентарь и карточка

[Party.ts](src/threeApp/units/Party.ts) создаёт для каждой карты свой реестр [Residents](src/core/Residents.ts) в `RenderWorker`. [Roster.ts](src/threeApp/units/Roster.ts) задаёт расстановку и связь стартовых позиций с [шаблонами жителей](src/core/StartingResidents.ts). Для обращения к конкретному жителю используй `UnitId`. [Unit.ts](src/threeApp/units/Unit.ts) хранит положение, направление, маршрут, вес и фазу шага независимо от наличия скелета. В расчётах движения и на мини-карте используй `unit.position`. Обращение к `unit.detail()`, `mesh`, `rig`, `outfit`, `mixer` или `walk` создаёт полную модель, если её ещё нет.

[ItemCatalog.ts](src/core/ItemCatalog.ts) задаёт варианты мешей и занятые слоты для каждого тела. [Inventory.ts](src/core/Inventory.ts) сохраняет `ItemId` вещи при замене и снятии. Состояние меняй через `Residents.change`. [Appearance.ts](src/core/Appearance.ts) определяет видимые части по внешности и экипировке. [Wardrobe.ts](src/threeApp/units/Wardrobe.ts) объединяет их в один `SkinnedMesh` для полной модели жителя. При смене экипировки сохраняются скелет, вес и фаза ходьбы, выбор и маршрут. Кеш удерживает активную геометрию и до 16 свободных комплектов. [RenderWorker.ts](src/threeApp/worker/RenderWorker.ts) запрашивает кадр с обновлением теней и активного отражения только при изменении вида жителя.

В поле `unit` сообщения `order` приходят ID, версия, имя, профессия, возраст, характеристики, тип тела, причёска, борода и ключ портрета. [UnitCard.ts](src/ui/UnitCard.ts) обновляет карточку по ID и версии. При выборе и в ответ на команды `inventory` и `style` воркер также присылает содержимое рюкзака и экипировку. В `order.work` приходят этап поручения, ресурс, груз, предел и признак специализации. Состояние работы обновляет подсказку и груз без повторной передачи рюкзака. Крестик и Esc снимают выделение, сохраняя поручение.

[InventoryPanel.ts](src/ui/InventoryPanel.ts) показывает [экипировку и рюкзак](docs/units/inventory.webp) рядом с характеристиками или на [отдельной вкладке](docs/units/inventory-mobile.webp). Каталог позволяет добавить любую вещь, по умолчанию видны подходящие. Нажатие на портрет открывает [StylePicker.ts](src/ui/StylePicker.ts). Команда `style` меняет причёску и бороду через `Residents.restyle`, сохраняя экипировку. Обе команды содержат ID карты, ID выбранного жителя и версию. Клавиша Esc сначала закрывает открытый диалог.

При изменении вида головы или плеч [Portraits.ts](src/threeApp/scene/Portraits.ts) обновляет портрет по геометрии в исходной позе и кеширует до 16 снимков. Для исходных комплектов используются WebP.

## Большое поселение

В режиме испытаний генератор сразу размещает ратушу и пятерых жителей для воспроизводимости замеров. Отдельный режим [BenchmarkPanel](src/ui/BenchmarkPanel.ts) включается параметром `?bench=100`, `?bench=500` или `?bench=1000`. Для контроля есть `?bench=5`. Настройки испытания отделены от `MapSettings`. [SettlementScenario.ts](src/threeApp/benchmark/SettlementScenario.ts) размещает остальных жителей на связных свободных клетках после генерации карты. Движение по коротким отрезкам не запускает массовый поиск пути. Приказ игрока заменяет маршрут выбранного жителя.

При автоматической детализации [DistantUnits.ts](src/threeApp/units/DistantUnits.ts) формирует группы экземпляров по видимой детали и LOD, с отдельными списками для основной камеры, отражения и тени. [UnitLOD.ts](src/threeApp/units/UnitLOD.ts) учитывает размер в буфере отрисовки и предыдущий уровень. Для ближних и выбранного жителей, а также для видимых в одном из проходов жителей за работой используются полные сборки. Для дальних `Wardrobe.bake` вычисляет исходную позу и 24 позы каждой походки с учётом занятых рук. Шейдеры цвета и глубины читают одни и те же матрицы. Вне всех проходов сохраняется движение без скелета.

[PerformanceMonitor.ts](src/threeApp/benchmark/PerformanceMonitor.ts) собирает расширенную статистику по проходам и измеряет время GPU только в тестовом режиме. [Методика, запуск tools/benchmark.ts и результаты](docs/units/settlement-performance.md) описывают игровой и непрерывный режимы. При изменениях отрисовки повтори сравнение на одной карте с одинаковыми настройками.

## Ресурсы и население

В `RenderWorker` у каждой карты свой [ResourceManager](src/core/ResourceManager.ts) в `party.gathering.stock`. После разгрузки сообщение `stock` передаёт `mapId`, вид ресурса и новый общий запас этого вида. В основном потоке `UiMain` сверяет ID карты и записывает значение в `ResourceManager.inst()`. [ResourceBar](src/ui/ResourceBar.ts) обновляет счётчики при изменении запасов и показывает подсказки при наведении, фокусе с клавиатуры или касании. [SVG-иконки](src/ui/resources.svg) встраиваются через Vite с помощью `?raw`.

После успешной генерации новой карты `UiMain` обнуляет запасы. Возврат из меню на ту же карту сохраняет запасы, остатки источников, поручения, груз и личные вещи. На обычной карте при `ready.placing` численность и вместимость равны нулю, панель скрыта. Сообщение `founded` передаёт `population` и `capacity` для первого показа **5/5**. В режиме испытаний оба значения приходят в `ready` и равны числу участников. Рост населения пока в планах.

Запасы источников на карте хранятся отдельно. В каждом участке `Patch` запись объекта занимает шесть чисел в `patch[kind]`, а остаток хранится в `patch.remaining[kind][instanceId]`. [Resources.ts](src/threeApp/terrain/Resources.ts) сопоставляет объекты с ресурсами и определяет начальный запас по размеру объекта.

[PropPicking.ts](src/threeApp/interaction/PropPicking.ts) проверяет видимые экземпляры с учётом прозрачности листвы. [Landscape](src/threeApp/scene/Landscape.ts) и [Party](src/threeApp/units/Party.ts) совместно определяют, что выбрано перед поверхностью земли или воды. `RenderWorker` передаёт сведения об объекте в поле `source` сообщения `order`. Осмотр не меняет заданный персонажу маршрут.

## Добыча и доставка

[Gathering.ts](src/threeApp/units/Gathering.ts) хранит поручения и груз по `UnitId` отдельно от инвентаря. Добывать все шесть ресурсов может любой житель. [Правила добычи](docs/game-design.md#добыча-и-доставка) описывают бонус профессии, влияние силы и ловкости. При подходе к источнику и крыльцу учитывай занятые места. Единица ресурса переходит из остатка в груз, а при разгрузке в ратуше — в общий запас. После доставки житель возвращается к источнику. Когда тот исчерпан, житель ищет ближайший доступный источник этого же ресурса в пределах 18 м от прежнего. Новый маршрут прерывает работу, сохраняя груз. Отказ в приказе сохраняет предыдущее поручение.

[GameClock.ts](src/threeApp/worker/GameClock.ts) задаёт шаг 1/60 с для движения и добычи. В обычной игре `RenderWorker` продвигает часы при отрисовке и по таймеру при отсутствии кадров. Выход в меню приостанавливает расчёт. В режиме испытаний сохраняется обновление по кадрам.

[WorkAnimation.ts](src/threeApp/units/WorkAnimation.ts) создаёт циклы [рубки](docs/units/gathering.webp), добычи киркой и [сбора ягод](docs/units/gathering-mobile.webp). На время работы `Wardrobe.describe` освобождает руки модели и подставляет нужный инструмент без изменения личных вещей. [Foliage.ts](src/threeApp/scene/Foliage.ts) открывает просвет в листве перед выбранным работником. После рубки остаётся пень, после сбора ягод — пустой куст. Оба сохраняют препятствие и связь с исходным индексом объекта. При рубке `Landscape.onTreeCut` обновляет лес на мини-карте только в затронутом участке и на его границах. Валуны и залежи исчезают. [Navigation.clearDeposit](src/threeApp/terrain/Navigation.ts) обновляет затронутые клетки с учётом воды, ратуши и оставшихся объектов.

## Модели и Blender

Модели создаём и редактируем в **Blender 5.3**. Папка установки на этом компьютере — `C:\Program Files\Blender Foundation\Blender 5.3`.

- **Персонажи.** Игра загружает `src/assets/wardrobe.glb`. В `tools/workers.blend` сцена `Scene` и файл `src/assets/workers.glb` сохраняют исходную пятёрку для тестов. Имена исходных моделей, скелетов и анимаций, например `Farmer`, `FarmerRig` и `FarmerWalk`, проверяет [workers.test.ts](test/workers.test.ts).
- **Базовые тела.** В сцене `Bases` объекты `Base_Male` и `Base_Female` содержат арматуры `MaleRig` и `FemaleRig` с одинаковой иерархией из 25 костей. После изменения внешности обнови [статический GLB](docs/units/base-bodies.glb), общий вид, [лица](docs/units/base-faces.webp) и три ракурса [мужчины](docs/units/base-male.webp) и [женщины](docs/units/base-female.webp) через [base_previews.py](tools/base_previews.py). Скрипт отсоединяет меши от арматур только в памяти.
- **Ходьба баз.** `MaleWalk` и `FemaleWalk` занимают кадры 0–24 при 24 кадрах/с. Цикл соответствует 1,26 м пути. После изменения баз, скелетов или движения запусти [base_walk.py](tools/base_walk.py). Он обновит [GLB с анимациями](docs/units/base-walk.glb) и виды [спереди](docs/units/base-walk-front.webp), [сбоку](docs/units/base-walk-side.webp) и [сзади](docs/units/base-walk-back.webp). Имена костей в Blender совпадают у обеих баз. Префиксы `Male_` и `Female_` добавляет экспортёр. Материалы для [обсуждения баз](docs/units/modular-characters.md) в игровую сборку не входят.
- **Библиотека деталей.** Сцена `Wardrobe` содержит `PartsMale` и `PartsFemale` с отдельными мешами тела, лица, волос, одежды и предметов. Кости и исходная поза соответствуют `Bases`. При правке баз синхронизируй обе сцены. [Описание слотов и скрываемых участков](docs/units/modular-characters.md#этап-3--библиотека-деталей) относится к [wardrobe.glb](docs/units/wardrobe.glb). Все варианты в нём находятся в начале координат.
- **Примерка.** [wardrobe.py](tools/wardrobe.py) собирает [пять комплектов](docs/units/outfits.glb) по одному мешу на персонажа, экспортирует библиотеку, обновляет [общий вид](docs/units/outfits.webp), [вид сзади](docs/units/outfits-back.webp), [смешанные комплекты](docs/units/outfits-mixed.webp), [анимацию](docs/units/outfits-walk.webp) и [демонстрационные портреты](docs/units/outfit-portraits/). [walk_webp.py](tools/walk_webp.py) собирает циклы WebP для `wardrobe.py` и `base_walk.py`. При запуске с `-- --game` скрипт экспортирует [игровой GLB](src/assets/wardrobe.glb) с локальными поворотами занятых рук и тремя анимациями `TrousersWalk`, `SkirtWalk` и `FemaleWalk`. Обе версии библиотеки собираются из `Wardrobe` без сохранения временных правок в Blender.
- **Исходные рабочие.** В [исходной позе](docs/units/workers.png) лесоруб держит топор, рудокоп — кирку, у фермерки руки свободны. У каждого один меш с цветами вершин. [Цикл ходьбы](docs/units/workers-walk.webp) занимает кадры 0–24 при 24 кадрах/с. Свободные руки сгибаются в локтях, кость `MinerHandR` ведёт кисть и кирку, `FarmerHemL` и `FarmerHemR` управляют задней частью юбки. Для экспорта временно помести все арматуры в начало координат, сохрани активные цвета вершин и анимации Actions. Материалы и нормали в GLB не нужны.
- **Портреты и иконки.** [portraits.py](tools/portraits.py) собирает стартовые комплекты из сцены `Wardrobe` и рендерит пять портретов 192 × 192 в [src/assets/portraits/](src/assets/portraits/). [item_icons.py](tools/item_icons.py) рендерит [атлас](src/assets/items.webp) и [список ключей](src/assets/items.json). При добавлении вещей сверяй `ItemDefinition.icon` с ключом меша в атласе. Портреты и атлас встраиваются через `?inline`, включая автономную сборку.
- **Окружение.** Генератор [scenery.py](tools/scenery.py) при запуске перезаписывает `tools/scenery.blend` и `src/assets/scenery.glb`. [Foliage](src/threeApp/scene/Foliage.ts) использует из этой библиотеки модели `BerryBush`, `ClayDeposit`, `IronDeposit`, `GoldDeposit` и их упрощённые варианты с суффиксом `Low`. Геометрия моделей общая для всех карт. Деревья и обычные валуны создаются программно.
- **Ратуша.** В [town-hall.blend](tools/town-hall.blend) восемь редактируемых мешей в корне сцены, общий материал, упакованный атлас и цвета вершин `Tint`. Фасад направлен по −Y в Blender и по +Z в игре. [export_hall.py](tools/export_hall.py) объединяет меши в памяти и записывает [town-hall.glb](src/assets/town-hall.glb) с одним мешем `TownHall`. Студийное окружение в экспорт не попадает. [town_hall.py](tools/town_hall.py) создаёт модель с нуля и **перезаписывает исходник Blender**. После ручной правки используй только экспортёр.

Для обновления GLB и [рендера ратуши](docs/buildings/town-hall.webp) выполни в PowerShell из корня проекта следующую команду. Для экспорта одного GLB убери `-- --preview`.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/export_hall.py -- --preview
```

Команды для экспорта исходной позы и ходьбы базовых тел из корня проекта в PowerShell

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/base_previews.py
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/base_walk.py
```

Команда для обновления библиотеки, комплектов и рендеров в `docs/units/`. Для экспорта только двух GLB добавь в конец `-- --glb-only`.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/wardrobe.py
```

Команды для обновления игровой библиотеки, портретов и иконок из корня проекта в PowerShell

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/wardrobe.py -- --game
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/portraits.py
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/item_icons.py
```

После изменения игровой библиотеки обнови [варианты для средних и дальних планов](tools/wardrobe_lod.py). Скрипт читает исходник заново для каждого уровня и экспортирует `src/assets/wardrobe-lod1.glb` и `src/assets/wardrobe-lod2.glb` без изменения `workers.blend`. Сохраняй имена деталей, порядок костей, цвета вершин и маски кожи.

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/wardrobe_lod.py
```

Команда для повторной генерации окружения из корня проекта в PowerShell

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --python-exit-code 1 --python tools/scenery.py
```

## Проверки и сборка

- `npm run typecheck` проверяет типы приложения и воркеров по [tsconfig.app.json](tsconfig.app.json) и [tsconfig.worker.json](tsconfig.worker.json).
- `npm test` запускает тесты Node.js. Тесты движения используют `src/assets/wardrobe.glb`. Сравнение с исходной пятёркой использует `src/assets/workers.glb`. [workers.test.ts](test/workers.test.ts) также проверяет имена, характеристики и портреты отряда, состав и масштаб `docs/units/base-bodies.glb`, совместимость скелетов и опору стоп при ходьбе в `docs/units/base-walk.glb`. [sources.test.ts](test/sources.test.ts) проверяет `scenery.glb`, размещение, запасы и выбор объектов.
- [gathering.test.ts](test/gathering.test.ts) проверяет все сочетания жителей и источников, профессию, груз, совместную добычу, прерывание работы, доставку, исчерпание, проходимость и игровые часы.
- [inventory.test.ts](test/inventory.test.ts) проверяет личные вещи, замену, снятие, удаление и отказ без изменения состояния. [movement.test.ts](test/movement.test.ts) проверяет в том числе двух жителей с одной моделью и смену экипировки на ходу.
- [assembly.test.ts](test/assembly.test.ts) проверяет игровую библиотеку, иконки, совпадение пяти сборок с `outfits.glb` во всех 24 кадрах, повторное использование и освобождение геометрии.
- [settlement.test.ts](test/settlement.test.ts) проверяет размеры поселения, воспроизводимость, разнообразие комплектов, совместимость LOD, матрицы поз, независимость движения, состав трёх проходов, выбор и подсчёт метрик.
- [render-statistics.test.ts](test/render-statistics.test.ts) проверяет расчёт FPS по интервалам, выдачу счётчиков последнего кадра, паузу и сброс при смене карты.
- [input.test.ts](test/input.test.ts) проверяет выбор цели при нажатии ЛКМ, поворот в обе стороны, отмену захвата и управление камерой. [placement.test.ts](test/placement.test.ts) проверяет общие действия с макетом, поворот ратуши на произвольный угол, отказы, сохранность карты до подтверждения и однократное основание поселения. [movement.test.ts](test/movement.test.ts) проверяет появление отряда только после подтверждения.
- [town-hall.test.ts](test/town-hall.test.ts) проверяет игровой GLB, обход стен и стартовый ракурс. [workers.test.ts](test/workers.test.ts) проверяет доступность входа для всей пятёрки, [movement.test.ts](test/movement.test.ts) — приказ подойти к ратуше.
- [wardrobe.test.ts](test/wardrobe.test.ts) сравнивает скелеты библиотеки с `base-walk.glb`, каталог с `wardrobe.glb` и стартовые комплекты с `outfits.glb`. Проверяет слоты, закрытые участки тела, объединение деталей, общий материал, портреты и ходьбу собранной пятёрки.
- `npm run build` проверяет типы, собирает сайт в `dist/` и создаёт автономный файл `dist/kingdoms.html` для открытия через `file://`.

[WorkerManager.ts](src/threeApp/worker/WorkerManager.ts) импортирует модели и текстуры из `src/assets/` через Vite. При изменении путей или форматов ресурсов проверь также [standalone.ts](tools/standalone.ts). Он встраивает воркер, GLB и JPG из `dist/assets/` в автономный HTML.
