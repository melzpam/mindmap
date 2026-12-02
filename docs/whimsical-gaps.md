# Whimsical: что осталось взять

Разобрано 2026-12-02 по текущим бандлам приложения. Первый разбор —
[как устроен канвас](whimsical-teardown.md) — отвечал на вопрос «из чего он
сделан»; этот отвечает на другой: **какие возможности холста у них есть,
а у нас нет, и что из них стоит делать**.

## Как добыто

`GET /dashboard` отдаёт HTML приложения без входа в аккаунт, вместе со всеми
`modulepreload`. Девять чанков из `/s/app/assets/`, 21 МБ несжатого JS:

| Чанк | Размер |
|---|---:|
| `app.main` | 5,5 МБ |
| `menu` | 5,4 МБ |
| `objects` | 2,7 МБ |
| `defineProperty` | 2,5 МБ |
| `highlight` | 2,4 МБ |
| `notifications` | 1,4 МБ |
| `pages` | 762 КБ |
| `views` | 257 КБ |
| `guests` | 151 КБ |

Исходников нет: `sourceMappingURL` ведёт на `mapmaker.whimsical.net`, который
снаружи не отвечает. Зато имена неймспейсов ClojureScript в бандле не
минифицированы — из них вытащено **372 модуля `board.*`** и **7 270 именованных
ключей** вида `board.present.state/slide-ids`. Это точнее, чем щёлкать по
интерфейсу: видны функции, у которых нет своей кнопки, и видно, из каких частей
собрана каждая.

Крупнейшие группы модулей: `object` (37), `plan` (22), `editor` (20),
`connector` (18), `wireframe` (17), `canvas` (17), `mindmap` (13),
`clipboard` (12), `contextbar` (10).

---

## Находки

### Направляющие — не одна фича, а пять

```
board.guides.state.alignment      выравнивание по краям и центрам
board.guides.state.snap           собственно прилипание
board.guides.state.spacing        равные интервалы
board.guides.state.measure        замер расстояний между объектами
board.guides.state.toggle         тумблеры: hide-guides?, no-snap?,
                                  snap-to-objects?, haptics?
```

Параметры: `snap-distance` и отдельный `focused-pane-snap-distance`. Слой
отрисовки зовётся `measurement-guides`; в отладке есть два тумблера —
на подсветку кандидатов выравнивания и кандидатов интервала, плюс
типизированная ошибка `Error in spacing-candidate-objects`.

У нас из этих пяти есть две: прилипание и линии выравнивания
([snap.ts](../src/layout/snap.ts), допуск 7 px экрана). Нет равных интервалов
и нет замера.

Отдельная деталь: `board.guides.state.toggle/haptics?` и мост `sendHaptic`
в десктопное приложение — тумблер в настройках обещает тап по трекпаду в момент
прилипания. В браузере трекпадной отдачи нет, но на телефоне есть
`navigator.vibrate`, а палец как раз менее точен, чем мышь.

### Сетка

```
board.grid.state/grid-size · hide-grid? · force-hide-grid? · snap-distance
board.grid.state/large-nudge-size
board.grid.state.snap-objects
board.canvas.facets.grid/grid-opacity
```

В интерфейсе — три независимых тумблера: `snap to grid`, `snap to objects`,
`sticky objects`. Плюс крупный шаг сдвига стрелками отдельно от мелкого.
У нас сетки нет совсем.

### Миникарта

`board.minimap.state/minimap-setting` (настройка показа, не просто
вкл/выкл), `board.minimap.views/minimap-border`, `viewport-rect-bg`.
В движке за это отвечает `createMinimapLayer`. У нас нет.

### Режим презентации — 30 ключей

```
board.present.state/slides · slide-ids · slide-count · slide-object-ids
                    slide-visible-object-ids · current-slide-number
                    go-to-first-slide · navigate-to · update-current-slide
                    hide-in-presentation-mode · background-color
                    enter-fullscreen · exit-fullscreen · fullscreen-supported?
                    can-present? · presenting? · start-presenting
board.canvas.facets.present
board.present.sidebar.state · board.present.primary.state
```

Слайд — это фрейм; `shift-,` и `shift-.` ходят по шагам, есть панель слайдов,
«Embed as presentation» и честное состояние «No slides», когда фреймов нет.
Отдельный признак `hide-in-presentation-mode` у объекта — заметки, которые
не показывают зрителю.

### Фреймы и секции

```
board.frame.section.state/create-section-from-selection · select-section-tool
board.frame.state/set-fold · reset-size · select-frame · selected-frame
board.frame.state.object/object-frame
board.frame.state/press-passes-to-background? · frame-hover-outline-visible?
```

Секция создаётся из выделения, сворачивается (`set-fold`), забирает попавшие
в неё объекты («Capture frame children»), и клик по её фону проходит насквозь,
а не выделяет саму секцию.

У нас `kind: 'frame'` в [types.ts:128](../src/types.ts:128) — это только
декорация для `subgraph` и дорожек: рамка с подписью, не контейнер.

### Командное меню

`command.state/*`, около шестидесяти ключей: категории, стек маршрутов
(`push-route`, `pop-route`, `show-back?`), недавние команды
(`recent-command-ids`, `store-recent-and-close`), поиск по ключевым словам
команды (`search-keywords`), поиск по документам воркспейса
(`command.state.files/*`). То есть ⌘K у них — не список кнопок, а навигация.

### Связи

```
board.connector.state/add-label · add-label-at-pos · edit-first-label
                      remove-label · toggle-label-checked
                      remove-connector-segment · add-like-this
board.connector.state.add/preadd-connector-move · user-connector-mode
```

Подписей на связи может быть несколько, ставятся в произвольной точке, и в
подписи бывает галочка. `remove-connector-segment` — ручная ломаная с точками,
которые можно убирать.

У нас `bend: {x,y}[]` в [types.ts:113](../src/types.ts:113) уже есть, но
заполняет его только Сугияма через фиктивные узлы
([layered.ts](../src/layout/layered.ts)); руками точку не потянуть, в файл она
не пишется. Подпись у ребра одна.

### Карта

```
board.mindmap.state/add-parent-node · add-child-node · add-sibling
                    duplicate-child-node · duplicate-selected-node
                    close-gaps · select-closest-node
                    expand-and-scroll-into-view · set-layout · relayout
board.mindmap.canvas/show-collapse-button? · node-child-is-input-object?
board.mindmap.state/drop-image-on-node · rotate-image · flip-image
                    reset-size · edit-image · upload-image
board.mindmap.ai.state/generate-nodes
```

Из этого у нас нет: вставки родителя над узлом, «ещё такой же»,
закрытия пустот после удаления, перехода к ближайшему узлу (у нас навигация
строго по дереву), а также `Collapse all / level / siblings` и авто-раскрытия —
у нас на <kbd>Space</kbd> сворачивается одна ветка.

Картинки в узлах у них — подпродукт: бросить на узел, повернуть, отразить,
обрезать, вернуть исходный размер. У нас картинка — `![](url)` в тексте узла.

### Выделение

```
board.selection.state/zoom-to-selection · select-objects-in-path
                      reorder-selected-objects · selected-objects-with-children
                      deselect-if-invisible · select-active-group
board.contextbar.views.filter-selection
```

«Вписать выделенное» у нас почти готово: `zoomToFit(padding, only?)` в
[view.ts:686](../src/view.ts:686) уже принимает прямоугольник, а границы
выделения считаются. Лассо (`select-objects-in-path`) и фильтр выделения
по типу объекта — нет.

### Выравнивание и порядок

Шесть команд выравнивания (`alt-a/d/w/s`, `alt-h`, `alt-v`), распределение по
горизонтали, по вертикали и сеткой. Порядок слоёв: `Bring to front` / `forward`,
`Send backward` / `to back`, плюс `Lock`. У нас ничего из этого.

### Экспорт

`Copy as PNG` в трёх вариантах — в светлой теме, в тёмной и с фоном, —
`Copy as SVG`, `Copy as Markdown`, `Copy as Mermaid`, `Copy link to object`,
`Copy link to block`, `Download as CSV` у таблиц, печать доски.

Наш экспорт берёт цвета из `getComputedStyle`, то есть всегда текущую шкуру.

### Таблицы и код

`common.table.dims.state` — 55 ключей на одни размеры строк и колонок; вставка
и удаление строк и столбцов, сортировка по колонке, выгрузка в CSV.

Подсветка синтаксиса в блоках кода — это и есть чанк `highlight` на 2,4 МБ.

У нас `FENCE` в [md.ts:328](../src/md.ts:328) узнаёт только
`mermaid|flow|flowchart|graph`; markdown-таблица и блок кода на другом языке
остаются текстом мимо холста.

---

## Что из этого делать

Критерий тот же, что в [разборе панели узла](node-toolbar.md): выражается ли
это в markdown — или это честное состояние вида, которому место рядом с темой
и свёрнутыми ветками.

### Ложится на формат

| Что | Почему ложится | Оценка |
|---|---|---|
| **Таблица как тип блока** | markdown-таблица обратима без своего синтаксиса, а раскладчик «строки × колонки» уже есть в [board.ts](../src/layout/board.ts) | 1–2 дня |
| **Блок кода на холсте** | ``` ``` ``` — обычный markdown; подсветку на 3–4 языка писать свою, 2,4 МБ в проект на 44 КБ не влезают | 2 ч + подсветка отдельно |
| **Вставить родителя** | вдвинуть поддерево на уровень — одна операция над текстом | 30 мин |
| **Ссылка на узел** | внутренние якоря в [inline.ts](../src/inline.ts) уже рисуются, не хватает обратного хода: скопировать ссылку и перелететь по ней | 1 ч |
| **Точки изгиба связи руками** | `bend` в модели есть, координаты писать как `%% pos`, который уже придуман | день |

### Состояние вида, в файл не пишется

| Что | Почему выгодно | Оценка |
|---|---|---|
| **Режим презентации** | слайды у нас уже есть — это блоки документа; `zoomToFit` умеет рект, границы блоков известны. Нужны стрелки, fullscreen и прятание интерфейса | полдня |
| **Миникарта** | камера — один transform, габариты узлов известны: прямоугольники 1:N и рамка экрана | 2–3 ч |
| **Вписать выделенное** | готовый параметр `only` у `zoomToFit` | 15 мин |
| **⌘K** | сейчас команды панели достаются только мышью; на телефоне клавиш нет вовсе | день |
| **Сетка, выравнивание, распределение** | нужно ровно там, куда схема уходит после первого переноса руками | день на всё |
| **Равные интервалы и замер** | продолжение [snap.ts](../src/layout/snap.ts): те же кандидаты, другая подсказка | полдня |
| **Сворачивание веток целиком** | `Collapse all / level / siblings` — к уже имеющемуся состоянию свёрнутых ветвей | 40 мин |
| **Вибрация при прилипании** | `navigator.vibrate` на телефоне вместо их трекпада | 15 мин |

### Экспорт

| Что | Оценка |
|---|---|
| PNG и SVG в выбранной шкуре, а не в текущей | 2 ч |
| PNG в буфер обмена, а не только файлом | 1 ч |
| внешние картинки в PNG — через dataURL до растеризации (закрывает известное ограничение) | 2 ч |

### Не делать

| Что | Почему |
|---|---|
| Вайрфреймы, иконки, эмодзи, фрихенд | другой продукт; решено ещё в первом разборе |
| Комментарии, голосование, таймер, мультиплеер, воркспейс | нужен сервер и люди в модели |
| AI-генерация узлов | отдельный продукт, не кнопка панели |
| Импорт из Miro, FigJam, Lucidchart, Excalidraw | у нас импорт — это markdown и mermaid, которые пишут руками |
| **Порядок слоёв, блокировка, группы** | выглядят дешёвыми, но порядок отрисовки у нас — порядок в файле, а блокировке и группе в markdown негде жить. Либо врать файлу, либо держать невидимое в тексте состояние; ни то ни другое не стоит четырёх кнопок |
| Фреймы как контейнеры | у нас контейнер уже есть и он лучше: блок документа. Секция markdown и есть фрейм, только с именем, которое видно в тексте |

---

## Порядок работ

1. **Презентация по блокам** — дешевле всех заметных: половина уже написана
   ради «вписать в экран».
2. **Миникарта и «вписать выделенное»** — то же самое знание о габаритах,
   два разных применения.
3. **Таблица и блок кода** — расширение формата, а не интерфейса: холст
   начинает показывать то, что в файле уже есть и сейчас просто пролетает мимо.
4. **⌘K** — когда команд станет больше, чем влезает в панель.
5. **Геометрия ручного режима** — сетка, выравнивание, распределение,
   интервалы, замер: один заход по [snap.ts](../src/layout/snap.ts).
6. **Экспорт и мелочи карты** — по случаю.

## Где мы впереди

`Copy as Markdown` и `Copy as Mermaid` у них — формат выгрузки; у нас это
источник, и терять это не стоит ни ради одной фичи из списка выше.

Их свежие релизы — картинки в картах, разрывы связей на пересечениях,
вставка откуда угодно, многостраничные файлы, боковой поиск, блоки кода,
тёмная тема. Три из семи у нас уже есть, причём разрывы на пересечениях
сделаны тем же приёмом — штрихом бумагой под линией.
