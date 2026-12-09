import assert from 'node:assert/strict';
import test from 'node:test';

import { indexersUrl, parseIndexers, searchUrl } from '../src/core/jackett.ts';
import { countIndexers, filterByIndexers } from '../src/core/jackett.ts';
import type { JackettRelease } from '../src/core/jackett.ts';
import { state } from '../src/core/settings.ts';

test('searchUrl: агрегатор all и отдельный индексатор', () => {
  state.base = 'http://jackett.local:9117';
  state.key = 'TESTKEY';

  const all = new URL(searchUrl('Mobland S02E08'));
  assert.equal(all.pathname, '/api/v2.0/indexers/all/results/torznab/api');
  assert.equal(all.searchParams.get('t'), 'search');
  assert.equal(all.searchParams.get('q'), 'Mobland S02E08');
  assert.equal(all.searchParams.get('apikey'), 'TESTKEY');

  const one = new URL(searchUrl('Dune', 'nnmclub'));
  assert.equal(one.pathname, '/api/v2.0/indexers/nnmclub/results/torznab/api');
  assert.equal(one.searchParams.get('q'), 'Dune');
});

test('searchUrl: имя индексатора попадает в путь экранированным', () => {
  state.base = 'http://x';
  state.key = 'k';

  assert.equal(
    new URL(searchUrl('q', 'a b/c')).pathname,
    '/api/v2.0/indexers/a%20b%2Fc/results/torznab/api'
  );
});

test('indexersUrl: запрашиваем только настроенные', () => {
  state.base = 'http://x';
  state.key = 'k';

  const url = new URL(indexersUrl());
  assert.equal(url.pathname, '/api/v2.0/indexers');
  assert.equal(url.searchParams.get('configured'), 'true');
});

test('parseIndexers: берём id настроенных, служебный all отбрасываем', () => {
  const text = JSON.stringify([
    { id: 'kinozal', configured: true },
    { id: 'nnmclub' },
    { id: 'all' },
    { id: 'old', configured: false },
    { id: '' },
    { name: 'без id' },
    null
  ]);

  assert.deepEqual(parseIndexers(text), ['kinozal', 'nnmclub']);
});

test('parseIndexers: не JSON — исключение, вызывающий уходит на all', () => {
  assert.throws(() => parseIndexers('<html>proxy error</html>'));
});

/** Минимальная раздача: фильтру и счётчику хватает источника. */
function release(indexer: string, title = 'x'): JackettRelease {
  return {
    title,
    indexer,
    size: 0,
    seeders: 0,
    peers: 0,
    date: 0,
    magnet: '',
    kind: '',
    link: '',
    tracker: indexer,
    download: ''
  };
}

test('countIndexers: считает источники и сортирует по числу, затем по имени', () => {
  const items = [
    release('nnmclub'),
    release('rutracker'),
    release('nnmclub'),
    release('kinozal'),
    release(''),
    release('rutracker')
  ];

  assert.deepEqual(countIndexers(items), [
    { name: 'nnmclub', count: 2 },
    { name: 'rutracker', count: 2 },
    { name: 'kinozal', count: 1 }
  ]);
});

test('filterByIndexers: выбор источников, пустой — вся выдача', () => {
  const items = [release('kinozal', 'a'), release('rutracker', 'b'), release('nnmclub', 'c')];

  assert.deepEqual(
    filterByIndexers(items, ['rutracker']).map((item) => item.title),
    ['b']
  );
  assert.deepEqual(
    filterByIndexers(items, ['rutracker', 'nnmclub']).map((item) => item.title),
    ['b', 'c']
  );
  assert.equal(filterByIndexers(items, []).length, 3);
  assert.equal(filterByIndexers(items, new Set<string>()).length, 3);
});
