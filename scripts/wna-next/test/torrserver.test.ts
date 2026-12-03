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
