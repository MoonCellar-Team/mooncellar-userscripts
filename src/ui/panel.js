/**
 * Главное окно: две вкладки — Jackett и база сайтов.
 *
 * Окно создаётся заново на каждый клик (вызывающая сторона гарантирует, что
 * старого нет) и убирает за собой обработчик Esc.
 */
import { state, setBase, setKey } from '../core/settings.js';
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
import { toast } from './toast.js';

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
    '    <button class="tjx-tab" type="button" data-tab="sites">Sites</button>',
    '    <button class="tjx-gear" type="button" title="Settings" aria-label="Settings">⚙</button>',
    '  </div>',
    '  <div class="tjx-header">',
    '    <input class="tjx-query" type="text" spellcheck="false" />',
    '    <div class="tjx-status"></div>',
    '  </div>',
    '  <div class="tjx-body"></div>',
    '  <div class="tjx-footer">',
    '    <span class="tjx-count"></span>',
    '    <button class="tjx-ext" type="button">Open Jackett</button>',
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
  let previousTab = tab; // куда вернуться из настроек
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

  shell.querySelector('.tjx-gear').addEventListener('click', () => {
    if (tab === 'settings') {
      tab = previousTab;
      render();
      return;
    }

    previousTab = tab;
    tab = 'settings';
    render();
  });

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
    shell.querySelector('.tjx-gear').classList.toggle('is-active', next === 'settings');
    external.style.display = next === 'jackett' ? '' : 'none';
    count.textContent = '';
    setStatus('');
    body.innerHTML = '';
  }

  function render() {
    setTab(tab);

    if (tab === 'jackett') renderJackett();
    else if (tab === 'sites') renderSites();
    else renderSettings();
  }

  // ---------- настройки ----------

  function renderSettings() {
    setStatus('', '');

    const form = document.createElement('form');
    form.className = 'tjx-settings';
    form.autocomplete = 'off';

    const field = (label, name, type, value, placeholder) => {
      const wrap = document.createElement('label');
      wrap.className = 'tjx-field';

      const caption = document.createElement('span');
      caption.textContent = label;

      const input = document.createElement('input');
      input.className = 'tjx-input';
      input.name = name;
      input.type = type;
      input.value = value;
      input.placeholder = placeholder || '';
      input.spellcheck = false;

      wrap.appendChild(caption);
      wrap.appendChild(input);
      return wrap;
    };

    form.appendChild(
      field('Jackett address', 'base', 'text', state.base, 'http://127.0.0.1:9117')
    );
    form.appendChild(
      field('API key', 'key', 'password', state.key, 'Jackett → Settings → API Key')
    );

    const hint = document.createElement('p');
    hint.className = 'tjx-hint';
    hint.textContent =
      'The key lives in this browser\'s localStorage next to trakt.tv data — ' +
      'it never reaches other devices or the script itself.';
    form.appendChild(hint);

    const actions = document.createElement('div');
    actions.className = 'tjx-settings-actions';

    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'tjx-btn tjx-btn-primary';
    save.textContent = 'Save';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'tjx-btn';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => {
      tab = previousTab;
      render();
    });

    actions.appendChild(save);
    actions.appendChild(cancel);
    form.appendChild(actions);

    form.addEventListener('submit', (event) => {
      event.preventDefault();

      setBase(form.elements.base.value);
      setKey(form.elements.key.value);

      toast('Settings saved');
      tab = previousTab;
      render();
    });

    body.appendChild(form);
    count.textContent = 'localStorage';

    // фокус в первое незаполненное поле
    const target = form.elements[state.key ? 'base' : 'key'];
    target.focus();
    target.select();
  }

  // ---------- вкладка Jackett ----------

  function renderJackett() {
    const query = input.value.trim();
    if (!query) return;

    if (!state.key) {
      setStatus('No API key — open Settings with the ⚙ button in the top-right corner', 'error');
      return;
    }

    setStatus('Searching…', 'busy');

    httpGet(searchUrl(query), (error, xml, httpStatus) => {
      if (!isPanelOpen() || tab !== 'jackett') return;

      if (error) {
        setStatus(error.message + ' — check the address: ' + state.base, 'error');
        return;
      }

      if (httpStatus && httpStatus >= 400) {
        setStatus('Jackett responded ' + httpStatus + ' — most likely a wrong API key', 'error');
        return;
      }

      let items;

      try {
        items = parseResponse(xml);
      } catch (parseError) {
        setStatus('Response parse error: ' + parseError.message, 'error');
        return;
      }

      if (!items.length) {
        setStatus('Nothing found. Try a shorter query — for example, without the year.', 'empty');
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
          magnet.title = 'Open magnet link';
          actions.appendChild(magnet);
        }

        if (item.download) {
          const download = document.createElement('a');
          download.className = 'tjx-act tjx-act-dl';
          download.href = item.download;
          download.textContent = '↓';
          download.title = 'Download .torrent';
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
      setStatus('Done', 'ok');
      count.textContent =
        shown.length < items.length
          ? 'showing ' + shown.length + ' of ' + items.length + ' (by seeders)'
          : items.length + (items.length === 1 ? ' release' : ' releases');
    });
  }

  // ---------- вкладка сайтов ----------

  function renderSites() {
    setStatus('Click a site to search it in the built-in window', 'hint');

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
        chipButton('All', filters[key] === 'all', () => {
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
      empty.textContent = 'Nothing matches — try clearing the filters';
      list.appendChild(empty);
    }

    box.replaceChildren(langChips, sectionChips, catChips, list);
    count.textContent = visible.length + ' sites';
  }

  render();
  input.focus();
}
