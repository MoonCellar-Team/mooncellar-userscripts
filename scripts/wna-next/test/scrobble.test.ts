import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type { QueryInfo } from '../src/types.ts';
import {
  HELPER_URL,
  START_AT_PERCENT,
  WATCHED_PERCENT,
  createScrobbleManager,
  createScrobbleSessionId,
  didMarkWatched,
  playerLabel,
  scrobblePayload,
  scrobbleStateUrl,
  scrobbleTargetKey,
  shouldFinish,
  shouldStart,
  watchPercent
} from '../src/core/scrobble.ts';
import type { PlayerState, ScrobblePayload } from '../src/core/scrobble.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCROBBLER_BIN = path.resolve(HERE, '../tools/wna-scrobbler');

function info(overrides: Partial<QueryInfo> = {}): QueryInfo {
  return {
    title: 'The Matrix',
    slug: 'the-matrix-1999',
    kind: 'movie',
    season: null,
    episode: null,
    q: 'The Matrix 1999',
    ...overrides
  } as QueryInfo;
}

test('фильм: тело /scrobble с id фильма и процентом', () => {
  assert.deepEqual(scrobblePayload(info(), 42.46), {
    movie: { ids: { slug: 'the-matrix-1999' } },
    progress: 42.5
  });
});

test('серия: тело со show и номером серии', () => {
  assert.deepEqual(
    scrobblePayload(info({ kind: 'show', slug: 'show-2020', season: 2, episode: 7 }), 10),
    {
      show: { ids: { slug: 'show-2020' } },
      episode: { season: 2, number: 7 },
      progress: 10
    }
  );
});

test('без slug скробблить нечего', () => {
  assert.equal(scrobblePayload(info({ slug: '' }), 10), null);
});

test('серия без номера или сезона не скробблится', () => {
  assert.equal(scrobblePayload(info({ kind: 'show', season: 1, episode: null }), 10), null);
  assert.equal(scrobblePayload(info({ kind: 'show', season: null, episode: 3 }), 10), null);
});

test('процент зажат в 0…99', () => {
  assert.equal(scrobblePayload(info(), -5)?.progress, 0);
  assert.equal(scrobblePayload(info(), 120)?.progress, 99);
});

test('watchPercent считает долю и не падает на нулевой длительности', () => {
  assert.equal(watchPercent(50, 100), 50);
  assert.equal(watchPercent(50, 0), 0);
  assert.equal(watchPercent(Number.NaN, 100), 0);
});

test('start не раньше порога и не в конце файла', () => {
  assert.equal(shouldStart({ path: '', position: 4, duration: 300, paused: false }), false);
  assert.equal(shouldStart({ path: '', position: 5, duration: 300, paused: false }), true);
  assert.equal(shouldStart({ path: '', position: 290, duration: 300, paused: false }), false);
  assert.equal(shouldStart({ path: '', position: 500, duration: 1000, paused: true }), false);
  assert.ok(START_AT_PERCENT >= 1);
});

test('finish на конце файла и после 90 %', () => {
  assert.equal(shouldFinish({ path: '', position: 997, duration: 1000, paused: false }), true);
  assert.equal(shouldFinish({ path: '', position: 901, duration: 1000, paused: false }), true);
  assert.equal(shouldFinish({ path: '', position: 500, duration: 1000, paused: false }), false);
  assert.equal(shouldFinish({ path: '', position: 0, duration: 0, paused: false }), false);
  assert.ok(WATCHED_PERCENT >= 80);
});

test('playerLabel: серия подписана названием, сезоном и номером', () => {
  const show = info({ kind: 'show', slug: 'mobland', season: 2, episode: 8 });
  assert.equal(playerLabel(show, 'Mobland'), 'Mobland S02E08');
  assert.equal(playerLabel(show, ''), 'The Matrix S02E08');
  assert.equal(playerLabel(show), 'The Matrix S02E08');
  // номер серии не задан — остаётся сезон
  assert.equal(playerLabel(info({ kind: 'show', season: 2, episode: null }), 'Mobland'), 'Mobland S02');
});

test('playerLabel: у фильма и сериала без сезона — только название', () => {
  assert.equal(playerLabel(info(), 'The Matrix'), 'The Matrix');
  assert.equal(playerLabel(info({ kind: 'show', season: null, episode: null }), 'Mobland'), 'Mobland');
  assert.equal(playerLabel(info({ title: '', kind: 'show', season: null }), '  '), '');
});

test('createScrobbleSessionId и scrobbleStateUrl', () => {
  const a = createScrobbleSessionId();
  const b = createScrobbleSessionId();
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(a, b);
  assert.equal(scrobbleStateUrl(), HELPER_URL);
  assert.equal(scrobbleStateUrl('s_1'), `${HELPER_URL}?session=s_1`);
});

test('scrobbleTargetKey различает фильмы и серии', () => {
  assert.equal(scrobbleTargetKey(info()), 'movie:the-matrix-1999');
  assert.equal(
    scrobbleTargetKey(info({ kind: 'show', slug: 'mobland', season: 2, episode: 8 })),
    'show:mobland:2:8'
  );
  assert.equal(scrobbleTargetKey(info({ kind: 'show', slug: 'mobland', season: 2, episode: null })), '');
});

test('didMarkWatched: разбирает action из ответа Trakt и 409', () => {
  assert.equal(didMarkWatched(201, JSON.stringify({ action: 'scrobble' }), 85), true);
  assert.equal(didMarkWatched(201, JSON.stringify({ action: 'pause' }), 40), false);
  assert.equal(didMarkWatched(201, JSON.stringify({ action: 'pause' }), 85), false);
  assert.equal(didMarkWatched(409, '', 85), true);
  assert.equal(didMarkWatched(409, '', 40), false);
  assert.equal(didMarkWatched(201, '', 80), true);
  assert.equal(didMarkWatched(500, JSON.stringify({ action: 'scrobble' }), 90), false);
});

test('createScrobbleManager: два параллельных сеанса mpv не мешают друг другу', async () => {
  const states = new Map<string, PlayerState | null>([
    ['s1', { path: '/ep1.mkv', position: 60, duration: 1000, paused: false, alive: true }],
    ['s2', { path: '/ep2.mkv', position: 120, duration: 1000, paused: false, alive: true }]
  ]);
  const sent: Array<{ action: string; body: ScrobblePayload }> = [];
  const watched: QueryInfo[] = [];

  const ep1 = info({ kind: 'show', slug: 'mobland', title: 'Mobland', season: 2, episode: 1 });
  const ep2 = info({ kind: 'show', slug: 'mobland', title: 'Mobland', season: 2, episode: 2 });

  const manager = createScrobbleManager({
    getAuth: async () => ({ clientId: 'cid', access: 'tok' }),
    readState: async (sid) => states.get(sid) ?? null,
    send: async (_cid, _acc, action, body) => {
      sent.push({ action, body });
      return { ok: true, watched: action === 'stop' && body.progress >= WATCHED_PERCENT };
    },
    onWatched: (item) => watched.push(item),
    startDelayMs: 60_000,
    pollMs: 60_000
  });

  assert.equal(manager.start('s1', ep1, 'Mobland S02E01'), true);
  assert.equal(manager.start('s2', ep2, 'Mobland S02E02'), true);
  assert.equal(manager.activeCount(), 2);

  await manager.probeAll();

  assert.equal(sent.length, 2);
  assert.equal(sent[0].action, 'start');
  assert.equal(sent[0].body.episode?.number, 1);
  assert.equal(sent[1].action, 'start');
  assert.equal(sent[1].body.episode?.number, 2);

  // pickFor выбирает свой сеанс для каждой карточки и знает общее число
  const pick1 = manager.pickFor(ep1);
  assert.equal(pick1.total, 2);
  assert.equal(pick1.active?.id, 's1');
  const pick2 = manager.pickFor(ep2);
  assert.equal(pick2.total, 2);
  assert.equal(pick2.active?.id, 's2');

  // первый mpv закрылся на 85%, второй продолжает играть на 40%
  states.set('s1', { path: '/ep1.mkv', position: 850, duration: 1000, paused: false, alive: false });
  states.set('s2', { path: '/ep2.mkv', position: 400, duration: 1000, paused: false, alive: true });

  await manager.probeAll();

  assert.equal(manager.activeCount(), 1);
  assert.equal(watched.length, 1);
  assert.equal(watched[0].episode, 1);
  assert.equal(sent.at(-1)?.action, 'stop');
  assert.equal(sent.at(-1)?.body.progress, 85);

  // второй сеанс жив и продолжает скробблиться
  const afterFirst = manager.pickFor(ep2);
  assert.equal(afterFirst.total, 1);
  assert.equal(afterFirst.active?.id, 's2');
  assert.equal(Math.round(afterFirst.active?.percent ?? 0), 40);

  await manager.stopAll();
  assert.equal(manager.activeCount(), 0);
});

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function httpGetJson(url: string): Promise<{ status: number; body: Record<string, unknown> | null }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : null });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: null });
          }
        });
      })
      .on('error', reject);
  });
}

function startFakeMpv(sockPath: string, props: { pos: number; dur: number; pause: boolean }) {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((conn) => {
    sockets.add(conn);
    conn.on('close', () => sockets.delete(conn));
    let buf = '';
    conn.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      while (buf.includes('\n')) {
        const idx = buf.indexOf('\n');
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as { command: string[]; request_id: number };
        const name = msg.command[1];
        const data =
          name === 'time-pos' ? props.pos : name === 'duration' ? props.dur : props.pause;
        conn.write(JSON.stringify({ data, error: 'success', request_id: msg.request_id }) + '\n');
      }
    });
  });

  return new Promise<{ close: () => Promise<void> }>((resolve, reject) => {
    server.on('error', reject);
    server.listen(sockPath, () => {
      resolve({
        close: () =>
          new Promise((done) => {
            for (const s of sockets) s.destroy();
            server.close(() => done());
          })
      });
    });
  });
}

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 6000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('waitFor timeout');
}

test('wna-scrobbler: два параллельных mpv делят один порт и независимо завершаются', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wna-scrobbler-test-'));
  const sock1 = path.join(dir, 'mpv1.sock');
  const sock2 = path.join(dir, 'mpv2.sock');
  const ctl = path.join(dir, 'ctl.sock');
  const port = await freePort();

  const props1 = { pos: 120, dur: 1000, pause: false };
  const props2 = { pos: 340, dur: 2000, pause: true };
  const mpv1 = await startFakeMpv(sock1, props1);
  const mpv2 = await startFakeMpv(sock2, props2);

  const scrobblerEnv = { ...process.env, XDG_STATE_HOME: dir };
  const proc1 = spawn(
    'python3',
    [SCROBBLER_BIN, '--socket', sock1, '--session', 'first', '--port', String(port), '--control-socket', ctl, '--grace', '1.5'],
    { stdio: 'ignore', env: scrobblerEnv }
  );

  try {
    await waitFor(async () => {
      try {
        const res = await httpGetJson(`http://127.0.0.1:${port}/state?session=first`);
        return res.status === 200 && res.body?.position === 120;
      } catch {
        return false;
      }
    });

    // второй wna-scrobbler передаёт сеанс первому через control-сокет и выходит с кодом 0
    const exit2 = await new Promise<number | null>((resolve) => {
      const proc2 = spawn(
        'python3',
        [SCROBBLER_BIN, '--socket', sock2, '--session', 'second', '--port', String(port), '--control-socket', ctl, '--grace', '1.5'],
        { stdio: 'ignore', env: scrobblerEnv }
      );
      proc2.on('exit', resolve);
    });
    assert.equal(exit2, 0);

    await waitFor(async () => {
      const res = await httpGetJson(`http://127.0.0.1:${port}/state?session=second`);
      return res.status === 200 && res.body?.position === 340 && res.body?.paused === true;
    });

    // оба сеанса активны одновременно
    const s1 = await httpGetJson(`http://127.0.0.1:${port}/state?session=first`);
    const s2 = await httpGetJson(`http://127.0.0.1:${port}/state?session=second`);
    assert.equal(s1.body?.position, 120);
    assert.equal(s1.body?.alive, true);
    assert.equal(s2.body?.position, 340);
    assert.equal(s2.body?.alive, true);

    // закрываем первый mpv: первый отдаёт alive=false, второй продолжает обновляться
    props1.pos = 850;
    await waitFor(async () => {
      const res = await httpGetJson(`http://127.0.0.1:${port}/state?session=first`);
      return res.body?.position === 850;
    });
    await mpv1.close();

    await waitFor(async () => {
      const res = await httpGetJson(`http://127.0.0.1:${port}/state?session=first`);
      return res.status === 200 && res.body?.alive === false && res.body?.position === 850;
    });

    props2.pos = 500;
    props2.pause = false;
    await waitFor(async () => {
      const res = await httpGetJson(`http://127.0.0.1:${port}/state?session=second`);
      return res.status === 200 && res.body?.alive === true && res.body?.position === 500;
    });

    // закрываем второй mpv — после grace-паузы помощник завершается сам
    await mpv2.close();
    const exit1 = await new Promise<number | null>((resolve) => {
      proc1.on('exit', resolve);
    });
    assert.equal(exit1, 0);
    assert.equal(fs.existsSync(ctl), false);
  } finally {
    proc1.kill();
    await mpv1.close().catch(() => {});
    await mpv2.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
