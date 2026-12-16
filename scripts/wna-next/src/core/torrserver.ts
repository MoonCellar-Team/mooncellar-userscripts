/**
 * TorrServer: список торрентов, добавление и ссылки на поток.
 *
 * TorrServer — локальный сервер раздач (по умолчанию 127.0.0.1:8090). Он
 * принимает magnet-ссылки и .torrent, хранит торренты и раздаёт их по HTTP:
 * `/play/{hash}/{fileId}` — одновременно поток для плеера и файл для
 * скачивания, поэтому отдельная «ссылка на скачивание» не нужна.
 *
 * API — POST `/torrents` с JSON `{action, ...}`: `list` возвращает массив
 * торрентов, `add` принимает `link` (magnet или .torrent), `title`, `poster`
 * и `save_to_db` (добавить насовсем, а не только на время сеанса).
 *
 * CORS у TorrServer нет, а страница trakt.tv — чужой origin, поэтому запросы
 * идут через GM_xmlhttpRequest; fetch оставлен запасным вариантом.
 */
import { state } from './settings.ts';

/** Ошибка с кодом: панель переводит её через t(error.code). */
function failure(message: string, code: string): Error & { code?: string } {
  const error: Error & { code?: string } = new Error(message);
  error.code = code;
  return error;
}

/** Файл внутри торрента; `id` — индекс для `/play/{hash}/{id}`. */
export interface TorrFile {
  id: number;
  path: string;
  length: number;
}

/** Торрент в том виде, в каком его показывает панель. */
export interface Torrent {
  hash: string;
  name: string;
  title: string;
  poster: string;
  /** Код состояния TorrServer: 3 — раздаётся, 2 — на паузе… */
  stat: number;
  statString: string;
  size: number;
  /** Сколько байт уже в кэше TorrServer; 0 — сервер ничего не сообщил. */
  loaded: number;
  /** Скорость скачивания в байтах в секунду; 0 — торрент не качается. */
  speed: number;
  /** Скорость отдачи в байтах в секунду; 0 — ничего не отдаётся. */
  upload: number;
  /** Пиры, с которыми идёт обмен, и все найденные пиры. */
  activePeers: number;
  peers: number;
  /** Подключённые сиды: сервер отдаёт только их число. */
  seeds: number;
  files: TorrFile[];
}

export type TorrCallback = (error: Error | null, body: string, status: number) => void;

const REQUEST_TIMEOUT = 20000;

function baseUrl(): string {
  return state.torrserver;
}

/** Адрес API торрентов; база — для тестов без живого сервера. */
export function torrentsUrl(base = baseUrl()): string {
  return base.replace(/\/+$/, '') + '/torrents';
}

/**
 * Ссылка на файл торрента: и поток для mpv/vlc, и скачивание через меню
 * браузера. Хеш кодируется — в magnet он бывает в разном регистре.
 */
export function playUrl(hash: string, fileId: number, base = baseUrl()): string {
  const clean = encodeURIComponent(String(hash || '').trim());
  const index = Math.trunc(Number(fileId) || 0);
  return base.replace(/\/+$/, '') + '/play/' + clean + '/' + index;
}

/**
 * Ссылка для плеера: `/stream/{имя}?link=…&index=…&play` — тот же поток, что
 * `/play`, но имя в пути становится заголовком окна mpv/VLC. TorrServer не
 * присылает Content-Disposition, поэтому плеер берёт название из адреса:
 * с `/play/{hash}/{id}` в окне видно только номер файла.
 *
 * `link` принимает голый infohash (так же его разбирает `/play`), а `/stream`
 * сам переводит торрент из базы в раздачу. Пустое имя — обычный `/play`.
 */
export function playerUrl(hash: string, fileId: number, name: string, base = baseUrl()): string {
  const clean = encodeURIComponent(String(hash || '').trim());
  const index = Math.trunc(Number(fileId) || 0);
  const title = String(name || '').replace(/[\\/]+/g, ' ').trim();
  if (!clean || !title) return playUrl(hash, fileId, base);
  return (
    base.replace(/\/+$/, '') +
    '/stream/' +
    encodeURIComponent(title) +
    '?link=' +
    clean +
    '&index=' +
    index +
    '&play=1'
  );
}

/** Видеофайлы, которые плеер умеет открыть напрямую. */
const VIDEO_EXT = /\.(mp4|m4v|mkv|avi|webm|mov|mpe?g|ts|m2ts|flv|wmv|ogv)$/i;

/**
 * Файл для запуска по умолчанию: самый крупный видеофайл. Если видео в
 * торренте нет (архив или раздача без расширений) — просто самый крупный
 * файл: плеер всё равно попробует его открыть.
 */
export function videoFile(files: TorrFile[]): TorrFile | null {
  const videos = files.filter((file) => VIDEO_EXT.test(file.path));
  const pool = videos.length ? videos : files;
  let best: TorrFile | null = null;
  for (const file of pool) {
    if (!best || Number(file.length) > Number(best.length)) best = file;
  }
  return best;
}

/** Слова названия: регистр не важен, знаки препинания — разделители. */
function titleWords(value: string): string[] {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Подходит ли торрент под название: каждое слово запроса должно встретиться
 * в заголовке или имени торрента. Пустое название подходит всем.
 */
export function matchesTitle(torrent: Torrent, needle: string): boolean {
  const words = titleWords(needle);
  if (!words.length) return true;

  const haystack = titleWords(`${torrent.title} ${torrent.name}`);
  return words.every((word) => haystack.some((part) => part.includes(word)));
}

/** Последний сегмент пути: в торренте файлы лежат в папках раздачи. */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? '';
}

/**
 * Имя файла для сохранения: базовое имя выбранного файла торрента.
 * Путь из торрента приходит с папками — менеджер загрузок их не примет.
 */
export function downloadName(torrent: Torrent, fileId: number): string {
  const file = torrent.files.find((item) => item.id === fileId);
  const base = fileName(file?.path ?? '') || `${torrent.title || torrent.name || 'torrent'}.mkv`;
  const safe = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 180);

  return safe || 'torrent.mkv';
}

export type SaveHandler = (error: string | null) => void;

/** Ход скачивания: браузер отдаёт loaded и, если может, total. */
export interface SaveProgress {
  loaded: number;
  total: number;
}

export type SaveProgressHandler = (progress: SaveProgress) => void;

/**
 * Сохраняет поток через менеджер загрузок (`GM_download`).
 * Возвращает false, если менеджер не умеет: тогда вызывающий открывает
 * ссылку в вкладке, как раньше. `progress` вызывается, пока менеджер
 * сообщает о ходе загрузки; total может быть 0, если неизвестен.
 */
export function saveFile(
  url: string,
  name: string,
  done: SaveHandler,
  progress?: SaveProgressHandler
): boolean {
  const manager = globalThis as {
    GM_download?: GmDownload;
    GM?: { download?: GmDownload };
  };
  const download = manager.GM_download ?? manager.GM?.download;

  if (typeof download !== 'function') return false;

  try {
    download({
      url,
      name,
      onprogress: (event) =>
        progress?.({
          loaded: Math.max(0, Number(event?.loaded) || 0),
          total: Math.max(0, Number(event?.total) || 0)
        }),
      onload: () => done(null),
      onerror: (error) => done(error?.details?.reason ?? error?.error ?? 'error')
    });
  } catch {
    return false;
  }

  return true;
}

/**
 * Ссылка для обработчика схемы `wna://` (tools/wna-player).
 *
 * Браузер не запускает программу по пути: он умеет только отдать ссылку
 * системному обработчику. Схема `mpv://` для этого не годится — на Linux она
 * обычно ни за кем не закреплена, а если закреплена, плеер получает URL целиком
 * и открывает пустое окно. Обработчик разбирает `player` и `target` и сам зовёт
 * `mpv`/`vlc` с путём или адресом, поэтому target percent-encoded: иначе
 * `http://…` разрежется по `&` и `#`.
 */
/**
 * Ссылка для обработчика схемы. `root` — имя выбранной в браузере папки:
 * абсолютный путь к ней браузер не знает, поэтому обработчик находит её сам,
 * а `target` тогда относителен папке. `title` — подпись окна плеера: адреса
 * TorrServer всегда идут с `?link=…&index=…`, и без неё плеер показывает
 * заголовком весь запрос; старые обработчики параметр просто игнорируют.
 * `session` — идентификатор сеанса скробблинга: с ним обработчик открывает
 * отдельный IPC-сокет mpv и регистрирует сеанс в wna-scrobbler, чтобы
 * несколько плееров могли работать одновременно.
 */
export function launchUrl(
  player: string,
  target: string,
  root = '',
  bin = '',
  title = '',
  session = ''
): string {
  const kind = player === 'vlc' ? 'vlc' : 'mpv';
  const tail = (root ? '&root=' + encodeURIComponent(root) : '') +
    (bin ? '&bin=' + encodeURIComponent(bin) : '') +
    (title ? '&title=' + encodeURIComponent(title) : '') +
    (session ? '&session=' + encodeURIComponent(session) : '');
  return 'wna://open?player=' + kind + '&target=' + encodeURIComponent(target) + tail;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Первое строковое поле из списка: сервер менял регистр ключей между версиями. */
function text(source: Record<string, unknown>, names: string[]): string {
  for (const name of names) {
    const value = source[name];
    if (typeof value === 'string' && value) return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function count(source: Record<string, unknown>, names: string[]): number {
  for (const name of names) {
    const value = Number(source[name]);
    if (Number.isFinite(value) && value !== 0) return value;
  }
  return 0;
}

/**
 * Целое из источника или null, если поля нет. Для id файла: ноль — законный
 * индекс первого файла, поэтому `count` с пропуском нулей здесь не годится.
 */
function integer(source: Record<string, unknown>, names: string[]): number | null {
  for (const name of names) {
    const value = source[name];
    const parsed = typeof value === 'string' && !value.trim() ? NaN : Number(value);
    if (Number.isFinite(parsed)) return Math.trunc(parsed);
  }
  return null;
}

/**
 * Файлы торрента. Свежий статус отдаёт `file_stats`, а сохранённый в базе
 * торрент — только `data` (JSON-строка `{"TorrServer":{"Files":[{"id":1,…}]}}`).
 * Без второго поля у торрента из базы был бы неизвестный индекс файла, и
 * `/play/{hash}/0` возвращал бы пустой ответ.
 */
function filesOf(source: Record<string, unknown>): TorrFile[] {
  const raw = source.file_stats ?? source.fileStats ?? source.FileStats;
  const list = Array.isArray(raw) && raw.length ? raw : dataFiles(source);

  return list.filter(isRecord).map((item, index) => ({
    id: integer(item, ['id', 'Id']) ?? index + 1,
    path: text(item, ['path', 'Path']),
    length: count(item, ['length', 'Length'])
  }));
}

function dataFiles(source: Record<string, unknown>): unknown[] {
  let data = source.data ?? source.Data;

  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch {
      return [];
    }
  }

  if (!isRecord(data)) return [];
  const server = isRecord(data.TorrServer) ? data.TorrServer : data;
  return Array.isArray(server.Files) ? server.Files : [];
}

function torrentOf(item: Record<string, unknown>): Torrent {
  const name = text(item, ['name', 'Name']);

  return {
    hash: text(item, ['hash', 'Hash']).trim(),
    name,
    title: text(item, ['title', 'Title']) || name,
    poster: text(item, ['poster', 'Poster']),
    stat: count(item, ['stat', 'Stat']),
    statString: text(item, ['stat_string', 'statString', 'StatString']),
    size: count(item, ['torrent_size', 'torrentSize', 'Size']),
    // сервер отдаёт кэш и скорость только у работающего торрента
    loaded: count(item, ['loaded_size', 'loadedSize', 'LoadedSize']),
    speed: count(item, ['download_speed', 'downloadSpeed', 'DownloadSpeed']),
    upload: count(item, ['upload_speed', 'uploadSpeed', 'UploadSpeed']),
    activePeers: count(item, ['active_peers', 'activePeers', 'ActivePeers']),
    peers: count(item, ['total_peers', 'totalPeers', 'TotalPeers']),
    seeds: count(item, ['connected_seeders', 'connectedSeeders', 'ConnectedSeeders']),
    files: filesOf(item)
  };
}

/**
 * Разбирает ответ `list`. Текущий API отдаёт массив; объект с полем
 * `torrents` понимается на случай старых сборок. Всё остальное — ошибка:
 * молча показать пустой список значило бы соврать об отсутствии торрентов.
 */
export function parseTorrents(value: unknown): Torrent[] {
  let list: unknown[] | null = Array.isArray(value) ? value : null;

  if (!list && isRecord(value) && Array.isArray(value.torrents)) {
    list = value.torrents;
  }

  if (!list) throw failure('TorrServer returned no torrent list', 'error.torrserver.shape');

  return list.filter(isRecord).map(torrentOf);
}

/** Сообщение об ошибке, которое сервер прислал JSON-объектом с `error`. */
function serverMessage(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed) && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // не JSON — это не сообщение об ошибке
  }
  return '';
}

/**
 * POST `/torrents` через GM_xmlhttpRequest с запасным fetch.
 * Колбэк получает тело ответа и статус; коды ошибок — `error.torrserver.*`.
 */
function request(
  action: string,
  payload: Record<string, unknown>,
  callback: TorrCallback,
  { timeout = REQUEST_TIMEOUT }: { timeout?: number } = {}
): void {
  let done = false;
  const finish = (error: Error | null, body = '', status = 0): void => {
    if (done) return;
    done = true;
    callback(error, body, status);
  };

  const base = baseUrl();
  if (!base) {
    finish(failure('TorrServer address is empty', 'error.torrserver.address'));
    return;
  }

  const url = torrentsUrl(base);
  const headers = { 'Content-Type': 'application/json' };
  const data = JSON.stringify({ action, ...payload });

  if (typeof GM_xmlhttpRequest === 'function') {
    GM_xmlhttpRequest({
      method: 'POST',
      url,
      headers,
      data,
      timeout,
      onload: (response) => {
        if (response.status >= 400) {
          finish(
            failure('TorrServer responded ' + response.status, 'error.torrserver.status'),
            response.responseText,
            response.status
          );
          return;
        }
        finish(null, response.responseText, response.status);
      },
      onerror: () =>
        finish(failure('no connection to TorrServer', 'error.torrserver.noConnection')),
      ontimeout: () =>
        finish(failure('TorrServer did not respond in time', 'error.torrserver.timeout'))
    });
    return;
  }

  fetch(url, { method: 'POST', headers, body: data })
    .then((response) =>
      response.text().then((body) => {
        if (!response.ok) {
          finish(
            failure('TorrServer responded ' + response.status, 'error.torrserver.status'),
            body,
            response.status
          );
          return;
        }
        finish(null, body, response.status);
      })
    )
    .catch((error: unknown) =>
      finish(
        failure(
          error instanceof Error ? error.message : String(error),
          'error.torrserver.noConnection'
        )
      )
    );
}

/** Список торрентов сервера. */
export function loadTorrents(
  callback: (error: Error | null, torrents: Torrent[]) => void,
  options: { timeout?: number } = {}
): void {
  request(
    'list',
    {},
    (error, body) => {
      if (error) {
        callback(error, []);
        return;
      }

      const message = serverMessage(body);
      if (message) {
        callback(failure(message, 'error.torrserver.server'), []);
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(body);
      } catch {
        callback(failure('TorrServer returned non-JSON', 'error.torrserver.json'), []);
        return;
      }

      try {
        callback(null, parseTorrents(parsed));
      } catch (shapeError) {
        callback(
          shapeError instanceof Error
            ? shapeError
            : failure('TorrServer returned no torrent list', 'error.torrserver.shape'),
          []
        );
      }
    },
    options
  );
}

/**
 * Добавляет magnet или .torrent. `save_to_db` — торрент остаётся в базе
 * сервера после остановки, иначе он живёт только до перезапуска.
 */
export function addTorrent(
  link: unknown,
  { title = '', poster = '' }: { title?: unknown; poster?: unknown } = {},
  callback: (error: Error | null) => void,
  options: { timeout?: number } = {}
): void {
  const target = String(link || '').trim();
  if (!target) {
    callback(failure('empty magnet or torrent link', 'error.torrserver.link'));
    return;
  }

  request(
    'add',
    {
      link: target,
      title: String(title || '').trim(),
      poster: String(poster || '').trim(),
      save_to_db: true
    },
    (error, body) => {
      if (error) {
        callback(error);
        return;
      }

      const message = serverMessage(body);
      callback(message ? failure(message, 'error.torrserver.server') : null);
    },
    options
  );
}

/**
 * Убирает раздачу с сервера (`rem`): она пропадает из списка TorrServer;
 * файлы, уже сохранённые в браузере, остаются. API требует хеш раздачи.
 */
export function removeTorrent(
  hash: unknown,
  callback: (error: Error | null) => void,
  options: { timeout?: number } = {}
): void {
  const target = String(hash || '').trim();
  if (!target) {
    callback(failure('empty torrent hash', 'error.torrserver.hash'));
    return;
  }

  request(
    'rem',
    { hash: target },
    (error, body) => {
      if (error) {
        callback(error);
        return;
      }

      const message = serverMessage(body);
      callback(message ? failure(message, 'error.torrserver.server') : null);
    },
    options
  );
}
