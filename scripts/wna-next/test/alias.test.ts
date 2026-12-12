import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: (key: string, value: string) => store.set(key, String(value)),
  removeItem: (key: string) => store.delete(key)
} as unknown as Storage;

const { loadAlias, saveAlias } = await import('../src/core/alias.ts');

test('название по умолчанию не запоминали', () => {
  assert.equal(loadAlias('show:mobland'), '');
});

test('сохранённое название возвращается без пробелов по краям', () => {
  saveAlias('show:mobland', '  Mobland  ');
  assert.equal(loadAlias('show:mobland'), 'Mobland');
  assert.deepEqual(JSON.parse(localStorage.getItem('wna-next:aliases') as string), {
    'show:mobland': 'Mobland'
  });
});

test('названия разных карточек не мешают друг другу', () => {
  saveAlias('movie:dune-2021', 'Дюна');
  assert.equal(loadAlias('show:mobland'), 'Mobland');
  assert.equal(loadAlias('movie:dune-2021'), 'Дюна');
});

test('пустое название не записывается и не стирает прежнее', () => {
  saveAlias('show:mobland', '   ');
  assert.equal(loadAlias('show:mobland'), 'Mobland');
});

test('битый JSON не ломает память названий', async () => {
  localStorage.setItem('wna-next:aliases', '{oops');
  const again = await import(/* @vite-ignore */ '../src/core/alias.ts' + '?v=2' as string);
  assert.equal(again.loadAlias('show:mobland'), '');
});

test('серия из сохранённого названия снимается на записи и на чтении', () => {
  saveAlias('show:vermilion', '  The Vermilion Mask S01E10  ');
  assert.equal(loadAlias('show:vermilion'), 'The Vermilion Mask');
  assert.deepEqual(
    JSON.parse(localStorage.getItem('wna-next:aliases') as string)['show:vermilion'],
    'The Vermilion Mask'
  );

  // старое значение, сохранённое прежней версией, чинится при чтении
  localStorage.setItem('wna-next:aliases', JSON.stringify({ 'show:old': 'Show S01E10' }));
  assert.equal(loadAlias('show:old'), 'Show');
});

test('старые названия вытесняются, когда записей слишком много', async () => {
  const fresh = await import(/* @vite-ignore */ '../src/core/alias.ts' + '?v=3' as string);
  for (let index = 0; index < 305; index += 1) fresh.saveAlias('show:' + index, 'Title ' + index);

  assert.equal(fresh.loadAlias('show:0'), '');
  assert.equal(fresh.loadAlias('show:304'), 'Title 304');
});
