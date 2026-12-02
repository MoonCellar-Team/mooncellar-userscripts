import assert from 'node:assert/strict';
import test from 'node:test';

import { classifyContent, parseFmhy, toSources } from '../tools/fmhy.mjs';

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
    sites.map((site) => [site.section, site.name, site.host]),
    [
      ['General', 'Lightflix', 'lightflix.app'],
      ['General', 'M-Zone', 'm-zone.cc'],
      ['General', 'ThugTV', 'thugtv.st'],
      ['General', '7Movies', '7movies.org'],
      ['Anime', '9anime', '9anime.to'],
      ['General', 'Interactive Player', 'bad.example'],
      ['General', 'DDL Place', 'ddl.example'],
      ['General', 'Torrent Place', 'torrent.example']
    ]
  );
});

test('toSources раскладывает сайты в формат базы', () => {
  const sources = toSources(parseFmhy(HTML));

  // разделы — тип контента в порядке базы: General, Anime, Asian Drama, Cartoon
  assert.deepEqual(
    sources.map((section) => section.name),
    ['General', 'Anime']
  );
  assert.deepEqual(
    sources.map((section) => section.list[0].name),
    ['Online', 'Online']
  );
  assert.deepEqual(
    sources[0].list[0].list.map((site) => site.name),
    ['7Movies', 'Interactive Player', 'Lightflix', 'M-Zone', 'ThugTV']
  );
  assert.ok(sources[0].list[0].list.every((site) => !site.link.includes('%s')));
});

test('parseFmhy не падает на пустой разметке', () => {
  assert.deepEqual(parseFmhy(''), []);
  assert.deepEqual(toSources([]), []);
});
