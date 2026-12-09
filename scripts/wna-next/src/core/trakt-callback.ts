/**
 * Страница возврата PKCE-входа: `https://app.trakt.tv/oauth/callback?code=…`.
 *
 * Trakt после согласия уводит попап сюда. Скрипт на этой странице ничего не
 * знает о verifier — тот остался в окне настроек, которое открыло попап.
 * Поэтому страницы договариваются postMessage'ом: попап объявляет о себе
 * (`ready` + state), окно настроек при совпадении state присылает verifier и
 * client_id, попап меняет код на токен, сохраняет его у себя и отдаёт токен
 * обратно. Окно настроек закрывает попап.
 *
 * Если opener'а нет (вкладку открыли вручную, браузер разорвал связь),
 * показать код некому — остаётся сообщение «нажмите Connect ещё раз».
 */
import { t } from '../i18n/index.ts';
import {
  AUTH_SOURCE,
  CALLBACK_PATH,
  REDIRECT_URI,
  exchangeCode,
  fetchUserName,
  saveToken
} from './trakt-auth.ts';
import type { TraktToken } from './trakt-auth.ts';

/** Открыть настройки могли на любом из трёх доменов Trakt. */
const OPENER_ORIGINS = ['https://trakt.tv', 'https://app.trakt.tv', 'https://og.trakt.tv'];
const READY_INTERVAL_MS = 500;
const READY_TIMEOUT_MS = 20000;

interface AuthMessage {
  source?: unknown;
  type?: unknown;
  state?: unknown;
  verifier?: unknown;
  clientId?: unknown;
  redirectUri?: unknown;
  message?: unknown;
  token?: unknown;
}

function createNote(text: string): { set: (value: string) => void } {
  const box = document.createElement('div');
  box.className = 'wna-auth-note';
  box.setAttribute('role', 'status');

  const line = document.createElement('p');
  line.className = 'wna-auth-note-text';
  line.textContent = text;

  box.append(line);
  // <body> на этой странице скрыт маской, поэтому подсказка живёт рядом с ним.
  document.documentElement.append(box);
  return { set: (value) => (line.textContent = value) };
}

/** Обрабатывает страницу возврата; false — обычная страница Trakt. */
export function handleAuthCallback(): boolean {
  if (location.pathname !== CALLBACK_PATH) return false;

  // Такого адреса у Trakt нет: сервер отдаёт 404. Прячем её содержимое
  // стилями (класс ставится на <html> до разбора <body>), чтобы не было
  // вспышки чужой страницы ошибки — видна только наша подсказка.
  document.documentElement.classList.add('wna-auth-mask');

  const params = new URLSearchParams(location.search);
  const code = params.get('code') ?? '';
  const state = params.get('state') ?? '';
  const denial = params.get('error') ?? '';

  if (denial) {
    createNote(t('auth.traktFailed', { error: denial }));
    return true;
  }
  if (!code || !state) {
    createNote(t('auth.traktNothing'));
    return true;
  }

  const ui = createNote(t('auth.traktConnecting'));
  const opener = window.opener as Window | null;

  if (!opener) {
    ui.set(t('auth.traktNoOpener'));
    return true;
  }

  let settled = false;
  let readyTimer = 0;
  let timeout = 0;

  const post = (type: string, payload: Record<string, unknown>, targetOrigin: string): void => {
    try {
      opener.postMessage({ source: AUTH_SOURCE, type, state, ...payload }, targetOrigin);
    } catch {
      // попап уже закрыт — отдавать токен некому
    }
  };

  const stop = (): void => {
    window.clearInterval(readyTimer);
    window.clearTimeout(timeout);
    window.removeEventListener('message', onMessage);
  };

  const finish = async (clientId: string, verifier: string, origin: string): Promise<void> => {
    try {
      const token = await exchangeCode(clientId, code, verifier);
      const user = await fetchUserName(clientId, token.access);
      const stored: TraktToken = { ...token, user };
      saveToken(stored);
      post('token', { token: stored }, origin);
      ui.set(t('auth.traktConnected'));
      window.setTimeout(() => window.close(), 900);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ui.set(t('auth.traktFailed', { error: message }));
      post('error', { message }, origin);
    }
  };

  const onMessage = (event: MessageEvent): void => {
    if (settled || !OPENER_ORIGINS.includes(event.origin)) return;

    const data = event.data as AuthMessage;
    if (!data || data.source !== AUTH_SOURCE || data.type !== 'authorize') return;
    if (data.state !== state || data.redirectUri !== REDIRECT_URI) return;
    if (typeof data.clientId !== 'string' || typeof data.verifier !== 'string') return;

    settled = true;
    stop();
    void finish(data.clientId, data.verifier, event.origin);
  };

  window.addEventListener('message', onMessage);

  const announce = (): void => {
    if (!settled) post('ready', {}, '*');
  };
  announce();
  readyTimer = window.setInterval(announce, READY_INTERVAL_MS);
  timeout = window.setTimeout(() => {
    if (settled) return;
    settled = true;
    stop();
    ui.set(t('auth.traktNoOpener'));
  }, READY_TIMEOUT_MS);

  return true;
}
