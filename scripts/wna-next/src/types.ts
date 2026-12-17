/** Общие типы скрипта. */

export type Kind = 'show' | 'movie';

/** Сколько от серии оставить в запросе. */
export type QueryScope = 'full' | 'season' | 'title';

/** Разобранный путь Trakt + собранный запрос. */
export interface QueryInfo {
  title: string;
  slug: string;
  kind: Kind;
  season: number | null;
  episode: number | null;
  year?: string | number;
  q: string;
}

/** Вход для `buildQueryFromCard`: всё, что видно на карточке. */
export interface CardInput {
  href: string;
  visible?: string;
  cardText?: string;
  cardHrefs?: string[];
}

/** Части для `composeQuery`. */
export interface ComposeInput {
  title: string;
  kind: Kind;
  season?: number | null;
  episode?: number | null;
  year?: string | number;
  absolute?: number | null;
  scope?: QueryScope;
  /** Включать ли год в запрос; по умолчанию — да для фильмов, нет для сериалов. */
  includeYear?: boolean;
}

/** Сайт в базе после разворачивания: язык, раздел, категория. */
export interface Site {
  lang: string;
  section: string;
  cat: string;
  name: string;
  link: string;
  space?: string;
}

/** Раздача из ответа Jackett. */
export interface Release {
  title: string;
  link: string;
  magnet: string;
  size: number;
  seeders: number;
  peers: number;
  tracker: string;
  date: number;
  kind: string;
}

/** Ответ Jackett либо ошибка с кодом для перевода. */
export interface SearchResult {
  items: Release[];
  total: number;
  error: { code: string } | null;
}

export type StatusKind = '' | 'ok' | 'error' | 'hint' | 'empty' | 'busy';

/** Порядок выдачи. */
export type SortOrder = 'seeds' | 'peers' | 'size' | 'date' | 'title';

/** Формат файлов базы: язык → раздел → категория → сайт. */
export interface SourceSite {
  name: string;
  link: string;
  space?: string;
}

export interface SourceGroup {
  name: string;
  list: SourceSite[];
}

export interface SourceSection {
  name: string;
  list: SourceGroup[];
}
