import assert from 'node:assert/strict';
import test from 'node:test';

import {
  bumpTraktMarkers,
  createWatchedRefresher,
  markerKeysFor,
  notifyVisibilityRecheck,
  shouldEvictQueryKey
} from '../src/core/trakt-refresh.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    }
  };
}

test('markerKeysFor: собирает маркеры для фильма и сериала', () => {
  assert.deepEqual(markerKeysFor(['movie']).sort(), [
    'trakt-marker:invalidate:check_in',
    'trakt-marker:invalidate:mark_as_watched:movie'
  ]);
  assert.deepEqual(markerKeysFor(['show']).sort(), [
    'trakt-marker:invalidate:check_in',
    'trakt-marker:invalidate:mark_as_watched:episode',
    'trakt-marker:invalidate:mark_as_watched:show'
  ]);
});

test('shouldEvictQueryKey: трогает только кэш просмотров и check-in', () => {
  assert.equal(
    shouldEvictQueryKey('tanstack-query-["currentUserWatchedShows","h","invalidate:mark_as_watched:show"]'),
    true
  );
  assert.equal(
    shouldEvictQueryKey('tanstack-query-["userWatching","h","invalidate:check_in"]'),
    true
  );
  assert.equal(shouldEvictQueryKey('tanstack-query-["showSummary","h","mobland"]'), false);
  assert.equal(shouldEvictQueryKey(123), false);
});

test('bumpTraktMarkers: пишет маркеры на app.trakt.tv и не засоряет og.trakt.tv', () => {
  const ogStore = memoryStorage();
  bumpTraktMarkers(['show'], ogStore, 'og.trakt.tv', () => 12345);
  assert.equal(ogStore.length, 0);

  const appStore = memoryStorage();
  bumpTraktMarkers(['movie'], appStore, 'app.trakt.tv', () => 99999);
  assert.equal(appStore.getItem('trakt-marker:invalidate:mark_as_watched:movie'), '99999');
  assert.equal(appStore.getItem('trakt-marker:invalidate:check_in'), '99999');
});

test('notifyVisibilityRecheck: шлёт visibilitychange только на видимой вкладке', () => {
  const dispatched: string[] = [];
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    dispatchEvent: (event: Event) => {
      dispatched.push(event.type);
      return true;
    }
  };

  assert.equal(notifyVisibilityRecheck(doc), true);
  assert.deepEqual(dispatched, ['visibilitychange']);

  doc.visibilityState = 'hidden';
  assert.equal(notifyVisibilityRecheck(doc), false);
  assert.deepEqual(dispatched, ['visibilitychange']);
});

test('createWatchedRefresher: не перезагружает при canReload=false, но обновляет после закрытия окна', async () => {
  const bumped: string[][] = [];
  let evicted = 0;
  let notified = 0;
  let reloaded = 0;

  const refresher = createWatchedRefresher({
    bumpMarkers: (kinds) => bumped.push(Array.from(kinds)),
    evictCache: async () => {
      evicted += 1;
      return true;
    },
    notifyVisibility: () => {
      notified += 1;
      return true;
    },
    reload: () => {
      reloaded += 1;
    }
  });

  assert.equal(refresher.hasPending(), false);
  assert.equal(await refresher.flush({ canReload: true }), false);

  refresher.markWatched('show');
  assert.equal(refresher.hasPending(), true);
  assert.equal(notified, 1);
  assert.equal(evicted, 1);
  assert.equal(reloaded, 0);

  // пока другой mpv ещё играет или панель открыта — перезагрузки нет
  assert.equal(await refresher.flush({ canReload: false }), false);
  assert.equal(reloaded, 0);
  assert.equal(refresher.hasPending(), true);

  // окно закрыли и активных сеансов не осталось — кэш сбрасывается и страница обновляется
  assert.equal(await refresher.flush({ canReload: true }), true);
  assert.equal(reloaded, 1);
  assert.equal(refresher.hasPending(), false);
  assert.deepEqual(bumped.at(-1), ['show']);

  // повторный flush ничего не делает
  assert.equal(await refresher.flush({ canReload: true }), false);
  assert.equal(reloaded, 1);
});
