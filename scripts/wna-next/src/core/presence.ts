/**
 * Наличие тайтла в поиске сайта: «знать заранее», не открывая вкладку.
 *
 * Спрашиваем ту же страницу поиска, что открылась бы по клику, и читаем
 * ответ. Проверка честная ровно настолько, насколько сайт отдаёт результаты
 * в HTML: SPA-клон с пустой оболочкой и Cloudflare возвращают unknown/blocked,
 * а не «нет». Поэтому у вердикта четыре состояния, и UI обязан показывать
 * их различие, а не сводить к «есть/нет».
 *
 *   found   — в разметке есть ссылки на тайтл (страница результата);
 *   empty   — сайт сам написал, что ничего не нашёл;
 *   blocked — Cloudflare/капча/403/429 — запрещено, а не «нет»;
 *   unknown — ответа не хватает (SPA, таймаут, нестандартная разметка).
 *
 * Результаты кэшируются в localStorage на 30 минут, запросы идут очередью
 * по три: база — сотни сайтов, и заливать её разом нельзя.
 */
import type { Site } from '../types.ts';
import { siteOrigin, siteUrl } from './sites.ts';

export type Presence = 'found' | 'empty' | 'blocked' | 'unknown';

export const PRESENCE_TTL = 30 * 60 * 1000;
const CACHE_KEY = 'wna-next:presence';
const TIMEOUT = 6000;
const CONCURRENCY = 3;
const LIMIT = 400;

/** Стены Cloudflare/DDoS-Guard: страница есть, но результата в ней нет. */
const BLOCKED =
  /just a moment|cf-challenge|challenge-platform|ddos-guard|attention required|checking your browser|verify you are human/i;

/** Сайт сам сообщает, что выдача пуста. */
const EMPTY =
  /nothing found|no results|no matches|no titles|no movies|no series|nothing here|0 results|ничего не найдено|ничего не нашлось|ничего нет|результатов не найдено|по вашему запросу/i;

/** Ссылка похожа на страницу тайтла, а не на навигацию. */
const RESULT_PATH =
  /\/(watch|movie|movies|film|films|series|tv|anime|title|titles|video|videos|show|shows|episode|detail)\//i;

/** Шаблонная ссылка на поиск — не результат, даже если в ней есть название. */
const SEARCH_PARAM = /[?&](q|s|query|keyword|search|text)=/i;

/** Название → slug: «The Matrix» → «the-matrix», «Ёлки» → «елки». */
export function titleSlug(title: string): string {
  return String(title || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-z0-9а-я]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Вердикт по телу ответа. Скрипты и стили вырезаются: строка
 * «No results found» в JSX-бандле SPA — это шаблон, а не пустая выдача.
 */
export function classifyPresence(html: string, title: string, status = 200): Presence {
  const body = String(html || '');

  if (status === 403 || status === 429 || status === 451 || status === 503) return 'blocked';
  if (status >= 400) return 'unknown';
  if (BLOCKED.test(body.slice(0, 50000))) return 'blocked';

  const clean = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');

  // «найдено» важнее «пусто»: страница с результатами может содержать шаблон
  // пустой выдачи где-нибудь в подвале или в соседнем блоке
  const slug = titleSlug(title);
  let hits = 0;
  let strong = 0;

  if (slug) {
    for (const match of clean.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
      const href = match[1].toLowerCase();
      if (SEARCH_PARAM.test(href)) continue;
      if (!href.includes(slug)) continue;

      hits += 1;
      if (RESULT_PATH.test(href)) strong += 1;
    }
  }

  // одна навигационная ссылка «на этот сериал» на всех страницах — не выдача
  if ((hits >= 2 && strong >= 1) || hits >= 4) return 'found';

  const plain = clean
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');

  if (EMPTY.test(plain)) return 'empty';

  return 'unknown';
}

interface PresenceEntry {
  v: Presence;
  at: number;
}

type PresenceCache = Record<string, PresenceEntry>;

function load(): PresenceCache {
  try {
    if (typeof localStorage === 'undefined') return {};

    const raw = localStorage.getItem(CACHE_KEY);
    const data: unknown = raw ? JSON.parse(raw) : {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};

    const result: PresenceCache = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      const item = value as Partial<PresenceEntry> | null;
      if (!item || typeof item.at !== 'number') continue;
      if (typeof item.v !== 'string') continue;
      result[key] = { v: item.v as Presence, at: item.at };
    }
    return result;
  } catch {
    return {};
  }
}

let cache: PresenceCache = load();

function save(): void {
  try {
    if (typeof localStorage === 'undefined') return;

    const keys = Object.keys(cache);
    for (const old of keys.slice(0, Math.max(0, keys.length - LIMIT))) delete cache[old];

    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* storage запрещён — кэш проживёт до перезагрузки */
  }
}

function cacheKey(site: Site, query: string): string {
  return siteOrigin(site.link) + '|' + String(query || '').trim().toLowerCase();
}

/** Кэш живёт на паре «хост + запрос»: другой тайтл — другая выдача. */
export function cachedPresence(site: Site, query: string): Presence | null {
  const item = cache[cacheKey(site, query)];
  if (!item || typeof item.at !== 'number') return null;
  if (Date.now() - item.at > PRESENCE_TTL) return null;

  return item.v;
}

export function rememberPresence(site: Site, query: string, verdict: Presence): void {
  cache[cacheKey(site, query)] = { v: verdict, at: Date.now() };
  save();
}

export function resetPresence(): void {
  cache = {};
  pending.clear();
  queue.length = 0;
  save();
}

export type PresenceCallback = (site: Site, verdict: Presence) => void;

interface Task {
  key: string;
  site: Site;
  query: string;
  url: string;
  callbacks: PresenceCallback[];
}

const queue: Task[] = [];
const pending = new Map<string, Task>();
let active = 0;

function request(url: string): Promise<{ html: string; status: number }> {
  return new Promise((resolve, reject) => {
    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        timeout: TIMEOUT,
        headers: { Accept: 'text/html,*/*' },
        onload: (response) =>
          resolve({
            html: String(response?.responseText || ''),
            status: Number(response?.status) || 0
          }),
        onerror: () => reject(new Error('network')),
        ontimeout: () => reject(new Error('timeout'))
      });
      return;
    }

    // без GM тело чужого домена не прочитать: fetch упрётся в CORS
    reject(new Error('no-gm'));
  });
}

function settle(task: Task, verdict: Presence): void {
  cache[task.key] = { v: verdict, at: Date.now() };
  save();

  pending.delete(task.key);
  const callbacks = task.callbacks;
  task.callbacks = [];

  // асинхронно: вызов из кэша не должен рвать текущую отрисовку панели
  for (const callback of callbacks) setTimeout(() => callback(task.site, verdict), 0);
}

function pump(): void {
  while (active < CONCURRENCY && queue.length) {
    const task = queue.shift() as Task;
    active += 1;

    request(task.url)
      .then(({ html, status }) => classifyPresence(html, task.query, status))
      .catch((): Presence => 'unknown')
      .then((verdict) => {
        settle(task, verdict);
        active -= 1;
        pump();
      });
  }
}

/**
 * Проверяет сайт и отдаёт вердикт. Повторный вызов на ту же пару
 * «хост + запрос» встаёт в ожидание общей проверки; кэш отвечает сразу.
 */
export function checkPresence(site: Site, query: string, onResult: PresenceCallback): void {
  const key = cacheKey(site, query);
  const hit = cachedPresence(site, query);
  if (hit) {
    setTimeout(() => onResult(site, hit), 0);
    return;
  }

  const waiters = pending.get(key);
  if (waiters) {
    waiters.callbacks.push(onResult);
    return;
  }

  const task: Task = {
    key,
    site,
    query,
    url: siteUrl(site, query),
    callbacks: [onResult]
  };

  pending.set(key, task);
  queue.push(task);
  pump();
}

/** Сколько проверок в очереди/в работе — для тестов и отладки. */
export function pendingPresence(): number {
  return pending.size;
}
