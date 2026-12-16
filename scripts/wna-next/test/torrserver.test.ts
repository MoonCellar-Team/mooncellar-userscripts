import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: (key: string, value: string) => {
    store.set(key, String(value));
  },
  removeItem: (key: string) => {
    store.delete(key);
  }
} as unknown as Storage;

const settings = await import('../src/core/settings.ts');
const torr = await import('../src/core/torrserver.ts');
import type { SortOrder } from '../src/types.ts';
import type { Torrent } from '../src/core/torrserver.ts';

interface Call {
  url: string;
  method: string;
  data: string;
}

interface Reply {
  status: number;
  body: string;
}

let calls: Call[] = [];
let reply: (call: Call) => Reply = () => ({ status: 200, body: '[]' });

globalThis.GM_xmlhttpRequest = ((details: GmRequest) => {
  const call = { url: details.url, method: details.method || '', data: details.data || '' };
  calls.push(call);
  const answer = reply(call);
  queueMicrotask(() => {
    details.onload?.({ status: answer.status, responseText: answer.body });
  });
}) as typeof GM_xmlhttpRequest;

function reset(): void {
  calls = [];
  reply = () => ({ status: 200, body: '[]' });
}

type CodedError = Error & { code?: string };

function askTorrents(): Promise<{ error: CodedError | null; torrents: Torrent[] }> {
  return new Promise((resolve) => {
    torr.loadTorrents((error, torrents) => resolve({ error, torrents }));
  });
}

function codeOf(error: unknown): string | undefined {
  return (error as CodedError | null)?.code;
}

test('parseTorrents: читает массив и snake_case поля', () => {
  const list = torr.parseTorrents([
    {
      hash: 'abc',
      name: 'Show',
      title: 'Show S01E01',
      poster: 'http://poster',
      stat: 3,
      stat_string: 'Seeding',
      torrent_size: 2048,
      file_stats: [
        { id: 1, path: 'Show/01.mkv', length: 2000 },
        { id: 2, path: 'readme.txt', length: 48 }
      ]
    }
  ]);

  assert.deepEqual(list, [
    {
      hash: 'abc',
      name: 'Show',
      title: 'Show S01E01',
      poster: 'http://poster',
      stat: 3,
      statString: 'Seeding',
      size: 2048,
      loaded: 0,
      speed: 0,
      upload: 0,
      activePeers: 0,
      peers: 0,
      seeds: 0,
      added: 0,
      files: [
        { id: 1, path: 'Show/01.mkv', length: 2000 },
        { id: 2, path: 'readme.txt', length: 48 }
      ]
    }
  ]);
});

test('parseTorrents: обёртка torrents и пустые поля', () => {
  const list = torr.parseTorrents({ torrents: [{ hash: 'h', name: 'Name only' }] });

  assert.equal(list.length, 1);
  assert.equal(list[0].title, 'Name only');
  assert.equal(list[0].poster, '');
  assert.equal(list[0].size, 0);
  assert.deepEqual(list[0].files, []);
});

test('parseTorrents: не список — ошибка формы', () => {
  assert.throws(
    () => torr.parseTorrents({}),
    (error: unknown) => codeOf(error) === 'error.torrserver.shape'
  );
});

test('playUrl: кодирует хеш и не оставляет двойных слэшей', () => {
  assert.equal(
    torr.playUrl('ab c', 2, 'http://127.0.0.1:8090/'),
    'http://127.0.0.1:8090/play/ab%20c/2'
  );

  settings.setTorrserver('http://torr:9000');
  assert.equal(torr.playUrl('abc', 1), 'http://torr:9000/play/abc/1');
});

test('playerUrl: имя из строки поиска уходит в путь /stream', () => {
  assert.equal(
    torr.playerUrl('aaa111', 2, 'Mobland S02E08', 'http://torr:9000/'),
    'http://torr:9000/stream/Mobland%20S02E08?link=aaa111&index=2&play=1'
  );
  // слэши в названии превращаются в пробел: путь не должен ветвиться
  assert.equal(
    torr.playerUrl('aaa111', 0, 'a/b', 'http://torr:9000'),
    'http://torr:9000/stream/a%20b?link=aaa111&index=0&play=1'
  );
  // без названия остаётся прежний адрес /play
  assert.equal(torr.playerUrl('aaa111', 1, '   ', 'http://torr:9000'), 'http://torr:9000/play/aaa111/1');
});

test('loadTorrents: POST /torrents с action=list', async () => {
  reset();
  settings.setTorrserver('http://torr:8090');
  reply = () => ({ status: 200, body: JSON.stringify([{ hash: 'h1', name: 'One' }]) });

  const { error, torrents } = await askTorrents();

  assert.equal(error, null);
  assert.equal(torrents.length, 1);
  assert.equal(torrents[0].hash, 'h1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://torr:8090/torrents');
  assert.equal(calls[0].method, 'POST');
  assert.equal(JSON.parse(calls[0].data).action, 'list');
});

test('loadTorrents: статус сервера — код ошибки', async () => {
  reset();
  reply = () => ({ status: 500, body: 'boom' });

  const { error, torrents } = await askTorrents();

  assert.equal(codeOf(error), 'error.torrserver.status');
  assert.deepEqual(torrents, []);
});

test('loadTorrents: не JSON — код ошибки', async () => {
  reset();
  reply = () => ({ status: 200, body: '<html>not json</html>' });

  const { error } = await askTorrents();

  assert.equal(codeOf(error), 'error.torrserver.json');
});

test('loadTorrents: JSON с error — сообщение сервера', async () => {
  reset();
  reply = () => ({ status: 200, body: JSON.stringify({ error: 'bad torrent' }) });

  const { error } = await askTorrents();

  assert.equal(codeOf(error), 'error.torrserver.server');
  assert.equal(error?.message, 'bad torrent');
});

test('loadTorrents: пустой адрес — ошибка без запроса', async () => {
  reset();
  settings.setTorrserver('');

  const { error } = await askTorrents();

  assert.equal(codeOf(error), 'error.torrserver.address');
  assert.equal(calls.length, 0);

  settings.setTorrserver('http://127.0.0.1:8090');
});

test('addTorrent: сохраняет в базу и передаёт название с постером', async () => {
  reset();
  settings.setTorrserver('http://torr:8090');

  const error = await new Promise<CodedError | null>((resolve) => {
    torr.addTorrent(
      'magnet:?xt=urn:btih:abc',
      { title: 'Show', poster: 'http://poster' },
      resolve
    );
  });

  assert.equal(error, null);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].data), {
    action: 'add',
    link: 'magnet:?xt=urn:btih:abc',
    title: 'Show',
    poster: 'http://poster',
    save_to_db: true
  });
});

test('addTorrent: пустая ссылка не ходит в сеть', async () => {
  reset();

  const error = await new Promise<CodedError | null>((resolve) => {
    torr.addTorrent('   ', {}, resolve);
  });

  assert.equal(codeOf(error), 'error.torrserver.link');
  assert.equal(calls.length, 0);
});

test('addTorrent: ответ сервера с error', async () => {
  reset();
  reply = () => ({ status: 200, body: JSON.stringify({ error: 'already added' }) });

  const error = await new Promise<CodedError | null>((resolve) => {
    torr.addTorrent('magnet:?xt=urn:btih:abc', {}, resolve);
  });

  assert.equal(codeOf(error), 'error.torrserver.server');
  assert.equal(error?.message, 'already added');
});

test('removeTorrent: POST /torrents с action=rem и хешем', async () => {
  reset();
  settings.setTorrserver('http://torr:8090');

  const error = await new Promise<CodedError | null>((resolve) => {
    torr.removeTorrent(' abc ', resolve);
  });

  assert.equal(error, null);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].data), { action: 'rem', hash: 'abc' });
});

test('removeTorrent: пустой хеш не ходит в сеть', async () => {
  reset();

  const error = await new Promise<CodedError | null>((resolve) => {
    torr.removeTorrent('   ', resolve);
  });

  assert.equal(codeOf(error), 'error.torrserver.hash');
  assert.equal(calls.length, 0);
});

test('removeTorrent: ответ сервера с error', async () => {
  reset();
  reply = () => ({ status: 200, body: JSON.stringify({ error: 'not found' }) });

  const error = await new Promise<CodedError | null>((resolve) => {
    torr.removeTorrent('abc', resolve);
  });

  assert.equal(codeOf(error), 'error.torrserver.server');
  assert.equal(error?.message, 'not found');
});

test('videoFile: самый крупный видеофайл, без видео — самый крупный файл', () => {
  const files = [
    { id: 0, path: 'Show.S01E01.mkv', length: 400 },
    { id: 1, path: 'Show.S01E02.mkv', length: 900 },
    { id: 2, path: 'notes.nfo', length: 5000 }
  ];

  assert.equal(torr.videoFile(files)?.id, 1);
  assert.equal(torr.videoFile([{ id: 3, path: 'archive.zip', length: 10 }])?.id, 3);
  assert.equal(torr.videoFile([]), null);
});

test('launchUrl: ссылка обработчика wna:// с плеером и target', () => {
  assert.equal(
    torr.launchUrl('mpv', 'http://h/play/a/1'),
    'wna://open?player=mpv&target=http%3A%2F%2Fh%2Fplay%2Fa%2F1'
  );
  assert.equal(
    torr.launchUrl('vlc', '/home/me/Films/a.mkv'),
    'wna://open?player=vlc&target=%2Fhome%2Fme%2FFilms%2Fa.mkv'
  );
  assert.equal(
    torr.launchUrl('unknown', 'http://h'),
    'wna://open?player=mpv&target=http%3A%2F%2Fh'
  );
  assert.equal(
    torr.launchUrl('mpv', 'TV Shows/Show/Season 1/ep.mkv', 'Media'),
    'wna://open?player=mpv&target=TV%20Shows%2FShow%2FSeason%201%2Fep.mkv&root=Media'
  );
  assert.equal(
    torr.launchUrl('mpv', '/home/me/Films/a.mkv', '', '/usr/bin/mpv'),
    'wna://open?player=mpv&target=%2Fhome%2Fme%2FFilms%2Fa.mkv&bin=%2Fusr%2Fbin%2Fmpv'
  );
  // обработчик декодирует target: должен получиться исходный путь или адрес
  assert.equal(
    decodeURIComponent('wna://open?player=mpv&target=%2Fhome%2Fme%2FFilms%2Fa.mkv'.split('target=')[1]),
    '/home/me/Films/a.mkv'
  );
  // title — подпись окна плеера: у TorrServer адрес идёт с ?link=…&index=…,
  // и без неё плеер показывает заголовком весь запрос целиком
  assert.equal(
    torr.launchUrl('mpv', 'http://h/stream/Mobland%20S02E08?link=abc&index=2', '', '', 'Mobland S02E08'),
    'wna://open?player=mpv&target=http%3A%2F%2Fh%2Fstream%2FMobland%2520S02E08%3Flink%3Dabc%26index%3D2' +
      '&title=Mobland%20S02E08'
  );
  // session — идентификатор сеанса скробблинга для параллельных окон плеера
  assert.equal(
    torr.launchUrl('mpv', 'http://h/play/a/1', '', '', 'Mobland S02E08', 's_abc123'),
    'wna://open?player=mpv&target=http%3A%2F%2Fh%2Fplay%2Fa%2F1&title=Mobland%20S02E08&session=s_abc123'
  );
});

test('parseTorrents: кэш, скорость и пиры работающего торрента', () => {
  const [torrent] = torr.parseTorrents([
    {
      hash: 'abc',
      stat: 3,
      loaded_size: 20955136,
      torrent_size: 24906543111,
      download_speed: 3098235.69,
      upload_speed: 1549117.84,
      active_peers: 13,
      total_peers: 427,
      connected_seeders: 13
    }
  ]);

  assert.equal(torrent.stat, 3);
  assert.equal(torrent.loaded, 20955136);
  assert.equal(torrent.size, 24906543111);
  assert.equal(torrent.speed, 3098235.69);
  assert.equal(torrent.upload, 1549117.84);
  assert.equal(torrent.activePeers, 13);
  assert.equal(torrent.peers, 427);
  assert.equal(torrent.seeds, 13);
});

test('parseTorrents: без полей кэша, скорости и пиров — нули', () => {
  const [torrent] = torr.parseTorrents([{ hash: 'abc', stat: 5 }]);

  assert.equal(torrent.loaded, 0);
  assert.equal(torrent.speed, 0);
  assert.equal(torrent.upload, 0);
  assert.equal(torrent.activePeers, 0);
  assert.equal(torrent.peers, 0);
  assert.equal(torrent.seeds, 0);
});

test('parseTorrents: файлы из data, когда file_stats нет', () => {
  const data = JSON.stringify({
    TorrServer: {
      Files: [
        { id: 1, path: 'Dogma/S01E01.mkv', length: 900 },
        { id: 2, path: 'Dogma/S01E02.mkv', length: 1200 }
      ]
    }
  });
  const [torrent] = torr.parseTorrents([{ hash: 'abc', title: 'Dogma', data }]);

  assert.deepEqual(
    torrent.files.map((file) => file.id),
    [1, 2]
  );
  assert.equal(torrent.files[1].length, 1200);
  assert.equal(torr.videoFile(torrent.files)?.id, 2);
});

test('parseTorrents: битый data не роняет список', () => {
  const [torrent] = torr.parseTorrents([{ hash: 'abc', data: '{oops' }]);

  assert.deepEqual(torrent.files, []);
});

test('parseTorrents: id первого файла — ноль, а не подмена индексом', () => {
  const [torrent] = torr.parseTorrents([
    {
      hash: 'abc',
      file_stats: [
        { id: 0, path: 'a.mkv', length: 10 },
        { id: 2, path: 'b.mkv', length: 20 }
      ]
    }
  ]);

  assert.deepEqual(
    torrent.files.map((file) => file.id),
    [0, 2]
  );
});

test('downloadName: имя файла без папок и опасных символов', () => {
  const [torrent] = torr.parseTorrents([
    {
      hash: 'abc',
      title: 'Show',
      file_stats: [{ id: 3, path: 'Show/S01/E01: pilot?.mkv', length: 10 }]
    }
  ]);

  assert.equal(torr.downloadName(torrent, 3), 'E01_ pilot_.mkv');
  assert.equal(torr.downloadName(torrent, 9), 'Show.mkv');
});

test('saveFile: GM_download получает ссылку, имя и отдаёт прогресс', () => {
  const saved: Array<{ url: string; name: string }> = [];
  const seen: Array<{ loaded: number; total: number }> = [];
  let loaded = false;

  globalThis.GM_download = ((details: GmDownloadDetails) => {
    saved.push({ url: details.url, name: details.name });
    details.onprogress?.({ loaded: 512, total: 1024 });
    // менеджеры без onprogress не должны ронять вызов
    details.onprogress?.(undefined);
    details.onprogress?.({ loaded: Number.NaN });
    details.onload?.();
  }) as GmDownload;

  try {
    assert.equal(
      torr.saveFile('http://h/play/a/1', 'a.mkv', () => (loaded = true), (progress) =>
        seen.push(progress)
      ),
      true
    );
    assert.deepEqual(saved, [{ url: 'http://h/play/a/1', name: 'a.mkv' }]);
    assert.deepEqual(seen, [
      { loaded: 512, total: 1024 },
      { loaded: 0, total: 0 },
      { loaded: 0, total: 0 }
    ]);
    assert.equal(loaded, true);
  } finally {
    delete (globalThis as { GM_download?: GmDownload }).GM_download;
  }
});

test('saveFile: без GM_download возвращает false', () => {
  let called = false;

  assert.equal(torr.saveFile('http://h', 'a.mkv', () => (called = true)), false);
  assert.equal(called, false);
});

test('fileName: только последний сегмент пути', () => {
  assert.equal(torr.fileName('Show/S01/E01.mkv'), 'E01.mkv');
  assert.equal(torr.fileName('Show\\S02\\E02.mkv'), 'E02.mkv');
  assert.equal(torr.fileName('E03.mkv'), 'E03.mkv');
  assert.equal(torr.fileName(''), '');
});

test('matchesTitle: каждое слово названия ищется в заголовке без учёта регистра', () => {
  const torrent = {
    hash: 'aaa',
    name: 'Mobland.S02.1080p',
    title: 'The Legend of Vox Machina S04 1080p WEB-DL',
    poster: '',
    stat: 5,
    statString: 'Torrent in db',
    size: 10,
    loaded: 0,
    speed: 0,
    upload: 0,
    activePeers: 0,
    peers: 0,
    seeds: 0,
    added: 0,
    files: []
  } satisfies Torrent;

  assert.equal(torr.matchesTitle(torrent, 'vox machina'), true);
  assert.equal(torr.matchesTitle(torrent, 'THE LEGEND'), true);
  assert.equal(torr.matchesTitle(torrent, 'Mobland'), true);
  assert.equal(torr.matchesTitle(torrent, 'vox dune'), false);
  assert.equal(torr.matchesTitle(torrent, '   '), true);
});

test('matchesTitle: знаки препинания в названии не мешают', () => {
  const torrent = {
    hash: 'bbb',
    name: 'Dune.2021.2160p',
    title: 'Dune: Part One',
    poster: '',
    stat: 5,
    statString: 'Torrent in db',
    size: 10,
    loaded: 0,
    speed: 0,
    upload: 0,
    activePeers: 0,
    peers: 0,
    seeds: 0,
    added: 0,
    files: []
  } satisfies Torrent;

  assert.equal(torr.matchesTitle(torrent, 'Dune: Part One'), true);
  assert.equal(torr.matchesTitle(torrent, 'Dune Part'), true);
});

function makeTorrent(over: Partial<Torrent>): Torrent {
  return {
    hash: 'h',
    name: '',
    title: '',
    poster: '',
    stat: 0,
    statString: '',
    size: 0,
    loaded: 0,
    speed: 0,
    upload: 0,
    activePeers: 0,
    peers: 0,
    seeds: 0,
    added: 0,
    files: [],
    ...over
  };
}

test('parseTorrents: время добавления из timestamp и added', () => {
  const list = torr.parseTorrents([
    { hash: 'a', timestamp: 1734567890 },
    { hash: 'b', added: 1734567800.7 },
    { hash: 'c' }
  ]);

  assert.deepEqual(
    list.map((torrent) => torrent.added),
    [1734567890, 1734567800, 0]
  );
});

test('matchesTitle: серия внутри файлов находит сезонную раздачу', () => {
  const torrent = makeTorrent({
    title: 'Mobland S02 1080p',
    name: 'Mobland.S02.1080p.WEB-DL',
    files: [
      { id: 1, path: 'Mobland.S02E08.1080p.mkv', length: 10 },
      { id: 2, path: 'Mobland.S02E09.1080p.mkv', length: 10 }
    ]
  });

  assert.equal(torr.matchesTitle(torrent, 'Mobland S02E08'), true);
  assert.equal(torr.matchesTitle(torrent, 'Mobland S02E09'), true);
  assert.equal(torr.matchesTitle(torrent, 'Mobland S02E10'), false);
});

test('sortTorrents: сиды, пиры, размер, дата и название', () => {
  const list = [
    makeTorrent({ hash: 'a', title: 'Beta', seeds: 1, peers: 7, size: 300, added: 200 }),
    makeTorrent({ hash: 'b', title: 'Alpha', seeds: 9, peers: 3, size: 100, added: 100 }),
    makeTorrent({ hash: 'c', title: 'Gamma', seeds: 5, peers: 5, size: 200, added: 300 })
  ];
  const hashes = (order: SortOrder): string =>
    torr
      .sortTorrents(list, order)
      .map((torrent) => torrent.hash)
      .join('');

  assert.equal(hashes('seeds'), 'bca');
  assert.equal(hashes('peers'), 'acb');
  assert.equal(hashes('size'), 'acb');
  assert.equal(hashes('date'), 'cab');
  assert.equal(hashes('title'), 'bac');
});

test('sortTorrents: при равных значениях порядок алфавитный и не портит исходный', () => {
  const list = [
    makeTorrent({ hash: 'b', title: 'Beta', seeds: 4 }),
    makeTorrent({ hash: 'a', title: 'Alpha', seeds: 4 })
  ];

  assert.equal(
    torr
      .sortTorrents(list, 'seeds')
      .map((torrent) => torrent.hash)
      .join(''),
    'ab'
  );
  assert.equal(list[0].hash, 'b');
});

test('subtitleFiles: однофайловый фильм забирает все субтитры рядом и из подпапок', () => {
  const files = [
    { id: 1, path: 'Movie/Film.2024.1080p.mkv', length: 5000 },
    { id: 2, path: 'Movie/Sample/sample.mkv', length: 50 },
    { id: 3, path: 'Movie/Film.2024.1080p.rus.srt', length: 40 },
    { id: 4, path: 'Movie/Subs/English.ass', length: 45 },
    { id: 5, path: 'Movie/Subs/Signs.ssa', length: 12 },
    { id: 6, path: 'Movie/Subs/French.vtt', length: 30 },
    { id: 7, path: 'Movie/poster.jpg', length: 100 }
  ];

  assert.deepEqual(
    torr.subtitleFiles(files, 1).map((f) => f.id),
    [3, 4, 6, 5]
  );
  // для самих субтитров ничего не подбираем
  assert.deepEqual(torr.subtitleFiles(files, 3), []);
});

test('subtitleFiles: сезонный пак подбирает только субтитры выбранной серии', () => {
  const files = [
    { id: 1, path: 'Show/Show.S01E05.1080p.mkv', length: 1000 },
    { id: 2, path: 'Show/Show.S01E06.1080p.mkv', length: 1000 },
    { id: 3, path: 'Show/Show.S01E05.1080p.rus.ass', length: 50 },
    { id: 4, path: 'Show/Show.S01E06.1080p.rus.ass', length: 50 },
    { id: 5, path: 'Show/Subs/Show.S01E05.1080p/2_English.srt', length: 40 },
    { id: 6, path: 'Show/Rus Sub/[Fansub] Show - 05.ass', length: 45 },
    { id: 7, path: 'Show/Rus Sub/[Fansub] Show - 06.ass', length: 45 },
    { id: 8, path: 'Show/Subs/Show.S02E05.srt', length: 40 }
  ];

  // совпадают точное имя (3), папка с именем видео (5) и серия E05 (6), но не E06 и не S02E05
  assert.deepEqual(
    torr.subtitleFiles(files, 1).map((f) => f.id),
    [3, 5, 6]
  );
});

test('subtitleFiles: многосерийные части (Part1/Part2) и отдельные папки фильмов', () => {
  const parts = [
    { id: 1, path: '[Group]_Malice_Doll_Movie_Part1_(F65B84FB).mkv', length: 700 },
    { id: 2, path: '[Group]_Malice_Doll_Movie_Part2_(1234ABCD).mkv', length: 700 },
    { id: 3, path: 'Subs/Malice_Doll_Part1.ass', length: 30 },
    { id: 4, path: 'Subs/Malice_Doll_Part2.ass', length: 30 }
  ];
  assert.deepEqual(
    torr.subtitleFiles(parts, 1).map((f) => f.id),
    [3]
  );

  const bundle = [
    { id: 1, path: 'Film 1/movie.mkv', length: 2000 },
    { id: 2, path: 'Film 1/Subs/rus.srt', length: 30 },
    { id: 3, path: 'Film 2/movie.mkv', length: 2000 },
    { id: 4, path: 'Film 2/Subs/rus.srt', length: 30 }
  ];
  assert.deepEqual(
    torr.subtitleFiles(bundle, 1).map((f) => f.id),
    [2]
  );
});

test('subtitleUrls и launchUrl: передаёт ссылки /stream с именем папки и параметрами sub=', () => {
  const torrent = makeTorrent({
    hash: 'abc123',
    files: [
      { id: 1, path: 'Show/Show.S01E01.mkv', length: 1000 },
      { id: 2, path: 'Show/Show.S01E02.mkv', length: 1000 },
      { id: 3, path: 'Show/Show.S01E01.srt', length: 20 },
      { id: 4, path: 'Show/Rus Sub/01.ass', length: 25 }
    ]
  });

  const urls = torr.subtitleUrls(torrent, 1, 'http://torr:8090');
  assert.deepEqual(urls, [
    'http://torr:8090/stream/Show.S01E01.srt?link=abc123&index=3&play=1',
    'http://torr:8090/stream/Rus%20Sub%20-%2001.ass?link=abc123&index=4&play=1'
  ]);

  const wna = torr.launchUrl('mpv', 'http://torr:8090/play/abc123/1', '', '', 'Show S01E01', 's1', urls);
  assert.equal(
    wna,
    'wna://open?player=mpv&target=' +
      encodeURIComponent('http://torr:8090/play/abc123/1') +
      '&title=Show%20S01E01&session=s1' +
      '&sub=' +
      encodeURIComponent(urls[0]) +
      '&sub=' +
      encodeURIComponent(urls[1])
  );
});
