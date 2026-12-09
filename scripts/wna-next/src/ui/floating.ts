/**
 * Плавающий список для дропдаунов: рендерим в `document.body` и позиционируем
 * `fixed` от кнопки. Нужен потому, что окно скрипта фиксированной высоты и
 * поповер настроек обрезают абсолютные списки своим `overflow`.
 *
 * Позиция пересчитывается на скролл (включая скролл контейнеров), `resize` и
 * изменение размеров кнопки; если снизу мало места — список раскрывается вверх.
 */

const MIN_WIDTH = 160;
const GAP = 4;
const SPACE_FOR_BELOW = 140;

export interface FloatingApi {
  place: () => void;
  close: () => void;
}

const openLists = new Set<FloatingApi>();

/** Закрыть все открытые плавающие списки (при закрытии окна скрипта). */
export function closeAllFloating(): void {
  for (const api of [...openLists]) api.close();
}

export interface FloatOptions {
  /** Сколько списка наезжает на кнопку (у поля-селекта список прижат вплотную). */
  overlap?: number;
  /** Зазор между кнопкой и списком; у поповера он больше, чтобы панель читалась отдельно. */
  gap?: number;
  /** Минимальная ширина списка. */
  minWidth?: number;
}

export function floatList(
  list: HTMLElement,
  button: HTMLElement,
  { overlap = 0, gap = GAP, minWidth = MIN_WIDTH }: FloatOptions = {}
): FloatingApi {
  let closed = false;

  const place = (): void => {
    if (closed) return;

    const rect = button.getBoundingClientRect();
    const width = Math.max(minWidth, Math.round(rect.width));
    const below = window.innerHeight - rect.bottom - gap - 8;
    const above = rect.top - gap - 8;
    const upwards = below < SPACE_FOR_BELOW && above > below;

    list.style.width = width + 'px';
    list.style.left = Math.round(Math.min(rect.left, window.innerWidth - width - 8)) + 'px';
    list.style.maxHeight = Math.max(SPACE_FOR_BELOW, Math.floor(upwards ? above : below)) + 'px';
    list.style.top = upwards
      ? Math.round(rect.top - gap - Math.min(list.scrollHeight || 0, above)) + 'px'
      : Math.round(rect.bottom + gap - overlap) + 'px';
  };

  const close = (): void => {
    if (closed) return;
    closed = true;
    openLists.delete(api);
    window.removeEventListener('scroll', place, true);
    window.removeEventListener('resize', place);
    if (observer) observer.disconnect();
  };

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
  if (observer) observer.observe(button);

  if (!list.classList.contains('tjx-dd__list--portal')) {
    list.classList.add('tjx-dd__list--portal');
  }
  document.body.appendChild(list);
  list.hidden = false;

  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);

  place();
  requestAnimationFrame(() => {
    place();
    requestAnimationFrame(place);
  });

  const api = { place, close };
  openLists.add(api);
  return api;
}
