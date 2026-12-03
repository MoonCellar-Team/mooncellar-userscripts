/**
 * Русский каталог — пример перевода, а не язык по умолчанию.
 *
 * Язык интерфейса по умолчанию — английский (src/i18n/en.js): скрипт публичный.
 * Русский включается в настройках и хранится в localStorage (`wna-next:lang`).
 * Формы множественного числа — как их выбирает Intl.PluralRules('ru'):
 * one / few / many.
 */
export default {
  'tabs.torrserver': 'TorrServer',
  'tabs.sites': 'Сайты',

  'common.all': 'Все',
  'common.settings': 'Настройки',
  'common.save': 'Сохранить',
  'common.cancel': 'Отмена',
  'common.openJackett': 'Открыть Jackett',
  'common.close': 'Закрыть (Esc)',
  'common.newTab': 'В новой вкладке ↗',
  'common.find': 'Найти',
  'common.search': 'Поиск: {q}',
  'common.off': 'ВЫКЛ',
  'common.on': 'ВКЛ',
  'common.copyQuery': 'Скопировать строку поиска',
  'common.copied': 'Строка поиска скопирована',

  'opts.title': 'Настройки поиска',
  'opts.noEpisode': 'Без номера серии',
  'opts.noSeason': 'Только название',
  'opts.order': 'Сортировка',
  'opts.normalize': 'Нормализовать название',
  'order.seeds': 'По сидам',
  'order.peers': 'По пирам',
  'order.size': 'По размеру',
  'order.date': 'По дате',
  'order.title': 'По названию',
  'alias.title': 'Название',
  'alias.absolute': 'Абсолютная',
  'alias.absoluteHint': 'Сквозной номер эпизода без сезона — так нумеруют серии аниме-трекеры',
  'alias.partial': 'API Trakt недоступен — названия только из TMDB',
  'alias.unavailable': 'Альтернативные названия недоступны — проверьте соединение и ключи API',

  'settings.language': 'Язык',
  'settings.address': 'Адрес Jackett',
  'settings.key': 'API key',
  'settings.keyPlaceholder': 'Jackett → Настройки → API Key',
  'settings.hint':
    'Ключ хранится в localStorage этого браузера вместе с данными trakt.tv — на другие устройства и в скрипт он не попадает.',
  'settings.torrserver': 'Адрес TorrServer',
  'settings.torrserverHint':
    'TorrServer хранит торренты и раздаёт их по HTTP. По умолчанию — локальный сервер; пустое поле выключает его функции.',
  'settings.player': 'Плеер для Play',
  'settings.playerHint':
    'Play открывает ссылку mpv:// или vlc://. Программу по пути браузер запустить не может — привяжите плеер к схеме в системе.',
  'settings.traktKey': 'Ключ API Trakt',
  'settings.tmdbKey': 'Ключ API TMDB',
  'settings.keysHint':
    'Алиасы Trakt и оригинальные названия TMDB наполняют список названий над поиском. Пустое поле выключает источник.',
  'settings.checkStatus': 'Проверять доступность сайтов',
  'settings.checkStatusHint':
    'При открытии списка опрашивать видимые сайты — точка показывает, отвечает ли хост. Результаты кэшируются на 30 минут.',
  'settings.excluded': 'Исключённые сайты',
  'settings.excludedHint': 'Не показывать в списке сайтов. Пусто — показываются все.',
  'settings.excludedNone': 'Ничего не выбрано',
  'settings.excludedSearch': 'Поиск по сайтам',
  'settings.excludedCount': 'Выбрано: {n}',

  'settings.saved': 'Настройки сохранены',

  'status.searching': 'Ищу…',
  'status.checking': 'Проверка…',
  'status.ok': 'Доступен',
  'status.down': 'Недоступен',
  'status.done': 'Готово',
  'status.noKey': 'Не задан API key — откройте настройки кнопкой ⚙ справа сверху',
  'status.nothingFound': 'Ничего не найдено. Попробуйте укоротить запрос — например, без года.',
  'status.httpStatus': 'Jackett ответил {status} — скорее всего неверный API key',
  'status.parseError': 'Разбор ответа: {error}',
  'status.checkAddress': 'проверьте адрес: {base}',
  'status.sitesHint': 'Клик по сайту открывает поиск в новой вкладке',

  'count.showing': 'показано {shown} из {total} (по сидам)',
  'count.releases.one': '{count} раздача',
  'count.releases.few': '{count} раздачи',
  'count.releases.many': '{count} раздач',
  'count.sites.one': '{count} сайт',
  'count.sites.few': '{count} сайта',
  'count.sites.many': '{count} сайтов',

  'torrserver.loading': 'Загружаю торренты…',
  'torrserver.noMatches': 'Нет торрентов с таким названием',
  'torrserver.empty': 'На TorrServer пока нет торрентов',
  'torrserver.disabled': 'Адрес TorrServer не задан — укажите его в настройках',
  'torrserver.error': 'TorrServer: {reason}',
  'torrserver.retry': 'Повторить',
  'torrserver.playIn': 'Смотреть в {player}',
  'torrserver.copyLink': 'Копировать ссылку на скачивание',
  'torrserver.download': 'Открыть ссылку на скачивание',
  'torrserver.file': 'Файл для запуска',
  'torrserver.files': 'файлов: {count}',
  'torrserver.cache': 'в кэше {size}',
  'torrserver.speed': 'скорость {speed}',
  'torrserver.downloadStarted': 'Скачиваю…',
  'torrserver.downloading': 'Скачано {loaded} из {total} ({percent}%)',
  'torrserver.downloaded': 'Скачано {loaded}',
  'torrserver.copied': 'Ссылка на скачивание скопирована',
  'torrserver.added': 'Добавлено в TorrServer',
  'torrserver.saved': 'Файл сохраняется',
  'torrserver.downloadFailed': 'TorrServer не начал скачивание',
  'count.torrents.one': '{count} торрент',
  'count.torrents.few': '{count} торрента',
  'count.torrents.many': '{count} торрентов',

  'sites.empty': 'Ничего не нашлось — попробуйте снять фильтры',
  'sites.search': 'Поиск',
  'sites.home': 'Главная',
  'sites.goSearch': 'С поиском',
  'sites.goHome': 'Только главная',
  'sites.searchHint': 'Открывает результаты поиска сайта с запросом',
  'sites.homeHint': 'Открывает главную страницу сайта — искать внутри',

  'item.openMagnet': 'Открыть magnet-ссылку',
  'item.downloadTorrent': 'Скачать .torrent',
  'item.toTorrserver': 'Добавить в TorrServer',

  'error.noConnection': 'нет соединения с Jackett',
  'error.timeout': 'Jackett не ответил за 60 с',
  'error.empty': 'пустой ответ Jackett',
  'error.notXml': 'Jackett вернул не XML',

  'error.torrserver.address': 'Не задан адрес TorrServer — укажите его в настройках',
  'error.torrserver.noConnection': 'нет соединения с TorrServer',
  'error.torrserver.timeout': 'TorrServer не ответил вовремя',
  'error.torrserver.status': 'TorrServer ответил {status}',
  'error.torrserver.json': 'TorrServer вернул не JSON',
  'error.torrserver.shape': 'TorrServer вернул не список торрентов',
  'error.torrserver.server': 'TorrServer: {message}',
  'error.torrserver.link': 'пустая magnet- или torrent-ссылка'
} satisfies Record<string, string>;
