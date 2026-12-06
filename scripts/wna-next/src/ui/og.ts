/**
 * «OG Redux» (og.trakt.tv) — классический Trakt поверх Svelte.
 *
 * Интерфейс другая команда Trakt собрала заново: карточки снова лежат сеткой,
 * под постером — полоса `.quick-icons` с «просмотрено / список / watch now /
 * оценка», а на странице тайтла постер стоит отдельным блоком
 * `.summary-poster`. Классы снова содержательные, поэтому здесь можно
 * опираться не только на href, но и на эти роли — в отличие от app.trakt.tv,
 * где всё хешировано.
 *
 * Модуль ничего не решает про запрос: он только находит места, куда и откуда
 * вешать кнопку. Запрос по-прежнему собирает core/query.ts.
 */

/**
 * Карточка OG — ближайший `<article>` с постером, а у крупной карточки-героя
 * на странице чарта — `.chart-hero`. На app.trakt.tv таких элементов нет,
 * там вернётся null и сработает прежняя логика с постерной ссылкой.
 *
 * Полосу `.quick-icons` требуем только как признак сетки новинок и истории.
 * В календаре (`og.trakt.tv/calendars/…`) карточка — тот же `<article>` с
 * `.fanart`, но полосы у неё нет: ряд с «просмотрено / список / watch now»
 * лежит отдельным блоком ниже по разметке. Требовать полосу значило бы
 * оставить календарь на старой кнопке в углу, поэтому проверяем постер.
 */
export function ogCard(anchor: Element): HTMLElement | null {
  const card = anchor.closest('article, .chart-hero');
  if (!card || !card.querySelector('.poster-wrapper, .fanart, .art')) return null;
  return card as HTMLElement;
}

/**
 * Заголовок карточки OG. На fanart-карточке название нарисовано логотипом
 * (`img.trimmed-logo[alt="Clayface"]`), на карточке истории — обычным текстом
 * в `.titles-link h3`. Alt самого постера пустой, поэтому прежний
 * `visibleTitle` тут названия не находит.
 */
export function ogTitle(card: Element): string {
  const logo = card.querySelector<HTMLImageElement>('.titles-link img[alt], img.trimmed-logo[alt]');
  const alt = logo ? logo.alt.trim() : '';
  if (alt.length > 1) return alt;

  // В карточке истории `.titles-link` держит и `h3` с названием, и `span.subtitle`
  // с датой просмотра — берём только заголовок, иначе дата уедет в запрос.
  // Ищем строго внутри `.titles`: в полосе quick-icons живёт собственный диалог
  // watched с заголовком «When did you watch this?», и голый `h3` ловит его.
  const heading = card.querySelector('.titles h3, .titles-link h3');
  const title = heading ? (heading.textContent || '').replace(/\s+/g, ' ').trim() : '';
  if (title.length > 1) return title;

  const titles = card.querySelector('.titles');
  const text = titles ? (titles.textContent || '').replace(/\s+/g, ' ').trim() : '';
  return text.length > 1 ? text : '';
}

/**
 * Клетка, в которую встаёт кнопка: сам постер. Как `.alternative-watch`
 * старого скрипта — тёмная полупрозрачная плашка в правом нижнем углу
 * постера, вплотную над полосой quick-icons, с play-глифом. Оборачивающий
 * элемент, а не ссылка: на OG постер кликабелен (`a.poster`, `a.image-link`),
 * а вложенная в ссылку кнопка — невалидный HTML. У крупной карточки-героя
 * вместо постера — фоновая картинка `.art`.
 */
export function ogButtonBox(card: Element): HTMLElement | null {
  const box =
    card.querySelector<HTMLElement>('.poster-wrapper, .fanart') ||
    card.querySelector<HTMLElement>('.art') ||
    card.querySelector<HTMLElement>('.summary-poster');
  if (box) return box;

  const link = card.querySelector('a');
  return link ? (link.parentElement as HTMLElement | null) : null;
}

/**
 * Кнопка «Watch Now» в расписании на дашборде (`article.card` в `.schedule`).
 * У такой карточки нет ни постера-обёртки, ни полосы quick-icons: постер — это
 * голый `img.poster`, а рядом с ним нативная кнопка, которая открывает окно
 * Trakt. Наша кнопка встаёт вторым рядом с ней, поэтому возвращаем саму
 * нативную кнопку — по ней и находим карточку.
 */
export function ogWatchNow(card: Element): HTMLElement | null {
  return card.querySelector<HTMLElement>('button.watch-now');
}

/** Постер страницы тайтла OG (`.summary-poster`), если он есть. */
export function ogPoster(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.summary-poster');
}

