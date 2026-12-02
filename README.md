<p align="center">
  <img src="brand/logo-full.png" alt="MoonCellar" width="260" />
</p>

# MoonCellar userscripts

Хаб userscript'ов команды MoonCellar: исходники каждого скрипта — в своей папке,
сборка общая, результат — по одному `dist/<имя>.user.js` на скрипт.

```
scripts/<имя>/      исходники скрипта на TypeScript (src, test, tools, docs, README)
build.mjs           сборка всех скриптов в dist/ через tsup (перед сборкой — хуки tools/pregenerate.ts)
tools/              прогоны unit-тестов и e2e по всем скриптам
dist/               собранные userscript'ы (в git не попадают)
```

## Скрипты

| Папка | Имя в менеджере | Что делает |
|---|---|---|
| [`scripts/wna-next`](scripts/wna-next/README.md) | WNA-Next | Trakt Watch Now Alternative - Next: кнопка на карточке эпизода/фильма Trakt → поиск в Jackett или на сайте из базы во встроенном окне; в репозитории только легальные источники, каталог стримингов/DDL/торрентов подтягивается с fmhy.net при сборке |

## Команды

Запускаются из корня.

```bash
pnpm install     # один раз
pnpm build       # собрать все скрипты в dist/ (tsup)
pnpm dev         # watch-сборка всех скриптов
pnpm typecheck   # tsc без emit, strict
pnpm test        # unit-тесты всех скриптов
pnpm test:e2e    # сборка + e2e в headless Chrome
pnpm check       # сборка + типы + unit + e2e — перед коммитом
```

Исходники — TypeScript (`strict`), запуск без сборки не нужен: тесты идут
через `node --test` (Node 22.18+ сам снимает типы), бандл собирает `tsup`.
Импорты внутри `src` пишутся с явным `.ts` — так их резолвят и Node, и tsup.

Новый скрипт: папка `scripts/<имя>/` с `src/meta.ts`, `src/index.ts` и
`package.json` — `pnpm build` подхватит её сам. Если скрипту нужны данные из
сети, он кладёт `tools/pregenerate.ts` с `export async function pregenerate()`
— сборка вызовет хук до бандла, а ошибка сети не свалит билд. Порядок и
требования — в [AGENTS.md](AGENTS.md).

## Бренд

Оформление — по бренду MoonCellar: фиолетовый акцент `#6951ee`, тёмные
поверхности, логотипы из `brand/`. Полные правила — [docs/branding.md](docs/branding.md),
источник истины — `MoonCellar/docs/branding.md`.

## Установка скрипта

Собранный файл открыть в Tampermonkey / Violentmonkey (или перетащить в окно),
дальше — по README самого скрипта.
