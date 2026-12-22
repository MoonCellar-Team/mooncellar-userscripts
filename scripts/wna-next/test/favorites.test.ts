import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FAVORITES_STORAGE_KEY,
  loadFavorites,
  parseFavorites,
  saveFavorites
} from '../src/core/favorites.ts';

test('избранные сайты: пустое и битое хранилище не ломает список', () => {
  assert.equal(FAVORITES_STORAGE_KEY, 'wna-next:favorites');
  assert.deepEqual(parseFavorites(null), []);
  assert.deepEqual(parseFavorites(''), []);
  assert.deepEqual(parseFavorites('not json'), []);
  assert.deepEqual(parseFavorites('{}'), []);
  assert.deepEqual(parseFavorites('"Yandex"'), []);
});

test('избранные сайты: имена очищаются от повторов и мусора', () => {
  assert.deepEqual(
    parseFavorites('["Yandex", "Kinopoisk", "Yandex", "", 42, null, "  Shikimori  "]'),
    ['Yandex', 'Kinopoisk', 'Shikimori']
  );
});

test('избранные сайты: saveFavorites и loadFavorites читают одно и то же', () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    }
  } as Storage;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage
  });

  try {
    saveFavorites(['Yandex', 'Yandex', '  Kinopoisk  ']);
    assert.equal(store.get(FAVORITES_STORAGE_KEY), '["Yandex","Kinopoisk"]');
    assert.deepEqual(loadFavorites(), ['Yandex', 'Kinopoisk']);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
