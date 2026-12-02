import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};

const settings = await import('../src/core/settings.js');

test('по умолчанию проверка доступности включена, исключений нет', () => {
  assert.equal(settings.state.checkStatus, true);
  assert.deepEqual(settings.state.excluded, []);
});

test('setExcluded дедуплицирует и пишет JSON', () => {
  settings.setExcluded(['Yandex', 'Yandex', ' Nyaa ', '', 42]);
  assert.deepEqual(settings.state.excluded, ['Yandex', 'Nyaa']);
  assert.deepEqual(JSON.parse(localStorage.getItem('wna-next:excluded')), ['Yandex', 'Nyaa']);
});

test('настройки перечитываются из localStorage', async () => {
  settings.setCheckStatus(false);
  assert.equal(localStorage.getItem('wna-next:checkStatus'), '0');

  const again = await import('../src/core/settings.js?v=2');
  assert.equal(again.state.checkStatus, false);
  assert.deepEqual(again.state.excluded, ['Yandex', 'Nyaa']);
});

test('битый JSON в исключениях не ломает настройки', async () => {
  localStorage.setItem('wna-next:excluded', '{oops');
  const broken = await import('../src/core/settings.js?v=3');
  assert.deepEqual(broken.state.excluded, []);
});
