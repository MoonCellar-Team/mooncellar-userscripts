import assert from 'node:assert/strict';
import test from 'node:test';

import {
  classifyContent,
  guessLang,
  looksLikeSearch,
  mergeEverythingMoe,
  parseEverythingMoe,
  parseEverythingMoeAnime,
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

test('шаблон поиска: незнакомое поле в форме поиска', () => {
  // EZTV: поле называется q1, но форма поиска и поле в ней одно
  const eztv = `<form action="/search/" method="GET" name="search" id="searchsearch_submit">
    <input type="txt" name="q1" size="60" value="" />
    <input type="checkbox" name="q_search_tv_packs_only" value="on" />
    <input type="submit" value="Search" name="search" />
  </form>`;
  assert.equal(searchTemplate(eztv, 'https://site.example/'), 'https://site.example/search/?q1=%s');

  // два текстовых поля без знакомого имени — не угадываем
  const ambiguous = `<form action="/search/" method="get"><input name="q1"><input name="q2"></form>`;
  assert.equal(searchTemplate(ambiguous, 'https://site.example/'), null);

  // форма не про поиск — одно поле само по себе ничего не значит
  const login = `<form action="/login" method="get"><input name="user"></form>`;
  assert.equal(searchTemplate(login, 'https://site.example/'), null);

  // rutracker.org: в action нет слова search, зато оно есть в id формы
  const rutracker = `<form id="quick-search-guest" method="get" action="tracker.php">
    <input id="search-text-guest" type="text" name="nm" value="" />
    <input type="hidden" name="t" value="" />
  </form>`;
  assert.equal(
    searchTemplate(rutracker, 'https://rutracker.org/forum/index.php'),
    'https://rutracker.org/forum/tracker.php?nm=%s'
  );
});

test('шаблон поиска: длинная форма с <select> не обрезается', () => {
  // Nyaa: в форме поиска два <select> с категориями, она больше 3 КБ
  const options = '<option value="1_0">Category</option>'.repeat(80);
  const nyaa = `<form action="/" method="get">
    <input type="text" name="q" placeholder="Search..." />
    <select name="f">${options}</select>
    <select name="c">${options}</select>
  </form>`;
  assert.ok(nyaa.length > 3000);
  assert.equal(searchTemplate(nyaa, 'https://site.example/'), 'https://site.example/?q=%s');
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

test('пункт-подборка без ссылки на имя сайтом не становится', () => {
  // «Nyaa Tools» — список инструментов: у имени ссылки нет, а единственная
  // неслужебная ссылка ведёт на чужую страницу (Quality Tags у SeaDex).
  const sites = parseFmhy(`
<h2 id="torrent-sites" tabindex="-1">Torrent</h2>
<ul>
  <li><strong>Nyaa Tools</strong> - <a href="https://github.com/a/b">Add Features</a>
    / <a href="https://releases.moe/about/">Quality Tags</a></li>
  <li><strong><a href="https://nyaa.si/">Nyaa</a></strong> - Sub / Dub</li>
</ul>`);

  assert.deepEqual(
    sites.map((site) => [site.name, site.link]),
    [['Nyaa', 'https://nyaa.si/']]
  );
});

test('ссылка имени может быть началом названия с зеркалом', () => {
  const sites = parseFmhy(`
<h2 id="torrent-sites" tabindex="-1">Torrent</h2>
<ul>
  <li><strong><a href="https://cno.to/">Cno</a> / <a href="https://beta.example/">Beta</a></strong></li>
</ul>`);

  assert.deepEqual(
    sites.map((site) => [site.name, site.link]),
    [['Cno / Beta', 'https://cno.to/']]
  );
});

test('приложения и клиенты площадками не считаются', () => {
  // «Hayase - Torrent Streaming App» — программа, а не трекер: искать в ней
  // раздачи нельзя, поэтому в каталог сайтов она не попадает.
  const sites = parseFmhy(`
<h2 id="torrent-sites" tabindex="-1">Torrent</h2>
<ul>
  <li><strong><a href="https://hayase.watch/">Hayase</a></strong> - Torrent Streaming App / Extensions / Wiki</li>
  <li><strong><a href="https://seanime.app/">Seanime</a></strong> - Torrent Streaming App</li>
  <li><strong><a href="https://nyaa.si/">Nyaa</a></strong> - Sub / Dub</li>
</ul>`);

  assert.deepEqual(sites.map((site) => site.name), ['Nyaa']);
});

test('выдача с общим заголовком отличается от главной', () => {
  // nekoBT отдаёт «Search - nekoBT» без слова запроса, но содержимое другое
  const home = `<html><head><title>Home - nekoBT</title></head><body>${'x'.repeat(1200)}</body></html>`;
  const search = `<html><head><title>Search - nekoBT</title></head><body>${'y'.repeat(900)}</body></html>`;
  const shell = `<html><head><title>Home - nekoBT</title></head><body>${'x'.repeat(1200)}</body></html>`;

  assert.equal(looksLikeSearch(search, 200, 'test', home), true);
  // SPA на любой запрос отдаёт ту же главную — это не поиск
  assert.equal(looksLikeSearch(shell, 200, 'test', home), false);
  // без главной сравнивать не с чем — остаётся прежнее правило про <title>
  assert.equal(looksLikeSearch(search, 200, 'test'), false);
});

test('everythingmoe: только аниме-торренты, без стриминга и манги', () => {
  const html = `
    <div data-rank="1" data-filter="Anime, Torrent, DDL" class="section-item"><span>1.</span>
      <a href="/s/nyaasi" data-link="https://nyaa.si/"><img src="x"> Nyaa</a></div>
    <div data-rank="2" data-filter="Anime, Streaming" class="section-item"><span>2.</span>
      <a href="/s/stream" data-link="https://stream.example/">Stream</a></div>
    <div data-rank="3" data-filter="Manga, Torrent" class="section-item"><span>3.</span>
      <a href="/s/manga" data-link="https://manga.example/">Manga Torrent</a></div>
    <div data-rank="4" data-filter="Anime, Torrent" class="section-item"><span>4.</span>
      <a href="/s/mirror" data-link="https://www.nyaa.si/"><img src="x"> Nyaa mirror</a></div>
    <div data-rank="5" data-filter="Anime, Torrent" class="section-item"><span>5.</span>
      <a href="/s/tsuki" data-link="https://tsukihime.org/">TsukiHime</a></div>`;

  const sites = parseEverythingMoe(html);
  assert.deepEqual(
    sites.map((site) => site.name),
    ['Nyaa', 'TsukiHime']
  );
  assert.equal(sites[0].link, 'https://nyaa.si/');
  assert.equal(sites[0].section, 'Anime');
  assert.equal(sites[0].cat, 'Torrent');
});

test('everythingmoe: дубликаты по хосту и имени не добавляются', () => {
  const base = [
    { section: 'Anime' as const, cat: 'Torrent', name: 'SeaDex', link: 'https://seadex.moe/', host: 'seadex.moe' },
    { section: 'Anime' as const, cat: 'Torrent', name: 'Nyaa', link: 'https://nyaa.si/?q=%s', host: 'nyaa.si' }
  ];
  const extra = [
    { section: 'Anime' as const, cat: 'Torrent', name: 'SeaDex', link: 'https://releases.moe/', host: 'releases.moe' },
    { section: 'Anime' as const, cat: 'Torrent', name: 'Nyaa Alt', link: 'https://nyaa.si/', host: 'nyaa.si' },
    { section: 'Anime' as const, cat: 'Torrent', name: 'TsukiHime', link: 'https://tsukihime.org/', host: 'tsukihime.org' }
  ];

  // FMHY держит AniTosho в DDL, everythingmoe тегирует его Anime+Torrent:
  // запись остаётся одна, но переезжает в Torrent
  base.push({
    section: 'Anime' as const,
    cat: 'DDL',
    name: 'Anime Tosho',
    link: 'https://animetosho.net/search?q=%s',
    host: 'animetosho.net'
  });
  extra.push({
    section: 'Anime' as const,
    cat: 'Torrent',
    name: 'AnimeTosho',
    link: 'https://animetosho.net/',
    host: 'animetosho.net'
  });

  const merged = mergeEverythingMoe(base, extra);
  assert.deepEqual(
    merged.map((site) => site.name),
    ['SeaDex', 'Nyaa', 'Anime Tosho', 'TsukiHime']
  );
  assert.equal(merged.find((site) => site.host === 'animetosho.net')?.cat, 'Torrent');
});

test('everythingmoe: аниме-онлайн без лицензионных площадок', () => {
  const html = `
    <div class="section-item" data-filter="Self-host, Soft-sub">
      <a href="/s/reanime" data-link="https://reanime.cz/home">Re:Anime</a></div>
    <div class="section-item section-licensed" data-filter="Official">
      <a href="/s/crunchy" data-link="https://www.crunchyroll.com/">Crunchyroll</a></div>
    <div class="section-item" data-filter="Scraper">
      <a href="/s/mirror" data-link="https://www.reanime.cz/">Re:Anime mirror</a></div>`;

  const sites = parseEverythingMoeAnime(html);
  assert.deepEqual(
    sites.map((site) => site.name),
    ['Re:Anime']
  );
  assert.equal(sites[0].cat, 'Online');
  assert.equal(sites[0].section, 'Anime');
});

