/**
 * Точка входа userscript. Собирается esbuild в dist/wna-next.user.js:
 *   - стили вставляются один раз;
 *   - меню настроек регистрируется сразу (пока страница грузится);
 *   - кнопки на карточках ставятся после загрузки DOM и держатся SPA-наблюдателем.
 */
import { state, setBase, setKey } from './core/settings.js';
import { openDashboard } from './core/jackett.js';
import { injectStyles } from './ui/styles.js';
import { toast } from './ui/toast.js';
import { watchCards } from './ui/card-button.js';

function registerMenus() {
  if (typeof GM_registerMenuCommand !== 'function') return;

  GM_registerMenuCommand('Jackett: адрес сервера…', () => {
    const value = prompt('Адрес Jackett (без слэша в конце):', state.base);
    if (!value) return;
    setBase(value);
    toast('Адрес: ' + state.base);
  });

  GM_registerMenuCommand('Jackett: API key…', () => {
    const value = prompt('API key Jackett (Настройки → API Key):', state.key);
    if (value === null) return; // «Отмена» — ничего не трогаем
    setKey(value);
    toast(value.trim() ? 'Ключ сохранён' : 'Ключ очищен');
  });

  GM_registerMenuCommand('Jackett: открыть дашборд', openDashboard);
}

function boot() {
  injectStyles();
  registerMenus();
  watchCards();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
