/**
 * Главное окно: две вкладки — Jackett и база сайтов.
 *
 * Окно создаётся заново на каждый клик (вызывающая сторона гарантирует, что
 * старого нет) и убирает за собой обработчик Esc.
 */
import { state } from '../core/settings.js';
import { searchUrl, httpGet, parseResponse, formatSize, openDashboard } from '../core/jackett.js';
import {
  ALL_SITES,
  SITE_LANGS,
  SITE_CATS,
  SITE_SECTIONS,
  LANG_TITLES,
  siteUrl
} from '../core/sites.js';
import { openFrame, closeFrame, isFrameOpen } from './frame.js';

const PANEL_ID = 'tjx-panel';

let escHandler = null;

export function isPanelOpen() {
  return !!document.getElementById(PANEL_ID);
}

export function closePanel() {
  closeFrame();

  const element = document.getElementById(PANEL_ID);
  if (element) element.remove();

  if (escHandler) document.removeEventListener('keydown', escHandler, true);
  escHandler = null;
}

/**
 * @param {{title: string, q: string}} info — что искать
 * @param {'jackett'|'sites'} [initialTab]
 */
export function openPanel(info, initialTab) {
  closePanel();

  const shell = document.createElement('div');
  shell.id = PANEL_ID;
  shell.className = 'tjx-modal';
  shell.innerHTML = [
    '<div class="tjx-block" data-tab="jackett">',
    '  <div class="tjx-tabs">',
    '    <button class="tjx-tab is-active" type="button" data-tab="jackett">Jackett</button>',
    '    <button class="tjx-tab" type="button" data-tab="sites">Сайты</button>',
    '  </div>',
    '  <div class="tjx-header">',
    '    <input class="tjx-query" type="text" spellcheck="false" />',
    '    <div class="tjx-status"></div>',
    '  </div>',
    '  <div class="tjx-body"></div>',
    '  <div class="tjx-footer">',
    '    <span class="tjx-count"></span>',
    '    <button class="tjx-ext" type="button">Открыть Jackett</button>',
    '  </div>',
    '</div>'
  ].join('\n');

  document.body.appendChild(shell);

  const block = shell.querySelector('.tjx-block');
  const input = shell.querySelector('.tjx-query');
  const status = shell.querySelector('.tjx-status');
  const body = shell.querySelector('.tjx-body');
  const count = shell.querySelector('.tjx-count');
  const external = shell.querySelector('.tjx-ext');

  let tab = initialTab === 'sites' ? 'sites' : 'jackett';
  const filters = { lang: 'all', section: 'all', cat: 'all' };

  input.value = info.q;
  input.addEventListener('click', () => input.select());
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') render();
    if (event.key === 'Escape') closePanel();
  });

  shell.addEventListener('click', (event) => {
    if (event.target === shell) closePanel();
  });

  escHandler = (event) => {
    if (event.key !== 'Escape') return;

    if (isFrameOpen()) {
      event.stopPropagation();
      closeFrame();
      return;
    }

    event.stopPropagation();
    closePanel();
  };
  document.addEventListener('keydown', escHandler, true);

  shell.querySelectorAll('.tjx-tab').forEach((button) => {
    button.addEventListener('click', () => {
      if (tab === button.dataset.tab) return;
      tab = button.dataset.tab;
      render();
    });
  });

  external.addEventListener('click', openDashboard);

  function setStatus(text, kind) {
    status.textContent = text || '';
    status.dataset.kind = kind || '';
  }

  function setTab(next) {
    tab = next;
    block.dataset.tab = next;
    shell.querySelectorAll('.tjx-tab').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.tab === next);
    });
    external.style.display = next === 'jackett' ? '' : 'none';
    count.textContent = '';
    setStatus('');
    body.innerHTML = '';
  }

  function render() {
    setTab(tab);

    if (tab === 'jackett') renderJackett();
    else renderSites();
  }

  // ---------- вкладка Jackett ----------

  function renderJackett() {
    const query = input.value.trim();
    if (!query) return;

    if (!state.key) {
      setStatus('Не задан API key. Меню скрипта → «Jackett: API key…»', 'error');
      return;
    }

    setStatus('Ищу…', 'busy');

    httpGet(searchUrl(query), (error, xml, httpStatus) => {
      if (!isPanelOpen() || tab !== 'jackett') return;

      if (error) {
        setStatus(error.message + ' — проверь адрес: ' + state.base, 'error');
        return;
      }

      if (httpStatus && httpStatus >= 400) {
        setStatus('Jackett ответил ' + httpStatus + ' — скорее всего неверный API key', 'error');
        return;
      }

      let items;

      try {
        items = parseResponse(xml);
      } catch (parseError) {
        setStatus('Разбор ответа: ' + parseError.message, 'error');
        return;
      }

      if (!items.length) {
        setStatus('Ничего не найдено. Попробуй укоротить запрос — например, без года.', 'empty');
        return;
      }

      items.sort((a, b) => b.seeders - a.seeders);

      const shown = items.slice(0, 150);
      const fragment = document.createDocumentFragment();

      for (const item of shown) {
        const row = document.createElement('div');
        row.className = 'tjx-row';

        const main = document.createElement('div');
        main.className = 'tjx-row-main';

        const title = document.createElement('div');
        title.className = 'tjx-title';
        title.textContent = item.title; // чужой текст — только textContent
        title.title = item.title;

        const meta = document.createElement('div');
        meta.className = 'tjx-meta';
        const parts = [];
        if (item.indexer) parts.push(item.indexer);
        parts.push(formatSize(item.size));
        parts.push(item.seeders + '↑ ' + item.peers + '↓');
        meta.textContent = parts.join(' · ');

        main.appendChild(title);
        main.appendChild(meta);

        const actions = document.createElement('div');
        actions.className = 'tjx-actions';

        if (item.magnet) {
          const magnet = document.createElement('a');
          magnet.className = 'tjx-act';
          magnet.href = item.magnet;
          magnet.textContent = 'magnet';
          magnet.title = 'Открыть magnet-ссылку';
          actions.appendChild(magnet);
        }

        if (item.download) {
          const download = document.createElement('a');
          download.className = 'tjx-act tjx-act-dl';
          download.href = item.download;
          download.textContent = '↓';
          download.title = 'Скачать .torrent';
          actions.appendChild(download);
        }

        actions.querySelectorAll('a').forEach((link) => {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        });

        row.appendChild(main);
        row.appendChild(actions);
        fragment.appendChild(row);
      }

      body.appendChild(fragment);
      setStatus('Готово', 'ok');
      count.textContent =
        shown.length < items.length
          ? 'показано ' + shown.length + ' из ' + items.length + ' (по сидам)'
          : items.length + ' раздач';
    });
  }

  // ---------- вкладка сайтов ----------

  function renderSites() {
    setStatus('Клик — поиск сайта во встроенном окне', 'hint');

    body.innerHTML = '';

    const box = document.createElement('div');
    box.className = 'tjx-sitesbox';
    body.appendChild(box);

    renderSitesBody();
  }

  function chipButton(label, active, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tjx-chip' + (active ? ' is-active' : '');
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  // перерисовываем фильтры и список внутри контейнера, окно не пересоздаём
  function renderSitesBody() {
    const box = body.querySelector('.tjx-sitesbox');
    if (!box) return;

    const query = input.value.trim();
    const visible = ALL_SITES.filter(
      (site) =>
        (filters.lang === 'all' || site.lang === filters.lang) &&
        (filters.section === 'all' || site.section === filters.section) &&
        (filters.cat === 'all' || site.cat === filters.cat)
    );

    // «Все» + значения фильтра; titles — подписи для языков (RU/EN/Raw)
    const chipRow = (key, values, titles) => {
      const row = document.createElement('div');
      row.className = 'tjx-chips';

      row.appendChild(
        chipButton('Все', filters[key] === 'all', () => {
          filters[key] = 'all';
          renderSitesBody();
        })
      );

      values.forEach((value) => {
        const label = titles ? titles[value] || value : value;

        row.appendChild(
          chipButton(label, filters[key] === value, () => {
            filters[key] = value;
            renderSitesBody();
          })
        );
      });

      return row;
    };

    const langChips = chipRow('lang', SITE_LANGS, LANG_TITLES);
    const sectionChips = chipRow('section', SITE_SECTIONS);
    const catChips = chipRow('cat', SITE_CATS);

    const list = document.createElement('div');
    list.className = 'tjx-sites';

    for (const site of visible) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tjx-site';
      button.title = siteUrl(site, query);

      const name = document.createElement('span');
      name.textContent = site.name;

      const cat = document.createElement('span');
      cat.className = 'tjx-site-cat';
      cat.textContent =
        (LANG_TITLES[site.lang] || site.lang) + ' · ' + site.section + ' · ' + site.cat;

      button.appendChild(name);
      button.appendChild(cat);
      button.addEventListener('click', () => openFrame(site.name, siteUrl(site, query)));
      list.appendChild(button);
    }

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'tjx-empty';
      empty.textContent = 'Ничего не нашлось — попробуй снять фильтры';
      list.appendChild(empty);
    }

    box.replaceChildren(langChips, sectionChips, catChips, list);
    count.textContent = visible.length + ' сайтов';
  }

  render();
  input.focus();
}
