# Устройство

Слои идут снизу вверх: данные и чистая логика не знают о DOM, UI не знает о
деталях Trakt.

```
src/data/*.json  →  core/sites.js  ─┐
                    core/query.js   ├→  ui/panel.js  →  ui/frame.js
                    core/jackett.js ┘        ↑
                    core/settings.js         │
                                    ui/card-button.js  ←  index.js
```

## Поток одного клика

1. `watchCards()` в `ui/card-button.js` находит ссылки `a[href*="/shows/"]` и
   `a[href*="/movies/"]` и ставит на карточку кнопку `⇩` (левый верхний угол —
   правый занят нативным меню «…»).
2. Клик не переходит по ссылке: `buildQuery(pathname, visibleTitle)` из
   `core/query.js` собирает `{title, q}`.
3. `ui/panel.js` открывает окно на вкладке Jackett (или «Сайты» при Ctrl/Cmd+клике).
4. Jackett: `searchUrl(q)` → `GM_xmlhttpRequest` → `parseResponse(xml)` → строки,
   отсортированные по сидам, не больше 150.
5. Сайты: `ALL_SITES` из `core/sites.js` фильтруется чипами; клик по сайту
   открывает `siteUrl(site, q)` в `openFrame()`.

## Почему так, а не иначе

| Решение | Причина |
|---|---|
| `GM_xmlhttpRequest`, а не `fetch` | У Jackett `AllowCORS: false`; CORS со страницы trakt режет запрос. `fetch` оставлен фолбэком для тех, кто включил CORS. |
| `t=search`, а не `tvsearch` | Замер на живом Jackett: «Dan Da Dan S01E15» через агрегатор `all` давал 158 раздач против 76 у `tvsearch`. Для фильмов так же. |
| Селекторы только по `href` | Trakt — Svelte SPA с хешированными классами (`svelte-il4e2t`); href — единственный стабильный признак. |
| `MutationObserver` + переустановка кнопки | Svelte пересоздаёт детей карточки при навигации; проверка `:scope > .tj-btn` возвращает кнопку, если её снесли. |
| Настройки в localStorage + шестерёнка в окне | GM-меню прячется в меню менеджера скриптов, а ключ всё равно нужен рядом с поиском; localStorage переживает перезагрузку и не требует лишних grants. |
| `textContent`, не `innerHTML` | Названия раздач — чужой контент; e2e специально подаёт `<script>` в названии. |
| Один файл, без `@resource` | Userscript ставят вручную: один файл проще переносить и читать. CSS въезжает текстом (`loader: {'.css': 'text'}`). |
| Версия только в `package.json` | Шапка собирается `build.mjs`; расхождение версий в двух местах — классический баг. |
| iframe `sandbox` без `allow-top-navigation` | Сайт из базы не должен уводить вкладку Trakt; остальные разрешения нужны для плееров, форм и капчи. |

## Trakt: на что опирается скрипт

- `/shows/<slug>/seasons/<s>/episodes/<e>` → «Title SxxExx»;
- `/movies/<slug>-<YYYY>` → «Title YYYY»;
- `/shows/<slug>` → «Title» (без номера — сезон 1 не выдумываем);
- страницы-списки (`/movies/trending`, `/shows/watchlist`, …) запроса не дают —
  их отсекает `NOT_A_TITLE`;
- видимый заголовок берётся из `img[alt]`, иначе `h1…h5`; кириллица важнее
  латинского слага; хвост «…» и недописанное слово срезаются в `cleanTitle`.

## Ограничения браузера, которые скрипт не обходит

- `X-Frame-Options` / `CSP frame-ancestors` у сайта → рамка пустая; есть кнопка
  «В новой вкладке».
- `http://` сайт на `https://` странице → mixed content, рамка не грузится;
  `frame.js` показывает предупреждение и не создаёт iframe.
- Прямой поиск в Jackett страницы не имеет (`/UI/Search/Results` → 404),
  поэтому UI запрашивает Torznab API сам.
