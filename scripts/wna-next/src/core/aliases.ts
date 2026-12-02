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
 * Ключи Trakt и TMDB — из настроек скрипта (шестерёнка → поля «Trakt API key»
 * и «TMDB API key»). Пустой ключ выключает источник: остальные запросы идут,
 * список названий просто короче.
 */
import { state } from './settings.ts';
import type { Kind } from '../types.ts';

const TRAKT_API = 'https://api.trakt.tv';
const TMDB_API = 'https://api.themoviedb.org/3';

export interface AliasInfo {
  title: string;
  slug: string;
  kind: Kind;
  season?: number | null;
  episode?: number | null;
  year?: string | number;
}

export interface Alternatives {
  titles: string[];
  absolute: number;
  failed: { trakt: boolean; tmdb: boolean };
}

interface TraktSeason {
  number?: number;
  episode_count?: number;
}

interface TraktAlias {
  title?: string;
}

interface TmdbInfo {
  original_name?: string;
  original_title?: string;
  ids?: { tmdb?: number };
}

interface TmdbTitles {
  results?: TmdbAliasTitle[];
  titles?: TmdbAliasTitle[];
}

interface TmdbAliasTitle {
  title?: string;
}

interface TmdbBase {
  ids?: { tmdb?: number };
}

interface TmdbSearchResult {
  results?: { id?: number }[];
}

function traktHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'trakt-api-version': '2',
    'trakt-api-key': state.traktKey
  };
}

/** GET → JSON; через GM_xmlhttpRequest (обход CORS), иначе fetch. */
function requestJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;

    const finish = (error: Error | null, text = '') => {
      if (done) return;
      done = true;

      if (error) {
        reject(error);
        return;
      }

      try {
        resolve(JSON.parse(text) as T);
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
      .catch((error: unknown) =>
        finish(error instanceof Error ? error : new Error(String(error)))
      );
  });
}

const normalize = (title: string | null | undefined): string =>
  String(title || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Дополняет основной заголовок альтернативными: без пустых, повторов и самого
 * основного названия (без учёта регистра и лишних пробелов).
 */
export function mergeTitles(
  main: string,
  ...groups: (string | undefined | null)[][]
): string[] {
  const seen = new Set([normalize(main)]);
  const titles: string[] = [];

  for (const group of groups) {
    for (const raw of group || []) {
      const title = String(raw || '')
        .replace(/\s+/g, ' ')
        .trim();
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
 */
export function absoluteEpisode(
  seasons: TraktSeason[] | null | undefined,
  season?: number | null,
  episode?: number | null
): number {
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

const cache = new Map<string, Promise<Alternatives>>();

/** Сброс кэша названий — после смены ключей в настройках. */
export function clearAliasCache(): void {
  cache.clear();
}

/**
 * TMDB не знает слагов Trakt: если Trakt недоступен (ключ отозван, 403),
 * берём id по названию карточки. Год сужает выдачу, если он есть.
 */
export function tmdbSearchUrl(info: AliasInfo): string {
  const type = info.kind === 'movie' ? 'movie' : 'tv';
  const params = new URLSearchParams({ query: info.title, api_key: state.tmdbKey });

  if (info.year) params.set('year', String(info.year));

  return `${TMDB_API}/search/${type}?${params.toString()}`;
}

/** Первый результат поиска TMDB → id; пусто, если ничего не нашлось. */
export function tmdbSearchId(json: TmdbSearchResult | null | undefined): string {
  const first = json && Array.isArray(json.results) ? json.results[0] : null;
  return first && first.id ? String(first.id) : '';
}

/**
 * Названия и абсолютный номер для карточки: Trakt (aliases, сезоны) и
 * TMDB (original_name, alternative_titles). Ошибки источников не валят
 * остальные — что удалось получить, то и вернётся.
 */
export function loadAlternatives(info: AliasInfo): Promise<Alternatives> {
  const key = [info.kind, info.slug || info.title, state.traktKey.length, state.tmdbKey.length].join(
    ':'
  );
  const cached = cache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<Alternatives> => {
    const type = info.kind === 'movie' ? 'movies' : 'shows';
    const tmdbType = info.kind === 'movie' ? 'movie' : 'tv';
    const slug = info.slug;

    let base: TmdbBase | null = null;
    let aliases: TraktAlias[] = [];
    let seasons: TraktSeason[] = [];
    let tmdbInfo: TmdbInfo | null = null;
    let tmdbTitles: TmdbTitles = {};
    let traktOk = false;

    if (slug && state.traktKey) {
      const headers = traktHeaders();
      const [baseResult, aliasResult, seasonResult] = await Promise.allSettled([
        requestJson<TmdbBase>(`${TRAKT_API}/${type}/${slug}`, headers),
        requestJson<TraktAlias[]>(`${TRAKT_API}/${type}/${slug}/aliases`, headers),
        info.kind === 'show'
          ? requestJson<TraktSeason[]>(`${TRAKT_API}/${type}/${slug}/seasons?extended=full`, headers)
          : Promise.resolve<TraktSeason[]>([])
      ]);

      base = baseResult.status === 'fulfilled' ? baseResult.value : null;
      aliases =
        aliasResult.status === 'fulfilled' && Array.isArray(aliasResult.value)
          ? aliasResult.value
          : [];
      seasons =
        seasonResult.status === 'fulfilled' && Array.isArray(seasonResult.value)
          ? seasonResult.value
          : [];
      traktOk = baseResult.status === 'fulfilled';
    }

    // TMDB не зависит от Trakt: id из Trakt, иначе — поиск по названию карточки
    let tmdbId = base && base.ids && base.ids.tmdb ? String(base.ids.tmdb) : '';

    if (!tmdbId && state.tmdbKey && info.title) {
      try {
        tmdbId = tmdbSearchId(await requestJson<TmdbSearchResult>(tmdbSearchUrl(info)));
      } catch {
        tmdbId = '';
      }
    }

    if (tmdbId && state.tmdbKey) {
      const [infoResult, titlesResult] = await Promise.allSettled([
        requestJson<TmdbInfo>(
          `${TMDB_API}/${tmdbType}/${tmdbId}?api_key=${state.tmdbKey}&language=en-US`
        ),
        requestJson<TmdbTitles>(
          `${TMDB_API}/${tmdbType}/${tmdbId}/alternative_titles?api_key=${state.tmdbKey}&language=en-US`
        )
      ]);

      tmdbInfo = infoResult.status === 'fulfilled' ? infoResult.value : null;
      tmdbTitles = titlesResult.status === 'fulfilled' && titlesResult.value ? titlesResult.value : {};
    }

    const tmdbOriginal = (tmdbInfo && (tmdbInfo.original_name || tmdbInfo.original_title)) || '';

    const titles = mergeTitles(
      info.title,
      [tmdbOriginal],
      aliases.map((item) => item && item.title),
      (tmdbTitles.results || []).map((item) => item && item.title),
      (tmdbTitles.titles || []).map((item) => item && item.title)
    );

    return {
      titles,
      absolute: absoluteEpisode(seasons, info.season, info.episode),
      // для честной подсказки в интерфейсе: почему список короткий
      failed: {
        trakt: !!slug && !!state.traktKey && !traktOk,
        tmdb: !!state.tmdbKey && !tmdbId
      }
    };
  })();

  cache.set(key, promise);
  return promise;
}
