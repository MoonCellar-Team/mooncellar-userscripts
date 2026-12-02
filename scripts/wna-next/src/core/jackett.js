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
import { state } from './settings.js';

/** Ошибка с кодом каталога: панель переводит её через t(error.code). */
function failure(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

export function searchUrl(query) {
  const params = new URLSearchParams({
    apikey: state.key,
    t: 'search',
    q: query
  });
  return state.base + '/api/v2.0/indexers/all/results/torznab/api?' + params.toString();
}

/** GET с колбэком (err, text, status) — общий вход для обоих способов. */
/**
 * GET-запрос через GM_xmlhttpRequest с запасным fetch.
 * Четвёртый аргумент колбэка — сырые заголовки ответа (нужны проверке
 * встраивания, `src/core/embed.js`); у fetch их не получить.
 */
export function httpGet(url, callback, { timeout = 60000 } = {}) {
  let done = false;

  const finish = (error, text, status, headers) => {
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
        finish(null, response.responseText, response.status, response.responseHeaders),
      onerror: () => finish(failure('no connection to Jackett', 'error.noConnection')),
      ontimeout: () => finish(failure('Jackett did not respond within 60 s', 'error.timeout'))
    });
    return;
  }

  fetch(url)
    .then((response) => response.text().then((text) => finish(null, text, response.status, '')))
    .catch((error) => finish(error));
}

/**
 * Разбирает Torznab XML в массив раздач.
 * @param {string} xml
 * @returns {Array<{title, indexer, size, seeders, peers, date, magnet, download}>}
 */
export function parseResponse(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');

  if (!doc || !doc.documentElement) throw failure('empty response from Jackett', 'error.empty');
  if (doc.querySelector('parsererror')) throw failure('Jackett returned non-XML', 'error.notXml');

  const root = doc.documentElement;

  if (root.localName === 'error') {
    throw new Error(root.getAttribute('description') || 'Jackett error');
  }

  return Array.from(doc.getElementsByTagName('item')).map((item) => {
    const attr = (name) => {
      const nodes = Array.from(item.children).filter(
        (node) => node.localName === 'attr' && node.getAttribute('name') === name
      );
      return nodes.length ? nodes[0].getAttribute('value') : '';
    };

    const text = (tag) => {
      const el = item.getElementsByTagName(tag)[0];
      return el ? (el.textContent || '').trim() : '';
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
      // Jackett кладёт в <link> готовый адрес скачивания с apikey внутри
      download: text('link')
    };
  });
}

export function formatSize(bytes) {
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

export function openDashboard() {
  window.open(state.base + '/UI/Dashboard', 'jackett');
}
