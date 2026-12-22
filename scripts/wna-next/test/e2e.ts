/**
 * Сквозная проверка собранного userscript в headless Chrome.
 *
 * Что проверяется на живой DOM (а не в теории):
 *   1. кнопка появляется на карточке и запрос собран из href;
 *   2. запрос уходит на локальный Torznab-эндпоинт, ответ разбирается;
 *   3. строки сортируются по сидам, magnet/размер/индексатор на месте;
 *   4. вкладка «Сайты» показывает базу и подставляет запрос в ссылку.
 *
 * Запуск: pnpm build && node scripts/wna-next/test/e2e.mjs
 * Нужен google-chrome в PATH (или CHROME=/путь).
 */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BUNDLE = new URL('../../../dist/wna-next.user.js', import.meta.url).pathname;
const CHROME = process.env.CHROME || 'google-chrome';

/** Элементы Torznab-ответа: по одному на индексатор, как в жизни. */
const ITEMS = [
  {
    indexer: 'kinozal',
    title: 'Mobland S02E08 1080p WEB-DL',
    link: 'http://127.0.0.1/dl/kinozal.torrent',
    magnet: 'magnet:?xt=urn:btih:aaa',
    size: 1500000000,
    seeders: 99,
    peers: 120
  },
  {
    indexer: 'nnmclub',
    title: 'Mobland S02E08 720p HDR',
    link: 'http://127.0.0.1/dl/nnmclub.torrent',
    magnet: '',
    size: 9000000000,
    seeders: 1,
    peers: 4
  },
  {
    indexer: 'rutracker',
    title: 'Mobland S02E08 &lt;script&gt;alert(1)&lt;/script&gt;',
    link: 'http://127.0.0.1/dl/rutracker.torrent',
    magnet: '',
    size: 800000000,
    seeders: 7,
    peers: 30
  }
];

const INDEXERS = ITEMS.map((item) => ({ id: item.indexer, name: item.indexer, configured: true }));

/** Torznab XML одного индексатора; без `indexer` — как агрегатор `all`. */
function torznab(indexer?: string): string {
  const items = ITEMS.filter((item) => !indexer || item.indexer === indexer)
    .map(
      (item) => `    <item>
      <title>${item.title}</title>
      <link>${item.link}</link>
      ${item.magnet ? `<enclosure url="${item.magnet}" type="application/x-bittorrent"/>` : ''}
      <size>${item.size}</size>
      <jackettindexer>${item.indexer}</jackettindexer>
      <torznab:attr name="seeders" value="${item.seeders}"/>
      <torznab:attr name="peers" value="${item.peers}"/>
    </item>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed">
  <channel>
${items}
  </channel>
</rss>`;
}

const bundle = await readFile(BUNDLE, 'utf8').catch(() => {
  console.error('[e2e] нет dist/wna-next.user.js — сначала `node build.mjs`');
  process.exit(2);
});


/**
 * OG-фикстуры (og.trakt.tv, «OG Redux»): карточки с полосой quick-icons и
 * страница тайтла с отдельным блоком `.summary-poster`. Разметка повторяет
 * настоящую, включая спрятанный диалог watched с заголовком-обманкой
 * «When did you watch this?» — на нём ломался разбор названия.
 */
const OG_STYLE = `<style>
  body { margin: 0; background: #131517; color: #fff; font: 14px/1.4 sans-serif; }
  .grid { display: flex; gap: 16px; padding: 16px; }
  .poster-card, .fanart-card { width: 260px; }
  .poster-wrapper, .fanart { border-radius: 8px 8px 0 0; overflow: hidden; }
  .poster img, .image { display: block; width: 100%; height: 120px; object-fit: cover; }
  .titles { padding: 4px 0; }
  .titles h3 { display: inline; font-size: 14px; margin: 0; }
  .subtitle { color: #999; font-size: 12px; margin-left: 6px; }
  .quick-icons { display: flex; align-items: center; justify-content: space-between; height: 40px; background: #1d2024; border-radius: 0 0 8px 8px; }
  .quick-icons .actions { display: flex; align-items: center; }
  .quick-icons .tools { display: contents; }
  .quick-icons button { background: none; border: 0; padding: 0; }
  .watch-control, .action { width: 35px; height: 40px; }
  .watch-control h3 { position: absolute; opacity: 0; }
  .summary-poster img { display: block; width: 200px; height: 300px; object-fit: cover; }
  .sidebar { width: 200px; }
</style>`;

/** Общие заглушки менеджера userscript'ов и адреса Jackett для og-страниц. */
const OG_BOOT = `<script>
  localStorage.setItem('wna-next:base', 'http://' + location.host);
  localStorage.setItem('wna-next:key', 'TESTKEY');
  window.__opened = [];
  window.GM_xmlhttpRequest = (details) => {
    setTimeout(() => details.onload && details.onload({ status: 200, responseText: '' }), 0);
    return { abort() {} };
  };
  window.GM_download = () => ({ abort() {} });
  window.open = (url) => { window.__opened.push(String(url)); return null; };
</script>`;

const OG_WAIT = `
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (test) => { for (let i = 0; i < 40; i += 1) { if (test()) return true; await wait(50); } return false; };
`;

/** Карточки истории: два постера с полосой quick-icons, как на og-страницах. */
const OG_CARDS = `<!doctype html>
<html><head><meta charset="utf-8"><title>og cards</title>${OG_STYLE}</head><body>
<div class="grid">
  <article class="poster-card framed with-icons">
    <div class="poster-wrapper"><a class="poster" href="/og/movies/rise-of-the-empire-2026" aria-hidden="true">
      <img class="image" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></div>
    <div class="titles">
      <a class="titles-link" href="/og/movies/rise-of-the-empire-2026"><h3>Rise of the Empire</h3></a>
      <a class="titles-link" href="/og/movies/rise-of-the-empire-2026"><span class="subtitle">Nov 7, 2026</span></a>
    </div>
    <div class="quick-icons small">
      <div class="actions"><div class="tools">
        <div class="watch-control"><h3>When did you watch this?</h3>
          <button class="watch-trigger" aria-label="When did you watch this?"></button><span class="base"></span></div>
        <button class="action list-control" aria-label="Add to list"></button>
        <button class="action watch-now" aria-label="Watch Now"></button>
      </div></div>
      <button class="rating-trigger"><span class="percentage">65%</span></button>
    </div>
  </article>
  <article class="fanart-card framed with-icons">
    <div class="fanart"><a class="image-link" href="/og/shows/mobland" aria-hidden="true">
      <img class="image" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></div>
    <div class="titles">
      <h3 class="title-logo"><a class="titles-link" href="/og/shows/mobland">
        <img class="trimmed-logo" alt="Mobland" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></h3>
      <span class="card-tag primary">S2 · E8</span>
    </div>
    <div class="quick-icons">
      <div class="actions"><div class="tools">
        <div class="watch-control"><h3>When did you watch this?</h3>
          <button class="watch-trigger" aria-label="When did you watch this?"></button><span class="base"></span></div>
        <button class="action list-control" aria-label="Add to list"></button>
        <button class="action watch-now" aria-label="Watch Now"></button>
      </div></div>
      <button class="rating-trigger"><span class="percentage">78%</span></button>
    </div>
  </article>
  <article class="poster-card framed with-icons">
    <div class="poster-wrapper"><a class="poster" href="/og/shows/rings-of-power/seasons/1" aria-hidden="true">
      <img class="image" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a></div>
    <div class="titles">
      <a class="titles-link" href="/og/shows/rings-of-power/seasons/1"><h3>Season 1</h3></a>
      <a class="titles-link" href="/og/shows/rings-of-power/seasons/1"><span class="subtitle">8 episodes</span></a>
    </div>
    <div class="quick-icons small">
      <div class="actions"><div class="tools">
        <div class="watch-control"><h3>When did you watch this?</h3>
          <button class="watch-trigger" aria-label="When did you watch this?"></button><span class="base"></span></div>
        <button class="action list-control" aria-label="Add to list"></button>
      </div></div>
      <button class="rating-trigger"><span class="percentage">71%</span></button>
    </div>
  </article>
</div>
${OG_BOOT}
<script src="/wna-next.user.js"></script>
<div id="og-out"></div>
<script>
(async () => {
  ${OG_WAIT}
  const out = { step: 'cards' };
  try {
    await until(() => document.querySelectorAll('.tj-poster-btn').length === 3);
    const buttons = [...document.querySelectorAll('.tj-btn')];
    out.total = buttons.length;
    out.quick = document.querySelectorAll('.tj-poster-btn').length;
    out.parents = buttons.map((b) => b.parentElement.tagName + '.' + b.parentElement.className);
    out.inPoster = buttons.every((b) => b.parentElement.classList.contains('poster-wrapper') || b.parentElement.classList.contains('fanart'));
    out.inRow = buttons.filter((b) => b.closest('.quick-icons')).length;
    out.perCard = [...document.querySelectorAll('article')].map((card) => card.querySelectorAll('.tj-btn').length);
    out.titles = buttons.map((b) => b.getAttribute('title'));
    const style = buttons[0] ? getComputedStyle(buttons[0]) : null;
    out.position = style ? style.position : '';
    out.size = style ? Math.round(buttons[0].getBoundingClientRect().width) + 'x' + Math.round(buttons[0].getBoundingClientRect().height) : '';
    out.corner = style ? style.borderTopLeftRadius : '';
    out.fill = style ? style.color : '';

    const first = document.querySelector('.tj-poster-btn');
    if (first) first.click();
    await wait(300);
    out.panel = !!document.querySelector('#tjx-panel');
    out.query = (document.querySelector('.tjx-query') || {}).value || '';
  } catch (error) {
    out.error = String((error && error.stack) || error);
  }
  document.getElementById('og-out').textContent = JSON.stringify(out);
})();
</script>
</body></html>`;

/** Страница тайтла: постер отдельным блоком `.summary-poster` в сайдбаре. */
const OG_TITLE = `<!doctype html>
<html><head><meta charset="utf-8"><title>og title</title>${OG_STYLE}</head><body>
<main><div class="columns"><aside class="sidebar">
  <div class="summary-poster"><img alt="Rise of the Empire (2026)" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
</aside><div class="info"><h1>Rise of the Empire <span class="year">2026</span></h1></div></div></main>
${OG_BOOT}
<script src="/wna-next.user.js"></script>
<div id="og-out"></div>
<script>
(async () => {
  ${OG_WAIT}
  const out = { step: 'title' };
  try {
    await until(() => !!document.querySelector('.tj-page-btn'));
    const overlay = document.querySelector('.tj-page-btn');
    const poster = document.querySelector('.summary-poster');
    out.count = document.querySelectorAll('.tj-btn').length;
    out.cls = overlay ? overlay.className : '';
    out.title = overlay ? overlay.getAttribute('title') : '';
    out.host = overlay && overlay.parentElement ? overlay.parentElement.className : '';
    out.hostPos = overlay && overlay.parentElement ? getComputedStyle(overlay.parentElement).position : '';
    out.width = overlay ? Math.round(overlay.getBoundingClientRect().width) : 0;
    out.posterWidth = poster ? Math.round(poster.getBoundingClientRect().width) : 0;
    out.height = overlay ? Math.round(overlay.getBoundingClientRect().height) : 0;
    out.posterHeight = poster ? Math.round(poster.getBoundingClientRect().height) : 0;
    out.position = overlay ? getComputedStyle(overlay).position : '';
    out.hidden = overlay ? getComputedStyle(overlay).opacity : '';
    out.canHover = matchMedia('(hover: hover)').matches;
    out.iconWidth = overlay ? Math.round(overlay.querySelector('svg').getBoundingClientRect().width) : 0;
    poster.dispatchEvent(new PointerEvent('pointerenter'));
    await wait(300);
    out.shown = overlay ? getComputedStyle(overlay).opacity : '';
    out.shownClass = overlay ? overlay.classList.contains('is-shown') : null;
  } catch (error) {
    out.error = String((error && error.stack) || error);
  }
  document.getElementById('og-out').textContent = JSON.stringify(out);
})();
</script>
</body></html>`;

/** Страница эпизода: постер обёрнут ссылкой — кнопка должна остаться одна. */
const OG_EPISODE = `<!doctype html>
<html><head><meta charset="utf-8"><title>og episode</title>${OG_STYLE}</head><body>
<main><div class="columns"><aside class="sidebar">
  <a class="poster-link" href="/og/shows/abbott-elementary/seasons/1" aria-label="Back to Season 1">
    <div class="summary-poster"><img alt="Abbott Elementary: Season 1" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
  </a>
</aside><div class="info"><h1>Abbott Elementary 1x01 Pilot</h1></div></div></main>
${OG_BOOT}
<script src="/wna-next.user.js"></script>
<div id="og-out"></div>
<script>
(async () => {
  ${OG_WAIT}
  const out = { step: 'episode' };
  try {
    await until(() => !!document.querySelector('.tj-page-btn'));
    const bar = document.querySelector('.tj-page-btn');
    out.count = document.querySelectorAll('.tj-btn').length;
    out.title = bar ? bar.getAttribute('title') : '';
    out.insidePoster = bar ? bar.closest('.summary-poster') !== null : null;
    if (bar) bar.click();
    await wait(300);
    out.panel = !!document.querySelector('#tjx-panel');
    out.query = (document.querySelector('.tjx-query') || {}).value || '';
  } catch (error) {
    out.error = String((error && error.stack) || error);
  }
  document.getElementById('og-out').textContent = JSON.stringify(out);
})();
</script>
</body></html>`;


/**
 * Календарь премьер: карточка — тот же `<article>` с постером `.fanart`, но
 * без полосы `.quick-icons` (ряд «просмотрено / список / play / оценка» лежит
 * отдельным блоком ниже по разметке). Кнопка обязана встать плашкой в угол
 * постера, как на остальных OG-карточках, а не в левый верхний угол ссылки.
 */
const OG_CALENDAR = `<!doctype html>
<html><head><meta charset="utf-8"><title>og calendar</title>${OG_STYLE}</head><body>
<div class="agenda">
  <article class="fanart-card with-icons">
    <div class="fanart poster worded">
      <a class="image-link" href="/og/shows/trinity-2026/seasons/1/episodes/1" aria-hidden="true">
        <img class="image" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        <span class="shadow-base"></span></a>
      <p class="types">
        <span class="card-tag series-premiere">Series Premiere</span>
        <span class="card-tag primary">03:00</span></p>
    </div>
  </article>
</div>
${OG_BOOT}
<script src="/wna-next.user.js"></script>
<div id="og-out"></div>
<script>
(async () => {
  ${OG_WAIT}
  const out = { step: 'calendar' };
  try {
    await until(() => !!document.querySelector('.tj-poster-btn'));
    const button = document.querySelector('.tj-poster-btn');
    const style = getComputedStyle(button);
    out.count = document.querySelectorAll('.tj-btn').length;
    out.cls = button.className;
    out.host = button.parentElement.className;
    out.hostPos = getComputedStyle(button.parentElement).position;
    out.inRow = button.closest('.quick-icons') !== null;
    out.position = style.position;
    out.opacity = style.opacity;
    out.right = style.right;
    out.bottom = style.bottom;
    out.title = button.getAttribute('title');
    button.click();
    await wait(300);
    out.panel = !!document.querySelector('#tjx-panel');
    out.query = (document.querySelector('.tjx-query') || {}).value || '';
  } catch (error) {
    out.error = String((error && error.stack) || error);
  }
  document.getElementById('og-out').textContent = JSON.stringify(out);
})();
</script>
</body></html>`;

/**
 * Расписание на дашборде: карточка `article.card` с голым `img.poster`,
 * нативной кнопкой «Watch Now» и ссылкой на эпизод в соседнем блоке. Постера-
 * обёртки тут нет, поэтому скрипт оборачивает картинку в `.tj-poster-holder` и
 * вешает на неё оверлей, который виден только при наведении. Запрос берёт
 * сезон и серию из ссылки карточки.
 */
const OG_SCHEDULE = `<!doctype html>
<html><head><meta charset="utf-8"><title>og dashboard</title>${OG_STYLE}</head><body>
<div class="schedule"><div class="spotlight"><div class="cards">
  <article class="card">
    <img class="poster" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
    <div class="text">
      <h4><a href="/og/shows/bad-monkey">Bad Monkey</a></h4>
      <div class="episodes"><div class="line">
        <a href="/og/shows/bad-monkey/seasons/2/episodes/2"><b>2x02</b> Andrew Yancy, Animal Vigilante</a>
      </div></div>
      <span class="tags"><span class="card-tag primary">05:00</span>
        <a class="card-tag generic" href="/og/shows/popular?networks=Apple%20TV">Apple TV</a></span>
      <button type="button" class="watch-now">Watch Now</button>
    </div>
  </article>
</div></div></div>
${OG_BOOT}
<script src="/wna-next.user.js"></script>
<div id="og-out"></div>
<script>
(async () => {
  ${OG_WAIT}
  const out = { step: 'schedule' };
  try {
    await until(() => !!document.querySelector('.tj-card-overlay'));
    const button = document.querySelector('.tj-card-overlay');
    const holder = button.parentElement;
    const style = getComputedStyle(button);
    const poster = holder.querySelector('img.poster');
    out.count = document.querySelectorAll('.tj-btn').length;
    out.cls = button.className;
    out.holderCls = holder.className;
    out.hasPoster = !!poster;
    out.overlaySize = Math.round(button.getBoundingClientRect().width) + 'x' +
      Math.round(button.getBoundingClientRect().height);
    out.posterSize = poster
      ? Math.round(poster.getBoundingClientRect().width) + 'x' +
        Math.round(poster.getBoundingClientRect().height)
      : '';
    out.position = style.position;
    out.opacity = style.opacity;
    out.title = button.getAttribute('title');
    button.click();
    await wait(300);
    out.panel = !!document.querySelector('#tjx-panel');
    out.query = (document.querySelector('.tjx-query') || {}).value || '';
  } catch (error) {
    out.error = String((error && error.stack) || error);
  }
  document.getElementById('og-out').textContent = JSON.stringify(out);
})();
</script>
</body></html>`;

/**
 * app.trakt.tv: постер страницы тайтла обёрнут ссылкой на Watch Now. Оверлей
 * должен встать в родителя ссылки, а не внутрь `<a>`, иначе получится
 * невалидная вложенная интерактивная разметка.
 */
const APP_TITLE = `<!doctype html>
<html><head><meta charset="utf-8"><title>app title</title>${OG_STYLE}
<style>
  .sidebar { width: 320px; height: 480px; }
  .trakt-link { display: block; }
  .app-poster { display: block; width: 320px; height: 480px; }
</style></head><body>
<main><div class="columns"><aside class="sidebar">
  <a class="trakt-link" href="https://watchnow.trakt.tv/watchnow/301395574" target="_blank">
    <img class="app-poster" alt="Tulsa King" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
  </a>
</aside><div class="info"><h1>Tulsa King</h1></div></div></main>
${OG_BOOT}
<script src="/wna-next.user.js"></script>
<div id="app-out"></div>
<script>
(async () => {
  ${OG_WAIT}
  const out = { step: 'app-title' };
  try {
    await until(() => !!document.querySelector('.tj-page-btn'));
    const overlay = document.querySelector('.tj-page-btn');
    const image = document.querySelector('img[alt="Tulsa King"]');
    out.count = document.querySelectorAll('.tj-btn').length;
    out.cls = overlay ? overlay.className : '';
    out.insideLink = overlay ? overlay.closest('a') !== null : null;
    out.hostPos = overlay && overlay.parentElement ? getComputedStyle(overlay.parentElement).position : '';
    out.width = overlay ? Math.round(overlay.getBoundingClientRect().width) : 0;
    out.imageWidth = image ? Math.round(image.getBoundingClientRect().width) : 0;
    out.hidden = overlay ? getComputedStyle(overlay).opacity : '';
    out.canHover = matchMedia('(hover: hover)').matches;
    if (overlay) overlay.click();
    await wait(300);
    out.panel = !!document.querySelector('#tjx-panel');
    out.query = (document.querySelector('.tjx-query') || {}).value || '';
  } catch (error) {
    out.error = String((error && error.stack) || error);
  }
  document.getElementById('app-out').textContent = JSON.stringify(out);
})();
</script>
</body></html>`;

/** Страница поиска Trakt: строки выдачи, на которых кнопки быть не должно. */
const SEARCH_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>search</title>${OG_STYLE}</head><body>
<main><div role="search" class="trakt-search-container">
  <input class="spotlight-input" type="text" value="the hunger games">
</div>
<div class="trakt-search-results-container">
  <h2>MOST SEARCHED</h2>
  <div class="trakt-search-results-grid">
    <trakt-search-result-list>
      <a class="search-result-link" href="/movies/the-hunger-games-sunrise-on-the-reaping-2026">
        <img alt="The Hunger Games: Sunrise on the Reaping" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
      </a>
      <span>The Hunger Games: Sunrise on the Reaping 2026</span>
    </trakt-search-result-list>
  </div>
  <div class="trakt-search-results-grid">
    <trakt-search-result-list>
      <a class="search-result-link" href="/shows/the-body">
        <img alt="The Body" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
      </a>
      <span>The Body 2026</span>
    </trakt-search-result-list>
  </div>
</div></main>
${OG_BOOT}
<script src="/wna-next.user.js"></script>
<div id="search-out"></div>
<script>
(async () => {
  ${OG_WAIT}
  const out = { step: 'search-page' };
  try {
    await wait(1200);
    out.rows = document.querySelectorAll('trakt-search-result-list').length;
    out.buttons = document.querySelectorAll('.tj-btn').length;
    out.overlays = document.querySelectorAll('.tj-page-btn').length;
  } catch (error) {
    out.error = String((error && error.stack) || error);
  }
  document.getElementById('search-out').textContent = JSON.stringify(out);
})();
</script>
</body></html>`;

const server = createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://localhost');

  if (url.pathname === '/wna-next.user.js') {
    response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    response.end(bundle);
    return;
  }

  if (url.pathname === '/api/v2.0/indexers') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(INDEXERS));
    return;
  }

  if (url.pathname.startsWith('/api/v2.0/indexers/')) {
    // путь: /api/v2.0/indexers/<id>/results/torznab/api
    const id = url.pathname.split('/')[4] || '';
    response.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' });
    response.end(torznab(id));
    return;
  }

  const ogPage =
    url.pathname === '/og'
      ? OG_CARDS
      : url.pathname === '/og/movies/rise-of-the-empire-2026'
        ? OG_TITLE
        : url.pathname === '/og/shows/abbott-elementary/seasons/1/episodes/1'
          ? OG_EPISODE
          : url.pathname === '/og/calendars/premieres'
            ? OG_CALENDAR
            : url.pathname === '/og/dashboard'
              ? OG_SCHEDULE
          : url.pathname === '/app/shows/tulsa-king'
            ? APP_TITLE
            : url.pathname === '/search'
              ? SEARCH_PAGE
              : '';

  if (ogPage) {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(ogPage);
    return;
  }

  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  response.end(`<!doctype html>
<html><head><meta charset="utf-8"><title>fixture</title>
<style>.card { border-radius: 10px; }</style></head>
<body>
  <div class="grid">
    <!-- как на app.trakt.tv: постер ведёт на шоу, сезон и эпизод — в подписи -->
    <div class="card">
      <a class="poster" href="/shows/mobland">
        <img alt="Mobland" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        <h2>Mobland</h2>
      </a>
      <p>S2 · E8 We Don't Talk Anymore</p>
    </div>
    <div class="card">
      <a class="poster" href="/shows/jujutsu-kaisen">
        <img alt="Jujutsu Kaisen" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        <h2>Jujutsu Kaisen</h2>
      </a>
      <p>S1 · E3</p>
    </div>
    <a class="card" href="/movies/the-matrix-1999">
      <img alt="The Matrix" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
      <h2>The Matrix</h2>
    </a>
  </div>
  <!-- поиск Trakt: выдача страницы /search — строки, а не карточки -->
  <div class="trakt-search-results-container">
    <div class="trakt-search-results-grid">
      <!-- так рендерится каждый результат: тег-обёртка, внутри постер-ссылка -->
      <trakt-search-result-list>
        <a class="search-result-link" href="/shows/special-forces-worlds-toughest-test">
          <img alt="Special Forces: World's Toughest Test" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        </a>
        <span>Special Forces: World's Toughest Test</span>
      </trakt-search-result-list>
    </div>
  </div>
  <!-- палитра «Spotlight»: панель поверх страницы, тоже строки выдачи -->
  <div class="trakt-spotlight-palette">
    <div class="spotlight-results-inner">
      <div class="spotlight-media-card">
        <a class="spotlight-media-link" href="/movies/the-matrix-1999">
          <img alt="The Matrix" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        </a>
      </div>
    </div>
  </div>
  <!-- поиск в шапке: панель выдачи внутри <search class="header-search"> -->
  <header class="top-nav">
    <search class="header-search active">
      <form>
        <div class="panel">
          <ul>
            <li class="result selected">
              <a href="/movies/the-hunger-games-sunrise-on-the-reaping-2026">
                <img alt="The Hunger Games: Sunrise on the Reaping" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
              </a>
            </li>
          </ul>
        </div>
      </form>
    </search>
  </header>
  <!-- поиск открыт диалогом: тоже поверх страницы и с полем trakt-search -->
  <div role="dialog" aria-modal="true">
    <div class="trakt-search"><input class="trakt-search-input" type="search"></div>
    <trakt-search-result-list>
      <a class="search-result-link" href="/shows/the-body-2026">
        <img alt="The Body" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
      </a>
    </trakt-search-result-list>
  </div>
  <!-- поиск открыт панелью поверх страницы: адрес не меняется, поле trakt-search -->
  <div class="trakt-drawer" data-size="large">
    <div class="trakt-drawer-content">
      <div class="trakt-search">
        <input class="trakt-search-input" type="search" value="the hunger games">
      </div>
      <trakt-search-result-list>
        <a class="search-result-link" href="/movies/the-hunger-games-sunrise-on-the-reaping-2026">
          <img alt="The Hunger Games: Sunrise on the Reaping" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
        </a>
      </trakt-search-result-list>
    </div>
  </div>
  <div id="e2e-out"></div>
  <script>
    // IndexedDB в headless-прогоне не успевает ответить при виртуальном времени:
    // снимка папки нет — это ровно состояние «папка не выбрана».
    try {
      Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
    } catch (error) {
      /* старый Chrome */
    }
    localStorage.setItem('wna-next:base', 'http://' + location.host);
    localStorage.setItem('wna-next:key', 'TESTKEY');
    // каталог названий: TMDB отвечает заглушками, как живой API (Trakt API для каталога не используется)
    window.__traktApiCalls = 0;
    const API = {
      '/tv/500/alternative_titles': {
        results: [{ title: 'Mobland City' }, { title: 'Mobland Town' }]
      },
      '/tv/500': {
        name: 'Mobland',
        original_name: 'Mobland Original',
        first_air_date: '2025-03-30',
        seasons: [
          { season_number: 1, episode_count: 10 },
          { season_number: 2, episode_count: 10 }
        ]
      },
      '/tv/777/alternative_titles': { results: [{ title: 'Jujutsu Kaisen RU' }] },
      '/tv/777': { name: 'Jujutsu Kaisen', original_name: 'Jujutsu Kaisen JP' }
    };
    const apiReply = (url) => {
      if (url.includes('/search/tv')) {
        const query = (new URL(url).searchParams.get('query') || '').toLowerCase();
        if (query.includes('mobland')) return { results: [{ id: 500, name: 'Mobland' }] };
        if (query.includes('jujutsu')) return { results: [{ id: 777, name: 'Jujutsu Kaisen' }] };
        return { results: [] };
      }
      const key = Object.keys(API).find((path) => url.includes(path));
      return key ? API[key] : null;
    };

    window.__opened = [];
    // куда скрипт ходил за раздачами — проверяем, что поиск идёт по индексаторам
    window.__jackettUrls = [];
    // TorrServer: ответ списка, добавления, удаления и сохранения файлов, без
    // живого сервера
    window.__torrAdds = [];
    window.__removed = [];
    window.__downloads = [];
    window.GM_download = (details) => {
      window.__downloads.push({ url: details.url, name: details.name });
      // прогресс как у Tampermonkey/Violentmonkey: сначала половина, потом onload
      if (details.onprogress) details.onprogress({ loaded: 850000000, total: 1700000000 });
      setTimeout(() => {
        if (details.onload) details.onload();
      }, 0);
      return { abort() {} };
    };
    window.__torrents = [
      {
        hash: 'aaa111',
        name: 'Mobland S02',
        title: 'Mobland S02 1080p',
        stat: 3,
        stat_string: '100.0%',
        torrent_size: 2000000000,
        loaded_size: 1000000000,
        download_speed: 3145728,
        upload_speed: 65536,
        active_peers: 7,
        total_peers: 42,
        connected_seeders: 5,
        file_stats: [
          { id: 1, path: 'Mobland.S02E08.1080p.mkv', length: 1700000000 },
          { id: 2, path: 'Mobland.S02E09.1080p.mkv', length: 1800000000 },
          { id: 3, path: 'readme.nfo', length: 1000 }
        ]
      },
      {
        hash: 'bbb222',
        title: 'Dune 2021',
        stat: 0,
        stat_string: 'Stopped',
        torrent_size: 900000000,
        file_stats: [{ id: 0, path: 'Dune.mkv', length: 800000000 }]
      }
    ];
    // window.open может быть не переопределяемым — запись не должна ронять стабы
    try {
      window.open = (url) => {
        window.__opened.push(url);
        return null;
      };
    } catch (error) {
      window.__openErr = String(error && error.message);
    }

    window.GM_xmlhttpRequest = (opts) => {
      // TorrServer: список и добавление
      if (opts.url.includes('/torrents')) {
        const payload = JSON.parse(opts.data || '{}');
        if (payload.action === 'add') {
          window.__torrAdds.push({ url: opts.url, payload });
          setTimeout(() => opts.onload({ status: 200, responseText: '[]' }), 0);
          return;
        }
        if (payload.action === 'rem') {
          window.__removed.push({ url: opts.url, payload });
          window.__torrents = window.__torrents.filter(
            (torrent) => torrent.hash !== payload.hash
          );
          setTimeout(() => opts.onload({ status: 200, responseText: '[]' }), 0);
          return;
        }
        setTimeout(
          () => opts.onload({ status: 200, responseText: JSON.stringify(window.__torrents) }),
          0
        );
        return;
      }

      if (opts.url.includes('api.trakt.tv')) {
        window.__traktApiCalls += 1;
        setTimeout(() => opts.onload({ responseText: '', status: 403 }), 0);
        return;
      }

      // запросы к самим сайтам (проверка доступности) — без сети
      const external =
        !opts.url.includes('/api/v2.0/') &&
        !opts.url.includes('api.themoviedb.org');

      if (external) {
        setTimeout(() => {
          if (opts.url.includes('yandex')) {
            const match = opts.url.match(/[?&](?:text|q)=([^&]*)/);
            const query = match ? decodeURIComponent(match[1]) : '';
            const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
            const hits = slug
              ? '<a href="/watch/' + slug + '">1</a><a href="/series/' + slug + '-1">2</a>'
              : '';
            opts.onload({
              status: 200,
              responseText: '<html><body>' + hits + '</body></html>',
              responseHeaders: 'x-frame-options: SAMEORIGIN\\r\\ncontent-type: text/html'
            });
          } else if (opts.url.includes('animefox')) {
            opts.onload({ status: 200, responseText: '', responseHeaders: 'content-type: text/html' });
          }
          else opts.onerror(new Error('blocked'));
        }, 15);
        return;
      }

      const payload = opts.url.includes('api.themoviedb.org')
        ? apiReply(opts.url)
        : null;

      if (payload && payload.__status) {
        setTimeout(() => opts.onload({ responseText: '', status: payload.__status }), 0);
        return;
      }

      if (payload) {
        setTimeout(() => opts.onload({ responseText: JSON.stringify(payload), status: 200 }), 0);
        return;
      }

      if (opts.url.includes('/api/v2.0/indexers')) window.__jackettUrls.push(opts.url);

      fetch(opts.url)
        .then((r) => r.text().then((text) => opts.onload({ responseText: text, status: r.status })))
        .catch(() => opts.onerror());
    };
  </script>
  <script src="/wna-next.user.js"></script>
  <script>
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    (async () => {
      await wait(500);
      document.querySelector('.tj-btn').click();
      await wait(700);

      const panel = document.querySelector('.tjx-body');
      const firstButton = document.querySelector('.tj-btn');
      const buttonIcon = firstButton && firstButton.querySelector('svg');
      const button = {
        count: document.querySelectorAll('.tj-btn').length,
        radius: firstButton ? firstButton.style.borderRadius : '',
        iconWidth: buttonIcon ? Number(buttonIcon.getAttribute('width')) : 0
      };
      // поиск Trakt: палитра, выдача страницы и панель поиска — не карточки
      const search = {
        palette: document.querySelectorAll('.trakt-spotlight-palette').length,
        results: document.querySelectorAll('.trakt-search-results-container').length,
        drawer: document.querySelectorAll('.trakt-drawer .trakt-search-input').length,
        dialog: document.querySelectorAll('[role="dialog"] .trakt-search-input').length,
        header: document.querySelectorAll('.header-search').length,
        buttons: document.querySelectorAll(
          '.trakt-spotlight-palette .tj-btn, .trakt-search-results-container .tj-btn,' +
            ' .trakt-drawer .tj-btn, [role="dialog"] .tj-btn, .header-search .tj-btn'
        ).length
      };
      // кнопки строки не должны сжиматься от длинного названия
      const rows = [...document.querySelectorAll('.tjx-row')];
      rows[0].querySelector('.tjx-title').textContent = 'A very long release title with many words '.repeat(8);
      const actionsBox = [...rows[0].querySelectorAll('.tjx-act')].map((node) => {
        const box = node.getBoundingClientRect();
        return {
          cls: node.className,
          width: Math.round(box.width),
          height: Math.round(box.height)
        };
      });
      const jackett = {
        hasIcon: !!buttonIcon,
        query: document.querySelector('.tjx-query').value,
        status: document.querySelector('.tjx-status').textContent,
        rows: rows.map((row) => row.textContent),
        magnet: (document.querySelector('.tjx-act') || {}).href || '',
        urls: window.__jackettUrls.slice(),
        actionsBox,
        iconsFixed: actionsBox.every((item) =>
          item.cls.includes('tjx-act-magnet')
            ? item.height === 26 && item.width >= 32
            : item.width === 32 && item.height === 26
        ),
        rowFits: rows.every((row) => row.scrollWidth <= row.clientWidth + 1)
      };

      // фильтр по источникам: чипы над списком, выбор сужает выдачу
      const sourcesRow = document.querySelector('.tjx-sources');
      const sourceChips = [...document.querySelectorAll('.tjx-sources .tjx-chip')];
      const rutrackerChip = sourceChips.find((chip) => chip.textContent.includes('rutracker'));
      const sourcesVisible = !!sourcesRow && !sourcesRow.hidden;
      const sourcesLabel = (document.querySelector('.tjx-sources__label') || {}).textContent || '';
      const sourceLabels = sourceChips.map((chip) => chip.textContent || '');
      if (rutrackerChip) rutrackerChip.click();
      await wait(50);
      const filteredRows = [...document.querySelectorAll('.tjx-row')].map((row) => row.textContent);
      const activeChips = [...document.querySelectorAll('.tjx-sources .tjx-chip.is-active')].map(
        (chip) => chip.textContent || ''
      );
      // первая кнопка строки — «Все»: возвращает полную выдачу
      if (sourceChips[0]) sourceChips[0].click();
      await wait(50);
      const sources = {
        visible: sourcesVisible,
        label: sourcesLabel,
        chips: sourceLabels,
        filtered: filteredRows,
        active: activeChips,
        restored: document.querySelectorAll('.tjx-row').length
      };

      // кнопка копирования рядом с полем: подменяем Clipboard API и ловим текст
      const copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text) => {
            copied.push(text);
            return Promise.resolve();
          }
        }
      });
      document.querySelector('.tjx-copy-btn').click();
      await wait(80);
      const copyBox = document.querySelector('.tjx-copy-btn').getBoundingClientRect();
      const copy = {
        value: copied[0] || '',
        expected: document.querySelector('.tjx-query').value,
        toast: (document.querySelector('.tj-toast') || {}).textContent || '',
        icon: !!document.querySelector('.tjx-copy-btn svg'),
        width: Math.round(copyBox.width),
        height: Math.round(copyBox.height)
      };

      // окно — модалка поверх страницы, а не блок внизу документа
      const modalNode = document.querySelector('.tjx-modal');
      const modalBox = modalNode.getBoundingClientRect();
      const modal = {
        position: getComputedStyle(modalNode).position,
        x: Math.round(modalBox.left),
        y: Math.round(modalBox.top),
        width: Math.round(modalBox.width),
        height: Math.round(modalBox.height),
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: document.documentElement.clientHeight
      };

      // настройки поиска — всплывашка справа от поля
      document.querySelector('.tjx-opts-btn').click();
      await wait(120);
      const opts = {
        open: !document.querySelector('.tjx-opts').hidden,
        expanded: document.querySelector('.tjx-opts-btn').getAttribute('aria-expanded')
      };

      // альтернативные названия и абсолютная нумерация
      const aliasSelect = document.querySelector('.tjx-alias-select');
      const aliasButton = aliasSelect.querySelector('.tjx-dd__button');
      const absoluteToggle = document.querySelector('.tjx-absolute-toggle');
      const scopeSeason = document.querySelector('.tjx-scope-season');
      const scopeTitle = document.querySelector('.tjx-scope-title');
      const yearToggle = document.querySelector('.tjx-year-toggle');
      const normalizeBtn = document.querySelector('.tjx-normalize');
      // порядок результатов — тоже универсальный дропдаун
      const orderSelect = document.querySelector('.tjx-dd[data-name="order"]');
      // список дропдауна при открытии уезжает порталом в body — ищем по data-name
      const ddOptions = (host) => {
        const selector = '.tjx-dd__list[data-name="' + (host.dataset.name || '') + '"] .tjx-dd__option';
        return [...document.querySelectorAll(selector)];
      };
      const pickIn = async (host, label) => {
        host.querySelector('.tjx-dd__button').click();
        await wait(50);
        const option = ddOptions(host).find((item) => item.textContent.trim() === label);
        option.click();
        await wait(120);
      };
      // бренд: иконка вверху рейки — ссылка на сайт, акцент из палитры
      const brandImg = document.querySelector('.tjx-logo-img');
      const brandLink = document.querySelector('.tjx-logo');
      const brand = {
        logo: !!brandImg && brandImg.naturalWidth > 0,
        wordmark:
          (() => {
            const wordmark = document.querySelector('.tjx-logo-wordmark');
            const icon = document.querySelector('.tjx-logo-icon');
            return (
              !!wordmark &&
              getComputedStyle(wordmark).display !== 'none' &&
              wordmark.naturalWidth > wordmark.naturalHeight &&
              !!icon &&
              getComputedStyle(icon).display === 'none'
            );
          })(),
        href: brandLink ? brandLink.getAttribute('href') : '',
        target: brandLink ? brandLink.target : '',
        logoAboveTabs:
          !!brandLink &&
          brandLink.getBoundingClientRect().bottom <=
            document.querySelector('.tjx-tab-grid').getBoundingClientRect().top + 1,
        accent: getComputedStyle(document.querySelector('.tjx-search-btn')).backgroundColor
      };
      const tabButtons = [...document.querySelectorAll('.tjx-tab')];
      const tabs = {
        order: tabButtons.map((button) => button.dataset.tab),
        widths: tabButtons.map((button) => Math.round(button.getBoundingClientRect().width)),
        gearWidth: Math.round(document.querySelector('.tjx-gear').getBoundingClientRect().width),
        blockWidth: Math.round(document.querySelector('.tjx-block').getBoundingClientRect().width),
        blockHeight: Math.round(document.querySelector('.tjx-block').getBoundingClientRect().height)
      };

      // кастомный дропдаун: открываем и выбираем вариант кликом, как пользователь
      const pick = async (title) => {
        // названия подгружаются асинхронно — ждём появления нужного варианта
        for (let attempt = 0; attempt < 12; attempt += 1) {
          if (ddOptions(aliasSelect).some((n) => n.dataset.value === title)) break;
          await wait(100);
        }
        aliasButton.click();
        await wait(50);
        const option = ddOptions(aliasSelect).find((node) => node.dataset.value === title);
        if (!option) throw new Error('нет варианта ' + title + ' (вариантов: ' + ddOptions(aliasSelect).length + ')');
        option.click();
        await wait(50);
      };

      const aliasOptions = ddOptions(aliasSelect).map((node) => node.dataset.value);
      const alias = {
        options: aliasOptions,
        unique: new Set(aliasOptions).size === aliasOptions.length,
        hidden: absoluteToggle.closest('.tjx-opts-row').classList.contains('tjx-hidden'),
        role: absoluteToggle && absoluteToggle.getAttribute('role'),
        checkedBefore: absoluteToggle && absoluteToggle.getAttribute('aria-checked')
      };

      await pick('Mobland Town');
      alias.afterSelect = document.querySelector('.tjx-query').value;
      alias.openState = document.querySelector('.tjx-dd.is-open') === null;
      alias.ariaExpanded = aliasButton.getAttribute('aria-expanded');

      absoluteToggle.click();
      alias.checkedAfter = absoluteToggle.getAttribute('aria-checked');
      alias.afterAbsolute = document.querySelector('.tjx-query').value;

      // возвращаем основной вариант: дальше проверяется обычный запрос
      await pick('Mobland');
      absoluteToggle.click();
      alias.checkedReset = absoluteToggle.getAttribute('aria-checked');

      // из настроек в поле остаётся полный запрос: выход на вкладку Jackett не
      // должен запоминать его названием карточки (серия в заголовке — баг)
      document.querySelector('.tjx-gear').click();
      await wait(120);
      document.querySelector('.tjx-tab[data-tab="jackett"]').click();
      await wait(300);
      alias.afterSettings = localStorage.getItem('wna-next:aliases') || '';

      // «без номера серии» / «только название» / нормализация
      const scopes = {};
      const query = () => document.querySelector('.tjx-query').value;

      scopeSeason.click();
      scopes.season = query();
      scopeTitle.click();
      scopes.title = query();
      scopes.mutual = scopeSeason.getAttribute('aria-checked');
      scopeTitle.click();
      scopes.full = query();

      // включение года: год пришёл из TMDB, добавляется сразу после названия
      scopes.yearBefore = yearToggle.getAttribute('aria-checked');
      yearToggle.click();
      scopes.withYear = query();
      scopeSeason.click();
      scopes.seasonWithYear = query();
      scopeTitle.click();
      scopes.titleWithYear = query();
      scopeTitle.click();
      yearToggle.click();
      scopes.yearReset = query();

      await pick('Mobland Town');
      normalizeBtn.click();
      scopes.normalized = query();
      normalizeBtn.click();
      scopes.restored = query();

      // порядок результатов: по размеру первым идёт самая большая раздача
      await pickIn(orderSelect, 'By size');
      const bySize = (document.querySelector('.tjx-row') || {}).textContent || '';
      await pickIn(orderSelect, 'By seeders');
      const bySeeds = (document.querySelector('.tjx-row') || {}).textContent || '';

      await pick('Mobland');
      document.querySelector('.tjx-opts-btn').click();
      await wait(80);

      document.querySelector('.tjx-tab[data-tab="sites"]').click();
      await wait(300);

      // локаль пользователя — стартовый фильтр Sites; для остальных проверок
      // дальше нужна вся база, поэтому после фиксации значения жмём «Все»
      const activeSiteLang = () =>
        (document.querySelector('.tjx-seg .tjx-chip.is-active')?.textContent || '').trim();
      const defaultSiteLang = activeSiteLang();
      const allSitesLang = [...document.querySelectorAll('.tjx-seg .tjx-chip')].find(
        (node) => node.textContent.trim() === 'All'
      );
      if (defaultSiteLang !== 'All' && allSitesLang) {
        allSitesLang.click();
        await wait(150);
      }

      const sites = {
        defaultLang: defaultSiteLang,
        title: (document.querySelector('.tjx-screen-title')?.textContent || '').trim(),
        ui: document.querySelector('.tjx-block').innerText,
        blockWidth: Math.round(document.querySelector('.tjx-block').getBoundingClientRect().width),
        count: document.querySelector('.tjx-count').textContent,
        first: (document.querySelector('.tjx-site') || {}).title || '',
        total: document.querySelectorAll('.tjx-site').length,
        goSearch: document.querySelectorAll('.tjx-site-go.is-search').length,
        goHome: document.querySelectorAll('.tjx-site-go.is-home').length,
        panelStillThere: !!document.querySelector('.tjx-body'),
        filterBar: {
          height: Math.round(
            (document.querySelector('.tjx-filters') || { getBoundingClientRect: () => ({ height: 0 }) })
              .getBoundingClientRect().height
          ),
          selects: document.querySelectorAll('.tjx-fsel').length,
          segmented: !!document.querySelector('.tjx-seg')
        },
        searchHidden: document.querySelector('.tjx-search-btn').classList.contains('tjx-hidden'),
        liveHref: '',
        auto: { busy: false, rows: 0, names: [], count: '', status: '', note: '' }
      };

      // кнопки поиска на Sites нет: ссылки идут за полем без нажатий
      const sitesInput = document.querySelector('.tjx-query');
      const sitesBar = sitesInput.value;
      sitesInput.value = 'Dune';
      sitesInput.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(120);
      const firstSite = document.querySelector('.tjx-site');
      sites.liveHref = firstSite ? firstSite.title : '';
      sitesInput.value = sitesBar;
      sitesInput.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(120);

      // вид запоминается для названия: вкладка и фильтры переживают переоткрытие
      const langChip = (label) =>
        [...document.querySelectorAll('.tjx-seg .tjx-chip')].find(
          (node) => node.textContent.trim() === label
        );
      const siteFilter = (key) =>
        document.querySelector('.tjx-dd[data-name="site-' + key + '"]');
      // выбор без ожидания после клика: «Автопоиск» рисует лоадер синхронно,
      // и его состояние нужно прочитать до первого await
      const chooseIn = async (host, label) => {
        host.querySelector('.tjx-dd__button').click();
        await wait(50);
        const option = ddOptions(host).find((item) => item.textContent.trim() === label);
        if (!option) throw new Error('нет варианта ' + label);
        option.click();
      };

      // фильтр открывается поповером: отдельная карточка со всеми скруглёнными
      // углами и зазором от чипа, а не продолжение поля-селекта
      siteFilter('go').querySelector('.tjx-dd__button').click();
      await wait(80);
      const popoverList = document.querySelector('.tjx-dd__list[data-name="site-go"]');
      const popoverChip = siteFilter('go').closest('.tjx-fsel');
      const popoverBox = popoverList.getBoundingClientRect();
      const chipBox = popoverChip.getBoundingClientRect();
      const popoverStyle = getComputedStyle(popoverList);
      sites.filterBar.popover = {
        variant: popoverList.classList.contains('tjx-dd__list--popover'),
        gap: Math.round(
          popoverBox.top >= chipBox.bottom
            ? popoverBox.top - chipBox.bottom
            : chipBox.top - popoverBox.bottom
        ),
        topRadius: popoverStyle.borderTopLeftRadius,
        bottomRadius: popoverStyle.borderBottomLeftRadius,
        accentBorder: popoverStyle.borderTopColor === 'rgb(105, 81, 238)',
        chipHighlighted: getComputedStyle(popoverChip).backgroundColor
      };
      siteFilter('go').querySelector('.tjx-dd__button').click();
      await wait(80);

      // новый фильтр «куда ведёт источник»: только главная и только с поиском
      await pickIn(siteFilter('go'), 'Home only');
      const goHome = {
        shown: document.querySelectorAll('.tjx-site').length,
        all: [...document.querySelectorAll('.tjx-site')].every(
          (node) => !!node.querySelector('.tjx-site-go.is-home')
        )
      };
      await pickIn(siteFilter('go'), 'With search');
      const goSearch = {
        shown: document.querySelectorAll('.tjx-site').length,
        all: [...document.querySelectorAll('.tjx-site')].every(
          (node) => !!node.querySelector('.tjx-site-go.is-search')
        )
      };
      await pickIn(siteFilter('go'), 'All');

      // «Автопоиск»: один прогон по страницам поиска, в списке — только найденное.
      // Сужаем до RU/General (5 сайтов), чтобы прогон не съел бюджет виртуального времени.
      langChip('RU').click();
      await pickIn(siteFilter('section'), 'General');
      await chooseIn(siteFilter('go'), 'Auto search');
      // лоадер рисуется синхронно на клике — читаем до первого await
      sites.auto.busy = !!document.querySelector('.tjx-presence');
      await wait(120);
      const autoRows = [...document.querySelectorAll('.tjx-site')];
      sites.auto.rows = autoRows.length;
      sites.auto.names = autoRows.map(
        (node) => node.querySelector('.tjx-site-label')?.textContent || ''
      );
      sites.auto.count = document.querySelector('.tjx-count')?.textContent || '';
      sites.auto.status = document.querySelector('.tjx-status')?.textContent || '';
      sites.auto.note = document.querySelector('.tjx-note')?.textContent || '';
      await pickIn(siteFilter('go'), 'All'); // выключить автопоиск
      langChip('All').click(); // язык обратно на «Все»
      await wait(150);

      await pickIn(siteFilter('section'), 'Anime');
      await pickIn(siteFilter('cat'), 'Online');
      await pickIn(siteFilter('go'), 'Home only');
      await wait(150);

      // настройки поиска — тоже часть вида названия: меняем перед закрытием
      await pickIn(orderSelect, 'By size');
      normalizeBtn.click();
      scopeSeason.click();
      await wait(150);
      const filteredCount = document.querySelectorAll('.tjx-site').length;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(150);
      document.querySelectorAll('.tj-btn')[0].click();
      await wait(400);
      const restored = {
        tab: document.querySelector('.tjx-block').dataset.tab,
        bar: document.querySelector('.tjx-query').value,
        scopeTitle: document.querySelector('.tjx-scope-title').getAttribute('aria-checked'),
        scopeSeason: document.querySelector('.tjx-scope-season').getAttribute('aria-checked'),
        year: document.querySelector('.tjx-year-toggle').getAttribute('aria-checked'),
        normalize: document.querySelector('.tjx-normalize').getAttribute('aria-pressed'),
        order: document.querySelector('.tjx-dd[data-name="order"]').dataset.value,
        filters: [
          (document.querySelector('.tjx-seg .tjx-chip.is-active')?.textContent || '').trim(),
          ...[...document.querySelectorAll('.tjx-fsel .tjx-dd__value')].map((node) =>
            node.textContent.trim()
          )
        ],
        count: document.querySelectorAll('.tjx-site').length,
        filteredCount,
        stored: localStorage.getItem('wna-next:views') || ''
      };
      // возвращаем настройки поиска к обычным, чтобы не менять сценарий дальше
      await pickIn(document.querySelector('.tjx-dd[data-name="order"]'), 'By seeders');
      document.querySelector('.tjx-normalize').click();
      document.querySelector('.tjx-scope-season').click();
      await wait(150);
      // сбрасываем фильтры, чтобы следующие проверки видели полную базу
      langChip('All').click();
      for (const key of ['section', 'cat', 'go']) await pickIn(siteFilter(key), 'All');
      await wait(200);

      // вкладка «Файлы» тоже запоминается для названия
      document.querySelector('.tjx-tab[data-tab="files"]').click();
      await wait(250);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(150);
      document.querySelectorAll('.tj-btn')[0].click();
      await wait(350);
      const filesMemory = document.querySelector('.tjx-block').dataset.tab;
      document.querySelector('.tjx-tab[data-tab="sites"]').click();
      await wait(250);

      // избранные: сердечко переносит сайт в первый блок, состояние — в localStorage
      const rowFor = (name) =>
        [...document.querySelectorAll('.tjx-site-row')].find(
          (row) => row.querySelector('.tjx-site-label')?.textContent === name
        );
      const favorites = {};
      rowFor('Yandex')?.querySelector('.tjx-fav')?.click();
      await wait(120);
      favorites.stored = localStorage.getItem('wna-next:favorites') || '';
      favorites.inBox = [...document.querySelectorAll('.tjx-fav-box .tjx-site-label')].some(
        (node) => node.textContent === 'Yandex'
      );
      favorites.inRest = [...document.querySelectorAll('.tjx-site-section .tjx-site-label')].some(
        (node) => node.textContent === 'Yandex'
      );
      favorites.first = document.querySelector('.tjx-site .tjx-site-label')?.textContent || '';
      favorites.pressed =
        rowFor('Yandex')?.querySelector('.tjx-fav')?.getAttribute('aria-pressed') || '';
      favorites.heart = !!rowFor('Yandex')?.querySelector('.tjx-fav svg');
      rowFor('Yandex')?.querySelector('.tjx-fav')?.click();
      await wait(120);
      favorites.removed = localStorage.getItem('wna-next:favorites') || '';
      favorites.afterRemove = document.querySelectorAll('.tjx-fav-box .tjx-site').length;
      favorites.restored = !!rowFor('Yandex');

      // сайт открывается в новой вкладке — рамки больше нет
      const yandex = [...document.querySelectorAll('.tjx-site')].find((node) =>
        node.textContent.includes('Yandex')
      );
      yandex.click();
      await wait(250);
      const siteOpen = {
        tabs: (window.__opened || []).length,
        frame: !!document.querySelector('#tjx-frame-panel')
      };

      // настройки: шестерёнка → предзаполненные поля → сохранение в localStorage
      document.querySelector('.tjx-gear').click();
      await wait(200);

      const form = document.querySelector('.tjx-settings');
      const settings = {
        title: (document.querySelector('.tjx-screen-title')?.textContent || '').trim(),
        enUi: document.querySelector('.tjx-block').innerText,
        base: form.elements.base.value,
        key: form.elements.key.value,
        keyType: form.elements.key.type,
        traktKeyGone: form.elements.traktKey === undefined,
        tmdbKey: form.elements.tmdbKey.value,
        tmdbKeyType: form.elements.tmdbKey.type,
        torrserver: form.elements.torrserver.value,
        player: document.querySelector('.tjx-dd[data-name="player"]').dataset.value,
        defaultTab: document.querySelector('.tjx-dd[data-name="defaultTab"]').dataset.value,
        langSelect: document.querySelector('.tjx-dd[data-name="lang"]').dataset.value,
        libraryCaption:
          document.querySelector('.tjx-library-field .tjx-library-caption')?.textContent || '',
        libraryButtons: [...document.querySelectorAll('.tjx-library-actions .tjx-btn')].map(
          (node) => (node.textContent || '').trim()
        ),
        libraryStatus:
          document.querySelector('.tjx-library-field .tjx-hint')?.textContent || '',
        settingsTabs: [...document.querySelectorAll('.tjx-settings-tab')].map(
          (node) => (node.textContent || '').trim()
        ),
        settingsPane: document.querySelector('.tjx-settings-pane:not([hidden])')?.dataset.pane || '',
        blockHeight: Math.round(document.querySelector('.tjx-block').getBoundingClientRect().height),
        settingsHeights: (() => {
          const tabs = [...document.querySelectorAll('.tjx-settings-tab')];
          const block = document.querySelector('.tjx-block');
          const heights = tabs.map((tab) => {
            tab.click();
            return Math.round(block.getBoundingClientRect().height);
          });
          tabs[0].click();
          return heights;
        })()
      };

      // переключаем язык на русский (через дропдаун, как пользователь) и сохраняем
      await pickIn(document.querySelector('.tjx-dd[data-name="lang"]'), 'Русский');
      await pickIn(document.querySelector('.tjx-dd[data-name="defaultTab"]'), 'Sites');
      await pickIn(document.querySelector('.tjx-dd[data-name="player"]'), 'VLC');
      form.elements.key.value = 'NEWKEY2';
      form.elements.torrserver.value = 'http://torr:9000';
      form.elements.tmdbKey.value = '';
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      await wait(250);

      settings.savedKey = localStorage.getItem('wna-next:key');
      settings.savedBase = localStorage.getItem('wna-next:base');
      settings.savedTrakt = localStorage.getItem('wna-next:traktKey');
      settings.savedTmdb = localStorage.getItem('wna-next:tmdbKey');
      settings.savedTorrserver = localStorage.getItem('wna-next:torrserver');
      settings.savedPlayer = localStorage.getItem('wna-next:player');
      settings.savedDefaultTab = localStorage.getItem('wna-next:defaultTab');
      settings.toast = (document.querySelector('.tj-toast') || {}).textContent || '';
      settings.ruUi = document.querySelector('.tjx-block').innerText;
      settings.lang = localStorage.getItem('wna-next:lang');
      settings.backToSites = document.querySelectorAll('.tjx-site').length;
      settings.scrobbleHidden = document.querySelector('.tjx-scrobble')?.hidden === true;
      settings.scrobbleHint =
        document.querySelector('.tjx-scrobble-hint')?.textContent || '';
      const tabsAfter = document.querySelector('.tjx-tabs')?.nextElementSibling;
      settings.scrobbleAfterTabs =
        !!tabsAfter &&
        tabsAfter.classList.contains('tjx-screen-head') &&
        tabsAfter.nextElementSibling?.classList.contains('tjx-scrobble') === true;
      settings.scrobbleTrack = !!document.querySelector('.tjx-scrobble-track .tjx-scrobble-fill');

      // возвращаем ключ TMDB: дальше проверяем альтернативные названия на TorrServer и новой карточке
      document.querySelector('.tjx-gear').click();
      await wait(150);
      const restoreForm = document.querySelector('.tjx-settings');
      restoreForm.elements.tmdbKey.value = 'TMDBTEST';
      restoreForm.dispatchEvent(new Event('submit', { cancelable: true }));
      await wait(250);

      // раскладка рейки: вкладки и шестерёнка стоят столбцом
      const railButtons = [
        ...document.querySelectorAll('.tjx-tab-grid > .tjx-tab, .tjx-tabs > .tjx-gear')
      ].map((button) => {
        const box = button.getBoundingClientRect();
        return { left: Math.round(box.left), top: Math.round(box.top) };
      });
      settings.tabsVertical =
        railButtons.length === 5 &&
        railButtons.every((item) => Math.abs(item.left - railButtons[0].left) < 1) &&
        railButtons.every((item, index) => index === 0 || item.top > railButtons[index - 1].top);

      // кнопка «Search» рядом с полем: поиск без Enter и возврат на Jackett
      const searchInput = document.querySelector('.tjx-query');
      if (searchInput && !document.querySelector('.tjx-search-btn')) {
        throw new Error('нет кнопки поиска');
      }
      const measureIcons = () => {
        const out = {};
        for (const [key, selector] of [
          ['search', '.tjx-search-btn'],
          ['opts', '.tjx-opts-btn'],
          ['copy', '.tjx-copy-btn'],
          ['gear', '.tjx-gear']
        ]) {
          const button = document.querySelector(selector);
          const glyph = button && button.querySelector('svg');
          const b = button.getBoundingClientRect();
          const g = glyph ? glyph.getBoundingClientRect() : b;
          out[key] = {
            width: Math.round(b.width),
            height: Math.round(b.height),
            dx: Math.round((b.left + b.right) / 2 - (g.left + g.right) / 2),
            dy: Math.round((b.top + b.bottom) / 2 - (g.top + g.bottom) / 2),
            glyph: glyph ? Math.round(g.width) : 0
          };
        }
        return out;
      };

      const blockHeight = () =>
        Math.round(document.querySelector('.tjx-block').getBoundingClientRect().height);
      document.querySelector('.tjx-tab[data-tab="jackett"]').click();
      await wait(700);
      const icons = measureIcons();
      const barAfterSites = document.querySelector('.tjx-query').value;
      const heightBefore = blockHeight();
      searchInput.value = 'Mobland S02E09';
      document.querySelector('.tjx-search-btn').click();
      await wait(700);
      const searchButton = {
        barAfterSites,
        heightBefore,
        heightAfter: blockHeight(),
        icons,
        tab: document.querySelector('.tjx-block').dataset.tab,
        rows: document.querySelectorAll('.tjx-row').length,
        status: document.querySelector('.tjx-status').textContent,
        label: document.querySelector('.tjx-search-btn').textContent.trim(),
        icon: !!document.querySelector('.tjx-search-btn svg')
      };

      window.__step = 'dots';
      // доступность сайтов: точка у каждого сайта, кэш и статусы
      document.querySelector('.tjx-tab[data-tab="sites"]').click();
      await wait(900);
      const dots = [...document.querySelectorAll('.tjx-site')].map((row) => {
        const dot = row.querySelector('.tjx-dot');
        const name = row.querySelector('.tjx-site-label');
        const box = dot ? dot.getBoundingClientRect() : null;
        return {
          name: name ? name.textContent : '',
          state: dot ? dot.dataset.state : '',
          width: box ? Math.round(box.width) : 0,
          height: box ? Math.round(box.height) : 0
        };
      });

      // вкладка «Файлы»: папка не выбрана — объяснение и дорога в настройки
      window.__step = 'files';
      document.querySelector('.tjx-tab[data-tab="files"]').click();
      await wait(500);
      const files = {
        tab: document.querySelector('.tjx-block').dataset.tab,
        text: (document.querySelector('.tjx-files') || {}).textContent || '',
        button: (document.querySelector('.tjx-files .tjx-btn') || {}).textContent || '',
        blockWidth: Math.round(document.querySelector('.tjx-block').getBoundingClientRect().width)
      };
      document.querySelector('.tjx-tab[data-tab="sites"]').click();
      await wait(300);

      // исключение сайта через мультивыбор в настройках
      window.__step = 'settings-gear';
      document.querySelector('.tjx-gear').click();
      await wait(200);
      window.__step = 'multiselect';
      const msButton = document.querySelector('.tjx-ms .tjx-dd__button');
      msButton.click();
      await wait(100);
      const msOpen = !!document.querySelector('.tjx-ms.is-open');
      const msPortal = !!document.body.querySelector('.tjx-ms__list');

      // поиск внутри мультивыбора: фильтруем по названию
      const msQuery = document.querySelector('.tjx-ms__query');
      msQuery.value = 'yandex';
      msQuery.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(60);
      const msFiltered = [...document.querySelectorAll('.tjx-ms__option')]
        .filter((option) => !option.classList.contains('is-filtered')).length;
      msQuery.value = '';
      msQuery.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(60);

      const yandexBox = [...document.querySelectorAll('.tjx-ms__option input')]
        .find((element) => element.value === 'Yandex');
      yandexBox.checked = true;
      yandexBox.dispatchEvent(new Event('change', { bubbles: true }));
      const msValue = msButton && msButton.querySelector('.tjx-dd__value');
      const msLabel = msValue
        ? msValue.textContent
        : 'NO-VALUE ' + (msButton ? msButton.outerHTML.slice(0, 200) : 'NO-BUTTON');

      window.__step = 'multiselect-submit';
      document.querySelector('.tjx-settings').dispatchEvent(new Event('submit', { cancelable: true }));
      await wait(400);
      const excluded = {
        msOpen,
        msPortal,
        msFiltered,
        msLabel,
        stored: localStorage.getItem('wna-next:excluded'),
        count: document.querySelector('.tjx-count').textContent,
        names: [...document.querySelectorAll('.tjx-site')].map((row) => row.textContent)
      };

      // TorrServer: вкладка со списком и действия над торрентом
      window.__step = 'torrserver';
      document.querySelector('.tjx-tab[data-tab="torrserver"]').click();
      await wait(600);
      const torrentsRow = document.querySelector('.tjx-torrent');
      const torrents = {
        tab: document.querySelector('.tjx-block').dataset.tab,
        bar: document.querySelector('.tjx-query').value,
        chrome: {
          copy: !document.querySelector('.tjx-copy-btn').classList.contains('tjx-hidden'),
          opts: !document.querySelector('.tjx-opts-btn').classList.contains('tjx-hidden')
        },
        rows: document.querySelectorAll('.tjx-torrent').length,
        title: torrentsRow ? torrentsRow.querySelector('.tjx-title').textContent : '',
        meta: torrentsRow ? torrentsRow.querySelector('.tjx-meta').textContent : '',
        refreshedMeta: '',
        count: document.querySelector('.tjx-count').textContent,
        status: document.querySelector('.tjx-status').textContent,
        files: 0,
        fileLabels: [],
        played: '',
        copied: '',
        saved: [],
        savedAfter: '',
        fileRestored: '',
        progress: '',
        progressBar: '',
        progressHidden: true,
        alias: '',
        removeAsk: '',
        removeSent: null,
        removeToast: '',
        removeRows: 0,
        removeEmpty: false,
        playDisabled: false,
        sortedFirst: '',
        found: { rows: 0, title: '', empty: false }
      };

      // фон обновляет статус, скорость и пиры без перезахода во вкладку
      window.__torrents[0].stat_string = '55.0%';
      window.__torrents[0].loaded_size = 1234567890;
      window.__torrents[0].download_speed = 7340032;
      window.__torrents[0].active_peers = 11;
      window.__torrents[0].total_peers = 77;
      window.__torrents[0].connected_seeders = 9;
      await wait(2600);
      torrents.refreshedMeta =
        document.querySelector('.tjx-torrent .tjx-meta')?.textContent || '';

      // файл по умолчанию — самый крупный видеофайл (id 2), плеер — VLC
      torrentsRow.querySelector('.tjx-act-play').click();
      await wait(50);
      torrents.played = (window.__opened || []).slice(-1)[0] || '';
      // пока торрент работает, повторный Play недоступен
      torrents.playDisabled = torrentsRow.querySelector('.tjx-act-play').disabled;

      torrentsRow.querySelector('.tjx-act-copy').click();
      await wait(80);
      torrents.copied = copied[1] || '';

      // скачивание идёт через GM_download, а не ссылкой-якорем
      torrentsRow.querySelector('.tjx-act-dl').click();
      await wait(80);
      torrents.saved = (window.__downloads || []).slice(-1);
      torrents.progress = torrentsRow.querySelector('.tjx-progress-text')?.textContent || '';
      torrents.progressBar = torrentsRow.querySelector('.tjx-progress-fill')?.style.width || '';
      torrents.progressHidden = !!torrentsRow.querySelector('.tjx-progress')?.hidden;

      // у торрента из нескольких файлов выбор меняет ссылку
      const fileHost = torrentsRow.querySelector('.tjx-torrent-file .tjx-dd');
      if (fileHost) {
        fileHost.querySelector('.tjx-dd__button').click();
        await wait(60);
        const options = [...document.querySelectorAll('.tjx-dd__list[data-name="file"] .tjx-dd__option')];
        torrents.files = options.length;
        torrents.fileLabels = options.map((option) => option.textContent || '');
        if (options[0]) options[0].click();
        await wait(80);
        torrentsRow.querySelector('.tjx-act-dl').click();
        await wait(80);
        torrents.savedAfter = (window.__downloads || []).slice(-1)[0];
      }

      // выбор файла запоминается для торрента: переключаемся и возвращаемся
      document.querySelector('.tjx-tab[data-tab="jackett"]').click();
      await wait(150);
      document.querySelector('.tjx-tab[data-tab="torrserver"]').click();
      await wait(600);
      torrents.fileRestored =
        document.querySelector('.tjx-dd[data-name="file"]')?.dataset.value || '';

      // поиск по названию в TorrServer: «Dune» оставляет один торрент
      document.querySelector('.tjx-query').value = 'Dune';
      document.querySelector('.tjx-search-btn').click();
      await wait(700);
      const foundRow = document.querySelector('.tjx-torrent');
      torrents.found = {
        rows: document.querySelectorAll('.tjx-torrent').length,
        title: foundRow ? foundRow.querySelector('.tjx-title').textContent : '',
        empty: !!document.querySelector('.tjx-empty')
      };
      document.querySelector('.tjx-query').value = 'Mobland';
      document.querySelector('.tjx-search-btn').click();
      await wait(700);
      torrents.alias = localStorage.getItem('wna-next:aliases') || '';

      // на TorrServer тот же набор настроек поиска, что и в Jackett: название,
      // серия, порядок и нормализация
      document.querySelector('.tjx-opts-btn').click();
      await wait(150);
      const torrentOpts = document.querySelector('.tjx-opts');
      torrents.optsShown = [...torrentOpts.querySelectorAll('.tjx-opts-row, .tjx-normalize')]
        .filter((node) => getComputedStyle(node).display !== 'none')
        .map((node) => {
          const label = node.querySelector('.tjx-opts-label');
          return label ? label.textContent.trim() : 'normalize';
        });
      // список названий рисуется по клику на дропдаун, а выбор названия сразу
      // применяет его к полю и перерисовывает вкладку
      const openAliasList = async () => {
        document.querySelector('.tjx-alias-select .tjx-dd__button').click();
        await wait(150);
      };
      const pickAlias = async (value) => {
        [...document.querySelectorAll('.tjx-dd__list[data-name="alias"] .tjx-dd__option')]
          .find((node) => node.dataset.value === value)
          ?.click();
        await wait(700);
      };
      await openAliasList();
      const aliasValues = [
        ...document.querySelectorAll('.tjx-dd__list[data-name="alias"] .tjx-dd__option')
      ].map((node) => node.dataset.value);
      torrents.aliasOptions = aliasValues;
      // в заглушке торрентов есть только «Mobland …» и «Dune 2021»: любое
      // другое название обязано отфильтровать список до пустого
      torrents.aliasPicked = aliasValues.find((value) => value !== 'Mobland' && value !== 'Dune') || '';
      await pickAlias(torrents.aliasPicked);
      torrents.aliasApplied = document.querySelector('.tjx-query').value;
      torrents.aliasRows = document.querySelectorAll('.tjx-torrent').length;
      // возвращаем основной вариант: дальше идут действия над торрентом
      document.querySelector('.tjx-opts-btn').click();
      await wait(150);
      await openAliasList();
      await pickAlias('Mobland');
      torrents.aliasBack = document.querySelectorAll('.tjx-torrent').length;

      // порядок из настроек сортирует и список TorrServer: по названию выше
      // оказывается «Dune 2021», по сидам — «Mobland»
      document.querySelector('.tjx-opts-btn').click();
      await wait(150);
      const pickOrder = async (value) => {
        document.querySelector('.tjx-dd[data-name="order"] .tjx-dd__button').click();
        await wait(120);
        document.querySelector('.tjx-dd__list[data-name="order"] .tjx-dd__option[data-value="' + value + '"]').click();
        await wait(200);
      };
      // снимаем фильтр, иначе сортировать нечего: в списке одна раздача
      document.querySelector('.tjx-query').value = '';
      await pickOrder('title');
      torrents.sortedFirst =
        document.querySelector('.tjx-torrent .tjx-title')?.textContent || '';
      await pickOrder('seeds');
      document.querySelector('.tjx-opts-btn').click();
      await wait(120);
      // возвращаем запрос карточки: дальше удаляется «Mobland»
      document.querySelector('.tjx-query').value = 'Mobland S02E08';
      document.querySelector('.tjx-search-btn').click();
      await wait(700);

      // удаление из TorrServer: первый клик только просит подтверждение
      const removeBtn = document.querySelector('.tjx-act-remove');
      removeBtn.click();
      torrents.removeAsk = removeBtn.textContent;
      removeBtn.click();
      await wait(2600);
      torrents.removeSent = (window.__removed || [])[0] || null;
      torrents.removeToast = (document.querySelector('.tj-toast') || {}).textContent || '';
      torrents.removeRows = document.querySelectorAll('.tjx-torrent').length;
      torrents.removeEmpty = !!document.querySelector('.tjx-empty');

      // кнопка «в TorrServer» в результатах Jackett
      window.__step = 'torrserver-add';
      document.querySelector('.tjx-tab[data-tab="jackett"]').click();
      await wait(700);
      document.querySelector('.tjx-act-send').click();
      await wait(150);
      const add = {
        toast: (document.querySelector('.tj-toast') || {}).textContent || '',
        sent: (window.__torrAdds || [])[0] || null
      };

      // Trakt недоступен: список названий собирается из одного TMDB
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await wait(300);
      const fallbackCard = [...document.querySelectorAll('.tj-btn')][2];
      fallbackCard.click();
      await wait(1200);
      const fallback = {
        options: [...document.querySelectorAll('.tjx-dd__list[data-name="alias"] .tjx-dd__option')].map((node) => node.dataset.value),
        hint: document.querySelector('.tjx-dd__button').getAttribute('title'),
        query: document.querySelector('.tjx-query').value,
        // у названия нет сохранённого вида — открывается вкладка из настроек
        tab: document.querySelector('.tjx-block').dataset.tab
      };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      // страница тайтла: постера без ссылки на фикстуре нет — кнопка плавающая
      history.pushState({}, '', '/movies/the-matrix-1999');
      document.body.appendChild(document.createElement('div')); // будим наблюдатель
      await wait(300);
      const pageBtn = document.querySelector('.tj-page-btn');
      // окно не открываем: проверяем саму кнопку и собранный для неё запрос
      const pageButton = {
        count: document.querySelectorAll('.tj-page-btn').length,
        title: pageBtn ? pageBtn.title : '',
        fixed: pageBtn ? getComputedStyle(pageBtn).position : '',
        key: pageBtn ? pageBtn.dataset.key : ''
      };

      // у фильма год включён по умолчанию, а переключатель в настройках поиска его снимает
      let movieYear = null;
      if (pageBtn) {
        pageBtn.click();
        await wait(300);
        const movieToggle = document.querySelector('.tjx-year-toggle');
        const before = document.querySelector('.tjx-query').value;
        const checkedBefore = movieToggle.getAttribute('aria-checked');
        movieToggle.click();
        const afterOff = document.querySelector('.tjx-query').value;
        const checkedAfter = movieToggle.getAttribute('aria-checked');
        movieToggle.click();
        const afterOn = document.querySelector('.tjx-query').value;
        movieYear = { before, checkedBefore, afterOff, checkedAfter, afterOn };
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }

      document.getElementById('e2e-out').textContent = JSON.stringify({
        fallback,
        traktApiCalls: window.__traktApiCalls,
        opts,
        scopes,
        movieYear,
        order: { bySize, bySeeds },
        dots,
        excluded,
        jackett,
        sources,
        copy,
        modal,
        button,
        search,
        searchButton,
        brand,
        tabs,
        files,
        alias,
        sites,
        go: { home: goHome, search: goSearch },
        restored,
        filesMemory,
        favorites,
        siteOpen,
        settings,
        torrents,
        add,
        pageButton,
        panel: !!panel
      });
    })().catch((error) => {
      document.getElementById('e2e-out').textContent = JSON.stringify({
        error: String((error && error.stack) || error),
        step: window.__step || ''
      });
    });
  </script>
</body></html>`);
});

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
const port = (server.address() as AddressInfo).port;
/** Прогон одной страницы в headless Chrome: возвращает сериализованный DOM. */
async function runChrome(url: string): Promise<string> {
  const profile = await mkdtemp(join(tmpdir(), 'wna-e2e-'));
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = spawn(
        CHROME,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-sandbox',
          '--no-first-run',
          '--disable-dev-shm-usage',
          '--user-data-dir=' + profile,
          // 30s виртуального времени: сценарию «Автопоиска» нужен запас,
          // реальное время прогона от этого не растёт
          '--lang=en-US',
          '--window-size=1440,1000',
          '--virtual-time-budget=30000',
          '--dump-dom',
          url
        ],
        { stdio: ['ignore', 'pipe', 'pipe'] }
      );

      let out = '';
      let err = '';
      child.stdout.on('data', (chunk) => (out += chunk));
      child.stderr.on('data', (chunk) => (err += chunk));
      child.on('error', reject);
      child.on('close', (code) =>
        code === 0 ? resolve(out) : reject(new Error('chrome exit ' + code + '\n' + err.slice(-800)))
      );
    });
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}

const dump = await runChrome(`http://127.0.0.1:${port}/`);
const ogCardsDump = await runChrome(`http://127.0.0.1:${port}/og`);
const ogTitleDump = await runChrome(`http://127.0.0.1:${port}/og/movies/rise-of-the-empire-2026`);
const ogEpisodeDump = await runChrome(
  `http://127.0.0.1:${port}/og/shows/abbott-elementary/seasons/1/episodes/1`
);
const ogCalendarDump = await runChrome(`http://127.0.0.1:${port}/og/calendars/premieres`);
const ogScheduleDump = await runChrome(`http://127.0.0.1:${port}/og/dashboard`);
const appTitleDump = await runChrome(`http://127.0.0.1:${port}/app/shows/tulsa-king`);
const searchDump = await runChrome(`http://127.0.0.1:${port}/search`);

server.close();

/** Достаёт JSON, который страница положила в `<div id="...,">`. */
function readOut<T>(html: string, id: string): T | null {
  const found = new RegExp('<div id="' + id + '">([\\s\\S]*?)</div>').exec(html);
  if (!found || !found[1].trim()) return null;
  try {
    return JSON.parse(found[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')) as T;
  } catch {
    return null;
  }
}

interface OgCards {
  error?: string;
  step?: string;
  total?: number;
  quick?: number;
  parents?: string[];
  inPoster?: boolean;
  inRow?: number;
  perCard?: number[];
  titles?: string[];
  position?: string;
  size?: string;
  corner?: string;
  fill?: string;
  panel?: boolean;
  query?: string;
}

interface OgTitle {
  error?: string;
  count?: number;
  cls?: string;
  title?: string;
  host?: string;
  hostPos?: string;
  width?: number;
  posterWidth?: number;
  height?: number;
  posterHeight?: number;
  position?: string;
  hidden?: string;
  canHover?: boolean;
  iconWidth?: number;
  shown?: string;
  shownClass?: boolean | null;
}

interface AppTitle {
  error?: string;
  count?: number;
  cls?: string;
  insideLink?: boolean | null;
  hostPos?: string;
  width?: number;
  imageWidth?: number;
  hidden?: string;
  canHover?: boolean;
  panel?: boolean;
  query?: string;
}

interface SearchPage {
  error?: string;
  rows?: number;
  buttons?: number;
  overlays?: number;
}

interface OgCalendar {
  error?: string;
  count?: number;
  cls?: string;
  host?: string;
  hostPos?: string;
  inRow?: boolean;
  position?: string;
  opacity?: string;
  right?: string;
  bottom?: string;
  title?: string;
  panel?: boolean;
  query?: string;
}

interface OgSchedule {
  error?: string;
  count?: number;
  cls?: string;
  holderCls?: string;
  hasPoster?: boolean;
  overlaySize?: string;
  posterSize?: string;
  position?: string;
  opacity?: string;
  title?: string;
  panel?: boolean;
  query?: string;
}

interface OgEpisode {
  error?: string;
  count?: number;
  title?: string;
  insidePoster?: boolean | null;
  panel?: boolean;
  query?: string;
}

const match = /<div id="e2e-out">([\s\S]*?)<\/div>/.exec(dump);
const failures = [];

if (!match || !match[1].trim()) {
  failures.push('страница не дошла до проверки (нет e2e-out) — смотри dump ниже');
  console.log(dump.slice(-2000));
} else if (JSON.parse(match[1]).error) {
  failures.push('ошибка в сценарии (' + (JSON.parse(match[1]).step || '?') + '): ' + JSON.parse(match[1]).error);
} else {
  const result = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));

  const check = (ok: boolean, message: string): void => {
    if (!ok) failures.push(message);
  };

  check(result.jackett.hasIcon, 'кнопка без play-иконки');
  check(result.jackett.query === 'Mobland S02E08', 'запрос: ' + result.jackett.query);
  check(result.jackett.status === 'Done', 'статус Jackett: ' + result.jackett.status);
  check(result.jackett.rows.length === 3, 'строк: ' + result.jackett.rows.length);
  check(result.jackett.rows[0] && result.jackett.rows[0].includes('kinozal'), 'первая строка — kinozal');
  check(result.jackett.rows[0] && result.jackett.rows[0].includes('99'), 'сиды первой строки');
  check(result.jackett.rows[1] && result.jackett.rows[1].includes('rutracker'), 'вторая строка — rutracker');
  check(result.jackett.rows[2] && result.jackett.rows[2].includes('nnmclub'), 'третья строка — nnmclub');
  check(result.jackett.magnet === 'magnet:?xt=urn:btih:aaa', 'magnet: ' + result.jackett.magnet);
  check(
    result.jackett.iconsFixed,
    'иконки строки сжимаются от длинного названия: ' +
      JSON.stringify(result.jackett.actionsBox)
  );
  check(result.jackett.rowFits, 'длинное название вылезает за строку');
  check(result.sources.visible, 'строка источников не показана');
  check(result.sources.label === 'Sources', 'подпись фильтра: ' + result.sources.label);
  check(
    result.sources.chips.length === 4,
    'чипов источников (Все + 3): ' + result.sources.chips.join(', ')
  );
  check(
    result.sources.chips.some((chip: string) => chip.includes('rutracker')),
    'в чипах нет rutracker: ' + result.sources.chips.join(', ')
  );
  check(
    result.sources.filtered.length === 1 && result.sources.filtered[0].includes('rutracker'),
    'фильтр по источнику: ' + JSON.stringify(result.sources.filtered)
  );
  check(
    result.sources.active.length === 1 && result.sources.active[0].includes('rutracker'),
    'активный чип: ' + result.sources.active.join(', ')
  );
  check(result.sources.restored === 3, 'сброс фильтра, строк: ' + result.sources.restored);
  check(
    result.jackett.urls.some((url: string) => url.includes('/indexers/kinozal/results/torznab/api')),
    'поиск идёт по индексаторам: ' + result.jackett.urls.join(', ')
  );
  check(
    !result.jackett.urls.some((url: string) => url.includes('/indexers/all/')),
    'агрегатор all не используется: ' + result.jackett.urls.join(', ')
  );
  check(
    result.copy.value === result.copy.expected,
    'копирование: «' + result.copy.value + '» вместо «' + result.copy.expected + '»'
  );
  check(
    result.copy.toast === 'Search query copied',
    'копирование: toast — ' + result.copy.toast
  );
  check(result.copy.icon, 'кнопка копирования без иконки');
  check(
    result.copy.width === 40 && result.copy.height === 40,
    'кнопка копирования: ' + result.copy.width + '×' + result.copy.height
  );
  check(result.modal.position === 'fixed', 'окно не поверх страницы: position ' + result.modal.position);
  check(
    result.modal.x === 0 &&
      result.modal.y === 0 &&
      result.modal.width === result.modal.viewportWidth &&
      result.modal.height === result.modal.viewportHeight,
    'окно не покрывает экран: ' +
      result.modal.width +
      '×' +
      result.modal.height +
      ' при ' +
      result.modal.viewportWidth +
      '×' +
      result.modal.viewportHeight +
      ' в точке ' +
      result.modal.x +
      ',' +
      result.modal.y
  );
  check(result.button.count === 3, 'кнопок на карточках: ' + result.button.count);
  check(result.search.palette === 1, 'фикстура палитры поиска не найдена');
  check(result.search.results === 1, 'фикстура выдачи страницы поиска не найдена');
  check(result.search.drawer === 1, 'фикстура панели поиска не найдена');
  check(result.search.dialog === 1, 'фикстура диалога поиска не найдена');
  check(result.search.header === 1, 'фикстура поиска в шапке не найдена');
  check(
    result.search.buttons === 0,
    'кнопка попала в поиск: ' + result.search.buttons
  );
  check(result.dots.length > 400, 'точек статуса: ' + result.dots.length);
  const badDot = result.dots.find(
    (dot: { name: string; state: string; width: number; height: number }) =>
      dot.width !== 8 || dot.height !== 8
  );
  check(
    !badDot,
    badDot ? 'точка статуса не отрисована: ' + badDot.width + '×' + badDot.height + ' у ' + badDot.name : ''
  );
  check(result.button.radius === '14px', 'радиус кнопки на шаг больше карточки: ' + result.button.radius);
  check(result.button.iconWidth === 16, 'ширина иконки: ' + result.button.iconWidth);
  check(result.searchButton.tab === 'jackett', 'кнопка поиска не вернула на Jackett: ' + result.searchButton.tab);
  check(
    result.searchButton.barAfterSites === 'Mobland S02E08',
    'после Sites запрос Jackett не полный: ' + result.searchButton.barAfterSites
  );
  check(result.searchButton.rows === 3, 'кнопка поиска не выдала строк: ' + result.searchButton.rows);
  for (const key of ['search', 'opts', 'copy']) {
    const icon = result.searchButton.icons[key];
    check(icon.width === 40 && icon.height === 40, key + ': кнопка ' + icon.width + '×' + icon.height);
    check(
      Math.abs(icon.dx) <= 1 && Math.abs(icon.dy) <= 1,
      key + ': иконка смещена на ' + icon.dx + '×' + icon.dy + 'px'
    );
    check(icon.glyph === 16, key + ': глиф ' );
  }
  check(
    result.searchButton.icons.gear.width >= 30 && result.searchButton.icons.gear.height >= 30,
    'шестерёнка: ' + result.searchButton.icons.gear.width + '×' + result.searchButton.icons.gear.height
  );
  check(
    Math.abs(result.searchButton.heightAfter - result.searchButton.heightBefore) <= 1,
    'окно меняет высоту при поиске: ' +
      result.searchButton.heightBefore +
      ' → ' +
      result.searchButton.heightAfter
  );
  // язык уже переключён на русский — статус приходит переведённым
  check(/^(Done|Готово)$/.test(result.searchButton.status),
    'статус после кнопки: ' + result.searchButton.status);
  check(
    result.sites.count === result.sites.total + ' sites',
    'счётчик сайтов: ' + result.sites.count + ' при ' + result.sites.total + ' плитках'
  );
  check(result.sites.defaultLang === 'EN', 'язык сайтов по локали: ' + result.sites.defaultLang);
  check(result.sites.title === 'Sites', 'заголовок экрана Sites: ' + result.sites.title);
  check(result.settings.title === 'Settings', 'заголовок экрана Settings: ' + result.settings.title);
  check(result.sites.total > 400, 'плиток сайтов: ' + result.sites.total);
  check(
    result.sites.filterBar.height <= 34 &&
      result.sites.filterBar.selects === 3 &&
      result.sites.filterBar.segmented,
    'панель фильтров не компактная: ' + JSON.stringify(result.sites.filterBar)
  );
  // меню чипа — поповер, а не продолжение поля: отдельная карточка с зазором
  // и скруглением со всех сторон, без акцентной рамки поля-селекта
  const popover = result.sites.filterBar.popover;
  check(
    popover &&
      popover.variant &&
      popover.gap >= 6 &&
      popover.topRadius === popover.bottomRadius &&
      !popover.accentBorder,
    'меню фильтра не поповером: ' + JSON.stringify(popover)
  );
  check(result.sites.searchHidden, 'на Sites осталась кнопка поиска');
  check(
    /Dune/.test(result.sites.liveHref),
    'ссылка сайта не идёт за полем: ' + result.sites.liveHref
  );
  check(
    result.sites.goSearch > 0 &&
      result.sites.goHome > 0 &&
      result.sites.goSearch + result.sites.goHome === result.sites.total,
    'бейджи «поиск/главная»: ' + result.sites.goSearch + ' + ' + result.sites.goHome
  );
  check(
    result.go.home.all && result.go.home.shown > 0,
    'фильтр «только главная»: ' + result.go.home.shown
  );
  check(
    result.go.search.all && result.go.search.shown > 0,
    'фильтр «с поиском»: ' + result.go.search.shown
  );
  check(result.sites.auto.busy, 'автопоиск: лоадер не появился');
  check(
    result.sites.auto.rows >= 1 && result.sites.auto.names.includes('Yandex'),
    'автопоиск: найденное не показано — ' + JSON.stringify(result.sites.auto.names)
  );
  check(
    /^\d+ sites?$/.test(result.sites.auto.count),
    'автопоиск: счётчик найденного — ' + result.sites.auto.count
  );
  check(
    /\d+ of \d+ checked/.test(result.sites.auto.status),
    'автопоиск: статус прогона — ' + result.sites.auto.status
  );
  check(
    /no clear answer/.test(result.sites.auto.note),
    'автопоиск: нет пометки о причинах — ' + result.sites.auto.note
  );
  check(
    /Mobland/.test(result.sites.first) && !/S02E08/.test(result.sites.first),
    'в ссылке сайта только название: ' + result.sites.first
  );
  check(
    result.restored.tab === 'sites',
    'вкладка названия не восстановилась: ' + result.restored.tab
  );
  check(
    result.filesMemory === 'files',
    'вкладка «Файлы» не запоминается: ' + result.filesMemory
  );
  check(
    result.favorites.stored === '["Yandex"]' &&
      result.favorites.inBox &&
      !result.favorites.inRest &&
      result.favorites.first === 'Yandex' &&
      result.favorites.pressed === 'true' &&
      result.favorites.heart,
    'избранный сайт не встал первым: ' + JSON.stringify(result.favorites)
  );
  check(
    result.favorites.removed === '[]' &&
      result.favorites.afterRemove === 0 &&
      result.favorites.restored,
    'сайт не вернулся из избранного: ' + JSON.stringify(result.favorites)
  );
  check(
    result.restored.scopeSeason === 'true' &&
      result.restored.scopeTitle === 'false' &&
      result.restored.normalize === 'true' &&
      result.restored.order === 'size',
    'настройки поиска не восстановились: ' +
      [result.restored.order, result.restored.scopeSeason, result.restored.scopeTitle,
        result.restored.normalize].join(' / ')
  );
  check(
    result.restored.bar.toLowerCase() === 'mobland',
    'в ссылке Sites поле с полным запросом: ' + result.restored.bar
  );
  check(
    result.restored.filters[1] === 'Anime' &&
      result.restored.filters[2] === 'Online' &&
      result.restored.filters[3] === 'Home only',
    'фильтры названия не восстановились: ' + result.restored.filters.join(' / ')
  );
  check(
    result.restored.count === result.restored.filteredCount && result.restored.filteredCount > 0,
    'список после переоткрытия: ' + result.restored.count + ' при ' + result.restored.filteredCount
  );
  check(
    /"show:mobland":\{"tab":"sites".*?"go":"home"/.test(result.restored.stored),
    'вид названия не записан в localStorage: ' + result.restored.stored.slice(0, 120)
  );
  check(
    /"options":\{"order":"size","scope":"season","normalize":true,"absolute":false,"year":false\}/.test(
      result.restored.stored
    ),
    'настройки поиска не записаны в localStorage: ' + result.restored.stored.slice(0, 200)
  );
  check(
    result.restored.year === 'false',
    'настройка года не восстановилась: ' + result.restored.year
  );
  check(result.siteOpen.tabs === 1, 'клик по сайту открыл вкладок: ' + result.siteOpen.tabs);
  check(!result.siteOpen.frame, 'рамка iframe осталась в окне');
  check(result.settings.traktKeyGone, 'в настройках осталось поле ключа Trakt');
  check(result.settings.tmdbKeyType === 'password', 'поле ключа TMDB не password');
  check(
    result.settings.libraryCaption === 'Local folder',
    'настройки: нет блока локальной папки — ' + result.settings.libraryCaption
  );
  check(
    result.settings.settingsTabs.join('|') === 'Sources|Playback|Scrobble|Local files|General',
    'настройки: вкладки — ' + result.settings.settingsTabs.join('|')
  );
  check(
    result.settings.settingsPane === 'sources',
    'настройки: открыта вкладка источников — ' + result.settings.settingsPane
  );
  check(
    result.settings.blockHeight === result.tabs.blockHeight,
    'окно меняет высоту при входе в настройки: ' +
      result.settings.blockHeight +
      ' против ' +
      result.tabs.blockHeight
  );
  check(
    result.settings.settingsHeights.every((height: number) => height === result.tabs.blockHeight),
    'высота окна в настройках: ' + result.settings.settingsHeights.join(' / ')
  );
  check(
    new Set(result.settings.settingsHeights).size === 1,
    'настройки: высота окна не меняется при переключении вкладок — ' +
      result.settings.settingsHeights.join('|')
  );
  check(
    result.settings.libraryButtons.join('|') === 'Choose folder|Rescan|Forget',
    'настройки: кнопки папки — ' + result.settings.libraryButtons.join('|')
  );
  check(result.settings.savedTmdb === '', 'ключ TMDB не сохранился');
  check(result.settings.savedTrakt === null, 'скрипт всё ещё пишет ключ Trakt в localStorage');
  check(result.brand.logo, 'логотип бренда не загрузился в шапке окна');
  check(result.brand.wordmark, 'в рейке не показана надпись логотипа');
  check(result.brand.href === 'https://mooncellar.space', 'логотип ведёт не на сайт: ' + result.brand.href);
  check(result.brand.target === '_blank', 'логотип открывается не в новой вкладке');
  check(result.brand.logoAboveTabs, 'логотип не вверху рейки');
  check(
    result.tabs.order.join(',') === 'jackett,torrserver,files,sites',
    'порядок вкладок: ' + result.tabs.order.join(',')
  );
  check(
    result.tabs.widths.every((width: number) => width === result.tabs.widths[0]),
    'вкладки разной ширины: ' + result.tabs.widths.join(',')
  );
  check(
    result.tabs.gearWidth === result.tabs.widths[0],
    'кнопка настроек не по ширине рейки: ' + result.tabs.gearWidth
  );
  check(
    result.files.tab === 'files' && /No folder|Папка ещё не выбрана/.test(result.files.text),
    'вкладка «Файлы» без папки: ' + result.files.text.slice(0, 90)
  );
  check(
    result.sites.blockWidth === result.tabs.blockWidth &&
      result.files.blockWidth === result.tabs.blockWidth,
    'ширина окна меняется: ' +
      [result.tabs.blockWidth, result.sites.blockWidth, result.files.blockWidth].join(',')
  );
  check(result.alias.role === 'switch', 'переключатель Absolute не в роли switch');
  check(result.alias.checkedBefore === 'false', 'Absolute по умолчанию включён');
  check(result.alias.openState && result.alias.ariaExpanded === 'false',
    'дропдаун не закрывается после выбора');
  check(result.alias.checkedAfter === 'true' && result.alias.checkedReset === 'false',
    'тугл Absolute не переключается');
  check(result.brand.accent === 'rgb(105, 81, 238)', 'акцент не из палитры: ' + result.brand.accent);
  check(
    result.alias.options.join('|') === 'Mobland|Mobland Original|Mobland City|Mobland Town',
    'альтернативные названия: ' + result.alias.options.join('|')
  );
  check(result.alias.unique, 'в списке названий повторы: ' + result.alias.options.join('|'));
  check(!result.alias.hidden, 'тугл абсолютной нумерации скрыт у эпизода');
  check(result.alias.afterSelect === 'Mobland Town S02E08', 'выбор названия — ' + result.alias.afterSelect);
  check(result.alias.afterAbsolute === 'Mobland Town 18', 'абсолютный номер — ' + result.alias.afterAbsolute);
  check(
    /"show:mobland":"Mobland"/.test(result.alias.afterSettings),
    'запрос с серией запомнился названием: ' + result.alias.afterSettings
  );
  check(result.opts.open && result.opts.expanded === 'true', 'настройки поиска не открылись');
  check(result.scopes.season === 'Mobland S02', 'без номера серии — ' + result.scopes.season);
  check(result.scopes.title === 'Mobland', 'только название — ' + result.scopes.title);
  check(result.scopes.mutual === 'false', 'режимы «без серии» и «только название» не исключают друг друга');
  check(result.scopes.full === 'Mobland S02E08', 'возврат к полному запросу — ' + result.scopes.full);
  check(
    result.scopes.yearBefore === 'false' &&
      result.scopes.withYear === 'Mobland 2025 S02E08' &&
      result.scopes.seasonWithYear === 'Mobland 2025 S02' &&
      result.scopes.titleWithYear === 'Mobland 2025' &&
      result.scopes.yearReset === 'Mobland S02E08',
    'год в настройках поиска сериала — ' + JSON.stringify(result.scopes)
  );
  check(
    result.movieYear &&
      result.movieYear.before === 'The Matrix 1999' &&
      result.movieYear.checkedBefore === 'true' &&
      result.movieYear.afterOff === 'The Matrix' &&
      result.movieYear.checkedAfter === 'false' &&
      result.movieYear.afterOn === 'The Matrix 1999',
    'год в настройках поиска фильма — ' + JSON.stringify(result.movieYear)
  );
  check(
    result.scopes.normalized === 'mobland town S02E08',
    'нормализация названия — ' + result.scopes.normalized
  );
  check(
    result.scopes.restored === 'Mobland Town S02E08',
    'отмена нормализации — ' + result.scopes.restored
  );
  check(/nnmclub/.test(result.order.bySize), 'порядок по размеру — ' + result.order.bySize.slice(0, 60));
  check(/kinozal/.test(result.order.bySeeds), 'порядок по сидам — ' + result.order.bySeeds.slice(0, 60));

  check(
    /^http:\/\/127\.0\.0\.1:/.test(result.settings.base),
    'настройки: адрес из localStorage — ' + result.settings.base
  );
  check(result.settings.key === 'TESTKEY', 'настройки: ключ из localStorage — ' + result.settings.key);
  check(result.settings.keyType === 'password', 'настройки: ключ скрыт полем password');
  check(result.settings.savedKey === 'NEWKEY2', 'настройки: ключ не сохранился — ' + result.settings.savedKey);
  check(result.settings.savedBase === result.settings.base, 'настройки: адрес перезаписан');
  check(result.settings.langSelect === 'en', 'настройки: язык по умолчанию — ' + result.settings.langSelect);
  check(/Jackett address/.test(result.settings.enUi), 'до переключения форма не на английском');
  check(!/Адрес Jackett/.test(result.settings.enUi), 'до переключения форма уже на русском');
  check(result.settings.lang === 'ru', 'язык не сохранился — ' + result.settings.lang);
  check(
    result.settings.torrserver === 'http://127.0.0.1:8090',
    'настройки: адрес TorrServer по умолчанию — ' + result.settings.torrserver
  );
  check(result.settings.player === 'mpv', 'настройки: плеер по умолчанию — ' + result.settings.player);
  check(
    result.settings.defaultTab === 'auto',
    'настройки: вкладка по умолчанию — ' + result.settings.defaultTab
  );
  check(
    result.settings.savedDefaultTab === 'sites',
    'настройки: вкладка по умолчанию не сохранилась — ' + result.settings.savedDefaultTab
  );
  check(
    result.settings.savedTorrserver === 'http://torr:9000',
    'настройки: адрес TorrServer не сохранился — ' + result.settings.savedTorrserver
  );
  check(
    result.settings.savedPlayer === 'vlc',
    'настройки: плеер не сохранился — ' + result.settings.savedPlayer
  );
  check(result.settings.toast === 'Настройки сохранены', 'настройки: toast — ' + result.settings.toast);
  check(/[А-Яа-яЁё]/.test(result.settings.ruUi), 'русский интерфейс: ' + result.settings.ruUi);
  check(
    result.settings.backToSites === result.sites.total,
    'настройки: не вернулись на вкладку — ' + result.settings.backToSites
  );
  check(result.settings.tabsVertical, 'вкладки и настройки не стоят в рейке столбцом');
  check(result.settings.scrobbleHidden, 'индикатор скробблинга виден без сеанса');
  check(
    result.settings.scrobbleHint.length > 0,
    'у индикатора скробблинга нет подсказки'
  );
  check(
    result.settings.scrobbleAfterTabs,
    'индикатор скробблинга стоит не сразу под навигацией'
  );
  check(
    result.settings.scrobbleTrack,
    'у индикатора скробблинга нет полосы прогресса'
  );

  check(result.torrents.tab === 'torrserver', 'вкладка TorrServer не открылась: ' + result.torrents.tab);
  check(result.torrents.rows === 1, 'торрентов в списке: ' + result.torrents.rows);
  check(
    result.torrents.bar === 'Mobland S02E08',
    'в поле TorrServer не полный запрос: ' + result.torrents.bar
  );
  check(result.torrents.chrome.copy, 'в TorrServer нет кнопки копирования');
  check(result.torrents.chrome.opts, 'в TorrServer нет кнопки настроек поиска');
  check(
    // панель открыта до переключения языка — подписи в ней английские
    result.torrents.optsShown.join('|') ===
      'Title|Absolute|No episode number|Title only|Include year|Order|normalize',
    'на TorrServer неполный набор настроек: ' + result.torrents.optsShown.join('|')
  );
  check(
    result.torrents.aliasOptions.length > 1,
    'на TorrServer в настройках одно название: ' + JSON.stringify(result.torrents.aliasOptions)
  );
  check(
    new Set(result.torrents.aliasOptions).size === result.torrents.aliasOptions.length,
    'на TorrServer в списке названий повторы: ' + JSON.stringify(result.torrents.aliasOptions)
  );
  check(
    result.torrents.aliasPicked &&
      result.torrents.aliasApplied === result.torrents.aliasPicked + ' S02E08' &&
      result.torrents.aliasRows === 0,
    'выбор названия на TorrServer не применился: ' +
      JSON.stringify({
        picked: result.torrents.aliasPicked,
        q: result.torrents.aliasApplied,
        rows: result.torrents.aliasRows
      })
  );
  check(result.torrents.aliasBack === 1, 'список не вернулся после смены названия: ' + result.torrents.aliasBack);
  check(
    result.torrents.sortedFirst === 'Dune 2021',
    'порядок не отсортировал TorrServer: ' + result.torrents.sortedFirst
  );
  check(
    result.torrents.found.rows === 1 && result.torrents.found.title === 'Dune 2021',
    'поиск по названию не отфильтровал: ' + JSON.stringify(result.torrents.found)
  );
  check(
    /"show:mobland":"Mobland"/.test(result.torrents.alias),
    'название не запомнилось: ' + result.torrents.alias
  );
  check(
    result.torrents.title === 'Mobland S02 1080p',
    'название торрента: ' + result.torrents.title
  );
  check(/100\.0%/.test(result.torrents.meta), 'прогресс торрента: ' + result.torrents.meta);
  check(/файлов: 3/.test(result.torrents.meta), 'число файлов в мете: ' + result.torrents.meta);
  check(
    /в кэше 954 MB/.test(result.torrents.meta) &&
      /↓ 3\.0 MB\/s/.test(result.torrents.meta) &&
      /↑ 64\.0 KB\/s/.test(result.torrents.meta) &&
      /пиры 7\/42/.test(result.torrents.meta) &&
      /сиды 5/.test(result.torrents.meta),
    'кэш, скорости и пиры в мете: ' + result.torrents.meta
  );
  check(
    /55\.0%/.test(result.torrents.refreshedMeta) &&
      /↓ 7\.0 MB\/s/.test(result.torrents.refreshedMeta) &&
      /пиры 11\/77/.test(result.torrents.refreshedMeta) &&
      /сиды 9/.test(result.torrents.refreshedMeta),
    'статус не обновился без перезахода во вкладку: ' + result.torrents.refreshedMeta
  );
  check(
    result.torrents.removeAsk === 'Удалить?',
    'удаление: первый клик не просит подтверждение — ' + result.torrents.removeAsk
  );
  check(
    result.torrents.removeSent &&
      result.torrents.removeSent.payload.action === 'rem' &&
      result.torrents.removeSent.payload.hash === 'aaa111',
    'удаление не ушло на сервер: ' + JSON.stringify(result.torrents.removeSent)
  );
  check(
    result.torrents.removeToast === 'Удалено из TorrServer',
    'удаление: toast — ' + result.torrents.removeToast
  );
  check(
    result.torrents.removeRows === 0 && result.torrents.removeEmpty,
    'удалённый торрент остался в списке: строк ' + result.torrents.removeRows
  );
  check(result.torrents.count === '1 торрент', 'счётчик торрентов: ' + result.torrents.count);
  check(result.torrents.status === 'Готово', 'статус TorrServer: ' + result.torrents.status);
  check(result.torrents.files === 3, 'файлов в выборе: ' + result.torrents.files);
  check(
    result.torrents.fileLabels.every((label: string) => !label.includes('/') && !label.includes('\\')) &&
      /^Mobland\.S02E08\.1080p\.mkv/.test(result.torrents.fileLabels[0] || ''),
    'в списке файлов только имена: ' + JSON.stringify(result.torrents.fileLabels)
  );
  // Play открывает /stream с названием из строки поиска и сезоном/серией из
  // карточки — теми же, что уходят в скроббл. Подпись едет дважды: в пути
  // (playerUrl кодирует сегмент, launchUrl — адрес целиком) и отдельным
  // параметром title, иначе плеер показал бы заголовком `?link=…&index=…`
  const expectedPlayPrefix =
    'wna://open?player=vlc&target=' +
    encodeURIComponent(
      'http://torr:9000/stream/' +
        encodeURIComponent('Mobland S02E08') +
        '?link=aaa111&index=2&play=1'
    ) +
    '&title=' +
    encodeURIComponent('Mobland S02E08') +
    '&session=';
  check(
    typeof result.torrents.played === 'string' &&
      result.torrents.played.startsWith(expectedPlayPrefix) &&
      /^[A-Za-z0-9_-]+$/.test(result.torrents.played.slice(expectedPlayPrefix.length)),
    'Play открыл: ' + result.torrents.played
  );
  check(
    result.torrents.playDisabled,
    'Play не выключился, пока торрент работает'
  );
  check(
    result.torrents.copied === 'http://torr:9000/play/aaa111/2',
    'скопирована ссылка: ' + result.torrents.copied
  );
  check(
    !result.torrents.progressHidden &&
      result.torrents.progressBar === '100%' &&
      /Скачано 1\.6 GB из 1\.6 GB \(100%\)/.test(result.torrents.progress),
    'прогресс скачивания: ' + JSON.stringify({
      text: result.torrents.progress,
      bar: result.torrents.progressBar,
      hidden: result.torrents.progressHidden
    })
  );
  check(
    result.torrents.saved[0] &&
      result.torrents.saved[0].url === 'http://torr:9000/play/aaa111/2' &&
      result.torrents.saved[0].name === 'Mobland.S02E09.1080p.mkv',
    'скачивание по умолчанию: ' + JSON.stringify(result.torrents.saved)
  );
  check(
    result.torrents.savedAfter &&
      result.torrents.savedAfter.url === 'http://torr:9000/play/aaa111/1' &&
      result.torrents.savedAfter.name === 'Mobland.S02E08.1080p.mkv',
    'выбор файла не сменил скачивание: ' + JSON.stringify(result.torrents.savedAfter)
  );
  check(
    result.torrents.fileRestored === '1',
    'выбранный файл не запомнился: ' + result.torrents.fileRestored
  );
  check(
    result.fallback.tab === 'sites',
    'название без сохранённой вкладки открылось не на «Сайтах»: ' + result.fallback.tab
  );
  check(
    result.traktApiCalls === 0,
    'скрипт не должен ходить в Trakt API за названиями: ' + result.traktApiCalls
  );
  check(
    result.add.sent &&
      result.add.sent.payload.action === 'add' &&
      result.add.sent.payload.link === 'magnet:?xt=urn:btih:aaa' &&
      result.add.sent.payload.title === 'Mobland S02E08 1080p WEB-DL' &&
      result.add.sent.payload.save_to_db === true,
    'в TorrServer ушло: ' + JSON.stringify(result.add.sent && result.add.sent.payload)
  );
  check(
    result.add.toast === 'Добавлено в TorrServer',
    'тост добавления: ' + result.add.toast
  );
  check(result.pageButton.count === 1, 'кнопка на странице тайтла: ' + result.pageButton.count);
  check(result.pageButton.fixed === 'fixed', 'кнопка на странице тайтла не плавающая: ' + result.pageButton.fixed);
  check(
    /The Matrix 1999/.test(result.pageButton.title) &&
      result.pageButton.key === '/movies/the-matrix-1999|The Matrix 1999',
    'кнопка на странице тайтла: ' + JSON.stringify(result.pageButton)
  );
}


// --- OG Redux (og.trakt.tv): кнопка в полосе quick-icons и полоса на странице
const checkOg = (ok: boolean, message: string): void => {
  if (!ok) failures.push(message);
};

const ogCards = readOut<OgCards>(ogCardsDump, 'og-out');
if (!ogCards) {
  failures.push('OG-карточки: страница не дошла до проверки (нет og-out)');
  console.log(ogCardsDump.slice(-1500));
} else if (ogCards.error) {
  failures.push('OG-карточки: ошибка в сценарии: ' + ogCards.error);
} else {
  checkOg(ogCards.total === 3, 'OG: кнопок ' + ogCards.total + ' вместо 3 (по одной на карточку)');
  checkOg(ogCards.quick === 3, 'OG: плашек на постере ' + ogCards.quick);
  checkOg(
    ogCards.inPoster === true,
    'OG: кнопка не в обёртке постера (.poster-wrapper/.fanart) — ' + JSON.stringify(ogCards.parents)
  );
  checkOg(ogCards.inRow === 0, 'OG: кнопка попала в полосу quick-icons');
  checkOg(ogCards.position === 'absolute', 'OG: кнопка не поверх постера — position ' + ogCards.position);
  checkOg(ogCards.corner === '4px', 'OG: скруглённый угол ' + ogCards.corner);
  checkOg(ogCards.fill === 'rgb(255, 255, 255)', 'OG: play-глиф не светлый — ' + ogCards.fill);
  checkOg(
    JSON.stringify(ogCards.perCard) === '[1,1,1]',
    'OG: на карточку по одной кнопке — ' + JSON.stringify(ogCards.perCard)
  );
  checkOg(
    JSON.stringify(ogCards.titles) ===
      JSON.stringify([
        'Search: Rise of the Empire 2026',
        'Search: Mobland S02E08',
        // карточка сезона: номер серии брать неоткуда, только сезон
        'Search: Rings Of Power S01'
      ]),
    'OG: подписи кнопок — ' + JSON.stringify(ogCards.titles)
  );
  checkOg(ogCards.panel === true, 'OG: клик по кнопке не открыл окно');
  checkOg(
    (ogCards.query || '').startsWith('Rise of the Empire'),
    'OG: запрос в окне — ' + ogCards.query
  );
}

const ogTitle = readOut<OgTitle>(ogTitleDump, 'og-out');
if (!ogTitle) {
  failures.push('OG-страница тайтла: страница не дошла до проверки (нет og-out)');
  console.log(ogTitleDump.slice(-1500));
} else if (ogTitle.error) {
  failures.push('OG-страница тайтла: ошибка в сценарии: ' + ogTitle.error);
} else {
  checkOg(ogTitle.count === 1, 'OG-страница тайтла: кнопок ' + ogTitle.count + ' вместо одной');
  checkOg(/tj-poster-overlay/.test(ogTitle.cls || ''), 'OG-страница тайтла: класс — ' + ogTitle.cls);
  checkOg(ogTitle.title === 'Watch Now', 'OG-страница тайтла: подпись — ' + ogTitle.title);
  checkOg(ogTitle.host === 'summary-poster', 'OG-страница тайтла: кнопка не на постере — ' + ogTitle.host);
  checkOg(
    ogTitle.hostPos === 'relative',
    'OG-страница тайтла: постер не стал relative — ' + ogTitle.hostPos
  );
  checkOg(ogTitle.position === 'absolute', 'OG-страница тайтла: position — ' + ogTitle.position);
  checkOg(
    Math.abs((ogTitle.width || 0) - (ogTitle.posterWidth || 0)) <= 2 &&
      Math.abs((ogTitle.height || 0) - (ogTitle.posterHeight || 0)) <= 2,
    'OG-страница тайтла: оверлей ' + ogTitle.width + '×' + ogTitle.height +
      ', постер ' + ogTitle.posterWidth + '×' + ogTitle.posterHeight
  );
  checkOg(
    ogTitle.hidden === (ogTitle.canHover ? '0' : '1'),
    'OG-страница тайтла: оверлей без наведения — opacity ' + ogTitle.hidden +
      ', hover: ' + ogTitle.canHover
  );
  checkOg(ogTitle.shown === '1', 'OG-страница тайтла: при наведении opacity — ' + ogTitle.shown);
  checkOg(ogTitle.shownClass === true, 'OG-страница тайтла: нет класса is-shown');
  checkOg((ogTitle.iconWidth || 0) >= 24, 'OG-страница тайтла: play-глиф мелкий — ' + ogTitle.iconWidth);
}

const ogEpisode = readOut<OgEpisode>(ogEpisodeDump, 'og-out');
if (!ogEpisode) {
  failures.push('OG-эпизод: страница не дошла до проверки (нет og-out)');
  console.log(ogEpisodeDump.slice(-1500));
} else if (ogEpisode.error) {
  failures.push('OG-эпизод: ошибка в сценарии: ' + ogEpisode.error);
} else {
  checkOg(ogEpisode.count === 1, 'OG-эпизод: кнопок ' + ogEpisode.count + ' вместо одной');
  checkOg(ogEpisode.title === 'Watch Now', 'OG-эпизод: подпись — ' + ogEpisode.title);
  checkOg(ogEpisode.insidePoster === true, 'OG-эпизод: оверлей не на постере');
  checkOg(ogEpisode.panel === true, 'OG-эпизод: клик не открыл окно');
  checkOg(
    (ogEpisode.query || '').includes('Abbott Elementary S01E01'),
    'OG-эпизод: запрос — ' + ogEpisode.query
  );
}

const ogCalendar = readOut<OgCalendar>(ogCalendarDump, 'og-out');
if (!ogCalendar) {
  failures.push('OG-календарь: страница не дошла до проверки (нет og-out)');
  console.log(ogCalendarDump.slice(-1500));
} else if (ogCalendar.error) {
  failures.push('OG-календарь: ошибка в сценарии: ' + ogCalendar.error);
} else {
  checkOg(ogCalendar.count === 1, 'OG-календарь: кнопок ' + ogCalendar.count + ' вместо одной');
  checkOg(/tj-poster-btn/.test(ogCalendar.cls || ''), 'OG-календарь: класс — ' + ogCalendar.cls);
  checkOg(ogCalendar.host === 'fanart poster worded', 'OG-календарь: кнопка не на постере — ' + ogCalendar.host);
  checkOg(
    ogCalendar.hostPos === 'relative',
    'OG-календарь: постер не стал relative — ' + ogCalendar.hostPos
  );
  checkOg(ogCalendar.inRow === false, 'OG-календарь: кнопка попала в полосу quick-icons');
  checkOg(
    ogCalendar.position === 'absolute',
    'OG-календарь: кнопка не поверх постера — position ' + ogCalendar.position
  );
  checkOg(ogCalendar.right === '0px', 'OG-календарь: отступ справа — ' + ogCalendar.right);
  checkOg(ogCalendar.bottom === '0px', 'OG-календарь: отступ снизу — ' + ogCalendar.bottom);
  checkOg(ogCalendar.opacity === '0.88', 'OG-календарь: плашка не видна без наведения — ' + ogCalendar.opacity);
  checkOg(
    (ogCalendar.title || '').includes('Trinity'),
    'OG-календарь: подпись — ' + ogCalendar.title
  );
  checkOg(ogCalendar.panel === true, 'OG-календарь: клик не открыл окно');
  checkOg(
    (ogCalendar.query || '').includes('Trinity S01E01'),
    'OG-календарь: запрос — ' + ogCalendar.query
  );
}

const ogSchedule = readOut<OgSchedule>(ogScheduleDump, 'og-out');
if (!ogSchedule) {
  failures.push('OG-расписание: страница не дошла до проверки (нет og-out)');
  console.log(ogScheduleDump.slice(-1500));
} else if (ogSchedule.error) {
  failures.push('OG-расписание: ошибка в сценарии: ' + ogSchedule.error);
} else {
  checkOg(ogSchedule.count === 1, 'OG-расписание: кнопок ' + ogSchedule.count + ' вместо одной');
  checkOg(/tj-card-overlay/.test(ogSchedule.cls || ''), 'OG-расписание: класс — ' + ogSchedule.cls);
  checkOg(
    ogSchedule.holderCls === 'tj-poster-holder',
    'OG-расписание: постер не обёрнут — ' + ogSchedule.holderCls
  );
  checkOg(ogSchedule.hasPoster === true, 'OG-расписание: в обёртке нет постера');
  checkOg(
    ogSchedule.position === 'absolute',
    'OG-расписание: оверлей не поверх постера — position ' + ogSchedule.position
  );
  checkOg(
    ogSchedule.overlaySize === ogSchedule.posterSize,
    'OG-расписание: оверлей ' + ogSchedule.overlaySize + ' против постера ' + ogSchedule.posterSize
  );
  checkOg(
    ogSchedule.opacity === '0',
    'OG-расписание: оверлей виден без наведения — opacity ' + ogSchedule.opacity
  );
  checkOg(
    (ogSchedule.title || '').includes('Bad Monkey S02E02'),
    'OG-расписание: подпись — ' + ogSchedule.title
  );
  checkOg(ogSchedule.panel === true, 'OG-расписание: клик не открыл окно');
  checkOg(
    (ogSchedule.query || '').includes('Bad Monkey S02E02'),
    'OG-расписание: запрос — ' + ogSchedule.query
  );
}

const appTitle = readOut<AppTitle>(appTitleDump, 'app-out');
if (!appTitle) {
  failures.push('app-страница тайтла: страница не дошла до проверки (нет app-out)');
  console.log(appTitleDump.slice(-1500));
} else if (appTitle.error) {
  failures.push('app-страница тайтла: ошибка в сценарии: ' + appTitle.error);
} else {
  checkOg(appTitle.count === 1, 'app-страница тайтла: кнопок ' + appTitle.count + ' вместо одной');
  checkOg(
    /tj-poster-overlay/.test(appTitle.cls || ''),
    'app-страница тайтла: класс — ' + appTitle.cls
  );
  checkOg(appTitle.insideLink === false, 'app-страница тайтла: кнопка попала внутрь ссылки');
  checkOg(
    appTitle.hostPos === 'relative',
    'app-страница тайтла: контейнер не стал relative — ' + appTitle.hostPos
  );
  checkOg(
    Math.abs((appTitle.width || 0) - (appTitle.imageWidth || 0)) <= 2,
    'app-страница тайтла: оверлей ' + appTitle.width + ', постер ' + appTitle.imageWidth
  );
  checkOg(
    appTitle.hidden === (appTitle.canHover ? '0' : '1'),
    'app-страница тайтла: оверлей без наведения — opacity ' + appTitle.hidden
  );
  checkOg(appTitle.panel === true, 'app-страница тайтла: клик не открыл окно');
  checkOg(
    (appTitle.query || '').includes('Tulsa King'),
    'app-страница тайтла: запрос — ' + appTitle.query
  );
}

const searchPage = readOut<SearchPage>(searchDump, 'search-out');
if (!searchPage) {
  failures.push('страница поиска: сценарий не дошёл до проверки (нет search-out)');
  console.log(searchDump.slice(-1500));
} else if (searchPage.error) {
  failures.push('страница поиска: ошибка в сценарии: ' + searchPage.error);
} else {
  checkOg(searchPage.rows === 2, 'страница поиска: строк выдачи ' + searchPage.rows + ' вместо двух');
  checkOg(searchPage.buttons === 0, 'страница поиска: кнопок ' + searchPage.buttons + ' вместо нуля');
  checkOg(searchPage.overlays === 0, 'страница поиска: оверлеев ' + searchPage.overlays + ' вместо нуля');
}

if (failures.length) {
  console.error('[e2e] провал:\n - ' + failures.join('\n - '));
  process.exit(1);
}

console.log('[e2e] ok: кнопка, Jackett-поиск, magnet, вкладка сайтов, настройки в localStorage');
