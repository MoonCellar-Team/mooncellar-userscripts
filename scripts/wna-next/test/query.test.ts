import assert from 'node:assert/strict';
import test from 'node:test';

import type { ComposeInput } from '../src/types.ts';
import {
  buildQuery,
  buildQueryFromCard,
  cleanTitle,
  composeQuery,
  episodeFromText,
  fromSlug,
  normalizeTitle,
  stripEpisodeMark
} from '../src/core/query.ts';

test('fromSlug разбирает слаг с годом', () => {
  assert.deepEqual(fromSlug('the-matrix-1999'), { title: 'The Matrix', year: '1999' });
  assert.deepEqual(fromSlug('1917-2019'), { title: '1917', year: '2019' });
  assert.deepEqual(fromSlug('dune'), { title: 'Dune', year: '' });
});

test('fromSlug возвращает апостроф: одиночная «s» — это «\'s»', () => {
  assert.deepEqual(fromSlug('jojo-s-bizarre-adventure'), {
    title: "Jojo's Bizarre Adventure",
    year: ''
  });
  assert.deepEqual(fromSlug('it-s-always-sunny-in-philadelphia'), {
    title: "It's Always Sunny In Philadelphia",
    year: ''
  });
  // аббревиатура из одиночных букв не должна получить апостроф
  assert.equal(fromSlug('m-a-s-h').title, 'M A S H');
});

test('cleanTitle снимает обрезанный хвост, сохраняя знаки', () => {
  assert.equal(cleanTitle('The Lord of the Rings: The ...'), 'The Lord of the Rings:');
  assert.equal(cleanTitle('Сверх…'), 'Сверх');
  assert.equal(cleanTitle('  Дюна  '), 'Дюна');
  assert.equal(cleanTitle('«Слово» пацана!'), '«Слово» пацана!');
});

test('подпись постера из alt не попадает в название', () => {
  // Trakt: alt постера — `"Название" poster` (en) и переводы
  assert.equal(cleanTitle('"Street Fighter" poster'), 'Street Fighter');
  assert.equal(cleanTitle('Постер "Дюна"'), 'Дюна');
  assert.equal(cleanTitle('Affiche de « Dune »'), 'Dune');
  assert.equal(cleanTitle('「君の名は。」のポスター'), '君の名は。');
  assert.equal(cleanTitle('“流浪地球”海报'), '流浪地球');
  assert.equal(cleanTitle('„Dűne” posztere'), 'Dűne');

  // кавычки вокруг названия без подписи постера — часть видимого текста
  assert.equal(cleanTitle('«Слово» пацана'), '«Слово» пацана');
  assert.equal(cleanTitle('"The Poster"'), '"The Poster"');

  // год добавляет composeQuery, а не alt
  assert.equal(buildQuery('/movies/street-fighter-2026', '"Street Fighter" poster')!.q, 'Street Fighter 2026');
});

test('номер серии в названии не остаётся и не дублируется', () => {
  // Trakt отдаёт заголовок вместе с номером серии: «Show S01E10»
  assert.equal(cleanTitle('The Vermilion Mask S01E10'), 'The Vermilion Mask');
  assert.equal(cleanTitle('The Vermilion Mask S01E10 S01E10'), 'The Vermilion Mask');
  assert.equal(cleanTitle('Show (1x10)'), 'Show');
  assert.equal(cleanTitle('Show S1 · E10'), 'Show');
  // само название без серии не трогаем
  assert.equal(cleanTitle('S.W.A.T.'), 'S.W.A.T.');
  assert.equal(cleanTitle('Vermilion'), 'Vermilion');
  assert.equal(stripEpisodeMark('Show S02E08'), 'Show');
  assert.equal(fromSlug('the-vermilion-mask-s01e10').title, 'The Vermilion Mask');

  // серия уже в запросе — composeQuery не добавляет вторую
  assert.equal(
    composeQuery({ title: 'The Vermilion Mask S01E10', kind: 'show', season: 1, episode: 10 }),
    'The Vermilion Mask S01E10'
  );

  // заголовок страницы с серией всё равно даёт чистое название
  assert.deepEqual(buildQuery('/shows/the-vermilion-mask/seasons/1/episodes/10', 'The Vermilion Mask S01E10'), {
    title: 'The Vermilion Mask',
    slug: 'the-vermilion-mask',
    kind: 'show',
    season: 1,
    episode: 10,
    year: undefined,
    q: 'The Vermilion Mask S01E10'
  });
});

test('эпизод сериала: название + SxxExx', () => {
  assert.deepEqual(buildQuery('/shows/mobland/seasons/2/episodes/8', 'Mobland'), {
    title: 'Mobland',
    slug: 'mobland',
    kind: 'show',
    season: 2,
    episode: 8,
    year: undefined,
    q: 'Mobland S02E08'
  });

  // без номера сезона сезон считается первым
  assert.equal(buildQuery('/shows/dan-da-dan/episodes/15', '')!.q, 'Dan Da Dan S01E15');

  // длинный номер эпизода не режется
  assert.equal(buildQuery('/shows/one-piece/seasons/20/episodes/1071', '')!.q, 'One Piece S20E1071');
});

test('название эпизода не попадает в запрос', () => {
  // на app.trakt.tv alt постера эпизодной карточки — название эпизода
  assert.equal(buildQuery('/shows/mobland/seasons/2/episodes/8', 'The Slap')!.q, 'Mobland S02E08');
  assert.equal(buildQuery('/shows/mobland/seasons/2/episodes/8', 'The Slap')!.title, 'Mobland');

  const info = buildQueryFromCard({
    href: 'https://app.trakt.tv/shows/dark-matter',
    visible: 'The Slap',
    cardHrefs: ['/shows/dark-matter', '/shows/dark-matter/seasons/2/episodes/8']
  })!;
  assert.equal(info.q, 'Dark Matter S02E08');
});

test('кириллический заголовок шоу важнее английского слага', () => {
  assert.equal(buildQuery('/shows/mobland', 'Мабленд')!.q, 'Мабленд');
});

test('год из слага шоу сохраняется для поиска в TMDB, но не попадает в запрос', () => {
  const show = buildQuery('/shows/battlestar-galactica-2004', 'Battlestar Galactica')!;
  assert.equal(show.year, '2004');
  assert.equal(show.q, 'Battlestar Galactica');

  const episode = buildQuery('/shows/battlestar-galactica-2004/seasons/1/episodes/2', '')!;
  assert.equal(episode.year, '2004');
  assert.equal(episode.q, 'Battlestar Galactica S01E02');
});

test('видимый заголовок важнее слага: знаки сохраняются', () => {
  assert.equal(
    buildQuery('/movies/spider-man-no-way-home-2021', 'Spider-Man: No Way Home')!.q,
    'Spider-Man: No Way Home 2021'
  );
  assert.equal(
    buildQuery('/shows/the-bear/seasons/1/episodes/1', 'The Bear')!.q,
    'The Bear S01E01'
  );
  // если видимый заголовок совпал со slug, знаки шоу сохраняются и у эпизода
  assert.equal(
    buildQuery('/shows/spider-man-no-way-home/seasons/1/episodes/1', 'Spider-Man: No Way Home')!
      .q,
    'Spider-Man: No Way Home S01E01'
  );
  // год из заголовка не дублируется: composeQuery добавляет его сам
  assert.equal(
    buildQuery('/movies/the-matrix-1999', 'The Matrix (1999)')!.q,
    'The Matrix 1999'
  );
});

test('фильм: название + год', () => {
  assert.deepEqual(buildQuery('/movies/the-matrix-1999', ''), {
    title: 'The Matrix',
    slug: 'the-matrix-1999',
    kind: 'movie',
    season: null,
    episode: null,
    year: '1999',
    q: 'The Matrix 1999'
  });
  assert.equal(buildQuery('/movies/1917-2019', '')!.q, '1917 2019');
});

test('год, слитный с заголовком, не дублируется', () => {
  // Trakt склеивает соседние элементы заголовка без пробела: «Clayface2026»
  const info = buildQuery('/movies/clayface-2026', 'Clayface2026')!;
  assert.equal(info.title, 'Clayface');
  assert.equal(info.q, 'Clayface 2026');

  assert.equal(
    buildQuery('/movies/clayface-2026', 'Clayface(2026)')!.q,
    'Clayface 2026'
  );
  // при выключенном годе он не остаётся хвостом названия
  assert.equal(
    composeQuery({ title: 'Clayface2026', kind: 'movie', year: '2026', includeYear: false }),
    'Clayface'
  );
  // цифры в конце длинного числа — часть названия, а не год
  assert.equal(
    composeQuery({ title: 'Show 12026', kind: 'movie', year: '2026' }),
    'Show 12026 2026'
  );
});

test('год, слитный с названием без года в slug, снимается', () => {
  const show = buildQuery('/shows/below-deck', 'Below Deck2013')!;
  assert.equal(show.title, 'Below Deck');
  assert.equal(show.year, '2013');
  assert.equal(show.q, 'Below Deck');

  const episode = buildQuery('/shows/below-deck/seasons/1/episodes/1', 'Below Deck2013')!;
  assert.equal(episode.title, 'Below Deck');
  assert.equal(episode.q, 'Below Deck S01E01');

  assert.equal(
    composeQuery({ title: 'Below Deck2013', kind: 'show' }),
    'Below Deck'
  );
  assert.equal(
    composeQuery({ title: 'Below Deck2013', kind: 'movie' }),
    'Below Deck 2013'
  );
  // год после пробела — часть названия, его не отрываем
  assert.equal(
    composeQuery({ title: 'Blade Runner 2049', kind: 'show' }),
    'Blade Runner 2049'
  );
});

test('страницы-списки не дают запроса', () => {
  assert.equal(buildQuery('/movies/trending', ''), null);
  assert.equal(buildQuery('/shows/trending', ''), null);
  assert.equal(buildQuery('/movies/watchlist', ''), null);
});

test('карточка без эпизода в href: сезон и эпизод берутся из подписи', () => {
  const info = buildQueryFromCard({
    href: 'https://app.trakt.tv/shows/mobland',
    visible: 'Mobland',
    cardText: 'Mobland S2 · E8 We Don’t Talk Anymore'
  })!;

  assert.deepEqual(info, {
    title: 'Mobland',
    slug: 'mobland',
    kind: 'show',
    season: 2,
    episode: 8,
    year: undefined,
    q: 'Mobland S02E08'
  });
});

test('карточка сезона не берёт серию из числа серий', () => {
  const info = buildQueryFromCard({
    href: 'https://og.trakt.tv/shows/rings-of-power/seasons/1',
    visible: 'Rings Of Power',
    cardText: 'Rings Of Power Season 1 8 episodes'
  })!;

  assert.equal(info.season, 1);
  assert.equal(info.episode, null);
  assert.equal(info.q, 'Rings Of Power S01');
  // в подписи «8 episodes» числа серии нет
  assert.equal(episodeFromText('Season 1 8 episodes'), null);
  assert.deepEqual(episodeFromText('Season 2 · Episode 8'), { season: 2, episode: 8 });
});

test('эпизод ищется в соседней ссылке карточки', () => {
  const info = buildQueryFromCard({
    href: 'https://app.trakt.tv/shows/dark-matter',
    visible: 'Dark Matter',
    cardText: 'Dark Matter',
    cardHrefs: ['/shows/dark-matter', '/shows/dark-matter/seasons/2/episodes/8']
  })!;

  assert.equal(info.q, 'Dark Matter S02E08');
});

test('из двух серий карточки берётся следующая, а не просмотренная', () => {
  const info = buildQueryFromCard({
    href: 'https://trakt.tv/shows/cyberpunk-edgerunners',
    visible: 'Cyberpunk: Edgerunners',
    cardText: 'Last watched 2x03 (13) Up next 2x04 (14)',
    cardHrefs: [
      '/shows/cyberpunk-edgerunners/seasons/2/episodes/3',
      '/shows/cyberpunk-edgerunners/seasons/2/episodes/4'
    ]
  })!;

  assert.equal(info.q, 'Cyberpunk: Edgerunners S02E04');
});

test('параметры ?season=&episode= понимаются', () => {
  const info = buildQueryFromCard({
    href: 'https://app.trakt.tv/shows/dark-matter?season=2&episode=10',
    visible: 'Dark Matter'
  })!;

  assert.equal(info.q, 'Dark Matter S02E10');
});

test('подпись в других форматах: 2x08 и «Сезон 2 · Серия 8»', () => {
  const base = { href: 'https://app.trakt.tv/shows/x', visible: 'X' };
  assert.equal(buildQueryFromCard({ ...base, cardText: 'X 2x08' }!)!.q, 'X S02E08');
  assert.equal(buildQueryFromCard({ ...base, cardText: 'Сезон 2 · Серия 8' }!)!.q, 'X S02E08');
});

test('без подписи и эпизода в ссылках остаётся название', () => {
  const info = buildQueryFromCard({
    href: 'https://app.trakt.tv/shows/mobland',
    visible: 'Mobland',
    cardText: 'Mobland'
  })!;

  assert.equal(info.q, 'Mobland');
});

test('composeQuery: абсолютная нумерация и год фильма', () => {
  assert.equal(
    composeQuery({ title: 'Dan Da Dan', kind: 'show', season: 2, episode: 8, absolute: 18 }),
    'Dan Da Dan 18'
  );
  assert.equal(
    composeQuery({ title: 'Dan Da Dan', kind: 'show', season: 2, episode: 8 }),
    'Dan Da Dan S02E08'
  );
  assert.equal(composeQuery({ title: 'The Matrix', kind: 'movie', year: '1999' }), 'The Matrix 1999');
  assert.equal(composeQuery({ title: 'Mobland', kind: 'show', season: null }), 'Mobland');
});

test('composeQuery: абсолютный номер дополняется до двух знаков', () => {
  assert.equal(
    composeQuery({ title: 'Dan Da Dan', kind: 'show', season: 1, episode: 3, absolute: 3 }),
    'Dan Da Dan 03'
  );
  assert.equal(
    composeQuery({ title: 'Dan Da Dan', kind: 'show', season: 2, episode: 8, absolute: 18 }),
    'Dan Da Dan 18'
  );
});

test('composeQuery: scope убирает номер серии или весь сезон', () => {
  const base: ComposeInput = { title: 'Mobland', kind: 'show', season: 2, episode: 8 };

  assert.equal(composeQuery(base), 'Mobland S02E08');
  assert.equal(composeQuery({ ...base, scope: 'season' }), 'Mobland S02');
  assert.equal(composeQuery({ ...base, scope: 'title' }), 'Mobland');
  assert.equal(composeQuery({ ...base, scope: 'title', year: 2024 }), 'Mobland');
});

test('composeQuery: абсолютный номер уступает scope', () => {
  const base: ComposeInput = { title: 'Dan Da Dan', kind: 'show', season: 1, episode: 3, absolute: 3 };

  assert.equal(composeQuery(base), 'Dan Da Dan 03');
  assert.equal(composeQuery({ ...base, scope: 'season' }), 'Dan Da Dan S01');
  assert.equal(composeQuery({ ...base, scope: 'title' }), 'Dan Da Dan');
});

test('composeQuery: includeYear включает год у сериалов и выключает у фильмов', () => {
  const show: ComposeInput = {
    title: 'Mobland',
    kind: 'show',
    season: 2,
    episode: 8,
    year: '2025'
  };
  assert.equal(composeQuery(show), 'Mobland S02E08');
  assert.equal(composeQuery({ ...show, includeYear: true }), 'Mobland 2025 S02E08');
  assert.equal(composeQuery({ ...show, includeYear: true, scope: 'season' }), 'Mobland 2025 S02');
  assert.equal(composeQuery({ ...show, includeYear: true, scope: 'title' }), 'Mobland 2025');
  assert.equal(composeQuery({ ...show, includeYear: true, absolute: 18 }), 'Mobland 2025 18');
  assert.equal(
    composeQuery({ title: 'Mobile Suit Gundam', kind: 'show', year: '1979', includeYear: true }),
    'Mobile Suit Gundam 1979'
  );
  // год уже в названии — не дублируется
  assert.equal(
    composeQuery({ title: 'Mobile Suit Gundam (1979)', kind: 'show', year: '1979', includeYear: true }),
    'Mobile Suit Gundam 1979'
  );
  // без известного года ничего лишнего не дописывается
  assert.equal(composeQuery({ ...show, year: undefined, includeYear: true }), 'Mobland S02E08');

  // у фильмов год включён по умолчанию, но его можно выключить
  assert.equal(
    composeQuery({ title: 'The Matrix', kind: 'movie', year: '1999', includeYear: false }),
    'The Matrix'
  );
  assert.equal(
    composeQuery({ title: 'The Matrix', kind: 'movie', year: '1999', includeYear: true }),
    'The Matrix 1999'
  );
});

test('normalizeTitle: без пунктуации и строчными', () => {
  assert.equal(normalizeTitle('Spider-Man: No Way Home'), 'spider man no way home');
  assert.equal(normalizeTitle('  «Слово»  пацана! '), 'слово пацана');
  assert.equal(normalizeTitle('Amélie'), 'amelie');
  assert.equal(normalizeTitle(''), '');
});
