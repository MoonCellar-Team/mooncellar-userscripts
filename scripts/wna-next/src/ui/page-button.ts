/**
 * Кнопка запуска на странице тайтла Trakt (`/movies/<slug>`, `/shows/<slug>`).
 *
 * На карточке якорем служит постерная ссылка (card-button.ts), а на странице
 * фильма/сериала постер — обычный `<img>` без ссылки, поэтому там кнопка не
 * появлялась. Классы Trakt хешированы, зато alt постера подписан самим
 * названием (`"Steps" poster`): по нему и находим контейнер постера.
 * Если постера на странице нет, кнопка становится плавающей в углу.
 */
import { buildQuery, cleanTitle, normalizeTitle } from '../core/query.ts';
import { openPanel } from './panel.ts';
import { t } from '../i18n/index.ts';
import { PLAY_ICON } from './icons.ts';
import type { QueryInfo } from '../types.ts';

const CLASS = 'tj-btn tj-page-btn';

/** Запрос по адресу страницы; h1 уточняет пунктуацию названия. */
function pageInfo(): QueryInfo | null {
  const base = buildQuery(location.pathname);
  if (!base || !base.q) return null;

  const heading = (document.querySelector('h1')?.textContent || '').trim();
  // h1 может быть заголовком вкладки («Comments»), поэтому берём его, только
  // если он совпадает с названием из slug без пунктуации
  if (!heading || normalizeTitle(heading) !== normalizeTitle(base.title)) return base;

  return buildQuery(location.pathname, heading) || base;
}

/** Контейнер постера: картинка с alt названия, не ссылка и не вкладка окна. */
function posterHost(title: string): HTMLElement | null {
  const images = document.querySelectorAll<HTMLImageElement>('img[alt]');

  for (let i = 0; i < images.length; i++) {
    const image = images[i];
    if (!image.alt || image.closest('a, .tjx-modal')) continue;
    if (normalizeTitle(cleanTitle(image.alt)) !== normalizeTitle(title)) continue;

    const box = image.getBoundingClientRect();
    // постер вертикальный: широкую картинку (фон/кадр) пропускаем
    if (box.height > 0 && box.width / box.height > 0.9) continue;

    if (image.parentElement) return image.parentElement;
  }

  return null;
}

function mount(info: QueryInfo, key: string): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = CLASS;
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

  const host = posterHost(info.title);
  if (host) {
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.appendChild(button);
    return;
  }

  button.classList.add('tj-fab');
  document.body.appendChild(button);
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
  mount(info, key);
}
