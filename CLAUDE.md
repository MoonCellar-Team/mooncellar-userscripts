# CLAUDE.md

Правила хаба — в [AGENTS.md](AGENTS.md): структура, команды, соглашения по
коду, тесты, коммиты. Читать его перед любой правкой.

Коротко: это хаб userscript'ов MoonCellar — каждый скрипт в `scripts/<имя>/`,
`pnpm build` собирает все в `dist/`. Сейчас один скрипт: WNA-Next (Trakt Watch
Now Alternative - Next) — кнопка на карточке Trakt с поиском в Jackett и базой
сайтов в iframe. `pnpm check` перед коммитом; версия — в
`scripts/<имя>/package.json`.
