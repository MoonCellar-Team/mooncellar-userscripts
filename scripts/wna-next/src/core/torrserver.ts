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
import type { SortOrder } from '../types.ts';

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
  /** Когда торрент добавлен (время сервера, секунды); 0 — сервер не сообщил. */
  added: number;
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

/** Внешние текстовые субтитры, которые mpv/VLC умеют открывать по HTTP. */
const SUBTITLE_EXT = /\.(srt|ass|ssa|vtt)$/i;

/** Ограничение числа автоподтягиваемых дорожек, чтобы не перегружать TorrServer и URL. */
export const MAX_SUBTITLES = 12;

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

interface PathParts {
  dir: string;
  name: string;
  stem: string;
  parts: string[];
}

function splitPath(raw: string): PathParts {
  const normalized = String(raw || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = normalized.split('/').filter(Boolean);
  const name = parts[parts.length - 1] ?? '';
  const dir = parts.slice(0, -1).join('/').toLowerCase();
  const dot = name.lastIndexOf('.');
  const stem = (dot > 0 ? name.slice(0, dot) : name).toLowerCase();
  return { dir, name, stem, parts: parts.map((p) => p.toLowerCase()) };
}

function isStemMatch(videoStem: string, subStem: string): boolean {
  if (!videoStem || !subStem) return false;
  if (subStem === videoStem) return true;
  if (!subStem.startsWith(videoStem)) return false;
  return /^[\s._\-\[\]()]/.test(subStem.slice(videoStem.length));
}

function hasMatchingParentDir(videoStem: string, subParts: string[]): boolean {
  if (!videoStem || subParts.length < 2) return false;
  for (let i = 0; i < subParts.length - 1; i++) {
    if (subParts[i] === videoStem) return true;
  }
  return false;
}

interface EpisodeTag {
  season: number | null;
  episode: number;
}

function parentSeasonOf(dir: string): number | null {
  const match = /(?:^|[/\s._\-\[\(])(?:season|s)[\s._\-]?(\d{1,2})(?=$|[/\s._\-\]\)])/i.exec(dir);
  return match ? Number(match[1]) : null;
}

/** Извлекает сезон и серию из пути файла, отбрасывая годы, кодеки и CRC32. */
function extractEpisodeTag(rawPath: string): EpisodeTag | null {
  const { dir, stem } = splitPath(rawPath);
  const cleaned = stem
    .replace(/\[[0-9a-f]{8}\]/gi, ' ')
    .replace(/\b(?:480|576|720|1080|1440|2160)[pi]\b/gi, ' ')
    .replace(/\b(?:x|h)\.?26[45]\b/gi, ' ')
    .replace(/\b(?:8|10)bit\b/gi, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ');

  const se = /(?:^|[\s._\-\[\(])s(\d{1,2})[\s._\-]?e(\d{1,3})(?=$|[\s._\-\]\)]|v\d)/i.exec(cleaned);
  if (se) return { season: Number(se[1]), episode: Number(se[2]) };

  const x = /(?:^|[\s._\-\[\(])(\d{1,2})x(\d{1,3})(?=$|[\s._\-\]\)]|v\d)/i.exec(cleaned);
  if (x) return { season: Number(x[1]), episode: Number(x[2]) };

  const parentSeason = parentSeasonOf(dir);

  const ep = /(?:^|[\s._\-\[\(])(?:ep(?:isode)?|ova|e)[\s._\-]?(\d{1,3})(?=$|[\s._\-\]\)]|v\d)/i.exec(cleaned);
  if (ep) return { season: parentSeason, episode: Number(ep[1]) };

  const dash = /(?:^|[\s._\-\[\(])-\s*(\d{1,3})(?:v\d)?(?=$|[\s._\-\]\)\[])/i.exec(cleaned);
  if (dash) return { season: parentSeason, episode: Number(dash[1]) };

  if (dir) {
    const bare = /^(\d{1,3})(?:v\d)?(?=$|[\s._\-])/.exec(cleaned);
    if (bare) return { season: parentSeason, episode: Number(bare[1]) };
  }

  return null;
}

function sameEpisode(a: EpisodeTag | null, b: EpisodeTag | null): boolean {
  if (!a || !b || a.episode !== b.episode) return false;
  if (a.season !== null && b.season !== null && a.season !== b.season) return false;
  return true;
}

function extractPartTag(stem: string): number | null {
  const match = /(?:^|[\s._\-\[\(])part[\s._\-]?(\d{1,2})(?=$|[\s._\-\]\)])/i.exec(stem);
  return match ? Number(match[1]) : null;
}

function isSampleVideo(path: string): boolean {
  return /(?:^|[\\/._\- ])sample(?:[\\/._\- ]|\.[a-z0-9]+$)/i.test(path);
}

/**
 * Внешние субтитры (`.srt`, `.ass`, `.ssa`, `.vtt`) торрента, подходящие к
 * выбранному видеофайлу:
 * - если видеофайл в раздаче один (не считая sample) — берутся все субтитры;
 * - если видеофайлов несколько — подбираются по совпадению имени файла (в том
 *   числе в подпапках вроде `Subs/` или `Subs/<имя видео>/`), по номеру серии /
 *   части (`S01E05`, ` - 05 `, `Part1`) либо из отдельной папки этого видео.
 */
export function subtitleFiles(
  files: TorrFile[],
  videoFileId: number,
  limit = MAX_SUBTITLES
): TorrFile[] {
  const video = files.find((file) => file.id === videoFileId);
  if (!video || SUBTITLE_EXT.test(video.path)) return [];

  const subs = files.filter((file) => SUBTITLE_EXT.test(file.path));
  if (!subs.length) return [];

  const videoInfo = splitPath(video.path);
  const videos = files.filter((file) => VIDEO_EXT.test(file.path));
  const mainVideos = videos.filter((file) => !isSampleVideo(file.path));
  const effectiveVideos = mainVideos.length ? mainVideos : videos;

  if (effectiveVideos.length <= 1) {
    return subs
      .slice()
      .sort((a, b) => {
        const aSame = splitPath(a.path).dir === videoInfo.dir ? 0 : 1;
        const bSame = splitPath(b.path).dir === videoInfo.dir ? 0 : 1;
        return aSame - bSame || a.path.localeCompare(b.path, undefined, { sensitivity: 'base' });
      })
      .slice(0, limit);
  }

  const videoEp = extractEpisodeTag(video.path);
  const videoPart = extractPartTag(videoInfo.stem);
  const exclusiveDir =
    Boolean(videoInfo.dir) &&
    effectiveVideos.every((other) => {
      if (other.id === video.id) return true;
      const otherDir = splitPath(other.path).dir;
      return otherDir !== videoInfo.dir && !otherDir.startsWith(videoInfo.dir + '/');
    });

  const matched: Array<{ file: TorrFile; rank: number; sameDir: number }> = [];
  for (const sub of subs) {
    const subInfo = splitPath(sub.path);
    let rank = 0;

    if (isStemMatch(videoInfo.stem, subInfo.stem) || hasMatchingParentDir(videoInfo.stem, subInfo.parts)) {
      rank = 1;
    } else if (
      sameEpisode(videoEp, extractEpisodeTag(sub.path)) ||
      (!videoEp && videoPart !== null && extractPartTag(subInfo.stem) === videoPart)
    ) {
      rank = 2;
    } else if (
      exclusiveDir &&
      (subInfo.dir === videoInfo.dir || subInfo.dir.startsWith(videoInfo.dir + '/'))
    ) {
      rank = 3;
    }

    if (rank > 0) {
      matched.push({ file: sub, rank, sameDir: subInfo.dir === videoInfo.dir ? 0 : 1 });
    }
  }

  matched.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.sameDir - b.sameDir ||
      a.file.path.localeCompare(b.file.path, undefined, { sensitivity: 'base' })
  );

  return matched.slice(0, limit).map((item) => item.file);
}

const GENERIC_SUB_DIR = /^(?:subs?|subtitles?)$/i;

/**
 * Подпись файла субтитров для пути `/stream/<name>`: если субтитры лежат в
 * отдельной подпапке (например `Rus Sub/01.ass`), добавляем имя папки, чтобы в
 * списке дорожек mpv было видно, какая дорожка русская, а какая английская.
 */
function subtitleLabel(subPath: string, videoPath: string): string {
  const name = fileName(subPath);
  const subParts = String(subPath || '').replace(/\\/g, '/').split('/').filter(Boolean);
  const subDir = subParts.slice(0, -1).join('/').toLowerCase();
  const videoDir = splitPath(videoPath).dir;
  if (!name || subDir === videoDir || subParts.length < 2) return name;

  const parent = subParts[subParts.length - 2];
  if (!parent || GENERIC_SUB_DIR.test(parent)) return name;
  if (name.toLowerCase().includes(parent.toLowerCase())) return name;
  return `${parent} - ${name}`;
}

/** HTTP-ссылки на внешние субтитры выбранного видеофайла в TorrServer. */
export function subtitleUrls(
  torrent: Torrent,
  videoFileId: number,
  base = baseUrl(),
  limit = MAX_SUBTITLES
): string[] {
  const video = torrent.files.find((file) => file.id === videoFileId);
  if (!video) return [];
  return subtitleFiles(torrent.files, videoFileId, limit).map((sub) =>
    playerUrl(torrent.hash, sub.id, subtitleLabel(sub.path, video.path), base)
  );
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
 * Подходит ли торрент под запрос: каждое слово должно встретиться в заголовке,
 * имени или пути файла. Файлы нужны, когда раздача названа сезоном («Mobland
 * S02»), а серия внутри — запрос «Mobland S02E08» иначе не нашёл бы её.
 * Пустой запрос подходит всем.
 */
export function matchesTitle(torrent: Torrent, needle: string): boolean {
  const words = titleWords(needle);
  if (!words.length) return true;

  const paths = torrent.files.map((file) => file.path).join(' ');
  const haystack = titleWords(`${torrent.title} ${torrent.name} ${paths}`);
  return words.every((word) => haystack.some((part) => part.includes(word)));
}

/**
 * Порядок списка торрентов: те же кнопки, что у Jackett. «Дата» — время
 * добавления в TorrServer (`timestamp`), «название» — по алфавиту; при равных
 * значениях список остаётся алфавитным, чтобы порядок не прыгал.
 */
export function sortTorrents(torrents: Torrent[], order: SortOrder): Torrent[] {
  const byTitle = (a: Torrent, b: Torrent): number =>
    (a.title || a.name).localeCompare(b.title || b.name, undefined, { sensitivity: 'base' });

  const by: Record<SortOrder, (a: Torrent, b: Torrent) => number> = {
    seeds: (a, b) => b.seeds - a.seeds,
    peers: (a, b) => b.peers - a.peers,
    size: (a, b) => b.size - a.size,
    date: (a, b) => b.added - a.added,
    title: byTitle
  };

  const compare = by[order] ?? by.seeds;
  return torrents.slice().sort((a, b) => compare(a, b) || byTitle(a, b));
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
  session = '',
  subs: readonly string[] = []
): string {
  const kind = player === 'vlc' ? 'vlc' : 'mpv';
  let tail = (root ? '&root=' + encodeURIComponent(root) : '') +
    (bin ? '&bin=' + encodeURIComponent(bin) : '') +
    (title ? '&title=' + encodeURIComponent(title) : '') +
    (session ? '&session=' + encodeURIComponent(session) : '');
  for (let i = 0; i < subs.length; i++) {
    const sub = String(subs[i] || '').trim();
    if (sub) tail += '&sub=' + encodeURIComponent(sub);
  }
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
    // время добавления: сервер зовёт его timestamp, старые сборки — added
    added: integer(item, ['timestamp', 'Timestamp', 'added', 'Added', 'add_time']) ?? 0,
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
