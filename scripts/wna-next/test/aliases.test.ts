import assert from 'node:assert/strict';
import test from 'node:test';

import {
  absoluteEpisode,
  mergeTitles,
  pickCatalogTitle,
  titleKey,
  tmdbSearchId,
  tmdbSearchUrl,
  uniqueTitles
} from '../src/core/aliases.ts';

test('uniqueTitles: сохранённое название и заголовок карточки не дают двух строк', () => {
  assert.deepEqual(uniqueTitles(['The Vermilion Mask', 'The Vermilion Mask']), ['The Vermilion Mask']);
  assert.deepEqual(
    uniqueTitles(['The Vermilion Mask', ' the  vermilion mask ', 'The Vermilion Mask S01E10']),
    ['The Vermilion Mask']
  );
});

test('uniqueTitles: разные названия остаются, порядок сохраняется', () => {
  assert.deepEqual(uniqueTitles(['Mobland', 'Мобилэнд', 'MOBLAND']), ['Mobland', 'Мобилэнд']);
  assert.deepEqual(uniqueTitles(['', '  ', 'Dune']), ['Dune']);
});

test('titleKey: серия, регистр и пробелы не влияют на сравнение', () => {
  assert.equal(titleKey('The Vermilion Mask S01E10'), titleKey(' the vermilion  mask '));
  assert.notEqual(titleKey('The Matrix'), titleKey('The Matrix Reloaded'));
});

test('mergeTitles: серия в основном названии не оставляет его в списке', () => {
  assert.deepEqual(mergeTitles('Mobland S02E08', ['Mobland', 'Mobland City']), ['Mobland City']);
});


test('mergeTitles: без дублей, пустых и основного названия', () => {
  assert.deepEqual(
    mergeTitles('Mobland', ['Mobland City', ' mobland  city '], ['Mobland', '', '  '], ['Мобилэнд']),
    ['Mobland City', 'Мобилэнд']
  );
});

test('mergeTitles: регистр и лишние пробелы не дают повторов', () => {
  assert.deepEqual(mergeTitles('The Matrix', ['THE MATRIX', 'Матрица']), ['Матрица']);
});

test('mergeTitles: номер серии не попадает в варианты названия', () => {
  assert.deepEqual(mergeTitles('The Vermilion Mask', ['The Vermilion Mask S01E10']), []);
  assert.deepEqual(mergeTitles('Mobland', ['Mobland City S02E08']), ['Mobland City']);
});

test('pickCatalogTitle: серия из названия каталога снимается', () => {
  assert.equal(
    pickCatalogTitle('The Vermilion Mask', 'The Vermilion Mask S01E10', 'the-vermilion-mask'),
    'The Vermilion Mask'
  );
});

test('tmdbSearchUrl: серия в названии не уходит в поиск', () => {
  const url = new URL(
    tmdbSearchUrl({ kind: 'show', title: 'The Vermilion Mask S01E10', slug: 'the-vermilion-mask' })
  );
  assert.equal(url.searchParams.get('query'), 'The Vermilion Mask');
});

test('pickCatalogTitle: чинит название, собранное из slug', () => {
  assert.equal(
    pickCatalogTitle('Jojo S Bizarre Adventure', "JoJo's Bizarre Adventure", 'jojo-s-bizarre-adventure'),
    "JoJo's Bizarre Adventure"
  );
});

test('pickCatalogTitle: slug отличается словами — каталог всё равно главный', () => {
  assert.equal(
    pickCatalogTitle('Boku No Hero Academia', 'My Hero Academia', 'boku-no-hero-academia'),
    'My Hero Academia'
  );
});

test('pickCatalogTitle: локализованный заголовок карточки не подменяется', () => {
  assert.equal(pickCatalogTitle('Матрица', 'The Matrix', 'the-matrix-1999'), '');
  assert.equal(pickCatalogTitle('Матрица', 'Матрица', 'the-matrix-1999'), 'Матрица');
});

test('pickCatalogTitle: пустой каталог не меняет название', () => {
  assert.equal(pickCatalogTitle('Mobland', '', 'mobland'), '');
  assert.equal(pickCatalogTitle('', 'Mobland', ''), 'Mobland');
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

test('tmdbSearchUrl: сериал и фильм, год в параметрах', () => {
  const show = new URL(tmdbSearchUrl({ kind: 'show', title: 'Jojo S Bizarre Adventure', slug: '' }));
  assert.equal(show.pathname, '/3/search/tv');
  assert.equal(show.searchParams.get('query'), 'Jojo S Bizarre Adventure');
  assert.equal(show.searchParams.get('year'), null);
  assert.ok(show.searchParams.get('api_key'), 'в поиск TMDB не попал api_key');

  const movie = new URL(tmdbSearchUrl({ kind: 'movie', title: 'Матрица', year: 1999, slug: '' }));
  assert.equal(movie.pathname, '/3/search/movie');
  assert.equal(movie.searchParams.get('year'), '1999');
});

test('tmdbSearchId: первый результат или пусто', () => {
  assert.equal(tmdbSearchId({ results: [{ id: 45790 }, { id: 1 }] }), '45790');
  assert.equal(tmdbSearchId({ results: [] }), '');
  assert.equal(tmdbSearchId(null), '');
});
