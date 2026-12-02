/**
 * Сборка всех userscript'ов хаба: scripts/<имя>/ → dist/<имя>.user.js.
 *
 *   node build.mjs           — собрать все скрипты
 *   node build.mjs --watch   — пересборка при изменении scripts/
 *
 * Имя скрипта — имя его папки в scripts/. Версия и описание берутся из
 * scripts/<имя>/package.json, шапку собирает src/meta.js этого же скрипта.
 * Новый скрипт достаточно положить папкой в scripts/ — build.mjs найдёт его сам.
 * Если у скрипта есть scripts/<имя>/tools/pregenerate.mjs с функцией
 * pregenerate(), она выполняется до сборки (например, обновление базы сайтов).
 */
import { build, context } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(ROOT, 'scripts');
const DIST = join(ROOT, 'dist');
const watch = process.argv.includes('--watch');

const names = (await readdir(SCRIPTS, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

if (!names.length) {
  throw new Error(`в ${SCRIPTS} нет ни одной папки со скриптом`);
}

await mkdir(DIST, { recursive: true });

async function scriptBuild(name) {
  const dir = join(SCRIPTS, name);
  const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
  await runPregenerate(dir, name);
  const metaUrl = pathToFileURL(join(dir, 'src/meta.js')).href;
  // в watch-режиме мета перечитывается, чтобы правка @name/@description
  // не требовала перезапуска сборки
  const { META, buildHeader } = await import(watch ? `${metaUrl}?v=${Date.now()}` : metaUrl);
  const outfile = join(DIST, `${name}.user.js`);

  return {
    name,
    version: pkg.version,
    outfile,
    options: {
      entryPoints: [join(dir, 'src/index.js')],
      outfile,
      bundle: true,
      format: 'iife',
      target: ['chrome100', 'firefox115'],
      charset: 'utf8',
      banner: { js: buildHeader({ ...META, version: pkg.version }) },
      // CSS импортируется как строка и вставляется в <style> на старте,
      // логотип бренда — как data URL, чтобы бандл оставался одним файлом
      loader: { '.css': 'text', '.png': 'dataurl' },
      legalComments: 'none',
      logLevel: 'warning',
      // userscript остаётся читаемым: его смотрят и правят руками в менеджере
      minify: false,
      sourcemap: watch ? 'inline' : false
    }
  };
}

/** Хук скрипта перед сборкой: scripts/<имя>/tools/pregenerate.mjs. */
async function runPregenerate(dir, name) {
  const file = join(dir, 'tools/pregenerate.mjs');
  if (!existsSync(file)) return;

  try {
    const { pregenerate } = await import(pathToFileURL(file).href);
    if (typeof pregenerate === 'function') {
      await pregenerate({ log: (message) => console.log(`[${name}] ${message}`) });
    }
  } catch (error) {
    // подготовка данных не должна ломать сборку: у скрипта есть запасной файл
    console.warn(`[${name}] подготовка данных пропущена: ${error.message}`);
  }
}

const builds = [];
for (const name of names) builds.push(await scriptBuild(name));

const outName = (item) => item.outfile.slice(ROOT.length + 1);

if (watch) {
  for (const item of builds) {
    const ctx = await context(item.options);
    await ctx.watch();
  }
  console.log(`[hub] смотрю scripts/, пишу в dist/: ${names.join(', ')}`);
} else {
  for (const item of builds) {
    await build(item.options);
    console.log(`[hub] ${outName(item)} — ${item.name} v${item.version}`);
  }
}
