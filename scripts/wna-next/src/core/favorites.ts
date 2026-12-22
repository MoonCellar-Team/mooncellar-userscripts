/**
 * Избранные сайты для вкладки «Сайты».
 *
 * Список глобальный, а не привязанный к названию: человек отмечает сайты,
 * которыми пользуется постоянно. Хранится в localStorage страницы Trakt рядом
 * с остальными ключами `wna-next:` и переживает перезагрузку.
 */
import { STORAGE_PREFIX } from './settings.ts';

export const FAVORITES_STORAGE_KEY = STORAGE_PREFIX + 'favorites';

/** Разбирает сохранённый список имён: мусор и повторы отбрасываются. */
export function parseFavorites(raw: string | null): string[] {
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const names: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const name = item.trim();
      if (name && !names.includes(name)) names.push(name);
    }
    return names;
  } catch {
    return [];
  }
}

export function loadFavorites(): string[] {
  try {
    return parseFavorites(localStorage.getItem(FAVORITES_STORAGE_KEY));
  } catch {
    // приватный режим или запрет storage — избранных нет до перезагрузки
    return [];
  }
}

export function saveFavorites(names: Iterable<string>): void {
  const unique: string[] = [];
  for (const value of names) {
    const name = String(value).trim();
    if (name && !unique.includes(name)) unique.push(name);
  }

  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    /* место кончилось — избранное проживёт до перезагрузки */
  }
}
