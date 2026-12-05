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
  <div id="e2e-out"></div>
  <script>
    localStorage.setItem('wna-next:base', 'http://' + location.host);
    localStorage.setItem('wna-next:key', 'TESTKEY');
    // каталоги названий: Trakt и TMDB отвечают заглушками, как живые API
    const API = {
      '/shows/mobland/aliases': [{ title: 'Mobland City' }],
      '/shows/mobland/seasons': [
        { number: 1, episode_count: 10 },
        { number: 2, episode_count: 10 }
      ],
      '/shows/mobland': { ids: { trakt: 1, tmdb: 500 }, title: 'Mobland', year: 2025 },
      '/tv/500/alternative_titles': {
        results: [{ title: 'Mobland City' }, { title: 'Mobland Town' }]
      },
      '/tv/500': { original_name: 'Mobland Original' },
      // Trakt лежит (ключ отозван) — названия должны прийти только из TMDB
      '/shows/jujutsu-kaisen': { __status: 403 },
      '/shows/jujutsu-kaisen/aliases': { __status: 403 },
      '/shows/jujutsu-kaisen/seasons': { __status: 403 },
      '/search/tv': { results: [{ id: 777 }] },
      '/tv/777/alternative_titles': { results: [{ title: 'Jujutsu Kaisen RU' }] },
      '/tv/777': { original_name: 'Jujutsu Kaisen JP' }
    };
    const apiReply = (url) => {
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

      // запросы к самим сайтам (проверка доступности) — без сети
      const external =
        !opts.url.includes('/api/v2.0/') &&
        !opts.url.includes('api.trakt.tv') &&
        !opts.url.includes('api.themoviedb.org');

      if (external) {
        setTimeout(() => {
          if (opts.url.includes('yandex')) {
            opts.onload({
              status: 200,
              responseText: '',
              responseHeaders: 'x-frame-options: SAMEORIGIN\\r\\ncontent-type: text/html'
            });
          } else if (opts.url.includes('animefox')) {
            opts.onload({ status: 200, responseText: '', responseHeaders: 'content-type: text/html' });
          }
          else opts.onerror(new Error('blocked'));
        }, 15);
        return;
      }

      const payload = opts.url.includes('api.trakt.tv') || opts.url.includes('api.themoviedb.org')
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
      const jackett = {
        hasIcon: !!buttonIcon,
        query: document.querySelector('.tjx-query').value,
        status: document.querySelector('.tjx-status').textContent,
        rows: [...document.querySelectorAll('.tjx-row')].map((row) => row.textContent),
        magnet: (document.querySelector('.tjx-act') || {}).href || '',
        urls: window.__jackettUrls.slice()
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
      // бренд: иконка слева от вкладок — ссылка на сайт, акцент из палитры
      const brandImg = document.querySelector('.tjx-logo-img');
      const brandLink = document.querySelector('.tjx-logo');
      const brand = {
        logo: !!brandImg && brandImg.naturalWidth > 0,
        href: brandLink ? brandLink.getAttribute('href') : '',
        target: brandLink ? brandLink.target : '',
        leftOfTabs:
          !!brandLink &&
          brandLink.getBoundingClientRect().right <=
            document.querySelector('.tjx-tab-grid').getBoundingClientRect().left,
        accent: getComputedStyle(document.querySelector('.tjx-tab.is-active')).backgroundColor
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

      const alias = {
        options: ddOptions(aliasSelect).map((node) => node.dataset.value),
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

      const sites = {
        ui: document.querySelector('.tjx-block').innerText,
        count: document.querySelector('.tjx-count').textContent,
        first: (document.querySelector('.tjx-site') || {}).title || '',
        total: document.querySelectorAll('.tjx-site').length,
        goSearch: document.querySelectorAll('.tjx-site-go.is-search').length,
        goHome: document.querySelectorAll('.tjx-site-go.is-home').length,
        panelStillThere: !!document.querySelector('.tjx-body'),
        searchHidden: document.querySelector('.tjx-search-btn').classList.contains('tjx-hidden'),
        liveHref: ''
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
      const chipRows = [...document.querySelectorAll('.tjx-chips')];
      const chip = (row, label) =>
        [...row.querySelectorAll('.tjx-chip')].find((node) => node.textContent.trim() === label);

      // новый фильтр «куда ведёт источник»: только главная и только с поиском
      chip(chipRows[3], 'Home only').click();
      await wait(150);
      const goHome = {
        shown: document.querySelectorAll('.tjx-site').length,
        all: [...document.querySelectorAll('.tjx-site')].every(
          (node) => !!node.querySelector('.tjx-site-go.is-home')
        )
      };
      chip(chipRows[3], 'With search').click();
      await wait(150);
      const goSearch = {
        shown: document.querySelectorAll('.tjx-site').length,
        all: [...document.querySelectorAll('.tjx-site')].every(
          (node) => !!node.querySelector('.tjx-site-go.is-search')
        )
      };
      chipRows[3].querySelector('.tjx-chip').click(); // «Все»
      await wait(120);

      chip(chipRows[1], 'Anime').click();
      await wait(120);
      chip(chipRows[2], 'Online').click();
      await wait(150);
      chip(chipRows[3], 'Home only').click();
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
        chips: [...document.querySelectorAll('.tjx-chips')].map((row) => {
          const active = row.querySelector('.tjx-chip.is-active');
          return active ? active.textContent.trim() : '';
        }),
        count: document.querySelectorAll('.tjx-site').length,
        filteredCount,
        stored: localStorage.getItem('wna-next:views') || ''
      };
      // сбрасываем фильтры, чтобы следующие проверки видели полную базу
      [...document.querySelectorAll('.tjx-chips')].forEach((row) => {
        row.querySelector('.tjx-chip').click();
      });
      await wait(200);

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
        enUi: document.querySelector('.tjx-block').innerText,
        base: form.elements.base.value,
        key: form.elements.key.value,
        keyType: form.elements.key.type,
        traktKey: form.elements.traktKey.value,
        traktKeyType: form.elements.traktKey.type,
        tmdbKey: form.elements.tmdbKey.value,
        tmdbKeyType: form.elements.tmdbKey.type,
        torrserver: form.elements.torrserver.value,
        player: document.querySelector('.tjx-dd[data-name="player"]').dataset.value,
        defaultTab: document.querySelector('.tjx-dd[data-name="defaultTab"]').dataset.value,
        langSelect: document.querySelector('.tjx-dd[data-name="lang"]').dataset.value
      };

      // переключаем язык на русский (через дропдаун, как пользователь) и сохраняем
      await pickIn(document.querySelector('.tjx-dd[data-name="lang"]'), 'Русский');
      await pickIn(document.querySelector('.tjx-dd[data-name="defaultTab"]'), 'Sites');
      await pickIn(document.querySelector('.tjx-dd[data-name="player"]'), 'VLC');
      form.elements.key.value = 'NEWKEY2';
      form.elements.torrserver.value = 'http://torr:9000';
      form.elements.traktKey.value = 'TRAKT2';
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

      // раскладка вкладок: на десктопе все четыре кнопки в одной строке
      const tabTops = [...document.querySelectorAll('.tjx-tab-grid > button')].map((button) =>
        Math.round(button.getBoundingClientRect().top)
      );
      settings.tabsOneRow =
        tabTops.length === 4 && tabTops.every((top) => Math.abs(top - tabTops[0]) < 1);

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

      document.getElementById('e2e-out').textContent = JSON.stringify({
        fallback,
        opts,
        scopes,
        order: { bySize, bySeeds },
        dots,
        excluded,
        jackett,
        copy,
        modal,
        button,
        searchButton,
        brand,
        alias,
        sites,
        go: { home: goHome, search: goSearch },
        restored,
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
const profile = await mkdtemp(join(tmpdir(), 'wna-e2e-'));

const dump = await new Promise<string>((resolve, reject) => {
  const child = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-first-run',
      '--disable-dev-shm-usage',
      '--user-data-dir=' + profile,
      '--virtual-time-budget=20000',
      '--dump-dom',
      `http://127.0.0.1:${port}/`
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

server.close();
await rm(profile, { recursive: true, force: true });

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
  check(result.sites.total > 400, 'плиток сайтов: ' + result.sites.total);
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
  check(
    /Mobland/.test(result.sites.first) && !/S02E08/.test(result.sites.first),
    'в ссылке сайта только название: ' + result.sites.first
  );
  check(
    result.restored.tab === 'sites',
    'вкладка названия не восстановилась: ' + result.restored.tab
  );
  check(
    result.restored.scopeTitle === 'true',
    'на Sites «Только название» не включён по умолчанию'
  );
  check(
    result.restored.bar === 'Mobland',
    'в ссылке Sites поле с полным запросом: ' + result.restored.bar
  );
  check(
    result.restored.chips[1] === 'Anime' &&
      result.restored.chips[2] === 'Online' &&
      result.restored.chips[3] === 'Home only',
    'фильтры названия не восстановились: ' + result.restored.chips.join(' / ')
  );
  check(
    result.restored.count === result.restored.filteredCount && result.restored.filteredCount > 0,
    'список после переоткрытия: ' + result.restored.count + ' при ' + result.restored.filteredCount
  );
  check(
    /"show:mobland":\{"tab":"sites".*?"go":"home"/.test(result.restored.stored),
    'вид названия не записан в localStorage: ' + result.restored.stored.slice(0, 120)
  );
  check(result.siteOpen.tabs === 1, 'клик по сайту открыл вкладок: ' + result.siteOpen.tabs);
  check(!result.siteOpen.frame, 'рамка iframe осталась в окне');
  check(result.settings.traktKey.length > 0 && result.settings.traktKeyType === 'password',
    'поле ключа Trakt не предзаполнено или не скрыто');
  check(result.settings.tmdbKeyType === 'password', 'поле ключа TMDB не password');
  check(result.settings.savedTrakt === 'TRAKT2' && result.settings.savedTmdb === '',
    'ключи Trakt/TMDB не сохранились');
  check(result.brand.logo, 'логотип бренда не загрузился в шапке окна');
  check(result.brand.href === 'https://mooncellar.space', 'логотип ведёт не на сайт: ' + result.brand.href);
  check(result.brand.target === '_blank', 'логотип открывается не в новой вкладке');
  check(result.brand.leftOfTabs, 'логотип не слева от вкладок');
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
  check(!result.alias.hidden, 'тугл абсолютной нумерации скрыт у эпизода');
  check(result.alias.afterSelect === 'Mobland Town S02E08', 'выбор названия — ' + result.alias.afterSelect);
  check(result.alias.afterAbsolute === 'Mobland Town 18', 'абсолютный номер — ' + result.alias.afterAbsolute);
  check(result.opts.open && result.opts.expanded === 'true', 'настройки поиска не открылись');
  check(result.scopes.season === 'Mobland S02', 'без номера серии — ' + result.scopes.season);
  check(result.scopes.title === 'Mobland', 'только название — ' + result.scopes.title);
  check(result.scopes.mutual === 'false', 'режимы «без серии» и «только название» не исключают друг друга');
  check(result.scopes.full === 'Mobland S02E08', 'возврат к полному запросу — ' + result.scopes.full);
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
  check(/сайтов/.test(result.settings.ruUi), 'русский интерфейс: ' + result.settings.ruUi);
  check(
    result.settings.backToSites === result.sites.total,
    'настройки: не вернулись на вкладку — ' + result.settings.backToSites
  );
  check(result.settings.tabsOneRow, 'вкладки на десктопе не в одну строку');

  check(result.torrents.tab === 'torrserver', 'вкладка TorrServer не открылась: ' + result.torrents.tab);
  check(result.torrents.rows === 1, 'торрентов в списке: ' + result.torrents.rows);
  check(result.torrents.bar === 'Mobland', 'в поле TorrServer только название: ' + result.torrents.bar);
  check(!result.torrents.chrome.copy && !result.torrents.chrome.opts,
    'в TorrServer лишние кнопки поля');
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
  // Play открывает /stream с названием из строки поиска: по нему mpv и VLC
  // подписывают окно, у /play/{hash}/{id} виден только номер файла
  check(
    result.torrents.played ===
      'vlc://' +
        encodeURIComponent('http://torr:9000/stream/Mobland?link=aaa111&index=2&play=1'),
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

if (failures.length) {
  console.error('[e2e] провал:\n - ' + failures.join('\n - '));
  process.exit(1);
}

console.log('[e2e] ok: кнопка, Jackett-поиск, magnet, вкладка сайтов, настройки в localStorage');
