# База сайтов

Два источника:

1. [sergeyhist/trakt-watch-now-alternative](https://github.com/sergeyhist/trakt-watch-now-alternative) —
   файлы `russian-sources.json`, `english-sources.json`, `raw-sources.json`.
   Скопированы как есть; правятся здесь.
2. [fmhy.net/video](https://fmhy.net/video) — `src/data/fmhy-sources.json`
   собирается автоматически на сборке (`tools/fmhy.mjs`), руками не правится:
   изменение перезапишет ближайший прогон.

## Формат

Четыре уровня: язык → раздел → категория → сайт.

```json
[
  {
    "name": "General",
    "list": [
      {
        "name": "Torrent",
        "list": [
          { "name": "Rutracker", "link": "https://rutracker.org/forum/tracker.php?nm=%s" }
        ]
      }
    ]
  }
]
```

- **Язык** — имя файла: `Russian`, `English`, `Raw` (подписи RU / EN / Raw).
- **Раздел** — `General`, `Anime`, `Asian Drama`, `Cartoon` (у FMHY —
  `Streaming`, `Specialty`).
- **Категория** — `Torrent`, `Online`, `DDL`, `Database`.
- **Сайт** — `{ name, link, space? }`.

`link` содержит ровно один `%s` — туда подставляется запрос, закодированный
через `encodeURIComponent`. `space` задаёт, чем заменить пробел: по умолчанию
`%20`, у Nyaa — `+`, у сайтов со slug-поиском встречается `-`.

У сайтов из FMHY `%s` нет: FMHY даёт только адрес главной, формы поиска у всех
разные. Такой `link` открывается как есть (`siteUrl` не трогает строку без
`%s`), поиск пользователь делает уже внутри сайта.

## FMHY: как собирается

- Разделы страницы `streaming-sites` (Streaming) и `specialty-streaming`
  (Specialty). `live-tv-sports` пропускается: IPTV и прямые эфиры — не фильмы
  и сериалы.
- Из каждого `<li>` берётся первая ссылка, кроме служебных доменов (discord,
  t.me, reddit, rentry, github, patreon, youtube, wikipedia, fmhy.net,
  google, app-магазины, archive.org — список `SKIP_HOSTS`).
- Имя чистится: до ` - `, затем до ` or `, убираются зеркальные «, 2, 3» и
  zero-width символы; дубли по домену и по имени отбрасываются.
- Сеть: `refreshFmhy` ходит на сайт, если файл старше 6 часов или задан
  `WNA_FMHY_REFRESH=1`; ошибка сети не ломает сборку — остаётся прежний файл.
- Меньше 50 сайтов в ответе считается сбоем разметки — файл не перезаписывается.

## Как править

- Добавить сайт — новый объект в нужную категорию нужного файла; ссылку проверить
  вручную: вставить запрос вместо `%s` и открыть.
- Новый раздел или категория появятся в фильтрах сами: `SITE_CATS` и
  `SITE_SECTIONS` собираются из данных, порядок задаётся списками
  `CAT_ORDER` / `SECTION_ORDER` в `src/core/sites.js` (неизвестное уезжает в конец).
- Удалять сайты, которые умерли, лучше сразу: база видна пользователю и обещает
  только то, что в ней есть.

## Текущее состояние

85 сайтов из исходного проекта: RU — 19, EN — 63, Raw — 3 (разделы General,
Anime, Asian Drama, Cartoon; категории Torrent, Online, DDL, Database)
плюс каталог FMHY — около 350 сайтов в разделах Streaming и Specialty,
категория Online, язык `FMHY`.

Unit-тест (`test/sites.test.mjs`) фиксирует точные числа для исходных языков и
только нижнюю границу для FMHY: тот список меняется от сборки к сборке.
Добавили сайт в исходную базу — обновите ожидание в тесте осознанно.
