import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: (key: string, value: string) => store.set(key, String(value)),
  removeItem: (key: string) => store.delete(key)
} as unknown as Storage;

const settings = await import('../src/core/settings.ts');

test('по умолчанию проверка доступности включена, исключений нет', () => {
  assert.equal(settings.state.checkStatus, true);
  assert.deepEqual(settings.state.excluded, []);
});

test('setExcluded дедуплицирует и пишет JSON', () => {
  settings.setExcluded(['Yandex', 'Yandex', ' Nyaa ', '', 42]);
  assert.deepEqual(settings.state.excluded, ['Yandex', 'Nyaa']);
  assert.deepEqual(JSON.parse(localStorage.getItem('wna-next:excluded') as string), ['Yandex', 'Nyaa']);
});

test('настройки перечитываются из localStorage', async () => {
  settings.setCheckStatus(false);
  assert.equal(localStorage.getItem('wna-next:checkStatus'), '0');

  const again = await import(/* @vite-ignore */ '../src/core/settings.ts' + '?v=2' as string);
  assert.equal(again.state.checkStatus, false);
  assert.deepEqual(again.state.excluded, ['Yandex', 'Nyaa']);
});

test('битый JSON в исключениях не ломает настройки', async () => {
  localStorage.setItem('wna-next:excluded', '{oops');
  const broken = await import(/* @vite-ignore */ '../src/core/settings.ts' + '?v=3' as string);
  assert.deepEqual(broken.state.excluded, []);
});

test('TorrServer по умолчанию — локальный сервер, плеер — mpv', () => {
  assert.equal(settings.state.torrserver, 'http://127.0.0.1:8090');
  assert.equal(settings.state.player, 'mpv');
});

test('вкладка по умолчанию: auto без ключа — «Сайты», с ключом — Jackett', () => {
  assert.equal(settings.state.defaultTab, 'auto');

  settings.setKey('');
  assert.equal(settings.resolveDefaultTab(), 'sites');

  settings.setKey('KEY');
  assert.equal(settings.resolveDefaultTab(), 'jackett');

  settings.setDefaultTab('torrserver');
  assert.equal(settings.state.defaultTab, 'torrserver');
  assert.equal(settings.resolveDefaultTab(), 'torrserver');
  assert.equal(localStorage.getItem('wna-next:defaultTab'), 'torrserver');

  settings.setDefaultTab('files');
  assert.equal(settings.state.defaultTab, 'files');
  assert.equal(settings.resolveDefaultTab(), 'files');

  settings.setDefaultTab('bogus');
  assert.equal(settings.state.defaultTab, 'auto');
  assert.equal(localStorage.getItem('wna-next:defaultTab'), 'auto');
  settings.setKey('');
});

test('setTorrserver убирает хвостовые слэши, setPlayer пишет vlc', () => {
  settings.setTorrserver('http://torr:9000///');
  assert.equal(settings.state.torrserver, 'http://torr:9000');
  assert.equal(localStorage.getItem('wna-next:torrserver'), 'http://torr:9000');

  settings.setPlayer('vlc');
  assert.equal(settings.state.player, 'vlc');
  assert.equal(localStorage.getItem('wna-next:player'), 'vlc');
});

test('адрес TorrServer и плеер перечитываются из localStorage', async () => {
  const again = await import(/* @vite-ignore */ '../src/core/settings.ts' + '?v=4' as string);
  assert.equal(again.state.torrserver, 'http://torr:9000');
  assert.equal(again.state.player, 'vlc');
  // после setDefaultTab('bogus') в localStorage лежит auto
  assert.equal(again.state.defaultTab, 'auto');
});

test('неизвестный плеер — mpv', () => {
  settings.setPlayer('bogus');
  assert.equal(settings.state.player, 'mpv');
  assert.equal(localStorage.getItem('wna-next:player'), 'mpv');
});

test('setPlayerPath нормализует разделители и чистит хвост', () => {
  settings.setPlayerPath('C:\\Tools\\mpv.exe');
  assert.equal(settings.state.playerPath, 'C:/Tools/mpv.exe');
  assert.equal(localStorage.getItem('wna-next:playerPath'), 'C:/Tools/mpv.exe');

  settings.setPlayerPath('/usr/bin/mpv/');
  assert.equal(settings.state.playerPath, '/usr/bin/mpv');
});

test('setFolderPath нормализует разделители и чистит хвост', () => {
  settings.setFolderPath('/home/me/Media/');
  assert.equal(settings.state.folderPath, '/home/me/Media');
  assert.equal(localStorage.getItem('wna-next:folderPath'), '/home/me/Media');
});
