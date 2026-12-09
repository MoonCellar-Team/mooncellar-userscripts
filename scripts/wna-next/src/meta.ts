/**
 * Метаданные userscript.
 *
 * Версия здесь НЕ живёт — она берётся из package.json при сборке, чтобы
 * не было двух источников правды. Меняй только package.json.
 */
export interface UserscriptMeta {
  name: string;
  namespace: string;
  version: string;
  description: string;
  matches: string[];
  grants: string[];
  connects: string[];
  runAt: string;
  noframes?: boolean;
  /** Файл в последнем релизе: из него собираются @downloadURL и @updateURL. */
  updateUrl?: string;
}

export const META = {
  // полное имя проекта — «Trakt Watch Now Alternative - Next»;
  // в менеджере userscript'ов живёт короткое, его просили не раздувать
  name: 'WNA-Next',
  namespace: 'wna-next',
  description:
    'Trakt Watch Now Alternative - Next: card button on Trakt — search Jackett, ' +
    'open catalog sites in a new tab',
  // трактов три: app.trakt.tv — новый интерфейс, trakt.tv отдаёт его же,
  // og.trakt.tv — «OG Redux» с классической сеткой и полосой quick-icons
  matches: ['https://trakt.tv/*', 'https://app.trakt.tv/*', 'https://og.trakt.tv/*'],
  // настройки живут в localStorage, меню GM не используется:
  // запрос к Jackett в обход CORS и сохранение файлов из TorrServer
  // через менеджер загрузок (иначе браузер показывает поток как видео)
  grants: ['GM_xmlhttpRequest', 'GM_download'],
  // Jackett, каталоги названий (Trakt, TMDB) и проверка доступности сайтов
  // из базы — домены заранее не известны, поэтому «*»
  connects: ['*'],
  // на странице возврата PKCE-входа скрипт маскирует 404 до первой отрисовки
  runAt: 'document-start',
  noframes: true
} as const;

/** Собирает шапку // ==UserScript== … // ==/UserScript== из META. */
export function buildHeader(meta: UserscriptMeta): string {
  const lines: string[] = ['// ==UserScript=='];
  const push = (key: string, value: string) => lines.push(`// @${key.padEnd(13)}${value}`);

  push('name', meta.name);
  push('namespace', meta.namespace);
  push('version', meta.version);
  for (const line of wrap(meta.description, 100)) push('description', line);
  for (const match of meta.matches) push('match', match);
  for (const grant of meta.grants) push('grant', grant);
  for (const host of meta.connects) push('connect', host);
  push('run-at', meta.runAt);
  if (meta.updateUrl) {
    push('downloadURL', meta.updateUrl);
    push('updateURL', meta.updateUrl);
  }
  if (meta.noframes) lines.push('// @noframes');

  lines.push('// ==/UserScript==');
  return lines.join('\n') + '\n';
}

/** Делит длинную строку по словам под ширину строки шапки. */
function wrap(text: string, width: number): string[] {
  const words = text.split(' ');
  const rows: string[] = [];
  let row = '';

  for (const word of words) {
    if (row && row.length + 1 + word.length > width) {
      rows.push(row);
      row = word;
    } else {
      row = row ? row + ' ' + word : word;
    }
  }

  if (row) rows.push(row);
  return rows;
}
