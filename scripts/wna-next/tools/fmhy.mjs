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
// id раздела на странице → название раздела → категория в базе
const SECTIONS = [
  ['streaming-sites', 'Streaming', 'Online'],
  ['specialty-streaming', 'Specialty', 'Online'],
  ['download-sites', 'Download', 'DDL'],
  ['torrent-sites', 'Torrent', 'Torrent']
];

const SECTION_BY_ID = new Map(SECTIONS.map(([id, name, cat]) => [id, { name, cat }]));
const NAMES = { has: (id) => SECTION_BY_ID.has(id), get: (id) => SECTION_BY_ID.get(id) };

const ZERO_WIDTH = /[\u200b-\u200f\u2060\ufeff]/g;

function cleanName(raw) {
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

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (error) {
    return '';
  }
}

/**
 * @param {string} html — разметка fmhy.net/video
 * @returns {{section: string, cat: string, name: string, link: string, host: string}[]}
 */
export function parseFmhy(html) {
  const source = String(html || '');
  const result = [];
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
      const meta = NAMES.get(id);
      result.push({ section: meta.name, cat: meta.cat, name, link, host });
    }
  }

  return result;
}

/** Группирует плоский список в формат базы: раздел → категория → сайт. */
export function toSources(sites) {
  const groups = new Map();

  for (const site of sites) {
    if (!groups.has(site.section)) groups.set(site.section, { cat: site.cat, list: [] });
    groups.get(site.section).list.push({ name: site.name, link: site.link });
  }

  // разделы идут в порядке страницы: Streaming, Specialty, Download, Torrent
  return [...groups.entries()].map(([name, group]) => ({
    name,
    list: [{ name: group.cat, list: group.list.sort((a, b) => a.name.localeCompare(b.name)) }]
  }));
}

export function isFresh(file, maxAgeMs = 6 * 60 * 60 * 1000) {
  try {
    return existsSync(file) && Date.now() - statSync(file).mtimeMs < maxAgeMs;
  } catch (error) {
    return false;
  }
}

async function download(url) {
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
export async function refreshFmhy({ log = console.log, force = false, maxAgeMs } = {}) {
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
    if (existsSync(FMHY_FILE)) {
      log(`fmhy: не обновили (${error.message}), остаётся прежний список`);
      return { updated: false, count: 0, error: error.message };
    }

    // файла нет (свежий клон): пишем пустой каталог, чтобы сборка не падала
    writeFileSync(FMHY_FILE, '[]\n', 'utf8');
    log(`fmhy: не обновили (${error.message}), каталог пуст до следующей сборки`);

    return { updated: false, count: 0, error: error.message };
  }
}
