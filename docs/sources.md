# База сайтов

Источник — [sergeyhist/trakt-watch-now-alternative](https://github.com/sergeyhist/trakt-watch-now-alternative)
(файлы `russian-sources.json`, `english-sources.json`, `raw-sources.json`).
Скопированы как есть; правятся здесь.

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
- **Раздел** — `General`, `Anime`, `Asian Drama`, `Cartoon`.
- **Категория** — `Torrent`, `Online`, `DDL`, `Database`.
- **Сайт** — `{ name, link, space? }`.

`link` содержит ровно один `%s` — туда подставляется запрос, закодированный
через `encodeURIComponent`. `space` задаёт, чем заменить пробел: по умолчанию
`%20`, у Nyaa — `+`, у сайтов со slug-поиском встречается `-`.

## Как править

- Добавить сайт — новый объект в нужную категорию нужного файла; ссылку проверить
  вручную: вставить запрос вместо `%s` и открыть.
- Новый раздел или категория появятся в фильтрах сами: `SITE_CATS` и
  `SITE_SECTIONS` собираются из данных, порядок задаётся списками
  `CAT_ORDER` / `SECTION_ORDER` в `src/core/sites.js` (неизвестное уезжает в конец).
- Удалять сайты, которые умерли, лучше сразу: база видна пользователю и обещает
  только то, что в ней есть.

## Текущее состояние

85 сайтов: RU — 19, EN — 63, Raw — 3. Разделы: General, Anime, Asian Drama,
Cartoon. Категории: Torrent, Online, DDL, Database.

Число проверяется unit-тестом (`test/sites.test.mjs`): добавили сайт — обновите
ожидание в тесте осознанно, а не «чтобы прошло».
