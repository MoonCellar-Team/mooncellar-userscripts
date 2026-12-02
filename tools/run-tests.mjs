/**
 * Unit-тесты всех скриптов хаба: scripts/<имя>/test/*.test.mjs.
 *
 * Запускает один `node --test` на весь набор файлов — отчёт общий, падение
 * любого теста даёт ненулевой код возврата.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(ROOT, '..', 'scripts');

function collect(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(path, out);
    else if (entry.name.endsWith('.test.mjs')) out.push(path);
  }
  return out;
}

const files = readdirSync(SCRIPTS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => collect(join(SCRIPTS, entry.name, 'test')))
  .sort();

if (!files.length) {
  console.log('[hub] unit-тестов нет');
  process.exit(0);
}

console.log(`[hub] unit-тесты: ${files.length} файл(ов)`);
const result = spawnSync(process.execPath, ['--test', ...files], {
  stdio: 'inherit',
  cwd: join(ROOT, '..')
});

process.exit(result.status ?? 1);
