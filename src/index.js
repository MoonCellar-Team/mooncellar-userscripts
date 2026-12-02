/**
 * Точка входа userscript. Собирается esbuild в dist/wna-next.user.js:
 *   - стили вставляются один раз;
 *   - кнопки на карточках ставятся после загрузки DOM и держатся SPA-наблюдателем.
 *
 * Настройки (адрес Jackett, API key) правятся шестерёнкой в окне скрипта,
 * отдельного GM-меню нет.
 */
import { injectStyles } from './ui/styles.js';
import { watchCards } from './ui/card-button.js';

function boot() {
  injectStyles();
  watchCards();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
