import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: (key: string, value: string) => store.set(key, String(value)),
  removeItem: (key: string) => store.delete(key)
} as unknown as Storage;

const { loadTorrentFile, saveTorrentFile } = await import('../src/core/torrent-file.ts');

test('файл по умолчанию не выбирали', () => {
  assert.equal(loadTorrentFile('aaa111'), null);
});

test('выбранный файл возвращается для своего торрента', () => {
  saveTorrentFile('aaa111', 2);
  assert.equal(loadTorrentFile('aaa111'), 2);
  assert.deepEqual(JSON.parse(localStorage.getItem('wna-next:torrent-files') as string), {
    aaa111: 2
  });
});

test('файлы разных торрентов не мешают друг другу', () => {
  saveTorrentFile('bbb222', 1);
  assert.equal(loadTorrentFile('aaa111'), 2);
  assert.equal(loadTorrentFile('bbb222'), 1);
});

test('неположительный индекс не записывается', () => {
  saveTorrentFile('ccc333', 0);
  assert.equal(loadTorrentFile('ccc333'), null);
});

test('битый JSON не ломает память файлов', async () => {
  localStorage.setItem('wna-next:torrent-files', '{oops');
  const again = await import(/* @vite-ignore */ '../src/core/torrent-file.ts' + '?v=2' as string);
  assert.equal(again.loadTorrentFile('aaa111'), null);
});

test('старые файлы вытесняются, когда записей слишком много', async () => {
  const fresh = await import(/* @vite-ignore */ '../src/core/torrent-file.ts' + '?v=3' as string);
  for (let index = 0; index < 505; index += 1) fresh.saveTorrentFile('hash-' + index, 1);

  assert.equal(fresh.loadTorrentFile('hash-0'), null);
  assert.equal(fresh.loadTorrentFile('hash-504'), 1);
});
