/**
 * Альтернативные названия и абсолютная нумерация.
 *
 * По карточке берём данные с TMDB: каноническое название, original_name,
 * alternative_titles и число эпизодов по сезонам (для сериалов). Запросы
 * идут только по клику на карточку — не при загрузке страницы.
 *
 * Каноническое название нужно потому, что заголовок эпизодной карточки Trakt
 * не показывает: название шоу собирается из slug и теряет пунктуацию
 * («Jojo S Bizarre Adventure»). TMDB отдаёт правильное «JoJo's Bizarre
 * Adventure», и оно уточняет пунктуацию и регистр заголовка.
 *
 * Названия нужны для ру-трекеров и аниме: оригинальное японское имя или
 * локальный алиас ищется заметно лучше английского названия с Trakt.
 * Абсолютный номер — сумма эпизодов прошлых сезонов плюс текущий:
 * «Dan Da Dan 18» вместо «Dan Da Dan S02E08».
 *
 * Ключ TMDB — из настроек скрипта (шестерёнка → «TMDB API key»): пустое поле
 * выключает источник.
 */
import { state } from './settings.ts';
import { fromSlug, normalizeTitle, stripEpisodeMark } from './query.ts';
import type { Kind } from '../types.ts';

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
  /** Название из каталога — точнее собранного из slug. Пусто, если не нашлось. */
  primary: string;
  titles: string[];
  absolute: number;
  /** Год выхода из TMDB (YYYY), когда на карточке/в slug его не было. */
  year: string;
  failed: boolean;
}

export interface SeasonCount {
  season_number?: number;
  number?: number;
  episode_count?: number;
}

interface TmdbInfo {
  original_name?: string;
  original_title?: string;
  title?: string;
  name?: string;
  ids?: { tmdb?: number };
  seasons?: SeasonCount[];
  first_air_date?: string;
  release_date?: string;
}

interface TmdbTitles {
  results?: TmdbAliasTitle[];
  titles?: TmdbAliasTitle[];
}

interface TmdbAliasTitle {
  title?: string;
}

export interface TmdbSearchItem {
  id?: number;
  name?: string;
  original_name?: string;
  title?: string;
  original_title?: string;
  first_air_date?: string;
  release_date?: string;
}

interface TmdbSearchResult {
  results?: TmdbSearchItem[];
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
 * Слитный ключ без пунктуации и пробелов: «JoJo's Bizarre Adventure» и
 * «Jojo S Bizarre Adventure», «Don't Look Up» и «Dont Look Up» совпадают.
 */
const compactTitle = (title: string | null | undefined): string =>
  normalizeTitle(title).replace(/\s+/g, '');

/**
 * Ключ сравнения названий: без номера серии, учёта регистра и лишних пробелов.
 * Одно и то же название приходит из памяти, карточки и каталога в разном виде.
 */
export function titleKey(title: string | undefined | null): string {
  return normalize(stripEpisodeMark(String(title || '').replace(/\s+/g, ' ')));
}

/**
 * Названия без повторов: одинаковые строки и варианты, отличающиеся только
 * регистром, пробелами или дописанным номером серии, остаются одной строкой.
 */
export function uniqueTitles(titles: (string | undefined | null)[]): string[] {
  const seen = new Set<string>();
  const list: string[] = [];

  for (const raw of titles || []) {
    const title = stripEpisodeMark(String(raw || '').replace(/\s+/g, ' ').trim());
    const key = titleKey(title);

    if (!title || seen.has(key)) continue;

    seen.add(key);
    list.push(title);
  }

  return list;
}

/**
 * Дополняет основной заголовок альтернативными: без пустых, повторов и самого
 * основного названия (без учёта регистра и лишних пробелов).
 */
export function mergeTitles(
  main: string,
  ...groups: (string | undefined | null)[][]
): string[] {
  const seen = new Set([titleKey(main)]);
  const titles: string[] = [];

  for (const group of groups) {
    for (const raw of group || []) {
      const title = stripEpisodeMark(String(raw || '').replace(/\s+/g, ' ').trim());
      const key = normalize(title);

      if (!title || key.length < 2 || seen.has(key)) continue;

      seen.add(key);
      titles.push(title);
    }
  }

  return titles;
}

/**
 * Уточнённое название из каталога вместо собранного из ссылки.
 *
 * У эпизодной карточки Trakt заголовок не виден (alt — это название эпизода),
 * и название шоу берётся из slug: «Jojo S Bizarre Adventure». Каталог знает
 * настоящее «JoJo's Bizarre Adventure». Берём его, только если каталог
 * совпадает по буквам и цифрам без пунктуации: локализованный заголовок или
 * промах текстового поиска («Mobile Suit Gundam» → «Mobile Suit Gundam Evolve»)
 * не подменяют исходное название.
 */
export function pickCatalogTitle(current: string, catalog: string): string {
  const title = stripEpisodeMark(String(catalog || '').replace(/\s+/g, ' ').trim());

  if (!title) return '';

  const target = compactTitle(current);
  if (!target) return title;
  if (compactTitle(title) === target) return title;

  return '';
}

/**
 * Абсолютный номер эпизода: сумма эпизодов прошлых сезонов + текущий.
 * Сезон 0 (спешлы) не считается; если данных нет — возвращается номер в сезоне.
 */
export function absoluteEpisode(
  seasons: SeasonCount[] | null | undefined,
  season?: number | null,
  episode?: number | null
): number {
  if (!season || !episode) return episode || 0;
  if (!Array.isArray(seasons) || seasons.length === 0) return episode;

  let total = 0;

  for (const item of seasons) {
    const number = Number(item && (item.season_number ?? item.number));
    const count = Number(item && item.episode_count);

    if (!Number.isFinite(number) || !Number.isFinite(count) || count <= 0) continue;
    if (number >= 1 && number < season) total += count;
  }

  return total > 0 ? total + episode : episode;
}

const cache = new Map<string, Promise<Alternatives>>();

/** id одного тайтла из TMDB: по ним локальная папка сопоставляется с карточкой. */
export interface TitleIds {
  tmdb: string;
  imdb: string;
}

const idsCache = new Map<string, Promise<TitleIds>>();

/**
 * id TMDB и IMDb для карточки. Нужны, чтобы найти файл в локальной папке
 * по NFO: название в имени файла произвольное, а id — точный признак.
 */
export function loadIds(info: AliasInfo): Promise<TitleIds> {
  const key = [
    'ids',
    info.kind,
    info.slug || info.title,
    info.year || '',
    state.tmdbKey.length
  ].join(':');
  const cached = idsCache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<TitleIds> => {
    const ids: TitleIds = { tmdb: '', imdb: '' };

    ids.tmdb = await findTmdbId(info);

    if (!ids.imdb && ids.tmdb && state.tmdbKey) {
      const kind = info.kind === 'movie' ? 'movie' : 'tv';
      try {
        const external = await requestJson<{ imdb_id?: string }>(
          `${TMDB_API}/${kind}/${ids.tmdb}/external_ids?api_key=${state.tmdbKey}`
        );
        if (external && external.imdb_id) ids.imdb = String(external.imdb_id);
      } catch {
        ids.imdb = '';
      }
    }

    return ids;
  })();

  idsCache.set(key, promise);
  return promise;
}

export function clearAliasCache(): void {
  cache.clear();
  idsCache.clear();
}

/**
 * Поиск в TMDB по названию карточки. Год сужает выдачу: у фильмов параметр
 * называется `year`, у сериалов — `first_air_date_year`.
 */
export function tmdbSearchUrl(info: AliasInfo): string {
  const type = info.kind === 'movie' ? 'movie' : 'tv';
  // серия — не часть названия: «Show S01E10» в поиске TMDB не находит шоу
  const params = new URLSearchParams({
    query: stripEpisodeMark(info.title),
    api_key: state.tmdbKey
  });

  if (info.year) {
    params.set(info.kind === 'movie' ? 'year' : 'first_air_date_year', String(info.year));
  }

  return `${TMDB_API}/search/${type}?${params.toString()}`;
}

/**
 * Выбор нужного id из выдачи поиска TMDB.
 *
 * TMDB не всегда ставит точное название первым (на «Mobile Suit Gundam» выше
 * идут спин-оффы вроде «Mobile Suit Gundam Evolve»). Поэтому предпочитаем:
 *   1. точное совпадение названия и года;
 *   2. точное совпадение названия (против title/name/original_*);
 *   3. совпадение года (если название локализовано или романизировано);
 *   4. первый результат выдачи.
 */
export function tmdbSearchId(
  json: TmdbSearchResult | null | undefined,
  info?: Pick<AliasInfo, 'title' | 'slug' | 'year'>
): string {
  const items = json && Array.isArray(json.results) ? json.results.filter((item) => item && item.id) : [];
  if (items.length === 0) return '';

  if (!info) return String(items[0].id);

  const targets = new Set<string>();
  const fromTitle = compactTitle(stripEpisodeMark(info.title));
  if (fromTitle) targets.add(fromTitle);
  if (info.slug) {
    const fromSlugTitle = compactTitle(fromSlug(info.slug).title);
    if (fromSlugTitle) targets.add(fromSlugTitle);
  }
  const targetYear = info.year ? String(info.year) : '';

  let byTitle: TmdbSearchItem | null = null;
  let byYear: TmdbSearchItem | null = null;

  for (const item of items) {
    const names = [item.name, item.title, item.original_name, item.original_title]
      .map((value) => compactTitle(value))
      .filter(Boolean);
    const exactTitle = targets.size > 0 && names.some((name) => targets.has(name));
    const itemYear = String(item.release_date || item.first_air_date || '').slice(0, 4);
    const exactYear = !!targetYear && itemYear === targetYear;

    if (exactTitle && exactYear) return String(item.id);
    if (exactTitle && !byTitle) byTitle = item;
    if (exactYear && !byYear) byYear = item;
  }

  const picked = byTitle || byYear || items[0];
  return picked && picked.id ? String(picked.id) : '';
}

/** Ищет id в TMDB: с годом (если известен) и при пустой выдаче — без года. */
async function findTmdbId(info: AliasInfo): Promise<string> {
  if (!state.tmdbKey || !info.title) return '';

  try {
    const id = tmdbSearchId(await requestJson<TmdbSearchResult>(tmdbSearchUrl(info)), info);
    if (id || !info.year) return id;

    const withoutYear: AliasInfo = { ...info, year: undefined };
    return tmdbSearchId(await requestJson<TmdbSearchResult>(tmdbSearchUrl(withoutYear)), info);
  } catch {
    return '';
  }
}

/** Год выхода (YYYY) из ответа TMDB (`/movie/{id}` или `/tv/{id}`). */
export function tmdbYear(
  info: Pick<TmdbInfo, 'release_date' | 'first_air_date'> | null | undefined
): string {
  const raw = (info && (info.release_date || info.first_air_date)) || '';
  const match = /^(\d{4})/.exec(String(raw).trim());
  return match ? match[1] : '';
}

/**
 * Названия и абсолютный номер для карточки из TMDB (original_name,
 * alternative_titles, сезоны). Ошибка одного запроса не валит остальные.
 */
export function loadAlternatives(info: AliasInfo): Promise<Alternatives> {
  const key = [
    info.kind,
    info.slug || info.title,
    info.year || '',
    state.tmdbKey.length
  ].join(':');
  const cached = cache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<Alternatives> => {
    const tmdbType = info.kind === 'movie' ? 'movie' : 'tv';

    let tmdbInfo: TmdbInfo | null = null;
    let tmdbTitles: TmdbTitles = {};

    const tmdbId = await findTmdbId(info);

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
    const tmdbTitle = (tmdbInfo && (tmdbInfo.title || tmdbInfo.name)) || '';
    const primary =
      String(tmdbTitle)
        .replace(/\s+/g, ' ')
        .trim() || '';
    const seasons =
      info.kind === 'show' && tmdbInfo && Array.isArray(tmdbInfo.seasons) ? tmdbInfo.seasons : [];

    const titles = mergeTitles(
      info.title,
      [primary],
      [tmdbOriginal],
      (tmdbTitles.results || []).map((item) => item && item.title),
      (tmdbTitles.titles || []).map((item) => item && item.title)
    );

    return {
      primary,
      titles,
      absolute: absoluteEpisode(seasons, info.season, info.episode),
      year: tmdbYear(tmdbInfo),
      failed: !!state.tmdbKey && !tmdbId
    };
  })();

  cache.set(key, promise);
  return promise;
}
