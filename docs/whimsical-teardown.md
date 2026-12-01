# Whimsical: разбор канваса

Исследовано 2026-12-01 через Chrome (kimi-webbridge) на живой доске + анализ отданных браузеру бандлов
(`app.main`, `objects`, `menu`, `pages`, `views`, `defineProperty`, `highlight`, `notifications`, `guests` —
суммарно ~22 МБ несжатого JS, ~4.2 МБ по сети).

Всё ниже получено из публично отдаваемого клиентского кода и сетевого трафика собственной сессии.
Исходников Whimsical нет, имена функций минифицированы; восстановлена архитектура, а не код.

---

## 1. Технологический фундамент

| Слой | Что используется | Как определено |
|---|---|---|
| Язык ядра | **ClojureScript** + Google Closure (advanced optimizations) | глобал `goog`, паттерн арности `f.$bh ? f.$bh(x) : f.call(null, x)`, конструкторы `new w(null,6,5,w.EMPTY_NODE,[...])` = `PersistentVector`, `new T(null,1,[...])` = `PersistentArrayMap`, `x instanceof _l ? x.fqn : null` = `Keyword` |
| Сборка | **Vite** (code splitting, `modulepreload`) | имена чанков `app.main-<hash>.js`, `objects-<hash>.js` |
| UI-хром | **React** | `getDerivedStateFromProps`, `shouldComponentUpdate` в таблице lifecycle-методов |
| Схемы данных | **malli** | неймспейс `malli.*` в бандле |
| Стили | атомарный CSS, генерируемый на сборке | классы вида `us-29a0b051`, реестр `$(\`us-c3248181\`, <hash>, fn)` |
| Авто-раскладка | **elkjs** (Eclipse Layout Kernel, GWT→JS) | `org.eclipse.elk.alg.{layered,mrtree,force,radial,rectpacking,spore}`, `ElkLayered`, `CoffmanGrahamLayerer`, `MrtreeFactory` |
| Парсинг импорта | **instaparse**-подобный PEG-движок | `grammar / start-production / output-format / fail-index / node-builder / negative-listeners` |
| Провод | **Transit** (`application/transit+json`) | заголовки запросов, маркеры `~:keyword`, `~u<uuid>`, `~#DateTime`, backref'ы `^0`, `^7` |
| Realtime | бинарный **WebSocket** с автореконнектом | `/api/realtime2.sub`, `binaryType = 'arraybuffer'`, `maxReconnectionDelay: 2e4` |
| Орфография | **Hunspell**, словари по языкам подгружаются лениво | `lazy.modules.hunspell-*.js`, `/s/dictionaries/ru/index_*.dic` (643 КБ) |
| Шрифты | три собственных начертания: `Whimsical`, `Dinsical`, `Monsical` | строки в бандле, `font-family: Dinsical` в данных доски |
| Мониторинг | Sentry (browser + tracing), собственный `/api/perf.report` | — |

Web Workers и WebAssembly **не используются** — всё на главном потоке.

---

## 2. Структура отрисовки в DOM

```
#pane-<id>
└── .viewport
    └── #canvas-container-pane-<id>-<uuid>
        ├── <canvas>              ← весь контент доски, 2D-контекст, размер = viewport × devicePixelRatio
        └── .canvas-overlay .drop-zone
            └── <svg>             ← слой взаимодействия
                └── <g transform="scale(z z) translate(tx ty)">
                    ├── <g pointer-events="none">   выделение
                    ├── <g pointer-events="none">   hover
                    ├── <g>                          ручки / интерактив
                    └── <g pointer-events="none">   multiplayer
```

Ключевое разделение:

* **контент → Canvas 2D** (быстро, тайлится, кэшируется);
* **UI-хром поверх контента → SVG** (чёткие векторные рамки на любом зуме, бесплатный hit-test через DOM, легко анимировать);
* **редактирование текста → DOM-оверлей** (`contenteditable`), а не ввод по канвасу.

Один аффинный трансформ `scale(z) translate(tx, ty)` на корневой `<g>` синхронизирован с трансформом канваса —
мир и экран связаны одной парой `viewportScale` / `viewportOffset`.

Рендер-цикл на `requestAnimationFrame`. В фоновой вкладке rAF тормозится, и канвас физически
схлопывается в `1×1` — отрисовка полностью ленивая.

---

## 3. Движок рендеринга «Unicanvas»

Имя найдено в тексте предупреждения: `Unicanvas.zoomViewportToBounds(): canvasBounds is not set`.

### 3.1. Публичный API движка

```
setOnscreenCanvas, resizeCanvas, dispose
viewportOffset / setViewportOffset / panViewport / canPanViewport / canPanViewportDirection
viewportScale / setViewportScale / viewportMinScale / viewportMaxScale / zoomViewport
viewportRect / setViewportScaleOffset / addViewportListener
canvasBounds / setCanvasBounds / canvasBoundsPadding / contentBounds / zoomViewportToBounds
domToDrawCoord / drawToDomCoord
addLayer / removeLayer
setColorMap
loadImage / cacheImage / releaseImage
predraw / compositeNow / scheduleComposite / scheduleRedraw / scheduleTick / onNextPaint
calibrationCosts / recalibrate / measureRenderWork
stats / startStats / stopStats / statsUIConfig
toLoggableDrawOps
```

### 3.2. Слои

Фабрики слоёв в бандле: `createSolidLayer`, `createPatternLayer` (точечная сетка фона),
`createDrawLayer` (контент, тайлится), `createSpriteLayer`, `createHighlightRectLayer`,
`createScalingLabelLayer` (подписи, не масштабирующиеся с зумом), `createMinimapLayer`.

У слоя есть хуки `onViewportRectChanged`, `onPixelScaleChanged`, `onCanvasChanged`,
`onColorMapChanged`, `isHidden({viewportScale})`, `contentBounds`, `dispose`.

### 3.3. Display list: собственный ISA из draw-ops

Объекты **не** вызывают методы контекста напрямую. Каждый объект — «спрайт» с плоским массивом
операций `[opcode, arg1, arg2, …]`. Исполнитель — `Map<opcode, (ctx, args) => …>`.

Полный набор, 59 опкодов:

```
 0 ClearRect        15 SetFillStyle        30 Rect              45 DrawImage
 1 FillRect         16 SetStrokeStyle      31 RoundRect         46 DrawImageRect
 2 StrokeRect       17 SetShadowBlur       32 Fill              47 DrawImageSourceRect
 3 FillText         18 SetShadowColor      33 FillPath          48 DrawImageURL
 4 StrokeText       19 SetShadowOffsetX    34 Stroke            49 DrawImageURLRect
 5 SetLineWidth     20 SetShadowOffsetY    35 Clip              50 DrawImageURLSourceRect
 6 SetLineCap       21 BeginPath           36 ClipPath          51 SetImageSmoothingEnabled
 7 SetLineJoin      22 ClosePath           37 Rotate            52 SetImageSmoothingQuality
 8 SetMiterLimit    23 MoveTo              38 Scale             53 Save
 9 SetLineDash      24 LineTo              39 Translate         54 Restore
10 SetLineDashOffset 25 BezierCurveTo      40 Transform         55 DrawImageSourceSetRect
11 SetFont          26 QuadraticCurveTo    41 SetTransform      56 DrawImageSourceSetSourceRect
12 SetTextAlign     27 Arc                 42 ResetTransform    57 BeginImageSourceSetFallback
13 SetTextBaseline  28 ArcTo               43 SetGlobalAlpha    58 EndImageSourceSetFallback
14 SetDirection     29 Ellipse             44 SetGlobalCompositeOperation
```

Что это даёт:

* **сериализуемость** — `toLoggableDrawOps` пишет лог отрисовки для баг-репортов и воспроизведения;
* **оценка стоимости** — по списку операций можно предсказать время отрисовки (см. ниже);
* **перекраска темы без пересборки сцены** — `setColorMap` / `mapColor` подменяет цвета на уровне
  `SetFillStyle` / `SetStrokeStyle`;
* **картинки по URL** — `DrawImageURL*` резолвятся через пул изображений (`createImageBitmap`),
  есть srcset с фолбэком (`BeginImageSourceSetFallback`).

Отдельный штрих: `FillRect` пропускается, если `shadowBlur > 0 && globalCompositeOperation === 'source-over'
&& fillStyle` заканчивается на `, 0)` — обход случая «прозрачная заливка только ради тени».

### 3.4. Тайлы

Контентный слой режется на тайлы в мировых координатах (`tileSize`, есть `minTileSize`).

```
visibleTileGrid = { minX, minY, maxX, maxY }   // тайлы, попадающие в viewport
warmTileGrid                                    // visible, расширенный на (warmViewportRatio − 1)/2
                                                // с каждой стороны — предрендер «нимба» вокруг экрана
```

Тайл рендерится в `OffscreenCanvas` (бенчмарк гоняет 512×512), затем блитится в composite-канвас.
Счётчики: `cachedTileCount`, `maxCachedTiles`, `totalRedrawnWarmTiles`, `totalDownscaledTiles`
(переиспользование тайла меньшего разрешения, пока готовится точный), отладка —
`debugOutlineActiveTiles`, `debugShowTileSize`, `drawTileOverview`.

### 3.5. Калибровка производительности под устройство

Самая нетривиальная часть. При старте движок прогоняет микробенчмарки канваса:

```
fillRect · strokeRect · clearRect · fillText(5) · fillText(50) · strokeText(5)
fill(4seg) · fill(16seg) · stroke(4seg) · stroke(16seg)
drawImage · drawImageScaled · clip · fillRect+shadow
spriteOverhead · tileComposite
```

Результат — таблица `calibrationCosts` в микросекундах на операцию для **этой** машины и браузера.

Дальше для каждого тайла считается `estimatedCostUs = Σ(spriteOverhead + стоимость ops спрайта)` и
принимается решение:

* `estimatedCostUs < calibrationCosts.tileComposite` → тайл **рисуется напрямую** на экран;
  кэшировать дороже, чем перерисовать;
* иначе → тайл **кэшируется** в offscreen и блитится.

Периодический `rebalance` (`rebalanceInterval`) сортирует тайлы по убыванию стоимости и держит в кэше
только `maxCachedTiles` самых дорогих, остальные понижает до direct-draw (в логе — `[rebalance] promote … to cached`).
Выше `forceDirectDrawScaleThreshold` по зуму тайлинг отключается целиком.

То есть стратегия кэширования не захардкожена, а выводится из измеренной производительности железа.

### 3.6. Прочее в движке

* `ResizeObserver` на composite-канвасе → авторесайз; отслеживание смены `devicePixelRatio`.
* Обработка `contextlost` / `contextrestored` с полной перерисовкой.
* Пул изображений с явными `cacheImage` / `releaseImage`.
* Встроенный оверлей статистики (`statsUIConfig`, `startStats` / `stopStats`).

---

## 4. Модель ввода: конечный автомат указателя

Ввод не разбросан по обработчикам — это явный FSM.

**Состояния:** `pending · drag-selecting · panning · delegating`

**События:** `space-down · space-up · press · surface-press · delegate-start · move · release ·
shift · modifier · escape · blur · cancel · touch-pan · dispose`

**Команды:** `arm · disarm · pan-start · pan-to · pan-end · select-start · select-update · select-end ·
select-cancel · click-background · delegate-move · delegate-key · delegate-finish · delegate-cancel ·
take-press · take-release · auto-pan · start · stop · suppress-click · trace`

`delegating` — режим, в котором поток указателя целиком перехватывает инструмент (рисование связи,
растягивание фигуры, лассо). `take-press` / `take-release` позволяют инструменту «забрать» уже начатый
жест. `auto-pan` — автопрокрутка при подтаскивании к краю. `suppress-click` гасит клик после драга.
`trace` — режим трассировки для отладки.

Модули ввода: `board.pointer`, `board.input.views`, `board.hover.views`, `board.selection.views`,
`board.movable.views.selection`, `board.views.keyboard`.

---

## 5. Модель документа

### 5.1. Типы объектов сцены

```
shape · sticky · text · topic (узел mind map) · line · arrow · callout · table · notation-table ·
list · section · group · container · pool · lane · image · icon · emoji · code · freehand · video ·
embed · card · milestone · timeline · legend · braces · caption · divider · stencil · mockup ·
window · lifeline (sequence) · outside-label · activity · dates · matrix · block · chart · drawing · media
```

### 5.2. Геометрия фигур

```
rect · ellipse · diamond · pill · cloud · star · parallelogram · flipped-parallelogram ·
trapezoid · triangle · hexagon · cylinder · cross · left-brace · right-brace
```

### 5.3. Связи (connector)

* маршрутизация: `curvy · angular · straight`
* обводка: `outline · dashes`
* наконечники: `arrow · circle · diamond · fork · one-many · one-one · zero-many · zero-one ·
  small-circle · filled-circle · person · text` (нотация «воронья лапка» для ER)
* якоря: `left · right · top · bottom`, плюс `from` / `to`

### 5.4. Mind map

* отношения: `child · sibling · root-child · non-mindmap-parent`
* ориентации: `orientation/td · orientation/bt · orientation/lr · orientation/rl`
* раскладка — ELK `mrtree`

### 5.5. Семейства диаграмм

`flowchart · state · sequence · er · class · mindmap`

### 5.6. Палитра и размеры

16 именованных цветов: `white gray charcoal black red orange yellow lime green teal cyan azure
blue purple magenta` (+ прозрачный).
Шкала размеров: `xs · s · m · l0 · l1`.
Цвет в модели — имя, не hex; конкретный hex выдаёт тема через `colorMap`.

### 5.7. Библиотека wireframe-виджетов

```
button · chip · textarea · avatar · button-group · input · select · checkboxes · radios · toggle · slider
breadcrumbs · bar · menu · list · tree · accordion · table · calendar
map · video · webcam · audio · keyboard · text · divider · media-controls · swatch · captcha ·
toolbar · window · device · cell
```

---

## 6. Текст

Собственная раскладка текста. Модель прогона (run):

```
text · style · baseline · font · font-metrics · break? · whitespace? · width · marks ·
first-mark-ids · last-mark-ids · inset-left · inset-right · word-break? · no-layout · run-start · run-end
```

Измерение — через отдельный канвас `1×1`: `measureText` с `fontKerning`, метрики берутся из
`fontBoundingBoxAscent/Descent`. `marks` — инлайновое форматирование (жирный, ссылка, код),
`insets` — обтекание вокруг иконок внутри строки.

Редактирование происходит в DOM-оверлее; канвас рисует уже разложенный результат.
Единицы навигации курсора: `character · cursor · word · forward · backward · line`.

---

## 7. Авто-раскладка

Целиком упакован **elkjs**. Доступные алгоритмы в бандле:

| Алгоритм | Применение |
|---|---|
| `layered` | flowchart / диаграммы со связями; внутри — Coffman–Graham, MinWidth, StretchWidth, BreadthFirst/DepthFirstModelOrder слоеры, network simplex, greedy switch для минимизации пересечений, маршрутизация петель, компакция |
| `mrtree` | деревья и mind map |
| `force`, `stress` | силовые раскладки |
| `radial` | радиальные |
| `rectpacking` | упаковка прямоугольников |
| `spore` | устранение наложений (`RectangleStripOverlapRemover`, `ScanlineOverlapCheck`) |

В UI это «Auto-layout top to bottom» (`shift-alt-v`), «Auto-layout left to right» (`shift-alt-h`),
«Layout mindmap» (`shift-f12`).

---

## 8. Синхронизация и хранение

### 8.1. Дерево файлов — HTTP, инкрементально

`POST /api/items.sync`, `application/transit+json`.

Запрос:
```clojure
{:stag-before 3, :deleted? true, :return-log? false, :parent-id #uuid "8d0dc8eb-…"}
```

Ответ:
```clojure
{:stag 3
 :parent {:item-id #uuid "…" :item-type :file :parent-id #uuid "…"
          :workspace-id #uuid "…" :access :readwrite :owned? true
          :created #inst "2026-12-01T15:01:48.494Z"
          :data {:file-type :board :title "" :version-id #uuid "…"
                 :theme-id #uuid "…" :font-family "Dinsical"
                 :order [34] :lib-refs {…} :default-style nil
                 :created-by #uuid "…" :updated-by #uuid "…"
                 :task-container-id #uuid "…"}}
 :changes ()}
```

`stag` — монотонный счётчик версии поддерева; клиент присылает, что у него есть, сервер досылает дельту.
Никакого CRDT: порядок операций назначает сервер.

### 8.2. Содержимое доски — WebSocket

`/api/realtime2.sub`, бинарный (`arraybuffer`), поверх reconnecting-обёртки.
Подписка оформляется **на файл**; в query уходят id файла, сессия, признак первичного подключения
и base64-курсор (позиция в логе изменений). Модули: `file.state.ops`, `file.state.upd`,
`file.state.tree`, `file.state.multiplayer`.

### 8.3. Мультиплеер

`board.multiplayer.views`, `board.multiplayer.selection.state`.
Режимы отображения чужого выделения: `multiplayer-outlines · multiplayer-rect · outlines`.
Уровни доступа: `readwrite · comment · view`.

### 8.4. История

Undo/redo локальные (`defmod-z` / `defmod-shift-z` / `defmod-y`), плюс серверная «Time machine»
(кнопка в нижней панели) и `page.debug.views.undo`.

---

## 9. Импорт

Вшиты конвертеры чужих форматов (распознаются по характерным наборам типов):

* **Excalidraw** — `rectangle, diamond, ellipse, stickynote, text, freedraw, frame, magicframe, image, embeddable, line, group`
* **tldraw** — `image, video, embed, bookmark, geo, text, note, frame, group, draw, highlight, line`
* **FigJam** — `shape, sticker, image, document, note`
* **Miro** — `note, text, shape, sticker, link, loop, image, document, grid, list`
* **Mermaid** — парсер state / class диаграмм (`state, declaration, transition, composite, note, class-def, class, style`)
* **PlantUML** — парсер (`actor, systemBoundary, package, usecase, skinparam, allowmixing, newpage, …`)

Типизированные ошибки импорта:
`too-deep · too-large · invalid-envelope · invalid-data · invalid-host · unsupported-version ·
unsupported-codec · invalid-objects · invalid-hierarchy · empty-scene · no-supported-objects ·
conversion-failed · out-of-range`

---

## 10. Полный каталог инструментов и горячих клавиш

Извлечён из таблиц шорткатов в бандле.

### Инструменты
| Клавиша | Инструмент |
|---|---|
| `c` | связь (connector) |
| `t` | текст |
| `n` | стикер |
| `m` | mind map |
| `x` | иконка |
| `i` | импорт изображения |
| `h` / `shift-h` | freehand: перо / маркер |
| `w` | режим wireframe |
| `shift-c` | режим карточек |
| `a` | заметка (в режиме плана) |
| `s` | стек (в режиме плана) |

Freehand полностью: `pen · marker · eraser · lasso`.

### Фигуры
`r` прямоугольник · `o` эллипс · `d` ромб · `u` пилюля · `p` параллелограмм · `g` треугольник ·
`f` шестиугольник · `y` цилиндр · `j` облако · `v` звезда · `c` крест · `b` левая скобка ·
`l` разделитель · `e` таблица · `a` аннотация · `s` фигура (по умолчанию)

### Создание и навигация
| | |
|---|---|
| `alt-↑/↓/←/→` | новая фигура сверху / снизу / слева / справа |
| `tab` | дочерний узел mind map |
| `shift-tab` | выбрать родителя |
| `defmod-enter` | узел-сосед |
| `alt-enter` | родительский узел |
| `↑↓←→` | навигация / панорама |
| `shift-f12` | разложить mind map |

### Правка
| | |
|---|---|
| `defmod-c/x/v` | копировать / вырезать / вставить |
| `defmod-alt-c` | скопировать стиль |
| `defmod-shift-c` | скопировать как картинку |
| `defmod-l` | ссылка на объект |
| `defmod-d` | дублировать |
| `defmod-shift-d` | сохранить стиль по умолчанию |
| `defmod-shift-g` | разгруппировать |
| `backspace` / `delete` | удалить |
| `defmod-backspace` | удалить, сохранив связи |
| `enter` / `defmod-r` | редактировать объект |
| `esc` | выйти из контекста |
| `defmod-a` | выделить всё |
| `defmod-z` / `defmod-shift-z` / `defmod-y` | undo / redo |
| `shift-↑/↓/←/→` | сдвиг крупным шагом |
| `defmod-↑/↓/←/→` | сдвиг на 1 px |
| `defmod-shift-↑/↓/←/→` | изменение размера |
| `shift-alt-v` / `shift-alt-h` | авто-раскладка вниз / вправо |
| `shift-ctrl-c` | захватить детей фрейма |
| `defmod-alt-m` | комментарий |
| `shift-alt-c` | бейджи комментариев |
| `defmod-p` | печать |

### Sequence-диаграммы
`defmod-enter` добавить событие · `shift-↑/↓` двигать событие · `shift-←/→` сдвигать ·
`alt-←/→` добавить участника · `defmod-←/→` двигать конец связи · `-` пунктир · `f` развернуть концы

---

## 11. Что отсюда стоит забрать

1. **Canvas для контента + SVG-оверлей для UI.** Контент выигрывает от тайлинга, рамки выделения — от
   векторного DOM с бесплатным hit-test'ом.
2. **Draw-ops как данные, а не императивные вызовы.** Это сразу даёт сериализацию, логирование,
   перекраску тем и — главное — предсказание стоимости отрисовки.
3. **Калибровка под устройство вместо эвристик.** Решение «кэшировать тайл или рисовать напрямую»
   принимается по измеренным микросекундам.
4. **Тёплая зона тайлов** вокруг viewport — панорама не упирается в пустые квадраты.
5. **FSM для указателя** с явной делегацией инструментам. Это снимает весь класс багов
   «залипшего драга».
6. **Цвет как имя, а не hex.** Тема резолвит в момент отрисовки → светлая/тёмная без миграций данных.
7. **ELK вместо своей раскладки.** Задача разложить граф без пересечений решена и оттестирована.
8. **Инкрементальный sync с серверным порядком** проще CRDT, но требует своего сервера.
   Для одиночной разработки это как раз то место, где стоит отступить от Whimsical (см. план).
