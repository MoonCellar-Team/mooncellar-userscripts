/**
 * Сборка userscript-а: один файл dist/wna-next.user.js.
 *
 *   node build.mjs           — разовая сборка
 *   node build.mjs --watch   — пересборка при изменении src/
 *
 * Бандлер один — esbuild. Всё остальное (шапка, CSS, JSON) — его же
 * лоадеры и banner, отдельных плагинов нет.
 */
import { build, context } from 'esbuild';
import { readFile, mkdir } from 'node:fs/promises';
import { META, buildHeader } from './src/meta.js';

const OUT_FILE = 'dist/wna-next.user.js';
const watch = process.argv.includes('--watch');

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const header = buildHeader({ ...META, version: pkg.version });

const options = {
  entryPoints: ['src/index.js'],
  outfile: OUT_FILE,
  bundle: true,
  format: 'iife',
  target: ['chrome100', 'firefox115'],
  charset: 'utf8',
  banner: { js: header },
  // CSS импортируется как строка и вставляется в <style> на старте
  loader: { '.css': 'text' },
  legalComments: 'none',
  logLevel: 'info',
  // userscript остаётся читаемым: его смотрят и правят руками в менеджере
  minify: false,
  sourcemap: watch ? 'inline' : false
};

await mkdir('dist', { recursive: true });

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log(`[wna-next] смотрю src/, пишу ${OUT_FILE}`);
} else {
  await build(options);
  console.log(`[wna-next] ${OUT_FILE} — версия ${pkg.version}`);
}
