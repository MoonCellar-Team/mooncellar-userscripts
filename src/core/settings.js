/**
 * Настройки скрипта: адрес Jackett и API key.
 *
 * Хранятся в localStorage страницы trakt.tv (префикс `wna-next:`), правятся
 * шестерёнкой в окне скрипта — GM-меню и GM-хранилище не используются.
 * Значения читаются один раз при старте; форма правит тот же объект state.
 */
const PREFIX = 'wna-next:';

const DEFAULTS = {
  base: 'http://127.0.0.1:9117',
  key: ''
};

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
  key: String(read('key') || '')
};

export function setBase(value) {
  state.base = String(value || '').trim().replace(/\/+$/, '');
  write('base', state.base);
}

export function setKey(value) {
  state.key = String(value || '').trim();
  write('key', state.key);
}
