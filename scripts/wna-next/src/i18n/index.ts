/**
 * i18n: каталоги сообщений, t()/tp(), выбор языка.
 *
 * Правила:
 *   - исходный язык — английский; если ключа нет в выбранном языке, берётся
 *     английский, если нет и там — возвращается сам ключ (видно в UI, что забыли);
 *   - язык по умолчанию английский, настройка браузера не учитывается:
 *     публичный userscript показывает английский, остальное — по выбору;
 *   - выбор живёт в localStorage рядом с остальными настройками
 *     (`wna-next:lang`), поэтому сбрасывается вместе с ними;
 *   - `{name}` — подстановка, `key.one/.few/.many/.other` — формы числа
 *     по Intl.PluralRules для текущего языка (tp()).
 */
import { STORAGE_PREFIX } from '../core/settings.ts';
import en from './en.ts';
import ru from './ru.ts';

export interface Language {
  code: string;
  name: string;
  messages: Record<string, string>;
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', messages: en },
  { code: 'ru', name: 'Русский', messages: ru }
];

export const DEFAULT_LANG = 'en';

const STORAGE_KEY = STORAGE_PREFIX + 'lang';
const catalogs = new Map<string, Record<string, string>>(
  LANGUAGES.map((item) => [item.code, item.messages])
);

function storedLang(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

const stored = storedLang();
let lang: string = stored && catalogs.has(stored) ? stored : DEFAULT_LANG;

export function getLang(): string {
  return lang;
}

/** Список для выпадающего списка: [{ code, name }]. */
export function availableLangs(): { code: string; name: string }[] {
  return LANGUAGES.map(({ code, name }) => ({ code, name }));
}

/** Неизвестный код игнорируется — язык не меняется. */
export function setLang(code: string): boolean {
  if (!catalogs.has(code)) return false;

  lang = code;

  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // приватный режим: язык проживёт до перезагрузки
  }

  return true;
}

function format(template: string, vars?: Record<string, unknown>): string {
  if (!vars) return template;

  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole
  );
}

function lookup(key: string): string | undefined {
  const own = catalogs.get(lang);

  if (own && key in own) return own[key];
  if (key in en) return (en as Record<string, string>)[key];

  return undefined;
}

/** Тексты: t('status.done'), t('common.search', { q: 'Dune' }). */
export function t(key: string, vars?: Record<string, unknown>): string {
  const template = lookup(key);
  return template === undefined ? key : format(template, vars);
}

/** Число с формой множественного числа: tp('count.sites', 85). */
export function tp(key: string, count: number, vars?: Record<string, unknown>): string {
  let form = 'other';

  try {
    form = new Intl.PluralRules(lang).select(count);
  } catch {
    // старый браузер без Intl.PluralRules — остаётся форма other
  }

  const template = lookup(key + '.' + form) ?? lookup(key + '.other');
  return template === undefined ? key : format(template, { count, ...vars });
}
