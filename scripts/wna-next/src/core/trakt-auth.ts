/**
 * Авторизация Trakt для скробблинга.
 *
 * Скробблинг пишет в аккаунт пользователя, поэтому нужен его собственный
 * access token. Приложения Trakt, заведённые после 2024, входят только через
 * PKCE authorization code: token выдаётся после редиректа браузера на адрес
 * приложения, client secret такие приложения не выдают, а device flow без
 * секрета отвечает `HTTP 400` — поэтому здесь только PKCE.
 *
 * Userscript живёт на страницах Trakt, поэтому адрес возврата — страница
 * `https://app.trakt.tv/oauth/callback`: её открывает попап, скрипт на ней
 * забирает `code` из адреса и передаёт в открывшее окно настроек через
 * postMessage. Redirect URI регистрируется в приложении пользователя.
 *
 * Клиент — своё приложение Trakt: публичный ключ каталога (`DEFAULT_TRAKT_KEY`)
 * авторизацию не поддерживает (`client not found`). Поэтому client_id
 * вводится в настройках.
 *
 * Токены живут в localStorage рядом с остальными настройками (префикс
 * `wna-next:`), в сеть ничего не уходит. Access token действует 7 дней,
 * refresh одноразовый — после обновления сохраняем новую пару.
 */
const AUTH = 'https://auth.trakt.tv';
const API = 'https://api.trakt.tv';
const TOKEN_KEY = 'wna-next:traktToken';

/** Метка сообщений между страницей настроек и попапом авторизации. */
export const AUTH_SOURCE = 'wna-next-auth';
/** Оригин страницы возврата: с него попап пишет в окно настроек. */
export const AUTH_ORIGIN = 'https://app.trakt.tv';
/** Адрес возврата: его пользователь вписывает в своё приложение Trakt. */
export const REDIRECT_URI = `${AUTH_ORIGIN}/oauth/callback`;
/** Путь страницы, на которую Trakt возвращает код. */
export const CALLBACK_PATH = '/oauth/callback';

export interface TraktToken {
  access: string;
  refresh: string;
  /** Когда истекает access token, мс. */
  expiresAt: number;
  /** Имя пользователя для статуса; пусто, если профиль не получен. */
  user: string;
}

/** Параметры, которые страница настроек держит, пока идёт вход. */
export interface PendingAuth {
  state: string;
  verifier: string;
  clientId: string;
}

interface OAuthResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

type HttpResult = { status: number; text: string };

function parse(text: string): OAuthResponse {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? (value as OAuthResponse) : {};
  } catch {
    return {};
  }
}

/** POST → JSON как текст; ошибка сети — исключение, HTTP-статус — в ответе. */
function post(url: string, body: Record<string, string>): Promise<HttpResult> {
  const data = JSON.stringify(body);
  const headers = { 'Content-Type': 'application/json' };

  return new Promise<HttpResult>((resolve, reject) => {
    let done = false;
    const finish = (error: Error | null, result?: HttpResult): void => {
      if (done) return;
      done = true;
      if (error) reject(error);
      else resolve(result as HttpResult);
    };

    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method: 'POST',
        url,
        headers,
        data,
        timeout: 20000,
        onload: (response) => finish(null, { status: response.status, text: response.responseText }),
        onerror: () => finish(new Error('network')),
        ontimeout: () => finish(new Error('timeout'))
      });
      return;
    }

    fetch(url, { method: 'POST', headers, body: data })
      .then((response) => response.text().then((text) => finish(null, { status: response.status, text })))
      .catch((error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
  });
}

/** GET → JSON как текст; нужен только профиль пользователя. */
function get(url: string, headers: Record<string, string>): Promise<HttpResult> {
  return new Promise<HttpResult>((resolve, reject) => {
    let done = false;
    const finish = (error: Error | null, result?: HttpResult): void => {
      if (done) return;
      done = true;
      if (error) reject(error);
      else resolve(result as HttpResult);
    };

    if (typeof GM_xmlhttpRequest === 'function') {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        headers,
        timeout: 15000,
        onload: (response) => finish(null, { status: response.status, text: response.responseText }),
        onerror: () => finish(new Error('network')),
        ontimeout: () => finish(new Error('timeout'))
      });
      return;
    }

    fetch(url, { headers })
      .then((response) => response.text().then((text) => finish(null, { status: response.status, text })))
      .catch((error: unknown) => finish(error instanceof Error ? error : new Error(String(error))));
  });
}

function tokenFrom(response: OAuthResponse): TraktToken | null {
  if (!response.access_token) return null;
  const seconds = typeof response.expires_in === 'number' ? response.expires_in : 7 * 24 * 3600;
  return {
    access: response.access_token,
    refresh: response.refresh_token || '',
    expiresAt: Date.now() + seconds * 1000,
    user: ''
  };
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

/** Случайная строка для verifier и state в допустимых для PKCE символах. */
export function randomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let value = '';
  for (const byte of bytes) value += ALPHABET[byte % ALPHABET.length];
  return value;
}

function base64url(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** `code_challenge` = base64url(SHA-256(verifier)); Trakt поддерживает S256. */
export async function challengeFor(verifier: string): Promise<string> {
  if (!crypto.subtle) throw new Error('WebCrypto is not available on this page');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(digest);
}

/** Ссылка согласия Trakt; открывается в попапе. */
export function buildAuthorizeUrl(clientId: string, challenge: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state
  });
  return `${AUTH}/oauth/authorize?${params.toString()}`;
}

/** Меняет код из адреса на пару токенов; secret для PKCE не нужен. */
export async function exchangeCode(
  clientId: string,
  code: string,
  verifier: string
): Promise<TraktToken> {
  const result = await post(`${AUTH}/oauth/token`, {
    code,
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    grant_type: 'authorization_code',
    code_verifier: verifier
  });
  const body = parse(result.text);

  if (result.status !== 200) {
    throw new Error(body.error_description || body.error || `HTTP ${result.status}`);
  }
  const token = tokenFrom(body);
  if (!token) throw new Error('unexpected token response');
  return token;
}

/** Имя пользователя из профиля; пустая строка, если запрос не удался. */
export async function fetchUserName(clientId: string, access: string): Promise<string> {
  try {
    const result = await get(`${API}/users/me`, {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': clientId,
      Authorization: `Bearer ${access}`
    });
    if (result.status !== 200) return '';
    const profile = JSON.parse(result.text) as { username?: string; user?: { username?: string } };
    return profile.username || profile.user?.username || '';
  } catch {
    return '';
  }
}

/** Обновляет пару токенов; refresh одноразовый, старую пару использовать нельзя. */
export async function refreshToken(clientId: string, token: TraktToken): Promise<TraktToken | null> {
  if (!token.refresh) return null;

  try {
    const result = await post(`${AUTH}/oauth/token`, {
      grant_type: 'refresh_token',
      refresh_token: token.refresh,
      client_id: clientId,
      redirect_uri: REDIRECT_URI
    });
    const next = tokenFrom(parse(result.text));
    if (!next) return null;

    next.user = token.user;
    return next;
  } catch {
    return null;
  }
}

export function loadToken(): TraktToken | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<TraktToken>;
    if (typeof value.access !== 'string' || !value.access) return null;
    return {
      access: value.access,
      refresh: typeof value.refresh === 'string' ? value.refresh : '',
      expiresAt: typeof value.expiresAt === 'number' ? value.expiresAt : 0,
      user: typeof value.user === 'string' ? value.user : ''
    };
  } catch {
    return null;
  }
}

export function saveToken(token: TraktToken): void {
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
  } catch {
    // приватный режим: токен просто не переживёт перезагрузку
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // нечего чистить
  }
}

/** Отзывает access token на стороне Trakt; ошибки не важны — локально чистим всегда. */
export async function revokeToken(clientId: string, access: string): Promise<void> {
  try {
    await post(`${AUTH}/oauth/revoke`, { client_id: clientId, token: access });
  } catch {
    // нет сети — токен всё равно забываем
  }
}
