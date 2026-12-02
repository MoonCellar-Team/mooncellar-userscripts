/**
 * Метаданные userscript.
 *
 * Версия здесь НЕ живёт — она берётся из package.json в build.mjs, чтобы
 * не было двух источников правды. Меняй только package.json.
 */
export const META = {
  // полное имя проекта — «Trakt Watch Now Alternative - Next»;
  // в менеджере userscript'ов живёт короткое, его просили не раздувать
  name: 'WNA-Next',
  namespace: 'wna-next',
  description:
    'Trakt Watch Now Alternative - Next: card button on Trakt — search Jackett, ' +
    'open catalog sites in a built-in window',
  matches: ['https://trakt.tv/*', 'https://app.trakt.tv/*'],
  // настройки живут в localStorage, меню GM не используется —
  // остался только запрос к Jackett в обход CORS
  grants: ['GM_xmlhttpRequest'],
  // Jackett, каталоги названий (Trakt, TMDB) и проверка доступности сайтов
  // из базы — домены заранее не известны, поэтому «*»
  connects: ['*'],
  runAt: 'document-idle',
  noframes: true
};

/** Собирает шапку // ==UserScript== … // ==/UserScript== из META. */
export function buildHeader(meta) {
  const lines = ['// ==UserScript=='];
  const push = (key, value) => lines.push(`// @${key.padEnd(13)}${value}`);

  push('name', meta.name);
  push('namespace', meta.namespace);
  push('version', meta.version);
  for (const line of wrap(meta.description, 100)) push('description', line);
  for (const match of meta.matches) push('match', match);
  for (const grant of meta.grants) push('grant', grant);
  for (const host of meta.connects) push('connect', host);
  push('run-at', meta.runAt);
  if (meta.noframes) lines.push('// @noframes');

  lines.push('// ==/UserScript==');
  return lines.join('\n') + '\n';
}

/** Делит длинную строку по словам под ширину строки шапки. */
function wrap(text, width) {
  const words = text.split(' ');
  const rows = [];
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
