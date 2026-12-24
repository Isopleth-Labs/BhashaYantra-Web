import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalNotFound } from './v1-not-found.mjs';

const target = 'https://example.invalid/missing?from=untrusted';
const document = '<h1>404</h1>';

test('unknown HTML uses fixed bytes with no stale representation headers', async () => {
  const response = new Response('request-specific', {
    status: 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', ETag: 'old', 'Content-Length': '16', 'X-Frame-Options': 'DENY' },
  });
  const result = canonicalNotFound(new Request(target), response, document);
  assert.equal(result.status, 404);
  assert.equal(await result.text(), document);
  assert.equal(result.headers.get('ETag'), null);
  assert.equal(result.headers.get('Content-Length'), null);
  assert.equal(result.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
});

test('HEAD does not return the fallback body', () => {
  const response = new Response(null, { status: 404, headers: { 'Content-Type': 'text/html' } });
  assert.equal(canonicalNotFound(new Request(target, { method: 'HEAD' }), response, document).body, null);
});

test('normal pages, RSC, APIs and non-navigation requests pass through', () => {
  for (const [status, method, type] of [
    [200, 'GET', 'text/html'], [500, 'GET', 'text/html'], [404, 'GET', 'text/x-component'],
    [404, 'GET', 'application/json'], [404, 'POST', 'text/html'],
  ]) {
    const response = new Response('original', { status, headers: { 'Content-Type': type } });
    assert.equal(canonicalNotFound(new Request(target, { method }), response, document), response);
  }
});
