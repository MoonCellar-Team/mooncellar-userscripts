/**
 * Главное окно: две вкладки — Jackett и база сайтов.
 *
 * Окно создаётся заново на каждый клик (вызывающая сторона гарантирует, что
 * старого нет) и убирает за собой обработчик Esc.
 */
import {
  state,
  setBase,
  setKey,
  setTraktKey,
  setTmdbKey,
  setExcluded,
  setCheckStatus
} from '../core/settings.js';
import { t, tp, availableLangs, getLang, setLang } from '../i18n/index.js';
import { closeAllDropdowns, createDropdown } from './dropdown.js';
import { floatList } from './floating.js';
import { composeQuery, normalizeTitle } from '../core/query.js';
import { loadAlternatives, clearAliasCache } from '../core/aliases.js';
import { searchUrl, httpGet, parseResponse, formatSize, openDashboard } from '../core/jackett.js';
import {
  ALL_SITES,
  SITE_LANGS,
  SITE_CATS,
  SITE_SECTIONS,
  LANG_TITLES,
  siteOrigin,
  siteUrl
} from '../core/sites.js';
import { probeSite } from '../core/availability.js';
import { openFrame, closeFrame, isFrameOpen, markFrameBlocked } from './frame.js';
import { cachedEmbed, probeEmbed } from '../core/embed.js';
import { toast } from './toast.js';
// логотип бренда вшит в бандл: build.mjs отдаёт его как data URL
import brandLogo from './logo.png';

const PANEL_ID = 'tjx-panel';

let escHandler = null;

export function isPanelOpen() {
  return !!document.getElementById(PANEL_ID);
}

export function closePanel() {
  closeAllDropdowns();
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
    '  <div class="tjx-brand"><img class="tjx-brand-img" alt="MoonCellar" /></div>',
    '  <div class="tjx-tabs">',
    '    <button class="tjx-tab is-active" type="button" data-tab="jackett">Jackett</button>',
    '    <button class="tjx-tab" type="button" data-tab="sites">' + t('tabs.sites') + '</button>',
    '    <button class="tjx-gear" type="button" title="' + t('common.settings') +
      '" aria-label="' + t('common.settings') + '">⚙</button>',
    '  </div>',
    '  <div class="tjx-header">',
    '    <div class="tjx-search">',
    '      <input class="tjx-query" type="text" spellcheck="false" />',
    '      <button class="tjx-btn tjx-opts-btn" type="button" aria-haspopup="true"' +
      ' aria-expanded="false" title="' + t('opts.title') + '" aria-label="' + t('opts.title') + '">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"' +
      ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
      '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/>' +
      '<circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>' +
      '</svg></button>',
    '      <button class="tjx-btn tjx-btn-primary tjx-search-btn" type="button">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"' +
      ' focusable="false" fill="none" stroke="currentColor" stroke-width="2"' +
      ' stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/>' +
      '<path d="M15.4 15.4 20.5 20.5"/></svg></button>',
    '    </div>',
    '    <div class="tjx-opts" hidden>',
    '      <div class="tjx-opts-head">',
    '        <span>' + t('opts.title') + '</span>',
    '        <button class="tjx-opts-x" type="button" aria-label="' + t('common.close') + '">×</button>',
    '      </div>',
    '      <label class="tjx-opts-row tjx-opts-col">',
    '        <span class="tjx-opts-label">' + t('alias.title') + '</span>',
    '        <div class="tjx-alias-holder"></div>',
    '      </label>',
    '      <div class="tjx-opts-row">',
    '        <span class="tjx-opts-label">' + t('alias.absolute') + '</span>',
    '        <button class="tj-toggle tjx-absolute-toggle" type="button" role="switch"' +
      ' aria-checked="false" aria-label="' + t('alias.absolute') + '"' +
      ' title="' + t('alias.absoluteHint') + '">',
    '          <span class="tj-toggle__label">' + t('common.off') + '</span>',
    '          <span class="tj-toggle__knob"></span>',
    '          <span class="tj-toggle__label">' + t('common.on') + '</span>',
    '        </button>',
    '      </div>',
    '      <div class="tjx-opts-row">',
    '        <span class="tjx-opts-label">' + t('opts.noEpisode') + '</span>',
    '        <button class="tj-toggle tjx-scope-season" type="button" role="switch"' +
      ' aria-checked="false" aria-label="' + t('opts.noEpisode') + '">',
    '          <span class="tj-toggle__label">' + t('common.off') + '</span>',
    '          <span class="tj-toggle__knob"></span>',
    '          <span class="tj-toggle__label">' + t('common.on') + '</span>',
    '        </button>',
    '      </div>',
    '      <div class="tjx-opts-row">',
    '        <span class="tjx-opts-label">' + t('opts.noSeason') + '</span>',
    '        <button class="tj-toggle tjx-scope-title" type="button" role="switch"' +
      ' aria-checked="false" aria-label="' + t('opts.noSeason') + '">',
    '          <span class="tj-toggle__label">' + t('common.off') + '</span>',
    '          <span class="tj-toggle__knob"></span>',
    '          <span class="tj-toggle__label">' + t('common.on') + '</span>',
    '        </button>',
    '      </div>',
    '      <label class="tjx-opts-row tjx-opts-col">',
    '        <span class="tjx-opts-label">' + t('opts.order') + '</span>',
    '        <div class="tjx-order-holder"></div>',
    '      </label>',
    '      <button class="tjx-btn tjx-normalize" type="button" aria-pressed="false">' +
      t('opts.normalize') + '</button>',
    '    </div>',
    '  </div>',
    '  <div class="tjx-body"></div>',
    '  <div class="tjx-footer">',
    '    <span class="tjx-count"></span>',
    '    <span class="tjx-status"></span>',
    '    <button class="tjx-ext" type="button">' + t('common.openJackett') + '</button>',
    '  </div>',
    '</div>'
  ].join('\n');

  document.body.appendChild(shell);

  const block = shell.querySelector('.tjx-block');
  shell.querySelector('.tjx-brand-img').src = brandLogo;
  const input = shell.querySelector('.tjx-query');
  const status = shell.querySelector('.tjx-status');
  const body = shell.querySelector('.tjx-body');
  const count = shell.querySelector('.tjx-count');
  const external = shell.querySelector('.tjx-ext');
  const aliasSelect = createDropdown({
    value: info.title,
    name: 'alias',
    ariaLabel: t('alias.title'),
    onChange: (title) => {
      queryTouched = true;
      rebuild();
    }
  });
  shell.querySelector('.tjx-alias-holder').appendChild(aliasSelect.element);
  aliasSelect.element.classList.add('tjx-alias-select');
  const aliasButton = aliasSelect.getButton();
  const optsPanel = shell.querySelector('.tjx-opts');
  const optsButton = shell.querySelector('.tjx-opts-btn');
  const absoluteToggle = shell.querySelector('.tjx-absolute-toggle');
  const scopeSeasonToggle = shell.querySelector('.tjx-scope-season');
  const scopeTitleToggle = shell.querySelector('.tjx-scope-title');
  const normalizeButton = shell.querySelector('.tjx-normalize');
  const orderSelect = createDropdown({
    options: [
      { value: 'seeds', label: t('order.seeds') },
      { value: 'peers', label: t('order.peers') },
      { value: 'size', label: t('order.size') },
      { value: 'date', label: t('order.date') },
      { value: 'title', label: t('order.title') }
    ],
    value: 'seeds',
    name: 'order',
    ariaLabel: t('opts.order'),
    onChange: (next) => {
      order = next;
      // пересортировываем то, что уже на экране; новый запрос не нужен
      if (lastItems) paintResults(lastItems);
    }
  });
  shell.querySelector('.tjx-order-holder').appendChild(orderSelect.element);
  orderSelect.element.classList.add('tjx-order');

  let tab = initialTab === 'sites' ? 'sites' : 'jackett';
  let previousTab = tab; // куда вернуться из настроек
  const filters = { lang: 'all', section: 'all', cat: 'all' };

  // выбор альтернативного названия и абсолютная нумерация — как в старом скрипте
  let queryTouched = false;
  let absoluteNumber = 0;
  let useAbsolute = false;
  // сколько серии оставлять в запросе: full | season | title
  let scope = 'full';
  let normalizeOn = false;
  let order = 'seeds';
  let lastItems = null;

  if (!info.episode) {
    absoluteToggle.disabled = true;
    absoluteToggle.closest('.tjx-opts-row').classList.add('tjx-hidden');
    scopeSeasonToggle.disabled = true;
    scopeTitleToggle.disabled = true;
  }

  let titles = [info.title];

  const fillAliases = (next, keep) => {
    titles = next;
    aliasSelect.setOptions(titles.map((title) => ({ value: title, label: title })));
    aliasSelect.setDisabled(titles.length < 2);
    aliasSelect.setValue(titles.includes(keep) ? keep : titles[0] || info.title);
  };

  const currentAlias = () => aliasSelect.getValue() || info.title;

  const rebuild = () => {
    const title = normalizeOn ? normalizeTitle(currentAlias()) || currentAlias() : currentAlias();

    input.value = composeQuery({
      title,
      kind: info.kind,
      season: info.season,
      episode: info.episode,
      year: info.year,
      absolute: useAbsolute && absoluteNumber ? absoluteNumber : undefined,
      scope
    });

    // правка запроса флагами — тоже ручная правка: автоподстановка названий её не перетирает
    queryTouched = true;
  };

  fillAliases([info.title], info.title);

  const isAbsolute = () => absoluteToggle.getAttribute('aria-checked') === 'true';

  const setAbsolute = (value) => {
    useAbsolute = !!value;
    absoluteToggle.setAttribute('aria-checked', value ? 'true' : 'false');
    absoluteToggle.classList.toggle('is-on', !!value);
  };

  absoluteToggle.addEventListener('click', () => {
    setAbsolute(!isAbsolute());
    rebuild();
  });

  // «без номера серии» и «только название» — взаимоисключающие
  const setScope = (next) => {
    scope = next;
    const pairs = [
      [scopeSeasonToggle, next === 'season'],
      [scopeTitleToggle, next === 'title']
    ];

    for (const [toggle, on] of pairs) {
      toggle.setAttribute('aria-checked', on ? 'true' : 'false');
      toggle.classList.toggle('is-on', on);
    }
  };

  scopeSeasonToggle.addEventListener('click', () => {
    setScope(scope === 'season' ? 'full' : 'season');
    rebuild();
  });

  scopeTitleToggle.addEventListener('click', () => {
    setScope(scope === 'title' ? 'full' : 'title');
    rebuild();
  });

  normalizeButton.addEventListener('click', () => {
    normalizeOn = !normalizeOn;
    normalizeButton.setAttribute('aria-pressed', normalizeOn ? 'true' : 'false');
    normalizeButton.classList.toggle('is-active', normalizeOn);
    rebuild();
  });

  const closeOpts = () => {
    optsPanel.hidden = true;
    optsPanel.style.position = '';
    optsPanel.style.top = '';
    optsPanel.style.right = '';
    optsPanel.style.maxHeight = '';
    optsButton.setAttribute('aria-expanded', 'false');
    optsButton.classList.remove('is-active');
    block.classList.remove('is-opts');
  };

  const toggleOpts = () => {
    const open = optsPanel.hidden;
    optsPanel.hidden = !open;
    optsButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    optsButton.classList.toggle('is-active', open);
    block.classList.toggle('is-opts', open);

    if (!open) return;

    // позиционируем от кнопки: поповер не должен обрезаться окном фиксированной
    // высоты, поэтому он fixed и ограничен видимой областью
    const rect = optsButton.getBoundingClientRect();
    optsPanel.style.position = 'fixed';
    optsPanel.style.top = Math.round(rect.bottom + 6) + 'px';
    optsPanel.style.right = Math.round(window.innerWidth - rect.right) + 'px';
    optsPanel.style.maxHeight = Math.max(240, window.innerHeight - rect.bottom - 12) + 'px';
  };

  optsButton.addEventListener('click', toggleOpts);
  shell.querySelector('.tjx-opts-x').addEventListener('click', closeOpts);

  // альтернативные названия подгружаются после открытия окна; ручная правка
  // запроса важнее — её не перетираем
  const refreshAliases = () => {
    if (!info.slug) return;

    loadAlternatives(info)
      .then((data) => {
        if (!document.body.contains(shell)) return;

        absoluteNumber = data.absolute;
        fillAliases([info.title, ...data.titles], currentAlias());

        const failed = data.failed || {};
        if (failed.trakt && failed.tmdb) aliasButton.title = t('alias.unavailable');
        else if (failed.trakt) aliasButton.title = t('alias.partial');
        else aliasButton.removeAttribute('title');

        if (!queryTouched) rebuild();
      })
      .catch((error) => {
        console.warn('[wna-next] aliases:', error && (error.stack || error.message || error));
        aliasButton.title = t('alias.unavailable');
      });
  };

  refreshAliases();

  input.value = info.q;
  input.addEventListener('input', () => {
    queryTouched = true;
  });
  input.addEventListener('click', () => input.select());
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') render();
    if (event.key === 'Escape') closePanel();
  });

  // кнопка рядом с полем: поиск без Enter (и переход на вкладку Jackett)
  shell.querySelector('.tjx-search-btn').addEventListener('click', () => {
    if (tab !== 'jackett') tab = 'jackett';
    render();
  });

  shell.addEventListener('click', (event) => {
    if (event.target === shell) {
      closePanel();
      return;
    }

    if (!event.target.closest('.tjx-opts') && !event.target.closest('.tjx-opts-btn')) closeOpts();

    if (!event.target.closest('.tjx-ms')) {
      shell.querySelectorAll('.tjx-ms.is-open').forEach((element) => {
        element.classList.remove('is-open');
        const trigger = element.querySelector('.tjx-dd__button');
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
      });
    }
  });

  escHandler = (event) => {
    if (event.key !== 'Escape') return;

    if (isFrameOpen()) {
      event.stopPropagation();
      closeFrame();
      return;
    }

    if (!optsPanel.hidden) {
      event.stopPropagation();
      closeOpts();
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
    closeOpts();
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

  // ---------- мультивыбор сайтов ----------

  let multiChosen = new Set(state.excluded);

  const multiSelection = () => Array.from(multiChosen);

  function multiSelectField(label, hintText) {
    const field = document.createElement('div');
    field.className = 'tjx-field';

    const caption = document.createElement('span');
    caption.textContent = label;

    const select = document.createElement('div');
    select.className = 'tjx-ms';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tjx-dd__button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');

    const value = document.createElement('span');
    value.className = 'tjx-dd__value';

    const chevron = document.createElement('span');
    chevron.className = 'tjx-dd__chevron';
    chevron.setAttribute('aria-hidden', 'true');

    button.appendChild(value);
    button.appendChild(chevron);

    const list = document.createElement('div');
    list.className = 'tjx-dd__list tjx-ms__list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-multiselectable', 'true');

    // поиск по названию и категории: в базе больше 450 сайтов
    const searchWrap = document.createElement('div');
    searchWrap.className = 'tjx-ms__search';

    const query = document.createElement('input');
    query.type = 'search';
    query.className = 'tjx-input tjx-ms__query';
    query.placeholder = t('settings.excludedSearch');
    query.setAttribute('aria-label', t('settings.excludedSearch'));
    searchWrap.appendChild(query);
    list.appendChild(searchWrap);

    const filtered = [];
    let floating = null;

    const applyFilter = () => {
      const needle = query.value.trim().toLowerCase();
      for (const { option, haystack } of filtered) {
        option.classList.toggle('is-filtered', needle.length > 0 && !haystack.includes(needle));
      }
      list.scrollTop = 0;
      if (floating) floating.place();
    };

    query.addEventListener('input', applyFilter);

    const paint = () => {
      const count = multiChosen.size;
      value.textContent = count
        ? t('settings.excludedCount', { n: count })
        : t('settings.excludedNone');
      button.classList.toggle('is-filled', count > 0);
    };

    for (const site of [...ALL_SITES].sort((a, b) => a.name.localeCompare(b.name))) {
      const option = document.createElement('label');
      option.className = 'tjx-ms__option';

      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'tj-checkbox';
      box.value = site.name;
      box.checked = multiChosen.has(site.name);

      const name = document.createElement('span');
      name.textContent = site.name;

      const meta = document.createElement('span');
      meta.className = 'tjx-ms__meta';
      meta.textContent = (LANG_TITLES[site.lang] || site.lang) + ' · ' + site.cat;

      box.addEventListener('change', () => {
        if (box.checked) multiChosen.add(site.name);
        else multiChosen.delete(site.name);
        paint();
      });

      option.appendChild(box);
      option.appendChild(name);
      option.appendChild(meta);
      list.appendChild(option);

      filtered.push({
        option,
        haystack: (site.name + ' ' + (LANG_TITLES[site.lang] || site.lang) + ' ' + site.cat).toLowerCase()
      });
    }

    const close = () => {
      if (!select.classList.contains('is-open')) return;
      select.classList.remove('is-open');
      button.setAttribute('aria-expanded', 'false');
      list.hidden = true;
      select.appendChild(list);
      if (floating) {
        floating.close();
        floating = null;
      }
      document.removeEventListener('pointerdown', onDocumentPointer, true);
    };

    function onDocumentPointer(event) {
      if (!select.isConnected) {
        close();
        return;
      }
      if (select.contains(event.target) || list.contains(event.target)) return;
      close();
    }

    const open = () => {
      if (select.classList.contains('is-open')) return;
      select.classList.add('is-open');
      button.setAttribute('aria-expanded', 'true');
      floating = floatList(list, button, { overlap: 5 });
      list.scrollTop = 0;
      query.focus({ preventScroll: true });
      document.addEventListener('pointerdown', onDocumentPointer, true);
    };

    button.addEventListener('click', () => {
      if (select.classList.contains('is-open')) close();
      else open();
    });

    query.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      if (query.value) {
        query.value = '';
        applyFilter();
        return;
      }
      close();
      button.focus({ preventScroll: true });
    });

    list.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
      button.focus({ preventScroll: true });
    });

    paint();

    select.appendChild(button);
    select.appendChild(list);

    const wrap = document.createElement('div');
    wrap.appendChild(field);
    field.appendChild(caption);
    field.appendChild(select);

    const hint = document.createElement('p');
    hint.className = 'tjx-hint';
    hint.textContent = hintText;
    wrap.appendChild(hint);

    return wrap;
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

    // выбор языка — тем же дропдауном, что и остальные списки
    let langValue = getLang();
    const langWrap = document.createElement('div');
    langWrap.className = 'tjx-field';
    const langCaption = document.createElement('span');
    langCaption.textContent = t('settings.language');
    const langPick = createDropdown({
      name: 'lang',
      ariaLabel: t('settings.language'),
      options: availableLangs().map((item) => ({ value: item.code, label: item.name })),
      value: langValue,
      onChange: (code) => {
        langValue = code;
      }
    });
    langWrap.append(langCaption, langPick.element);
    form.appendChild(langWrap);

    // тугл «проверять доступность» — тем же компонентом, что и Absolute
    const checkWrap = document.createElement('div');
    checkWrap.className = 'tjx-field tjx-field-toggle';

    const checkLabel = document.createElement('span');
    checkLabel.textContent = t('settings.checkStatus');

    const checkToggle = document.createElement('button');
    checkToggle.type = 'button';
    checkToggle.className = 'tj-toggle';
    checkToggle.setAttribute('role', 'switch');
    checkToggle.setAttribute('aria-label', t('settings.checkStatus'));
    checkToggle.innerHTML =
      '<span class="tj-toggle__label">' + t('common.off') + '</span>' +
      '<span class="tj-toggle__knob"></span>' +
      '<span class="tj-toggle__label">' + t('common.on') + '</span>';

    let checkOn = state.checkStatus;
    const paintCheck = () => {
      checkToggle.setAttribute('aria-checked', checkOn ? 'true' : 'false');
      checkToggle.classList.toggle('is-on', checkOn);
    };
    paintCheck();

    checkToggle.addEventListener('click', () => {
      checkOn = !checkOn;
      paintCheck();
    });

    checkWrap.appendChild(checkLabel);
    checkWrap.appendChild(checkToggle);
    form.appendChild(checkWrap);

    const checkHint = document.createElement('p');
    checkHint.className = 'tjx-hint';
    checkHint.textContent = t('settings.checkStatusHint');
    form.appendChild(checkHint);

    // исключённые сайты — мультивыбор в дропдауне как в UI-ките
    form.appendChild(multiSelectField(t('settings.excluded'), t('settings.excludedHint')));
    form.appendChild(
      field(t('settings.address'), 'base', 'text', state.base, 'http://127.0.0.1:9117')
    );
    form.appendChild(
      field(t('settings.key'), 'key', 'password', state.key, t('settings.keyPlaceholder'))
    );

    const keysHint = document.createElement('p');
    keysHint.className = 'tjx-hint';
    keysHint.textContent = t('settings.keysHint');
    form.appendChild(keysHint);

    form.appendChild(field(t('settings.traktKey'), 'traktKey', 'password', state.traktKey, ''));
    form.appendChild(field(t('settings.tmdbKey'), 'tmdbKey', 'password', state.tmdbKey, ''));

    const hint = document.createElement('p');
    hint.className = 'tjx-hint';
    hint.textContent = t('settings.hint');
    form.appendChild(hint);

    const actions = document.createElement('div');
    actions.className = 'tjx-settings-actions';

    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'tjx-btn tjx-btn-primary';
    save.textContent = t('common.save');

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'tjx-btn';
    cancel.textContent = t('common.cancel');
    cancel.addEventListener('click', () => {
      tab = previousTab;
      render();
    });

    actions.appendChild(save);
    actions.appendChild(cancel);
    form.appendChild(actions);

    form.addEventListener('submit', (event) => {
      event.preventDefault();

      setLang(langValue);
      setBase(form.elements.base.value);
      setKey(form.elements.key.value);
      setTraktKey(form.elements.traktKey.value);
      setTmdbKey(form.elements.tmdbKey.value);
      setExcluded(multiSelection());
      setCheckStatus(checkOn);

      // ключи каталогов поменялись — старый список названий больше не годится
      clearAliasCache();

      toast(t('settings.saved'));
      tab = previousTab;
      render();
      refreshAliases();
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
      setStatus(t('status.noKey'), 'error');
      return;
    }

    setStatus(t('status.searching'), 'busy');

    httpGet(searchUrl(query), (error, xml, httpStatus) => {
      if (!isPanelOpen() || tab !== 'jackett') return;

      if (error) {
        const message = error.code ? t(error.code) : error.message;
        setStatus(message + ' — ' + t('status.checkAddress', { base: state.base }), 'error');
        return;
      }

      if (httpStatus && httpStatus >= 400) {
        setStatus(t('status.httpStatus', { status: httpStatus }), 'error');
        return;
      }

      let items;

      try {
        items = parseResponse(xml);
      } catch (parseError) {
        setStatus(t('status.parseError', { error: parseError.message }), 'error');
        return;
      }

      if (!items.length) {
        setStatus(t('status.nothingFound'), 'empty');
        return;
      }

      lastItems = items;
      lastQuery = query;
      paintResults(items);
    });
  }

  const ORDERS = {
    seeds: (a, b) => b.seeders - a.seeders,
    peers: (a, b) => b.peers - a.peers,
    size: (a, b) => b.size - a.size,
    date: (a, b) => (b.date || 0) - (a.date || 0),
    title: (a, b) => a.title.localeCompare(b.title)
  };

  /** Рисует выбранные раздачи в текущем порядке (по умолчанию — по сидам). */
  function paintResults(items) {
    const compare = ORDERS[order] || ORDERS.seeds;
    const sorted = items.slice().sort(compare);
    const shown = sorted.slice(0, 150);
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
          magnet.title = t('item.openMagnet');
          actions.appendChild(magnet);
        }

        if (item.download) {
          const download = document.createElement('a');
          download.className = 'tjx-act tjx-act-dl';
          download.href = item.download;
          download.textContent = '↓';
          download.title = t('item.downloadTorrent');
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

    body.replaceChildren(fragment);
    setStatus(t('status.done'), 'ok');
    count.textContent =
      shown.length < sorted.length
        ? t('count.showing', { shown: shown.length, total: sorted.length })
        : tp('count.releases', sorted.length);
  }

  // ---------- вкладка сайтов ----------

  let sitesObserver;

  /**
   * Проверяет доступность сайта только когда он показался в прокрутке.
   * Без IntersectionObserver (старые менеджеры) проверяем всё сразу, как раньше.
   */
  function watchVisibleSites(list) {
    if (sitesObserver) sitesObserver.disconnect();

    const items = Array.from(list.children).filter((item) => item.checkSite);

    if (typeof IntersectionObserver !== 'function') {
      items.forEach((item) => item.checkSite());
      return;
    }

    sitesObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          sitesObserver.unobserve(entry.target);
          entry.target.checkSite();
        }
      },
      { root: body, rootMargin: '120px' }
    );

    items.forEach((item) => sitesObserver.observe(item));
  }

  function renderSites() {
    setStatus(t('status.sitesHint'), 'hint');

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
        !state.excluded.includes(site.name) &&
        (filters.lang === 'all' || site.lang === filters.lang) &&
        (filters.section === 'all' || site.section === filters.section) &&
        (filters.cat === 'all' || site.cat === filters.cat)
    );

    // «Все» + значения фильтра; titles — подписи для языков (RU/EN/Raw)
    const chipRow = (key, values, titles) => {
      const row = document.createElement('div');
      row.className = 'tjx-chips';

      row.appendChild(
        chipButton(t('common.all'), filters[key] === 'all', () => {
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

      const head = document.createElement('span');
      head.className = 'tjx-site-name';

      if (state.checkStatus) {
        const dot = document.createElement('span');
        dot.className = 'tjx-dot';
        dot.dataset.state = 'idle';
        dot.setAttribute('aria-hidden', 'true');
        head.appendChild(dot);

        // проверяем только то, что реально попало в прокрутку: в базе бывает
        // несколько сотен сайтов, стрелять запросами во все сразу нельзя
        button.checkSite = () => {
          dot.dataset.state = 'checking';
          dot.title = t('status.checking');
          probeSite(siteOrigin(site.link), (url, result) => {
            dot.dataset.state = result;
            dot.title = t(result === 'ok' ? 'status.ok' : 'status.down');
          });
        };
      }

      const name = document.createElement('span');
      name.className = 'tjx-site-label';
      name.textContent = site.name;
      head.appendChild(name);

      const cat = document.createElement('span');
      cat.className = 'tjx-site-cat';
      cat.textContent =
        (LANG_TITLES[site.lang] || site.lang) + ' · ' + site.section + ' · ' + site.cat;

      button.appendChild(head);
      button.appendChild(cat);
      const target = siteUrl(site, query);

      // знаем, что сайт закрывается заголовками, — рамку не показываем вовсе
      if (cachedEmbed(target) === 'blocked') {
        button.classList.add('tjx-site-noembed');
        button.title = target + ' — ' + t('frame.blocked');
      }

      button.addEventListener('click', () => {
        if (!/^https?:/i.test(target)) return;

        if (cachedEmbed(target) === 'blocked') {
          window.open(target, '_blank', 'noopener,noreferrer');
          return;
        }

        openFrame(site.name, target);

        // узнаём вердикт и запоминаем: следующий клик откроет новую вкладку
        probeEmbed(target, (blocked) => {
          if (!blocked) return;
          if (isFrameOpen()) markFrameBlocked(target);
          button.classList.add('tjx-site-noembed');
        });
      });
      list.appendChild(button);
    }

    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'tjx-empty';
      empty.textContent = t('sites.empty');
      list.appendChild(empty);
    }

    box.replaceChildren(langChips, sectionChips, catChips, list);
    count.textContent = tp('count.sites', visible.length);

    if (state.checkStatus) watchVisibleSites(list);
  }

  render();
  input.focus();
}
