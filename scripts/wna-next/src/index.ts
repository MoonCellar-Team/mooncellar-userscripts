/**
 * Точка входа userscript. Собирается tsup в dist/wna-next.user.js:
 *   - стили вставляются один раз;
 *   - кнопки на карточках ставятся после загрузки DOM и держатся SPA-наблюдателем;
 *   - страница возврата PKCE-входа (`/oauth/callback`) только завершает вход.
 *
 * Скрипт стартует на `document-start`: страница возврата у Trakt — это 404,
 * и её нужно закрыть подсказкой до первой отрисовки, а не после неё.
 *
 * Настройки (адрес Jackett, API key) правятся шестерёнкой в окне скрипта,
 * отдельного GM-меню нет.
 */
import { injectStyles } from './ui/styles.ts';
import { watchCards } from './ui/card-button.ts';
import { handleAuthCallback } from './core/trakt-callback.ts';

function boot(): void {
  injectStyles();
  if (handleAuthCallback()) return;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => watchCards(), { once: true });
    return;
  }
  watchCards();
}

boot();
