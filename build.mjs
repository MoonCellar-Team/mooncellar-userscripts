/**
 * Сборка всех userscript'ов хаба: scripts/<имя>/ → dist/<имя>.user.js.
 *
 *   node build.mjs           — собрать все скрипты
 *   node build.mjs --watch   — пересборка при изменении scripts/
 *
 * Имя скрипта — имя его папки в scripts/. Версия берётся из
 * scripts/<имя>/package.json, шапку собирает src/meta.ts этого же скрипта.
 * Новый скрипт достаточно положить папкой в scripts/ — build.mjs найдёт его сам.
 * Если у скрипта есть scripts/<имя>/tools/pregenerate.ts с функцией
 * pregenerate(), она выполняется до сборки (например, обновление базы сайтов).
 *
 * Сборщик — tsup (esbuild внутри): один файл, CSS и картинки инлайнятся.
 */
import tsup from 'tsup';

const { build, context } = tsup;
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const REPO = 'MoonCellar-Team/mooncellar-userscripts';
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

  const metaUrl = pathToFileURL(join(dir, 'src/meta.ts')).href;
  // в watch-режиме мета перечитывается, чтобы правка @name/@description
  // не требовала перезапуска сборки
  const { META, buildHeader } = await import(watch ? `${metaUrl}?v=${Date.now()}` : metaUrl);

  return {
    name,
    version: pkg.version,
    outfile: join(DIST, `${name}.user.js`),
    options: {
      entry: { [name]: join(dir, 'src/index.ts') },
      outDir: DIST,
      outExtension: () => ({ js: '.user.js' }),
      format: ['iife'],
      platform: 'browser',
      target: ['chrome100', 'firefox115'],
      bundle: true,
      splitting: false,
      // userscript остаётся читаемым: его смотрят и правят руками в менеджере
      minify: false,
      clean: false,
      dts: false,
      silent: true,
      sourcemap: watch ? 'inline' : false,
      // CSS импортируется как строка и вставляется в <style> на старте,
      // логотип бренда — как data URL, чтобы бандл оставался одним файлом
      loader: { '.css': 'text', '.png': 'dataurl' },
      banner: {
        js: buildHeader({
          ...META,
          version: pkg.version,
          updateUrl: `https://github.com/${REPO}/releases/latest/download/${name}.user.js`
        })
      },
      esbuildOptions(options) {
        options.charset = 'utf8';
        options.logLevel = 'warning';
      }
    }
  };
}

/** Хук скрипта перед сборкой: scripts/<имя>/tools/pregenerate.ts. */
async function runPregenerate(dir, name) {
  const file = join(dir, 'tools/pregenerate.ts');
  if (!existsSync(file)) return;

  try {
    const { pregenerate } = await import(pathToFileURL(file).href);
    if (typeof pregenerate === 'function') {
      await pregenerate({ log: (message) => console.log(`[${name}] ${message}`) });
    }
  } catch (error) {
    // подготовка данных не должна ломать сборку: у скрипта есть запасной файл
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[${name}] подготовка данных пропущена: ${message}`);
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
