/**
 * Кнопка на карточке Trakt.
 *
 * Trakt — Svelte SPA: карточки пересоздаются при навигации, классы хешируются.
 * Поэтому якорь — только href, а кнопка переустанавливается после каждой
 * мутации DOM (проверка идёт по наличию :scope > .tj-btn).
 */
import { buildQueryFromCard } from '../core/query.ts';
import { openPanel } from './panel.ts';
import { syncPageButton } from './page-button.ts';
import { ogButtonBox, ogCard, ogSchedulePoster, ogTitle } from './og.ts';
import { inSearchUI } from './trakt-selectors.ts';
import { t } from '../i18n/index.ts';
import type { QueryInfo } from '../types.ts';

/** Иконка запуска как в старом скрипте: залитый треугольник Trakt. */
import { PLAY_ICON } from './icons.ts';

export const TARGET = 'a[href*="/shows/"], a[href*="/movies/"]';

/** Ближайший к ссылке блок карточки — до сетки карточек. */
function cardRoot(anchor: Element): Element {
  let node: Element | null = anchor.parentElement;

  for (let depth = 0; depth < 5 && node && node !== document.body; depth++) {
    if (node.querySelectorAll(TARGET).length > 1) break; // дошли до сетки
    if (node.querySelector('h1, h2, h3, h4, h5')) return node;
    node = node.parentElement;
  }

  return anchor.parentElement || anchor;
}

/** Видимый заголовок: alt постера, иначе ближайший h1–h5. */
export function visibleTitle(anchor: Element): string {
  // OG кладёт название в логотип-картинку внутри .titles-link, а не в alt постера
  const card = ogCard(anchor);
  if (card) {
    const title = ogTitle(card);
    if (title) return title;
  }

  const image = anchor.querySelector<HTMLImageElement>('img[alt]');
  if (image && image.alt && image.alt.trim().length > 1) return image.alt.trim();

  const root = cardRoot(anchor);
  const heading = root ? root.querySelector('h1, h2, h3, h4, h5') : null;
  return heading ? (heading.textContent || '').trim() : '';
}

/**
 * Запрос по всей карточке: собственный href постерной ссылки, ссылки карточки,
 * текст подписи («S2 · E8 …»). См. buildQueryFromCard.
 */
function cardInfo(anchor: HTMLAnchorElement): QueryInfo | null {
  // на OG границей карточки служит <article>, его ссылок хватает для href
  // в расписании на дашборде ссылка стоит на названии, а сезон и серия — в
  // соседней ссылке карточки, поэтому корнем берём `<article>`, а не её предка
  const root = ogCard(anchor) || anchor.closest('article') || cardRoot(anchor);
  const cardHrefs: string[] = [];

  if (root) {
    const links = root.querySelectorAll(TARGET);
    for (let i = 0; i < links.length; i++) {
      const link = links[i] as HTMLAnchorElement;
      if (link.href) cardHrefs.push(link.href);
    }
  }

  return buildQueryFromCard({
    href: anchor.href,
    visible: visibleTitle(anchor),
    cardText: root ? root.textContent || '' : '',
    cardHrefs
  });
}

/** Радиус карточки: постер-ссылка, иначе ближайший предок со скруглением. */
function cardRadius(node: Element | null): number {
  let current = node;

  for (let depth = 0; depth < 4 && current && current !== document.body; depth++) {
    const radius = parseFloat(getComputedStyle(current).borderTopLeftRadius);
    if (radius > 0) return radius;
    current = current.parentElement;
  }

  return 8; // --wna-radius-lg, если у карточки ничего не нашлось
}

/** Общая часть кнопки: play-глиф, подпись, обработчики и запрет всплытия. */
function prepare(anchor: HTMLAnchorElement, info: QueryInfo): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = PLAY_ICON;

  const caption = t('common.search', { q: info.q });
  button.title = caption;
  button.setAttribute('aria-label', caption);

  button.addEventListener(
    'click',
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      // подпись с сезоном могла догрузиться после вставки кнопки — пересобираем
      const fresh = cardInfo(anchor) || info;
      openPanel(fresh, event.metaKey || event.ctrlKey ? 'sites' : undefined);
    },
    true
  );

  button.addEventListener('pointerdown', (event: Event) => event.stopPropagation(), true);

  return button;
}

/**
 * OG: кнопка — плашка в правом нижнем углу постера, вплотную над полосой
 * quick-icons, как `.alternative-watch` старого скрипта. Одна на карточку:
 * у OG-карточки две ссылки (постер и название), иначе кнопка задвоилась бы.
 */
function attachPoster(anchor: HTMLAnchorElement, card: HTMLElement): boolean {
  const box = ogButtonBox(card);
  if (!box) return false;
  if (card.querySelector('.tj-btn')) return false;

  const info = cardInfo(anchor);
  if (!info || !info.q) return false;

  const button = prepare(anchor, info);
  button.className = 'tj-btn tj-poster-btn';

  if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
  box.appendChild(button);
  return true;
}

/**
 * Расписание на дашборде OG: карточка — `article.card` с голым `img.poster`
 * и нативной кнопкой «Watch Now». Плашку туда не поставить (постера-обёртки
 * нет), поэтому наша кнопка встаёт вторым рядом с нативной — справа от неё.
 */
function attachSchedule(anchor: HTMLAnchorElement, card: HTMLElement): boolean {
  const poster = ogSchedulePoster(card);
  if (!poster) return false;
  if (card.querySelector('.tj-btn')) return false;

  const info = cardInfo(anchor);
  if (!info || !info.q) return false;

  // постера-обёртки в расписании нет — оборачиваем картинку, чтобы оверлею было
  // к чему прилипнуть и на что реагировать наведением
  let holder = poster.parentElement;
  if (!holder || !holder.classList.contains('tj-poster-holder')) {
    const wrap = document.createElement('div');
    wrap.className = 'tj-poster-holder';
    poster.before(wrap);
    wrap.appendChild(poster);
    holder = wrap;
  }

  const button = prepare(anchor, info);
  button.className = 'tj-btn tj-poster-overlay tj-card-overlay';
  holder.appendChild(button);
  return true;
}

function attach(anchor: HTMLAnchorElement): boolean {
  // поиск Trakt (страница, палитра, панель): строки выдачи — не карточки
  if (inSearchUI(anchor)) return false;

  const card = ogCard(anchor);
  if (card) return attachPoster(anchor, card);

  // расписание на дашборде: постер — голый img.poster, обёртки нет
  const article = anchor.closest<HTMLElement>('article');
  if (article && ogSchedulePoster(article)) return attachSchedule(anchor, article);

  // на странице тайтла OG постер — отдельный блок, и кнопку там рисует
  // page-button полосой поверх него; второй, угловой, тут не нужен.
  // На странице эпизода постер обёрнут ссылкой, поэтому блок ищется в обе стороны
  if (anchor.closest('.summary-poster') || anchor.querySelector('.summary-poster')) return false;

  // Svelte пересоздаёт детей карточки — если кнопку снесли, ставим заново
  if (anchor.querySelector(':scope > .tj-btn')) return false;
  if (!anchor.querySelector('img')) return false; // только постерные ссылки

  const info = cardInfo(anchor);
  if (!info || !info.q) return false;

  const button = prepare(anchor, info);
  button.className = 'tj-btn';

  // радиус на шаг больше карточки: 4px — шаг сетки MoonCellar
  button.style.borderRadius = `${Math.round(cardRadius(anchor)) + 4}px`;

  if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';

  // левый верхний угол: правый занят нативным меню «…»
  anchor.appendChild(button);
  return true;
}

export function scan(): void {
  const links = document.querySelectorAll<HTMLAnchorElement>(TARGET);
  for (let i = 0; i < links.length; i++) attach(links[i]);
}

/**
 * Наблюдает за SPA: карточки дорисовываются и пересоздаются при навигации,
 * кнопка на странице тайтла ставится и снимается по адресу.
 */
export function watchCards(): void {
  let scheduled = false;

  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;

    const run = (): void => {
      scheduled = false;
      scan();
      syncPageButton();
    };

    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 700 });
    } else {
      window.setTimeout(run, 200);
    }
  };

  scan();
  syncPageButton();
  // кнопку на странице тайтла ставим сразу, без ожидания idle: она дешёвая
  // (один buildQuery и один querySelector) и нужна даже когда карточки не менялись
  new MutationObserver(() => {
    syncPageButton();
    schedule();
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('popstate', syncPageButton);
}
