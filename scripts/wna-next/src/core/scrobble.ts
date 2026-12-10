/**
 * Скробблинг Trakt: читает позицию плеера у локального помощника и шлёт
 * `start`/`stop` в аккаунт пользователя.
 *
 * Плеер запускает обработчик `wna://` (tools/wna-player): он добавляет mpv
 * IPC-сокет и поднимает `wna-scrobbler`, который отдаёт состояние на
 * `http://127.0.0.1:47654/state`. Токен остаётся в браузере — помощник только
 * сообщает позицию, запросы в Trakt идут отсюда. Поэтому в argv, логи и файлы
 * токен не попадает, а помощник без браузера ничего не умеет.
 */
import type { QueryInfo } from '../types.ts';
import { pad } from './query.ts';

/** Порт локального помощника; страница и wna-scrobbler знают его одинаково. */
export const HELPER_URL = 'http://127.0.0.1:47654/state';
/** С какого места начинать скробблинг: Trakt просит не раньше 1 %. */
export const START_AT_PERCENT = 1;
/** С какого процента `stop` отмечает просмотренным. */
export const WATCHED_PERCENT = 80;

export interface PlayerState {
  path: string;
  position: number;
  duration: number;
  paused: boolean;
}

export interface ScrobblePayload {
  progress: number;
  movie?: { ids: { slug: string } };
  show?: { ids: { slug: string } };
  episode?: { season: number; number: number };
}

/** Тело запроса Trakt; null — скробблить нечего (нет slug или номера серии). */
export function scrobblePayload(info: QueryInfo, progress: number): ScrobblePayload | null {
  const slug = info.slug.trim();
  if (!slug) return null;

  const value = Math.min(99, Math.max(0, Math.round(progress * 10) / 10));
  if (info.kind === 'movie') return { movie: { ids: { slug } }, progress: value };
  if (!info.season || !info.episode) return null;

  return {
    show: { ids: { slug } },
    episode: { season: info.season, number: info.episode },
    progress: value
  };
}

/**
 * Подпись файла для окна плеера: те же данные, что уходят в скроббл, —
 * название, сезон и номер серии. Имя из поля важнее названия карточки:
 * пользователь мог переписать запрос на другое название. У фильма сезона
 * нет, остаётся название.
 */
export function playerLabel(info: QueryInfo, name = ''): string {
  const base = String(name || '').trim() || String(info.title || '').trim();
  if (!base) return '';
  if (info.kind !== 'show' || !info.season) return base;

  return info.episode
    ? `${base} S${pad(info.season)}E${pad(info.episode)}`
    : `${base} S${pad(info.season)}`;
}

/** Процент просмотра; без длительности — 0. */
export function watchPercent(position: number, duration: number): number {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(100, Math.max(0, (position / duration) * 100));
}

/** Пора слать start: позиция уже за порогом, но ещё не конец. */
export function shouldStart(state: PlayerState): boolean {
  const percent = watchPercent(state.position, state.duration);
  return !state.paused && state.position >= 5 && percent >= START_AT_PERCENT && percent < 95;
}

/** Плеер дошёл до конца: stop закрывает сеанс и отмечает просмотр. */
export function shouldFinish(state: PlayerState): boolean {
  return state.duration > 0 && (state.position >= state.duration - 3 || watchPercent(state.position, state.duration) >= 90);
}

interface RawRequest {
  status: number;
  text: string;
}

function request(
  method: 'GET' | 'POST',
  url: string,
  headers: Record<string, string>,
  body?: string,
  timeout = 8000
): Promise<RawRequest> {
  return new Promise<RawRequest>((resolve, reject) => {
    let done = false;
    const finish = (error: Error | null, result?: RawRequest): void => {
      if (done) return;
      done = true;
      if (error) reject(error);
      else resolve(result as RawRequest);
    };

    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method,
        url,
        headers,
        data: body,
        timeout,
        onload: (response) => finish(null, { status: response.status, text: response.responseText }),
        onerror: () => finish(new Error('network')),
        ontimeout: () => finish(new Error('timeout'))
      });
      return;
    }

    fetch(url, { method, headers, body })
      .then((response) => response.text().then((text) => finish(null, { status: response.status, text })))
      .catch((error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
  });
}

/** Состояние mpv у помощника; null — помощник не запущен или уже закрылся. */
export async function readPlayerState(): Promise<PlayerState | null> {
  try {
    const result = await request('GET', HELPER_URL, {}, undefined, 2500);
    if (result.status !== 200) return null;

    const value: unknown = JSON.parse(result.text);
    if (!value || typeof value !== 'object') return null;
    const data = value as Record<string, unknown>;

    const number = (field: unknown): number => {
      const parsed = Number(field);
      return Number.isFinite(parsed) ? parsed : 0;
    };

    return {
      path: typeof data.path === 'string' ? data.path : '',
      position: number(data.position),
      duration: number(data.duration),
      paused: data.paused === true
    };
  } catch {
    return null;
  }
}

/** `start`/`pause`/`stop` в Trakt; true — сервер принял запрос. */
export async function sendScrobble(
  clientId: string,
  access: string,
  action: 'start' | 'pause' | 'stop',
  body: ScrobblePayload
): Promise<boolean> {
  try {
    const result = await request(
      'POST',
      `https://api.trakt.tv/scrobble/${action}`,
      {
        'Content-Type': 'application/json',
        'trakt-api-version': '2',
        'trakt-api-key': clientId,
        Authorization: `Bearer ${access}`
      },
      JSON.stringify(body),
      15000
    );
    return result.status >= 200 && result.status < 300;
  } catch {
    return false;
  }
}
