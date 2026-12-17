import assert from 'node:assert/strict';
import test from 'node:test';

import {
  absoluteEpisode,
  mergeTitles,
  pickCatalogTitle,
  titleKey,
  tmdbSearchId,
  tmdbSearchUrl,
  tmdbYear,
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
    pickCatalogTitle('The Vermilion Mask', 'The Vermilion Mask S01E10'),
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
    pickCatalogTitle('Jojo S Bizarre Adventure', "JoJo's Bizarre Adventure"),
    "JoJo's Bizarre Adventure"
  );
  assert.equal(pickCatalogTitle('Dont Look Up', "Don't Look Up"), "Don't Look Up");
  assert.equal(
    pickCatalogTitle('Spider Man No Way Home', 'Spider-Man: No Way Home'),
    'Spider-Man: No Way Home'
  );
});

test('pickCatalogTitle: другой тайтл из каталога не подменяет название', () => {
  assert.equal(pickCatalogTitle('Mobile Suit Gundam', 'Mobile Suit Gundam Evolve'), '');
  assert.equal(pickCatalogTitle('Boku No Hero Academia', 'My Hero Academia'), '');
});

test('pickCatalogTitle: локализованный заголовок карточки не подменяется', () => {
  assert.equal(pickCatalogTitle('Матрица', 'The Matrix'), '');
  assert.equal(pickCatalogTitle('Матрица', 'Матрица'), 'Матрица');
});

test('pickCatalogTitle: пустой каталог не меняет название', () => {
  assert.equal(pickCatalogTitle('Mobland', ''), '');
  assert.equal(pickCatalogTitle('', 'Mobland'), 'Mobland');
});

test('absoluteEpisode: сумма эпизодов прошлых сезонов', () => {
  const seasons = [
    { season_number: 1, episode_count: 10 },
    { season_number: 2, episode_count: 12 },
    { season_number: 3, episode_count: 12 }
  ];

  assert.equal(absoluteEpisode(seasons, 1, 5), 5);
  assert.equal(absoluteEpisode(seasons, 2, 1), 11);
  assert.equal(absoluteEpisode(seasons, 3, 12), 34);
});

test('absoluteEpisode: спешлы нулевого сезона не считаются', () => {
  const seasons = [
    { season_number: 0, episode_count: 7 },
    { season_number: 1, episode_count: 12 }
  ];

  assert.equal(absoluteEpisode(seasons, 2, 3), 15);
});

test('absoluteEpisode: без данных — номер в сезоне', () => {
  assert.equal(absoluteEpisode([], 2, 8), 8);
  assert.equal(absoluteEpisode(null, 2, 8), 8);
  assert.equal(absoluteEpisode([{ season_number: 1, episode_count: 0 }], 3, 4), 4);
});

test('tmdbSearchUrl: сериал и фильм, год в параметрах', () => {
  const show = new URL(tmdbSearchUrl({ kind: 'show', title: 'Jojo S Bizarre Adventure', slug: '' }));
  assert.equal(show.pathname, '/3/search/tv');
  assert.equal(show.searchParams.get('query'), 'Jojo S Bizarre Adventure');
  assert.equal(show.searchParams.get('year'), null);
  assert.equal(show.searchParams.get('first_air_date_year'), null);
  assert.ok(show.searchParams.get('api_key'), 'в поиск TMDB не попал api_key');

  const datedShow = new URL(
    tmdbSearchUrl({ kind: 'show', title: 'Mobile Suit Gundam', year: 1979, slug: '' })
  );
  assert.equal(datedShow.searchParams.get('first_air_date_year'), '1979');
  assert.equal(datedShow.searchParams.get('year'), null);

  const movie = new URL(tmdbSearchUrl({ kind: 'movie', title: 'Матрица', year: 1999, slug: '' }));
  assert.equal(movie.pathname, '/3/search/movie');
  assert.equal(movie.searchParams.get('year'), '1999');
  assert.equal(movie.searchParams.get('first_air_date_year'), null);
});

test('tmdbSearchId: первый результат или пусто', () => {
  assert.equal(tmdbSearchId({ results: [{ id: 45790 }, { id: 1 }] }), '45790');
  assert.equal(tmdbSearchId({ results: [] }), '');
  assert.equal(tmdbSearchId(null), '');
});

test('tmdbSearchId: предпочитает точное совпадение названия и года спин-оффам выше в выдаче', () => {
  const gundamResults = {
    results: [
      { id: 101719, name: 'Mobile Suit Gundam Evolve', first_air_date: '2003-09-06' },
      { id: 20111, name: 'Mobile Suit Gundam SEED', first_air_date: '2002-10-05' },
      { id: 21731, name: 'Mobile Suit Gundam', first_air_date: '1979-04-07' }
    ]
  };
  assert.equal(
    tmdbSearchId(gundamResults, { title: 'Mobile Suit Gundam', slug: 'mobile-suit-gundam' }),
    '21731'
  );

  const sameName = {
    results: [
      { id: 45790, name: "JoJo's Bizarre Adventure", first_air_date: '2012-10-06' },
      { id: 60862, name: "JoJo's Bizarre Adventure", first_air_date: '1993-11-19' }
    ]
  };
  assert.equal(
    tmdbSearchId(sameName, { title: "Jojo's Bizarre Adventure", slug: 'jojo-s-bizarre-adventure', year: '1993' }),
    '60862'
  );
  assert.equal(
    tmdbSearchId(sameName, { title: "Jojo's Bizarre Adventure", slug: 'jojo-s-bizarre-adventure' }),
    '45790'
  );

  // без точного совпадения (романизация / перевод) остаётся первый результат TMDB
  const mhaResults = {
    results: [
      { id: 65930, name: 'My Hero Academia', original_name: '僕のヒーローアカデミア', first_air_date: '2016-04-03' },
      { id: 280110, name: 'My Hero Academia: Vigilantes', first_air_date: '2025-04-07' }
    ]
  };
  assert.equal(
    tmdbSearchId(mhaResults, { title: 'Boku No Hero Academia', slug: 'boku-no-hero-academia' }),
    '65930'
  );
});

test('tmdbYear: берёт 4-значный год из release_date или first_air_date', () => {
  assert.equal(tmdbYear({ first_air_date: '1979-04-07' }), '1979');
  assert.equal(tmdbYear({ release_date: '1999-03-31' }), '1999');
  assert.equal(tmdbYear({ first_air_date: '' }), '');
  assert.equal(tmdbYear(null), '');
});
