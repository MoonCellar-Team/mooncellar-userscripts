/**
 * Альтернативные названия и абсолютная нумерация.
 *
 * Как в старом trakt-watch-now-alternative: по карточке берём с Trakt
 * (aliases + сезоны с числом эпизодов) и с TMDB (original_name и
 * alternative_titles). Это единственные сетевые запросы в скрипте, кроме
 * Jackett, и идут они только по клику на карточку — не при загрузке страницы.
 *
 * Названия нужны для ру-трекеров и аниме: оригинальное японское имя или
 * русский алиас ищется заметно лучше английского названия с Trakt.
 * Абсолютный номер — сумма эпизодов прошлых сезонов плюс текущий: «Dan Da Dan 18»
 * вместо «Dan Da Dan S02E08».
 *
 * Ключи — публичные ключи старого проекта (sergeyhist): читают только
 * каталоги названий. Своих ключей у скрипта нет, чтобы не просить у
 * пользователя регистрацию на двух сервисах ради одного выпадающего списка.
 */
const TRAKT_API = 'https://api.trakt.tv';
const TMDB_API = 'https://api.themoviedb.org/3';

const TRAKT_KEY = 'd87cd4dc7419e7be1f670003b112ccbd66c4a67e8f360c71abd7a9aef8f46e8d';
const TMDB_KEY = 'a6dc8b1bcbeeaf4c970242298ccf059f';

const TRAKT_HEADERS = {
  'Content-Type': 'application/json',
  'trakt-api-version': '2',
  'trakt-api-key': TRAKT_KEY
};

/** GET → JSON; через GM_xmlhttpRequest (обход CORS), иначе fetch. */
function requestJson(url, headers = {}) {
  return new Promise((resolve, reject) => {
    let done = false;

    const finish = (error, text) => {
      if (done) return;
      done = true;

      if (error) {
        reject(error);
        return;
      }

      try {
        resolve(JSON.parse(text));
      } catch (parseError) {
        reject(parseError);
      }
    };

    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers,
        timeout: 15000,
        onload: (response) => {
          if (response.status >= 400) {
            finish(new Error('HTTP ' + response.status));
            return;
          }
          finish(null, response.responseText);
        },
        onerror: () => finish(new Error('network')),
        ontimeout: () => finish(new Error('timeout'))
      });
      return;
    }

    fetch(url, { headers })
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.text();
      })
      .then((text) => finish(null, text))
      .catch((error) => finish(error));
  });
}

const normalize = (title) => String(title || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Дополняет основной заголовок альтернативными: без пустых, повторов и самого
 * основного названия (без учёта регистра и лишних пробелов).
 *
 * @param {string} main основной заголовок с карточки
 * @param {Array<Array<string>>} groups названия из разных источников
 * @returns {string[]}
 */
export function mergeTitles(main, ...groups) {
  const seen = new Set([normalize(main)]);
  const titles = [];

  for (const group of groups) {
    for (const raw of group || []) {
      const title = String(raw || '').replace(/\s+/g, ' ').trim();
      const key = normalize(title);

      if (!title || key.length < 2 || seen.has(key)) continue;

      seen.add(key);
      titles.push(title);
    }
  }

  return titles;
}

/**
 * Абсолютный номер эпизода: сумма эпизодов прошлых сезонов + текущий.
 * Сезон 0 (спешлы) не считается; если данных нет — возвращается номер в сезоне.
 *
 * @param {Array<{number: number, episode_count: number}>} seasons сезоны с Trakt
 * @param {number} season текущий сезон
 * @param {number} episode текущий эпизод
 * @returns {number}
 */
export function absoluteEpisode(seasons, season, episode) {
  if (!season || !episode) return episode || 0;
  if (!Array.isArray(seasons) || seasons.length === 0) return episode;

  let total = 0;

  for (const item of seasons) {
    const number = Number(item && item.number);
    const count = Number(item && item.episode_count);

    if (!Number.isFinite(number) || !Number.isFinite(count) || count <= 0) continue;
    if (number >= 1 && number < season) total += count;
  }

  return total > 0 ? total + episode : episode;
}

const cache = new Map();

/**
 * Названия и абсолютный номер для карточки: Trakt (aliases, сезоны) и
 * TMDB (original_name, alternative_titles). Ошибки источников не валят
 * остальные — что удалось получить, то и вернётся.
 *
 * @param {{title: string, slug: string, kind: 'show'|'movie', season?: number, episode?: number}} info
 * @returns {Promise<{titles: string[], absolute: number}>}
 */
export function loadAlternatives(info) {
  const key = `${info.kind}:${info.slug || info.title}`;
  if (cache.has(key)) return cache.get(key);

  const promise = (async () => {
    const type = info.kind === 'movie' ? 'movies' : 'shows';
    const tmdbType = info.kind === 'movie' ? 'movie' : 'tv';
    const slug = info.slug;

    let base = null;
    let aliases = [];
    let seasons = [];
    let tmdbInfo = null;
    let tmdbTitles = [];

    if (slug) {
      const [baseResult, aliasResult, seasonResult] = await Promise.allSettled([
        requestJson(`${TRAKT_API}/${type}/${slug}`, TRAKT_HEADERS),
        requestJson(`${TRAKT_API}/${type}/${slug}/aliases`, TRAKT_HEADERS),
        info.kind === 'show'
          ? requestJson(`${TRAKT_API}/${type}/${slug}/seasons?extended=full`, TRAKT_HEADERS)
          : Promise.resolve([])
      ]);

      base = baseResult.status === 'fulfilled' ? baseResult.value : null;
      aliases = aliasResult.status === 'fulfilled' && Array.isArray(aliasResult.value) ? aliasResult.value : [];
      seasons = seasonResult.status === 'fulfilled' && Array.isArray(seasonResult.value) ? seasonResult.value : [];

      const tmdbId = base && base.ids && base.ids.tmdb;

      if (tmdbId) {
        const [infoResult, titlesResult] = await Promise.allSettled([
          requestJson(`${TMDB_API}/${tmdbType}/${tmdbId}?api_key=${TMDB_KEY}&language=en-US`),
          requestJson(`${TMDB_API}/${tmdbType}/${tmdbId}/alternative_titles?api_key=${TMDB_KEY}&language=en-US`)
        ]);

        tmdbInfo = infoResult.status === 'fulfilled' ? infoResult.value : null;
        tmdbTitles = titlesResult.status === 'fulfilled' && titlesResult.value ? titlesResult.value : {};
      }
    }

    const tmdbOriginal =
      (tmdbInfo && (tmdbInfo.original_name || tmdbInfo.original_title)) || '';

    const titles = mergeTitles(
      info.title,
      [tmdbOriginal],
      aliases.map((item) => item && item.title),
      (tmdbTitles.results || []).map((item) => item && item.title),
      (tmdbTitles.titles || []).map((item) => item && item.title)
    );

    return {
      titles,
      absolute: absoluteEpisode(seasons, info.season, info.episode)
    };
  })();

  cache.set(key, promise);
  return promise;
}
