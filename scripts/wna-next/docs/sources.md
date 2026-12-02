# База сайтов

Репозиторий хранит **только легальные источники** — официальные платформы и
базы данных. Всё остальное (стриминги, DDL, торренты) в git не попадает и
собирается с fmhy.net во время сборки.

1. **Легальные источники** — `src/data/russian-sources.json`,
   `src/data/english-sources.json`:
   RU — Yandex, VK Video, Kinopoisk, Shikimori;
   EN — YouTube, IMDb, TheMovieDB, TheTVDB, MyAnimeList, AniList, AniDB,
   MyDramaList. Правятся руками, ревьюируются как обычный код.
2. **[fmhy.net/video](https://fmhy.net/video)** — `src/data/fmhy-sources.json`
   собирается автоматически на сборке (`tools/fmhy.mjs`), руками не правится и
   в `.gitignore`: изменение перезапишет ближайший прогон. В каталог идут
   стриминги, DDL и торренты FMHY.

## Формат

Четыре уровня: язык → раздел → категория → сайт.

```json
[
  {
    "name": "General",
    "list": [
      {
        "name": "Online",
        "list": [
          { "name": "VK Video", "link": "https://vk.com/video?q=%s" }
        ]
      }
    ]
  }
]
```

- **Язык** — имя файла: `Russian`, `English` (подписи RU / EN); у каталога FMHY
  язык `Fmhy` (подпись `FMHY`).
- **Раздел** — тип контента: `General`, `Anime`, `Asian Drama`, `Cartoon`
  (у легальных источников задан в JSON, у сайтов FMHY определяется по имени и
  домену — см. ниже).
- **Категория** — `Torrent`, `Online`, `DDL`, `Database`.
- **Сайт** — `{ name, link, space? }`.

`link` содержит ровно один `%s` — туда подставляется запрос, закодированный
через `encodeURIComponent`. `space` задаёт, чем заменить пробел: по умолчанию
`%20` (у части сайтов встречается `+` или `-`).

У сайтов из FMHY `%s` нет: FMHY даёт только адрес главной, формы поиска у всех
разные. Такой `link` открывается как есть (`siteUrl` не трогает строку без
`%s`), поиск пользователь делает уже внутри сайта.

## FMHY: как собирается

- Разделы страницы задают только **категорию**: `streaming-sites` и
  `specialty-streaming` → `Online`, `download-sites` → `DDL`,
  `torrent-sites` → `Torrent`. `live-tv-sports` пропускается: IPTV и прямые
  эфиры — не фильмы и сериалы; приложения и Smart TV — тоже.
- **Раздел (тип контента)** считается функцией `classifyContent(name, host)`:
  аниме — `anime`, `anidb`, `anilist`, `myanimelist`, `kitsu`, `nyaa`,
  `manga`, `fansub`, префикс `ani…` (`Ani.pm`, `AniChan`), кроме `animation`;
  дорамы — `drama`, `dorama`, `kisskh`, `viki`, `iqiyi` и т. п.; мультфильмы —
  `cartoon`, `toon`, `animation`, `pixar`, `disney`; остальное — `General`.
  Эвристика, а не разметка FMHY: сайт, названный без этих слов, попадёт в
  `General` — это безопаснее, чем потерять его.
- Из каждого `<li>` берётся первая ссылка, кроме служебных доменов (discord,
  t.me, reddit, rentry, github, patreon, youtube, wikipedia, fmhy.net,
  google, app-магазины, archive.org — список `SKIP_HOSTS`).
- Имя чистится: до ` - `, затем до ` or `, убираются зеркальные «, 2, 3» и
  zero-width символы; дубли по домену и по имени отбрасываются.
- Сеть: `refreshFmhy` ходит на сайт, если файл старше 6 часов или задан
  `WNA_FMHY_REFRESH=1`; ошибка сети не ломает сборку — остаётся прежний файл,
  а на свежем клоне пишется пустой каталог, чтобы esbuild не падал на импорте.
- Меньше 50 сайтов в ответе считается сбоем разметки — файл не перезаписывается.

## Как править

- Добавить сайт — новый объект в нужную категорию нужного файла; ссылку проверить
  вручную: вставить запрос вместо `%s` и открыть.
- Новый раздел или категория появятся в фильтрах сами: `SITE_CATS` и
  `SITE_SECTIONS` собираются из данных, порядок задаётся списками
  `CAT_ORDER` / `SECTION_ORDER` в `src/core/sites.js` (неизвестное уезжает в конец).
- Сайты в FMHY-каталоге не правятся вручную: умерший сайт либо исчезнет из
  FMHY, либо его отметит проверка доступности (красная точка в списке).

## Текущее состояние

В репозитории 12 легальных сайтов: RU — 4 (Yandex, VK Video, Kinopoisk,
Shikimori), EN — 8 (YouTube, IMDb, TheMovieDB, TheTVDB, MyAnimeList, AniList,
AniDB, MyDramaList); категории Online и Database.

Каталог FMHY — около 440 сайтов, разложенных по типам контента (General,
Anime, Asian Drama, Cartoon) и категориям (Online, DDL, Torrent); язык `FMHY`,
шаблона `%s` нет — открывается главная.

Unit-тест (`test/sites.test.mjs`) фиксирует точный список легальных сайтов и
только нижнюю границу для FMHY: тот список меняется от сборки к сборке.
Добавили легальный сайт — обновите ожидание в тесте осознанно.
