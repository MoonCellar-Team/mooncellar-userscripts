/**
 * Локальная папка с фильмами и сериалами: индекс файлов, разбор NFO и
 * сопоставление с id Trakt/TMDB.
 *
 * Браузер не даёт читать путь строкой — единственный вход в файловую систему
 * это `showDirectoryPicker()` по клику. Выбранный хэндл лежит в IndexedDB,
 * а рядом — снимок индекса (пути, id из NFO, сезон и серия). Сеть не нужна:
 * папка читается только по действию человека, индекс — снимок на момент
 * сканирования.
 */
import type { Kind } from '../types.ts';

/** Файл в индексе: путь от корня папки, id из NFO, координаты серии. */
export interface LibraryFile {
  path: string;
  name: string;
  kind: 'movie' | 'episode' | 'other';
  /** id самого файла: фильм — tmdb/trakt/imdb, серия — id эпизода, если есть */
  ids: Record<string, string>;
  /** id сериала из `tvshow.nfo` выше по дереву — по ним ищется серия */
  series: Record<string, string>;
  season: number | null;
  episode: number | null;
  /** обложка из NFO (fanart, постер или thumb), если она там есть */
  art?: string;
}

export interface LibraryIndex {
  root: string;
  scannedAt: number;
  files: LibraryFile[];
  /** обход упёрся в предел глубины или числа файлов */
  truncated: boolean;
}

export interface LibraryWanted {
  ids: Record<string, string>;
  /** название с карточки: фолбэк, когда у файлов нет NFO с id */
  title?: string;
  kind: Kind;
  season?: number | null;
  episode?: number | null;
}

/** Разобранный NFO: id, координаты серии и название. */
export interface ParsedNfo {
  ids: Record<string, string>;
  season: number | null;
  episode: number | null;
  title: string;
  /** обложка из NFO: fanart, постер или thumb — что найдётся первым */
  art: string;
}

const DB_NAME = 'wna-next:library';
const STORE = 'state';
const HANDLE_KEY = 'handle';
const INDEX_KEY = 'index';

const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|mov|wmv|webm|ts|m2ts|mpg|mpeg|iso)$/i;
const SKIP_DIR = /^(\.|@|#recycle$|node_modules$|lost\+found$)/i;
const SEASON_EPISODE = /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]?e(\d{1,3})(?:[^0-9]|$)/i;
const SEASON_EPISODE_ALT = /(?:^|[^a-z0-9])(\d{1,2})x(\d{2,3})(?:[^0-9]|$)/i;
const MAX_DEPTH = 8;
const MAX_FILES = 20000;

/* ---------- NFO ---------- */

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'"
};

function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (all) => ENTITIES[all] || all);
}

function numberFrom(text: string): number | null {
  const value = Number.parseInt(text.trim(), 10);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Разбор NFO Kodi/Jellyfin: `<uniqueid type="tmdb">`, старые теги вроде
 * `<tmdbid>`, координаты серии и название. DOM не нужен — тесты гоняются
 * в node, а разметка тут плоская.
 */
export function parseNfo(text: string): ParsedNfo {
  const ids: Record<string, string> = {};
  const unique = /<uniqueid[^>]*?type\s*=\s*["']([^"']+)["'][^>]*>([^<]*)<\/uniqueid>/gi;
  let match: RegExpExecArray | null;

  while ((match = unique.exec(text)) !== null) {
    const type = match[1].trim().toLowerCase();
    const value = decode(match[2]).trim();
    if (type && value && !ids[type]) ids[type] = value;
  }

  const legacy = /<(tmdbid|imdbid|tvdbid|traktid)\s*>([^<]*)<\/\1>/gi;
  while ((match = legacy.exec(text)) !== null) {
    const type = match[1].toLowerCase().replace(/id$/, '');
    const value = decode(match[2]).trim();
    if (value && !ids[type]) ids[type] = value;
  }

  const art = pickArt(text);
  const season = /<season\s*>([^<]*)<\/season>/i.exec(text);
  const episode = /<episode\s*>([^<]*)<\/episode>/i.exec(text);
  const title = /<title\s*>([^<]*)<\/title>/i.exec(text);

  return {
    ids,
    season: season ? numberFrom(decode(season[1])) : null,
    episode: episode ? numberFrom(decode(episode[1])) : null,
    title: title ? decode(title[1]).trim() : '',
    art
  };
}

/** Обложка из NFO: сначала fanart/art, потом thumb, постер и баннер. */
function pickArt(text: string): string {
  const wrapper = /<(fanart|art)\b[^>]*>([\s\S]*?)<\/\1\s*>/i.exec(text);
  if (wrapper) {
    const inside =
      /<thumb\b[^>]*>([^<]*)<\/thumb>/i.exec(wrapper[2]) ||
      /<poster\b[^>]*>([^<]*)<\/poster>/i.exec(wrapper[2]);
    const url = inside ? decode(inside[1]).trim() : '';
    if (/^https?:\/\//i.test(url)) return url;
  }

  const candidates = [
    /<thumb\b[^>]*>([^<]*)<\/thumb>/i,
    /<poster\b[^>]*>([^<]*)<\/poster>/i,
    /<banner\b[^>]*>([^<]*)<\/banner>/i
  ];
  for (const pattern of candidates) {
    const found = pattern.exec(text);
    const url = found ? decode(found[1]).trim() : '';
    if (/^https?:\/\//i.test(url)) return url;
  }
  return '';
}

/** `Show.S02E08.1080p` и `Show 2x08` — сезон и серия из имени файла. */
export function episodeFromName(name: string): { season: number; episode: number } | null {
  const base = name.replace(/\.[^.]+$/, '');
  const first = SEASON_EPISODE.exec(base) || SEASON_EPISODE_ALT.exec(base);
  if (!first) return null;
  return { season: Number(first[1]), episode: Number(first[2]) };
}

export function isVideoFile(name: string): boolean {
  return VIDEO_EXT.test(name);
}

/* ---------- Индекс ---------- */

/** Минимальные типы File System Access API: в lib.dom они есть не везде. */
interface DirHandle {
  kind: 'directory';
  name: string;
  entries(): AsyncIterableIterator<[string, DirHandle | FileHandle]>;
  getFileHandle(name: string): Promise<FileHandle>;
  queryPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
}

interface FileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
}

interface PickerWindow {
  showDirectoryPicker(options?: { id?: string; mode?: 'read' }): Promise<DirHandle>;
}

export function librarySupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as Partial<PickerWindow>).showDirectoryPicker === 'function'
  );
}

async function readNfo(dir: DirHandle, name: string): Promise<ParsedNfo | null> {
  try {
    const file = await (await dir.getFileHandle(name)).getFile();
    return parseNfo(await file.text());
  } catch {
    return null;
  }
}

async function scanDir(
  dir: DirHandle,
  prefix: string,
  depth: number,
  series: Record<string, string>,
  out: LibraryFile[],
  state: { truncated: boolean }
): Promise<void> {
  if (out.length >= MAX_FILES) {
    state.truncated = true;
    return;
  }

  const children: Array<[string, DirHandle | FileHandle]> = [];
  for await (const entry of dir.entries()) children.push(entry);

  // id сериала из `tvshow.nfo` в этой папке наследуют все серии ниже
  const showNfo = children.some(([name]) => name.toLowerCase() === 'tvshow.nfo')
    ? await readNfo(dir, 'tvshow.nfo')
    : null;
  const showIds = showNfo && Object.keys(showNfo.ids).length ? showNfo.ids : series;

  const movieNfo = children.some(([name]) => name.toLowerCase() === 'movie.nfo')
    ? await readNfo(dir, 'movie.nfo')
    : null;

  for (const [name, handle] of children) {
    const path = prefix ? prefix + '/' + name : name;

    if (handle.kind === 'directory') {
      if (depth >= MAX_DEPTH || SKIP_DIR.test(name)) {
        if (depth >= MAX_DEPTH && !SKIP_DIR.test(name)) state.truncated = true;
        continue;
      }
      await scanDir(handle, path, depth + 1, showIds, out, state);
      continue;
    }

    if (!isVideoFile(name)) continue;

    const base = name.replace(/\.[^.]+$/, '');
    const own = await readNfo(dir, base + '.nfo');
    out.push(
      describeFile(path, name, own, movieNfo, showIds, showNfo ? showNfo.art : '')
    );
  }
}

/**
 * Строка индекса из имени файла и разобранных NFO: вид (фильм, серия или
 * прочее), id, координаты серии и обложка. Общая часть двух проходов — по
 * хэндлу папки и по выбранным файлам.
 */
function describeFile(
  path: string,
  name: string,
  own: ParsedNfo | null,
  movie: ParsedNfo | null,
  showIds: Record<string, string>,
  showArt: string
): LibraryFile {
  const nfo = own || movie;
  const fromName = episodeFromName(name);
  const season = nfo && nfo.season !== null ? nfo.season : fromName ? fromName.season : null;
  const episode = nfo && nfo.episode !== null ? nfo.episode : fromName ? fromName.episode : null;

  const isEpisode = season !== null && episode !== null;
  const hasShowIds = Object.keys(showIds).length > 0;
  const kind: LibraryFile['kind'] = isEpisode
    ? 'episode'
    : nfo && Object.keys(nfo.ids).length
      ? 'movie'
      : hasShowIds
        ? 'episode'
        : 'other';

  const art = (own && own.art) || (movie && movie.art) || showArt || '';

  return {
    path,
    name,
    kind,
    ids: nfo ? nfo.ids : {},
    series: isEpisode || hasShowIds ? showIds : {},
    season,
    episode,
    ...(art ? { art } : {})
  };
}

async function scan(root: DirHandle, onStep?: (count: number) => void): Promise<LibraryIndex> {
  const files: LibraryFile[] = [];
  const state = { truncated: false };
  await scanDir(root, '', 0, {}, files, state);
  if (onStep) onStep(files.length);
  return { root: root.name, scannedAt: Date.now(), files, truncated: state.truncated };
}

/* ---------- Запуск в плеере ---------- */


/* ---------- Совпадение ---------- */

const ID_KEYS = ['tmdb', 'trakt', 'imdb', 'tvdb'];

/**
 * Шум релиза в имени файла: разрешение, источник, кодек, звук и теги групп.
 * Такие слова ничего не говорят о названии, поэтому в сравнение не идут.
 */
const NOISE = new Set([
  '2160p', '1080p', '720p', '480p', '4k', 'uhd', 'hdr', 'dv', 'sdr',
  'bluray', 'brrip', 'bdrip', 'webrip', 'webdl', 'hdtv', 'dvdrip', 'remux',
  'x264', 'x265', 'h264', 'h265', 'hevc', 'avc', '10bit', 'aac', 'ac3', 'dts',
  'ddp', 'proper', 'repack', 'extended', 'uncut', 'imax', 'multi', 'rus', 'eng',
  'sub', 'subs', 'yify', 'rarbg', 'amzn', 'dsnp', 'atvp', 'hmax', 'nf'
]);

/** Служебные слова, которые не помогают отличить один тайтл от другого. */
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'de', 'le', 'la', 'el']);

function nameTokens(value: string): string[] {
  return String(value || '')
    .replace(/\.(mkv|mp4|m4v|avi|mov|wmv|webm|ts|m2ts|mpg|mpeg|iso)$/i, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, ' ')
    .split(' ')
    .filter((token) => token.length > 1 && !NOISE.has(token) && !STOP.has(token));
}

/** Все слова названия есть в имени файла; длинные слова — ещё и по префиксу. */
function titleMatches(tokens: string[], name: string): boolean {
  if (!tokens.length) return false;
  const fileTokens = nameTokens(name);
  if (!fileTokens.length) return false;

  return tokens.every((token) =>
    fileTokens.some(
      (candidate) =>
        candidate === token ||
        (token.length >= 4 && (candidate.startsWith(token) || token.startsWith(candidate)))
    )
  );
}

function sameId(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function matchIds(ids: Record<string, string>, wanted: Record<string, string>): boolean {
  return ID_KEYS.some((key) => sameId(ids[key], wanted[key]));
}

/**
 * Есть ли в индексе этот фильм или эта серия. Сначала id из NFO — точный
 * признак; если id не нашлось (NFO у файлов нет), сверяются слова названия с
 * именем файла. У серии сезон и серия сравниваются числом. `limit` — сколько
 * совпадений максимум вернуть: вкладке «Файлы» нужны все, строке над
 * списком сайтов хватало пяти.
 */
export function matchLibrary(
  index: LibraryIndex,
  wanted: LibraryWanted,
  limit = 5
): LibraryFile[] {
  const hits: LibraryFile[] = [];
  const seen = new Set<string>();
  const add = (file: LibraryFile): void => {
    if (seen.has(file.path)) return;
    seen.add(file.path);
    hits.push(file);
  };

  // id из NFO — точный признак, он идёт первым
  for (const file of index.files) {
    if (hits.length >= limit) break;

    if (wanted.kind === 'movie') {
      if (file.kind === 'movie' && matchIds(file.ids, wanted.ids)) add(file);
      continue;
    }

    if (wanted.season === null || wanted.season === undefined) continue;
    if (wanted.episode === null || wanted.episode === undefined) continue;
    if (file.kind !== 'episode') continue;
    if (file.season !== wanted.season || file.episode !== wanted.episode) continue;
    if (matchIds(file.series, wanted.ids) || matchIds(file.ids, wanted.ids)) add(file);
  }

  if (hits.length >= limit) return hits.slice(0, limit);

  // фолбэк по названию: NFO с id есть не у каждого файла
  const tokens = nameTokens(wanted.title || '');
  const episode =
    wanted.kind !== 'movie' &&
    wanted.season !== null && wanted.season !== undefined &&
    wanted.episode !== null && wanted.episode !== undefined;
  if (!tokens.length || (wanted.kind !== 'movie' && !episode)) return hits.slice(0, limit);

  for (const file of index.files) {
    if (hits.length >= limit) break;
    if (seen.has(file.path)) continue;

    if (wanted.kind === 'movie') {
      if (file.kind !== 'movie') continue;
    } else {
      if (file.kind !== 'episode') continue;
      if (file.season !== wanted.season || file.episode !== wanted.episode) continue;
    }

    if (titleMatches(tokens, file.name)) add(file);
  }

  return hits.slice(0, limit);
}

/* ---------- Хранилище ---------- */

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, 1);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

function withStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest
): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        let request: IDBRequest;
        try {
          request = action(db.transaction(STORE, mode).objectStore(STORE));
        } catch {
          resolve(null);
          return;
        }
        request.onsuccess = () => resolve((request.result as T) ?? null);
        request.onerror = () => resolve(null);
      })
  );
}

function readHandle(): Promise<DirHandle | null> {
  return withStore<DirHandle>('readonly', (store) => store.get(HANDLE_KEY));
}

function writeHandle(handle: DirHandle | null): Promise<unknown> {
  return withStore('readwrite', (store) => (handle ? store.put(handle, HANDLE_KEY) : store.delete(HANDLE_KEY)));
}

/** Сохранённый снимок индекса: читается без файловой системы и без запроса. */
export async function loadLibrary(): Promise<LibraryIndex | null> {
  const index = await withStore<LibraryIndex>('readonly', (store) => store.get(INDEX_KEY));
  return index && Array.isArray(index.files) ? index : null;
}

async function saveIndex(index: LibraryIndex): Promise<void> {
  await withStore('readwrite', (store) => store.put(index, INDEX_KEY));
}

export async function forgetLibrary(): Promise<void> {
  await writeHandle(null);
  await withStore('readwrite', (store) => store.delete(INDEX_KEY));
}

/**
 * Выбор папки и первый проход по ней. Должен вызываться из обработчика клика:
 * Chrome даёт показать диалог только из жеста пользователя.
 */
export async function pickLibraryFolder(
  onStep?: (count: number) => void
): Promise<LibraryIndex | null> {
  if (!librarySupported()) {
    if (!libraryAvailable()) return null;

    const picked = await pickDirectory();
    if (!picked) throw new DOMException('Folder selection was cancelled', 'AbortError');
    const fallback = await indexFromSelection(pickedFiles(picked), onStep);
    if (fallback) await saveIndex(fallback);
    return fallback;
  }

  const picker = (window as unknown as PickerWindow).showDirectoryPicker;
  const handle = await picker({ id: 'wna-next-library', mode: 'read' });
  const index = await scan(handle, onStep);
  await writeHandle(handle);
  await saveIndex(index);
  return index;
}

/* ---------- Браузеры без File System Access ---------- */

/** Файл, выбранный полем `webkitdirectory`: путь от корня выбора. */
export interface PickedFile {
  path: string;
  name: string;
  text(): Promise<string>;
}

/**
 * Можно ли выбрать папку вообще: пикер File System Access или обычное поле
 * `<input webkitdirectory>`, которое умеют и Firefox с Safari.
 */
export function libraryAvailable(): boolean {
  if (librarySupported()) return true;
  if (typeof document === 'undefined') return false;
  return 'webkitdirectory' in document.createElement('input');
}

function normalizePath(value: string): string {
  return String(value || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
}

function dirOf(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? '' : path.slice(0, cut);
}

function depthOf(path: string): number {
  return path ? path.split('/').length : 0;
}

async function readPicked(
  files: Map<string, PickedFile>,
  path: string
): Promise<ParsedNfo | null> {
  const file = files.get(path);
  if (!file) return null;
  try {
    return parseNfo(await file.text());
  } catch {
    return null;
  }
}

/**
 * Индекс из файлов, выбранных полем `webkitdirectory`: то же, что обход
 * хэндла, но одним снимком. Пути включают имя выбранной папки — оно становится
 * корнем, а ниже пути считаются от него, как в `scanDir`; NFO ищутся там же,
 * где при обходе: рядом с файлом, `movie.nfo` в папке и `tvshow.nfo` выше.
 */
export async function indexFromSelection(
  picked: PickedFile[],
  onStep?: (count: number) => void
): Promise<LibraryIndex | null> {
  const entries: PickedFile[] = [];
  for (const file of picked) {
    const path = normalizePath(file.path || file.name);
    if (path) entries.push({ ...file, path });
  }
  if (!entries.length) return null;

  const root = entries[0].path.split('/')[0] || '';
  const files = new Map<string, PickedFile>();
  for (const entry of entries) {
    const parts = entry.path.split('/');
    if (root && parts[0] === root) parts.shift();
    const path = parts.join('/');
    if (path && !files.has(path)) files.set(path, { ...entry, path });
  }

  const dirs = new Set<string>(['']);
  for (const path of files.keys()) {
    const segments = path.split('/');
    segments.pop();
    let dir = '';
    for (const segment of segments) {
      dir = dir ? dir + '/' + segment : segment;
      dirs.add(dir);
    }
  }

  const state = { truncated: false };
  const reachable = new Set<string>(['']);
  const showIds = new Map<string, Record<string, string>>();
  const showArt = new Map<string, string>();
  const movieNfo = new Map<string, ParsedNfo | null>();

  const rootShow = await readPicked(files, 'tvshow.nfo');
  showIds.set('', rootShow && Object.keys(rootShow.ids).length ? rootShow.ids : {});
  showArt.set('', rootShow ? rootShow.art : '');
  movieNfo.set('', await readPicked(files, 'movie.nfo'));

  const ordered = [...dirs].sort(
    (left, right) => depthOf(left) - depthOf(right) || left.localeCompare(right)
  );
  for (const dir of ordered) {
    if (!dir) continue;

    const name = dir.slice(dir.lastIndexOf('/') + 1);
    const parent = dirOf(dir);
    const depth = depthOf(dir);
    const skipped = SKIP_DIR.test(name);

    if (!reachable.has(parent) || depth > MAX_DEPTH || skipped) {
      if (depth > MAX_DEPTH && !skipped && reachable.has(parent)) state.truncated = true;
      continue;
    }

    reachable.add(dir);
    const show = await readPicked(files, dir + '/tvshow.nfo');
    showIds.set(dir, show && Object.keys(show.ids).length ? show.ids : showIds.get(parent) || {});
    showArt.set(dir, show ? show.art : '');
    movieNfo.set(dir, await readPicked(files, dir + '/movie.nfo'));
  }

  const out: LibraryFile[] = [];
  const sorted = [...files].sort(([left], [right]) => left.localeCompare(right));
  for (const [path, file] of sorted) {
    if (!isVideoFile(file.name)) continue;
    if (out.length >= MAX_FILES) {
      state.truncated = true;
      break;
    }

    const dir = dirOf(path);
    if (!reachable.has(dir)) continue;

    const own = await readPicked(files, path.replace(/\.[^.]+$/, '') + '.nfo');
    out.push(
      describeFile(
        path,
        file.name,
        own,
        movieNfo.get(dir) || null,
        showIds.get(dir) || {},
        showArt.get(dir) || ''
      )
    );
  }

  if (onStep) onStep(out.length);
  return { root, scannedAt: Date.now(), files: out, truncated: state.truncated };
}

/** Диалог выбора папки обычным полем: промис ждёт `change` или `cancel`. */
function pickDirectory(): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.style.display = 'none';

    let settled = false;
    const finish = (files: File[] | null): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };

    input.addEventListener('change', () => finish(input.files ? [...input.files] : []), {
      once: true
    });
    input.addEventListener('cancel', () => finish(null), { once: true });

    document.body.appendChild(input);
    input.click();
  });
}

function pickedFiles(files: File[]): PickedFile[] {
  return files.map((file) => ({
    path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    name: file.name,
    text: () => file.text()
  }));
}

/**
 * Повторный проход по той же папке. Разрешение на чтение Chrome может
 * сбросить между сессиями — тогда спрашиваем его из того же клика.
 */
export async function rescanLibrary(
  onStep?: (count: number) => void
): Promise<LibraryIndex | null> {
  const handle = await readHandle();
  if (!handle) return null;

  if (handle.queryPermission) {
    let granted = await handle.queryPermission({ mode: 'read' });
    if (granted !== 'granted' && handle.requestPermission) {
      granted = await handle.requestPermission({ mode: 'read' });
    }
    if (granted !== 'granted') return null;
  }

  const index = await scan(handle, onStep);
  await saveIndex(index);
  return index;
}

/**
 * Свежий проход по папке без запроса разрешения: он бывает только из клика.
 * Разрешение уже выдано — сканируем и обновляем снимок; нет (или папка
 * забыта) — `null`, и вызывающий берёт сохранённый снимок. Нужен, чтобы окно
 * для каждого фильма и серии показывало файлы, появившиеся после прошлого
 * открытия, не заставляя нажимать «Пересканировать».
 */
export async function refreshLibrary(
  onStep?: (count: number) => void
): Promise<LibraryIndex | null> {
  const handle = await readHandle();
  if (!handle) return null;

  if (handle.queryPermission) {
    const granted = await handle.queryPermission({ mode: 'read' });
    if (granted !== 'granted') return null;
  }

  const index = await scan(handle, onStep);
  await saveIndex(index);
  return index;
}

/**
 * Есть ли уже сохранённая папка: хэндл File System Access или хотя бы снимок
 * индекса — во втором случае «Пересканировать» просит выбрать папку заново.
 */
export async function hasLibraryFolder(): Promise<boolean> {
  return (await readHandle()) !== null || (await loadLibrary()) !== null;
}

/**
 * Абсолютный путь файла: префикс задаётся в настройках «Локальная папка»,
 * потому что браузер сообщает только имя папки, а не путь.
 */
export function playerTarget(prefix: string, relative: string): string {
  const base = String(prefix || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
  const rest = String(relative || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!base || !rest) return '';
  return base + '/' + rest;
}
