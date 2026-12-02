/**
 * Английский каталог — исходный язык интерфейса.
 *
 * Правило: строки в модулях не хардкодятся, всё видимое идёт через t()/tp()
 * из src/i18n/index.js. Новый язык = новый файл рядом с тем же набором
 * ключей (тест проверяет паритет ключей), плюс строка в LANGUAGES.
 *
 * `{name}` — подстановка, выбирается по имени из второго аргумента.
 * `key.one` / `key.other` — формы множественного числа для tp().
 */
export default {
  'tabs.sites': 'Sites',

  'common.all': 'All',
  'common.settings': 'Settings',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.openJackett': 'Open Jackett',
  'common.close': 'Close (Esc)',
  'common.newTab': 'Open in a new tab ↗',
  'common.find': 'Search',
  'common.search': 'Search: {q}',
  'common.off': 'OFF',
  'common.on': 'ON',

  'opts.title': 'Search settings',
  'opts.noEpisode': 'No episode number',
  'opts.noSeason': 'Title only',
  'opts.order': 'Order',
  'opts.normalize': 'Normalize title',
  'order.seeds': 'By seeders',
  'order.peers': 'By peers',
  'order.size': 'By size',
  'order.date': 'By date',
  'order.title': 'By title',
  'alias.title': 'Title',
  'alias.absolute': 'Absolute',
  'alias.absoluteHint': 'Running episode number without the season — the way anime trackers number episodes',
  'alias.partial': 'Trakt API is unavailable — titles come from TMDB only',
  'alias.unavailable': 'Alternative titles are unavailable — check the connection and API keys',

  'settings.language': 'Language',
  'settings.address': 'Jackett address',
  'settings.key': 'API key',
  'settings.keyPlaceholder': 'Jackett → Settings → API Key',
  'settings.hint':
    "The key lives in this browser's localStorage next to trakt.tv data — it never reaches other devices or the script itself.",
  'settings.traktKey': 'Trakt API key',
  'settings.tmdbKey': 'TMDB API key',
  'settings.keysHint':
    'Trakt aliases and TMDB original titles feed the title list above the search field. Clear a field to turn that source off.',
  'settings.checkStatus': 'Check site availability',
  'settings.checkStatusHint':
    'Probe the visible sites when the list opens — a dot shows whether the host answers. Results are cached for 30 minutes.',
  'settings.excluded': 'Excluded sites',
  'settings.excludedHint': 'Hidden from the sites list. Left empty — every site is shown.',
  'settings.excludedNone': 'None selected',
  'settings.excludedSearch': 'Search sites',
  'settings.excludedCount': '{n} selected',

  'settings.saved': 'Settings saved',

  'status.searching': 'Searching…',
  'status.checking': 'Checking…',
  'status.ok': 'Available',
  'status.down': 'Unavailable',
  'status.done': 'Done',
  'status.noKey': 'No API key — open Settings with the ⚙ button in the top-right corner',
  'status.nothingFound': 'Nothing found. Try a shorter query — for example, without the year.',
  'status.httpStatus': 'Jackett responded {status} — most likely a wrong API key',
  'status.parseError': 'Response parse error: {error}',
  'status.checkAddress': 'check the address: {base}',
  'status.sitesHint': 'Click a site to search it in the built-in window',

  'count.showing': 'showing {shown} of {total} (by seeders)',
  'count.releases.one': '{count} release',
  'count.releases.other': '{count} releases',
  'count.sites.one': '{count} site',
  'count.sites.other': '{count} sites',

  'sites.empty': 'Nothing matches — try clearing the filters',

  'frame.httpNote':
    'The site is served over http while Trakt is https: the browser blocks it in a frame. The "Open in a new tab" button above opens the same search as usual.',
  'frame.blocked': 'The site blocks embedding (X-Frame-Options / CSP)',
  'frame.blockedNote':
    'The site forbids embedding (X-Frame-Options / CSP) — the browser will not show it in a frame. It will open in a new tab next time.',
  'frame.embedNote':
    'Empty or broken? The site blocks embedding (X-Frame-Options / CSP) — open it in a new tab.',

  'item.openMagnet': 'Open magnet link',
  'item.downloadTorrent': 'Download .torrent',

  'error.noConnection': 'no connection to Jackett',
  'error.timeout': 'Jackett did not respond within 60 s',
  'error.empty': 'empty response from Jackett',
  'error.notXml': 'Jackett returned non-XML'
} satisfies Record<string, string>;
