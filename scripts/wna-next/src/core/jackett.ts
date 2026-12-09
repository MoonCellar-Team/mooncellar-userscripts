/**
 * Jackett: Torznab API, разбор ответа, сеть.
 *
 * CORS в Jackett по умолчанию выключен (AllowCORS: false), поэтому обычный
 * fetch со страницы trakt.tv не годится — запрос идёт через GM_xmlhttpRequest,
 * который не подчиняется CORS. Если менеджер его не дал, остаётся fetch
 * (сработает только с включённым AllowCORS).
 *
 * Страницы с предзаполненным поиском у Jackett нет (/UI/Search/Results → 404),
 * поэтому UI дёргает API сам.
 */
import { state } from './settings.ts';
import type { Release } from '../types.ts';

/** Ошибка с кодом каталога: панель переводит её через t(error.code). */
function failure(message: string, code: string): Error & { code?: string } {
  const error: Error & { code?: string } = new Error(message);
  error.code = code;
  return error;
}

/** Что отдаёт `parseResponse`: раздача плюс адрес скачивания из Jackett. */
export interface JackettRelease extends Release {
  indexer: string;
  download: string;
}

/**
 * Адрес Torznab. Без `indexer` — агрегатор `all`: Jackett опрашивает все
 * индексаторы сам и отдаёт один XML в конце. С `indexer` — только он,
 * поэтому такие запросы можно слать параллельно и рисовать по мере ответа.
 */
export function searchUrl(query: string, indexer?: string): string {
  const params = new URLSearchParams({
    apikey: state.key,
    t: 'search',
    q: query
  });
  const name = indexer ? encodeURIComponent(indexer) : 'all';
  return state.base + '/api/v2.0/indexers/' + name + '/results/torznab/api?' + params.toString();
}

/** Список настроенных индексаторов Jackett (JSON) для параллельного поиска. */
export function indexersUrl(): string {
  const params = new URLSearchParams({ configured: 'true', apikey: state.key });
  return state.base + '/api/v2.0/indexers?' + params.toString();
}

/**
 * Разбирает ответ `/api/v2.0/indexers`: массив объектов с `id` и `configured`.
 * Незнакомый формат — исключение, вызывающий уходит на запрос `all`.
 */
export function parseIndexers(text: string): string[] {
  const data: unknown = JSON.parse(text);
  const list = Array.isArray(data) ? data : [];

  return list
    .filter((entry): entry is { id?: unknown; configured?: unknown } =>
      Boolean(entry) && typeof entry === 'object'
    )
    .filter(
      (entry) =>
        typeof entry.id === 'string' &&
        entry.id !== '' &&
        entry.id !== 'all' &&
        entry.configured !== false
    )
    .map((entry) => entry.id as string);
}

export type HttpCallback = (
  error: Error | null,
  text: string,
  status: number,
  headers: string
) => void;

/**
 * GET-запрос через GM_xmlhttpRequest с запасным fetch.
 * Четвёртый аргумент колбэка — сырые заголовки ответа (нужны проверке
 * встраивания, `src/core/embed.ts`); у fetch их не получить.
 */
export function httpGet(
  url: string,
  callback: HttpCallback,
  { timeout = 60000 }: { timeout?: number; responseType?: string } = {}
): void {
  let done = false;

  const finish = (error: Error | null, text = '', status = 0, headers = '') => {
    if (done) return;
    done = true;
    callback(error, text, status, headers);
  };

  if (typeof GM_xmlhttpRequest === 'function') {
    GM_xmlhttpRequest({
      method: 'GET',
      url,
      timeout,
      onload: (response) =>
        finish(null, response.responseText, response.status, response.responseHeaders || ''),
      onerror: () => finish(failure('no connection to Jackett', 'error.noConnection')),
      ontimeout: () =>
        finish(
          failure(`Jackett did not respond within ${Math.round(timeout / 1000)} s`, 'error.timeout')
        )
    });
    return;
  }

  fetch(url)
    .then((response) => response.text().then((text) => finish(null, text, response.status, '')))
    .catch((error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
}

/** Разбирает Torznab XML в массив раздач. */
export function parseResponse(xml: string): JackettRelease[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  if (!doc || !doc.documentElement) throw failure('empty response from Jackett', 'error.empty');
  if (doc.querySelector('parsererror')) throw failure('Jackett returned non-XML', 'error.notXml');

  const root = doc.documentElement;

  if (root.localName === 'error') {
    throw new Error(root.getAttribute('description') || 'Jackett error');
  }

  return Array.from(doc.getElementsByTagName('item')).map((item) => {
    const attr = (name: string): string => {
      const nodes = Array.from(item.children).filter(
        (node) => node.localName === 'attr' && node.getAttribute('name') === name
      );
      return nodes.length ? (nodes[0] as Element).getAttribute('value') || '' : '';
    };

    const text = (tag: string): string => {
      const element = item.getElementsByTagName(tag)[0];
      return element ? (element.textContent || '').trim() : '';
    };

    let magnet = attr('magneturl');
    if (!magnet) {
      const enclosure = item.getElementsByTagName('enclosure')[0];
      const url = enclosure ? enclosure.getAttribute('url') || '' : '';
      if (url.startsWith('magnet:')) magnet = url;
    }

    return {
      title: text('title') || '(untitled)',
      indexer: text('jackettindexer'),
      size: Number(text('size')) || 0,
      seeders: Number(attr('seeders')) || 0,
      peers: Number(attr('peers')) || 0,
      // дата публикации нужна сортировке «по дате»
      date: Date.parse(text('pubDate')) || 0,
      magnet,
      kind: '',
      link: '',
      tracker: text('jackettindexer'),
      // Jackett кладёт в <link> готовый адрес скачивания с apikey внутри
      download: text('link')
    };
  });
}

/** Сколько раздач дал каждый источник: по убыванию, затем по имени. */
export function countIndexers(
  items: JackettRelease[]
): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();

  for (const item of items) {
    if (!item.indexer) continue;
    counts.set(item.indexer, (counts.get(item.indexer) || 0) + 1);
  }

  return Array.from(counts, ([name, count]) => ({ name, count })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name)
  );
}

/** Оставить раздачи выбранных источников; пустой выбор — вся выдача. */
export function filterByIndexers(
  items: JackettRelease[],
  selected: Iterable<string>
): JackettRelease[] {
  const names = new Set(selected);
  return names.size ? items.filter((item) => names.has(item.indexer)) : items;
}

export function formatSize(bytes: number): string {
  if (!bytes) return '—';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let index = 0;
  let value = bytes;

  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }

  return (value >= 100 || index === 0 ? Math.round(value) : value.toFixed(1)) + ' ' + units[index];
}

export function openDashboard(): void {
  window.open(state.base + '/UI/Dashboard', 'jackett');
}
