/**
 * Содержательные селекторы app.trakt.tv: классы `trakt-*` и `header-search`
 * живут в разметке сайта, `svelte-*` только хешируются и не годятся.
 */

/**
 * Строки выдачи страницы `/search` и палитры «Spotlight»: результат поиска
 * (`trakt-search-result-list` внутри `.trakt-search-results-container`) и
 * сама палитра (`.trakt-spotlight-palette`). На превью результата кнопке
 * не место: она закрывает постер и открывает окно вместо перехода.
 */
export const SEARCH_RESULT =
  'trakt-search-result-list, .trakt-search-results-container, .trakt-spotlight-palette';

/**
 * Поиск в шапке сайта: поле и панель результатов лежат внутри
 * `<search class="header-search">`, страница под ним не меняется
 * (например, `/users/<slug>/progress`). Панель появляется только при вводе.
 */
const HEADER_SEARCH = 'search.header-search, .header-search';

/** Выдвижная панель и диалог Trakt: поиск может открыться и в таком слое. */
const LAYER = '.trakt-drawer, dialog, [role="dialog"]';

/** Поле поиска внутри слоя: по нему слой и опознаётся как поиск. */
const SEARCH_FIELD = '.trakt-search-input, .trakt-search, [role="search"]';

/** Страница поиска (`/search` и её режимы вроде `/search/people`). */
export function isSearchPage(): boolean {
  return location.pathname === '/search' || location.pathname.startsWith('/search/');
}

/**
 * Элемент — часть интерфейса поиска: страница, поиск в шапке, палитра,
 * выдвижная панель или диалог с поиском.
 */
export function inSearchUI(element: Element): boolean {
  if (isSearchPage()) return true;
  if (element.closest(SEARCH_RESULT)) return true;
  if (element.closest(HEADER_SEARCH)) return true;

  const layer = element.closest(LAYER);
  return Boolean(layer && layer.querySelector(SEARCH_FIELD));
}
