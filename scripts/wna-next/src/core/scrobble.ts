/**
 * Скробблинг Trakt: читает позицию плееров у локального помощника и шлёт
 * `start`/`pause`/`stop` в аккаунт пользователя.
 *
 * Плеер запускает обработчик `wna://` (tools/wna-player): для каждого запуска
 * он открывает отдельный IPC-сокет mpv (или HTTP-порт VLC) и регистрирует
 * сеанс в `wna-scrobbler` с идентификатором `session`, который отдаёт
 * состояние на `http://127.0.0.1:47654/state?session=<id>`. Токен остаётся в
 * браузере — помощник только сообщает позицию, запросы в Trakt идут отсюда.
 *
 * Несколько плееров могут работать одновременно (в одной или разных вкладках):
 * менеджер держит независимые сеансы в `Map` и не обрывает предыдущий при
 * новом запуске или закрытии модального окна скрипта.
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
  /** false — плеер закрылся, помощник ещё отдаёт финальную позицию. */
  alive?: boolean;
}

export interface ScrobblePayload {
  progress: number;
  movie?: { ids: { slug: string } };
  show?: { ids: { slug: string } };
  episode?: { season: number; number: number };
}

export interface ScrobbleAuth {
  clientId: string;
  access: string;
}

export interface ScrobbleResult {
  ok: boolean;
  /** true — Trakt зафиксировал просмотр (`stop` с action=scrobble или >= 80%). */
  watched: boolean;
}

export interface ScrobbleSnapshot {
  id: string;
  key: string;
  label: string;
  kind: 'movie' | 'show';
  percent: number;
  paused: boolean;
  started: boolean;
}

/** Безопасный идентификатор сеанса для `wna://` и имени IPC-сокета mpv. */
export function createScrobbleSessionId(): string {
  const time = Date.now().toString(36);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return `s_${time}_${hex}`;
  }
  return `s_${time}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Адрес состояния конкретного сеанса; без session — обратная совместимость. */
export function scrobbleStateUrl(session = ''): string {
  const clean = String(session || '').trim();
  return clean ? `${HELPER_URL}?session=${encodeURIComponent(clean)}` : HELPER_URL;
}

/** Ключ тайтла для сопоставления сеанса с открытой карточкой/панелью. */
export function scrobbleTargetKey(info: QueryInfo): string {
  const slug = String(info.slug || '').trim();
  if (!slug) return '';
  if (info.kind === 'movie') return `movie:${slug}`;
  if (!info.season || !info.episode) return '';
  return `show:${slug}:${info.season}:${info.episode}`;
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

/**
 * Отметил ли Trakt эпизод/фильм просмотренным в ответе на `/scrobble/stop`.
 * Trakt возвращает `201` с `{"action": "scrobble"}` при progress >= 80 %
 * (`action: "pause"` ниже порога) и `409`, если элемент уже был заскробблен
 * в этом окне времени.
 */
export function didMarkWatched(status: number, text: string, progress: number): boolean {
  if (status === 409) return progress >= WATCHED_PERCENT;
  if (status < 200 || status >= 300) return false;

  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        const action = (parsed as Record<string, unknown>).action;
        if (typeof action === 'string') return action === 'scrobble';
      }
    } catch {
      /* не JSON — опираемся на порог */
    }
  }

  return progress >= WATCHED_PERCENT;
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

/** Состояние плеера у помощника; null — помощник не запущен или сеанс уже пропал. */
export async function readPlayerState(session = ''): Promise<PlayerState | null> {
  try {
    const result = await request('GET', scrobbleStateUrl(session), {}, undefined, 2500);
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
      paused: data.paused === true,
      alive: data.alive !== false
    };
  } catch {
    return null;
  }
}

/** `start`/`pause`/`stop` в Trakt; `watched` — сервер зафиксировал просмотр. */
export async function sendScrobble(
  clientId: string,
  access: string,
  action: 'start' | 'pause' | 'stop',
  body: ScrobblePayload
): Promise<ScrobbleResult> {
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
    const ok =
      (result.status >= 200 && result.status < 300) ||
      (action === 'stop' && result.status === 409);
    const watched =
      action === 'stop' && didMarkWatched(result.status, result.text, body.progress);
    return { ok, watched };
  } catch {
    return { ok: false, watched: false };
  }
}

export interface ScrobbleManagerDeps {
  getAuth: () => Promise<ScrobbleAuth | null>;
  readState?: (session: string) => Promise<PlayerState | null>;
  send?: (
    clientId: string,
    access: string,
    action: 'start' | 'pause' | 'stop',
    body: ScrobblePayload
  ) => Promise<ScrobbleResult>;
  onChange?: () => void;
  onWatched?: (info: QueryInfo) => void;
  startDelayMs?: number;
  pollMs?: number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface ScrobbleManager {
  start: (sessionId: string, info: QueryInfo, label?: string) => boolean;
  probeAll: () => Promise<void>;
  stopAll: () => Promise<void>;
  activeCount: () => number;
  list: () => ScrobbleSnapshot[];
  pickFor: (info: QueryInfo) => { active: ScrobbleSnapshot | null; total: number };
}

interface ActiveSession {
  id: string;
  key: string;
  info: QueryInfo;
  label: string;
  stopped: boolean;
  started: boolean;
  lastPercent: number;
  lastPaused: boolean;
  misses: number;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
}

/**
 * Менеджер одновременных сеансов скробблинга в одной вкладке.
 *
 * Каждый запуск Play заводит свой сеанс с уникальным `sessionId`, опрашивает
 * свой `/state?session=<id>` и не отключает остальные запущенные плееры.
 */
export function createScrobbleManager(deps: ScrobbleManagerDeps): ScrobbleManager {
  const readState = deps.readState ?? readPlayerState;
  const send = deps.send ?? sendScrobble;
  const startDelayMs = deps.startDelayMs ?? 3000;
  const pollMs = deps.pollMs ?? 5000;
  const setTimer = deps.setTimer ?? ((fn, ms) => globalThis.setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => globalThis.clearTimeout(id));
  const sessions = new Map<string, ActiveSession>();

  const notify = (): void => {
    deps.onChange?.();
  };

  const clearSessionTimer = (session: ActiveSession): void => {
    if (session.timer !== null) {
      clearTimer(session.timer);
      session.timer = null;
    }
  };

  const dropSession = (session: ActiveSession): void => {
    session.stopped = true;
    clearSessionTimer(session);
    sessions.delete(session.id);
    notify();
  };

  const schedule = (session: ActiveSession, ms: number): void => {
    if (session.stopped) return;
    clearSessionTimer(session);
    session.timer = setTimer(() => {
      session.timer = null;
      void runTick(session);
    }, ms);
  };

  const finish = async (
    session: ActiveSession,
    auth: ScrobbleAuth | null,
    forceStop = false
  ): Promise<void> => {
    const shouldSendStop = (session.started || forceStop) && session.lastPercent > 0;
    const progress = session.lastPercent;
    dropSession(session);
    if (!shouldSendStop || !auth) return;

    const body = scrobblePayload(session.info, progress);
    if (!body) return;
    const result = await send(auth.clientId, auth.access, 'stop', body);
    if (result.watched) deps.onWatched?.(session.info);
  };

  const tick = async (session: ActiveSession): Promise<void> => {
    if (session.stopped) return;

    const auth = await deps.getAuth();
    if (session.stopped) return;
    if (!auth) {
      dropSession(session);
      return;
    }

    const ps = await readState(session.id);
    if (session.stopped) return;

    if (!ps) {
      session.misses += 1;
      // плеер закрылся — помощник уже ушёл или стёр сеанс по тайм-ауту
      if (session.started && session.misses >= 2) {
        await finish(session, auth);
        return;
      }
      if (session.misses >= 5) {
        dropSession(session);
        return;
      }
      schedule(session, pollMs);
      return;
    }

    session.misses = 0;
    const hasDuration = ps.duration > 0;
    const percent = hasDuration ? watchPercent(ps.position, ps.duration) : 0;
    if (percent > session.lastPercent) session.lastPercent = percent;

    // помощник сообщил, что плеер уже закрыт — сразу шлём stop с финальной позицией
    if (ps.alive === false) {
      await finish(session, auth, session.lastPercent >= WATCHED_PERCENT);
      return;
    }

    if (!hasDuration) {
      schedule(session, pollMs);
      return;
    }

    if (!session.started && shouldStart(ps)) {
      const body = scrobblePayload(session.info, percent);
      if (body) {
        const res = await send(auth.clientId, auth.access, 'start', body);
        if (session.stopped) return;
        session.started = res.ok;
      }
    }

    // пауза и продолжение — тоже события Trakt: stop оставляет недосмотр
    if (session.started && ps.paused !== session.lastPaused) {
      const body = scrobblePayload(session.info, percent);
      if (body) {
        await send(auth.clientId, auth.access, ps.paused ? 'pause' : 'start', body);
        if (session.stopped) return;
      }
      session.lastPaused = ps.paused;
    }

    if (session.started) notify();

    if (session.started && shouldFinish(ps)) {
      await finish(session, auth);
      return;
    }

    schedule(session, pollMs);
  };

  const runTick = (session: ActiveSession): Promise<void> => {
    if (session.inFlight) return session.inFlight;
    const task = tick(session).finally(() => {
      if (session.inFlight === task) session.inFlight = null;
    });
    session.inFlight = task;
    return task;
  };

  const toSnapshot = (session: ActiveSession): ScrobbleSnapshot => ({
    id: session.id,
    key: session.key,
    label: session.label,
    kind: session.info.kind,
    percent: session.lastPercent,
    paused: session.lastPaused,
    started: session.started
  });

  const start = (sessionId: string, info: QueryInfo, label = ''): boolean => {
    if (!scrobblePayload(info, 1)) return false;
    const id = String(sessionId || '').trim();
    if (!id) return false;

    const existing = sessions.get(id);
    if (existing) dropSession(existing);

    const session: ActiveSession = {
      id,
      key: scrobbleTargetKey(info),
      info,
      label: label.trim() || playerLabel(info),
      stopped: false,
      started: false,
      lastPercent: 0,
      lastPaused: false,
      misses: 0,
      timer: null,
      inFlight: null
    };

    sessions.set(id, session);
    schedule(session, startDelayMs);
    notify();
    return true;
  };

  const probeAll = async (): Promise<void> => {
    const current = Array.from(sessions.values());
    if (!current.length) return;
    await Promise.all(
      current.map((session) => {
        clearSessionTimer(session);
        return runTick(session);
      })
    );
  };

  const stopAll = async (): Promise<void> => {
    const current = Array.from(sessions.values());
    if (!current.length) return;
    const auth = await deps.getAuth();
    await Promise.all(current.map((session) => finish(session, auth)));
  };

  const list = (): ScrobbleSnapshot[] =>
    Array.from(sessions.values())
      .filter((session) => session.started)
      .map(toSnapshot);

  const pickFor = (info: QueryInfo): { active: ScrobbleSnapshot | null; total: number } => {
    const started = list();
    if (!started.length) return { active: null, total: 0 };

    const key = scrobbleTargetKey(info);
    if (key) {
      for (let i = started.length - 1; i >= 0; i--) {
        if (started[i].key === key) return { active: started[i], total: started.length };
      }
    }
    return { active: started[started.length - 1], total: started.length };
  };

  return {
    start,
    probeAll,
    stopAll,
    activeCount: () => sessions.size,
    list,
    pickFor
  };
}
