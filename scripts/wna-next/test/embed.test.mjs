import { test } from 'node:test';
import assert from 'node:assert/strict';

import { blocksEmbedding } from '../src/core/embed.js';

const TRAKT = 'https://app.trakt.tv';

test('нет заголовков — встраивать можно', () => {
  assert.equal(blocksEmbedding('', TRAKT), false);
  assert.equal(blocksEmbedding('content-type: text/html', TRAKT), false);
});

test('X-Frame-Options: DENY и SAMEORIGIN запрещают', () => {
  assert.equal(blocksEmbedding('x-frame-options: DENY', TRAKT), true);
  assert.equal(blocksEmbedding('X-Frame-Options: SAMEORIGIN', TRAKT), true);
  assert.equal(blocksEmbedding('x-frame-options: sameorigin\r\ncontent-type: text/html', TRAKT), true);
});

test('X-Frame-Options: ALLOW-FROM разрешает только указанный origin', () => {
  assert.equal(blocksEmbedding('x-frame-options: ALLOW-FROM https://app.trakt.tv', TRAKT), false);
  assert.equal(blocksEmbedding('x-frame-options: ALLOW-FROM https://example.com', TRAKT), true);
});

test('CSP frame-ancestors: self и чужие домены запрещают', () => {
  assert.equal(blocksEmbedding("content-security-policy: frame-ancestors 'self'", TRAKT), true);
  assert.equal(
    blocksEmbedding('content-security-policy: default-src *; frame-ancestors https://example.com', TRAKT),
    true
  );
});

test('CSP frame-ancestors разрешает trakt и *', () => {
  assert.equal(
    blocksEmbedding("content-security-policy: frame-ancestors 'self' https://app.trakt.tv", TRAKT),
    false
  );
  assert.equal(blocksEmbedding('content-security-policy: frame-ancestors *', TRAKT), false);
});

test('заголовки в нижнем регистре и с переводом строки тоже читаются', () => {
  assert.equal(blocksEmbedding('set-cookie: a=1\r\nx-frame-options: DENY\r\n', TRAKT), true);
});
