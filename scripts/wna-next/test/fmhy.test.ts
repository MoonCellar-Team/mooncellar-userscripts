import assert from 'node:assert/strict';
import test from 'node:test';

import {
  classifyContent,
  guessLang,
  parseFmhy,
  searchTemplate,
  toSources
} from '../tools/fmhy.ts';

/**
 * Фрагмент страницы fmhy.net/video: две нужные секции, служебные ссылки
 * (discord, t.me, rentry), зеркала одного бренда и мусор в именах.
 */
const HTML = `
<h2 id="streaming-sites" tabindex="-1">Streaming Sites</h2>
<ul>
  <li><a href="https://lightflix.app/">Lightflix</a> or <a href="https://afterdusk.app/">Afterdusk</a>
    - 4K / Dual Audio</li>
  <li><a href="https://m-zone.cc/">M-Zone</a>, 2 - 1080p <a href="https://discord.com/invite/x">Discord</a></li>
  <li><a href="https://thugtv.st">ThugTV</a> - 4K / Ad-Toggle <a href="https://t.me/thugtv">Telegram</a></li>
  <li><a href="https://rentry.co/x">Notes</a> - not a site</li>
  <li><a href="https://7movies.org/">7Movies, 2, 3, 4</a> - 1080p</li>
</ul>
<h2 id="specialty-streaming" tabindex="-1">Specialty Streaming</h2>
<ul>
  <li><a href="https://9anime.to/">9anime</a> - anime</li>
  <li><a href="http://\u2060bad.example/">\u2060Interactive Player</a> - junk name</li>
  <li><a href="https://9anime.to/mirror">9anime mirror</a> - дубль домена</li>
</ul>
<h2 id="download-sites" tabindex="-1">Download Sites</h2>
<ul>
  <li><a href="https://ddl.example/">DDL Place</a> - 1080p <a href="https://discord.com/invite/y">Discord</a></li>
</ul>
<h2 id="torrent-sites" tabindex="-1">Torrent Sites</h2>
<ul>
  <li><a href="https://torrent.example/">Torrent Place</a> - magnets</li>
</ul>
<h2 id="live-tv-sports" tabindex="-1">Live TV / Sports</h2>
<ul>
  <li><a href="https://iptv.example/">#IPTV</a> - не берём</li>
</ul>
`;

test('parseFmhy берёт только сайты нужных разделов', () => {
  const sites = parseFmhy(HTML);

  assert.deepEqual(
    sites.map((site) => [site.section, site.name, site.host, site.cat]),
    [
      ['General', 'Lightflix', 'lightflix.app', 'Online'],
      ['General', 'M-Zone', 'm-zone.cc', 'Online'],
      ['General', 'ThugTV', 'thugtv.st', 'Online'],
      ['General', '7Movies', '7movies.org', 'Online'],
      ['Anime', '9anime', '9anime.to', 'Online'],
      ['General', 'Interactive Player', 'bad.example', 'Online'],
      ['General', 'DDL Place', 'ddl.example', 'DDL'],
      ['General', 'Torrent Place', 'torrent.example', 'Torrent']
    ]
  );
});

test('классификатор раскладывает по типам контента', () => {
  assert.equal(classifyContent('Ani.pm'), 'Anime');
  assert.equal(classifyContent('Nyaa', 'nyaa.si'), 'Anime');
  assert.equal(classifyContent('Animation Station'), 'Cartoon');
  assert.equal(classifyContent('KissKH'), 'Asian Drama');
  assert.equal(classifyContent('Interactive Player', 'bad.example'), 'General');
});

test('язык: кириллица, TLD и <html lang> дают русский', () => {
  assert.equal(guessLang('example.ru', 'Example'), 'Russian');
  assert.equal(guessLang('example.com', 'Пример'), 'Russian');
  assert.equal(guessLang('example.com', 'Example', '<html lang="ru-RU">'), 'Russian');
  assert.equal(guessLang('example.com', 'Example'), 'English');
  assert.equal(guessLang('example.kz', 'Example'), 'Russian');
});

test('шаблон поиска из формы, из ссылки и из WordPress', () => {
  const form = `<form action="/search" method="get"><input name="q" type="text"></form>`;
  assert.equal(searchTemplate(form, 'https://site.example/'), 'https://site.example/search?q=%s');

  const navLink = `<a href="/find?keyword=film">Search</a>`;
  assert.equal(searchTemplate(navLink, 'https://site.example/'), 'https://site.example/find?keyword=%s');

  const wp = `<link href="/wp-content/themes/x/style.css">`;
  assert.equal(searchTemplate(wp, 'https://site.example/'), 'https://site.example/?s=%s');

  // POST-формой поделиться нельзя
  const post = `<form action="/search" method="post"><input name="q"></form>`;
  assert.equal(searchTemplate(post, 'https://site.example/'), null);
});

test('toSources раскладывает по языкам, а не по отдельной категории', () => {
  const sites = parseFmhy(HTML).map((site, index) => ({
    ...site,
    lang: (site.name === 'M-Zone' ? 'Russian' : 'English') as 'Russian' | 'English',
    link: site.link + '?q=%s'
  }));

  const sources = toSources(sites);

  assert.deepEqual(Object.keys(sources), ['Russian', 'English']);
  // у FMHY нет своей категории: русский сайт попал в русскую базу
  assert.deepEqual(
    sources.Russian[0].list[0].list.map((site) => site.name),
    ['M-Zone']
  );
  assert.deepEqual(
    sources.English.map((section) => section.name),
    ['General', 'Anime']
  );
  assert.deepEqual(
    sources.English[0].list.map((cat) => cat.name),
    ['Torrent', 'Online', 'DDL']
  );

  const online = sources.English[0].list.find((cat) => cat.name === 'Online');
  assert.deepEqual(
    online!.list.map((site) => site.name),
    ['7Movies', 'Interactive Player', 'Lightflix', 'ThugTV']
  );
  assert.ok(online!.list.every((site) => site.link.includes('%s')));
});

test('parseFmhy не падает на пустой разметке', () => {
  assert.deepEqual(parseFmhy(''), []);
  assert.deepEqual(toSources([]), { Russian: [], English: [] });
});
