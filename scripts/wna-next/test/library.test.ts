import test from 'node:test';
import assert from 'node:assert/strict';

import {
  episodeFromName,
  indexFromSelection,
  isVideoFile,
  matchLibrary,
  parseNfo,
  playerTarget,
  refreshLibrary
} from '../src/core/library.ts';
import type { LibraryIndex, PickedFile } from '../src/core/library.ts';

function index(files: LibraryIndex['files']): LibraryIndex {
  return { root: 'library', scannedAt: 0, files, truncated: false };
}

test('NFO: uniqueid разных типов и координаты серии', () => {
  const nfo = parseNfo(`
    <episodedetails>
      <title>Pilot &amp; more</title>
      <season>2</season>
      <episode>8</episode>
      <uniqueid type="tmdb" default="true">1399</uniqueid>
      <uniqueid type="tvdb">121361</uniqueid>
    </episodedetails>
  `);

  assert.deepEqual(nfo.ids, { tmdb: '1399', tvdb: '121361' });
  assert.equal(nfo.season, 2);
  assert.equal(nfo.episode, 8);
  assert.equal(nfo.title, 'Pilot & more');
});

test('NFO: старые теги tmdbid/imdbid/traktid без uniqueid', () => {
  const nfo = parseNfo('<movie><tmdbid>603</tmdbid><imdbid>tt0133093</imdbid></movie>');
  assert.deepEqual(nfo.ids, { tmdb: '603', imdb: 'tt0133093' });
  assert.equal(nfo.season, null);
  assert.equal(nfo.episode, null);
});

test('NFO: мусор и пустые значения не превращаются в id', () => {
  const nfo = parseNfo('<movie><title>The Matrix</title><uniqueid type="tmdb"></uniqueid></movie>');
  assert.deepEqual(nfo.ids, {});
});

test('серия из имени: S02E08, 2x08 и ничего лишнего', () => {
  assert.deepEqual(episodeFromName('The.Show.S02E08.1080p.WEB-DL.mkv'), { season: 2, episode: 8 });
  assert.deepEqual(episodeFromName('The Show 2x08.avi'), { season: 2, episode: 8 });
  assert.deepEqual(episodeFromName('Season 2 Episode 8.mkv'), null);
  assert.deepEqual(episodeFromName('Dune.2021.2160p.mkv'), null);
});

test('видео: расширения и не-видео', () => {
  assert.equal(isVideoFile('Dune.2021.mkv'), true);
  assert.equal(isVideoFile('show.S01E01.mp4'), true);
  assert.equal(isVideoFile('Dune.2021.nfo'), false);
  assert.equal(isVideoFile('poster.jpg'), false);
});

test('фильм: совпадение по tmdb, trakt и imdb', () => {
  const lib = index([
    {
      path: 'Dune (2021)/Dune.2021.mkv',
      name: 'Dune.2021.mkv',
      kind: 'movie',
      ids: { tmdb: '438631', imdb: 'tt1160419' },
      series: {},
      season: null,
      episode: null
    },
    {
      path: 'Other/Other.mkv',
      name: 'Other.mkv',
      kind: 'movie',
      ids: { tmdb: '1' },
      series: {},
      season: null,
      episode: null
    }
  ]);

  assert.deepEqual(
    matchLibrary(lib, { ids: { trakt: '', tmdb: '438631', imdb: '' }, kind: 'movie' }).map(
      (file) => file.name
    ),
    ['Dune.2021.mkv']
  );
  assert.deepEqual(
    matchLibrary(lib, { ids: { trakt: '', tmdb: '', imdb: 'tt1160419' }, kind: 'movie' }).map(
      (file) => file.name
    ),
    ['Dune.2021.mkv']
  );
  assert.deepEqual(matchLibrary(lib, { ids: { tmdb: '99' }, kind: 'movie' }), []);
});

test('серия: id сериала из tvshow.nfo, сезон и серия числом', () => {
  const lib = index([
    {
      path: 'The Show/Season 02/The.Show.S02E08.mkv',
      name: 'The.Show.S02E08.mkv',
      kind: 'episode',
      ids: {},
      series: { tmdb: '1399', tvdb: '121361' },
      season: 2,
      episode: 8
    }
  ]);

  const wanted = { ids: { tmdb: '1399' }, kind: 'show' as const, season: 2, episode: 8 };
  assert.equal(matchLibrary(lib, wanted).length, 1);

  assert.equal(matchLibrary(lib, { ...wanted, episode: 9 }).length, 0);
  assert.equal(matchLibrary(lib, { ...wanted, season: 1 }).length, 0);
  assert.equal(matchLibrary(lib, { ...wanted, ids: { tmdb: '1' } }).length, 0);
});

test('фильм не считается серией и наоборот', () => {
  const lib = index([
    {
      path: 'Dune (2021)/Dune.2021.mkv',
      name: 'Dune.2021.mkv',
      kind: 'movie',
      ids: { tmdb: '1399' },
      series: {},
      season: null,
      episode: null
    }
  ]);

  assert.equal(
    matchLibrary(lib, { ids: { tmdb: '1399' }, kind: 'show', season: 1, episode: 1 }).length,
    0
  );
});

test('без сезона и серии сериал не сопоставляется', () => {
  const lib = index([
    {
      path: 'Show/ep.mkv',
      name: 'ep.mkv',
      kind: 'episode',
      ids: {},
      series: { tmdb: '1399' },
      season: 2,
      episode: 8
    }
  ]);

  assert.equal(matchLibrary(lib, { ids: { tmdb: '1399' }, kind: 'show', season: null, episode: null }).length, 0);
});

test('фолбэк по названию: id нет, фильм находится по имени файла', () => {
  const lib = index([
    {
      path: 'Dune (2021)/Dune.2021.1080p.WEB-DL.x264-GRP.mkv',
      name: 'Dune.2021.1080p.WEB-DL.x264-GRP.mkv',
      kind: 'movie',
      ids: {},
      series: {},
      season: null,
      episode: null
    },
    {
      path: 'Arrival/Arrival.2016.mkv',
      name: 'Arrival.2016.mkv',
      kind: 'movie',
      ids: {},
      series: {},
      season: null,
      episode: null
    }
  ]);

  assert.deepEqual(
    matchLibrary(lib, { ids: {}, title: 'Dune', kind: 'movie' }).map((file) => file.name),
    ['Dune.2021.1080p.WEB-DL.x264-GRP.mkv']
  );
  assert.deepEqual(matchLibrary(lib, { ids: {}, title: 'Dune Part Two', kind: 'movie' }), []);
  assert.deepEqual(
    matchLibrary(lib, { ids: {}, title: 'Прибытие', kind: 'movie' }).map((file) => file.name),
    []
  );
});

test('фолбэк по названию: слово из названия не путается с шумом релиза', () => {
  const lib = index([
    {
      path: 'Web/Web.2019.mkv',
      name: 'Web.2019.720p.BluRay.x265.mkv',
      kind: 'movie',
      ids: {},
      series: {},
      season: null,
      episode: null
    }
  ]);

  assert.equal(matchLibrary(lib, { ids: {}, title: 'Web', kind: 'movie' }).length, 1);
});

test('фолбэк по названию для серии: нужен сезон и серия', () => {
  const lib = index([
    {
      path: 'The Show/Season 02/The.Show.S02E08.mkv',
      name: 'The.Show.S02E08.mkv',
      kind: 'episode',
      ids: {},
      series: {},
      season: 2,
      episode: 8
    },
    {
      path: 'The Show/Season 02/The.Show.S02E09.mkv',
      name: 'The.Show.S02E09.mkv',
      kind: 'episode',
      ids: {},
      series: {},
      season: 2,
      episode: 9
    }
  ]);

  assert.equal(
    matchLibrary(lib, { ids: {}, title: 'The Show', kind: 'show', season: 2, episode: 8 }).length,
    1
  );
  assert.equal(
    matchLibrary(lib, { ids: {}, title: 'The Show', kind: 'show', season: 2, episode: 7 }).length,
    0
  );
  assert.equal(
    matchLibrary(lib, { ids: {}, title: 'The Show', kind: 'show', season: null, episode: null }).length,
    0
  );
});

test('id важнее названия: совпадение не дублируется', () => {
  const lib = index([
    {
      path: 'Dune (2021)/Dune.2021.mkv',
      name: 'Dune.2021.mkv',
      kind: 'movie',
      ids: { tmdb: '438631' },
      series: {},
      season: null,
      episode: null
    }
  ]);

  assert.equal(
    matchLibrary(lib, { ids: { tmdb: '438631' }, title: 'Dune', kind: 'movie' }).length,
    1
  );
});

test('refreshLibrary: без папки свежего прохода нет', async () => {
  assert.equal(await refreshLibrary(), null);
});

test('NFO: обложка из fanart, постера или thumb', () => {
  assert.equal(
    parseNfo('<movie><fanart><thumb>https://img/fan.jpg</thumb></fanart></movie>').art,
    'https://img/fan.jpg'
  );
  assert.equal(parseNfo('<movie><poster>https://img/p.jpg</poster></movie>').art, 'https://img/p.jpg');
  assert.equal(
    parseNfo('<episodedetails><thumb aspect="poster">https://img/t.jpg</thumb></episodedetails>').art,
    'https://img/t.jpg'
  );
  assert.equal(parseNfo('<movie><title>Dune</title></movie>').art, '');
  // не http — не обложка: в <img src> такое попасть не должно
  assert.equal(parseNfo('<movie><thumb>javascript:alert(1)</thumb></movie>').art, '');
});


test('playerTarget: префикс и относительный путь, оба разделителя', () => {
  assert.equal(playerTarget('/home/me/Films', 'Show/ep.mkv'), '/home/me/Films/Show/ep.mkv');
  assert.equal(playerTarget('D:\\Films\\', 'Show\\ep.mkv'), 'D:/Films/Show/ep.mkv');
  assert.equal(playerTarget(' /srv/media/ ', '/Show/ep.mkv'), '/srv/media/Show/ep.mkv');
});

test('playerTarget: без префикса или файла — пустая строка', () => {
  assert.equal(playerTarget('', 'Show/ep.mkv'), '');
  assert.equal(playerTarget('/home/me/Films', ''), '');
});

/* ---------- выбор папки полем webkitdirectory (Firefox, Safari) ---------- */

function picked(path: string, content = ''): PickedFile {
  return { path, name: path.split('/').pop() || path, text: async () => content };
}

test('выбор папки: имя папки — корень, пути от него, id из NFO', async () => {
  const lib = await indexFromSelection([
    picked('Films/Dune (2021)/Dune.2021.mkv'),
    picked(
      'Films/Dune (2021)/Dune.2021.nfo',
      '<movie><uniqueid type="tmdb">438631</uniqueid><fanart><thumb>https://img/dune.jpg</thumb></fanart></movie>'
    )
  ]);

  assert.equal(lib?.root, 'Films');
  assert.equal(lib?.files.length, 1);
  assert.equal(lib?.files[0].path, 'Dune (2021)/Dune.2021.mkv');
  assert.equal(lib?.files[0].kind, 'movie');
  assert.deepEqual(lib?.files[0].ids, { tmdb: '438631' });
  assert.equal(lib?.files[0].art, 'https://img/dune.jpg');
  assert.equal(matchLibrary(lib!, { ids: { tmdb: '438631' }, kind: 'movie' }).length, 1);
});

test('выбор папки: tvshow.nfo отдаёт id сериала сериям ниже', async () => {
  const lib = await indexFromSelection([
    picked('TV/The Show/tvshow.nfo', '<tvshow><uniqueid type="tmdb">1399</uniqueid></tvshow>'),
    picked('TV/The Show/Season 02/The.Show.S02E08.mkv'),
    picked('TV/The Show/Season 02/The.Show.S02E09.mkv')
  ]);

  const episode = lib?.files.find((file) => file.name === 'The.Show.S02E08.mkv');
  assert.equal(episode?.kind, 'episode');
  assert.equal(episode?.season, 2);
  assert.equal(episode?.episode, 8);
  assert.deepEqual(episode?.series, { tmdb: '1399' });
  assert.equal(
    matchLibrary(lib!, { ids: { tmdb: '1399' }, kind: 'show', season: 2, episode: 8 }).length,
    1
  );
});

test('выбор папки: movie.nfo в корне относится к файлам рядом', async () => {
  const lib = await indexFromSelection([
    picked('Movies/movie.nfo', '<movie><tmdbid>603</tmdbid></movie>'),
    picked('Movies/The.Matrix.1999.mkv')
  ]);

  assert.equal(lib?.files.length, 1);
  assert.equal(lib?.files[0].kind, 'movie');
  assert.deepEqual(lib?.files[0].ids, { tmdb: '603' });
});

test('выбор папки: скрытые папки и node_modules не попадают в индекс', async () => {
  const lib = await indexFromSelection([
    picked('Library/.hidden/Secret.mkv'),
    picked('Library/node_modules/pkg/Mod.mkv'),
    picked('Library/Film/Film.mkv')
  ]);

  assert.deepEqual(
    lib?.files.map((file) => file.path),
    ['Film/Film.mkv']
  );
});

test('выбор папки: глубже восьми папок индекс обрезан', async () => {
  const deep = Array.from({ length: 9 }, (_, depth) => 'd' + depth).join('/');
  const lib = await indexFromSelection([
    picked(`Lib/${deep}/Deep.mkv`),
    picked('Lib/Shallow.mkv')
  ]);

  assert.equal(lib?.truncated, true);
  assert.deepEqual(
    lib?.files.map((file) => file.path),
    ['Shallow.mkv']
  );
});

test('выбор папки: пустой список файлов — индекса нет', async () => {
  assert.equal(await indexFromSelection([]), null);
});
