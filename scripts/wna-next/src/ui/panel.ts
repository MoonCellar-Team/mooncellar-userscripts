/**
 * Главное окно: вкладки Jackett, TorrServer и база сайтов.
 *
 * Окно создаётся заново на каждый клик (вызывающая сторона гарантирует, что
 * старого нет) и убирает за собой обработчик Esc.
 */
import {
  state,
  setBase,
  setKey,
  setTmdbKey,
  setExcluded,
  setCheckStatus,
  setTorrserver,
  setPlayer,
  setDefaultTab,
  setPlayerPath,
  setFolderPath,
  setScrobbleClientId,
  setScrobbleEnabled,
  resolveDefaultTab
} from '../core/settings.ts';
import {
  AUTH_ORIGIN,
  AUTH_SOURCE,
  REDIRECT_URI,
  buildAuthorizeUrl,
  challengeFor,
  clearToken,
  fetchUserName,
  loadToken,
  randomString,
  refreshToken,
  revokeToken,
  saveToken
} from '../core/trakt-auth.ts';
import type { PendingAuth, TraktToken } from '../core/trakt-auth.ts';
import {
  createScrobbleManager,
  createScrobbleSessionId,
  playerLabel,
  scrobblePayload,
  scrobbleTargetKey
} from '../core/scrobble.ts';
import type { ScrobbleAuth } from '../core/scrobble.ts';
import { createWatchedRefresher } from '../core/trakt-refresh.ts';
import { t, tp, availableLangs, getLang, setLang } from '../i18n/index.ts';
import { closeAllDropdowns, createDropdown } from './dropdown.ts';
import type { DropdownApi } from './dropdown.ts';
import { floatList } from './floating.ts';
import type { FloatingApi } from './floating.ts';
import { composeQuery, normalizeTitle } from '../core/query.ts';
import { loadAlias, saveAlias } from '../core/alias.ts';
import { loadTorrentFile, saveTorrentFile } from '../core/torrent-file.ts';
import {
  loadAlternatives,
  clearAliasCache,
  mergeTitles,
  pickCatalogTitle,
  titleKey,
  uniqueTitles
} from '../core/aliases.ts';
import { loadIds } from '../core/aliases.ts';
import {
  forgetLibrary,
  hasLibraryFolder,
  playerTarget,
  libraryAvailable,
  librarySupported,
  loadLibrary,
  matchLibrary,
  pickLibraryFolder,
  refreshLibrary,
  rescanLibrary
} from '../core/library.ts';
import type { LibraryFile, LibraryIndex } from '../core/library.ts';
import {
  searchUrl,
  indexersUrl,
  parseIndexers,
  httpGet,
  parseResponse,
  countIndexers,
  filterByIndexers,
  formatSize,
  openDashboard
} from '../core/jackett.ts';
import type { JackettRelease } from '../core/jackett.ts';
import {
  addTorrent,
  downloadName,
  fileName,
  launchUrl,
  loadTorrents,
  matchesTitle,
  playerUrl,
  playUrl,
  removeTorrent,
  saveFile,
  sortTorrents,
  subtitleUrls,
  videoFile
} from '../core/torrserver.ts';
import type { Torrent } from '../core/torrserver.ts';
import {
  ALL_SITES,
  SITE_LANGS,
  SITE_CATS,
  SITE_SECTIONS,
  LANG_TITLES,
  defaultSiteLang,
  siteHasSearch,
  siteOrigin,
  siteUrl
} from '../core/sites.ts';
import { probeSite } from '../core/availability.ts';
import { loadFavorites, saveFavorites } from '../core/favorites.ts';
import { checkPresence } from '../core/presence.ts';
import { loadView, saveView, viewKey } from '../core/view-state.ts';
import { toast } from './toast.ts';
import {
  COPY_ICON,
  DOWNLOAD_ICON,
  FOLDER_ICON,
  GEAR_ICON,
  GLOBE_ICON,
  GRID_ICON,
  HEART_FILLED_ICON,
  HEART_ICON,
  PLAY_ICON,
  TRASH_ICON,
  UPLOAD_ICON
} from './icons.ts';
import type { QueryInfo, QueryScope, Site, SortOrder } from '../types.ts';
// логотип бренда вшит в бандл: сборщик отдаёт его как data URL
import brandIcon from './logo-icon.png';
import brandWordmark from './logo-text.png';

const PANEL_ID = 'tjx-panel';

type Tab = 'jackett' | 'torrserver' | 'files' | 'sites' | 'settings';

interface SiteButton extends HTMLButtonElement {
  checkSite?: () => void;
}

interface Filters {
  lang: string;
  section: string;
  cat: string;
  go: string;
}

/** Значения фильтра «куда ведёт источник»: поиск с запросом, только главная, автопоиск. */
const GO_FILTERS = ['search', 'home', 'auto'] as const;

/** Снимок локальной папки: читается один раз за сессию, обновляется из настроек. */
let libraryIndex: LibraryIndex | null = null;
let libraryLoaded = false;
/** Совпадения для открытой карточки и ключ, под который они посчитаны. */
let libraryMatches: LibraryFile[] = [];
let libraryKey = '';
/** Что показывает вкладка «Файлы»: ждём данные, готово или id не получить. */
let libraryState: 'idle' | 'reading' | 'ready' | 'no-ids' = 'idle';
// путь для плеера спрашивается прямо во вкладке «Файлы», а не в настройках

let escHandler: ((event: KeyboardEvent) => void) | null = null;

/** Как часто обновлять список TorrServer, пока открыта его вкладка. */
const TORRENT_REFRESH_MS = 2000;
let torrentTimer: number | null = null;

function stopTorrentTimer(): void {
  if (torrentTimer === null) return;
  window.clearInterval(torrentTimer);
  torrentTimer = null;
}

/** Значение фильтра из localStorage: неизвестное после обновления базы — «все». */
function knownFilter(value: string, values: readonly string[]): string {
  return value === 'all' || values.includes(value) ? value : 'all';
}

/** querySelector с гарантией: окно собрано из своей же разметки. */
function pick<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error('panel: нет элемента ' + selector);
  return element;
}

export function isPanelOpen(): boolean {
  return !!document.getElementById(PANEL_ID);
}

/** Уборка за конкретным окном: снимается при закрытии панели. */
let panelDispose: (() => void) | null = null;

/** Перерисовка полосы скробблинга в открытом окне, если оно сейчас показано. */
let syncActiveScrobbleBar: (() => void) | null = null;

/** Обновление статуса «просмотрено» на странице Trakt после скробблинга. */
const watchedRefresher = createWatchedRefresher();

/** Общий промис обновления токена: одноразовый refresh нельзя слать дважды параллельно. */
let refreshInFlight: Promise<TraktToken | null> | null = null;
/** Напоминание о неподключённом Trakt показываем один раз за вкладку. */
let scrobbleNotConnectedShown = false;

/** Токен скробблинга; обновляет протухший и молчит, если не подключено. */
async function scrobbleAuth(): Promise<ScrobbleAuth | null> {
  const clientId = state.scrobbleClientId.trim();
  let token = loadToken();
  if (!clientId || !token) return null;

  if (token.expiresAt > 0 && token.expiresAt - Date.now() < 90_000) {
    if (!refreshInFlight) {
      const current = token;
      refreshInFlight = refreshToken(clientId, current).finally(() => {
        refreshInFlight = null;
      });
    }
    const next = await refreshInFlight;
    if (!next) {
      // токен мог успеть обновиться в соседней вкладке
      const reloaded = loadToken();
      if (reloaded && reloaded.access !== token.access && reloaded.expiresAt > Date.now()) {
        return { clientId, access: reloaded.access };
      }
      clearToken();
      toast(t('settings.traktExpired'));
      return null;
    }
    saveToken(next);
    token = next;
  }

  return { clientId, access: token.access };
}

/**
 * Менеджер одновременных сеансов скробблинга: живёт на уровне вкладки, поэтому
 * закрытие модального окна или запуск второго плеера не обрывает первый сеанс.
 */
const scrobbleManager = createScrobbleManager({
  getAuth: scrobbleAuth,
  onChange: () => syncActiveScrobbleBar?.(),
  onWatched: (watchedInfo) => {
    watchedRefresher.markWatched(watchedInfo.kind);
    if (!isPanelOpen() && scrobbleManager.activeCount() === 0) {
      void watchedRefresher.flush({ canReload: true });
    }
  }
});

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    void scrobbleManager.stopAll();
  });
}

function teardownPanel(): void {
  closeAllDropdowns();
  stopTorrentTimer();

  syncActiveScrobbleBar = null;

  panelDispose?.();
  panelDispose = null;

  const element = document.getElementById(PANEL_ID);
  if (element) element.remove();

  if (escHandler) document.removeEventListener('keydown', escHandler, true);
  escHandler = null;
}

export function closePanel(): void {
  teardownPanel();

  if (scrobbleManager.activeCount() > 0) {
    // плеер мог закрыться секунду назад до очередного тика опроса — проверяем сразу
    void scrobbleManager.probeAll().then(() => {
      if (!isPanelOpen() && scrobbleManager.activeCount() === 0) {
        void watchedRefresher.flush({ canReload: true });
      }
    });
    return;
  }

  if (watchedRefresher.hasPending()) {
    void watchedRefresher.flush({ canReload: true });
  }
}

export function openPanel(info: QueryInfo, initialTab?: Tab): void {
  teardownPanel();

  const shell = document.createElement('div');
  shell.id = PANEL_ID;
  shell.className = 'tjx-modal';
  shell.innerHTML = [
    '<div class="tjx-block" data-tab="jackett">',
    '  <div class="tjx-tabs">',
    '    <a class="tjx-logo" href="https://mooncellar.space" target="_blank"' +
      ' rel="noopener noreferrer" aria-label="MoonCellar">' +
      '<img class="tjx-logo-img tjx-logo-wordmark" alt="" />' +
      '<img class="tjx-logo-img tjx-logo-icon" alt="" /></a>',
    '    <div class="tjx-tab-grid">',
    '      <button class="tjx-tab is-active" type="button" data-tab="jackett" aria-label="Jackett">' +
      GRID_ICON + '<span class="tjx-tab-label">Jackett</span></button>',
    '      <button class="tjx-tab" type="button" data-tab="torrserver" aria-label="' +
      t('tabs.torrserver') + '">' + PLAY_ICON + '<span class="tjx-tab-label">' +
      t('tabs.torrserver') + '</span></button>',
    '      <button class="tjx-tab" type="button" data-tab="files" aria-label="' +
      t('tabs.files') + '">' + FOLDER_ICON + '<span class="tjx-tab-label">' +
      t('tabs.files') + '</span></button>',
    '      <button class="tjx-tab" type="button" data-tab="sites" aria-label="' +
      t('tabs.sites') + '">' + GLOBE_ICON + '<span class="tjx-tab-label">' +
      t('tabs.sites') + '</span></button>',
    '    </div>',
    '    <button class="tjx-gear" type="button" title="' + t('common.settings') +
      '" aria-label="' + t('common.settings') + '">' + GEAR_ICON +
      '<span class="tjx-gear-label">' + t('common.settings') + '</span></button>',
    '  </div>',
    '  <div class="tjx-screen-head"><h2 class="tjx-screen-title"></h2></div>',
    // индикатор скробблинга — сразу под навигацией, а не в шапке поиска
    '  <div class="tjx-scrobble" hidden>',
    '    <span class="tjx-scrobble-dot" aria-hidden="true"></span>',
    '    <span class="tjx-scrobble-text"></span>',
    '    <span class="tjx-scrobble-hint"></span>',
    '    <div class="tjx-scrobble-track" role="progressbar" aria-label="' +
      t('settings.scrobbleToggle') + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">',
    '      <div class="tjx-scrobble-fill"></div>',
    '    </div>',
    '  </div>',
    '  <div class="tjx-header">',
    '    <div class="tjx-search">',
    '      <label class="tjx-query-field">',
    '        <span class="tjx-query-caption"></span>',
    '        <input class="tjx-query" type="text" spellcheck="false" />',
    '      </label>',
    '      <button class="tjx-btn tjx-copy-btn" type="button" title="' + t('common.copyQuery') +
      '" aria-label="' + t('common.copyQuery') + '">' +
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"' +
      ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"' +
      ' stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/>' +
      '<path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg></button>',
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
    '      <div class="tjx-opts-row">',
    '        <span class="tjx-opts-label">' + t('opts.year') + '</span>',
    '        <button class="tj-toggle tjx-year-toggle" type="button" role="switch"' +
      ' aria-checked="false" aria-label="' + t('opts.year') + '">',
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
    '  <div class="tjx-sources" hidden></div>',
    '  <div class="tjx-body"></div>',
    '  <div class="tjx-footer">',
    '    <span class="tjx-count"></span>',
    '    <span class="tjx-status"></span>',
    '    <button class="tjx-ext" type="button">' + t('common.openJackett') + '</button>',
    '  </div>',
    '</div>'
  ].join('\n');

  document.body.appendChild(shell);

  const block = pick<HTMLDivElement>(shell, '.tjx-block');
  const screenTitle = pick<HTMLElement>(shell, '.tjx-screen-title');
  pick<HTMLImageElement>(shell, '.tjx-logo-wordmark').src = brandWordmark;
  pick<HTMLImageElement>(shell, '.tjx-logo-icon').src = brandIcon;
  const input = pick<HTMLInputElement>(shell, '.tjx-query');
  const queryCaption = pick<HTMLElement>(shell, '.tjx-query-caption');
  const status = pick<HTMLSpanElement>(shell, '.tjx-status');
  const body = pick<HTMLDivElement>(shell, '.tjx-body');
  const count = pick<HTMLSpanElement>(shell, '.tjx-count');
  const sourcesRow = pick<HTMLDivElement>(shell, '.tjx-sources');
  const external = pick<HTMLButtonElement>(shell, '.tjx-ext');

  // индикатор скробблинга под навигацией: виден, пока сеанс открыт
  const scrobbleBar = pick<HTMLDivElement>(shell, '.tjx-scrobble');
  const scrobbleText = pick<HTMLSpanElement>(shell, '.tjx-scrobble-text');
  const scrobbleHint = pick<HTMLSpanElement>(shell, '.tjx-scrobble-hint');
  const scrobbleTrack = pick<HTMLDivElement>(shell, '.tjx-scrobble-track');
  const scrobbleFill = pick<HTMLDivElement>(shell, '.tjx-scrobble-fill');
  scrobbleHint.textContent = t('scrobble.headerHint');
  scrobbleBar.title = t('scrobble.headerHint');

  const syncScrobbleBar = (): void => {
    const { active, total } = scrobbleManager.pickFor(info);
    if (!active) {
      scrobbleBar.hidden = true;
      scrobbleFill.style.width = '0%';
      scrobbleTrack.setAttribute('aria-valuenow', '0');
      scrobbleHint.textContent = t('scrobble.headerHint');
      scrobbleBar.title = t('scrobble.headerHint');
      return;
    }

    const value = Math.min(100, Math.max(0, Math.round(active.percent)));
    const progress = active.paused
      ? t('scrobble.progressPaused', { percent: String(value) })
      : t('scrobble.progress', { percent: String(value) });
    const currentKey = scrobbleTargetKey(info);
    const showLabel = active.label && active.key !== currentKey;
    const hint =
      total > 1
        ? tp('scrobble.sessions', total) + ' · ' + t('scrobble.headerHint')
        : t('scrobble.headerHint');

    scrobbleBar.hidden = false;
    scrobbleText.textContent = showLabel ? active.label + ' · ' + progress : progress;
    scrobbleHint.textContent = hint;
    scrobbleBar.title = hint;
    scrobbleFill.style.width = value + '%';
    scrobbleTrack.setAttribute('aria-valuenow', String(value));
    scrobbleTrack.setAttribute('aria-valuetext', scrobbleText.textContent);
  };

  syncActiveScrobbleBar = syncScrobbleBar;
  syncScrobbleBar();

  let queryTouched = false;

  // ключ карточки: по нему помним название, вкладку и настройки поиска
  const viewId = viewKey(info);
  const savedView = loadView(viewId);

  const aliasSelect: DropdownApi = createDropdown({
    value: info.title,
    name: 'alias',
    ariaLabel: t('alias.title'),
    onChange: (next) => {
      queryTouched = true;
      saveAlias(viewId, next);
      applySearch();
    }
  });

  pick(shell, '.tjx-alias-holder').appendChild(aliasSelect.element);
  aliasSelect.element.classList.add('tjx-alias-select');
  const aliasButton = aliasSelect.getButton();

  const optsPanel = pick<HTMLDivElement>(shell, '.tjx-opts');
  const optsButton = pick<HTMLButtonElement>(shell, '.tjx-opts-btn');
  const copyButton = pick<HTMLButtonElement>(shell, '.tjx-copy-btn');
  const searchButton = pick<HTMLButtonElement>(shell, '.tjx-search-btn');
  const absoluteToggle = pick<HTMLButtonElement>(shell, '.tjx-absolute-toggle');
  const scopeSeasonToggle = pick<HTMLButtonElement>(shell, '.tjx-scope-season');
  const scopeTitleToggle = pick<HTMLButtonElement>(shell, '.tjx-scope-title');
  const yearToggle = pick<HTMLButtonElement>(shell, '.tjx-year-toggle');
  const normalizeButton = pick<HTMLButtonElement>(shell, '.tjx-normalize');

  const orderSelect: DropdownApi = createDropdown({
    options: [
      { value: 'seeds', label: t('order.seeds') },
      { value: 'peers', label: t('order.peers') },
      { value: 'size', label: t('order.size') },
      { value: 'date', label: t('order.date') },
      { value: 'title', label: t('order.title') }
    ],
    value: savedView?.options?.order ?? 'seeds',
    name: 'order',
    ariaLabel: t('opts.order'),
    onChange: (next) => {
      order = next as SortOrder;
      // пересортировываем то, что уже на экране; новый запрос не нужен.
      // Во время параллельного поиска статус «Done» не ставим — его держит
      // счётчик ответивших индексаторов, а финальный порядок всё равно
      // выставит paintResults в конце.
      if (lastItems && tab === 'jackett') paintResults(lastItems, !searchRunning);
      else if (tab === 'torrserver' && (lastTorrents.length || !torrentBusy)) {
        showTorrents(lastTorrents, false);
      }
      rememberOptions();
    }
  });

  pick(shell, '.tjx-order-holder').appendChild(orderSelect.element);
  orderSelect.element.classList.add('tjx-order');

  // фильтры и вкладка сайтов запоминаются для каждого названия (slug страницы Trakt)
  const filters: Filters = savedView
    ? {
        lang: knownFilter(savedView.filters.lang, SITE_LANGS),
        section: knownFilter(savedView.filters.section, SITE_SECTIONS),
        cat: knownFilter(savedView.filters.cat, SITE_CATS),
        go: knownFilter(savedView.filters.go, GO_FILTERS)
      }
    : { lang: knownFilter(defaultSiteLang(), SITE_LANGS), section: 'all', cat: 'all', go: 'all' };
  const rememberedTab: Tab = savedView
    ? savedView.tab === 'torrserver' || savedView.tab === 'sites' || savedView.tab === 'files'
      ? savedView.tab
      : 'jackett'
    : resolveDefaultTab();
  let tab: Tab =
    initialTab === 'sites' ||
    initialTab === 'jackett' ||
    initialTab === 'torrserver' ||
    initialTab === 'files'
      ? initialTab
      : rememberedTab;
  let previousTab: Tab = tab; // куда вернуться из настроек
  let settingsTab: 'sources' | 'playback' | 'scrobble' | 'files' | 'general' = 'sources';

  // новое окно — новый проход по папке: файлы могли появиться после прошлого
  libraryState = 'idle';
  libraryMatches = [];
  libraryKey = '';

  const rememberView = (): void => {
    if (tab !== 'jackett' && tab !== 'sites' && tab !== 'torrserver' && tab !== 'files') return;
    // «Автопоиск» — действие, а не вид: при открытии окна сеть должна молчать
    saveView(viewId, { tab, filters: { ...filters, go: filters.go === 'auto' ? 'all' : filters.go } });
  };

  // выбор альтернативного названия и абсолютная нумерация — как в старом скрипте
  let absoluteNumber = 0;
  let useAbsolute = !!info.episode && savedView?.options?.absolute === true;
  // год из TMDB, если в slug и заголовке карточки его не было
  let catalogYear = '';
  // по умолчанию год включён у фильмов и выключен у сериалов
  let includeYear =
    typeof savedView?.options?.year === 'boolean'
      ? savedView.options.year
      : info.kind === 'movie';
  // сколько серии оставлять в запросе: full | season | title
  let scope: QueryScope = savedView?.options?.scope ?? 'full';
  let normalizeOn = savedView?.options?.normalize === true;
  // трогал ли человек настройки поиска в этом окне; сохранённые — уже выбор
  let scopeTouched = !!savedView?.options;
  // «только название» включили мы сами, заходя на Sites; уходя с неё — вернуть
  let autoTitleScope = false;
  let order: SortOrder = savedView?.options?.order ?? 'seeds';
  let lastItems: JackettRelease[] | null = null;
  // последний список TorrServer: настройки поиска фильтруют его без запроса к серверу
  let lastTorrents: Torrent[] = [];
  let searchRunning = false;
  let lastQuery = '';
  let torrentBusy = false;

  if (!info.episode) {
    absoluteToggle.disabled = true;
    absoluteToggle.closest('.tjx-opts-row')?.classList.add('tjx-hidden');
    scopeSeasonToggle.disabled = true;
    scopeTitleToggle.disabled = true;
  }

  let titles: string[] = [info.title];

  const fillAliases = (next: string[], keep: string): void => {
    // одно название приходит из памяти, карточки и каталога: в списке оно стоит
    // один раз, иначе дропдаун отмечает выбранными все копии
    titles = uniqueTitles(next);
    // своё название (введённое или сохранённое) остаётся в списке даже без каталога
    const key = titleKey(keep);
    if (keep && !titles.some((title) => titleKey(title) === key)) titles = [keep, ...titles];

    aliasSelect.setOptions(titles.map((title) => ({ value: title, label: title })));
    aliasSelect.setDisabled(titles.length < 2);
    const active = titles.find((title) => titleKey(title) === key);
    aliasSelect.setValue(active || titles[0] || info.title);
  };

  const currentAlias = (): string => aliasSelect.getValue() || info.title;

  const resolvedYear = (): string => String(info.year || catalogYear || '').trim();

  /** Название без сезона, серии и года. */
  const titleQuery = (): string =>
    normalizeOn ? normalizeTitle(currentAlias()) || currentAlias() : currentAlias();

  /** Запрос для вкладки «Сайты»: название и год, если он включён. */
  const sitesQuery = (): string =>
    composeQuery({
      title: titleQuery(),
      kind: info.kind,
      year: resolvedYear(),
      scope: 'title',
      includeYear
    });

  /** Полный запрос для Jackett и TorrServer: название, сезон, серия, год. */
  const fullQuery = (): string =>
    composeQuery({
      title: titleQuery(),
      kind: info.kind,
      season: info.season,
      episode: info.episode,
      year: resolvedYear(),
      absolute: useAbsolute && absoluteNumber ? absoluteNumber : undefined,
      scope,
      includeYear
    });

  /**
   * В поле — то, что ищет текущая вкладка: Jackett и TorrServer полный запрос,
   * база сайтов — название (и год, если включён в настройках поиска).
   */
  const syncInput = (): void => {
    input.value = tab === 'jackett' || tab === 'torrserver' ? fullQuery() : sitesQuery();
  };

  const rebuild = (): void => {
    syncInput();

    // правка запроса флагами — тоже ручная правка: автоподстановка названий её не перетирает
    queryTouched = true;
  };

  /**
   * Новые настройки поиска: поле пересобирается, а открытая вкладка сразу
   * пересобирает выдачу. TorrServer фильтрует уже загруженный список — новый
   * запрос к серверу не нужен; сайтам ссылки считаются от поля.
   */
  const applySearch = (): void => {
    rebuild();

    if (tab === 'sites') refreshSiteLinks();
    else if (tab === 'torrserver' && (lastTorrents.length || !torrentBusy)) {
      showTorrents(lastTorrents, false);
    }
  };

  const storedAlias = loadAlias(viewId);
  fillAliases(storedAlias ? [storedAlias, info.title] : [info.title], storedAlias || info.title);

  /** Название, набранное в поле, становится alias карточки и запоминается. */
  const adoptAlias = (value: string): void => {
    const title = value.trim();
    if (!title || title === currentAlias() || title === sitesQuery()) return;

    if (titles.includes(title)) aliasSelect.setValue(title);
    else fillAliases([title, ...titles], title);

    saveAlias(viewId, title);
    queryTouched = true;
  };

  /**
   * Поиск по текущей вкладке. Jackett и TorrServer ищут по полю как есть:
   * там лежит полный запрос, и запоминать его названием нельзя. Sites
   * ищет только название, поэтому набранное становится названием карточки.
   */
  const searchNow = (): void => {
    if (tab === 'sites') {
      adoptAlias(input.value);
      renderSites();
      return;
    }

    render();
  };

  const isAbsolute = (): boolean => absoluteToggle.getAttribute('aria-checked') === 'true';

  const setAbsolute = (value: boolean): void => {
    useAbsolute = !!value;
    absoluteToggle.setAttribute('aria-checked', value ? 'true' : 'false');
    absoluteToggle.classList.toggle('is-on', !!value);
  };

  setAbsolute(useAbsolute);

  absoluteToggle.addEventListener('click', () => {
    setAbsolute(!isAbsolute());
    applySearch();
    rememberOptions();
  });

  const syncYearToggle = (): void => {
    const year = resolvedYear();
    yearToggle.disabled = !year;
    const on = includeYear && !!year;
    yearToggle.setAttribute('aria-checked', on ? 'true' : 'false');
    yearToggle.classList.toggle('is-on', on);
    if (year) yearToggle.title = year;
    else yearToggle.removeAttribute('title');
  };

  syncYearToggle();

  yearToggle.addEventListener('click', () => {
    if (!resolvedYear()) return;
    includeYear = !includeYear;
    syncYearToggle();
    applySearch();
    rememberOptions();
  });

  // «без номера серии» и «только название» — взаимоисключающие
  const setScope = (next: typeof scope): void => {
    scope = next;
    const pairs: [HTMLButtonElement, boolean][] = [
      [scopeSeasonToggle, next === 'season'],
      [scopeTitleToggle, next === 'title']
    ];

    for (const [toggle, on] of pairs) {
      toggle.setAttribute('aria-checked', on ? 'true' : 'false');
      toggle.classList.toggle('is-on', on);
    }
  };

  setScope(scope);

  /**
   * Настройки поиска пишутся в вид названия только явным выбором человека:
   * автоподстановка «только название» на Sites остаётся видом вкладки.
   */
  function rememberOptions(): void {
    if (tab === 'settings') return;

    saveView(viewId, {
      tab,
      filters: { ...filters, go: filters.go === 'auto' ? 'all' : filters.go },
      options: {
        order,
        scope: scopeTouched ? scope : 'full',
        normalize: normalizeOn,
        absolute: useAbsolute,
        year: includeYear
      }
    });
  }

  // окно открылось сразу на Sites (вкладка запомнилась) — по умолчанию только
  // название; явно сохранённые «без серии»/«только название» главнее
  const savedScope = savedView?.options?.scope;
  if (tab === 'sites' && savedScope !== 'season' && savedScope !== 'title') {
    setScope('title');
    autoTitleScope = true;
  }

  scopeSeasonToggle.addEventListener('click', () => {
    scopeTouched = true;
    autoTitleScope = false;
    setScope(scope === 'season' ? 'full' : 'season');
    applySearch();
    rememberOptions();
  });

  scopeTitleToggle.addEventListener('click', () => {
    scopeTouched = true;
    autoTitleScope = false;
    setScope(scope === 'title' ? 'full' : 'title');
    applySearch();
    rememberOptions();
  });

  normalizeButton.setAttribute('aria-pressed', normalizeOn ? 'true' : 'false');
  normalizeButton.classList.toggle('is-active', normalizeOn);

  normalizeButton.addEventListener('click', () => {
    normalizeOn = !normalizeOn;
    normalizeButton.setAttribute('aria-pressed', normalizeOn ? 'true' : 'false');
    normalizeButton.classList.toggle('is-active', normalizeOn);
    applySearch();
    rememberOptions();
  });

  const closeOpts = (): void => {
    optsPanel.hidden = true;
    optsPanel.style.position = '';
    optsPanel.style.top = '';
    optsPanel.style.right = '';
    optsPanel.style.maxHeight = '';
    optsButton.setAttribute('aria-expanded', 'false');
    optsButton.classList.remove('is-active');
    block.classList.remove('is-opts');
  };

  /**
   * Настройки поиска и копирование нужны всем вкладкам с поиском: на TorrServer
   * в поле теперь тот же полный запрос, что и в Jackett. У «Локальных файлов»
   * поиска нет — там кнопки настроек и копирования скрыты, а поповер закрыт.
   * На Sites кнопка поиска не нужна: ссылки сайтов совпадают с полем.
   */
  const applyChrome = (): void => {
    const copyTools = tab !== 'files';
    const searchSettings = tab !== 'files';
    copyButton.classList.toggle('tjx-hidden', !copyTools);
    optsButton.classList.toggle('tjx-hidden', !searchSettings);
    searchButton.classList.toggle('tjx-hidden', tab === 'sites' || tab === 'files');
    if (!searchSettings) closeOpts();
  };

  const toggleOpts = (): void => {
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
  pick(shell, '.tjx-opts-x').addEventListener('click', closeOpts);

  // альтернативные названия подгружаются после открытия окна; ручная правка
  // запроса важнее — её не перетираем
  const refreshAliases = (): void => {
    if (!info.slug && !info.title) return;

    loadAlternatives(info)
      .then((data) => {
        if (!document.body.contains(shell)) return;

        absoluteNumber = data.absolute;
        catalogYear = data.year;
        syncYearToggle();

        // название из каталога уточняет пунктуацию и регистр заголовка из slug
        // («Jojo S Bizarre Adventure» → «JoJo's Bizarre Adventure»)
        const main = pickCatalogTitle(info.title, data.primary) || info.title;
        const current = currentAlias();
        fillAliases(
          [main, ...mergeTitles(main, data.titles)],
          current === info.title ? main : current
        );

        // ни одного названия из каталога: нет ключа TMDB или источник не ответил —
        // подсказка объясняет, почему список пуст
        if (!data.primary && data.titles.length === 0) aliasButton.title = t('alias.unavailable');
        else aliasButton.removeAttribute('title');

        // каталог уточнил название — открытая вкладка сразу пересобирает выдачу
        if (!queryTouched) applySearch();
      })
      .catch((error: unknown) => {
        const detail = error instanceof Error ? error.stack || error.message : String(error);
        console.warn('[wna-next] aliases:', detail);
        aliasButton.title = t('alias.unavailable');
      });
  };

  refreshAliases();

  input.value = tab === 'jackett' || tab === 'torrserver' ? fullQuery() : sitesQuery();
  input.addEventListener('input', () => {
    queryTouched = true;
    // на Sites кнопки поиска нет: ссылки сайтов идут за введённым названием
    if (tab !== 'sites') return;

    refreshSiteLinks();

    // «Автопоиск» привязан к запросу: дождаться конца набора и проверить заново.
    // Короче двух букв не ищем — иначе каждый первый символ бьёт по сотне сайтов.
    if (filters.go === 'auto') {
      window.clearTimeout(presenceTimer);
      presenceTimer = window.setTimeout(() => {
        if (tab !== 'sites' || filters.go !== 'auto') return;
        if (input.value.trim().length < 2) return;
        presenceRun = null;
        renderSitesBody();
      }, 900);
    }
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') searchNow();
    if (event.key === 'Escape') closePanel();
  });

  // кнопка рядом с полем: в Jackett ищет полный запрос, в TorrServer и Sites — название
  searchButton.addEventListener('click', () => searchNow());

  // Clipboard API работает только в secure context; запасной путь — execCommand
  const copyText = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // ниже — старый способ, он же нужен, если API нет
    }

    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();

    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }

    field.remove();
    return copied;
  };

  pick(shell, '.tjx-copy-btn').addEventListener('click', () => {
    const text = input.value.trim();
    if (!text) {
      input.focus();
      input.select();
      return;
    }

    void copyText(text).then((copied) => {
      if (!copied) {
        // буфер недоступен — выделяем строку, её можно скопировать вручную
        input.focus();
        input.select();
        return;
      }

      toast(t('common.copied'));
    });
  });

  shell.addEventListener('click', (event) => {
    const target = event.target as Element;
    if (target === shell) {
      closePanel();
      return;
    }

    if (!target.closest('.tjx-opts') && !target.closest('.tjx-opts-btn')) closeOpts();

    if (!target.closest('.tjx-ms')) {
      shell.querySelectorAll('.tjx-ms.is-open').forEach((element) => {
        element.classList.remove('is-open');
        const trigger = element.querySelector('.tjx-dd__button');
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
      });
    }
  });

  escHandler = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;

    if (!optsPanel.hidden) {
      event.stopPropagation();
      closeOpts();
      return;
    }

    event.stopPropagation();
    closePanel();
  };
  document.addEventListener('keydown', escHandler, true);

  shell.querySelectorAll<HTMLButtonElement>('.tjx-tab').forEach((button) => {
    button.addEventListener('click', () => {
      const next = button.dataset.tab as Tab;
      if (tab === next) return;

      // правка названия на Sites — новый alias карточки. В Jackett и TorrServer
      // в поле лежит полный запрос (с сезоном и серией), и сохранять его как
      // название нельзя: серия попадёт в заголовок и в поиск каталога
      if (tab === 'sites') adoptAlias(input.value);

      // «только название», включённое нами на Sites, не должно менять запрос Jackett
      if (tab === 'sites' && autoTitleScope) {
        setScope('full');
        autoTitleScope = false;
      }

      tab = next;

      // Sites ищет только название: тугл включается по умолчанию, пока его не трогали
      if (tab === 'sites' && !scopeTouched) {
        setScope('title');
        autoTitleScope = true;
      }

      syncInput();
      applyChrome();
      rememberView();
      render();
    });
  });

  external.addEventListener('click', openDashboard);

  pick(shell, '.tjx-gear').addEventListener('click', () => {
    if (tab === 'settings') {
      tab = previousTab;
      render();
      return;
    }

    previousTab = tab;
    tab = 'settings';
    render();
  });

  function setStatus(text: string, kind?: string): void {
    status.textContent = text || '';
    status.dataset.kind = kind || '';
  }

  function tabTitle(next: Tab): string {
    if (next === 'torrserver') return t('tabs.torrserver');
    if (next === 'files') return t('tabs.files');
    if (next === 'sites') return t('tabs.sites');
    if (next === 'settings') return t('common.settings');
    return 'Jackett';
  }

  function setTab(next: Tab): void {
    tab = next;
    stopTorrentTimer();
    closeOpts();
    block.dataset.tab = next;
    screenTitle.textContent = tabTitle(next);
    queryCaption.textContent = next === 'sites' ? t('alias.title') : t('search.queryLabel');
    shell.querySelectorAll<HTMLElement>('.tjx-tab').forEach((button) => {
      const active = button.dataset.tab === next;
      const label = tabTitle(button.dataset.tab as Tab);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-current', active ? 'page' : 'false');
      button.setAttribute('aria-label', label);
      const text = button.querySelector('.tjx-tab-label');
      if (text) text.textContent = label;
    });
    const gear = pick<HTMLButtonElement>(shell, '.tjx-gear');
    gear.classList.toggle('is-active', next === 'settings');
    gear.setAttribute('aria-current', next === 'settings' ? 'page' : 'false');
    gear.title = t('common.settings');
    gear.setAttribute('aria-label', t('common.settings'));
    const gearLabel = gear.querySelector('.tjx-gear-label');
    if (gearLabel) gearLabel.textContent = t('common.settings');
    external.style.display = next === 'jackett' ? '' : 'none';
    sourcesRow.hidden = true;
    count.textContent = '';
    setStatus('');
    body.innerHTML = '';
  }

  function render(): void {
    setTab(tab);

    if (tab === 'jackett') renderJackett();
    else if (tab === 'torrserver') renderTorrserver();
    else if (tab === 'files') renderFiles();
    else if (tab === 'sites') renderSites();
    else renderSettings();
  }

  // ---------- мультивыбор сайтов ----------

  let multiChosen = new Set<string>(state.excluded);

  const multiSelection = (): string[] => Array.from(multiChosen);

  function multiSelectField(label: string, hintText: string): HTMLElement {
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

    const valueNode = document.createElement('span');
    valueNode.className = 'tjx-dd__value';

    const chevron = document.createElement('span');
    chevron.className = 'tjx-dd__chevron';
    chevron.setAttribute('aria-hidden', 'true');

    button.append(valueNode, chevron);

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

    const filtered: { option: HTMLElement; haystack: string }[] = [];
    let floating: FloatingApi | null = null;

    const applyFilter = (): void => {
      const needle = query.value.trim().toLowerCase();
      for (const { option, haystack } of filtered) {
        option.classList.toggle('is-filtered', needle.length > 0 && !haystack.includes(needle));
      }
      list.scrollTop = 0;
      if (floating) floating.place();
    };

    query.addEventListener('input', applyFilter);

    const paint = (): void => {
      const size = multiChosen.size;
      valueNode.textContent = size
        ? t('settings.excludedCount', { n: size })
        : t('settings.excludedNone');
      button.classList.toggle('is-filled', size > 0);
    };

    const sortedSites: Site[] = [...ALL_SITES].sort((a, b) => a.name.localeCompare(b.name));

    for (const site of sortedSites) {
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

      option.append(box, name, meta);
      list.appendChild(option);

      filtered.push({
        option,
        haystack: (site.name + ' ' + (LANG_TITLES[site.lang] || site.lang) + ' ' + site.cat).toLowerCase()
      });
    }

    const close = (): void => {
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

    function onDocumentPointer(event: PointerEvent): void {
      if (!select.isConnected) {
        close();
        return;
      }
      if (select.contains(event.target as Node) || list.contains(event.target as Node)) return;
      close();
    }

    const open = (): void => {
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

    query.addEventListener('keydown', (event: KeyboardEvent) => {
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

    list.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
      button.focus({ preventScroll: true });
    });

    paint();

    select.append(button, list);

    const wrap = document.createElement('div');
    wrap.appendChild(field);
    field.append(caption, select);

    const hint = document.createElement('p');
    hint.className = 'tjx-hint';
    hint.textContent = hintText;
    wrap.appendChild(hint);

    return wrap;
  }

  // ---------- настройки ----------

  // ---------- локальная папка ----------

  /** Пара «сезон/серия» или фильм: под этот ключ считается совпадение. */
  function librarySignature(): string {
    return [info.kind, info.slug || info.title, info.season, info.episode].join('|');
  }

  /** Совпадения для этой карточки: id берём у Trakt/TMDB, сверяем с индексом. */
  async function collectLibrary(preloaded?: LibraryIndex | null): Promise<void> {
    const key = librarySignature();
    libraryKey = key;
    libraryState = 'reading';
    libraryMatches = [];

    // снимок читаем, только если свежий проход невозможен (нет разрешения)
    const fresh = preloaded !== undefined ? preloaded : await refreshLibrary();
    if (libraryKey !== key) return;
    const index = fresh ?? (await loadLibrary());
    if (libraryKey !== key) return;
    if (index) {
      libraryIndex = index;
      libraryLoaded = true;
    }
    if (!index) {
      libraryState = 'ready';
      return;
    }

    try {
      const ids = await loadIds({
        title: info.title,
        slug: info.slug,
        kind: info.kind,
        season: info.season,
        episode: info.episode,
        year: info.year
      });
      if (libraryKey !== key) return;
      libraryMatches = matchLibrary(
        index,
        {
          ids: { tmdb: ids.tmdb, imdb: ids.imdb },
          title: info.title,
          kind: info.kind,
          season: info.season,
          episode: info.episode
        },
        200
      );
      libraryState = 'ready';
    } catch {
      if (libraryKey !== key) return;
      libraryState = 'no-ids';
    }
  }

  /** Загрузчик вкладки: пока читается IndexedDB и идут id, окно не пустует. */
  function libraryLoader(): HTMLElement {
    const loader = document.createElement('div');
    loader.className = 'tjx-presence';

    const spinner = document.createElement('span');
    spinner.className = 'tjx-spinner';

    const label = document.createElement('span');
    label.className = 'tjx-presence-text';
    label.textContent = t('files.reading');

    loader.append(spinner, label);
    return loader;
  }

  /** Строка файла: путь копируется, открыть его из браузера нельзя. */
  function fileRow(file: LibraryFile): HTMLElement {
    const row = document.createElement('div');
    row.className = 'tjx-file';

    const head = document.createElement('div');
    head.className = 'tjx-file-head';

    const name = document.createElement('span');
    name.className = 'tjx-file-name';
    name.textContent = file.name;

    const meta = document.createElement('span');
    meta.className = 'tjx-file-meta';
    meta.textContent =
      file.kind === 'episode'
        ? t('files.episode', { season: file.season ?? 0, episode: file.episode ?? 0 })
        : t('files.movie');

    if (file.art) {
      const art = document.createElement('img');
      art.className = 'tjx-file-art';
      art.alt = '';
      art.loading = 'lazy';
      art.referrerPolicy = 'no-referrer';
      art.src = file.art;
      art.addEventListener('error', () => art.remove());
      head.append(art);
    }

    head.append(name, meta);

    const path = document.createElement('button');
    path.type = 'button';
    path.className = 'tjx-file-path';
    path.textContent = file.path;
    path.title = t('files.copy');
    path.addEventListener('click', () => {
      void copyText(file.path).then((copied) => {
        toast(copied ? t('files.copied') : t('status.libraryCopyFailed'));
      });
    });

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'tjx-act';
    play.innerHTML = PLAY_ICON;
    play.title = t('files.playIn', { player: state.player === 'vlc' ? 'VLC' : 'mpv' });
    play.setAttribute('aria-label', play.title);
    play.addEventListener('click', () => playFile(file));

    const inner = document.createElement('div');
    inner.className = 'tjx-file-inner';
    inner.append(path, play);
    row.append(head, inner);
    return row;
  }

  /** Вкладка «Файлы»: что нашлось в выбранной папке под эту карточку. */
  /** Строка «Плеер»: программа, которую запускает обработчик схемы. */
  function playerLine(): HTMLElement {
    const row = document.createElement('p');
    row.className = 'tjx-files-player';

    const label = document.createElement('span');
    label.textContent = t('files.player');

    const value = document.createElement('button');
    value.type = 'button';
    value.className = 'tjx-link';
    value.textContent = state.playerPath || t('files.playerAuto');
    value.title = t('files.playerEdit');
    value.addEventListener('click', () => {
      settingsTab = 'files';
      previousTab = 'files';
      tab = 'settings';
      render();
      setTimeout(() => {
        const field = body.querySelector<HTMLInputElement>('input[name="playerPath"]');
        field?.focus();
        field?.select();
      }, 0);
    });

    row.append(label, value);
    return row;
  }

  /**
   * Открыть файл системным плеером. Заданный путь к папке даёт абсолютный
   * target; без него обработчик ищет папку по имени и складывает путь сам.
   */
  function playFile(file: LibraryFile): void {
    const target = state.folderPath ? playerTarget(state.folderPath, file.path) : '';
    const root = target ? '' : libraryIndex ? libraryIndex.root : '';
    const sessionId = createScrobbleSessionId();
    window.open(
      launchUrl(state.player, target || file.path, root, state.playerPath, '', sessionId),
      '_self'
    );
    startScrobbling(sessionId, playerLabel(info, file.name));
  }

  /**
   * Регистрирует новый независимый сеанс скробблинга в менеджере вкладки:
   * помощник wna-scrobbler отдаёт состояние конкретного плеера по `?session=`,
   * а запросы в Trakt идут из браузера без обрыва остальных сеансов.
   */
  function startScrobbling(sessionId: string, label = ''): void {
    if (!state.scrobbleEnabled) return;
    if (!scrobblePayload(info, 1)) return;

    if (!state.scrobbleClientId.trim() || !loadToken()) {
      if (!scrobbleNotConnectedShown) {
        scrobbleNotConnectedShown = true;
        toast(t('scrobble.notConnected'));
      }
      return;
    }
    scrobbleNotConnectedShown = false;
    scrobbleManager.start(sessionId, info, label);
  }

  /** «Пересканировать» во вкладке «Файлы»: разрешение берётся из этого клика. */
  async function rescanFolder(): Promise<void> {
    const index = await rescanLibrary();
    if (!index) {
      toast(t('status.libraryDenied'));
      return;
    }
    libraryIndex = index;
    libraryLoaded = true;
    libraryState = 'reading';
    libraryMatches = [];
    renderFiles();
    await collectLibrary(index);
    if (tab === 'files' && document.body.contains(shell)) renderFiles();
  }

  function renderFiles(): void {
    setStatus('', '');
    count.textContent = '';
    body.innerHTML = '';

    const box = document.createElement('div');
    box.className = 'tjx-files';
    body.appendChild(box);

    if (!libraryAvailable()) {
      const hint = document.createElement('p');
      hint.className = 'tjx-hint';
      hint.textContent = t('status.libraryUnsupported');
      box.appendChild(hint);
      return;
    }

    if (libraryState === 'idle' || libraryState === 'reading') {
      box.appendChild(libraryLoader());
      if (libraryState === 'idle') {
        libraryState = 'reading';
        void collectLibrary().then(() => {
          if (tab === 'files' && document.body.contains(shell)) renderFiles();
        });
      }
      return;
    }

    if (!libraryIndex) {
      const hint = document.createElement('p');
      hint.className = 'tjx-hint';
      hint.textContent = t('files.noFolder');

      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'tjx-btn tjx-btn-primary';
      open.textContent = t('files.openSettings');
      open.addEventListener('click', () => {
        previousTab = 'files';
        tab = 'settings';
        render();
      });

      box.append(hint, open);
      return;
    }

    const folder = document.createElement('p');
    folder.className = 'tjx-files-folder';
    folder.textContent = tp('count.files', libraryIndex.files.length) + ' · ' + libraryIndex.root;

    const top = document.createElement('div');
    top.className = 'tjx-files-top';

    const rescan = document.createElement('button');
    rescan.type = 'button';
    rescan.className = 'tjx-btn';
    rescan.textContent = t('settings.libraryRescan');
    rescan.addEventListener('click', () => {
      rescan.disabled = true;
      void rescanFolder();
    });

    top.append(folder, rescan);
    box.appendChild(top);
    box.appendChild(playerLine());

    if (libraryState === 'no-ids') {
      const hint = document.createElement('p');
      hint.className = 'tjx-hint';
      hint.textContent = t('files.noIds');
      box.appendChild(hint);
      return;
    }

    if (!libraryMatches.length) {
      const empty = document.createElement('p');
      empty.className = 'tjx-hint';
      empty.textContent = t('files.none', { title: info.title });
      box.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'tjx-file-list';
    for (const file of libraryMatches) list.appendChild(fileRow(file));
    box.appendChild(list);

    count.textContent = tp('count.files', libraryMatches.length);
    setStatus(t('files.byIds'), 'ok');
  }

  /** Блок настроек: папка, статус индекса и кнопки. */
  function librarySection(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'tjx-field tjx-library-field';

    const caption = document.createElement('span');
    caption.className = 'tjx-library-caption';
    caption.textContent = t('settings.library');

    const status = document.createElement('p');
    status.className = 'tjx-hint';
    status.textContent = t('settings.libraryEmpty');

    // без File System Access снимок обновляется только новым выбором папки
    const rescanHint = document.createElement('p');
    rescanHint.className = 'tjx-hint';
    rescanHint.textContent = t('settings.libraryRescanHint');
    rescanHint.hidden = librarySupported();

    const folderPath = document.createElement('input');
    folderPath.className = 'tjx-input';
    folderPath.type = 'text';
    folderPath.name = 'folderPath';
    folderPath.value = state.folderPath;
    folderPath.placeholder = t('settings.folderPathPlaceholder');
    folderPath.spellcheck = false;

    const folderCaption = document.createElement('span');
    folderCaption.className = 'tjx-library-caption';
    folderCaption.textContent = t('settings.folderPath');

    const folderHint = document.createElement('p');
    folderHint.className = 'tjx-hint';
    folderHint.textContent = t('settings.folderPathHint');

    const playerCaption = document.createElement('span');
    playerCaption.className = 'tjx-library-caption';
    playerCaption.textContent = t('settings.playerPath');

    const playerPath = document.createElement('input');
    playerPath.className = 'tjx-input';
    playerPath.type = 'text';
    playerPath.name = 'playerPath';
    playerPath.value = state.playerPath;
    playerPath.placeholder = t('settings.playerPathPlaceholder');
    playerPath.spellcheck = false;

    const playerPathHint = document.createElement('p');
    playerPathHint.className = 'tjx-hint';
    playerPathHint.textContent = t('settings.playerPathHint');

    const playerPathNote = document.createElement('p');
    playerPathNote.className = 'tjx-hint';
    playerPathNote.textContent = t('settings.playerPathNote');

    const actions = document.createElement('div');
    actions.className = 'tjx-library-actions';

    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'tjx-btn tjx-btn-primary';
    choose.textContent = t('settings.libraryChoose');

    const rescan = document.createElement('button');
    rescan.type = 'button';
    rescan.className = 'tjx-btn';
    rescan.textContent = t('settings.libraryRescan');
    rescan.disabled = true;

    const forget = document.createElement('button');
    forget.type = 'button';
    forget.className = 'tjx-btn';
    forget.textContent = t('settings.libraryForget');
    forget.disabled = true;

    const paint = (index: LibraryIndex | null): void => {
      if (!index) {
        status.textContent = t('settings.libraryEmpty');
        forget.disabled = true;
        return;
      }
      const date = new Date(index.scannedAt).toLocaleDateString();
      status.textContent = t('settings.libraryReady', {
        folder: index.root,
        count: index.files.length,
        date
      });
      if (index.truncated) status.textContent += ' · ' + t('settings.libraryTruncated');
      forget.disabled = false;
    };

    const busy = (text: string, on: boolean): void => {
      choose.disabled = on;
      rescan.disabled = on;
      forget.disabled = on || !libraryIndex;
      choose.textContent = on ? text : t('settings.libraryChoose');
    };

    const adopt = (index: LibraryIndex): void => {
      libraryIndex = index;
      libraryLoaded = true;
      // ключ и состояние сбрасываем: совпадение пересчитается на вкладке «Файлы»
      libraryKey = '';
      libraryState = 'idle';
      libraryMatches = [];
      paint(index);
      if (tab === 'files') render();
    };

    const runScan = (pick: boolean): void => {
      if (!libraryAvailable()) {
        toast(t('status.libraryUnsupported'));
        return;
      }

      busy(t('settings.libraryScanning'), true);
      status.textContent = t('settings.libraryScanning', { n: 0 });

      // без File System Access папку каждый раз выбирают полем заново
      const start = pick || !librarySupported() ? pickLibraryFolder : rescanLibrary;
      void start((count: number) => {
        status.textContent = t('settings.libraryScanning', { n: count });
      })
        .then((index) => {
          if (!index) {
            toast(t('status.libraryDenied'));
            return;
          }
          adopt(index);
          toast(t('settings.librarySaved'));
        })
        .catch((error: unknown) => {
          if ((error as Error).name !== 'AbortError') toast(t('status.libraryDenied'));
        })
        .finally(() => {
          busy(t('settings.libraryScanning'), false);
          rescan.disabled = !libraryIndex;
        });
    };

    choose.addEventListener('click', () => runScan(true));
    rescan.addEventListener('click', () => runScan(false));
    forget.addEventListener('click', () => {
      void forgetLibrary().then(() => {
        libraryIndex = null;
        libraryLoaded = true;
        libraryMatches = [];
        libraryKey = '';
        libraryState = 'idle';
        paint(null);
        toast(t('settings.libraryForgotten'));
        if (tab === 'files') render();
      });
    });

    actions.append(choose, rescan, forget);
    const group = (...nodes: HTMLElement[]): HTMLElement => {
      const box = document.createElement('div');
      box.className = 'tjx-library-group';
      box.append(...nodes);
      return box;
    };

    wrap.append(
      caption,
      status,
      rescanHint,
      actions,
      group(folderCaption, folderPath, folderHint),
      group(playerCaption, playerPath, playerPathHint, playerPathNote)
    );

    void (async () => {
      const index = await loadLibrary();
      if (index) {
        libraryIndex = index;
        libraryLoaded = true;
        paint(index);
        rescan.disabled = !(await hasLibraryFolder());
      }
    })();

    return wrap;
  }

  function renderSettings(): void {
    setStatus('', '');

    const form = document.createElement('form');
    form.className = 'tjx-settings';
    form.autocomplete = 'off';

    const field = (
      label: string,
      name: string,
      type: string,
      value: string,
      placeholder?: string
    ): HTMLElement => {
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

      wrap.append(caption, input);
      return wrap;
    };

    // логический блок: подпись, поле и его подсказка держатся вместе
    const group = (...nodes: HTMLElement[]): HTMLElement => {
      const box = document.createElement('div');
      box.className = 'tjx-settings-group';
      box.append(...nodes);
      return box;
    };

    // ---- источники: Jackett и ключи каталогов ----
    const sources = document.createElement('div');
    sources.className = 'tjx-settings-pane';
    sources.dataset.pane = 'sources';

    sources.appendChild(
      field(t('settings.address'), 'base', 'text', state.base, 'http://127.0.0.1:9117')
    );
    sources.appendChild(
      field(t('settings.key'), 'key', 'password', state.key, t('settings.keyPlaceholder'))
    );

    const keysHint = document.createElement('p');
    keysHint.className = 'tjx-hint';
    keysHint.textContent = t('settings.keysHint');

    sources.appendChild(
      group(field(t('settings.tmdbKey'), 'tmdbKey', 'password', state.tmdbKey, ''), keysHint)
    );

    // ---- воспроизведение: TorrServer и плеер ----
    const playback = document.createElement('div');
    playback.className = 'tjx-settings-pane';
    playback.dataset.pane = 'playback';

    let playerValue = state.player;
    const playerWrap = document.createElement('div');
    playerWrap.className = 'tjx-field tjx-field-player';

    const playerCaption = document.createElement('span');
    playerCaption.textContent = t('settings.player');

    const playerPick = createDropdown({
      name: 'player',
      ariaLabel: t('settings.player'),
      options: [
        { value: 'mpv', label: 'mpv' },
        { value: 'vlc', label: 'VLC' }
      ],
      value: playerValue,
      onChange: (kind) => {
        playerValue = kind === 'vlc' ? 'vlc' : 'mpv';
      }
    });

    playerWrap.append(playerCaption, playerPick.element);
    const torrHint = document.createElement('p');
    torrHint.className = 'tjx-hint';
    torrHint.textContent = t('settings.torrserverHint');

    const playerHint = document.createElement('p');
    playerHint.className = 'tjx-hint';
    playerHint.textContent = t('settings.playerHint');

    playback.append(
      group(
        field(
          t('settings.torrserver'),
          'torrserver',
          'text',
          state.torrserver,
          'http://127.0.0.1:8090'
        ),
        torrHint
      ),
      group(playerWrap, playerHint)
    );

    // ---- локальная папка ----
    const files = document.createElement('div');
    files.className = 'tjx-settings-pane';
    files.dataset.pane = 'files';
    files.appendChild(librarySection());

    // ---- общее: язык и стартовая вкладка ----
    const general = document.createElement('div');
    general.className = 'tjx-settings-pane';
    general.dataset.pane = 'general';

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
    general.appendChild(langWrap);

    let defaultTabValue = state.defaultTab;
    const defaultWrap = document.createElement('div');
    defaultWrap.className = 'tjx-field';
    const defaultCaption = document.createElement('span');
    defaultCaption.textContent = t('settings.defaultTab');
    const defaultPick = createDropdown({
      name: 'defaultTab',
      ariaLabel: t('settings.defaultTab'),
      options: [
        { value: 'auto', label: t('settings.defaultTabAuto') },
        { value: 'jackett', label: 'Jackett' },
        { value: 'sites', label: t('tabs.sites') },
        { value: 'torrserver', label: t('tabs.torrserver') },
        { value: 'files', label: t('tabs.files') }
      ],
      value: defaultTabValue,
      onChange: (value) => {
        defaultTabValue =
          value === 'jackett' ||
          value === 'sites' ||
          value === 'torrserver' ||
          value === 'files'
            ? value
            : 'auto';
      }
    });
    defaultWrap.append(defaultCaption, defaultPick.element);

    const defaultHint = document.createElement('p');
    defaultHint.className = 'tjx-hint';
    defaultHint.textContent = t('settings.defaultTabHint');
    general.appendChild(group(defaultWrap, defaultHint));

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
    const paintCheck = (): void => {
      checkToggle.setAttribute('aria-checked', checkOn ? 'true' : 'false');
      checkToggle.classList.toggle('is-on', checkOn);
    };
    paintCheck();

    checkToggle.addEventListener('click', () => {
      checkOn = !checkOn;
      paintCheck();
    });

    checkWrap.append(checkLabel, checkToggle);

    const checkHint = document.createElement('p');
    checkHint.className = 'tjx-hint';
    checkHint.textContent = t('settings.checkStatusHint');

    const hint = document.createElement('p');
    hint.className = 'tjx-hint';
    hint.textContent = t('settings.hint');

    sources.append(
      group(checkWrap, checkHint),
      multiSelectField(t('settings.excluded'), t('settings.excludedHint')),
      hint
    );

    // ---- скробблинг: авторизация Trakt и помощник плеера ----
    const scrobble = document.createElement('div');
    scrobble.className = 'tjx-settings-pane';
    scrobble.dataset.pane = 'scrobble';

    const GUIDE_URL =
      'https://github.com/MoonCellar-Team/mooncellar-userscripts/blob/main/scripts/wna-next/docs/install-player.md';

    const accountCaption = document.createElement('span');
    accountCaption.className = 'tjx-library-caption';
    accountCaption.textContent = t('settings.traktAccount');

    const accountStatus = document.createElement('p');
    accountStatus.className = 'tjx-hint';

    const clientField = field(
      t('settings.traktClientId'),
      'scrobbleClientId',
      'text',
      state.scrobbleClientId,
      ''
    );
    const clientInput = clientField.querySelector('input') as HTMLInputElement;
    clientInput.spellcheck = false;

    const clientHint = document.createElement('p');
    clientHint.className = 'tjx-hint';
    clientHint.textContent = t('settings.traktClientIdHint');

    const accountActions = document.createElement('div');
    accountActions.className = 'tjx-settings-actions-row';

    const createApp = document.createElement('button');
    createApp.type = 'button';
    createApp.className = 'tjx-btn';
    createApp.textContent = t('settings.traktCreateApp');

    const connect = document.createElement('button');
    connect.type = 'button';
    connect.className = 'tjx-btn tjx-btn-primary';
    connect.textContent = t('settings.traktConnect');

    const disconnect = document.createElement('button');
    disconnect.type = 'button';
    disconnect.className = 'tjx-btn';
    disconnect.textContent = t('settings.traktDisconnect');

    accountActions.append(createApp, connect, disconnect);

    const waitingBox = document.createElement('div');
    waitingBox.className = 'tjx-settings-group';
    waitingBox.hidden = true;

    const waiting = document.createElement('p');
    waiting.className = 'tjx-hint';

    const activation = document.createElement('button');
    activation.type = 'button';
    activation.className = 'tjx-btn';
    activation.textContent = t('settings.traktOpenActivation');
    activation.hidden = true;

    waitingBox.append(waiting, activation);

    let scrobbleToken = loadToken();
    let pending: PendingAuth | null = null;
    let authPopup: Window | null = null;
    let authTimer: number | null = null;
    let activationUrl = '';

    const paintAccount = (): void => {
      const expired =
        !!scrobbleToken && scrobbleToken.expiresAt > 0 && scrobbleToken.expiresAt < Date.now();

      if (scrobbleToken && !expired) {
        accountStatus.textContent = scrobbleToken.user
          ? t('settings.traktConnected', { user: scrobbleToken.user })
          : t('settings.traktConnectedPlain');
        connect.hidden = true;
        disconnect.hidden = false;
      } else {
        accountStatus.textContent = expired
          ? t('settings.traktExpired')
          : t('settings.traktNotConnected');
        connect.hidden = false;
        disconnect.hidden = !scrobbleToken;
      }
    };

    const closePopup = (): void => {
      authPopup?.close();
      authPopup = null;
    };

    const adoptToken = (token: TraktToken, clientId: string): void => {
      void fetchUserName(clientId, token.access).then((user) => {
        const next: TraktToken = { ...token, user: user || token.user };
        scrobbleToken = next;
        saveToken(next);
        stopWaiting();
        closePopup();
        paintAccount();
        toast(t('settings.traktConnectedToast'));
      });
    };

    const onAuthMessage = (event: MessageEvent): void => {
      if (!pending || event.origin !== AUTH_ORIGIN) return;

      const data = event.data as {
        source?: string;
        type?: string;
        state?: string;
        message?: string;
        token?: TraktToken;
      };
      if (!data || data.source !== AUTH_SOURCE || data.state !== pending.state) return;

      if (data.type === 'ready') {
        const { verifier, clientId, state: authState } = pending;
        const source = event.source as Window | null;
        source?.postMessage(
          {
            source: AUTH_SOURCE,
            type: 'authorize',
            state: authState,
            verifier,
            clientId,
            redirectUri: REDIRECT_URI
          },
          event.origin
        );
        return;
      }

      if (data.type === 'token' && data.token) {
        adoptToken(data.token, pending.clientId);
        return;
      }

      if (data.type === 'error') {
        waiting.textContent = t('settings.traktFailed', { error: data.message ?? '' });
        stopWaiting();
        closePopup();
      }
    };

    const clearAuth = (): void => {
      if (authTimer !== null) {
        window.clearTimeout(authTimer);
        authTimer = null;
      }
      pending = null;
      window.removeEventListener('message', onAuthMessage);
    };

    const stopWaiting = (): void => {
      clearAuth();
      waitingBox.hidden = true;
      connect.disabled = false;
    };

    createApp.addEventListener('click', () => {
      window.open('https://app.trakt.tv/settings/apps/api/new', '_blank', 'noopener');
    });

    connect.addEventListener('click', () => {
      const clientId = clientInput.value.trim();
      if (!clientId) {
        toast(t('settings.traktClientMissing'));
        clientInput.focus();
        return;
      }

      // client_id запоминаем сразу: токен привязывается к нему, и отзыв
      // должен пережить отмену формы
      setScrobbleClientId(clientId);

      // попап открывается синхронно в обработчике клика, иначе браузер
      // заблокирует окно; адрес подставляем, когда посчитан challenge
      const popup = window.open('about:blank', 'wna-trakt-auth');
      if (!popup) {
        toast(t('settings.traktPopupBlocked'));
        return;
      }

      clearAuth();
      window.addEventListener('message', onAuthMessage);
      authPopup = popup;
      connect.disabled = true;
      waitingBox.hidden = false;
      activation.hidden = true;
      waiting.textContent = t('settings.traktWaitingApproval');

      void (async () => {
        const verifier = randomString(64);
        const state = randomString(16);
        const challenge = await challengeFor(verifier);

        pending = { state, verifier, clientId };
        activationUrl = buildAuthorizeUrl(clientId, challenge, state);
        activation.hidden = false;
        popup.location.href = activationUrl;

        authTimer = window.setTimeout(() => {
          if (!pending) return;
          stopWaiting();
          closePopup();
          toast(t('settings.traktFlowExpired'));
        }, 5 * 60 * 1000);
      })().catch((error: unknown) => {
        stopWaiting();
        closePopup();
        toast(
          t('settings.traktFailed', {
            error: error instanceof Error ? error.message : String(error)
          })
        );
      });
    });

    activation.addEventListener('click', () => {
      if (activationUrl) authPopup = window.open(activationUrl, 'wna-trakt-auth');
    });

    disconnect.addEventListener('click', () => {
      const token = scrobbleToken;
      const clientId = clientInput.value.trim() || state.scrobbleClientId;

      scrobbleToken = null;
      clearToken();
      stopWaiting();
      closePopup();
      paintAccount();
      toast(t('settings.traktDisconnected'));

      if (token && clientId) void revokeToken(clientId, token.access);
    });

    panelDispose = (): void => {
      stopWaiting();
      closePopup();
    };

    const helperCaption = document.createElement('span');
    helperCaption.className = 'tjx-library-caption';
    helperCaption.textContent = t('settings.playerHelper');

    const helperHint = document.createElement('p');
    helperHint.className = 'tjx-hint';
    helperHint.textContent = t('settings.playerHelperHint');

    const guide = document.createElement('button');
    guide.type = 'button';
    guide.className = 'tjx-btn';
    guide.textContent = t('settings.playerHelperGuide');
    guide.addEventListener('click', () => window.open(GUIDE_URL, '_blank', 'noopener'));

    const scrobbleCaption = document.createElement('span');
    scrobbleCaption.className = 'tjx-library-caption';
    scrobbleCaption.textContent = t('settings.scrobbleToggle');

    const scrobbleToggle = document.createElement('button');
    scrobbleToggle.type = 'button';
    scrobbleToggle.className = 'tj-toggle';
    scrobbleToggle.setAttribute('role', 'switch');
    scrobbleToggle.setAttribute('aria-label', t('settings.scrobbleToggle'));
    scrobbleToggle.innerHTML =
      '<span class="tj-toggle__label">' + t('common.off') + '</span>' +
      '<span class="tj-toggle__knob"></span>' +
      '<span class="tj-toggle__label">' + t('common.on') + '</span>';

    const paintScrobbleToggle = (): void => {
      scrobbleToggle.setAttribute('aria-checked', state.scrobbleEnabled ? 'true' : 'false');
      scrobbleToggle.classList.toggle('is-on', state.scrobbleEnabled);
    };
    paintScrobbleToggle();

    scrobbleToggle.addEventListener('click', () => {
      setScrobbleEnabled(!state.scrobbleEnabled);
      paintScrobbleToggle();
      if (!state.scrobbleEnabled) void scrobbleManager.stopAll();
    });

    const scrobbleHint = document.createElement('p');
    scrobbleHint.className = 'tjx-hint';
    scrobbleHint.textContent = t('settings.scrobbleHint');

    scrobble.append(
      group(scrobbleCaption, scrobbleToggle, scrobbleHint),
      group(accountCaption, accountStatus),
      group(clientField, clientHint),
      accountActions,
      waitingBox,
      group(helperCaption, helperHint, guide)
    );

    paintAccount();

    // ---- панель вкладок настроек ----
    const panes: Array<[typeof settingsTab, HTMLElement]> = [
      ['sources', sources],
      ['playback', playback],
      ['scrobble', scrobble],
      ['files', files],
      ['general', general]
    ];
    const titles: Record<typeof settingsTab, string> = {
      sources: t('settings.tabSources'),
      playback: t('settings.tabPlayback'),
      scrobble: t('settings.tabScrobble'),
      files: t('settings.tabFiles'),
      general: t('settings.tabGeneral')
    };

    const tabBar = document.createElement('div');
    tabBar.className = 'tjx-settings-tabs';
    tabBar.setAttribute('role', 'tablist');

    const paintPanes = (): void => {
      for (const [name, pane] of panes) pane.hidden = name !== settingsTab;
      for (const button of Array.from(tabBar.children)) {
        const active = (button as HTMLElement).dataset.settings === settingsTab;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-selected', active ? 'true' : 'false');
      }
    };

    for (const [name] of panes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tjx-settings-tab';
      button.dataset.settings = name;
      button.textContent = titles[name];
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => {
        settingsTab = name;
        paintPanes();
        const first = panes.find(([key]) => key === name);
        first?.[1].querySelector('input')?.focus();
      });
      tabBar.appendChild(button);
    }

    const panesWrap = document.createElement('div');
    panesWrap.className = 'tjx-settings-panes';
    for (const [, pane] of panes) panesWrap.appendChild(pane);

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

    actions.append(save, cancel);

    form.append(tabBar, panesWrap, actions);

    form.addEventListener('submit', (event) => {
      event.preventDefault();

      const controls = form.elements as unknown as Record<string, HTMLInputElement>;

      setLang(langValue);
      setBase(controls.base.value);
      setKey(controls.key.value);
      setTmdbKey(controls.tmdbKey.value);
      setExcluded(multiSelection());
      setCheckStatus(checkOn);
      setTorrserver(controls.torrserver.value);
      setPlayer(playerValue);
      setDefaultTab(defaultTabValue);
      setPlayerPath(controls.playerPath.value);
      setFolderPath(controls.folderPath ? controls.folderPath.value : state.folderPath);
      setScrobbleClientId(controls.scrobbleClientId.value);

      // ключи каталогов поменялись — старый список названий больше не годится
      clearAliasCache();

      toast(t('settings.saved'));
      tab = previousTab;
      render();
      refreshAliases();
    });

    body.appendChild(form);
    count.textContent = 'localStorage';

    // высота окна не должна прыгать при переключении вкладок настроек:
    // меряем все панели разом и держим самую высокую
    let tallest = 0;
    for (const [, pane] of panes) tallest = Math.max(tallest, pane.scrollHeight);
    panesWrap.style.minHeight = tallest ? tallest + 'px' : '';

    paintPanes();

    // фокус в первое незаполненное поле текущей вкладки
    const activePane = panes.find(([name]) => name === settingsTab)?.[1];
    activePane?.querySelector('input')?.focus();
  }

  // ---------- вкладка Jackett ----------

  /**
   * Сколько индексаторов опрашиваем одновременно: Jackett сам ходит по ним
   * параллельно, но пачка запросов к нему не должна разрастаться на 20 штук.
   */
  const PARALLEL = 5;
  /** Список индексаторов меняется редко — кэшируем между поисками. */
  const INDEXER_CACHE_MS = 5 * 60 * 1000;
  let indexerCache: { at: number; base: string; ids: string[] } | null = null;
  /** Номер поиска: ответы прошлого запроса не должны попасть в новый список. */
  let searchSeq = 0;

  /** Выбранные источники выдачи; пусто — показываем все. */
  let sourceFilter = new Set<string>();
  /** Подпись набора источников: чипы пересобираются, только когда он меняется. */
  let sourcesSignature = '';
  let sourceButtons = new Map<string, HTMLButtonElement>();
  let allSourceButton: HTMLButtonElement | null = null;

  /** Активность чипов по текущему выбору — без пересборки строки. */
  function paintSourceChips(): void {
    for (const [name, button] of sourceButtons) {
      const active = sourceFilter.has(name);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    if (allSourceButton) {
      const active = sourceFilter.size === 0;
      allSourceButton.classList.toggle('is-active', active);
      allSourceButton.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  /**
   * Строка источников над результатами: «Все» плюс каждый трекер с числом
   * раздач. Чипы живут отдельно от списка, поэтому выбор не сбрасывается,
   * пока параллельный поиск дописывает строки.
   */
  function paintSources(items: JackettRelease[]): void {
    const counts = countIndexers(items);

    // выбранный источник, которого больше нет в выдаче, не должен держать пустоту
    for (const name of Array.from(sourceFilter)) {
      if (!counts.some((item) => item.name === name)) sourceFilter.delete(name);
    }

    if (counts.length < 2) {
      resetSources();
      return;
    }

    const signature = counts.map((item) => item.name + ':' + item.count).join('|');

    if (signature === sourcesSignature) {
      paintSourceChips();
      sourcesRow.hidden = false;
      return;
    }

    sourcesSignature = signature;
    sourceButtons = new Map();
    allSourceButton = null;

    const total = counts.reduce((sum, item) => sum + item.count, 0);
    const fragment = document.createDocumentFragment();

    const label = document.createElement('span');
    label.className = 'tjx-sources__label';
    label.textContent = t('sources.title');
    fragment.append(label);

    allSourceButton = chipButton(t('common.all') + ' · ' + total, sourceFilter.size === 0, () => {
      sourceFilter.clear();
      paintSourceChips();
      paintResults(lastItems || [], !searchRunning);
    });
    allSourceButton.setAttribute('aria-pressed', sourceFilter.size === 0 ? 'true' : 'false');
    fragment.append(allSourceButton);

    for (const { name, count } of counts) {
      const chip = chipButton(name + ' · ' + count, sourceFilter.has(name), () => {
        if (sourceFilter.has(name)) sourceFilter.delete(name);
        else sourceFilter.add(name);
        paintSourceChips();
        paintResults(lastItems || [], !searchRunning);
      });
      chip.setAttribute('aria-pressed', sourceFilter.has(name) ? 'true' : 'false');
      sourceButtons.set(name, chip);
      fragment.append(chip);
    }

    sourcesRow.setAttribute('role', 'group');
    sourcesRow.setAttribute('aria-label', t('sources.title'));
    sourcesRow.replaceChildren(fragment);
    sourcesRow.hidden = false;
  }

  /** Новый поиск — новая выдача: прежний выбор источников к ней не относится. */
  function resetSources(): void {
    sourceFilter.clear();
    sourceButtons = new Map();
    allSourceButton = null;
    sourcesSignature = '';
    sourcesRow.replaceChildren();
    sourcesRow.hidden = true;
  }

  /** Поиск актуален: тот же номер, окно открыто, вкладка Jackett. */
  function searchAlive(seq: number): boolean {
    return seq === searchSeq && isPanelOpen() && tab === 'jackett';
  }

  /** Старый путь: один запрос к `all`, когда списка индексаторов нет. */
  function searchAggregate(query: string, seq: number): void {
    httpGet(searchUrl(query), (error, xml, httpStatus) => {
      if (!searchAlive(seq)) return;

      searchRunning = false;

      if (error) {
        const code = (error as Error & { code?: string }).code;
        const message = code ? t(code) : error.message;
        setStatus(message + ' — ' + t('status.checkAddress', { base: state.base }), 'error');
        return;
      }

      if (httpStatus && httpStatus >= 400) {
        setStatus(t('status.httpStatus', { status: httpStatus }), 'error');
        return;
      }

      let items: JackettRelease[];

      try {
        items = parseResponse(xml);
      } catch (parseError) {
        const detail = parseError instanceof Error ? parseError.message : String(parseError);
        setStatus(t('status.parseError', { error: detail }), 'error');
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

  /**
   * Параллельный поиск по индексаторам: каждый отвечает своим XML, поэтому
   * строки дописываются сразу после ответа, а не после самого медленного.
   */
  function searchByIndexers(query: string, ids: string[], seq: number): void {
    const stats = { answered: 0, failed: 0, firstError: null as Error | null, firstStatus: 0 };
    const collected: JackettRelease[] = [];
    let active = 0;
    let next = 0;

    const progress = (): void => {
      count.textContent = collected.length ? tp('count.releases', collected.length) : '';
      setStatus(
        t('status.searchingIndexers', { done: stats.answered, total: ids.length }),
        'busy'
      );
    };

    const finish = (): void => {
      searchRunning = false;

      if (!collected.length) {
        if (stats.firstError) {
          const code = (stats.firstError as Error & { code?: string }).code;
          const message = code ? t(code) : stats.firstError.message;
          setStatus(message + ' — ' + t('status.checkAddress', { base: state.base }), 'error');
          return;
        }

        if (stats.firstStatus) {
          setStatus(t('status.httpStatus', { status: stats.firstStatus }), 'error');
          return;
        }

        setStatus(t('status.nothingFound'), 'empty');
        return;
      }

      lastItems = collected;
      lastQuery = query;
      paintResults(collected);

      if (stats.failed) setStatus(tp('status.doneFailed', stats.failed), 'ok');
    };

    const pump = (): void => {
      while (active < PARALLEL && next < ids.length) {
        const id = ids[next++];
        active++;

        httpGet(
          searchUrl(query, id),
          (error, xml, httpStatus) => {
            active--;
            stats.answered++;

            if (!searchAlive(seq)) return;

            if (error) {
              stats.failed++;
              stats.firstError = stats.firstError ?? error;
            } else if (httpStatus && httpStatus >= 400) {
              stats.failed++;
              if (!stats.firstStatus) stats.firstStatus = httpStatus;
            } else {
              try {
                const items = parseResponse(xml);
                if (items.length) {
                  collected.push(...items);
                  // порядок правильный уже во время поиска, а не только в конце
                  lastItems = collected;
                  paintResults(collected, false);
                }
              } catch (parseError) {
                stats.failed++;
                if (!stats.firstError && parseError instanceof Error) {
                  stats.firstError = parseError;
                }
              }
            }

            if (stats.answered < ids.length) {
              progress();
              pump();
            } else {
              finish();
            }
          },
          // один зависший трекер не должен держать «Ищу…» целую минуту
          { timeout: 30000 }
        );
      }
    };

    progress();
    pump();
  }

  function renderJackett(): void {
    const query = input.value.trim();
    if (!query) return;

    if (!state.key) {
      setStatus(t('status.noKey'), 'error');
      return;
    }

    const seq = ++searchSeq;
    searchRunning = true;
    lastItems = null;
    resetSources();
    body.replaceChildren();
    count.textContent = '';
    setStatus(t('status.searching'), 'busy');

    const cached = indexerCache;

    if (cached && cached.base === state.base && Date.now() - cached.at < INDEXER_CACHE_MS) {
      searchByIndexers(query, cached.ids, seq);
      return;
    }

    httpGet(indexersUrl(), (error, text, httpStatus) => {
      if (!searchAlive(seq)) return;

      let ids: string[] = [];

      if (!error && !(httpStatus && httpStatus >= 400)) {
        try {
          ids = parseIndexers(text);
        } catch {
          ids = [];
        }
      }

      // нет списка (старый Jackett, прокси, неверный ключ) — как раньше, `all`
      if (!ids.length) {
        searchAggregate(query, seq);
        return;
      }

      indexerCache = { at: Date.now(), base: state.base, ids };
      searchByIndexers(query, ids, seq);
    });
  }

  const ORDERS: Record<SortOrder, (a: JackettRelease, b: JackettRelease) => number> = {
    seeds: (a, b) => b.seeders - a.seeders,
    peers: (a, b) => b.peers - a.peers,
    size: (a, b) => b.size - a.size,
    date: (a, b) => (b.date || 0) - (a.date || 0),
    title: (a, b) => a.title.localeCompare(b.title)
  };

  /** Рисует выбранные раздачи в текущем порядке (по умолчанию — по сидам). */
  /** Строка раздачи: общая для финальной отрисовки и постепенной подгрузки. */
  function releaseRow(item: JackettRelease): HTMLElement {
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
    const parts: string[] = [];
    if (item.indexer) parts.push(item.indexer);
    parts.push(formatSize(item.size));
    parts.push(item.seeders + '↑ ' + item.peers + '↓');
    meta.textContent = parts.join(' · ');

    main.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'tjx-actions';

    if (item.magnet) {
      const magnet = document.createElement('a');
      magnet.className = 'tjx-act tjx-act-magnet';
      magnet.href = item.magnet;
      magnet.textContent = 'magnet';
      magnet.title = t('item.openMagnet');
      actions.appendChild(magnet);
    }

    if (item.download) {
      const download = document.createElement('a');
      download.className = 'tjx-act tjx-act-dl';
      download.href = item.download;
      download.innerHTML = DOWNLOAD_ICON; // своя разметка, не текст раздачи
      download.title = t('item.downloadTorrent');
      download.setAttribute('aria-label', download.title);
      actions.appendChild(download);
    }

    const link = item.magnet || item.download;
    if (link) {
      const send = document.createElement('button');
      send.type = 'button';
      send.className = 'tjx-act tjx-act-send';
      send.innerHTML = UPLOAD_ICON;
      send.title = t('item.toTorrserver');
      send.setAttribute('aria-label', send.title);
      send.addEventListener('click', () => {
        send.disabled = true;
        addTorrent(link, { title: item.title }, (error) => {
          send.disabled = false;
          if (error) {
            toast(t('torrserver.error', { reason: torrError(error) }));
            return;
          }
          toast(t('torrserver.added'));
        });
      });
      actions.appendChild(send);
    }

    actions.querySelectorAll('a').forEach((link) => {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    });

    row.append(main, actions);
    return row;
  }

  /**
   * Рисует раздачи в текущем порядке (по умолчанию — по сидам).
   * `finished=false` — идёт параллельный поиск: статус не ставим, его держит
   * счётчик ответивших индексаторов; пересортировка повторяется на каждый
   * ответ, чтобы порядок был верным до конца поиска.
   */
  function paintResults(items: JackettRelease[], finished = true): void {
    paintSources(items);

    const compare = ORDERS[order] || ORDERS.seeds;
    const sorted = filterByIndexers(items, sourceFilter).slice().sort(compare);
    const shown = sorted.slice(0, 150);
    const fragment = document.createDocumentFragment();

    for (const item of shown) fragment.appendChild(releaseRow(item));

    body.replaceChildren(fragment);
    count.textContent =
      shown.length < sorted.length
        ? t('count.showing', { shown: shown.length, total: sorted.length })
        : tp('count.releases', sorted.length);

    if (finished) setStatus(t('status.done'), 'ok');
  }

  // ---------- вкладка TorrServer ----------

  /** Ошибка TorrServer: код переводится, остальное показываем как есть. */
  function torrError(error: Error): string {
    const code = (error as Error & { code?: string }).code;
    return code ? t(code) : error.message;
  }

  /** Скорость в секунду; у остановленного торрента — честный ноль, а не «—». */
  function speedText(value: number): string {
    return (value > 0 ? formatSize(value) : '0 B') + '/s';
  }

  /** Торрент получает данные или раздаёт — только у него есть скорость и пиры. */
  function isLive(torrent: Torrent): boolean {
    return torrent.stat >= 1 && torrent.stat <= 3;
  }

  /** Строка меты: прогресс, размер, файлы, кэш, скорости и пиры/сиды. */
  function torrentMeta(torrent: Torrent): string {
    const parts: string[] = [];
    if (torrent.statString) parts.push(torrent.statString);
    parts.push(formatSize(torrent.size));
    parts.push(t('torrserver.files', { count: torrent.files.length }));
    if (torrent.loaded) parts.push(t('torrserver.cache', { size: formatSize(torrent.loaded) }));

    if (isLive(torrent)) {
      parts.push(t('torrserver.speed', { speed: speedText(torrent.speed) }));
      parts.push(t('torrserver.uploadSpeed', { speed: speedText(torrent.upload) }));
      parts.push(
        t('torrserver.peers', { active: String(torrent.activePeers), total: String(torrent.peers) })
      );
      parts.push(t('torrserver.seeds', { count: String(torrent.seeds) }));
    }

    return parts.join(' · ');
  }

  /**
   * Пока торрент работает (или только запускается), Play остаётся выключенным:
   * TorrServer отвечает не сразу, и без этого легко открыть второй плеер.
   * Статус приходит раз в 2 с, поэтому после клика даём запас на запуск.
   */
  const PLAYBACK_GRACE_MS = 15000;
  const playback = new Map<string, { startedAt: number; active: boolean }>();

  function paintPlay(play: HTMLButtonElement, running: boolean): void {
    play.disabled = running;
    play.classList.toggle('is-playing', running);
    const title = t(running ? 'torrserver.playing' : 'torrserver.playIn', {
      player: state.player
    });
    play.title = title;
    play.setAttribute('aria-label', title);
  }

  /** Сверить кнопку Play с сервером: активный торрент или запас после клика. */
  function syncPlayback(row: HTMLElement, torrent: Torrent): void {
    const play = row.querySelector<HTMLButtonElement>('.tjx-act-play');
    if (!play) return;

    const status = playback.get(torrent.hash);
    if (!status) {
      paintPlay(play, false);
      return;
    }

    const live = isLive(torrent);
    if (live) status.active = true;

    // воспроизведение закончилось — кнопка снова доступна
    if (status.active && !live) {
      playback.delete(torrent.hash);
      paintPlay(play, false);
      return;
    }

    // запуск так и не дал статуса: не держим кнопку выключенной вечно
    if (!status.active && Date.now() - status.startedAt >= PLAYBACK_GRACE_MS) {
      playback.delete(torrent.hash);
      paintPlay(play, false);
      return;
    }

    paintPlay(play, true);
  }

  /**
   * Строка торрента: Play (схема плеера), копирование и скачивание открывают
   * один и тот же адрес `/play/{hash}/{fileId}` — TorrServer отдаёт по нему
   * и поток, и файл.
   */
  function torrentRow(torrent: Torrent): HTMLElement {
    const row = document.createElement('div');
    row.className = 'tjx-row tjx-torrent';
    row.dataset.hash = torrent.hash;

    const main = document.createElement('div');
    main.className = 'tjx-row-main';

    const title = document.createElement('div');
    title.className = 'tjx-title';
    title.textContent = torrent.title || torrent.name || torrent.hash; // чужой текст
    title.title = title.textContent;

    const meta = document.createElement('div');
    meta.className = 'tjx-meta';
    meta.textContent = torrentMeta(torrent);

    // ход скачивания: заполняется по onprogress менеджера загрузок
    const tracker = document.createElement('div');
    tracker.className = 'tjx-progress';
    tracker.hidden = true;
    const track = document.createElement('div');
    track.className = 'tjx-progress-track';
    const fill = document.createElement('div');
    fill.className = 'tjx-progress-fill';
    track.appendChild(fill);
    const trackText = document.createElement('div');
    trackText.className = 'tjx-progress-text';
    tracker.append(track, trackText);

    const showProgress = (loaded: number, total: number): void => {
      tracker.hidden = false;
      const percent = total > 0 ? Math.min(100, Math.floor((loaded / total) * 100)) : null;
      fill.style.width = (percent ?? 0) + '%';
      trackText.textContent =
        percent === null
          ? t('torrserver.downloaded', { loaded: formatSize(loaded) })
          : t('torrserver.downloading', {
              loaded: formatSize(loaded),
              total: formatSize(total),
              percent: String(percent)
            });
    };

    main.append(title, meta, tracker);

    const actions = document.createElement('div');
    actions.className = 'tjx-actions';

    // выбранный в прошлый раз файл; если его больше нет — самый крупный
    // видеофайл. Файлов может не быть вовсе (статус без данных) — тогда
    // первый: сервер всё равно приводит индекс к 1 у однофайлового торрента.
    const remembered = loadTorrentFile(torrent.hash);
    const rememberedFile =
      remembered === null ? undefined : torrent.files.find((file) => file.id === remembered);
    let fileId = (rememberedFile ?? videoFile(torrent.files))?.id ?? 1;
    const link = (): string => playUrl(torrent.hash, fileId, state.torrserver);
    // название карточки становится заголовком окна плеера; сезон и серия — из
    // карточки, как в скроббле, чтобы в окне было видно, что играет. Пустое
    // название — имя торрента, чтобы окно не осталось безымянным
    const playerTitle = (): string =>
      playerLabel(info, currentAlias().trim() || torrent.title || torrent.name);

    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'tjx-act tjx-act-play';
    play.innerHTML = PLAY_ICON;
    paintPlay(play, false);
    play.addEventListener('click', () => {
      if (play.disabled) return;
      playback.set(torrent.hash, { startedAt: Date.now(), active: false });
      paintPlay(play, true);
      const label = playerTitle();
      const sessionId = createScrobbleSessionId();
      const target = playerUrl(torrent.hash, fileId, label, state.torrserver);
      const subs = subtitleUrls(torrent, fileId, state.torrserver);
      // title — чтобы в окне плеера не было `?link=…&index=…`: заголовком
      // адрес становится целиком, а кнопка Play и так знает, что играет
      window.open(
        launchUrl(state.player, target, '', state.playerPath, label, sessionId, subs),
        '_self'
      );
      startScrobbling(sessionId, label);
    });

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'tjx-act tjx-act-copy';
    copy.innerHTML = COPY_ICON;
    copy.title = t('torrserver.copyLink');
    copy.setAttribute('aria-label', copy.title);
    copy.addEventListener('click', () => {
      void copyText(link()).then((copied) => {
        if (copied) toast(t('torrserver.copied'));
      });
    });

    const download = document.createElement('button');
    download.type = 'button';
    download.className = 'tjx-act tjx-act-dl';
    download.innerHTML = DOWNLOAD_ICON;
    download.title = t('torrserver.download');
    download.setAttribute('aria-label', download.title);
    download.addEventListener('click', () => {
      const url = link();
      download.disabled = true;
      let last = { loaded: 0, total: 0 };
      tracker.hidden = false;
      fill.style.width = '0%';
      trackText.textContent = t('torrserver.downloadStarted');
      const started = saveFile(
        url,
        downloadName(torrent, fileId),
        (error) => {
          download.disabled = false;
          if (error) {
            tracker.hidden = true;
            toast(t('torrserver.downloadFailed'));
            return;
          }
          // менеджер не прислал прогресс — показываем хотя бы итоговый размер;
          // иначе доводим полосу до конца: загрузка уже завершилась
          if (!last.loaded && !last.total) {
            const file = torrent.files.find((item) => item.id === fileId);
            const size = file?.length || torrent.size;
            last = { loaded: size, total: size };
          } else {
            const size = last.total || last.loaded;
            last = { loaded: size, total: size };
          }
          showProgress(last.loaded, last.total);
          toast(t('torrserver.saved'));
        },
        (progress) => {
          last = progress;
          showProgress(progress.loaded, progress.total);
        }
      );
      // менеджер загрузок не умеет — открываем ссылку, как раньше
      if (!started) {
        download.disabled = false;
        tracker.hidden = true;
        window.open(url, '_blank', 'noopener');
      }
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'tjx-act tjx-act-remove';
    remove.innerHTML = TRASH_ICON;

    // удаление необратимо, поэтому два клика: второй — в течение 4 секунд
    let removeTimer: number | null = null;
    const resetRemove = (): void => {
      if (removeTimer !== null) {
        window.clearTimeout(removeTimer);
        removeTimer = null;
      }
      remove.classList.remove('is-confirm');
      remove.innerHTML = TRASH_ICON;
      remove.title = t('torrserver.remove');
      remove.setAttribute('aria-label', remove.title);
      remove.disabled = false;
    };
    const askRemove = (): void => {
      remove.classList.add('is-confirm');
      remove.textContent = t('torrserver.removeConfirm');
      remove.title = t('torrserver.removeConfirm');
      remove.setAttribute('aria-label', remove.title);
      removeTimer = window.setTimeout(() => {
        if (remove.isConnected) resetRemove();
      }, 4000);
    };

    resetRemove();
    remove.addEventListener('click', () => {
      if (!remove.classList.contains('is-confirm')) {
        askRemove();
        return;
      }

      resetRemove();
      remove.disabled = true;
      removeTorrent(torrent.hash, (error) => {
        if (error) {
          if (!remove.isConnected) return;
          resetRemove();
          toast(t('torrserver.removeFailed'));
          return;
        }

        toast(t('torrserver.removed'));
        playback.delete(torrent.hash);
        refreshTorrents(true);
      });
    });

    actions.append(play, copy, download, remove);
    row.append(main, actions);

    // у торрента из нескольких файлов выбираем, что открывать
    if (torrent.files.length > 1) {
      const holder = document.createElement('div');
      holder.className = 'tjx-torrent-file';
      const files = createDropdown({
        name: 'file',
        ariaLabel: t('torrserver.file'),
        value: String(fileId),
        // в списке — только имя файла: полный путь с папками раздачи не
        // помещается и обрезается у всех пунктов одинаково
        options: torrent.files.map((file) => ({
          value: String(file.id),
          label: fileName(file.path) + ' · ' + formatSize(file.length)
        })),
        onChange: (next) => {
          fileId = Number(next);
          saveTorrentFile(torrent.hash, fileId);
        }
      });
      holder.appendChild(files.element);
      main.appendChild(holder);
    }

    syncPlayback(row, torrent);
    return row;
  }

  /** Список уже показан: следующие ответы обновляют только меты строк. */
  function showTorrents(torrents: Torrent[], quiet: boolean): void {
    lastTorrents = torrents;

    // показываем только торренты под запрос из поля; пусто — все. Порядок —
    // тот же, что выбран в настройках поиска (по умолчанию сиды)
    const needle = input.value.trim();
    const filtered = needle
      ? torrents.filter((torrent) => matchesTitle(torrent, needle))
      : torrents;
    const visible = sortTorrents(filtered, order);

    if (!visible.length) {
      const note = document.createElement('div');
      note.className = 'tjx-empty';
      note.textContent = t(needle ? 'torrserver.noMatches' : 'torrserver.empty');
      body.replaceChildren(note);
      setStatus('');
      count.textContent = '';
      return;
    }

    const rows = Array.from(body.querySelectorAll<HTMLElement>('.tjx-torrent'));
    const keys = visible.map((torrent) => torrent.hash || torrent.name);
    const sameRows =
      quiet &&
      rows.length === visible.length &&
      rows.every((row, index) => row.dataset.hash === keys[index]);

    if (sameRows) {
      rows.forEach((row, index) => {
        const meta = row.querySelector('.tjx-meta');
        if (meta) meta.textContent = torrentMeta(visible[index]);
        syncPlayback(row, visible[index]);
      });
    } else {
      const fragment = document.createDocumentFragment();
      for (const torrent of visible) fragment.appendChild(torrentRow(torrent));
      body.replaceChildren(fragment);
    }

    setStatus(t('status.done'), 'ok');
    count.textContent = tp('count.torrents', visible.length);
  }

  /** Перезагружает список; `quiet` — фоновое обновление без мигания. */
  function refreshTorrents(quiet: boolean): void {
    if (torrentBusy) return;
    torrentBusy = true;

    if (!quiet) {
      setStatus(t('torrserver.loading'), 'busy');
      body.replaceChildren();
      count.textContent = '';
    }

    loadTorrents((error, torrents) => {
      torrentBusy = false;
      if (!isPanelOpen() || tab !== 'torrserver') return;

      if (error) {
        // при фоновом обновлении оставляем последний список: сервер мог
        // моргнуть, а показать ошибку вместо него — потерять данные
        if (quiet) return;

        const note = document.createElement('div');
        note.className = 'tjx-empty';
        const text = document.createElement('div');
        text.textContent = t('torrserver.error', { reason: torrError(error) });
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'tjx-btn';
        retry.textContent = t('torrserver.retry');
        retry.addEventListener('click', renderTorrserver);
        note.append(text, retry);
        body.replaceChildren(note);
        setStatus('');
        return;
      }

      showTorrents(torrents, quiet);
      startTorrentTimer();
    });
  }

  /**
   * Обновляет вкладку, пока она открыта: статус, скорость и пиры меняются на
   * сервере сами, а вкладку не пересоздают. Скрытая вкладка браузера не
   * опрашивается; при закрытии окна или уходе с вкладки таймер снимается.
   */
  function startTorrentTimer(): void {
    stopTorrentTimer();
    torrentTimer = window.setInterval(() => {
      if (!isPanelOpen() || tab !== 'torrserver') {
        stopTorrentTimer();
        return;
      }
      if (document.hidden) return;
      refreshTorrents(true);
    }, TORRENT_REFRESH_MS);
  }

  function renderTorrserver(): void {
    if (!state.torrserver) {
      stopTorrentTimer();
      const note = document.createElement('div');
      note.className = 'tjx-empty';
      note.textContent = t('torrserver.disabled');
      body.replaceChildren(note);
      count.textContent = '';
      setStatus('');
      return;
    }

    refreshTorrents(false);
  }

  // ---------- вкладка сайтов ----------

  let sitesObserver: IntersectionObserver | null = null;

  /**
   * Проверяет доступность сайта только когда он показался в прокрутке.
   * Без IntersectionObserver (старые менеджеры) проверяем всё сразу, как раньше.
   */
  function watchVisibleSites(root: HTMLElement): void {
    if (sitesObserver) sitesObserver.disconnect();

    const items = Array.from(root.querySelectorAll<SiteButton>('.tjx-site')).filter(
      (item) => item.checkSite
    );

    if (typeof IntersectionObserver !== 'function') {
      items.forEach((item) => item.checkSite?.());
      return;
    }

    sitesObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          sitesObserver?.unobserve(entry.target);
          (entry.target as SiteButton).checkSite?.();
        }
      },
      { root: body, rootMargin: '120px' }
    );

    items.forEach((item) => sitesObserver?.observe(item));
  }

  function renderSites(): void {
    setStatus(t('status.sitesHint'), 'hint');

    body.innerHTML = '';

    const box = document.createElement('div');
    box.className = 'tjx-sitesbox';
    body.appendChild(box);

    renderSitesBody();
  }

  function chipButton(label: string, active: boolean, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tjx-chip' + (active ? ' is-active' : '');
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  // строки списка сайтов: по ним обновляем ссылки, когда правится поле
  let siteRows: Array<{ button: HTMLButtonElement; site: Site }> = [];
  // избранные сайты живут в localStorage и показываются первым блоком
  const favoriteSites = new Set(loadFavorites());

  /** Ссылки сайтов всегда от текущего поля: кнопки поиска на Sites нет. */
  const refreshSiteLinks = (): void => {
    const query = input.value.trim();
    for (const row of siteRows) row.button.title = siteUrl(row.site, query);
  };

  interface PresenceRun {
    signature: string;
    token: number;
    total: number;
    skipped: number;
    checked: number;
    found: Site[];
    /** сколько проверенных сайтов ответили отказом, без выдачи и неясно */
    blocked: number;
    unknown: number;
    empty: number;
    status: 'running' | 'done';
  }

  let presenceRun: PresenceRun | null = null;
  let presenceToken = 0;
  let presenceTimer = 0;

  /** Во время прогона вместо списка — спиннер и счётчик проверенных сайтов. */
  function presenceLoader(run: PresenceRun): HTMLElement {
    const box = document.createElement('div');
    box.className = 'tjx-presence';

    const spinner = document.createElement('span');
    spinner.className = 'tjx-spinner';
    spinner.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'tjx-presence-text';
    text.textContent = t('status.presenceChecking', { done: run.checked, total: run.total });

    box.append(spinner, text);
    return box;
  }

  function presenceSummary(run: PresenceRun): string {
    return t('status.presenceDone', { found: run.found.length, checked: run.checked });
  }

  /**
   * Пометка под списком: почему в нём нет остальных сайтов. Найденное — это
   * ответ, а отказ, пустая выдача, SPA и сайты без шаблона поиска — разные
   * причины, и человеку нужно видеть, каких именно и сколько.
   */
  function presenceNote(run: PresenceRun): string {
    const parts: string[] = [];

    if (run.blocked) parts.push(tp('presence.blocked', run.blocked));
    if (run.unknown) parts.push(tp('presence.unknown', run.unknown));
    if (run.empty) parts.push(tp('presence.empty', run.empty));
    if (run.skipped) parts.push(tp('presence.noSearch', run.skipped));

    return parts.join(' · ');
  }

  /**
   * Прогон «Автопоиска»: спрашиваем страницы поиска у сайтов с шаблоном.
   * Каждый ответ проверяет, что прогон ещё актуален — фильтры, вкладку и
   * запрос могли поменять, пока шли запросы.
   */
  function startPresenceRun(
    signature: string,
    targets: Site[],
    skipped: number,
    query: string
  ): void {
    const token = ++presenceToken;
    const run: PresenceRun = {
      signature,
      token,
      total: targets.length,
      skipped,
      checked: 0,
      found: [],
      blocked: 0,
      unknown: 0,
      empty: 0,
      status: targets.length ? 'running' : 'done'
    };
    presenceRun = run;

    for (const site of targets) {
      checkPresence(site, query, (checked, verdict) => {
        if (presenceRun !== run || run.token !== token || tab !== 'sites') return;

        run.checked += 1;
        if (verdict === 'found') run.found.push(checked);
        else run[verdict] += 1;

        if (run.checked >= run.total) {
          run.status = 'done';
          renderSitesBody();
          return;
        }

        const progress = t('status.presenceChecking', {
          done: run.checked,
          total: run.total
        });
        const line = body.querySelector('.tjx-presence-text');
        if (line) line.textContent = progress;
        setStatus(progress, 'busy');
      });
    }
  }

  function buildSiteRow(site: Site, query: string): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'tjx-site-row';

    const button = document.createElement('button') as SiteButton;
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

    // куда ведёт клик: сразу страница поиска с запросом или только главная
    const hasSearch = siteHasSearch(site);
    const go = document.createElement('span');
    go.className = 'tjx-site-go ' + (hasSearch ? 'is-search' : 'is-home');
    go.textContent = t(hasSearch ? 'sites.search' : 'sites.home');
    go.title = t(hasSearch ? 'sites.searchHint' : 'sites.homeHint');
    head.appendChild(go);

    const cat = document.createElement('span');
    cat.className = 'tjx-site-cat';
    cat.textContent =
      (LANG_TITLES[site.lang] || site.lang) + ' · ' + site.section + ' · ' + site.cat;

    button.append(head, cat);
    siteRows.push({ button, site });

    // как в старой версии: сайт открывается в новой вкладке, без рамки;
    // адрес берём при клике — человек мог поправить поле после отрисовки
    button.addEventListener('click', () => {
      const link = siteUrl(site, input.value.trim());
      if (!/^https?:/i.test(link)) return;
      window.open(link, '_blank', 'noopener,noreferrer');
    });

    const favorite = favoriteSites.has(site.name);
    const favoriteLabel = t(favorite ? 'sites.favoriteRemove' : 'sites.favoriteAdd', {
      name: site.name
    });
    const heart = document.createElement('button');
    heart.type = 'button';
    heart.className = 'tjx-fav';
    heart.innerHTML = favorite ? HEART_FILLED_ICON : HEART_ICON;
    heart.setAttribute('aria-label', favoriteLabel);
    heart.setAttribute('aria-pressed', favorite ? 'true' : 'false');
    heart.title = favoriteLabel;
    heart.addEventListener('click', () => {
      const keepFocus = document.activeElement === heart;
      if (favoriteSites.has(site.name)) favoriteSites.delete(site.name);
      else favoriteSites.add(site.name);
      saveFavorites(favoriteSites);
      const scrollTop = body.scrollTop;
      renderSitesBody();
      body.scrollTop = scrollTop;

      if (keepFocus) {
        const row = Array.from(body.querySelectorAll('.tjx-site-row')).find(
          (node) => node.querySelector('.tjx-site-label')?.textContent === site.name
        );
        row?.querySelector<HTMLButtonElement>('.tjx-fav')?.focus({ preventScroll: true });
      }
    });

    row.append(button, heart);
    return row;
  }

  // перерисовываем фильтры и список внутри контейнера, окно не пересоздаём
  function renderSitesBody(): void {
    const box = body.querySelector('.tjx-sitesbox');
    if (!box) return;

    const query = input.value.trim();
    const base = ALL_SITES.filter(
      (site) =>
        !state.excluded.includes(site.name) &&
        (filters.lang === 'all' || site.lang === filters.lang) &&
        (filters.section === 'all' || site.section === filters.section) &&
        (filters.cat === 'all' || site.cat === filters.cat)
    );

    const auto = filters.go === 'auto';
    const visible = auto
      ? []
      : base.filter(
          (site) => filters.go === 'all' || (filters.go === 'search') === siteHasSearch(site)
        );

    // Панель фильтров — одна строка: язык переключается чипами, остальные
    // три фильтра — дропдауны с подписью группы (см. docs/architecture.md).
    const filtersRow = document.createElement('div');
    filtersRow.className = 'tjx-filters';

    const langChips = document.createElement('div');
    langChips.className = 'tjx-seg';
    langChips.setAttribute('role', 'group');
    langChips.setAttribute('aria-label', t('sites.filter.lang'));

    for (const value of ['all', ...SITE_LANGS]) {
      const label = value === 'all' ? t('common.all') : LANG_TITLES[value] || value;

      langChips.appendChild(
        chipButton(label, filters.lang === value, () => {
          filters.lang = value;
          rememberView();
          renderSitesBody();
        })
      );
    }

    // «куда ведёт источник» — подписи для значений свои: «Автопоиск»
    // не фильтр, а действие, и в дропдауне он подписан отдельно
    const goTitles: Record<string, string> = {
      search: t('sites.goSearch'),
      home: t('sites.goHome'),
      auto: t('sites.goAuto')
    };

    const filterSelect = (
      key: keyof Filters,
      values: readonly string[],
      label: string,
      titles?: Record<string, string>
    ): HTMLElement => {
      const wrap = document.createElement('div');
      wrap.className = 'tjx-fsel';

      const keyLabel = document.createElement('span');
      keyLabel.className = 'tjx-fsel__key';
      keyLabel.textContent = label;
      wrap.append(keyLabel);

      const select = createDropdown({
        name: 'site-' + key,
        ariaLabel: label,
        // список встаёт по краю лотка, а не по узкой кнопке внутри него
        anchor: wrap,
        // фильтр — не поле формы: меню открывается отдельным поповером
        variant: 'popover',
        value: filters[key],
        options: [
          { value: 'all', label: t('common.all') },
          ...values.map((value) => ({ value, label: titles?.[value] || value }))
        ],
        onChange: (next) => {
          filters[key] = next;
          // новый фильтр — новый прогон: прошлый результат к нему не относится
          presenceRun = null;
          rememberView();
          renderSitesBody();
        }
      });

      wrap.append(select.element);
      return wrap;
    };

    filtersRow.append(
      langChips,
      filterSelect('section', SITE_SECTIONS, t('sites.filter.section')),
      filterSelect('cat', SITE_CATS, t('sites.filter.type')),
      filterSelect('go', GO_FILTERS, t('sites.filter.open'), goTitles)
    );

    const groups = document.createElement('div');
    groups.className = 'tjx-site-groups';
    siteRows = [];

    const makeSiteList = (sites: Site[]): HTMLElement => {
      const list = document.createElement('div');
      list.className = 'tjx-sites';
      for (const site of sites) list.appendChild(buildSiteRow(site, query));
      return list;
    };

    const makeSiteSection = (titleKey: string, sites: Site[]): HTMLElement => {
      const section = document.createElement('section');
      section.className = 'tjx-site-section';

      const head = document.createElement('div');
      head.className = 'tjx-site-section-head';

      const title = document.createElement('h3');
      title.className = 'tjx-site-section-title';
      title.textContent = t(titleKey);

      const total = document.createElement('span');
      total.className = 'tjx-site-section-count';
      total.textContent = tp('count.sites', sites.length);
      head.append(title, total);
      section.append(head, makeSiteList(sites));
      return section;
    };

    const makeFavoritesBox = (sites: Site[]): HTMLElement => {
      const box = document.createElement('section');
      box.className = 'tjx-fav-box';

      const head = document.createElement('div');
      head.className = 'tjx-fav-head';

      const title = document.createElement('h3');
      title.className = 'tjx-fav-title';
      title.textContent = t('sites.favorites');

      const total = document.createElement('span');
      total.className = 'tjx-fav-count';
      total.textContent = tp('count.sites', sites.length);

      const hint = document.createElement('span');
      hint.className = 'tjx-fav-hint';
      hint.textContent = t('sites.favoriteHint');
      head.append(title, total, hint);

      const content = document.createElement('div');
      content.className = 'tjx-fav-content';

      if (sites.length) {
        content.appendChild(makeSiteList(sites));
      } else {
        const empty = document.createElement('div');
        empty.className = 'tjx-empty';
        empty.textContent = t('sites.favoritesEmpty');
        content.appendChild(empty);
      }

      box.append(head, content);
      return box;
    };

    const appendGroups = (sites: Site[]): void => {
      const favorites = sites.filter((site) => favoriteSites.has(site.name));
      const rest = sites.filter((site) => !favoriteSites.has(site.name));
      const showFavorites = favorites.length > 0 || favoriteSites.size === 0;

      if (showFavorites) groups.appendChild(makeFavoritesBox(favorites));
      if (rest.length) {
        groups.appendChild(
          makeSiteSection(showFavorites ? 'sites.others' : 'sites.all', rest)
        );
      }
    };

    let autoRun: PresenceRun | null = null;

    if (auto) {
      const targets = base.filter(siteHasSearch);
      const signature = [
        query,
        filters.lang,
        filters.section,
        filters.cat,
        state.excluded.join(',')
      ].join('|');

      if (!presenceRun || presenceRun.signature !== signature) {
        startPresenceRun(signature, targets, base.length - targets.length, query);
      }

      autoRun = presenceRun as PresenceRun;

      if (autoRun.status === 'running') {
        groups.appendChild(presenceLoader(autoRun));
      } else {
        if (autoRun.found.length) appendGroups(autoRun.found);

        if (!autoRun.found.length) {
          const empty = document.createElement('div');
          empty.className = 'tjx-empty';
          empty.textContent = autoRun.total
            ? t('sites.presenceEmpty', { checked: autoRun.checked })
            : t('sites.presenceNone');
          groups.appendChild(empty);
        }

        // почему в списке нет остальных: отказ, SPA, пустая выдача или
        // отсутствие шаблона поиска — разные причины, и их нужно назвать
        const note = presenceNote(autoRun);
        if (note) {
          const line = document.createElement('div');
          line.className = 'tjx-note';
          line.textContent = note;
          groups.appendChild(line);
        }
      }
    } else if (visible.length) {
      appendGroups(visible);
    } else {
      const empty = document.createElement('div');
      empty.className = 'tjx-empty';
      empty.textContent = t('sites.empty');
      groups.appendChild(empty);
    }

    box.replaceChildren(filtersRow, groups);

    if (auto) {
      const run = autoRun as PresenceRun;

      if (run.status === 'running') {
        count.textContent = '';
        setStatus(
          t('status.presenceChecking', { done: run.checked, total: run.total }),
          'busy'
        );
      } else {
        count.textContent = tp('count.sites', run.found.length);
        setStatus(presenceSummary(run), 'ok');
      }
    } else {
      count.textContent = tp('count.sites', visible.length);
    }

    if (state.checkStatus) watchVisibleSites(groups);
  }

  applyChrome();
  render();
  input.focus();
}
