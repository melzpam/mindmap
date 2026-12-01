# Запуск проекта

## Карта

- Продукт
  - Что решаем
    - Боль пользователя
    - Почему сейчас
  - Для кого
    - Ранние
    - Массовые
- Разработка
  - Ядро
    - Раскладка
    - Рендер
    - Хранение в .md
  - Интерфейс
    - Холст
    - Горячие клавиши
- Запуск
  - Площадки
  - Метрики
    - Удержание
    - Конверсия

## Алгоритм публикации

```mermaid
flowchart TD
  start([Начало]) --> draft[Черновик схемы]
  draft --> check{Проверка прошла?}
  check -->|да| build[Сборка .md]
  check -->|нет| fix[/Правки/]
  fix --> draft
  build --> review{Нужна вычитка?}
  review -->|да| human[Вычитка человеком]
  review -->|нет| publish
  human --> publish[Публикация]
  publish --> notify[Уведомить подписчиков]
  notify --> done([Готово])
  publish -.откат.-> draft
```

## Разбор входящего запроса

```mermaid
flowchart LR
  in[/Запрос/] --> parse[Разбор]
  parse --> kind{Тип}
  kind -->|текст| nlp[Обработка текста]
  kind -->|файл| file[Разбор файла]
  kind -->|ссылка| fetch[Загрузка]
  nlp --> merge((Сведение))
  file --> merge
  fetch --> merge
  merge --> out[/Ответ/]
```

## Взаимодействие сервисов

```mermaid
sequenceDiagram
  participant U as Клиент
  participant A as API
  participant Q as Очередь
  participant W as Воркер
  U ->> A: POST /jobs
  A ->> Q: Поставить задачу
  A -->> U: 202 Accepted
  Q ->> W: Забрать задачу
  W ->> W: Обработать
  W -->> Q: Готово
  Q -->> A: Уведомить
  A -->> U: webhook
```

## План работ

```mermaid
gantt
  title Первый квартал
  dateFormat YYYY-MM-DD
  section Ядро
  Раскладка        :done, a1, 2026-01-06, 14d
  Рендер           :done, a2, after a1, 10d
  Анимации         :active, a3, after a2, 12d
  section Интерфейс
  Холст            :b1, after a2, 16d
  Редактор .md     :b2, after b1, 10d
  section Запуск
  Бета             :crit, c1, after b2, 7d
  Публикация       :milestone, c2, after c1, 1d
```

## Карта в синтаксисе mermaid

```mermaid
mindmap
  root((Продукт))
    Рынок
      Сегменты
      Конкуренты
    Техника
      Раскладка
      Рендер
    Запуск
      Каналы
```
