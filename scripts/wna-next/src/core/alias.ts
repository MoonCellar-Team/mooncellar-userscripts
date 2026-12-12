/**
 * Память названия: какое название пользователь выбрал или ввёл для сериала
 * или фильма. Хранится в localStorage по ключу вида `show:mobland`, чтобы
 * следующее открытие карточки начиналось с него, а не с названия из Trakt.
 *
 * Правка названия — решение человека, поэтому не сбрасываем её никогда;
 * ограничиваем только число записей, чтобы хранилище не росло бесконечно.
 */
import { stripEpisodeMark } from './query.ts';

const ALIAS_KEY = 'wna-next:aliases';

// сколько названий помним; старые вытесняются первыми (порядок вставки)
const ALIAS_LIMIT = 300;

type AliasStore = Record<string, string>;

function readStore(): AliasStore {
  try {
    const raw = localStorage.getItem(ALIAS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as AliasStore;
  } catch {
    // испорченное значение равносильно пустой памяти: не роняем окно
    return {};
  }
}

/** Сохранённое название для карточки; пустая строка — названия не запоминали. */
export function loadAlias(viewId: string): string {
  const value = readStore()[viewId];
  // старое значение могло сохранить запрос с серией («Show S01E10») — чиним на чтении
  return typeof value === 'string' ? stripEpisodeMark(value) : '';
}

/** Запоминает название для карточки; пустое значение не записывает. */
export function saveAlias(viewId: string, value: string): void {
  const title = stripEpisodeMark(String(value || ''));
  if (!title) return;

  const store = readStore();
  // удаляем и вставляем заново: свежая запись встаёт в конец очереди вытеснения
  delete store[viewId];
  store[viewId] = title;

  const keys = Object.keys(store);
  for (const key of keys.slice(0, Math.max(0, keys.length - ALIAS_LIMIT))) {
    delete store[key];
  }

  try {
    localStorage.setItem(ALIAS_KEY, JSON.stringify(store));
  } catch {
    // переполнение хранилища: название останется в памяти текущей вкладки
  }
}
