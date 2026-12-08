import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
  setItem: (key: string, value: string) => store.set(key, String(value)),
  removeItem: (key: string) => store.delete(key)
} as unknown as Storage;

const views = await import('../src/core/view-state.ts');

const view = {
  tab: 'sites' as const,
  filters: { lang: 'en', section: 'Anime', cat: 'Online', go: 'search' }
};

test('вид хранится отдельно для каждого названия', () => {
  views.saveView('show:mobland', view);
  views.saveView('movie:the-matrix-1999', {
    tab: 'jackett',
    filters: { lang: 'all', section: 'all', cat: 'all', go: 'all' }
  });

  assert.deepEqual(views.loadView('show:mobland'), view);
  assert.equal(views.loadView('movie:the-matrix-1999')?.tab, 'jackett');
  assert.equal(views.loadView('show:unknown'), null);
});

test('ключ названия: slug общий для серий, заголовок — запасной вариант', () => {
  assert.equal(
    views.viewKey({ kind: 'show', slug: 'mobland', title: 'Mobland' }),
    'show:mobland'
  );
  assert.equal(
    views.viewKey({ kind: 'movie', slug: '', title: 'The Matrix', year: '1999' }),
    'movie:the matrix-1999'
  );
});

test('битый JSON и мусор в карте не ломают чтение', () => {
  localStorage.setItem('wna-next:views', '{oops');
  assert.equal(views.loadView('show:mobland'), null);

  localStorage.setItem(
    'wna-next:views',
    JSON.stringify({
      'show:mobland': {
        tab: 'sites',
        filters: { lang: 'en', section: 'Anime', cat: 'Online', go: 'search' }
      },
      'show:old': { tab: 'sites', filters: { lang: 'en', section: 'Anime', cat: 'Online' } },
      'show:bad': { tab: 'settings', filters: {} },
      'show:bad2': 'oops'
    })
  );

  assert.deepEqual(views.loadView('show:mobland'), view);
  // запись без фильтра «куда ведёт» (старая версия) читается как «все»
  assert.equal(views.loadView('show:old')?.filters.go, 'all');
  assert.equal(views.loadView('show:bad'), null);
  assert.equal(views.loadView('show:bad2'), null);
});

test('неизвестная вкладка сохраняется как Jackett, пустые фильтры — как all', () => {
  views.saveView('show:cleanup', {
    tab: 'settings',
    filters: { lang: '', section: '', cat: '', go: '' }
  } as never);

  assert.deepEqual(views.loadView('show:cleanup'), {
    tab: 'jackett',
    filters: { lang: 'all', section: 'all', cat: 'all', go: 'all' }
  });
});

test('карта не растёт бесконечно: давние названия вытесняются', () => {
  for (let i = 0; i < 205; i += 1) {
    views.saveView('show:item-' + i, view);
  }

  assert.equal(views.loadView('show:item-0'), null);
  assert.deepEqual(views.loadView('show:item-204'), view);
});

test('вкладка TorrServer тоже запоминается', () => {
  views.saveView('show:torr', {
    tab: 'torrserver',
    filters: { lang: 'all', section: 'all', cat: 'all', go: 'all' }
  });

  assert.equal(views.loadView('show:torr')?.tab, 'torrserver');

  views.saveView('show:fil', {
    tab: 'files',
    filters: { lang: 'all', section: 'all', cat: 'all', go: 'all' }
  });
  assert.equal(views.loadView('show:fil')?.tab, 'files');
});
