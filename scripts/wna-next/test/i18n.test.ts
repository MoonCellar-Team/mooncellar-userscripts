import assert from 'node:assert/strict';
import test from 'node:test';

import en from '../src/i18n/en.ts';
import ru from '../src/i18n/ru.ts';
import { DEFAULT_LANG, getLang, setLang, t, tp } from '../src/i18n/index.ts';

// «count.sites.one» и «count.sites.many» — один и тот же смысловой ключ
const baseKeys = (catalog: Record<string, string>) =>
  new Set(Object.keys(catalog).map((key) => key.replace(/\.(one|few|many|other)$/, '')));

test('каталоги совпадают по набору ключей', () => {
  assert.deepEqual([...baseKeys(ru)].sort(), [...baseKeys(en)].sort());
});

test('по умолчанию английский', () => {
  setLang('en');

  assert.equal(DEFAULT_LANG, 'en');
  assert.equal(getLang(), 'en');
  assert.equal(t('status.done'), 'Done');
  assert.equal(tp('count.releases', 1), '1 release');
  assert.equal(tp('count.releases', 5), '5 releases');
});

test('русский: строки и формы числа', () => {
  assert.equal(setLang('ru'), true);
  assert.equal(t('status.done'), 'Готово');

  assert.equal(tp('count.sites', 1), '1 сайт');
  assert.equal(tp('count.sites', 3), '3 сайта');
  assert.equal(tp('count.sites', 85), '85 сайтов');

  assert.equal(tp('count.releases', 2), '2 раздачи');
  assert.equal(tp('count.releases', 11), '11 раздач');

  setLang('en');
});

test('неизвестный язык не применяется', () => {
  setLang('en');

  assert.equal(setLang('xx'), false);
  assert.equal(getLang(), 'en');
  assert.equal(t('status.done'), 'Done');
});

test('подстановки {name}', () => {
  assert.equal(t('common.search', { q: 'Dune' }), 'Search: Dune');
  assert.equal(t('status.checkAddress', { base: 'http://x' }), 'check the address: http://x');
});

test('неизвестный ключ возвращается как есть', () => {
  assert.equal(t('no.such.key'), 'no.such.key');
});
