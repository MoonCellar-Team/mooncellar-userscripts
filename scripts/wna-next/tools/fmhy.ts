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
/** Индекс аниме-сайтов: главная — торренты, страница раздела — онлайн. */
export const EVERYTHINGMOE_URL = 'https://everythingmoe.com/';
export const EVERYTHINGMOE_ANIME_URL = 'https://everythingmoe.com/section/anime';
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

/** Ссылки не на сами сайты: чаты, зеркала-заметки, магазины, вики, userscript'ы. */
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
  'greasyfork.org',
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

/**
 * Хосты, до которых сборка не может достучаться: Cloudflare отдаёт 403 уже
 * на главную, поэтому ни формы, ни пробы не видно. Шаблон проверен вручную
 * и хранится здесь только как адрес выдачи — без названий и ссылок на файлы.
 */
const SEARCH_OVERRIDES: Record<string, string> = {
  '1337x.to': 'https://1337x.to/search/%s/1/',
  // Cloudflare не пускает на выдачу, но путь нашли: /browse/?q=<запрос>
  'ext.to': 'https://ext.to/browse/?q=%s'
};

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
 * Если имя поля незнакомое (`q1` у EZTV), но форма называется search/find и
 * текстовое поле в ней одно — берём его. Потом готовая ссылка «/search?q=…»
 * в разметке. Потом признак WordPress (`wp-content`) — там поиск всегда `?s=`.
 * Возвращает ссылку с «%s» или null.
 */
export function searchTemplate(html: string, base: string): string | null {
  // 1500 не хватало формам с длинными <select> (Nyaa — 3 КБ), и поиск терялся.
  // Предел нужен только чтобы незакрытый <form> не захватил полстраницы.
  const forms = html.match(/<form[\s\S]{0,8000}?<\/form>/gi) || [];

  for (const form of forms) {
    const attrs = /<form([^>]*)>/i.exec(form);
    if (!attrs) continue;

    // POST-поиском поделиться нельзя
    if (/method=["']?post/i.test(attrs[1])) continue;

    const actionMatch = /action=["']([^"']*)["']/i.exec(attrs[1]);
    const action = absoluteUrl(actionMatch ? actionMatch[1] : base, base);
    if (!action) continue;

    let fallback: string | null = null;
    let textFields = 0;

    const inputs = form.match(/<input[^>]*>/gi) || [];
    for (const input of inputs) {
      if (/type=["']?(?:hidden|submit|button|checkbox|radio|image)/i.test(input)) continue;

      const nameMatch = /name=["']([^"']+)["']/i.exec(input);
      if (!nameMatch) continue;

      const field = nameMatch[1].toLowerCase();
      if (SEARCH_FIELDS.includes(field)) {
        try {
          return withPlaceholder(new URL(action), nameMatch[1]);
        } catch {
          continue;
        }
      }

      const typeMatch = /type=["']?([a-z]+)/i.exec(input);
      if (typeMatch && !/^(?:text|search|txt)$/i.test(typeMatch[1])) continue;

      textFields += 1;
      if (textFields === 1) fallback = nameMatch[1];
    }

    // action/name/id формы говорят, что это поиск, а поле всего одно:
    // незнакомое имя вроде q1 всё равно даёт рабочую ссылку на выдачу
    if (fallback && textFields === 1 && /(?:search|find|browse)/i.test(attrs[1] + ' ' + action)) {
      try {
        return withPlaceholder(new URL(action), fallback);
      } catch {
        // форма без пригодного action — идём дальше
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
const PROBE_PATHS = [
  '?s=',
  '/search?q=',
  '/search?keyword=',
  '/find?q=',
  '/search?query=',
  // поиск путём: /search/<запрос>, как у EZTV
  '/search/',
  // путь с сегментом all: /search/all/<запрос>, как у LimeTorrents
  '/search/all/',
  '/find/'
];

/** Заголовок страницы упоминает запрос — значит, выдача собрана по нему. */
function titleMentionsProbe(html: string, probe: string): boolean {
  const title = /<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(html);
  if (!title) return false;

  const haystack = title[1].toLowerCase();
  if (haystack.includes(probe)) return true;

  return new RegExp(`${probe}[^<]{0,40}(results|поиск|результат)`, 'i').test(haystack);
}

/**
 * Отличает страницу поиска от главной: SPA на любой ?s=test отдаёт ту же
 * главную, поэтому требуем, чтобы пробное слово попало в <title> или в
 * заголовок результатов. Бывает, что заголовок у выдачи общий — «Search -
 * nekoBT»: тогда поиском считается страница, которая заметно отличается от
 * главной и по заголовку, и по содержимому.
 */
export function looksLikeSearch(html: string, status: number, probe: string, home = ''): boolean {
  if (status < 200 || status >= 300) return false;
  if (html.length < 800) return false;

  const title = /<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(html);
  if (!title) return false;

  const haystack = title[1].toLowerCase();
  if (/(404|not found|error)/i.test(haystack)) return false;

  if (titleMentionsProbe(html, probe)) return true;

  const homeTitle = home ? (/<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(home) || [])[1] : '';
  if (!homeTitle || homeTitle.trim().toLowerCase() === haystack) return false;

  return Math.abs(html.length - home.length) > home.length * 0.05;
}

/**
 * Проверяет, что запрос в адресе действительно меняет выдачу: подставляет
 * другое слово и смотрит, изменилась ли страница (`?q=` у nekoBT игнорируется,
 * а `?query=` работает). Нужен для выдачи с общим заголовком, которую отличают
 * от главной только по содержимому.
 */
async function queryChangesPage(candidate: string, first: string): Promise<boolean> {
  const other = 'zzzz';

  try {
    const response = await fetch(candidate + other, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; wna-next-builder)' },
      redirect: 'follow',
      signal: AbortSignal.timeout(PROBE_TIMEOUT)
    });

    if (!response.ok) return false;

    const html = await response.text();
    return html.includes(other) || Math.abs(html.length - first.length) > first.length * 0.05;
  } catch {
    return false;
  }
}

/**
 * Проверяет кандидатов запросом с пробным словом. Сайты на JS-фреймворках и
 * за Cloudflare иначе остаются без шаблона: там форма поиска рисуется скриптом.
 */
async function discoverSearch(site: FmhySite, home = ''): Promise<string | null> {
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
      if (!looksLikeSearch(html, response.status, probe, home)) continue;

      // приём по сходству с главной ненадёжен: подтверждаем вторым запросом
      if (!titleMentionsProbe(html, probe) && !(await queryChangesPage(candidate, html))) continue;

      return candidate + '%s';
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

/**
 * Описание пункта — текст после имени. Нужен, чтобы отличить сайт от
 * приложения: «Hayase - Torrent Streaming App» в каталоге сайтов не нужен,
 * его нельзя открыть как площадку и искать в нём раздачи.
 */
function descriptionOf(item: string): string {
  const text = item
    .replace(ZERO_WIDTH, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

  return text.split(' - ')[1] || '';
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Ссылка самого сайта: в FMHY имя пункта — это текст его ссылки
 * («<strong><a href>Name</a></strong> - описание»), а зеркала идут следом.
 * Пункты-подборки инструментов (например «Nyaa Tools») имени-ссылки не имеют:
 * их ссылки ведут на GitHub или на чужие страницы, и сайтом такой пункт не
 * является — иначе он попадёт в базу с чужой ссылкой.
 */
function siteLink(item: string, name: string): string | null {
  const lower = name.toLowerCase();
  const anchors = [...item.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((match) => ({
    url: match[1],
    text: cleanName(match[2]).toLowerCase()
  }));

  // У сайта имя — ссылка (пусть и на служебный хост вроде YouTube); у подборки
  // инструментов («Nyaa Tools») имени-ссылки нет вовсе, и брать первую
  // попавшуюся ссылку из описания нельзя — это будет чужой сайт.
  if (!anchors.some((anchor) => anchor.text.length >= 2 && lower.startsWith(anchor.text))) return null;

  // Дальше — прежнее правило: первая ссылка не на служебный хост.
  const link = anchors.find((anchor) => {
    const host = hostOf(anchor.url);
    return host && !SKIP_HOSTS.some((skip) => host.includes(skip));
  });

  return link ? link.url : null;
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
      const name = cleanName(item);
      if (name.length < 2 || name.length > 60) continue;

      // приложение, клиент или плагин — не площадка, искать в нём нечего
      if (/\bapp(lication)?\b|\bclient\b/i.test(descriptionOf(item))) continue;

      const link = siteLink(item, name);
      if (!link) continue;

      const host = hostOf(link);
      const key = name.toLowerCase();

      if (!host) continue;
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
 * Разбирает аниме-торренты из индекса everythingmoe.com: каждая площадка —
 * `<div class="section-item" data-filter="Anime, Torrent, …">` со ссылкой в
 * `data-link`. Берём пункты, у которых в фильтре есть и Anime, и Torrent;
 * остальные разделы (стриминг, манга) не нужны.
 */
interface MoeItem {
  name: string;
  link: string;
  host: string;
  filter: string;
  licensed: boolean;
}

/** Общий разбор пунктов everythingmoe: имя, ссылка и теги фильтра. */
function readMoeItems(html: string): MoeItem[] {
  const source = String(html || '');
  const result: MoeItem[] = [];

  for (const match of source.matchAll(/<div\b[^>]*class="(section-item[^"]*)"[^>]*>/g)) {
    const tag = match[0];
    const start = (match.index ?? 0) + tag.length;
    const body = source.slice(start, start + 2000);
    const anchor = /<a\b[^>]*data-link="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(body);
    if (!anchor) continue;

    const name = cleanName(anchor[2]);
    const link = anchor[1].trim();
    const host = hostOf(link);
    if (name.length < 2 || name.length > 60 || !host) continue;

    result.push({
      name,
      link,
      host,
      filter: /data-filter="([^"]*)"/.exec(tag)?.[1] || '',
      licensed: /section-licensed/.test(match[1])
    });
  }

  return result;
}

/** Отбрасывает дубли по хосту и имени и раскладывает по разделу/категории. */
function toMoeSites(
  items: MoeItem[],
  section: ContentSection,
  cat: string,
  skipLicensed = false
): FmhySite[] {
  const result: FmhySite[] = [];
  const seenHosts = new Set<string>();
  const seenNames = new Set<string>();

  for (const item of items) {
    if (skipLicensed && item.licensed) continue;

    const key = item.name.toLowerCase();
    if (seenHosts.has(item.host) || seenNames.has(key)) continue;

    seenHosts.add(item.host);
    seenNames.add(key);
    result.push({ section, cat, name: item.name, link: item.link, host: item.host });
  }

  return result;
}

/**
 * Разбирает аниме-торренты из индекса everythingmoe.com: каждая площадка —
 * `<div class="section-item" data-filter="Anime, Torrent, …">` со ссылкой в
 * `data-link`. Берём пункты, у которых в фильтре есть и Anime, и Torrent;
 * остальные разделы (стриминг, манга) не нужны.
 */
export function parseEverythingMoe(html: string): FmhySite[] {
  const items = readMoeItems(html).filter((item) => {
    const tags = item.filter.split(',').map((value) => value.trim().toLowerCase());
    return tags.includes('anime') && tags.includes('torrent');
  });

  return toMoeSites(items, 'Anime', 'Torrent');
}

/**
 * Разбирает аниме-онлайн сайты со страницы `/section/anime`: там весь список,
 * а не только верхушка с главной. Лицензионные площадки (Crunchyroll, Netflix,
 * YouTube) пропускаются: они живут в отдельном списке легальных источников.
 */
export function parseEverythingMoeAnime(html: string): FmhySite[] {
  return toMoeSites(readMoeItems(html), 'Anime', 'Online', true);
}

/**
 * Добавляет пункты второго каталога к FMHY. Дубликатом считаются совпадение
 * хоста ссылки (тот же сайт с другим адресом страницы) и совпадение имени:
 * у everythingmoe SeaDex ведёт на releases.moe, а в FMHY — на seadex.moe.
 */
export function mergeEverythingMoe(base: FmhySite[], extra: FmhySite[]): FmhySite[] {
  const hosts = new Set(base.map((site) => site.host));
  const names = new Set(base.map((site) => site.name.toLowerCase()));
  const result = [...base];

  for (const site of extra) {
    const key = site.name.toLowerCase();

    if (hosts.has(site.host)) {
      // Каталоги расходятся в категории: FMHY держит AniTosho в «Anime
      // Downloading», а everythingmoe тегирует его Anime+Torrent. Торрент-
      // метка второго каталога сильнее: сайт переносится в Torrent, имя и
      // ссылка остаются из FMHY.
      if (site.cat === 'Torrent') {
        const index = result.findIndex((item) => item.host === site.host && item.cat !== 'Torrent');
        if (index >= 0) result[index] = { ...result[index], cat: 'Torrent' };
      }
      continue;
    }

    if (names.has(key)) continue;

    hosts.add(site.host);
    names.add(key);
    result.push(site);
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
  const override = SEARCH_OVERRIDES[site.host] || null;
  const cached = cache[site.host];
  if (!ignoreCache && cached && Date.now() - cached.at < META_TTL) {
    return { lang: cached.lang, template: override || cached.template };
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
    // оверрайд сильнее разметки: у таких хостов её всё равно не получить
    template: override || detected || (await discoverSearch(site, html))
  };

  cache[site.host] = { ...meta, at: Date.now() };
  return meta;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Подтягивает аниме с everythingmoe.com: торренты с главной и онлайн-сайты со
 * страницы раздела. Источник необязательный: каждая страница обёрнута в свой
 * try/catch, без сети просто остаётся каталог FMHY.
 */
async function loadEverythingMoe(log: (message: string) => void): Promise<FmhySite[]> {
  const [torrents, online] = await Promise.all([
    (async () => {
      try {
        const page = await download(EVERYTHINGMOE_URL, PAGE_TIMEOUT);
        const sites = parseEverythingMoe(page);
        log(`everythingmoe: аниме-торрентов ${sites.length}`);
        return sites;
      } catch (error) {
        log(`everythingmoe: торренты не разобрали (${messageOf(error)}), остаётся FMHY`);
        return [];
      }
    })(),
    (async () => {
      try {
        const page = await download(EVERYTHINGMOE_ANIME_URL, PAGE_TIMEOUT);
        const sites = parseEverythingMoeAnime(page);
        log(`everythingmoe: аниме-онлайн ${sites.length}`);
        return sites;
      } catch (error) {
        log(`everythingmoe: аниме-онлайн не разобрали (${messageOf(error)}), остаётся FMHY`);
        return [];
      }
    })()
  ]);

  return mergeEverythingMoe(online, torrents);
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
    const base = parseFmhy(html);

    if (base.length < 50) throw new Error('слишком мало сайтов: ' + base.length);

    const sites = mergeEverythingMoe(base, await loadEverythingMoe(log));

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
