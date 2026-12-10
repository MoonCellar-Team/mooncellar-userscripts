import assert from 'node:assert/strict';
import test from 'node:test';

import type { QueryInfo } from '../src/types.ts';
import {
  START_AT_PERCENT,
  WATCHED_PERCENT,
  playerLabel,
  scrobblePayload,
  shouldFinish,
  shouldStart,
  watchPercent
} from '../src/core/scrobble.ts';

function info(overrides: Partial<QueryInfo> = {}): QueryInfo {
  return {
    title: 'The Matrix',
    slug: 'the-matrix-1999',
    kind: 'movie',
    season: null,
    episode: null,
    q: 'The Matrix 1999',
    ...overrides
  } as QueryInfo;
}

test('фильм: тело /scrobble с id фильма и процентом', () => {
  assert.deepEqual(scrobblePayload(info(), 42.46), {
    movie: { ids: { slug: 'the-matrix-1999' } },
    progress: 42.5
  });
});

test('серия: тело со show и номером серии', () => {
  assert.deepEqual(
    scrobblePayload(info({ kind: 'show', slug: 'show-2020', season: 2, episode: 7 }), 10),
    {
      show: { ids: { slug: 'show-2020' } },
      episode: { season: 2, number: 7 },
      progress: 10
    }
  );
});

test('без slug скробблить нечего', () => {
  assert.equal(scrobblePayload(info({ slug: '' }), 10), null);
});

test('серия без номера или сезона не скробблится', () => {
  assert.equal(scrobblePayload(info({ kind: 'show', season: 1, episode: null }), 10), null);
  assert.equal(scrobblePayload(info({ kind: 'show', season: null, episode: 3 }), 10), null);
});

test('процент зажат в 0…99', () => {
  assert.equal(scrobblePayload(info(), -5)?.progress, 0);
  assert.equal(scrobblePayload(info(), 120)?.progress, 99);
});

test('watchPercent считает долю и не падает на нулевой длительности', () => {
  assert.equal(watchPercent(50, 100), 50);
  assert.equal(watchPercent(50, 0), 0);
  assert.equal(watchPercent(Number.NaN, 100), 0);
});

test('start не раньше порога и не в конце файла', () => {
  assert.equal(shouldStart({ path: '', position: 4, duration: 300, paused: false }), false);
  assert.equal(shouldStart({ path: '', position: 5, duration: 300, paused: false }), true);
  assert.equal(shouldStart({ path: '', position: 290, duration: 300, paused: false }), false);
  assert.equal(shouldStart({ path: '', position: 500, duration: 1000, paused: true }), false);
  assert.ok(START_AT_PERCENT >= 1);
});

test('finish на конце файла и после 90 %', () => {
  assert.equal(shouldFinish({ path: '', position: 997, duration: 1000, paused: false }), true);
  assert.equal(shouldFinish({ path: '', position: 901, duration: 1000, paused: false }), true);
  assert.equal(shouldFinish({ path: '', position: 500, duration: 1000, paused: false }), false);
  assert.equal(shouldFinish({ path: '', position: 0, duration: 0, paused: false }), false);
  assert.ok(WATCHED_PERCENT >= 80);
});

test('playerLabel: серия подписана названием, сезоном и номером', () => {
  const show = info({ kind: 'show', slug: 'mobland', season: 2, episode: 8 });
  assert.equal(playerLabel(show, 'Mobland'), 'Mobland S02E08');
  assert.equal(playerLabel(show, ''), 'The Matrix S02E08');
  assert.equal(playerLabel(show), 'The Matrix S02E08');
  // номер серии не задан — остаётся сезон
  assert.equal(playerLabel(info({ kind: 'show', season: 2, episode: null }), 'Mobland'), 'Mobland S02');
});

test('playerLabel: у фильма и сериала без сезона — только название', () => {
  assert.equal(playerLabel(info(), 'The Matrix'), 'The Matrix');
  assert.equal(playerLabel(info({ kind: 'show', season: null, episode: null }), 'Mobland'), 'Mobland');
  assert.equal(playerLabel(info({ title: '', kind: 'show', season: null }), '  '), '');
});
