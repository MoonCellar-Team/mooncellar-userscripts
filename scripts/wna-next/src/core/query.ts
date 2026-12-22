/**
 * Запрос для трекеров: что искать по ссылке Trakt.
 *
 * Trakt — Svelte SPA, классы у элементов хешированные («svelte-il4e2t»),
 * поэтому единственное, на что можно опираться, — href:
 *   /shows/<slug>/seasons/<s>/episodes/<e> → «Название S03E05»
 *   /movies/<slug>-<YYYY>                  → «Название 1999»
 *   /shows/<slug>                          → «Название»
 *
 * Заголовок с карточки/alt важнее slug: slug теряет знаки препинания
 * («Spider-Man: No Way Home» → «Spider Man No Way Home»), а для поиска они
 * нужны. Исключение — эпизоды: у них alt содержит название эпизода, а не
 * шоу, поэтому название шоу берётся из slug (см. pickEpisodeTitle).
 */
import type { CardInput, ComposeInput, QueryInfo } from '../types.ts';

const RE_EPISODE = /\/shows\/([^/?#]+)(?:\/seasons\/(\d+))?\/episodes\/(\d+)/i;
const RE_SHOW = /\/shows\/([^/?#]+)\/?$/i;
// страница сезона без серии: /shows/slug/seasons/2
const RE_SEASON = /\/shows\/([^/?#]+)\/seasons\/(\d+)\/?(?:[?#]|$)/i;
const RE_MOVIE = /\/movies\/([^/?#]+)/i;

// сегменты /movies/..., которые не являются названиями
const NOT_A_TITLE = new Set([
  'trending',
  'popular',
  'watched',
  'collected',
  'played',
  'anticipated',
  'boxoffice',
  'calendar',
  'recommendations',
  'watchlist',
  'ratings',
  'comments',
  'related',
  'lists',
  'dvd',
  'bluray',
  'streaming',
  'premieres'
]);

export const pad = (n: number | string): string => String(n).padStart(2, '0');

/**
 * slug → { title, year }: «the-matrix-1999» → «The Matrix», «1999».
 *
 * Одиночная «s» между словами в slug — почти всегда потерянный апостроф
 * («jojo-s-bizarre-adventure», «it-s-always-sunny-in-philadelphia»), поэтому
 * она приклеивается к предыдущему слову. Соседи обязаны быть длиннее одной
 * буквы, чтобы аббревиатуры вроде «m-a-s-h» не превращались в «M A's H».
 */
export function fromSlug(slug: string): { title: string; year: string } {
  let core = slug;
  let year = '';

  const match = /^(.*)-(\d{4})$/.exec(slug);
  if (match && match[1]) {
    core = match[1];
    year = match[2];
  }

  const parts = core.split('-').filter(Boolean);
  const words: string[] = [];

  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    const previous = words[words.length - 1];
    const next = parts[index + 1];

    if (part === 's' && previous && previous.length > 1 && next && next.length > 1) {
      words[words.length - 1] = previous + "'s";
      continue;
    }

    words.push(part.charAt(0).toUpperCase() + part.slice(1));
  }

  return { title: stripEpisodeMark(words.join(' ')), year };
}

/**
 * Хвостовой номер серии в названии: «The Vermilion Mask S01E10»,
 * «Show S1 · E10», «Show (1x10)». Серия живёт отдельным полем запроса
 * (composeQuery), а название общее для всех серий — иначе в запрос уходят
 * «S01E10» дважды, а каталог ищет шоу по несуществующему названию.
 */
const RE_TITLE_MARK = /\s*[(\[]?\s*\bS\d{1,2}\s*[·•.,:;\-–—]?\s*E\d{1,3}\b\s*[)\]]?\s*$/i;
const RE_TITLE_ALT_MARK = /\s*[(\[]?\s*\b\d{1,2}\s*x\s*\d{1,3}\b\s*[)\]]?\s*$/;

/** Убирает дописанный к названию номер серии, сколько бы раз его ни повторили. */
export function stripEpisodeMark(raw: string | null | undefined): string {
  let title = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();

  for (;;) {
    const next = title
      .replace(RE_TITLE_MARK, '')
      .replace(RE_TITLE_ALT_MARK, '')
      .trim();
    if (next === title || !next) return next;
    title = next;
  }
}

/** Первая пара кавычек в тексте: «"Название"», ««Название»», «„Название”», «「Название」». */
const RE_QUOTED = /["«„“「]([^"«»„“”「」]+)["»”„“」]/;

/**
 * Слова-обёртки в alt постера. Trakt подписывает постер как `"Название" poster`
 * (en) или переводит: `Постер "Название"`, `Affiche de "…"`, `「…」のポスター`,
 * `“…”海报`. Всё, что кроме них, — часть названия, такую подпись не трогаем.
 * Значения — в виде normalizeTitle: нижний регистр, без диакритики.
 */
const POSTER_WORDS = new Set(
  [
    'poster', 'of', 'for', 'von', 'van', 'de', 'du', 'di', 'na', 'tou',
    'постер', 'плакат', 'афиш', 'afis', 'afisul', 'plakat', 'affisch',
    'affiche', 'locandina', 'afişi', 'posztere', 'cartaz', 'póster', 'pòster',
    'αφίσα', 'του', 'پوستر', '海报', 'ملصق', 'のポスター'
  ].map((word) => normalizeTitle(word))
);

/** `"Street Fighter" poster` → `Street Fighter`; подпись без обёрток не трогаем. */
function stripPosterAlt(title: string): string {
  const match = RE_QUOTED.exec(title);
  if (!match) return title;

  const rest = `${title.slice(0, match.index)} ${title.slice(match.index + match[0].length)}`
    .replace(/\s+/g, ' ')
    .trim();
  if (!rest) return title;

  const flat = normalizeTitle(rest);
  const words = flat.split(' ').filter(Boolean);
  // японское «のポスター» normalizeTitle режет на два слова — проверяем и целиком
  const decorative = POSTER_WORDS.has(flat) || words.every((word) => POSTER_WORDS.has(word));
  return decorative ? match[1].trim() : title;
}

/**
 * Чистит видимый заголовок: снимает подпись постера («"Название" poster»),
 * хвостовое многоточие и недописанное слово обрезанного заголовка
 * («Сверх…» → «Сверх»). Пунктуация и кавычки самого названия сохраняются —
 * в запросе название выглядит так же, как на карточке.
 */
export function cleanTitle(raw: string | null | undefined): string {
  let title = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();

  title = stripPosterAlt(title);
  // номер серии, дописанный к названию, — не часть названия
  title = stripEpisodeMark(title);

  if (/[…]+$/.test(title) || /\.\.\.$/.test(title)) {
    title = title.replace(/[…]+$|\.\.\.$/, '').trim();
    title = title.replace(/\s+\S{1,4}$/, '').trim();
  }

  return title.replace(/\s+/g, ' ').trim();
}

/**
 * Видимый заголовок важнее slug: slug теряет знаки («Spider-Man: No Way Home»
 * → «Spider Man No Way Home»), а в запросе они нужны. Кириллица из заголовка
 * по-прежнему важнее английского slug: Trakt в русской локали отдаёт русское
 * название. Slug остаётся запасным вариантом, когда заголовка нет.
 */
export function pickTitle(slug: string, visible?: string): { title: string; year: string } {
  const { title, year } = fromSlug(slug);
  const cleaned = stripSlugYear(cleanTitle(visible), year);
  const glued = year ? { title: cleaned, year: '' } : splitGluedYear(cleaned);
  return { title: glued.title || title, year: year || glued.year };
}

/**
 * Название шоу для эпизода. На app.trakt.tv alt постера эпизодной карточки —
 * это название эпизода (`episodeIntl.title ?? episode.title`), поэтому
 * доверять ему нельзя. Видимый заголовок оставляем, только если он совпадает
 * со slug без учёта пунктуации: тогда это название шоу со знаками
 * («Spider-Man: No Way Home»), а не «The Slap».
 */
export function pickEpisodeTitle(
  slug: string,
  visible?: string
): { title: string; year: string } {
  const fallback = fromSlug(slug);
  const cleaned = stripSlugYear(cleanTitle(visible), fallback.year);
  const glued = fallback.year ? { title: cleaned, year: '' } : splitGluedYear(cleaned);
  if (!glued.title) return fallback;

  return normalizeTitle(glued.title) === normalizeTitle(fallback.title)
    ? {
        ...fallback,
        title: glued.title,
        year: fallback.year || glued.year
      }
    : fallback;
}

/**
 * Убирает год, который composeQuery добавит сам: «The Matrix (1999)» → «The Matrix».
 * Год бывает и слитно с названием («Clayface2026»): Trakt склеивает соседние
 * элементы заголовка без пробела. Цифры в конце длинного числа не трогаем —
 * «Show 12026» не должен превратиться в «Show 1».
 */
function stripSlugYear(title: string, year: string): string {
  if (!year) return title;

  const digits = year.replace(/\D/g, '');
  if (!digits) return title;

  return title
    .replace(new RegExp(`\\s*[(\\[]${digits}[)\\]]\\s*$`), '')
    .replace(new RegExp(`\\s+${digits}\\s*$`), '')
    .replace(new RegExp(`(^|\\D)${digits}\\s*$`), '$1')
    .trim();
}

/**
 * Год, склеенный с названием без пробела: «Below Deck2013» → «Below Deck»,
 * «2013». Год из slug не всегда известен — у шоу его в адресе может не быть.
 * Не трогаем цифры после пробела («Blade Runner 2049») и хвост длинного
 * числа («Show 12026»).
 */
function splitGluedYear(title: string): { title: string; year: string } {
  const match = /^(.*[^\d\s])((?:19|20)\d{2})$/.exec(title);
  if (!match) return { title, year: '' };
  return { title: match[1].trim(), year: match[2] };
}

/**
 * Чистое название для поиска: без пунктуации и диакритики, строчными буквами.
 * «Spider-Man: No Way Home» → «spider man no way home».
 */
export function normalizeTitle(title: string | null | undefined): string {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Запрос для трекера.
 *
 * scope задаёт, сколько от серии оставить:
 *   full   — название и сезон, и эпизод («Mobland S02E08»);
 *   season — только сезон («Mobland S02») — для поиска раздачи целиком;
 *   title  — только название («Mobland»).
 *
 * `absolute` — номер эпизода без сезона: на аниме-трекерах серии нумеруются
 * подряд, и «Title 18» ищется лучше, чем «Title S02E08». Номер дополняется
 * до двух знаков («08»), трекеры пишут серии двумя цифрами.
 *
 * `includeYear` решает, добавлять ли год сразу после названия: по умолчанию
 * год есть у фильмов и выключен у сериалов, но настройка поиска меняет оба.
 */
export function composeQuery({
  title,
  kind,
  season,
  episode,
  year,
  absolute,
  scope = 'full',
  includeYear
}: ComposeInput): string {
  const rawName = stripEpisodeMark(String(title || '').trim());
  const glued = year ? { title: rawName, year: '' } : splitGluedYear(rawName);
  const name = glued.title;
  if (!name) return '';

  const yearText = String(year || glued.year || '').trim();
  const withYear = includeYear ?? kind === 'movie';
  // год снимаем с названия всегда: при выключенной настройке он не должен
  // остаться слитным хвостом, а при включённой — добавиться один раз
  const cleanName = yearText ? stripSlugYear(name, yearText) || name : name;
  const base = withYear && yearText ? `${cleanName} ${yearText}` : cleanName;

  if (kind === 'movie') return base;
  if (scope === 'title') return base;

  if (season) {
    if (scope === 'season' || !episode) return `${base} S${pad(season)}`;
    if (absolute) return `${base} ${pad(absolute)}`;
    return `${base} S${pad(season)}E${pad(episode)}`;
  }

  return base;
}

/** Собирает запрос по pathname страницы и видимому заголовку карточки. */
export function buildQuery(pathname: string, visible?: string): QueryInfo | null {
  let match = RE_EPISODE.exec(pathname);

  if (match) {
    const season = Number(match[2] || 1);
    const episode = Number(match[3]);
    const { title, year } = pickEpisodeTitle(match[1], visible);
    return {
      title,
      slug: match[1],
      kind: 'show',
      season,
      episode,
      year: year || undefined,
      q: composeQuery({ title, kind: 'show', season, episode })
    };
  }

  match = RE_MOVIE.exec(pathname);

  if (match && !NOT_A_TITLE.has(match[1])) {
    const { title, year } = pickTitle(match[1], visible);
    return {
      title,
      slug: match[1],
      kind: 'movie',
      season: null,
      episode: null,
      year,
      q: composeQuery({ title, kind: 'movie', year })
    };
  }

  match = RE_SEASON.exec(pathname);

  if (match && !NOT_A_TITLE.has(match[1])) {
    const season = Number(match[2]);
    const { title, year } = pickEpisodeTitle(match[1], visible);
    return {
      title,
      slug: match[1],
      kind: 'show',
      season,
      episode: null,
      year: year || undefined,
      q: composeQuery({ title, kind: 'show', season })
    };
  }

  match = RE_SHOW.exec(pathname);

  if (match && !NOT_A_TITLE.has(match[1])) {
    const { title, year } = pickTitle(match[1], visible);
    return {
      title,
      slug: match[1],
      kind: 'show',
      season: null,
      episode: null,
      year: year || undefined,
      q: title
    };
  }

  return null;
}

// ---------- карточка целиком ----------

// «S2 · E8», «S02E08», «s2 e8»
const RE_EPISODE_MARK = /\bS(\d{1,2})\s*[·•.,:;\-–—]?\s*E(\d{1,3})\b/i;
// «2x08»
const RE_ALT_MARK = /\b(\d{1,2})\s*x\s*(\d{1,3})\b/;
// «Сезон 2 · Серия 8», «Season 2 · Episode 8»: слово «серия» обязательно,
// иначе в серию попадает число серий («Season 1 8 episodes»)
const RE_EPISODE_WORD = '(?:серия|серии|серию|эпизод|эпизода|episode|ep\\.?)';
const RE_RU_MARK = new RegExp(
  `(?:сезон|season)\\s*(\\d{1,2})[^0-9]{0,12}${RE_EPISODE_WORD}[^0-9]{0,6}(\\d{1,3})`,
  'i'
);
const RE_RU_LEAD = new RegExp(
  `(\\d{1,2})\\s*(?:сезон|season)[^0-9]{0,12}(\\d{1,3})\\s*${RE_EPISODE_WORD}`,
  'i'
);

/**
 * Ищет сезон/эпизод в тексте карточки: «S2 · E8», «2x08», «Сезон 2 · Серия 8».
 */
export function episodeFromText(
  text: string | null | undefined
): { season: number; episode: number } | null {
  const source = String(text || '').replace(/\s+/g, ' ');

  for (const pattern of [RE_EPISODE_MARK, RE_RU_MARK, RE_RU_LEAD, RE_ALT_MARK]) {
    const match = pattern.exec(source);
    if (match) return { season: Number(match[1]), episode: Number(match[2]) };
  }

  return null;
}

function withParams(info: QueryInfo | null, url: URL): QueryInfo | null {
  if (!info) return info;

  const season = url.searchParams.get('season') || url.searchParams.get('s');
  const episode =
    url.searchParams.get('episode') || url.searchParams.get('e') || url.searchParams.get('ep');

  if (!season || !episode || info.episode) return info;

  const title = info.slug ? pickEpisodeTitle(info.slug, info.title).title : info.title;
  const parts = {
    title,
    kind: 'show' as const,
    season: Number(season),
    episode: Number(episode)
  };
  return {
    ...info,
    title,
    season: parts.season,
    episode: parts.episode,
    q: composeQuery(parts)
  };
}

function showTitleFromPath(pathname: string, visible?: string): string {
  const match = /\/shows\/([^/?#]+)/i.exec(pathname);
  return match ? pickTitle(match[1], visible).title : '';
}

/**
 * Запрос по карточке целиком, а не только по ссылке кнопки.
 *
 * На новом app.trakt.tv постер иногда ведёт на страницу шоу, а сезон и эпизод
 * лежат в соседней ссылке карточки или прямо в подписи («S2 · E8 …»), поэтому
 * источники пробуются по очереди: свой href → ссылки карточки → параметры
 * ?season=&episode= → текст карточки. Первый, где есть эпизод, и выигрывает.
 */
export function buildQueryFromCard({
  href,
  visible,
  cardText = '',
  cardHrefs = []
}: CardInput): QueryInfo | null {
  let own: URL;

  try {
    own = new URL(href, 'https://trakt.tv');
  } catch {
    return null;
  }

  const base = withParams(buildQuery(own.pathname, visible), own);
  if (base && base.episode) return base;

  // ссылка ведёт на сезон без серии: карточка сезона. Номер серии брать неоткуда,
  // а в подписи рядом с «Season 1» стоит число серий — «8 episodes»
  if (base && base.season && !base.episode) return base;

  // на странице сериала в карточке живут сразу две серии: «Up next 2x04» и
  // «Last watched 2x03». Искать нужно следующую, поэтому из ссылок берётся
  // старшая серия, а не первая попавшаяся.
  const rank = (info: QueryInfo): number => (info.season || 0) * 1000 + (info.episode || 0);
  let next: QueryInfo | null = null;

  for (const candidate of cardHrefs) {
    let url: URL;

    try {
      url = new URL(candidate, 'https://trakt.tv');
    } catch {
      continue;
    }

    if (url.pathname === own.pathname) continue;

    const info = withParams(buildQuery(url.pathname, visible), url);
    if (!info || !info.episode) continue;
    if (!next || rank(info) > rank(next)) next = info;
  }

  if (next) return next;

  const mark = episodeFromText(cardText);
  const slug = base ? base.slug : (/\/shows\/([^/?#]+)/i.exec(own.pathname)?.[1] ?? '');
  const rawTitle = base ? base.title : showTitleFromPath(own.pathname, visible);
  const title = mark && slug ? pickEpisodeTitle(slug, rawTitle).title : rawTitle;
  if (!title) return base;

  if (mark && (base || /\/shows\//i.test(own.pathname))) {
    const parts = {
      title,
      slug,
      kind: 'show' as const,
      season: mark.season,
      episode: mark.episode
    };
    return {
      ...parts,
      year: base?.year || (slug ? fromSlug(slug).year || undefined : undefined),
      q: composeQuery(parts)
    };
  }

  return base;
}
