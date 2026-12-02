import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: (key: string, value: string) => store.set(key, String(value)),
  removeItem: (key: string) => store.delete(key)
} as unknown as Storage;

const calls: string[] = [];
globalThis.GM_xmlhttpRequest = (options: GmRequest) => {
  calls.push(options.url);
  setTimeout(() => {
    if (options.url.includes('down')) options.onerror?.({ status: 0, responseText: '' });
    else if (options.url.includes('timeout')) options.ontimeout?.();
    else options.onload?.({ status: 200, responseText: '' });
  }, 0);
};

const { probeSite, cachedStatus, resetAvailability, rememberStatus, pendingCount, STATUS_TTL } =
  await import('../src/core/availability.ts');

test('probeSite: ответ хоста — ok, ошибка сети — down', async () => {
  const seen = new Map();
  probeSite('https://ok.test/', (url, state) => seen.set(url, state));
  probeSite('https://down.test/', (url, state) => seen.set(url, state));

  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(seen.get('https://ok.test/'), 'ok');
  assert.equal(seen.get('https://down.test/'), 'down');
});

test('результат кэшируется и второй раз не ходит в сеть', async () => {
  const before = calls.length;
  const seen: string[] = [];
  probeSite('https://ok.test/', (url, state) => seen.push(state));

  assert.deepEqual(seen, ['ok']);
  assert.equal(calls.filter((url) => url === 'https://ok.test/').length, 1);
  assert.equal(calls.length, before);
});

test('просроченный кэш не используется', () => {
  rememberStatus('https://stale.test/', true);
  assert.equal(cachedStatus('https://stale.test/'), 'ok');

  const realNow = Date.now;
  Date.now = () => realNow() + STATUS_TTL + 1000;
  try {
    assert.equal(cachedStatus('https://stale.test/'), null);
  } finally {
    Date.now = realNow;
  }
});

test('параллельные вызовы делят одну проверку', async () => {
  resetAvailability();
  const results: string[] = [];
  probeSite('https://shared.test/', (url, state) => results.push(state));
  probeSite('https://shared.test/', (url, state) => results.push(state));

  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(results, ['ok', 'ok']);
  assert.equal(calls.filter((url) => url === 'https://shared.test/').length, 1);
  assert.equal(pendingCount(), 0);
});

test('resetAvailability очищает кэш', () => {
  rememberStatus('https://ok.test/', true);
  resetAvailability();
  assert.equal(cachedStatus('https://ok.test/'), null);
});
