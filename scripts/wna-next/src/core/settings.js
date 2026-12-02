/**
 * Настройки скрипта: адрес и ключ Jackett, ключи Trakt и TMDB.
 *
 * Хранятся в localStorage страницы trakt.tv (префикс `wna-next:`), правятся
 * шестерёнкой в окне скрипта — GM-меню и GM-хранилище не используются.
 * Значения читаются один раз при старте; форма правит тот же объект state.
 *
 * Ключи Trakt и TMDB нужны только для альтернативных названий. По умолчанию
 * подставлены публичные ключи старого проекта (sergeyhist) — они читают
 * только каталоги названий; свой ключ можно вписать вместо них, пустое поле
 * отключает источник.
 */
const PREFIX = 'wna-next:';

/** Публичные ключи старого trakt-watch-now-alternative — значения по умолчанию. */
export const DEFAULT_TRAKT_KEY =
  'd87cd4dc7419e7be1f670003b112ccbd66c4a67e8f360c71abd7a9aef8f46e8d';
export const DEFAULT_TMDB_KEY = 'a6dc8b1bcbeeaf4c970242298ccf059f';

const DEFAULTS = {
  base: 'http://127.0.0.1:9117',
  key: '',
  traktKey: DEFAULT_TRAKT_KEY,
  tmdbKey: DEFAULT_TMDB_KEY,
  checkStatus: true,
  excluded: []
};

function readRaw(name) {
  try {
    return localStorage.getItem(PREFIX + name);
  } catch (error) {
    return null;
  }
}

function readBool(name) {
  const value = readRaw(name);
  return value === null ? DEFAULTS[name] : value === '1';
}

function readList(name) {
  const value = readRaw(name);
  if (value === null) return DEFAULTS[name].slice();

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch (error) {
    return [];
  }
}

function read(name) {
  try {
    const value = localStorage.getItem(PREFIX + name);
    return value === null ? DEFAULTS[name] : value;
  } catch (error) {
    // приватный режим или запрет storage — работаем на дефолтах
    return DEFAULTS[name];
  }
}

function write(name, value) {
  try {
    localStorage.setItem(PREFIX + name, value);
  } catch (error) {
    /* место кончилось или storage запрещён — настройка проживёт до перезагрузки */
  }
}

export const STORAGE_PREFIX = PREFIX;

export const state = {
  base: String(read('base') || DEFAULTS.base).replace(/\/+$/, ''),
  key: String(read('key') || ''),
  // пустая строка у ключей каталогов — осознанное «источник выключен»
  traktKey: String(read('traktKey') || '').trim(),
  tmdbKey: String(read('tmdbKey') || '').trim(),
  // сайты, которые пользователь убрал из списка (по названиям)
  excluded: readList('excluded'),
  // проверять ли доступность сайтов при открытии вкладки
  checkStatus: readBool('checkStatus')
};

export function setBase(value) {
  state.base = String(value || '').trim().replace(/\/+$/, '');
  write('base', state.base);
}

export function setKey(value) {
  state.key = String(value || '').trim();
  write('key', state.key);
}

export function setTraktKey(value) {
  state.traktKey = String(value || '').trim();
  write('traktKey', state.traktKey);
}

export function setTmdbKey(value) {
  state.tmdbKey = String(value || '').trim();
  write('tmdbKey', state.tmdbKey);
}

export function setExcluded(values) {
  const unique = [];
  for (const value of values || []) {
    if (typeof value !== 'string') continue;

    const name = value.trim();
    if (name && !unique.includes(name)) unique.push(name);
  }

  state.excluded = unique;
  write('excluded', JSON.stringify(unique));
}

export function setCheckStatus(value) {
  state.checkStatus = !!value;
  write('checkStatus', state.checkStatus ? '1' : '0');
}
