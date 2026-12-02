/**
 * База сайтов (из sergeyhist/trakt-watch-now-alternative).
 *
 * Формат файлов src/data/*-sources.json:
 *   [ { name: "General", list: [ { name: "Torrent",
 *       list: [ { name: "Rutracker", link: "…/tracker.php?nm=%s", space?: "%20" } ] } ] } ]
 * Язык → раздел (General/Anime/Asian Drama/Cartoon) → категория
 * (Online/Torrent/DDL/Database) → сайт.
 *
 * В ссылке ровно один «%s» — на его место идёт закодированный запрос;
 * space задаёт чем заменять пробел («+» у Nyaa, «-» у сайтов со slug-поиском).
 * У сайтов из fmhy.net шаблона нет — открывается их главная, поиск уже внутри
 * (файл src/data/fmhy-sources.json собирается build-хуком tools/fmhy.mjs).
 */
import russian from '../data/russian-sources.json' with { type: 'json' };
import english from '../data/english-sources.json' with { type: 'json' };
import raw from '../data/raw-sources.json' with { type: 'json' };
import fmhy from '../data/fmhy-sources.json' with { type: 'json' };

export const SOURCES = { Russian: russian, English: english, Raw: raw, Fmhy: fmhy };

export const SITE_LANGS = ['Russian', 'English', 'Raw', 'Fmhy'].filter((lang) => SOURCES[lang]);

export const LANG_TITLES = { Russian: 'RU', English: 'EN', Raw: 'Raw', Fmhy: 'FMHY' };

const CAT_ORDER = ['Torrent', 'Online', 'DDL', 'Database'];
const SECTION_ORDER = ['General', 'Anime', 'Asian Drama', 'Cartoon', 'Streaming', 'Specialty', 'Live TV'];

function byOrder(order) {
  return (a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  };
}

/** Плоский список: { lang, section, cat, name, link, space }. */
export const ALL_SITES = [];

for (const lang of SITE_LANGS) {
  for (const section of SOURCES[lang]) {
    for (const group of section.list) {
      for (const site of group.list) {
        if (!site || !site.link) continue;
        ALL_SITES.push({
          lang,
          section: section.name,
          cat: group.name,
          name: site.name,
          link: site.link,
          space: site.space || '%20'
        });
      }
    }
  }
}

export const SITE_CATS = Array.from(new Set(ALL_SITES.map((site) => site.cat))).sort(
  byOrder(CAT_ORDER)
);

export const SITE_SECTIONS = Array.from(new Set(ALL_SITES.map((site) => site.section))).sort(
  byOrder(SECTION_ORDER)
);

/** Подставляет запрос в ссылку сайта; без «%s» отдаёт ссылку как есть. */
export function siteUrl(site, query) {
  if (!site.link.includes('%s')) return site.link;

  const encoded = encodeURIComponent(query).replace(/%20/g, site.space);
  return site.link.replace('%s', encoded);
}

/** Оригин сайта — по нему проверяется доступность (страница поиска не нужна). */
export function siteOrigin(link) {
  try {
    return new URL(String(link)).origin + '/';
  } catch (error) {
    return String(link || '');
  }
}
