/**
 * e2e-проверки всех скриптов хаба: scripts/<имя>/test/e2e.mjs.
 *
 * Каждый скрипт приносит свой e2e-файл; запуск последовательный, чтобы
 * headless Chrome не конкурировал за порты и CPU. Бандлы должны быть
 * собраны заранее (`node build.mjs`).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(ROOT, '..', 'scripts');

const scripts = readdirSync(SCRIPTS, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const runnable = scripts.filter((name) => existsSync(join(SCRIPTS, name, 'test', 'e2e.mjs')));

if (!runnable.length) {
  console.log('[hub] e2e-проверок нет');
  process.exit(0);
}

for (const name of runnable) {
  const file = join(SCRIPTS, name, 'test', 'e2e.mjs');
  console.log(`\n[hub] e2e: ${name}`);
  const result = spawnSync(process.execPath, [file], { stdio: 'inherit', cwd: join(ROOT, '..') });
  if (result.status !== 0) {
    console.error(`[hub] e2e упал: ${name}`);
    process.exit(result.status ?? 1);
  }
}

console.log(`\n[hub] e2e пройден: ${runnable.join(', ')}`);
