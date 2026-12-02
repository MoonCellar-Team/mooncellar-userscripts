/**
 * Можно ли встроить сайт в iframe.
 *
 * Браузер запрещает встраивание, если ответ содержит `X-Frame-Options` или
 * `Content-Security-Policy: frame-ancestors`, но заголовки со страницы не
 * прочитать. `GM_xmlhttpRequest` читает их, поэтому мы заранее узнаём ответ и
 * не показываем пустую рамку повторно: сайт помечается, следующий клик
 * открывает его сразу в новой вкладке.
 *
 * Проверка кэшируется: заголовки меняются редко, а запрос не бесплатный.
 */
import { httpGet } from './jackett.ts';

const CACHE_KEY = 'wna-next:embed';
const TTL = 6 * 60 * 60 * 1000; // 6 часов
const TIMEOUT = 8000;

interface EmbedEntry {
  blocked: boolean;
  at: number;
}

type EmbedCache = Record<string, EmbedEntry>;

const readCache = (): EmbedCache => {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as EmbedCache) : {};
  } catch {
    return {};
  }
};

const writeCache = (cache: EmbedCache): void => {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // приватный режим или переполнение — не критично
  }
};

export function resetEmbedCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // ignore
  }
}

/** Кэшированный вердикт: 'blocked' | 'allowed' | undefined. */
export function cachedEmbed(url: string): 'blocked' | 'allowed' | undefined {
  const entry = readCache()[url];
  if (!entry || typeof entry.at !== 'number' || Date.now() - entry.at > TTL) return undefined;
  return entry.blocked ? 'blocked' : 'allowed';
}

const headerValue = (headers: string, name: string): string => {
  const match = String(headers || '').match(new RegExp('^' + name + ':\\s*(.+)$', 'im'));
  return match ? match[1].trim() : '';
};

/**
 * Сайт запрещает рамку?
 *
 * `X-Frame-Options`: `DENY` и `SAMEORIGIN` запрещают чужой origin;
 * `ALLOW-FROM` устарел, но если он указывает на trakt — рамка разрешена.
 * CSP `frame-ancestors` запрещает всё, кроме перечисленных (и `*`).
 */
export function blocksEmbedding(
  headers: string | null | undefined,
  pageOrigin: string = location.origin
): boolean {
  const xfo = headerValue(headers || '', 'x-frame-options').toLowerCase();
  const csp = headerValue(headers || '', 'content-security-policy');

  if (xfo) {
    if (xfo === 'deny' || xfo.startsWith('deny')) return true;
    if (xfo.includes('sameorigin')) return true;
    const allowFrom = xfo.match(/allow-from\s+(\S+)/);
    if (allowFrom && !pageOrigin.startsWith(allowFrom[1].replace(/\/$/, ''))) return true;
  }

  if (csp) {
    const ancestors = csp.match(/frame-ancestors\s+([^;]+)/i);
    if (ancestors) {
      const list = ancestors[1].trim().toLowerCase();
      const allowed =
        list.includes('*') ||
        list.split(/\s+/).some((item) => item && pageOrigin.startsWith(item.replace(/\/$/, '')));
      if (!allowed) return true;
    }
  }

  return false;
}

/**
 * Спросить у сервера, пустит ли он себя в рамку.
 * Галочка вызывается один раз на URL: `true` — сайт блокирует встраивание.
 */
export function probeEmbed(url: string, done: (blocked: boolean) => void): void {
  const cached = cachedEmbed(url);
  if (cached) {
    done(cached === 'blocked');
    return;
  }

  httpGet(
    url,
    (error, _body, _status, headers) => {
      if (error) return; // нет сети — не наказываем сайт, просто не знаем
      if (typeof headers !== 'string') return;

      const blocked = blocksEmbedding(headers);
      const cache = readCache();
      cache[url] = { blocked, at: Date.now() };
      writeCache(cache);
      done(blocked);
    },
    { timeout: TIMEOUT, responseType: 'text' }
  );
}
