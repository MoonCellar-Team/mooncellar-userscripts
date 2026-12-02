/**
 * Онлайн-источники из fmhy.net/video.
 *
 * В репозитории лежат только легальные площадки; пиратские каталоги FMHY в git
 * не попадают — их собирает эта функция на этапе сборки и пишет в
 * `src/data/fmhy-sources.json` (файл в .gitignore).
 *
 * Что делается с каждым сайтом:
 *   1. язык — RU или EN, отдельной «категории FMHY» нет. Признаки: `lang`
 *      в разметке главной, кириллица в имени/заголовке, домен `.ru`/`.su`/`рф`;
 *   2. ссылка — сразу на поиск внутри сайта: разбираем форму поиска на главной
 *      (`<form action>` + поле `q/s/search/...`), иначе ищем готовую ссылку
 *      вида `/search?q=…`, иначе WordPress `?s=%s`. Не нашлось ничего — сайт
 *      остаётся ссылкой на главную (поиск уже внутри страницы).
 *
 * Разбор HTML — чистые функции (`parseFmhy`, `searchTemplate`, `guessLang`),
 * их гоняют тесты без сети. Сеть только в `refreshFmhy`.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SourceSection, SourceSite } from '../src/types.ts';

export const FMHY_URL = 'https://fmhy.net/video';
export const FMHY_FILE = fileURLToPath(new URL('../src/data/fmhy-sources.json', import.meta.url));
/** Кэш разведки хостов: язык и шаблон поиска, чтобы не дёргать сеть каждую сборку. */
export const FMHY_META_FILE = fileURLToPath(
  new URL('../src/data/fmhy-meta.json', import.meta.url)
);

const META_TTL = 30 * 24 * 60 * 60 * 1000; // месяц
const FETCH_TIMEOUT = 6000;
const CONCURRENCY = 10;
const PAGE_TIMEOUT = 15000;

export type SiteLang = 'Russian' | 'English';
export type ContentSection = 'General' | 'Anime' | 'Asian Drama' | 'Cartoon';

/** Разобранный пункт FMHY (до разведки хоста). */
export interface FmhySite {
  section: ContentSection;
  cat: string;
  name: string;
  link: string;
  host: string;
}

/** Что узнали про хост: язык и шаблон поиска. */
export interface SiteMeta {
  lang: SiteLang;
  /** ссылка на поиск с «%s» или null, если поиска не нашли */
  template: string | null;
}

interface MetaEntry extends SiteMeta {
  at: number;
}

/** Чем закончилось обновление базы. */
export interface RefreshResult {
  updated: boolean;
  count: number;
  error?: string;
}

/** Ссылки не на сами сайты: чаты, зеркала-заметки, магазины, вики. */
const SKIP_HOSTS = [
  'discord.',
  't.me',
  'telegram.',
  'reddit.',
  'rentry.co',
  'github.com',
  'gitlab.com',
  'patreon.com',
  'youtube.com',
  'youtu.be',
  'wikipedia.org',
  'fmhy.net',
  'google.',
  'twitter.com',
  'x.com',
  'ko-fi.com',
  'buymeacoffee.com',
  'forms.gle',
  'docs.google.com',
  'apps.apple.com',
  'play.google.com',
  'chrome.google.com',
  'addons.mozilla.org',
  'microsoft.com',
  'archive.org'
];

// Live TV / Sports (IPTV, ставки, прямые эфиры) — не источники фильмов и
// сериалов, поэтому в базу скрипта не берём.
// id раздела на странице → категория в базе (Online / DDL / Torrent).
// Раздел в базе — это тип контента (Anime, Asian Drama и т. д.), его
// определяем по имени сайта и домену: у FMHY нет своей разметки по жанрам.
const SECTIONS = [
  ['streaming-sites', 'Online'],
  ['specialty-streaming', 'Online'],
  ['download-sites', 'DDL'],
  ['torrent-sites', 'Torrent']
];

const CAT_BY_ID = new Map(SECTIONS.map(([id, cat]) => [id, cat]));

/** Порядок разделов и категорий такой же, как у остальной базы. */
const SECTION_ORDER = ['General', 'Anime', 'Asian Drama', 'Cartoon'];
const CAT_ORDER = ['Torrent', 'Online', 'DDL', 'Database'];

/**
 * Тип контента по имени и домену. Список слов намеренно короткий и явный:
 * ошибка классификации стоит одной неверной вкладки, а не потери сайта.
 */
const ANIME_WORDS = [
  'anime',
  'anidb',
  'anilist',
  'myanimelist',
  'kitsu',
  'shikimori',
  'nyaa',
  'manga',
  'otaku',
  'animepahe',
  'hianime',
  '9anime',
  'danbooru',
  'sakugabooru',
  'moe',
  'fansub',
  'subs'
];

// Ani.pm, AniChan, AniZone… — почти все сайты с префиксом «ani» анимешные,
// но «animation» относится к мультфильмам
const ANIME_PREFIX = /\bani(?:[a-z0-9]|\.)/;

const DRAMA_WORDS = [
  'drama',
  'dorama',
  'kisskh',
  'kissasian',
  'viki',
  'mydramalist',
  'iqiyi',
  'wetv',
  'tencent'
];

const CARTOON_WORDS = [
  'cartoon',
  'toon',
  'animation',
  'pixar',
  'disney',
  'adult swim',
  'nickelodeon',
  'boomerang'
];

export function classifyContent(name: string, host = ''): ContentSection {
  const haystack = String(name + ' ' + host).toLowerCase();
  const has = (words: string[]): boolean => words.some((word) => haystack.includes(word));

  if (has(ANIME_WORDS)) return 'Anime';
  if (ANIME_PREFIX.test(haystack) && !haystack.includes('animation')) return 'Anime';
  if (has(DRAMA_WORDS)) return 'Asian Drama';
  if (has(CARTOON_WORDS)) return 'Cartoon';
  return 'General';
}

const CYRILLIC = /[\u0400-\u04ff]/;
const RU_TLDS = ['.ru', '.su', '.рф', '.by', '.kz', '.ua', '.uz'];

/**
 * Язык сайта: RU, если разметка объявила русский, в имени/заголовке кириллица
 * или домен в русской зоне. Всё остальное — EN.
 */
export function guessLang(host: string, name: string, html = ''): SiteLang {
  const langAttr = /<html[^>]*\blang=["']([a-z-]+)["']/i.exec(html);
  if (langAttr && /^ru\b/i.test(langAttr[1])) return 'Russian';

  const title = /<title[^>]*>([\s\S]{0,200}?)<\/title>/i.exec(html);
  const haystack = name + ' ' + (title ? title[1] : '');
  if (CYRILLIC.test(haystack)) return 'Russian';

  const lowerHost = String(host || '').toLowerCase();
  if (RU_TLDS.some((tld) => lowerHost.endsWith(tld))) return 'Russian';

  return 'English';
}

const SEARCH_FIELDS = ['q', 's', 'search', 'query', 'keyword', 'keywords', 'text'];

function absoluteUrl(action: string, base: string): string {
  if (!action || /^javascript:|^mailto:|^#/i.test(action)) return '';

  try {
    const url = new URL(action, base).href;
    return /^https?:/i.test(url) ? url : '';
  } catch {
    return '';
  }
}

/** Подставляет «%s» вместо значения параметра, сохраняя остальной query. */
function withPlaceholder(url: URL, field: string): string {
  url.searchParams.set(field, '%s');
  return url.href.replace(/%25s/gi, '%s');
}

/**
 * Шаблон поиска по разметке главной.
 *
 * Сначала форма: `<form action="…">` с GET и текстовым полем из SEARCH_FIELDS.
 * Потом готовая ссылка «/search?q=…» в разметке. Потом признак WordPress
 * (`wp-content`) — там поиск всегда `?s=`.
 * Возвращает ссылку с «%s» или null.
 */
export function searchTemplate(html: string, base: string): string | null {
  const forms = html.match(/<form[\s\S]{0,1500}?<\/form>/gi) || [];

  for (const form of forms) {
    const attrs = /<form([^>]*)>/i.exec(form);
    if (!attrs) continue;

    // POST-поиском поделиться нельзя
    if (/method=["']?post/i.test(attrs[1])) continue;

    const actionMatch = /action=["']([^"']*)["']/i.exec(attrs[1]);
    const action = absoluteUrl(actionMatch ? actionMatch[1] : base, base);
    if (!action) continue;

    const inputs = form.match(/<input[^>]*>/gi) || [];
    for (const input of inputs) {
      if (/type=["']?(?:hidden|submit|button|checkbox|radio|image)/i.test(input)) continue;

      const nameMatch = /name=["']([^"']+)["']/i.exec(input);
      if (!nameMatch) continue;

      const field = nameMatch[1].toLowerCase();
      if (!SEARCH_FIELDS.includes(field)) continue;

      try {
        return withPlaceholder(new URL(action), nameMatch[1]);
      } catch {
        continue;
      }
    }
  }

  // готовая ссылка на поиск: в href, в скриптах, в шаблоне маршрута
  const candidates = html.match(
    /(?:https?:\/\/|\/)[^"'()<>\s]{0,80}(?:search|find|browse)[^"'()<>\s]{0,80}\?[^"'()<>\s]{0,120}/gi
  );

  if (candidates) {
    for (const candidate of candidates) {
      try {
        const url = new URL(candidate, base);
        const field = Array.from(url.searchParams.keys()).find((key) =>
          SEARCH_FIELDS.includes(key.toLowerCase())
        );
        if (field) return withPlaceholder(url, field);
      } catch {
        continue;
      }
    }
  }

  if (/wp-content|wp-includes/i.test(html)) {
    const origin = absoluteUrl('/', base);
    return origin ? origin + '?s=%s' : null;
  }

  return null;
}

const PROBE_TIMEOUT = 5000;

/** Кандидаты для сайтов, у которых поиск не видно в разметке главной. */
const PROBE_PATHS = ['?s=', '/search?q=', '/search?keyword=', '/find?q=', '/search?query='];

/**
 * Отличает страницу поиска от главной: SPA на любой ?s=test отдаёт ту же
 * главную, поэтому требуем, чтобы пробное слово попало в <title> или в
 * заголовок результатов.
 */
function looksLikeSearch(html: string, status: number, probe: string): boolean {
  if (status < 200 || status >= 300) return false;
  if (html.length < 800) return false;

  const title = /<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(html);
  if (!title) return false;

  const haystack = title[1].toLowerCase();
  if (/(404|not found|error)/i.test(haystack)) return false;

  if (haystack.includes(probe)) return true;

  return new RegExp(`${probe}[^<]{0,40}(results|поиск|результат)`, 'i').test(haystack);
}

/**
 * Проверяет кандидатов запросом с пробным словом. Сайты на JS-фреймворках и
 * за Cloudflare иначе остаются без шаблона: там форма поиска рисуется скриптом.
 */
async function discoverSearch(site: FmhySite): Promise<string | null> {
  const origin = absoluteUrl('/', site.link);
  if (!origin) return null;

  for (const path of PROBE_PATHS) {
    const candidate = path.startsWith('?') ? origin + path : origin + path.slice(1);

    try {
      const probe = 'test';
      const response = await fetch(candidate + probe, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; wna-next-builder)' },
        redirect: 'follow',
        signal: AbortSignal.timeout(PROBE_TIMEOUT)
      });

      if (!response.ok) continue;

      const html = await response.text();
      if (looksLikeSearch(html, response.status, probe)) return candidate + '%s';
    } catch {
      // недоступен с этой машины — пробуем следующий шаблон
    }
  }

  return null;
}

const ZERO_WIDTH = /[\u200b-\u200f\u2060\ufeff]/g;

function cleanName(raw: string): string {
  let name = raw
    .replace(ZERO_WIDTH, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

  // в тексте пункта после имени идут теги качеств: «Name - 4K / Dual Audio»
  name = (name.split(' - ')[0] || '').trim();
  // «Name, 2 or AltName» — это зеркала одного сайта, берём основное имя
  name = (name.split(' or ')[0] || '').trim();
  // «Ani.pm, 2, 3, 4» и «7Movies, 2» — зеркала того же сайта
  name = name.replace(/(,\s*\d+)+\s*$/g, '');
  name = name.replace(/\s+/g, ' ').trim().replace(/^[-–—|,]+|[-–—|,]+$/g, '');

  return name;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Разбирает разметку fmhy.net/video в плоский список сайтов. */
export function parseFmhy(html: string): FmhySite[] {
  const source = String(html || '');
  const result: FmhySite[] = [];
  const seenHosts = new Set<string>();
  const seenNames = new Set<string>();

  for (const [id] of SECTIONS) {
    const start = source.indexOf('id="' + id + '"');
    if (start < 0) continue;

    const next = source.indexOf('<h2', start + 10);
    const chunk = source.slice(start, next < 0 ? source.length : next);

    for (const item of chunk.match(/<li[\s\S]*?<\/li>/g) || []) {
      const link = (item.match(/href="(https?:\/\/[^"]+)"/g) || [])
        .map((match) => match.slice(6, -1))
        .find((url) => {
          const host = hostOf(url);
          return host && !SKIP_HOSTS.some((skip) => host.includes(skip));
        });

      if (!link) continue;

      const name = cleanName(item);
      const host = hostOf(link);
      const key = name.toLowerCase();

      if (name.length < 2 || name.length > 60 || !host) continue;
      if (/^back to top$/i.test(name)) continue;
      if (seenHosts.has(host) || seenNames.has(key)) continue;

      seenHosts.add(host);
      seenNames.add(key);
      result.push({
        section: classifyContent(name, host),
        cat: CAT_BY_ID.get(id) || 'Online',
        name,
        link,
        host
      });
    }
  }

  return result;
}

/**
 * Группирует плоский список в две базы по языку. Раздел — тип контента,
 * категория — тип площадки; порядок как у остальной базы.
 */
export function toSources(sites: (FmhySite & { lang: SiteLang })[]): {
  Russian: SourceSection[];
  English: SourceSection[];
} {
  const result: { Russian: SourceSection[]; English: SourceSection[] } = {
    Russian: [],
    English: []
  };

  for (const lang of ['Russian', 'English'] as const) {
    const groups = new Map<string, Map<string, SourceSite[]>>();

    for (const site of sites) {
      if (site.lang !== lang) continue;

      if (!groups.has(site.section)) groups.set(site.section, new Map());
      const cats = groups.get(site.section) as Map<string, SourceSite[]>;
      if (!cats.has(site.cat)) cats.set(site.cat, []);
      (cats.get(site.cat) as SourceSite[]).push({ name: site.name, link: site.link });
    }

    const rank = (order: string[], value: string): number => {
      const index = order.indexOf(value);
      return index < 0 ? 99 : index;
    };

    result[lang] = [...groups.entries()]
      .sort((a, b) => rank(SECTION_ORDER, a[0]) - rank(SECTION_ORDER, b[0]))
      .map(([name, cats]) => ({
        name,
        list: [...cats.entries()]
          .sort((a, b) => rank(CAT_ORDER, a[0]) - rank(CAT_ORDER, b[0]))
          .map(([cat, list]) => ({
            name: cat,
            list: [...list].sort((a, b) => a.name.localeCompare(b.name))
          }))
      }));
  }

  return result;
}

function isFresh(file: string, maxAgeMs = 6 * 60 * 60 * 1000): boolean {
  try {
    return existsSync(file) && Date.now() - statSync(file).mtimeMs < maxAgeMs;
  } catch {
    return false;
  }
}

async function download(url: string, timeout: number): Promise<string> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; wna-next-builder)' },
    signal: AbortSignal.timeout(timeout)
  });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  return response.text();
}

function readMeta(): Record<string, MetaEntry> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(FMHY_META_FILE, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, MetaEntry>) : {};
  } catch {
    return {};
  }
}

/** Язык и шаблон поиска для хоста: из кэша, иначе живой запрос главной. */
async function inspectSite(
  site: FmhySite,
  cache: Record<string, MetaEntry>,
  ignoreCache = false
): Promise<SiteMeta> {
  const cached = cache[site.host];
  if (!ignoreCache && cached && Date.now() - cached.at < META_TTL) {
    return { lang: cached.lang, template: cached.template };
  }

  let html = '';

  try {
    html = await download(site.link, FETCH_TIMEOUT);
  } catch {
    // недоступен с этой машины — язык решаем по домену и имени, поиск проверим
  }

  const detected = html ? searchTemplate(html, site.link) : null;

  const meta: SiteMeta = {
    lang: guessLang(site.host, site.name, html),
    template: detected || (await discoverSearch(site))
  };

  cache[site.host] = { ...meta, at: Date.now() };
  return meta;
}

/**
 * Обновляет src/data/fmhy-sources.json по живому сайту: разбирает каталог,
 * разведывает хосты (язык + шаблон поиска) и раскладывает по RU/EN.
 * Сеть недоступна или файл свежий — оставляем то, что уже собрано.
 */
export async function refreshFmhy({
  log = console.log,
  force = false,
  maxAgeMs
}: {
  log?: (message: string) => void;
  force?: boolean;
  maxAgeMs?: number;
} = {}): Promise<RefreshResult> {
  if (!force && isFresh(FMHY_FILE, maxAgeMs) && existsSync(FMHY_META_FILE)) {
    log('fmhy: свежий список из кэша, сеть не трогаем');
    return { updated: false, count: 0 };
  }

  try {
    const html = await download(FMHY_URL, PAGE_TIMEOUT);
    const sites = parseFmhy(html);

    if (sites.length < 50) throw new Error('слишком мало сайтов: ' + sites.length);

    const cache = readMeta();
    const prepared: (FmhySite & { lang: SiteLang })[] = [];
    let done = 0;

    for (let index = 0; index < sites.length; index += CONCURRENCY) {
      const chunk = sites.slice(index, index + CONCURRENCY);
      const metas = await Promise.all(chunk.map((site) => inspectSite(site, cache, force)));

      chunk.forEach((site, position) => {
        const meta = metas[position];
        const link = meta.template || site.link;

        // из разметки FMHY иногда прилетает javascript: — такие пункты не нужны
        if (!/^https?:\/\//i.test(link)) return;

        prepared.push({
          ...site,
          lang: meta.lang,
          // ссылка сразу на поиск; без шаблона — главная сайта
          link
        });
      });

      done += chunk.length;
      log(`fmhy: разведка ${done}/${sites.length}`);
    }

    writeFileSync(FMHY_META_FILE, JSON.stringify(cache, null, 2) + '\n', 'utf8');
    writeFileSync(FMHY_FILE, JSON.stringify(toSources(prepared), null, 2) + '\n', 'utf8');

    const withSearch = prepared.filter((site) => site.link.includes('%s')).length;
    const ru = prepared.filter((site) => site.lang === 'Russian').length;
    log(
      `fmhy: обновлено ${prepared.length} (поиск: ${withSearch}, RU: ${ru}, EN: ${prepared.length - ru})`
    );

    return { updated: true, count: prepared.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (existsSync(FMHY_FILE)) {
      log(`fmhy: не обновили (${message}), остаётся прежний список`);
      return { updated: false, count: 0, error: message };
    }

    // файла нет (свежий клон): пишем пустую базу, чтобы сборка не падала
    writeFileSync(FMHY_FILE, JSON.stringify({ Russian: [], English: [] }, null, 2) + '\n', 'utf8');
    log(`fmhy: не обновили (${message}), каталог пуст до следующей сборки`);

    return { updated: false, count: 0, error: message };
  }
}
