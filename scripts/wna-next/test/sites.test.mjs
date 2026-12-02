import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALL_SITES,
  SITE_CATS,
  SITE_LANGS,
  SITE_SECTIONS,
  siteOrigin,
  siteUrl
} from '../src/core/sites.js';

test('база разворачивается в 85 сайтов', () => {
  assert.equal(ALL_SITES.length, 85);
  assert.deepEqual(
    SITE_LANGS.map((lang) => [lang, ALL_SITES.filter((s) => s.lang === lang).length]),
    [
      ['Russian', 19],
      ['English', 63],
      ['Raw', 3]
    ]
  );
});

test('у каждого сайта есть уровни фильтра и «%s» в ссылке', () => {
  for (const site of ALL_SITES) {
    assert.ok(site.name, 'имя сайта');
    assert.ok(site.section, site.name + ': раздел');
    assert.ok(site.cat, site.name + ': категория');
    assert.match(site.link, /%s/, site.name + ': плейсхолдер');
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

test('siteUrl кодирует запрос и уважает разделитель сайта', () => {
  const rutracker = ALL_SITES.find((site) => site.name === 'Rutracker');
  assert.ok(siteUrl(rutracker, 'Mobland S02E08').includes('Mobland%20S02E08'));

  const nyaa = ALL_SITES.find((site) => site.name === 'Nyaa');
  assert.ok(siteUrl(nyaa, 'Dan Da Dan').includes('Dan+Da+Dan'));
});
