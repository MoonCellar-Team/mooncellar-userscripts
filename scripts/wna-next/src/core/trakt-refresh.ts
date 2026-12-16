/**
 * Обновление статуса «просмотрено» на странице Trakt после скробблинга.
 *
 * У веб-клиентов Trakt нет WebSocket-канала для личной истории просмотров
 * (единственный сокет на og.trakt.tv — счётчик «сейчас смотрят» на главной
 * для VIP), поэтому обновление делается двумя способами:
 *
 * - og.trakt.tv (`trakt-og`): слушает `visibilitychange` и при видимой вкладке
 *   вызывает `overlay.recheck()` (`/sync/last_activities`, не чаще раза в 60 с).
 *   Сразу после скроббла шлём `visibilitychange`, чтобы иконки обновились
 *   на месте без перезагрузки, а при закрытии окна (когда нет других активных
 *   плееров) перезагружаем страницу — это обновляет и серверные блоки вроде
 *   Up Next / Recently Watched, и случаи внутри 60-секундного троттлинга.
 * - app.trakt.tv (`trakt-web`): хранит просмотренное в IndexedDB `trakt-query`
 *   (хранилище `query-cache`, TTL 12 ч, `refetchOnWindowFocus: false`) и
 *   добавляет `?marker=` из `localStorage` (`trakt-marker:invalidate:…`).
 *   Перед перезагрузкой обновляем маркеры и вычищаем из `query-cache` ключи
 *   просмотров, иначе даже перезагрузка покажет старый кэш из IndexedDB.
 */

export type WatchedKind = 'movie' | 'show';

const MARKER_PREFIX = 'trakt-marker:';
const QUERY_DB = 'trakt-query';
const QUERY_STORE = 'query-cache';

/** Ключи маркеров `trakt-web`, которые сбрасывают CDN-кэш GET-запросов. */
export function markerKeysFor(kinds: Iterable<WatchedKind>): string[] {
  const keys = new Set<string>([`${MARKER_PREFIX}invalidate:check_in`]);
  for (const kind of kinds) {
    if (kind === 'movie') {
      keys.add(`${MARKER_PREFIX}invalidate:mark_as_watched:movie`);
    } else {
      keys.add(`${MARKER_PREFIX}invalidate:mark_as_watched:episode`);
      keys.add(`${MARKER_PREFIX}invalidate:mark_as_watched:show`);
    }
  }
  return Array.from(keys);
}

/** Ключ из IndexedDB `trakt-query`, относящийся к просмотренному или check-in. */
export function shouldEvictQueryKey(key: unknown): boolean {
  if (typeof key !== 'string') return false;
  return (
    key.includes('invalidate:mark_as_watched:') ||
    key.includes('invalidate:check_in') ||
    key.includes('currentUserWatched')
  );
}

function hasAppMarkers(storage: Pick<Storage, 'length' | 'key'>): boolean {
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(MARKER_PREFIX)) return true;
    }
  } catch {
    /* storage недоступен */
  }
  return false;
}

/**
 * Обновляет `trakt-marker:*` на `app.trakt.tv`, чтобы запросы после перезагрузки
 * не попали в старый CDN-ответ. На `og.trakt.tv` localStorage не засоряем.
 */
export function bumpTraktMarkers(
  kinds: Iterable<WatchedKind>,
  storage: Pick<Storage, 'length' | 'key' | 'setItem'> | null =
    typeof localStorage !== 'undefined' ? localStorage : null,
  hostname = typeof location !== 'undefined' ? location.hostname : '',
  now: () => number = Date.now
): void {
  if (!storage) return;
  if (hostname !== 'app.trakt.tv' && !hasAppMarkers(storage)) return;

  const stamp = String(now());
  for (const key of markerKeysFor(kinds)) {
    try {
      storage.setItem(key, stamp);
    } catch {
      /* переполнение или приватный режим */
    }
  }
}

/**
 * Удаляет из IndexedDB `trakt-query` (`query-cache`) только кэш просмотренного
 * и check-in. Если базы нет (`oldVersion === 0`), транзакция обновления
 * прерывается, чтобы не создавать пустую БД на `og.trakt.tv` и в тестах.
 */
export function evictTraktQueryCache(
  idb: IDBFactory | null = typeof indexedDB !== 'undefined' ? indexedDB : null,
  timeoutMs = 1000
): Promise<boolean> {
  if (!idb) return Promise.resolve(false);

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (value: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };

    const timer = globalThis.setTimeout(() => done(false), timeoutMs);

    try {
      const openReq = idb.open(QUERY_DB);

      openReq.onupgradeneeded = (event) => {
        if (event.oldVersion === 0) {
          try {
            openReq.transaction?.abort();
          } catch {
            /* уже прервана */
          }
        }
      };

      openReq.onerror = () => done(false);

      openReq.onsuccess = () => {
        const db = openReq.result;
        if (!db.objectStoreNames.contains(QUERY_STORE)) {
          db.close();
          done(false);
          return;
        }

        try {
          const tx = db.transaction(QUERY_STORE, 'readwrite');
          const store = tx.objectStore(QUERY_STORE);
          const keysReq = store.getAllKeys();
          let evicted = false;

          keysReq.onsuccess = () => {
            const keys = keysReq.result;
            for (let i = 0; i < keys.length; i++) {
              if (shouldEvictQueryKey(keys[i])) {
                store.delete(keys[i]);
                evicted = true;
              }
            }
          };

          tx.oncomplete = () => {
            db.close();
            done(evicted);
          };
          tx.onerror = () => {
            db.close();
            done(false);
          };
          tx.onabort = () => {
            db.close();
            done(false);
          };
        } catch {
          db.close();
          done(false);
        }
      };
    } catch {
      done(false);
    }
  });
}

/**
 * Подталкивает `og.trakt.tv` перепроверить `/sync/last_activities` без
 * перезагрузки страницы (работает, если прошло >= 60 с с прошлой проверки).
 */
export function notifyVisibilityRecheck(
  doc: Pick<Document, 'visibilityState' | 'dispatchEvent'> | null =
    typeof document !== 'undefined' ? document : null
): boolean {
  if (!doc || doc.visibilityState !== 'visible') return false;
  try {
    doc.dispatchEvent(new Event('visibilitychange'));
    return true;
  } catch {
    return false;
  }
}

export interface WatchedRefresherDeps {
  bumpMarkers?: (kinds: Iterable<WatchedKind>) => void;
  evictCache?: () => Promise<boolean>;
  notifyVisibility?: () => boolean;
  reload?: () => void;
}

export interface WatchedRefresher {
  markWatched: (kind: WatchedKind) => void;
  hasPending: () => boolean;
  flush: (options: { canReload: boolean }) => Promise<boolean>;
}

/**
 * Координатор обновления страницы после того, как Trakt принял скроббл:
 * - сразу делает неразрушающую инвалидацию (маркеры, кэш IDB, `visibilitychange`);
 * - саму перезагрузку выполняет только когда окно закрыто и не осталось других
 *   активных плееров в этой вкладке, чтобы не оборвать параллельные сеансы.
 */
export function createWatchedRefresher(deps: WatchedRefresherDeps = {}): WatchedRefresher {
  const bumpMarkers = deps.bumpMarkers ?? ((kinds) => bumpTraktMarkers(kinds));
  const evictCache = deps.evictCache ?? (() => evictTraktQueryCache());
  const notifyVisibility = deps.notifyVisibility ?? (() => notifyVisibilityRecheck());
  const reload =
    deps.reload ??
    (() => {
      if (typeof location !== 'undefined' && typeof location.reload === 'function') {
        location.reload();
      }
    });

  const pending = new Set<WatchedKind>();
  let flushing = false;

  return {
    markWatched(kind: WatchedKind): void {
      pending.add(kind);
      bumpMarkers([kind]);
      void evictCache();
      notifyVisibility();
    },

    hasPending(): boolean {
      return pending.size > 0;
    },

    async flush(options: { canReload: boolean }): Promise<boolean> {
      if (!options.canReload || pending.size === 0 || flushing) return false;
      flushing = true;
      const kinds = Array.from(pending);
      pending.clear();
      try {
        bumpMarkers(kinds);
        await evictCache();
        reload();
        return true;
      } finally {
        flushing = false;
      }
    }
  };
}
