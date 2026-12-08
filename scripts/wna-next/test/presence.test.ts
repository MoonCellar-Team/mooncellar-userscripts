import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: (key: string, value: string) => store.set(key, String(value)),
  removeItem: (key: string) => store.delete(key)
} as unknown as Storage;

const pages: Record<string, string> = {
  'https://found.test/search?q=The%20Matrix':
    '<a href="/watch/the-matrix-1999">The Matrix</a><a href="/movie/the-matrix">Matrix</a>',
  'https://empty.test/search?q=The%20Matrix': '<p>Nothing found for your request</p>',
  'https://spa.test/search?q=The%20Matrix':
    '<div id="root"></div><script>const t="No results found";</script>'
};

const calls: string[] = [];
globalThis.GM_xmlhttpRequest = (options: GmRequest) => {
  calls.push(options.url);
  setTimeout(() => {
    const body = pages[options.url];
    if (body === undefined) options.onerror?.({ status: 0, responseText: '' });
    else options.onload?.({ status: 200, responseText: body });
  }, 0);
};

const {
  classifyPresence,
  checkPresence,
  cachedPresence,
  rememberPresence,
  resetPresence,
  pendingPresence,
  PRESENCE_TTL
} = await import('../src/core/presence.ts');

import type { Site } from '../src/types.ts';

const site = (link: string, name = 'test'): Site => ({
  lang: 'English',
  section: 'General',
  cat: 'Online',
  name,
  link
});

test('found: в разметке есть ссылки на страницы тайтла', () => {
  const html =
    '<a href="/watch/the-matrix-1999">The Matrix</a><a class="x" href="/movie/the-matrix">The Matrix</a>';
  assert.equal(classifyPresence(html, 'The Matrix'), 'found');
});

test('empty: сайт сам написал, что ничего не нашёл', () => {
  assert.equal(classifyPresence('<p>Nothing found for «zzqx»</p>', 'The Matrix'), 'empty');
  assert.equal(classifyPresence('<p>По вашему запросу ничего не найдено</p>', 'Матрица'), 'empty');
});

test('одна навигационная ссылка и шаблон поиска — не выдача', () => {
  const html =
    '<nav><a href="/title/naruto">Naruto</a></nav><a href="/search?q=naruto">Search</a>';
  assert.equal(classifyPresence(html, 'naruto'), 'unknown');
});

test('«No results found» внутри скрипта SPA не считается пустой выдачей', () => {
  const html = '<div id="root"></div><script>const t = "No results found";</script>';
  assert.equal(classifyPresence(html, 'The Matrix'), 'unknown');
});

test('стена Cloudflare и коды отказа — blocked, а не «нет»', () => {
  assert.equal(classifyPresence('<title>Just a moment...</title>', 'The Matrix'), 'blocked');
  assert.equal(classifyPresence('<html></html>', 'The Matrix', 403), 'blocked');
  assert.equal(classifyPresence('<html></html>', 'The Matrix', 429), 'blocked');
});

test('404 — unknown: страницы нет, вывода о наличии не сделать', () => {
  assert.equal(classifyPresence('<h1>Not Found</h1>', 'The Matrix', 404), 'unknown');
});

test('проверка идёт запросом и результат кэшируется', async () => {
  resetPresence();
  const seen: string[] = [];
  checkPresence(site('https://found.test/search?q=%s'), 'The Matrix', (_site, verdict) =>
    seen.push(verdict)
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seen, ['found']);
  assert.equal(calls.filter((url) => url.startsWith('https://found.test/')).length, 1);

  // второй раз — из кэша, без сети
  const before = calls.length;
  checkPresence(site('https://found.test/search?q=%s'), 'The Matrix', (_site, verdict) =>
    seen.push(verdict)
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, before);
  assert.deepEqual(seen, ['found', 'found']);
});

test('параллельные вызовы делят один запрос', async () => {
  resetPresence();
  const got: string[] = [];
  const link = 'https://empty.test/search?q=%s';

  checkPresence(site(link), 'The Matrix', (_site, verdict) => got.push(verdict));
  checkPresence(site(link), 'The Matrix', (_site, verdict) => got.push(verdict));
  assert.equal(pendingPresence(), 1);

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(got.sort(), ['empty', 'empty']);
  assert.equal(calls.filter((url) => url.startsWith('https://empty.test/')).length, 1);
});

test('кэш живёт на паре «хост + запрос» и истекает', () => {
  resetPresence();
  const one = site('https://found.test/search?q=%s', 'found');

  rememberPresence(one, 'The Matrix', 'found');
  assert.equal(cachedPresence(one, 'The Matrix'), 'found');
  assert.equal(cachedPresence(one, 'The Matrix 2'), null);

  const realNow = Date.now;
  Date.now = () => realNow() + PRESENCE_TTL + 1000;
  try {
    assert.equal(cachedPresence(one, 'The Matrix'), null);
  } finally {
    Date.now = realNow;
  }
});

test('SPA-оболочка без результатов — unknown', async () => {
  resetPresence();
  const seen: string[] = [];
  checkPresence(site('https://spa.test/search?q=%s'), 'The Matrix', (_site, verdict) =>
    seen.push(verdict)
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(seen, ['unknown']);
});
