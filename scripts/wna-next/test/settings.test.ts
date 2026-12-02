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
