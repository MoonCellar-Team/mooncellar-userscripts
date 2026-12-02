import assert from 'node:assert/strict';
import test from 'node:test';
import type { Site } from '../src/types.ts';

import {
  ALL_SITES,
  SITE_CATS,
  SITE_LANGS,
  SITE_SECTIONS,
  siteOrigin,
  siteUrl
} from '../src/core/sites.ts';

test('в репозитории только легальные источники, остальное — из FMHY', () => {
  const byLang: [string, number][] = SITE_LANGS.map((lang) => [lang, ALL_SITES.filter((s) => s.lang === lang).length]);

  assert.deepEqual(byLang, [
    ['Russian', 4],
    ['English', 8],
    ['Fmhy', allOf(ALL_SITES, 'Fmhy')]
  ]);
  // каталог fmhy.net — сотни сайтов; точное число меняется от сборки к сборке
  assert.ok(byLang[2][1] > 300, 'сайтов из FMHY: ' + byLang[2][1]);

  // пиратских трекеров и стримингов в репозитории быть не должно
  const legal = ALL_SITES.filter((site) => site.lang !== 'Fmhy').map((site) => site.name);
  assert.deepEqual(legal.sort(), [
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
  ]);
});

test('у каждого сайта есть уровни фильтра и ссылка', () => {
  for (const site of ALL_SITES) {
    assert.ok(site.name, 'имя сайта');
    assert.ok(site.section, site.name + ': раздел');
    assert.ok(site.cat, site.name + ': категория');
    assert.match(site.link, /^https?:\/\//, site.name + ': ссылка');
    // у сайтов из FMHY шаблона поиска нет — открывается их главная
    if (site.lang !== 'Fmhy') assert.match(site.link, /%s/, site.name + ': плейсхолдер');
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

function allOf(sites: Site[], lang: string): number {
  return sites.filter((site) => site.lang === lang).length;
}

test('сайт без «%s» открывается своей главной страницей', () => {
  const fmhy = ALL_SITES.find((site) => site.lang === 'Fmhy');
  assert.ok(fmhy, 'есть сайты из FMHY');
  assert.equal(siteUrl(fmhy!, 'Mobland S02E08'), fmhy!.link);
});

test('siteUrl кодирует запрос и уважает разделитель сайта', () => {
  const kinopoisk = ALL_SITES.find((site) => site.name === 'Kinopoisk');
  assert.ok(siteUrl(kinopoisk!, 'Mobland S02E08').includes('Mobland%20S02E08'));

  const spaced = { link: 'https://example.org/?q=%s', space: '+' } as Site;
  assert.ok(siteUrl(spaced, 'Dan Da Dan').includes('Dan+Da+Dan'));
});
