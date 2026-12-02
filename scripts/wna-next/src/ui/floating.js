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

const openLists = new Set();

/** Закрыть все открытые плавающие списки (при закрытии окна скрипта). */
export function closeAllFloating() {
  for (const api of [...openLists]) api.close();
}

/**
 * @param {HTMLElement} list — список, который нужно показать
 * @param {HTMLElement} button — кнопка-якорь
 * @param {{ overlap?: number }} [config] — на сколько прижать список к кнопке
 * @returns {{ place: () => void, close: () => void }}
 */
export function floatList(list, button, { overlap = 0 } = {}) {
  let closed = false;

  const place = () => {
    if (closed) return;

    const rect = button.getBoundingClientRect();
    const width = Math.max(MIN_WIDTH, Math.round(rect.width));
    const below = window.innerHeight - rect.bottom - GAP - 8;
    const above = rect.top - GAP - 8;
    const upwards = below < SPACE_FOR_BELOW && above > below;

    list.style.width = width + 'px';
    list.style.left = Math.round(Math.min(rect.left, window.innerWidth - width - 8)) + 'px';
    list.style.maxHeight = Math.max(SPACE_FOR_BELOW, Math.floor(upwards ? above : below)) + 'px';
    list.style.top = upwards
      ? Math.round(rect.top - GAP - Math.min(list.scrollHeight || 0, above)) + 'px'
      : Math.round(rect.bottom + GAP - overlap) + 'px';
  };

  const close = () => {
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
