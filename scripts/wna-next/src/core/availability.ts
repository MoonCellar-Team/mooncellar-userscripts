/**
 * Доступность сайтов из базы: отвечает ли хост.
 *
 * Проверка идёт запросом к самому сайту (страница поиска не нужна — годится
 * любой ответ): через GM_xmlhttpRequest CORS обходится, поэтому 200 и 403
 * одинаково означают «хост живой», а таймаут или ошибка сети — «не отвечает».
 *
 * Результаты кэшируются в localStorage на 30 минут, запросы идут очередью
 * по четыре штуки, чтобы не забить соединение и не выглядеть флудом.
 */
const CACHE_KEY = 'wna-next:siteStatus';
export const STATUS_TTL = 30 * 60 * 1000;
const TIMEOUT = 6000;
const CONCURRENCY = 4;

interface StatusEntry {
  ok: boolean;
  at: number;
}

type StatusCache = Record<string, StatusEntry>;
export type SiteState = 'ok' | 'down';
export type StatusCallback = (url: string, state: SiteState) => void;

let cache: StatusCache = load();
const pending = new Map<string, StatusCallback[]>();
const queue: string[] = [];
let active = 0;

function load(): StatusCache {
  try {
    if (typeof localStorage === 'undefined') return {};

    const raw = localStorage.getItem(CACHE_KEY);
    const data: unknown = raw ? JSON.parse(raw) : {};
    return data && typeof data === 'object' ? (data as StatusCache) : {};
  } catch {
    return {};
  }
}

function save(): void {
  try {
    if (typeof localStorage === 'undefined') return;

    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* storage запрещён — кэш проживёт до перезагрузки */
  }
}

/** 'ok' | 'down' | null — если записи нет или она просрочена. */
export function cachedStatus(url: string): SiteState | null {
  const item = cache[url];
  if (!item || typeof item.at !== 'number') return null;
  if (Date.now() - item.at > STATUS_TTL) return null;

  return item.ok ? 'ok' : 'down';
}

export function rememberStatus(url: string, ok: boolean): void {
  if (!url) return;

  cache[url] = { ok: !!ok, at: Date.now() };
  save();
}

export function resetAvailability(): void {
  cache = {};
  pending.clear();
  queue.length = 0;
  save();
}

function request(url: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        timeout: TIMEOUT,
        headers: { Accept: 'text/html,*/*' },
        onload: (response) => {
          // 3xx/4xx — тоже ответ хоста; не ответ — ошибка сети
          if (response && response.status) resolve();
          else reject(new Error('empty'));
        },
        onerror: () => reject(new Error('network')),
        ontimeout: () => reject(new Error('timeout'))
      });
      return;
    }

    const controller =
      typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(TIMEOUT)
        : undefined;

    fetch(url, { method: 'GET', mode: 'no-cors', signal: controller }).then(
      () => resolve(),
      reject
    );
  });
}

function settle(url: string, state: SiteState): void {
  rememberStatus(url, state === 'ok');

  const waiters = pending.get(url) || [];
  pending.delete(url);
  for (const callback of waiters) callback(url, state);
}

function pump(): void {
  while (active < CONCURRENCY && queue.length) {
    const url = queue.shift() as string;
    active += 1;

    request(url)
      .then(() => settle(url, 'ok'))
      .catch(() => settle(url, 'down'))
      .then(() => {
        active -= 1;
        pump();
      });
  }
}

/**
 * Отдаёт состояние точки: сразу из кэша или после проверки.
 * Повторный вызов на тот же адрес встаёт в ожидание общей проверки.
 */
export function probeSite(url: string, onResult: StatusCallback): void {
  if (!url) return;

  const hit = cachedStatus(url);
  if (hit) {
    onResult(url, hit);
    return;
  }

  const waiters = pending.get(url);
  if (waiters) {
    waiters.push(onResult);
    return;
  }

  pending.set(url, [onResult]);
  queue.push(url);
  pump();
}

/** Сколько адресов ещё в очереди/в работе — для тестов и отладки. */
export function pendingCount(): number {
  return pending.size;
}
