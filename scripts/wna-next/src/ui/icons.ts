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
