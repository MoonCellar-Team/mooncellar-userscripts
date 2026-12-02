import assert from 'node:assert/strict';
import test from 'node:test';

import { buildQuery, cleanTitle, fromSlug } from '../src/core/query.js';

test('fromSlug разбирает слаг с годом', () => {
  assert.deepEqual(fromSlug('the-matrix-1999'), { title: 'The Matrix', year: '1999' });
  assert.deepEqual(fromSlug('1917-2019'), { title: '1917', year: '2019' });
  assert.deepEqual(fromSlug('dune'), { title: 'Dune', year: '' });
});

test('cleanTitle снимает обрезанный хвост и пунктуацию', () => {
  assert.equal(cleanTitle('The Lord of the Rings: The ...'), 'The Lord of the Rings');
  assert.equal(cleanTitle('Сверх…'), 'Сверх');
  assert.equal(cleanTitle('  Дюна  '), 'Дюна');
});

test('эпизод сериала: название + SxxExx', () => {
  assert.deepEqual(buildQuery('/shows/mobland/seasons/2/episodes/8', 'Mobland'), {
    title: 'Mobland',
    q: 'Mobland S02E08'
  });

  // без номера сезона сезон считается первым
  assert.equal(buildQuery('/shows/dan-da-dan/episodes/15', '').q, 'Dan Da Dan S01E15');

  // длинный номер эпизода не режется
  assert.equal(buildQuery('/shows/one-piece/seasons/20/episodes/1071', '').q, 'One Piece S20E1071');
});

test('кириллический заголовок важнее английского слага', () => {
  assert.equal(buildQuery('/shows/mobland/seasons/2/episodes/8', 'Мабленд').q, 'Мабленд S02E08');
});

test('фильм: название + год', () => {
  assert.deepEqual(buildQuery('/movies/the-matrix-1999', ''), {
    title: 'The Matrix',
    q: 'The Matrix 1999'
  });
  assert.equal(buildQuery('/movies/1917-2019', '').q, '1917 2019');
});

test('страницы-списки не дают запроса', () => {
  assert.equal(buildQuery('/movies/trending', ''), null);
  assert.equal(buildQuery('/shows/trending', ''), null);
  assert.equal(buildQuery('/movies/watchlist', ''), null);
});
