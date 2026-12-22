/**
 * Иконки кнопок: SVG-строки для статической разметки и элементов панели.
 *
 * Держим их вместе, чтобы кнопки карточки и панели рисовали один и тот же
 * глиф. Строки статические (никакого внешнего текста), поэтому вставляются
 * через `innerHTML`/строку разметки — это не пользовательские данные.
 */

/** Залитый треугольник Trakt (`trakt-icon-play2-thick`) на кнопке карточки. */
export const PLAY_ICON = [
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">',
  '<path fill="currentColor" d="M9 6.6v10.8a1 1 0 0 0 1.53.85l8.4-5.4a1 1 0 0 0 0-1.7l-8.4-5.4A1 1 0 0 0 9 6.6Z"/>',
  '</svg>'
].join('');

/** Две наложенные рамки — «скопировать ссылку». */
export const COPY_ICON = [
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"',
  ' stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/>',
  '<path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>'
].join('');

/** Стрелка вниз с полкой — «скачать». */
export const DOWNLOAD_ICON = [
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"',
  ' stroke-linejoin="round"><path d="M12 4v11"/>',
  '<path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>'
].join('');

/** Стрелка вверх с полкой — «отправить в TorrServer». */
export const UPLOAD_ICON = [
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"',
  ' stroke-linejoin="round"><path d="M12 16V5"/>',
  '<path d="m7 10 5-5 5 5"/><path d="M5 20h14"/></svg>'
].join('');

/** Корзина — «удалить из TorrServer». */
export const TRASH_ICON = [
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"',
  ' stroke-linejoin="round"><path d="M4 7h16"/>',
  '<path d="M10 11v6M14 11v6"/>',
  '<path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/>',
  '<path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/></svg>'
].join('');

/** Сетка из четырёх ячеек — вкладка Jackett в рейке. */
export const GRID_ICON = [
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="1.7">',
  '<rect x="4" y="4" width="6" height="6" rx="1.3"/>',
  '<rect x="14" y="4" width="6" height="6" rx="1.3"/>',
  '<rect x="4" y="14" width="6" height="6" rx="1.3"/>',
  '<rect x="14" y="14" width="6" height="6" rx="1.3"/></svg>'
].join('');

/** Папка — вкладка локальных файлов в рейке. */
export const FOLDER_ICON = [
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">',
  '<path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h3l2 2h7a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5v-9Z"/></svg>'
].join('');

/** Глобус — вкладка сайтов в рейке. */
export const GLOBE_ICON = [
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"',
  ' stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/>',
  '<path d="M3.8 12h16.4M12 3.5c2.2 2.3 3.3 5.2 3.3 8.5s-1.1 6.2-3.3 8.5c-2.2-2.3-3.3-5.2-3.3-8.5S9.8 5.8 12 3.5Z"/></svg>'
].join('');

/** Шестерёнка — настройки внизу рейки. */
export const GEAR_ICON = [
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"',
  ' stroke-linejoin="round"><circle cx="12" cy="12" r="3"/>',
  '<path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06-2.87 2.87-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4.06v-.09A1.7 1.7 0 0 0 8.8 19.35a1.7 1.7 0 0 0-1.87.34l-.06.06-2.87-2.87.06-.06A1.7 1.7 0 0 0 4.4 15a1.7 1.7 0 0 0-1.56-1.03H2.75v-4.06h.09A1.7 1.7 0 0 0 4.4 8.8a1.7 1.7 0 0 0-.34-1.87l-.06-.06L6.87 4l.06.06a1.7 1.7 0 0 0 1.87.34A1.7 1.7 0 0 0 9.83 2.84V2.75h4.06v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34L16.85 4l2.87 2.87-.06.06a1.7 1.7 0 0 0-.34 1.87 1.7 1.7 0 0 0 1.56 1.03H21v4.06h-.09A1.7 1.7 0 0 0 19.4 15Z"/></svg>'
].join('');

const HEART_PATH =
  'M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1Z';

/** Сердечко — добавить сайт в избранное. */
export const HEART_ICON = [
  '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false"',
  ' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">',
  '<path d="' + HEART_PATH + '"/></svg>'
].join('');

/** Закрашенное сердечко — сайт уже в избранном. */
export const HEART_FILLED_ICON = [
  '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false"',
  ' fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">',
  '<path d="' + HEART_PATH + '"/></svg>'
].join('');
