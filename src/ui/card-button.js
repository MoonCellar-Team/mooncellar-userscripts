/**
 * Кнопка на карточке Trakt.
 *
 * Trakt — Svelte SPA: карточки пересоздаются при навигации, классы хешируются.
 * Поэтому якорь — только href, а кнопка переустанавливается после каждой
 * мутации DOM (проверка идёт по наличию :scope > .tj-btn).
 */
import { buildQueryFromCard } from '../core/query.js';
import { openPanel } from './panel.js';

export const TARGET = 'a[href*="/shows/"], a[href*="/movies/"]';

/** Ближайший к ссылке блок карточки — до сетки карточек. */
function cardRoot(anchor) {
  let node = anchor.parentElement;

  for (let depth = 0; depth < 5 && node && node !== document.body; depth++) {
    if (node.querySelectorAll(TARGET).length > 1) break; // дошли до сетки
    if (node.querySelector('h1, h2, h3, h4, h5')) return node;
    node = node.parentElement;
  }

  return anchor.parentElement || anchor;
}

/** Видимый заголовок: alt постера, иначе ближайший h1–h5. */
export function visibleTitle(anchor) {
  const image = anchor.querySelector('img[alt]');
  if (image && image.alt && image.alt.trim().length > 1) return image.alt.trim();

  const root = cardRoot(anchor);
  const heading = root && root.querySelector('h1, h2, h3, h4, h5');
  return heading ? heading.textContent.trim() : '';
}

/**
 * Запрос по всей карточке: собственный href постерной ссылки, ссылки карточки,
 * текст подписи («S2 · E8 …»). См. buildQueryFromCard.
 */
function cardInfo(anchor) {
  const root = cardRoot(anchor);
  const cardHrefs = [];

  if (root) {
    const links = root.querySelectorAll(TARGET);
    for (let i = 0; i < links.length; i++) {
      if (links[i].href) cardHrefs.push(links[i].href);
    }
  }

  return buildQueryFromCard({
    href: anchor.href,
    visible: visibleTitle(anchor),
    cardText: root ? root.textContent : '',
    cardHrefs
  });
}

function attach(anchor) {
  // Svelte пересоздаёт детей карточки — если кнопку снесли, ставим заново
  if (anchor.querySelector(':scope > .tj-btn')) return false;
  if (!anchor.querySelector('img')) return false; // только постерные ссылки

  const info = cardInfo(anchor);
  if (!info || !info.q) return false;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tj-btn';
  button.textContent = '⇩';
  button.title = 'Search: ' + info.q;

  button.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      // подпись с сезоном могла догрузиться после вставки кнопки — пересобираем
      const fresh = cardInfo(anchor) || info;
      openPanel(fresh, event.metaKey || event.ctrlKey ? 'sites' : 'jackett');
    },
    true
  );

  button.addEventListener('pointerdown', (event) => event.stopPropagation(), true);

  if (getComputedStyle(anchor).position === 'static') anchor.style.position = 'relative';

  // левый верхний угол: правый занят нативным меню «…»
  anchor.appendChild(button);
  return true;
}

export function scan() {
  const links = document.querySelectorAll(TARGET);
  for (let i = 0; i < links.length; i++) attach(links[i]);
}

/** Наблюдает за SPA: карточки дорисовываются и пересоздаются при навигации. */
export function watchCards() {
  let scheduled = false;

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;

    const run = () => {
      scheduled = false;
      scan();
    };

    if (window.requestIdleCallback) {
      requestIdleCallback(run, { timeout: 700 });
    } else {
      setTimeout(run, 200);
    }
  };

  scan();
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
}
