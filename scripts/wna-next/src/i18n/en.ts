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
  'tabs.torrserver': 'TorrServer',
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
  'common.watchNow': 'Watch Now',
  'common.off': 'OFF',
  'common.on': 'ON',
  'common.copyQuery': 'Copy search query',
  'common.copied': 'Search query copied',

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
  'settings.defaultTab': 'Default tab',
  'settings.defaultTabAuto': 'Automatic (Jackett if set up, otherwise Sites)',
  'settings.defaultTabHint':
    'The tab that opens for a title without a remembered one. Ctrl/Cmd+click on a card always opens Sites.',
  'settings.address': 'Jackett address',
  'settings.key': 'API key',
  'settings.keyPlaceholder': 'Jackett → Settings → API Key',
  'settings.hint':
    "The key lives in this browser's localStorage next to trakt.tv data — it never reaches other devices or the script itself.",

  'settings.torrserver': 'TorrServer address',
  'settings.torrserverHint':
    'TorrServer stores torrents and serves them over HTTP. The default is a local server; an empty field turns its features off.',
  'settings.player': 'Player for Play',
  'settings.playerHint':
    'Play opens an mpv:// or vlc:// link. The browser cannot start a program by path — bind the player to that scheme in the operating system.',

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
  'status.searchingIndexers': 'Searching… {done}/{total}',
  'status.doneFailed.one': 'Done — {count} indexer did not answer',
  'status.doneFailed.other': 'Done — {count} indexers did not answer',
  'status.noKey': 'No API key — open Settings with the ⚙ button in the top-right corner',
  'status.nothingFound': 'Nothing found. Try a shorter query — for example, without the year.',
  'status.httpStatus': 'Jackett responded {status} — most likely a wrong API key',
  'status.parseError': 'Response parse error: {error}',
  'status.checkAddress': 'check the address: {base}',
  'status.sitesHint': 'Click a site — the search opens in a new tab',
  'status.presenceChecking': 'Checking sites… {done} of {total}',
  'status.presenceDone': 'Found on {found} of {checked} checked',

  'presence.blocked.one': '{count} site refused (Cloudflare or access denied)',
  'presence.blocked.other': '{count} sites refused (Cloudflare or access denied)',
  'presence.unknown.one': '{count} site gave no clear answer (SPA, timeout or its own layout)',
  'presence.unknown.other': '{count} sites gave no clear answer (SPA, timeout or their own layout)',
  'presence.empty.one': '{count} site answered, but has no such title',
  'presence.empty.other': '{count} sites answered, but have no such title',
  'presence.noSearch.one': '{count} site has no search page',
  'presence.noSearch.other': '{count} sites have no search page',

  'count.showing': 'showing {shown} of {total} (by seeders)',
  'count.releases.one': '{count} release',
  'count.releases.other': '{count} releases',
  'count.sites.one': '{count} site',
  'count.sites.other': '{count} sites',

  'torrserver.loading': 'Loading torrents…',
  'torrserver.noMatches': 'No torrents match this title',
  'torrserver.empty': 'No torrents on TorrServer yet',
  'torrserver.disabled': 'TorrServer address is empty — set it in Settings',
  'torrserver.error': 'TorrServer: {reason}',
  'torrserver.retry': 'Retry',
  'torrserver.playIn': 'Play in {player}',
  'torrserver.playing': 'Playing…',
  'torrserver.copyLink': 'Copy the download link',
  'torrserver.download': 'Open the download link',
  'torrserver.file': 'File to play',
  'torrserver.files': 'files: {count}',
  'torrserver.cache': 'cached {size}',
  'torrserver.speed': '↓ {speed}',
  'torrserver.uploadSpeed': '↑ {speed}',
  'torrserver.peers': 'peers {active}/{total}',
  'torrserver.seeds': 'seeds {count}',
  'torrserver.downloadStarted': 'Downloading…',
  'torrserver.downloading': 'Downloaded {loaded} of {total} ({percent}%)',
  'torrserver.downloaded': 'Downloaded {loaded}',
  'torrserver.copied': 'Download link copied',
  'torrserver.added': 'Added to TorrServer',
  'torrserver.remove': 'Remove from TorrServer',
  'torrserver.removeConfirm': 'Remove?',
  'torrserver.removed': 'Removed from TorrServer',
  'torrserver.removeFailed': 'Could not remove the torrent',
  'torrserver.saved': 'Saving file',
  'torrserver.downloadFailed': 'TorrServer did not start the download',
  'count.torrents.one': '{count} torrent',
  'count.torrents.other': '{count} torrents',

  'sites.empty': 'Nothing matches — try clearing the filters',
  'sites.search': 'Search',
  'sites.home': 'Home',
  'sites.goSearch': 'With search',
  'sites.goHome': 'Home only',
  'sites.goAuto': 'Auto search',
  'sites.presenceNone': 'No site in this filter has a search page',
  'sites.presenceEmpty': 'None of the {checked} checked sites returned a result',
  'sites.searchHint': "Opens the site's search results with the query",
  'sites.homeHint': "Opens the site's home page — run the search inside",


  'item.openMagnet': 'Open magnet link',
  'item.downloadTorrent': 'Download .torrent',
  'item.toTorrserver': 'Add to TorrServer',

  'error.noConnection': 'no connection to Jackett',
  'error.timeout': 'Jackett did not respond within 60 s',
  'error.empty': 'empty response from Jackett',
  'error.notXml': 'Jackett returned non-XML',

  'error.torrserver.address': 'TorrServer address is empty — set it in Settings',
  'error.torrserver.noConnection': 'no connection to TorrServer',
  'error.torrserver.timeout': 'TorrServer did not respond in time',
  'error.torrserver.status': 'TorrServer responded {status}',
  'error.torrserver.json': 'TorrServer returned non-JSON',
  'error.torrserver.shape': 'TorrServer returned no torrent list',
  'error.torrserver.server': 'TorrServer: {message}',
  'error.torrserver.link': 'empty magnet or torrent link',
  'error.torrserver.hash': 'empty torrent hash'
} satisfies Record<string, string>;
