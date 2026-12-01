# План: свой канвас уровня Whimsical

Основан на разборе в [whimsical-teardown.md](whimsical-teardown.md).

---

## 0. Развилка, которую надо пройти до первой строчки кода

Whimsical — это ~4.2 МБ клиентского кода, свой рендер-движок, свой текстовый лейаут, свой
realtime-бэкенд и три собственных шрифта. Команда делала это годами. Поэтому сначала честный выбор:

| Вариант | Что получаешь | Чего стоит | Когда брать |
|---|---|---|---|
| **A. Свой движок с нуля** (как ниже) | полный контроль, никакого чужого рантайма, можно точно повторить архитектуру Whimsical | 3–6 месяцев до чего-то, чем приятно пользоваться | канвас — это и есть продукт |
| **B. tldraw SDK** | готовые shapes, выделение, undo, мультиплеер, биндинги; React-рендер в DOM/SVG | лицензия (watermark или коммерческая), чужая модель данных, потолок производительности на DOM-рендере | канвас — средство, продукт в другом месте |
| **C. Excalidraw как база** | MIT, canvas-рендер, живое сообщество | заточен под скетчи, не под структурные диаграммы; mind map и авто-раскладки нет | нужен рисовательный, а не диаграммный канвас |

Дальше — вариант **A**, потому что просьба была «такой же канвас с такими же инструментами».
Но **B** даёт работающий mind map за неделю, и если цель — продукт поверх канваса, это разумнее.

> **Итог: не A и не B.** Требования уточнились — содержимое в `.md`, кривые рёбра,
> анимации, минимум зависимостей, — и задача оказалась на порядок уже клона Whimsical.
> Собран свой холст на нулевых зависимостях: 11 КБ gzip, ~2 300 строк, панорама 0.1 мс
> на кадр при 3 900 узлах. См. [README](../README.md). Документ ниже сохранён как разбор
> варианта A — он остаётся верным, если понадобятся доски на десятки тысяч объектов.
>
> **Вариант B проверен** замерами на прототипе —
> [tldraw-evaluation.md](tldraw-evaluation.md). Коротко: tldraw держит 2000–4000 объектов
> и экономит ~10 недель из 14, но рёбра надо рисовать своим слоем, создавать объекты
> только пакетами, а лицензия для продакшена — переговорный годовой платёж.
> Тайловый рендер в него не вкрутить: это и есть граница между вариантами A и B.

---

## 1. Стек

```
TypeScript 5.x · Vite · pnpm
React 19 — только UI-хром (панели, меню, диалоги). Канвас React не касается.
Zustand — состояние UI-хрома
Yjs + y-indexeddb + y-websocket — модель документа, персист, realtime, undo
elkjs — авто-раскладка (в Web Worker)
Vitest + Playwright — тесты
```

Почему **Yjs вместо своего op-log'а**: Whimsical может позволить себе серверный порядок операций,
потому что у них есть сервер. Yjs даёт CRDT, offline-first, `y-indexeddb` из коробки, `awareness`
для чужих курсоров и `UndoManager` со скоупом по origin — это экономит те самые месяцы, которые
иначе уйдут на свой протокол. Платишь размером документа и тем, что merge-семантику выбираешь не ты.

Почему **не Konva / Fabric / PixiJS**: это scene-graph библиотеки, которые держат объект на каждый
примитив и рисуют всё заново. Они не дают ни тайлинга, ни display-list'а, ни оценки стоимости —
то есть ровно того, из-за чего канвас Whimsical тянет большие доски.

Почему **не WebGL сразу**: текст в WebGL — это атласы глифов, собственный шейпинг и боль с
субпиксельным рендерингом. Canvas 2D с тайлами держит десятки тысяч объектов. К WebGL имеет смысл
идти, когда упрёшься, и тогда ISA draw-ops уже будет готовым промежуточным представлением.

---

## 2. Структура репозитория

```
mindmap/
├─ packages/
│  ├─ engine/          # Unicanvas-аналог. Ноль знаний о предметной области.
│  │   ├─ ops.ts              # опкоды draw-ops + исполнитель
│  │   ├─ sprite.ts           # спрайт = bounds + ops[]
│  │   ├─ layer/              # solid, pattern, draw(tiled), sprite, highlight, label, minimap
│  │   ├─ tiles.ts            # сетка тайлов, visible/warm, кэш, rebalance
│  │   ├─ calibration.ts      # микробенчмарки устройства
│  │   ├─ viewport.ts         # scale/offset, dom↔draw, зум к bounds
│  │   ├─ images.ts           # пул ImageBitmap
│  │   └─ stats.ts
│  ├─ model/           # схема документа, Yjs-привязка, операции
│  │   ├─ schema.ts           # типы объектов (zod)
│  │   ├─ doc.ts              # Y.Doc, Y.Map объектов, индексы
│  │   ├─ geometry.ts         # bounds, трансформы, пересечения
│  │   ├─ spatial.ts          # R-tree для hit-test и запросов по viewport
│  │   └─ ops/                # создать/удалить/переместить/изменить стиль/связать
│  ├─ render/          # модель → спрайты. Мост между model и engine.
│  │   ├─ shapes/             # рисование каждого типа объекта в draw-ops
│  │   ├─ connectors/         # маршрутизация и наконечники
│  │   └─ text/               # раскладка текста в runs, измерение, кэш
│  ├─ interact/        # FSM указателя, инструменты, выделение, ручки
│  │   ├─ pointer-fsm.ts
│  │   ├─ tools/              # select, pan, shape, connector, text, sticky, mindmap, freehand
│  │   └─ overlay/            # SVG-слой: выделение, hover, ручки, курсоры
│  ├─ layout/          # обёртка над elkjs в воркере
│  └─ ui/              # React-хром
└─ apps/
   └─ web/
```

Движок (`engine`) принципиально не знает, что такое «стикер» или «связь». Он знает тайлы, спрайты
и draw-ops. Это ровно то разделение, которое есть у Whimsical, и оно позволяет тестировать рендер
без продукта и наоборот.

---

## 3. Движок: что реализовать

### 3.1. Draw-ops

```ts
export const enum Op {
  ClearRect, FillRect, StrokeRect, FillText, StrokeText,
  SetLineWidth, SetLineCap, SetLineJoin, SetMiterLimit, SetLineDash, SetLineDashOffset,
  SetFont, SetTextAlign, SetTextBaseline,
  SetFillStyle, SetStrokeStyle,
  SetShadowBlur, SetShadowColor, SetShadowOffsetX, SetShadowOffsetY,
  BeginPath, ClosePath, MoveTo, LineTo, BezierCurveTo, QuadraticCurveTo,
  Arc, ArcTo, Ellipse, Rect, RoundRect,
  Fill, FillPath, Stroke, Clip, ClipPath,
  Rotate, Scale, Translate, Transform, SetTransform, ResetTransform,
  SetGlobalAlpha, SetGlobalCompositeOperation,
  DrawImage, DrawImageRect, DrawImageSourceRect, DrawImageURL, DrawImageURLRect,
  Save, Restore,
}

export type DrawOp = [Op, ...(number | string | Path2D)[]];

const EXEC: Record<Op, (ctx: CanvasRenderingContext2D, op: DrawOp, env: Env) => void> = { … };
```

Правила, которые стоит заложить сразу:

* `SetFillStyle` / `SetStrokeStyle` принимают **имя цвета из палитры**, а не hex. Резолв — через
  `env.colorMap` в момент исполнения. Смена темы = смена мапы + перерисовка, без касания модели.
* `DrawImageURL` принимает URL; исполнитель берёт `ImageBitmap` из пула, при промахе ставит в
  очередь загрузки и рисует плейсхолдер.
* Никакой op не должен зависеть от состояния вне `Save` / `Restore` — иначе тайлы не будут
  независимыми.

### 3.2. Спрайт

```ts
interface Sprite {
  id: string;
  bounds: Rect;        // в мировых координатах
  ops: DrawOp[];
  estimatedCostUs: number;   // −1 = не оценён
  needsReestimate: boolean;
}
```

Спрайт пересобирается только при изменении своего объекта в модели. Это retained mode: кадр не
перестраивает display list, он выбирает тайлы и исполняет готовые ops.

### 3.3. Тайлы

```ts
const tileSize = 512;              // в мировых единицах, подбирается калибровкой
const warmViewportRatio = 1.5;     // нимб предрендера вокруг экрана

visibleTileGrid = tilesCovering(viewportRect)
warmTileGrid    = expand(visibleTileGrid, (warmViewportRatio - 1) / 2)
```

Тайл хранит: позицию, список спрайтов, `estimatedCostUs`, флаги `dirty` / `direct`, `OffscreenCanvas`.

Кадр:
1. пересчитать `visibleTileGrid` / `warmTileGrid`, если изменился viewport;
2. для грязных тайлов: `direct` → исполнить ops прямо в composite-контекст с клипом по тайлу;
   иначе → исполнить в offscreen и пометить чистым;
3. сблитить кэшированные тайлы в composite;
4. в простое (`requestIdleCallback`) догрести тёплые тайлы.

### 3.4. Калибровка

```ts
const BENCH = ['fillRect','strokeRect','clearRect','fillText(5)','fillText(50)','strokeText(5)',
               'fill(4seg)','fill(16seg)','stroke(4seg)','stroke(16seg)',
               'drawImage','drawImageScaled','clip','fillRect+shadow',
               'spriteOverhead','tileComposite'] as const;
```

Гонять на `OffscreenCanvas(64,64)` и `(512,512)`, результат в микросекундах, кэшировать в
`localStorage` с ключом из `navigator.userAgent` + `devicePixelRatio` и TTL. Повторять при
`recalibrate()`.

Решение по тайлу:
```ts
tile.direct = tile.estimatedCostUs >= 0 && tile.estimatedCostUs < costs.tileComposite;
```
Плюс rebalance раз в `rebalanceInterval`: отсортировать по стоимости убыв., держать в кэше
`maxCachedTiles` самых дорогих.

Это не оптимизация «на потом». Без неё на слабых машинах кэш тайлов делает только хуже, и это
обнаруживается уже на второй сотне объектов.

### 3.5. Слои

```ts
interface Layer {
  contentBounds?: Rect;
  isHidden?(v: ViewportInfo): boolean;
  onViewportRectChanged?(v: ViewportInfo): void;
  onPixelScaleChanged?(v: ViewportInfo): void;
  onCanvasChanged?(e: { canvas, ctx, previousCanvas }): void;
  onColorMapChanged?(): void;
  draw(ctx: CanvasRenderingContext2D, v: ViewportInfo): void;
  dispose?(): void;
}
```

Порядок: `solid` (фон) → `pattern` (точечная сетка, рисуется `createPattern`, не циклом) →
`draw` (тайлы контента) → `highlight` → `scalingLabel` → `minimap`.

### 3.6. Обязательная гигиена

* `ResizeObserver` на канвасе + слушатель `matchMedia('(resolution: …)')` на смену DPR;
* `contextlost` / `contextrestored` → сброс всех тайлов и перерисовка;
* `devicePixelRatio` в размер backing store, CSS-размер отдельно;
* рендер только по `requestAnimationFrame`, с объединением запросов (`scheduleRedraw` vs
  `scheduleComposite` — перерисовка тайлов и просто композит это разные стоимости).

---

## 4. Модель документа

```ts
type Color = 'white'|'gray'|'charcoal'|'black'|'red'|'orange'|'yellow'|'lime'|'green'
           | 'teal'|'cyan'|'azure'|'blue'|'purple'|'magenta'|'transparent';
type Size  = 'xs'|'s'|'m'|'l0'|'l1';

interface BaseObject {
  id: string;
  type: ObjectType;
  parentId: string | null;     // группы, секции, контейнеры
  x: number; y: number; w: number; h: number;
  rotation?: number;
  z: string;                   // fractional index — вставка между без перенумерации
  style: { fill: Color; stroke: Color; strokeWidth: Size; dashed?: boolean };
  text?: RichText;
  locked?: boolean;
}

type ObjectType =
  | 'shape' | 'sticky' | 'text' | 'topic' | 'connector' | 'callout'
  | 'table' | 'list' | 'section' | 'group' | 'container' | 'lane'
  | 'image' | 'icon' | 'emoji' | 'code' | 'freehand' | 'embed'
  | 'card' | 'divider' | 'caption' | 'wireframe';

interface ShapeObject extends BaseObject {
  type: 'shape';
  geometry: 'rect'|'ellipse'|'diamond'|'pill'|'cloud'|'star'|'parallelogram'
          | 'flipped-parallelogram'|'trapezoid'|'triangle'|'hexagon'|'cylinder'
          | 'cross'|'left-brace'|'right-brace';
}

interface ConnectorObject extends BaseObject {
  type: 'connector';
  from: Endpoint; to: Endpoint;
  routing: 'straight'|'angular'|'curvy';
  startCap: Cap; endCap: Cap;
}
type Endpoint = { objectId: string; anchor: 'left'|'right'|'top'|'bottom'|'auto' }
              | { x: number; y: number };
type Cap = 'none'|'arrow'|'circle'|'diamond'|'fork'
         | 'one-many'|'one-one'|'zero-many'|'zero-one'|'filled-circle';

interface TopicObject extends BaseObject {      // узел mind map
  type: 'topic';
  mindmapId: string;
  parentTopicId: string | null;
  side: 'left'|'right';                          // для td/bt — 'top'/'bottom'
  collapsed?: boolean;
}
```

В Yjs: `Y.Map<objectId, Y.Map<field, value>>`. Текст — `Y.Text` внутри объекта, чтобы совместное
редактирование подписи работало посимвольно. Порядок (`z`) — **fractional index** строкой
(`fractional-indexing`), чтобы вставка между двумя объектами не трогала остальные.

Пространственный индекс: `rbush` поверх `bounds`, обновляется на изменение объекта. Нужен и для
hit-test'а, и для «какие спрайты попадают в тайл».

Hit-test двухфазный: R-tree по bbox → точная проверка геометрией (`Path2D.isPointInPath` на
кэшированном пути объекта, для связей — расстояние до полилинии/кривой с допуском).

---

## 5. Ввод: FSM

```ts
type State = 'idle' | 'armed' | 'panning' | 'dragSelecting' | 'delegating';

type Event =
  | {t:'pointerDown', …} | {t:'pointerMove', …} | {t:'pointerUp', …}
  | {t:'spaceDown'} | {t:'spaceUp'} | {t:'modifier', shift, alt, meta}
  | {t:'escape'} | {t:'blur'} | {t:'cancel'} | {t:'wheel', …} | {t:'touchPan', …};

interface ToolDelegate {
  onStart(ctx: ToolCtx): void;
  onMove(ctx: ToolCtx): void;
  onFinish(ctx: ToolCtx): void;
  onCancel(): void;
  onKey?(e: KeyboardEvent): boolean;
  wantsAutoPan?: boolean;
}
```

Переходы, которые надо заложить сразу, иначе потом переписывать:

* `space` зажат → `panning` независимо от активного инструмента, с восстановлением предыдущего состояния;
* `escape` / `blur` / `pointercancel` → всегда `onCancel()` делегата и возврат в `idle`.
  Потеря фокуса окна посреди драга — самый частый источник «залипания»;
* движение меньше порога (~4 px) после `pointerDown` не начинает драг → это клик;
* после драга — `suppressClick` на один клик;
* `autoPan`: когда указатель ближе N px к краю во время делегирования, viewport едет сам,
  а делегату продолжают идти `onMove` с пересчитанными мировыми координатами;
* `setPointerCapture` на элементе канваса на время жеста.

Инструменты как делегаты: `select`, `pan`, `shape(geometry)`, `connector`, `text`, `sticky`,
`mindmap`, `freehand(pen|marker|eraser|lasso)`, `icon`, `image`, `comment`.

---

## 6. Оверлей взаимодействия

Отдельный `<svg>` поверх канваса, абсолютно позиционированный, с одним корневым
`<g transform="scale(z) translate(tx ty)">`, синхронным с viewport движка. Внутри группы:

1. `hover` (`pointer-events: none`) — подсветка объекта под курсором, точки привязки связей;
2. `selection` (`pointer-events: none`) — рамки выделения, bbox группы;
3. `handles` — ручки ресайза/вращения, точки маршрута связи (**единственная** группа с
   `pointer-events`, за счёт чего ручки хит-тестятся браузером бесплатно);
4. `multiplayer` (`pointer-events: none`) — чужие курсоры и выделения из Yjs awareness.

Рисовать ручки `vector-effect="non-scaling-stroke"` и контр-масштабировать их размер
(`transform: scale(1/z)` на самой ручке), чтобы они не росли с зумом.

Редактирование текста — отдельный `contenteditable`-div, позиционируемый поверх объекта,
со шрифтом и метриками, совпадающими с канвасным рендером. Спрайт объекта на время редактирования
рисуется без текста.

---

## 7. Текст

Самый недооценённый по трудоёмкости кусок. Порядок действий:

1. **Измерение.** Один скрытый канвас `1×1`, `ctx.font` из `{family, size, weight, style}`,
   `measureText` + `fontBoundingBoxAscent/Descent` для базовой линии. Кэш ширин по
   `(font, строка)` в `Map` с LRU — без кэша перерисовка текста съест кадр.
2. **Сегментация.** `Intl.Segmenter(locale, {granularity:'word'})` для точек переноса и
   `'grapheme'` для позиций курсора. Своя таблица правил переноса не нужна.
3. **Раскладка в runs.** Прогон = непрерывный кусок с одинаковым стилем:
   `{text, font, width, ascent, descent, marks, runStart, runEnd}`. Строка = массив прогонов.
   Поддержать: перенос по словам, `word-break` для длинных токенов, вертикальное выравнивание,
   insets (место под инлайновые иконки).
4. **Отрисовка.** `FillText` на прогон с уже вычисленной baseline. Не класть в ops целую строку —
   стили ломаются на границах прогонов.
5. **Автоподбор размера** объекта под текст (как у стикеров Whimsical) — бинарный поиск по
   размеру шрифта до вмещения.

Шрифты грузить через `FontFace` + `document.fonts.ready` **до** первой раскладки, иначе все
измерения придётся инвалидировать после подмены фоллбэка.

---

## 8. Авто-раскладка

`elkjs` в Web Worker (у Whimsical он на главном потоке — это место, где стоит сделать лучше).

```ts
// flowchart
{ algorithm: 'layered', 'elk.direction': 'DOWN',
  'elk.layered.spacing.nodeNodeBetweenLayers': 60,
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP' }

// mind map
{ algorithm: 'mrtree', 'elk.direction': 'RIGHT', 'elk.spacing.nodeNode': 24 }
```

Применять результат одной транзакцией Yjs, чтобы undo откатывал раскладку целиком, и
анимировать переход позиций (300 мс, ease-out) — без анимации авто-раскладка выглядит как сбой.

---

## 9. Синхронизация

```
Y.Doc
 ├─ objects:  Y.Map<id, Y.Map>
 ├─ meta:     Y.Map          (title, theme, fontFamily)
 └─ awareness: курсор, выделение, имя, цвет пользователя
```

* персист локально — `y-indexeddb` (offline-first бесплатно);
* сеть — `y-websocket` (свой сервер на `ws` + `y-leveldb`/Postgres) или управляемый провайдер;
* undo — `Y.UndoManager` со `trackedOrigins = {local}`, чтобы не откатывать чужие правки;
* курсоры — `awareness`, троттлинг 50 мс, своя позиция не отправляется в простое.

На старте (фазы 1–3) сеть вообще не нужна: `Y.Doc` + `y-indexeddb` дают undo и персист,
а `y-websocket` подключается одной строкой позже.

---

## 10. Дорожная карта

| Фаза | Срок* | Результат | Критерий готовности |
|---|---|---|---|
| **1. Движок** | 2–3 нед. | draw-ops, спрайты, слои, viewport, pattern-слой, калибровка, тайлы | 20 000 прямоугольников, панорама и зум держат 60 fps; стат-оверлей показывает долю кэшированных тайлов |
| **2. Модель и hit-test** | 1–2 нед. | Y.Doc, схема, R-tree, двухфазный hit-test, fractional index | добавление/удаление/перемещение объекта перерисовывает только затронутые тайлы |
| **3. Ввод и выделение** | 2 нед. | pointer FSM, SVG-оверлей, select/pan, рамка выделения, ручки ресайза, undo | выделение, перетаскивание, ресайз, multi-select, undo/redo; жест не залипает при alt-tab |
| **4. Фигуры и текст** | 3–4 нед. | 15 геометрий, стикеры, текст, раскладка текста, палитра 16 цветов, темы через colorMap | двойной клик → ввод текста; смена темы без перезагрузки |
| **5. Связи** | 2 нед. | коннекторы, якоря, 3 режима маршрутизации, наконечники, перепривязка при движении | связь между двумя фигурами переживает перемещение и ресайз обеих |
| **6. Mind map** | 2 нед. | topic-узлы, `tab` / `enter` / `shift-tab`, 4 ориентации, сворачивание ветки, ELK mrtree | mind map из 200 узлов строится клавиатурой без мыши |
| **7. Авто-раскладка и миникарта** | 1 нед. | elkjs в воркере, анимация, minimap-слой | `shift-alt-v` раскладывает flowchart без пересечений |
| **8. Мультиплеер** | 2 нед. | y-websocket, awareness, чужие курсоры и выделения | два окна редактируют одну доску без расхождений |
| **9. Экспорт и импорт** | 2 нед. | PNG/SVG/PDF экспорт, импорт Mermaid, вставка из буфера | — |
| **10. Остальные инструменты** | по необходимости | freehand, иконки, изображения, таблицы, секции, комментарии, wireframe-кит | — |

\* оценки для одного разработчика с полным погружением. Фазы 1–6 — это минимальный «такой же
канвас»: ~12–14 недель.

---

## 11. Где обычно ломается

1. **Hit-test связей.** Кривая Безье не имеет дешёвой точной проверки. Решение: кэшировать
   полилинию-аппроксимацию (16 сегментов) и считать расстояние до сегментов.
2. **Текст с разными DPR.** Метрики, посчитанные при DPR 1, не совпадают при DPR 2 на внешнем
   мониторе. Кэш измерений — с DPR в ключе; при смене DPR инвалидировать и тайлы, и кэш текста.
3. **Группы и вложенность.** Решить заранее: координаты детей **абсолютные** (проще всё, кроме
   перемещения группы) или **относительные** (проще группа, сложнее всё остальное).
   Рекомендация — абсолютные, с пересчётом на перемещение группы: тайлинг и hit-test сильно проще.
4. **Z-порядок.** Целочисленный индекс заставит перенумеровывать при каждом «на передний план».
   Fractional index с самого начала.
5. **Тайлы и тени.** `shadowBlur` выходит за `bounds` спрайта. Расширять bounds на радиус тени,
   иначе на стыке тайлов появится шов.
6. **Жест пережил смену вкладки.** `blur`, `visibilitychange`, `pointercancel` → отмена делегата.
7. **Zoom to fit на пустой доске.** `contentBounds === null` — отдельная ветка, иначе NaN в трансформе.
8. **Undo авто-раскладки.** Одна транзакция Yjs на всю раскладку, иначе undo будет возвращать
   узлы по одному.

---

## 12. Первый шаг

Фаза 1 целиком самодостаточна и проверяема без продукта: движок, который умеет нарисовать
N случайных прямоугольников с текстом, панорамировать, зумить и показывать свою статистику.
Если на ней 20 000 объектов идут 60 fps — архитектура верная и всё остальное наращивается сверху.
Если нет — чинить надо здесь, а не после того, как поверх ляжет шесть фаз продукта.
