/**
 * Кнопка на карточке Trakt.
 *
 * Trakt — Svelte SPA: карточки пересоздаются при навигации, классы хешируются.
 * Поэтому якорь — только href, а кнопка переустанавливается после каждой
 * мутации DOM (проверка идёт по наличию :scope > .tj-btn).
 */
import { buildQueryFromCard } from '../core/query.ts';
import { openPanel } from './panel.ts';
import { t } from '../i18n/index.ts';
import type { QueryInfo } from '../types.ts';

/**
 * Иконка запуска как в старом скрипте (sergeyhist/trakt-watch-now-alternative):
 * залитый треугольник Trakt `trakt-icon-play2-thick` на красной кнопке.
 * Там это был шрифт Trakt, здесь — свой SVG: на app.trakt.tv иконочный шрифт
 * старого сайта может быть не загружен, а глиф должен быть всегда.
 */
const PLAY_ICON = [
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">',
  '<path fill="currentColor" d="M9 6.6v10.8a1 1 0 0 0 1.53.85l8.4-5.4a1 1 0 0 0 0-1.7l-8.4-5.4A1 1 0 0 0 9 6.6Z"/>',
  '</svg>'
].join('');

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
  const root = cardRoot(anchor);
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

function attach(anchor: HTMLAnchorElement): boolean {
  // Svelte пересоздаёт детей карточки — если кнопку снесли, ставим заново
  if (anchor.querySelector(':scope > .tj-btn')) return false;
  if (!anchor.querySelector('img')) return false; // только постерные ссылки

  const info = cardInfo(anchor);
  if (!info || !info.q) return false;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tj-btn';
  button.innerHTML = PLAY_ICON;
  const caption = t('common.search', { q: info.q });
  button.title = caption;
  button.setAttribute('aria-label', caption);

  // радиус на шаг больше карточки: 4px — шаг сетки MoonCellar
  button.style.borderRadius = `${Math.round(cardRadius(anchor)) + 4}px`;

  button.addEventListener(
    'click',
    (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      // подпись с сезоном могла догрузиться после вставки кнопки — пересобираем
      const fresh = cardInfo(anchor) || info;
      openPanel(fresh, event.metaKey || event.ctrlKey ? 'sites' : 'jackett');
    },
    true
  );

  button.addEventListener('pointerdown', (event: Event) => event.stopPropagation(), true);

  if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';

  // левый верхний угол: правый занят нативным меню «…»
  anchor.appendChild(button);
  return true;
}

export function scan(): void {
  const links = document.querySelectorAll<HTMLAnchorElement>(TARGET);
  for (let i = 0; i < links.length; i++) attach(links[i]);
}

/** Наблюдает за SPA: карточки дорисовываются и пересоздаются при навигации. */
export function watchCards(): void {
  let scheduled = false;

  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;

    const run = (): void => {
      scheduled = false;
      scan();
    };

    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 700 });
    } else {
      window.setTimeout(run, 200);
    }
  };

  scan();
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
}
