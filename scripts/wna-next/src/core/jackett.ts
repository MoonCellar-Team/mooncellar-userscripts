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

export function searchUrl(query: string): string {
  const params = new URLSearchParams({
    apikey: state.key,
    t: 'search',
    q: query
  });
  return state.base + '/api/v2.0/indexers/all/results/torznab/api?' + params.toString();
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
      ontimeout: () => finish(failure('Jackett did not respond within 60 s', 'error.timeout'))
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
