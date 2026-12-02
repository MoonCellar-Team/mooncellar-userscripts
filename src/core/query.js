/**
 * Запрос для трекеров: что искать по ссылке Trakt.
 *
 * Trakt — Svelte SPA, классы у элементов хешированные («svelte-il4e2t»),
 * поэтому единственное, на что можно опираться, — href:
 *   /shows/<slug>/seasons/<s>/episodes/<e> → «Название S03E05»
 *   /movies/<slug>-<YYYY>                  → «Название 1999»
 *   /shows/<slug>                          → «Название»
 *
 * Кириллица из заголовка/alt важнее slug: на ру-трекерах английский slug
 * бесполезен, а Trakt в русской локали отдаёт русское название.
 */

const RE_EPISODE = /\/shows\/([^/?#]+)(?:\/seasons\/(\d+))?\/episodes\/(\d+)/i;
const RE_SHOW = /\/shows\/([^/?#]+)\/?$/i;
const RE_MOVIE = /\/movies\/([^/?#]+)/i;
const CYRILLIC = /[А-Яа-яЁё]/;

// сегменты /movies/..., которые не являются названиями
const NOT_A_TITLE = new Set([
  'trending', 'popular', 'watched', 'collected', 'played', 'anticipated',
  'boxoffice', 'calendar', 'recommendations', 'watchlist', 'ratings',
  'comments', 'related', 'lists', 'dvd', 'bluray', 'streaming', 'premieres'
]);

export const pad = (n) => String(n).padStart(2, '0');

/** slug → { title, year }: «the-matrix-1999» → «The Matrix», «1999». */
export function fromSlug(slug) {
  let core = slug;
  let year = '';

  const match = /^(.*)-(\d{4})$/.exec(slug);
  if (match && match[1]) {
    core = match[1];
    year = match[2];
  }

  const title = core
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

  return { title, year };
}

/**
 * Чистит видимый заголовок: убирает хвостовое многоточие и недописанное
 * слово обрезанного заголовка («Сверх…» → «Сверх»), кавычки, хвостовую пунктуацию.
 */
export function cleanTitle(raw) {
  let title = String(raw || '').replace(/\s+/g, ' ').trim();

  if (/[…]+$/.test(title) || /\.\.\.$/.test(title)) {
    title = title.replace(/[…]+$|\.\.\.$/, '').trim();
    title = title.replace(/\s+\S{1,4}$/, '').trim();
  }

  return title
    .replace(/[«»""'']/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s:;,\-–—]+$/, '')
    .trim();
}

export function pickTitle(slug, visible) {
  const { title, year } = fromSlug(slug);
  const cleaned = cleanTitle(visible);
  return { title: CYRILLIC.test(cleaned) ? cleaned : title, year };
}

/**
 * Собирает запрос по pathname страницы и видимому заголовку карточки.
 * @returns {{title: string, q: string} | null}
 */
export function buildQuery(pathname, visible) {
  let match = RE_EPISODE.exec(pathname);

  if (match) {
    const season = pad(match[2] || 1);
    const episode = pad(match[3]);
    const { title } = pickTitle(match[1], visible);
    return { title, q: `${title} S${season}E${episode}` };
  }

  match = RE_MOVIE.exec(pathname);

  if (match && !NOT_A_TITLE.has(match[1])) {
    const { title, year } = pickTitle(match[1], visible);
    return { title, q: title + (year ? ' ' + year : '') };
  }

  match = RE_SHOW.exec(pathname);

  if (match && !NOT_A_TITLE.has(match[1])) {
    const { title } = pickTitle(match[1], visible);
    return { title, q: title };
  }

  return null;
}
