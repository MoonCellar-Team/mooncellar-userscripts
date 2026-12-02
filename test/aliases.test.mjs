import assert from 'node:assert/strict';
import test from 'node:test';

import { absoluteEpisode, mergeTitles } from '../src/core/aliases.js';

test('mergeTitles: без дублей, пустых и основного названия', () => {
  assert.deepEqual(
    mergeTitles('Mobland', ['Mobland City', ' mobland  city '], ['Mobland', '', '  '], ['Мобилэнд']),
    ['Mobland City', 'Мобилэнд']
  );
});

test('mergeTitles: регистр и лишние пробелы не дают повторов', () => {
  assert.deepEqual(mergeTitles('The Matrix', ['THE MATRIX', 'Матрица']), ['Матрица']);
});

test('absoluteEpisode: сумма эпизодов прошлых сезонов', () => {
  const seasons = [
    { number: 1, episode_count: 10 },
    { number: 2, episode_count: 12 },
    { number: 3, episode_count: 12 }
  ];

  assert.equal(absoluteEpisode(seasons, 1, 5), 5);
  assert.equal(absoluteEpisode(seasons, 2, 1), 11);
  assert.equal(absoluteEpisode(seasons, 3, 12), 34);
});

test('absoluteEpisode: спешлы нулевого сезона не считаются', () => {
  const seasons = [
    { number: 0, episode_count: 7 },
    { number: 1, episode_count: 12 }
  ];

  assert.equal(absoluteEpisode(seasons, 2, 3), 15);
});

test('absoluteEpisode: без данных — номер в сезоне', () => {
  assert.equal(absoluteEpisode([], 2, 8), 8);
  assert.equal(absoluteEpisode(null, 2, 8), 8);
  assert.equal(absoluteEpisode([{ number: 1, episode_count: 0 }], 3, 4), 4);
});
