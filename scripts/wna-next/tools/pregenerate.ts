/**
 * Парсинг fmhy.net/video перед сборкой: онлайн-источники попадают в
 * src/data/fmhy-sources.json и вшиваются в бандл.
 *
 * Вызывается корневым build.mjs. Сеть недоступна — сборка не падает,
 * в работу идёт список, который уже лежит в репозитории.
 */
import { refreshFmhy } from './fmhy.ts';

export async function pregenerate({
  log = console.log
}: { log?: (message: string) => void } = {}): Promise<void> {
  await refreshFmhy({
    log,
    force: process.env.WNA_FMHY_REFRESH === '1'
  });
}
