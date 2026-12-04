import test from 'node:test';
import assert from 'node:assert/strict';

const { buildHeader } = await import('../src/meta.ts');

const base = {
  name: 'WNA-Next',
  namespace: 'wna-next',
  version: '1.2.3',
  description: 'Test',
  matches: ['https://trakt.tv/*'],
  grants: ['GM_xmlhttpRequest'],
  connects: ['*'],
  runAt: 'document-idle'
};

test('шапка: updateUrl даёт @downloadURL и @updateURL на файл релиза', () => {
  const header = buildHeader({
    ...base,
    updateUrl: 'https://github.com/o/r/releases/latest/download/wna-next.user.js'
  });

  assert.match(header, /^\/\/ ==UserScript==$/m);
  assert.match(header, /^\/\/ @version {6}1\.2\.3$/m);
  assert.match(header, /^\/\/ @downloadURL .*\/wna-next\.user\.js$/m);
  assert.match(header, /^\/\/ @updateURL {3}.*\/wna-next\.user\.js$/m);
});

test('шапка: без updateUrl ссылок обновления нет', () => {
  const header = buildHeader(base);

  assert.doesNotMatch(header, /@downloadURL/);
  assert.doesNotMatch(header, /@updateURL/);
})
