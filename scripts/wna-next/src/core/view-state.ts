/**
 * Последний вид окна для конкретного названия: вкладка и фильтры сайтов.
 *
 * Один ключ localStorage (`wna-next:views`) хранит карту «название → вид».
 * Ключ названия — тип и slug страницы Trakt: серии одного сериала делят
 * состояние, фильмы различаются годом в slug. Фильтры проверяются при
 * чтении, чтобы переименованный раздел или категория не оставляли окно
 * с пустым списком.
 */
import type { QueryInfo } from '../types.ts';

export type ViewTab = 'jackett' | 'sites' | 'torrserver';

export interface ViewFilters {
  lang: string;
  section: string;
  cat: string;
  /** Куда ведёт источник: all | search | home. */
  go: string;
}

export interface ViewState {
  tab: ViewTab;
  filters: ViewFilters;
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

function parseView(value: unknown): ViewState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const item = value as Record<string, unknown>;
  const tab: ViewTab | null =
    item.tab === 'sites'
      ? 'sites'
      : item.tab === 'jackett'
        ? 'jackett'
        : item.tab === 'torrserver'
          ? 'torrserver'
          : null;
  if (!tab) return null;

  const filters = item.filters;
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) return null;

  const source = filters as Record<string, unknown>;
  const text = (key: keyof ViewFilters): string =>
    typeof source[key] === 'string' ? (source[key] as string).trim() || 'all' : 'all';

  return {
    tab,
    filters: {
      lang: text('lang'),
      section: text('section'),
      cat: text('cat'),
      go: text('go')
    }
  };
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

export function saveView(key: string, view: ViewState): void {
  if (!key) return;

  const all = readAll();
  // перезапись переносит название в конец: при переполнении вытесняются давние
  delete all[key];
  all[key] = {
    tab: view.tab === 'sites' || view.tab === 'torrserver' ? view.tab : 'jackett',
    filters: {
      lang: String(view.filters.lang || 'all'),
      section: String(view.filters.section || 'all'),
      cat: String(view.filters.cat || 'all'),
      go: String(view.filters.go || 'all')
    }
  };

  const keys = Object.keys(all);
  for (const old of keys.slice(0, Math.max(0, keys.length - LIMIT))) delete all[old];

  try {
    localStorage.setItem(VIEWS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* место кончилось — вид проживёт до перезагрузки */
  }
}
