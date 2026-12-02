/**
 * Онлайн-источники из fmhy.net/video.
 *
 * В базе сайты хранят шаблон поиска с «%s», а FMHY даёт только домашние
 * страницы — поэтому такие записи открываются как есть (поиск уже внутри
 * сайта). Парсим три раздела: стриминг, нишевые стриминги и Live TV/Sports.
 *
 * Разбор вынесен в `parseFmhy(html)` без сети — тест гоняет его на сохранённом
 * фрагменте страницы.
 */
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SourceSection, SourceSite } from '../src/types.ts';

export const FMHY_URL = 'https://fmhy.net/video';
export const FMHY_FILE = fileURLToPath(new URL('../src/data/fmhy-sources.json', import.meta.url));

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
const CAT_ORDER = ['Online', 'Torrent', 'DDL', 'Database'];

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
const ANIME_PREFIX = /\bani[a-z0-9]/;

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

export type ContentSection = 'General' | 'Anime' | 'Asian Drama' | 'Cartoon';

/** Разобранный пункт FMHY. */
export interface FmhySite {
  section: ContentSection;
  cat: string;
  name: string;
  link: string;
  host: string;
}

/** Чем закончилось обновление базы. */
export interface RefreshResult {
  updated: boolean;
  count: number;
  error?: string;
}

export function classifyContent(name: string, host = ''): ContentSection {
  const haystack = String(name + ' ' + host).toLowerCase();
  const has = (words: string[]): boolean => words.some((word) => haystack.includes(word));

  if (has(ANIME_WORDS)) return 'Anime';
  if (ANIME_PREFIX.test(haystack) && !haystack.includes('animation')) return 'Anime';
  if (has(DRAMA_WORDS)) return 'Asian Drama';
  if (has(CARTOON_WORDS)) return 'Cartoon';
  return 'General';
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
  name = name.split(' - ')[0];
  // «Name, 2 or AltName» — это зеркала одного сайта, берём основное имя
  name = name.split(' or ')[0];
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
  const seenHosts = new Set();
  const seenNames = new Set();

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

/** Группирует плоский список в формат базы: раздел → категория → сайт. */
export function toSources(sites: FmhySite[]): SourceSection[] {
  const groups = new Map<string, Map<string, SourceSite[]>>();

  for (const site of sites) {
    if (!groups.has(site.section)) groups.set(site.section, new Map());
    const cats = groups.get(site.section) as Map<string, SourceSite[]>;
    if (!cats.has(site.cat)) cats.set(site.cat, []);
    (cats.get(site.cat) as SourceSite[]).push({ name: site.name, link: site.link });
  }

  const rank = (order: string[], value: string): number => {
    const index = order.indexOf(value);
    return index < 0 ? 99 : index;
  };

  return [...groups.entries()]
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

export function isFresh(file: string, maxAgeMs = 6 * 60 * 60 * 1000): boolean {
  try {
    return existsSync(file) && Date.now() - statSync(file).mtimeMs < maxAgeMs;
  } catch (error) {
    return false;
  }
}

async function download(url: string): Promise<string> {
  const controller =
    typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined;

  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; wna-next-builder)' },
    signal: controller
  });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  return response.text();
}

/**
 * Обновляет src/data/fmhy-sources.json по живому сайту.
 * Сеть недоступна или файл свежий — оставляем то, что уже лежит в репозитории.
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
  if (!force && isFresh(FMHY_FILE, maxAgeMs)) {
    log('fmhy: свежий список из кэша, сеть не трогаем');
    return { updated: false, count: 0 };
  }

  try {
    const html = await download(FMHY_URL);
    const sites = parseFmhy(html);

    if (sites.length < 50) throw new Error('слишком мало сайтов: ' + sites.length);

    writeFileSync(FMHY_FILE, JSON.stringify(toSources(sites), null, 2) + '\n', 'utf8');
    log(`fmhy: обновлено ${sites.length} сайтов`);

    return { updated: true, count: sites.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    if (existsSync(FMHY_FILE)) {
      log(`fmhy: не обновили (${message}), остаётся прежний список`);
      return { updated: false, count: 0, error: message };
    }

    // файла нет (свежий клон): пишем пустой каталог, чтобы сборка не падала
    writeFileSync(FMHY_FILE, '[]\n', 'utf8');
    log(`fmhy: не обновили (${message}), каталог пуст до следующей сборки`);

    return { updated: false, count: 0, error: message };
  }
}
