/**
 * Кнопка запуска на странице тайтла Trakt (`/movies/<slug>`, `/shows/<slug>`,
 * `/shows/<slug>/seasons/<s>/episodes/<e>`).
 *
 * На карточке якорем служит постерная ссылка (card-button.ts), а на странице
 * тайтла постер — отдельная картинка. Классы app.trakt.tv хешированы, зато alt
 * постера подписан самим названием (`"Tulsa King"`, `"Steps" poster`): по нему
 * и находим контейнер постера. Постер там лежит внутри ссылки на Watch Now,
 * поэтому кнопка ставится в родителя ссылки, а не внутрь неё.
 *
 * У «OG Redux» (og.trakt.tv) постер лежит в `.summary-poster`, а alt несёт год
 * или сезон (`"Clayface (2026)"`, `"Abbott Elementary: Season 1"`).
 *
 * На обоих интерфейсах кнопка — полупрозрачный оверлей на весь постер с крупным
 * play-глифом по центру, появляется при наведении (как
 * `.alternative-watch-action-mobile` старого скрипта). Если постера на странице
 * нет, кнопка становится плавающей в углу.
 */
import { buildQuery, cleanTitle, normalizeTitle } from '../core/query.ts';
import { openPanel } from './panel.ts';
import { ogPoster } from './og.ts';
import { inSearchUI } from './trakt-selectors.ts';
import { t } from '../i18n/index.ts';
import { PLAY_ICON } from './icons.ts';
import type { QueryInfo } from '../types.ts';

const CLASS = 'tj-btn tj-page-btn';

const RE_HEADING_YEAR = /\s+\(?((?:19|20)\d{2})\)?$/;

/** Запрос по адресу страницы; h1 уточняет пунктуацию названия и год сериала. */
function pageInfo(): QueryInfo | null {
  const base = buildQuery(location.pathname);
  if (!base || !base.q) return null;

  const heading = (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim();
  if (!heading) return base;

  // h1 может быть заголовком вкладки («Comments»), поэтому берём его, только
  // если он совпадает с названием из slug без пунктуации (с учётом года рядом,
  // как «Mobile Suit Gundam 1979» на og.trakt.tv)
  if (normalizeTitle(heading) === normalizeTitle(base.title)) {
    return buildQuery(location.pathname, heading) || base;
  }

  const yearMatch = RE_HEADING_YEAR.exec(heading);
  const withoutYear = yearMatch ? heading.slice(0, yearMatch.index).trim() : '';
  if (!withoutYear || normalizeTitle(withoutYear) !== normalizeTitle(base.title)) return base;

  const refined = buildQuery(location.pathname, withoutYear) || base;
  return !refined.year && yearMatch ? { ...refined, year: yearMatch[1] } : refined;
}

/**
 * Контейнер постера на app.trakt.tv: картинка с alt названия, вертикальная
 * и не из окна скрипта. Постер там обёрнут в ссылку на Watch Now, поэтому
 * кнопка ставится в родителя ссылки — иначе она оказалась бы внутри `<a>`.
 */
function appPoster(title: string): HTMLElement | null {
  const images = document.querySelectorAll<HTMLImageElement>('img[alt]');

  for (let i = 0; i < images.length; i++) {
    const image = images[i];
    if (!image.alt || image.closest('.tjx-modal') || inSearchUI(image)) continue;
    if (normalizeTitle(cleanTitle(image.alt)) !== normalizeTitle(title)) continue;

    const box = image.getBoundingClientRect();
    // постер вертикальный: широкую картинку (фон/кадр) пропускаем
    if (box.height > 0 && box.width / box.height > 0.9) continue;

    const link = image.closest('a');
    const host = link ? link.parentElement : image.parentElement;
    if (host) return host;
  }

  return null;
}

function createButton(info: QueryInfo, key: string, className: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.key = key;
  button.innerHTML = PLAY_ICON;

  const caption = t('common.search', { q: info.q });
  button.title = caption;
  button.setAttribute('aria-label', caption);

  button.addEventListener('click', (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    openPanel(info, event.metaKey || event.ctrlKey ? 'sites' : undefined);
  });

  // под оверлеем бывает ссылка на сезон: средний клик не должен её открывать
  button.addEventListener('auxclick', (event: MouseEvent) => event.preventDefault());

  return button;
}

/** Постера нет — кнопка плавает в правом нижнем углу окна. */
function mountFloating(info: QueryInfo, key: string): void {
  const button = createButton(info, key, CLASS);
  button.classList.add('tj-fab');
  document.body.appendChild(button);
}

/**
 * Оверлей на весь постер с крупным play-глифом, виден при наведении.
 * Живёт в контейнере постера (`.summary-poster` на OG, родитель постерной
 * ссылки на app.trakt.tv), поэтому перекрывает ровно картинку и реагирует
 * на наведение по всему постеру. На устройствах без hover (`(hover: none)`)
 * показан всегда.
 */
function mountPosterOverlay(info: QueryInfo, key: string, poster: HTMLElement): void {
  const button = createButton(info, key, `${CLASS} tj-poster-overlay`);
  const caption = t('common.watchNow');
  button.title = caption;
  button.setAttribute('aria-label', caption);

  if (getComputedStyle(poster).position === 'static') poster.style.position = 'relative';
  poster.appendChild(button);

  const show = (): void => button.classList.add('is-shown');
  const hide = (): void => button.classList.remove('is-shown');

  poster.addEventListener('pointerenter', show);
  poster.addEventListener('pointerleave', hide);
  poster.addEventListener('focusin', show);
  poster.addEventListener('focusout', hide);

  // тач-устройства: hover нет, кнопку не спрятать
  if (window.matchMedia('(hover: none)').matches) show();
}

/** Ставит кнопку на странице тайтла и снимает её при уходе на список. */
export function syncPageButton(): void {
  const info = pageInfo();
  const existing = document.querySelector<HTMLButtonElement>('.tj-page-btn');

  if (!info) {
    existing?.remove();
    return;
  }

  const key = `${location.pathname}|${info.q}`;
  if (existing && existing.dataset.key === key) return;

  existing?.remove();

  const poster = ogPoster() || appPoster(info.title);
  if (poster) {
    mountPosterOverlay(info, key, poster);
    return;
  }

  mountFloating(info, key);
}
