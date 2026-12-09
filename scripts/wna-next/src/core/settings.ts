/**
 * Настройки скрипта: адреса Jackett и TorrServer, плеер, ключи Trakt и TMDB.
 *
 * Хранятся в localStorage страницы trakt.tv (префикс `wna-next:`), правятся
 * шестерёнкой в окне скрипта — GM-меню и GM-хранилище не используются.
 * Значения читаются один раз при старте; форма правит тот же объект state.
 *
 * Ключи Trakt и TMDB нужны только для альтернативных названий. По умолчанию
 * подставлены публичные ключи старого проекта (sergeyhist) — они читают
 * только каталоги названий. Ключ TMDB правится в форме, пустое поле отключает
 * источник. Ключ Trakt вшит: отдельного API-ключа Trakt новым пользователям
 * больше не выдаёт (приложение даёт только Client ID), поэтому поля нет — уже
 * сохранённое значение по-прежнему используется, когда оно есть.
 */
const PREFIX = 'wna-next:';

/** Публичные ключи старого trakt-watch-now-alternative — значения по умолчанию. */
export const DEFAULT_TRAKT_KEY =
  'd87cd4dc7419e7be1f670003b112ccbd66c4a67e8f360c71abd7a9aef8f46e8d';
export const DEFAULT_TMDB_KEY = 'a6dc8b1bcbeeaf4c970242298ccf059f';

/** Какой внешний плеер открывать по ссылке на поток. */
export type PlayerKind = 'mpv' | 'vlc';

/** Вкладка, с которой открывается окно без сохранённого вида названия. */
export type StartTab = 'jackett' | 'sites' | 'torrserver' | 'files';

/** `auto` — Jackett при заданном ключе, иначе «Сайты». */
export type DefaultTab = 'auto' | StartTab;

interface Defaults {
  base: string;
  key: string;
  traktKey: string;
  tmdbKey: string;
  checkStatus: boolean;
  excluded: string[];
  torrserver: string;
  player: PlayerKind;
  defaultTab: DefaultTab;
  playerPath: string;
  folderPath: string;
  /** client_id своего приложения Trakt — только для авторизации скробблинга. */
  scrobbleClientId: string;
  /** Отправлять ли start/stop в Trakt, когда играет плеер. */
  scrobbleEnabled: boolean;
}

const DEFAULTS: Defaults = {
  base: 'http://127.0.0.1:9117',
  key: '',
  traktKey: DEFAULT_TRAKT_KEY,
  tmdbKey: DEFAULT_TMDB_KEY,
  checkStatus: true,
  excluded: [],
  // локальный TorrServer по умолчанию; пустое поле выключает его функции
  torrserver: 'http://127.0.0.1:8090',
  player: 'mpv',
  // без ключа Jackett не работает — автоматически открываем «Сайты»
  defaultTab: 'auto',
  // абсолютный путь к программе-плееру; пусто — обработчик ищет её в PATH
  playerPath: '',
  // абсолютный путь к папке с видео; пусто — обработчик ищет папку по имени
  folderPath: '',
  // публичный ключ каталога авторизацию не поддерживает — нужен свой client_id
  scrobbleClientId: '',
  // скробблинг включён: без токена он всё равно молчит
  scrobbleEnabled: true
};

/** Настройки, которые читаются из localStorage и правятся формой. */
export interface SettingsState {
  base: string;
  key: string;
  traktKey: string;
  tmdbKey: string;
  excluded: string[];
  checkStatus: boolean;
  torrserver: string;
  player: PlayerKind;
  defaultTab: DefaultTab;
  playerPath: string;
  folderPath: string;
  scrobbleClientId: string;
  scrobbleEnabled: boolean;
}

function readRaw(name: string): string | null {
  try {
    return localStorage.getItem(PREFIX + name);
  } catch {
    return null;
  }
}

function readBool(name: 'checkStatus' | 'scrobbleEnabled'): boolean {
  const value = readRaw(name);
  return value === null ? DEFAULTS[name] : value === '1';
}

function readList(name: 'excluded'): string[] {
  const value = readRaw(name);
  if (value === null) return DEFAULTS[name].slice();

  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function read(name: keyof Defaults): string {
  try {
    const value = localStorage.getItem(PREFIX + name);
    return value === null ? String(DEFAULTS[name]) : value;
  } catch {
    // приватный режим или запрет storage — работаем на дефолтах
    return String(DEFAULTS[name]);
  }
}

/** Неизвестное значение из localStorage — mpv, как и умолчание. */
function readPlayer(): PlayerKind {
  return readRaw('player') === 'vlc' ? 'vlc' : 'mpv';
}

/** Неизвестное значение из localStorage — auto, как и умолчание. */
function readDefaultTab(): DefaultTab {
  const value = readRaw('defaultTab');
  return value === 'jackett' ||
    value === 'sites' ||
    value === 'torrserver' ||
    value === 'files'
    ? value
    : 'auto';
}

function write(name: string, value: string): void {
  try {
    localStorage.setItem(PREFIX + name, value);
  } catch {
    /* место кончилось или storage запрещён — настройка проживёт до перезагрузки */
  }
}

function cleanPlayerPath(value: string): string {
  return value.trim().replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Путь к плееру. Старое поле `libraryPath` хранило то же самое (человек
 * вписывал путь к программе), поэтому переезжает сюда, если не пустое.
 */
function readPlayerPath(): string {
  const own = String(read('playerPath') || '');
  if (own) return cleanPlayerPath(own);

  const legacy = String(readRaw('libraryPath') || '');
  if (!legacy) return '';

  const value = cleanPlayerPath(legacy);
  try {
    localStorage.setItem(PREFIX + 'playerPath', value);
    localStorage.removeItem(PREFIX + 'libraryPath');
  } catch {
    /* приватный режим — переезд не случился, путь всё равно вернули */
  }
  return value;
}

export const STORAGE_PREFIX = PREFIX;

export const state: SettingsState = {
  base: String(read('base') || DEFAULTS.base).replace(/\/+$/, ''),
  key: String(read('key') || ''),
  // пустая строка у ключей каталогов — осознанное «источник выключен»
  traktKey: String(read('traktKey') || '').trim(),
  tmdbKey: String(read('tmdbKey') || '').trim(),
  // сайты, которые пользователь убрал из списка (по названиям)
  excluded: readList('excluded'),
  // проверять ли доступность сайтов при открытии вкладки
  checkStatus: readBool('checkStatus'),
  // адрес TorrServer; пустая строка — функция выключена
  torrserver: String(read('torrserver')).trim().replace(/\/+$/, ''),
  player: readPlayer(),
  defaultTab: readDefaultTab(),
  playerPath: readPlayerPath(),
  folderPath: cleanPlayerPath(String(read('folderPath') || '')),
  scrobbleClientId: String(read('scrobbleClientId') || '').trim(),
  scrobbleEnabled: readBool('scrobbleEnabled')
};

export function setBase(value: unknown): void {
  state.base = String(value || '').trim().replace(/\/+$/, '');
  write('base', state.base);
}

export function setKey(value: unknown): void {
  state.key = String(value || '').trim();
  write('key', state.key);
}

export function setTraktKey(value: unknown): void {
  state.traktKey = String(value || '').trim();
  write('traktKey', state.traktKey);
}

export function setTmdbKey(value: unknown): void {
  state.tmdbKey = String(value || '').trim();
  write('tmdbKey', state.tmdbKey);
}

export function setExcluded(values: Iterable<unknown>): void {
  const unique: string[] = [];
  for (const value of values || []) {
    if (typeof value !== 'string') continue;

    const name = value.trim();
    if (name && !unique.includes(name)) unique.push(name);
  }

  state.excluded = unique;
  write('excluded', JSON.stringify(unique));
}

export function setCheckStatus(value: unknown): void {
  state.checkStatus = !!value;
  write('checkStatus', state.checkStatus ? '1' : '0');
}

export function setTorrserver(value: unknown): void {
  state.torrserver = String(value || '').trim().replace(/\/+$/, '');
  write('torrserver', state.torrserver);
}

export function setPlayer(value: unknown): void {
  state.player = value === 'vlc' ? 'vlc' : 'mpv';
  write('player', state.player);
}

export function setPlayerPath(value: unknown): void {
  state.playerPath = cleanPlayerPath(String(value || ''));
  write('playerPath', state.playerPath);
}

export function setScrobbleClientId(value: unknown): void {
  state.scrobbleClientId = String(value || '').trim();
  write('scrobbleClientId', state.scrobbleClientId);
}

export function setScrobbleEnabled(value: unknown): void {
  state.scrobbleEnabled = value === true || value === '1' || value === 1;
  write('scrobbleEnabled', state.scrobbleEnabled ? '1' : '0');
}

export function setFolderPath(value: unknown): void {
  state.folderPath = cleanPlayerPath(String(value || ''));
  write('folderPath', state.folderPath);
}

export function setDefaultTab(value: unknown): void {
  state.defaultTab =
    value === 'jackett' ||
    value === 'sites' ||
    value === 'torrserver' ||
    value === 'files'
      ? value
      : 'auto';
  write('defaultTab', state.defaultTab);
}

/**
 * Вкладка для названия без сохранённого вида: явный выбор из настроек,
 * а в auto — Jackett только при заданном ключе (без него поиск не работает).
 */
export function resolveDefaultTab(): StartTab {
  if (state.defaultTab !== 'auto') return state.defaultTab;
  return state.key ? 'jackett' : 'sites';
}
