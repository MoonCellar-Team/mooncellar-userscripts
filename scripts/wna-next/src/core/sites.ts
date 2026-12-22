/**
 * База сайтов: официальные площадки — в репозитории, остальное — с fmhy.net.
 *
 * В репозитории лежат только легальные источники (платформы и базы данных):
 * `src/data/russian-sources.json`, `src/data/english-sources.json`. Формат:
 *   [ { name: "General", list: [ { name: "Online",
 *       list: [ { name: "Yandex", link: "…/search/?text=%s" } ] } ] } ]
 *
 * Каталог стриминговых/торрент/DDL-сайтов не хранится в git: он собирается из
 * https://fmhy.net/video на этапе сборки (`tools/fmhy.ts`, хук
 * `tools/pregenerate.ts`) в `src/data/fmhy-sources.json` — файл в .gitignore.
 * У этих сайтов шаблона нет: открывается главная, поиск уже внутри.
 *
 * Язык → раздел (General/Anime/Asian Drama/Cartoon) → категория
 * (Online/Torrent/DDL/Database) → сайт. «%s» заменяется закодированным
 * запросом; у сайтов FMHY шаблона нет. Раздел FMHY-сайта определяется по
 * имени и домену (`classifyContent` в `tools/fmhy.ts`).
 */
import type { Site, SourceGroup, SourceSection, SourceSite } from '../types.ts';
import russian from '../data/russian-sources.json' with { type: 'json' };
import english from '../data/english-sources.json' with { type: 'json' };
import fmhy from '../data/fmhy-sources.json' with { type: 'json' };

type SourceTree = SourceSection[];

/**
 * Каталог FMHY разложен по языкам ещё на сборке (`{ Russian, English }`),
 * поэтому отдельного языка FMHY в интерфейсе нет: сайты попадают в RU или EN
 * рядом с легальными площадками.
 */
const fmhyTree = fmhy as { Russian: SourceTree; English: SourceTree };

export const SOURCES = {
  Russian: [...(russian as SourceTree), ...(fmhyTree.Russian || [])],
  English: [...(english as SourceTree), ...(fmhyTree.English || [])]
};

export const SITE_LANGS = (['Russian', 'English'] as const).filter(
  (lang) => SOURCES[lang].length > 0
);

export const LANG_TITLES: Record<string, string> = {
  Russian: 'RU',
  English: 'EN'
};

const CAT_ORDER = ['Torrent', 'Online', 'DDL', 'Database'];
const SECTION_ORDER = ['General', 'Anime', 'Asian Drama', 'Cartoon'];

function byOrder(order: string[]): (a: string, b: string) => number {
  return (a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  };
}

/** Плоский список сайтов базы. */
export const ALL_SITES: Site[] = [];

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

export const SITE_CATS: string[] = Array.from(new Set(ALL_SITES.map((site) => site.cat))).sort(
  byOrder(CAT_ORDER)
);

export const SITE_SECTIONS: string[] = Array.from(
  new Set(ALL_SITES.map((site) => site.section))
).sort(byOrder(SECTION_ORDER));

/**
 * Ссылка содержит шаблон поиска: клик откроет страницу с готовым запросом.
 * Без шаблона открывается главная, и поиск придётся запускать внутри сайта.
 */
export function siteHasSearch(site: Pick<Site, 'link'>): boolean {
  return site.link.includes('%s');
}

/** Подставляет запрос в ссылку сайта; без «%s» отдаёт ссылку как есть. */
export function siteUrl(site: Site, query: string): string {
  if (!siteHasSearch(site)) return site.link;

  const encoded = encodeURIComponent(query).replace(/%20/g, site.space || '%20');
  return site.link.replace('%s', encoded);
}

/**
 * Язык сайтов по локали браузера: ru-* → Russian, en-* → English.
 * Незнакомая локаль не сужает базу: лучше показать все сайты, чем пустой список.
 */
export function siteLangForLocales(locales: readonly string[]): string {
  for (const locale of locales) {
    const language = String(locale || '').trim().toLowerCase().split(/[-_]/)[0];
    if (language === 'ru') return 'Russian';
    if (language === 'en') return 'English';
  }
  return 'all';
}

/** Локаль браузера для стартового фильтра вкладки «Сайты». */
export function defaultSiteLang(): string {
  if (typeof navigator === 'undefined') return 'all';

  const languages = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language];
  return siteLangForLocales(languages);
}

/** Оригин сайта — по нему проверяется доступность (страница поиска не нужна). */
export function siteOrigin(link: string): string {
  try {
    return new URL(String(link)).origin + '/';
  } catch {
    return String(link || '');
  }
}
