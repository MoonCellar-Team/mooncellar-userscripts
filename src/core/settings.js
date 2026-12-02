/**
 * Настройки скрипта: адрес Jackett и API key.
 *
 * Хранятся в GM-хранилище менеджера (Tampermonkey/Violentmonkey), не в коде.
 * Читаются один раз при старте; меню правит тот же объект state.
 */
const DEFAULTS = {
  base: 'http://127.0.0.1:9117',
  key: ''
};

function read(name) {
  try {
    if (typeof GM_getValue !== 'function') return DEFAULTS[name];
    const value = GM_getValue(name, DEFAULTS[name]);
    return value === undefined ? DEFAULTS[name] : value;
  } catch (error) {
    return DEFAULTS[name];
  }
}

function write(name, value) {
  try {
    if (typeof GM_setValue === 'function') GM_setValue(name, value);
  } catch (error) {
    /* менеджер без GM_setValue — настройка проживёт до перезагрузки */
  }
}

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
