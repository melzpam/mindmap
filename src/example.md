# Project launch

## Map

- Product
  - What we solve
    - The user's pain
    - Why now
  - Who for
    - Early adopters
    - Mainstream
- Development
  - Core
    - Layout
    - Render
    - Storage in .md
  - Interface
    - Canvas
    - Keyboard shortcuts
- Launch
  - Channels
  - Metrics
    - Retention
    - Conversion
  - [x] Collect the list of channels
  - [ ] Write the copy
  - [ ] Set the date
- Note
  A node can run to several lines:
  the continuation is written as an indented line
  and stays ordinary markdown.

## Publishing algorithm

```mermaid
flowchart TD
  start([Start]) --> draft[Diagram draft]
  draft --> check{Check passed?}
  check -->|yes| build[Build .md]
  check -->|no| fix[/Edits/]
  fix --> draft
  build --> review{Proofreading needed?}
  review -->|yes| human[Proofread by a human]
  review -->|no| publish
  human --> publish[Publication]
  publish --> notify[Notify subscribers]
  notify --> done([Done])
  publish -.rollback.-> draft
```

## Parsing an incoming request

```mermaid
flowchart LR
  in[/Request/] --> parse[Parsing]
  parse --> kind{Type}
  kind -->|text| nlp[Text processing]
  kind -->|file| file[File parsing]
  kind -->|link| fetch[Download]
  nlp --> merge((Merge))
  file --> merge
  fetch --> merge
  merge --> out[/Response/]
```

## How the services talk

```mermaid
sequenceDiagram
  participant U as Client
  participant A as API
  participant Q as Queue
  participant W as Worker
  U ->> A: POST /jobs
  A ->> Q: Enqueue the job
  A -->> U: 202 Accepted
  Q ->> W: Take the job
  W ->> W: Process
  W -->> Q: Done
  Q -->> A: Notify
  A -->> U: webhook
```

## Work plan

```mermaid
gantt
  title First quarter
  dateFormat YYYY-MM-DD
  section Core
  Layout           :done, a1, 2026-01-06, 14d
  Render           :done, a2, after a1, 10d
  Animation        :active, a3, after a2, 12d
  section Interface
  Canvas           :b1, after a2, 16d
  .md editor       :b2, after b1, 10d
  section Launch
  Beta             :crit, c1, after b2, 7d
  Publication      :milestone, c2, after c1, 1d
```

## A map in mermaid syntax

```mermaid
mindmap
  root((Product))
    Market
      Segments
      Competitors
    Engineering
      Layout
      Render
    Launch
      Channels
```

## Lanes: approving a request

```mermaid
flowchart LR
  subgraph Client
    s1[Request]
    s6[Answer received]
  end
  subgraph Support
    s2[Check]
    s5[Answer]
  end
  subgraph Finance
    s3[Costing]
    s4[Approval]
  end
  s1 --> s2 --> s3 --> s4 --> s5 --> s6
```

## Task board

```mermaid
kanban
  Backlog
    k1[Export to PNG]
    k2[Syntax highlighting]
  In progress
    k3[Grid layout]
  In review
    k4[Design tokens]
  Done
    k5[Sequence and gantt]
    k6[Dragging]
```

## User journey

```mermaid
journey
  title First encounter
  section Arrival
    Opened the file: 3: Newcomer
    Saw the map: 5: Newcomer
  section Editing
    Found the button: 2: Newcomer
    Added a node: 4: Newcomer
  section Outcome
    Saved: 5: Newcomer
```

## Links

<!-- mm: kind=links -->

- [Storage in .md](#map--storage-in-md) --> [Parsing an incoming request](#parsing-an-incoming-request): the format
- [Publication](#publishing-algorithm--publish) -.-> [Channels](#map--channels)
