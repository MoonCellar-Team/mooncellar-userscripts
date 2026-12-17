/**
 * Последний вид окна для конкретного названия: вкладка, фильтры сайтов
 * и настройки поиска.
 *
 * Один ключ localStorage (`wna-next:views`) хранит карту «название → вид».
 * Ключ названия — тип и slug страницы Trakt: серии одного сериала делят
 * состояние, фильмы различаются годом в slug. Фильтры проверяются при
 * чтении, чтобы переименованный раздел или категория не оставляли окно
 * с пустым списком. Настройки поиска (порядок, охват, нормализация,
 * абсолютный номер) пишутся только явным выбором человека, поэтому
 * автоподстановка «только название» на вкладке «Сайты» в них не попадает.
 */
import type { QueryInfo, QueryScope, SortOrder } from '../types.ts';

export type ViewTab = 'jackett' | 'sites' | 'torrserver' | 'files';

export interface ViewFilters {
  lang: string;
  section: string;
  cat: string;
  /** Куда ведёт источник: all | search | home. */
  go: string;
}

/** Настройки поиска в поповере над строкой запроса. */
export interface ViewOptions {
  order: SortOrder;
  scope: QueryScope;
  normalize: boolean;
  absolute: boolean;
  /** Включать ли год в запрос; без поля — умолчание по типу (фильм: да, сериал: нет). */
  year?: boolean;
}

export interface ViewState {
  tab: ViewTab;
  filters: ViewFilters;
  /** Нет у старых записей и пока человек не трогал настройки поиска. */
  options?: ViewOptions;
}

export const VIEWS_STORAGE_KEY = 'wna-next:views';

/** Сколько названий помнить; старые вытесняются. */
const LIMIT = 200;

/** Ключ названия: `show:mobland`, `movie:the-matrix-1999`. */
export function viewKey(
  info: Pick<QueryInfo, 'slug' | 'title' | 'kind' | 'year'>
): string {
  const slug = String(info.slug || '').trim().toLowerCase();
  if (slug) return info.kind + ':' + slug;

  // у карточки без slug остаётся видимый заголовок; год разводит одноимённые фильмы
  const title = String(info.title || '').trim().toLowerCase();
  const year = info.kind === 'movie' && info.year ? '-' + info.year : '';
  return info.kind + ':' + title + year;
}

function parseOptions(value: unknown): ViewOptions | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const item = value as Record<string, unknown>;
  const options: ViewOptions = {
    order: isSortOrder(item.order) ? item.order : 'seeds',
    scope: isScope(item.scope) ? item.scope : 'full',
    normalize: item.normalize === true,
    absolute: item.absolute === true
  };
  if (typeof item.year === 'boolean') options.year = item.year;
  return options;
}

function parseView(value: unknown): ViewState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const item = value as Record<string, unknown>;
  const tab = isViewTab(item.tab) ? item.tab : null;
  if (!tab) return null;

  const filters = item.filters;
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return null;

  const source = filters as Record<string, unknown>;
  const text = (key: keyof ViewFilters): string =>
    typeof source[key] === 'string' ? (source[key] as string).trim() || 'all' : 'all';

  const view: ViewState = {
    tab,
    filters: {
      lang: text('lang'),
      section: text('section'),
      cat: text('cat'),
      go: text('go')
    }
  };

  const options = parseOptions(item.options);
  if (options) view.options = options;
  return view;
}

function readAll(): Record<string, ViewState> {
  try {
    const raw = localStorage.getItem(VIEWS_STORAGE_KEY);
    if (!raw) return {};

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

    const result: Record<string, ViewState> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const view = parseView(value);
      if (view) result[key] = view;
    }
    return result;
  } catch {
    // приватный режим, запрет storage или битый JSON — работаем как без истории
    return {};
  }
}

export function loadView(key: string): ViewState | null {
  return readAll()[key] || null;
}

function isViewTab(value: unknown): value is ViewTab {
  return value === 'jackett' || value === 'sites' || value === 'torrserver' || value === 'files';
}

function isSortOrder(value: unknown): value is SortOrder {
  return (
    value === 'seeds' ||
    value === 'peers' ||
    value === 'size' ||
    value === 'date' ||
    value === 'title'
  );
}

function isScope(value: unknown): value is QueryScope {
  return value === 'full' || value === 'season' || value === 'title';
}

/** Проверенное значение для записи: мусор из формы не попадает в localStorage. */
function cleanOptions(value: ViewOptions): ViewOptions {
  const options: ViewOptions = {
    order: isSortOrder(value.order) ? value.order : 'seeds',
    scope: isScope(value.scope) ? value.scope : 'full',
    normalize: value.normalize === true,
    absolute: value.absolute === true
  };
  if (typeof value.year === 'boolean') options.year = value.year;
  return options;
}

/**
 * Запись вида. Без `options` прежние настройки поиска сохраняются: смена
 * вкладки или фильтра не должна стирать явный выбор человека.
 */
export function saveView(key: string, view: ViewState): void {
  if (!key) return;

  const all = readAll();
  // перезапись переносит название в конец: при переполнении вытесняются давние
  const previous = all[key];
  delete all[key];
  all[key] = {
    tab: isViewTab(view.tab) ? view.tab : 'jackett',
    filters: {
      lang: String(view.filters.lang || 'all'),
      section: String(view.filters.section || 'all'),
      cat: String(view.filters.cat || 'all'),
      go: String(view.filters.go || 'all')
    }
  };

  const options = view.options ? cleanOptions(view.options) : previous?.options;
  if (options) all[key].options = options;

  const keys = Object.keys(all);
  for (const old of keys.slice(0, Math.max(0, keys.length - LIMIT))) delete all[old];

  try {
    localStorage.setItem(VIEWS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* место кончилось — вид проживёт до перезагрузки */
  }
}
