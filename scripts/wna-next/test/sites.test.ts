import assert from 'node:assert/strict';
import test from 'node:test';
import type { Site } from '../src/types.ts';

import {
  ALL_SITES,
  SITE_CATS,
  SITE_LANGS,
  SITE_SECTIONS,
  defaultSiteLang,
  siteHasSearch,
  siteLangForLocales,
  siteOrigin,
  siteUrl
} from '../src/core/sites.ts';

/** Легальные площадки из репозитория; всё остальное приходит с FMHY. */
const LEGAL = [
  'AniDB',
  'AniList',
  'IMDB',
  'Kinopoisk',
  'MyAnimeList',
  'MyDramaList',
  'Shikimori',
  'TheMovieDB',
  'TheTVDB',
  'VK Video',
  'Yandex',
  'Youtube'
];

test('каталог FMHY не идёт отдельным языком, а лежит в RU и EN', () => {
  assert.deepEqual([...SITE_LANGS], ['Russian', 'English']);
  assert.ok(ALL_SITES.length > 300, 'всего сайтов: ' + ALL_SITES.length);

  for (const name of LEGAL) {
    assert.ok(
      ALL_SITES.some((site) => site.name === name),
      'нет легального сайта: ' + name
    );
  }

  const fromCatalog = ALL_SITES.filter((site) => !LEGAL.includes(site.name));
  assert.ok(fromCatalog.length > 300, 'сайтов из каталога: ' + fromCatalog.length);
  assert.ok(fromCatalog.some((site) => site.lang === 'Russian'), 'в каталоге есть русские сайты');
  assert.ok(fromCatalog.some((site) => site.lang === 'English'), 'в каталоге есть английские сайты');
});

test('у каждого сайта есть уровни фильтра и ссылка', () => {
  for (const site of ALL_SITES) {
    assert.ok(site.name, 'имя сайта');
    assert.ok(site.section, site.name + ': раздел');
    assert.ok(site.cat, site.name + ': категория');
    assert.match(site.link, /^https?:\/\//, site.name + ': ссылка');
  }
});

test('легальные площадки ищутся по шаблону с «%s»', () => {
  for (const name of LEGAL) {
    const site = ALL_SITES.find((item) => item.name === name);
    assert.ok(site, 'сайт ' + name);
    assert.match(site!.link, /%s/, name + ': плейсхолдер поиска');
  }
});

test('порядок фильтров — от торрентов к базам', () => {
  assert.deepEqual(SITE_CATS, ['Torrent', 'Online', 'DDL', 'Database']);
  assert.deepEqual(SITE_SECTIONS, ['General', 'Anime', 'Asian Drama', 'Cartoon']);
});

test('siteOrigin отдаёт оригин из шаблона ссылки', () => {
  assert.equal(siteOrigin('https://nyaa.si/?f=0&c=0_0&q=%s'), 'https://nyaa.si/');
  assert.equal(siteOrigin('not a url'), 'not a url');
});

test('сайт без «%s» открывается своей главной страницей', () => {
  const plain = ALL_SITES.find((site) => !site.link.includes('%s'));
  if (!plain) return; // у всего каталога нашёлся шаблон поиска

  assert.equal(siteUrl(plain, 'Mobland S02E08'), plain.link);
});

test('siteHasSearch различает поиск с запросом и только главную', () => {
  assert.equal(siteHasSearch({ link: 'https://example.org/?q=%s' }), true);
  assert.equal(siteHasSearch({ link: 'https://example.org/' }), false);

  // в базе есть оба вида — фильтр «только главная» не окажется пустым
  assert.ok(ALL_SITES.some((site) => siteHasSearch(site)), 'нет сайтов с поиском');
  assert.ok(ALL_SITES.some((site) => !siteHasSearch(site)), 'нет сайтов только с главной');
});

test('siteUrl кодирует запрос и уважает разделитель сайта', () => {
  const kinopoisk = ALL_SITES.find((site) => site.name === 'Kinopoisk');
  assert.ok(siteUrl(kinopoisk!, 'Mobland S02E08').includes('Mobland%20S02E08'));

  const spaced = { link: 'https://example.org/?q=%s', space: '+' } as Site;
  assert.ok(siteUrl(spaced, 'Dan Da Dan').includes('Dan+Da+Dan'));
});

test('язык сайтов по локали браузера: ru → Russian, en → English, иначе все', () => {
  assert.equal(siteLangForLocales(['ru-RU', 'ru', 'en-US']), 'Russian');
  assert.equal(siteLangForLocales(['en-US', 'en']), 'English');
  assert.equal(siteLangForLocales(['de-DE']), 'all');
  assert.equal(siteLangForLocales([]), 'all');
  assert.ok(['Russian', 'English', 'all'].includes(defaultSiteLang()));
});
