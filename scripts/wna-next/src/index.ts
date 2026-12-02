/**
 * Точка входа userscript. Собирается tsup в dist/wna-next.user.js:
 *   - стили вставляются один раз;
 *   - кнопки на карточках ставятся после загрузки DOM и держатся SPA-наблюдателем.
 *
 * Настройки (адрес Jackett, API key) правятся шестерёнкой в окне скрипта,
 * отдельного GM-меню нет.
 */
import { injectStyles } from './ui/styles.ts';
import { watchCards } from './ui/card-button.ts';

function boot(): void {
  injectStyles();
  watchCards();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
