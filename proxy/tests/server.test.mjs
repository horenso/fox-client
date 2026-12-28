import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { configuredOrigins, createApp } from '../src/server.mjs';

test('Docker server serves the SPA and enforces proxy restrictions with binary TCP relay', async t => {
  const records = [];
  t.mock.method(console, 'log', record => records.push(record));
  const directory = await mkdtemp(join(tmpdir(), 'fox-server-test-'));
  await writeFile(join(directory, 'index.html'), '<h1>Fox</h1>');
  const tcp = createServer(socket => socket.pipe(socket));
  tcp.listen(0, '127.0.0.1'); await once(tcp, 'listening');
  const token = 'a'.repeat(43), origin = 'https://fox.horenso.dev';
  const app = createApp({
    token, origins: configuredOrigins(origin),
    targets: [`127.0.0.1:${tcp.address().port}`], staticDir: directory,
  });
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening');
  t.after(async () => { app.close(); tcp.close(); await rm(directory, { recursive: true }); });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  assert.deepEqual(await (await fetch(base + '/health')).json(), { ok: true });
  assert.equal(await (await fetch(base + '/play')).text(), '<h1>Fox</h1>');
  assert.equal((await fetch(base + '/missing.js')).status, 404);
  assert.equal((await fetch(base + '/.env')).status, 404);
  assert.equal((await fetch(base + '/proxy')).status, 426);
  const history = base + '/fox/chessbook/TXWQFetchChessList';
  assert.equal((await fetch(history)).status, 403);
  assert.equal((await fetch(history, { headers: { Origin: origin } })).status, 401);
  assert.equal((await fetch(history, { method: 'OPTIONS', headers: { Origin: origin } })).status, 204);
  const url = base.replace('http:', 'ws:') + `/proxy?host=127.0.0.1&port=${tcp.address().port}`;
  async function rejected(address, protocols, headers, status) {
    const ws = new WebSocket(address, protocols, { headers });
    const result = await new Promise((resolve, reject) => {
      ws.once('unexpected-response', (req, res) => { res.resume(); resolve(res.statusCode); ws.terminate(); });
      ws.once('open', () => { ws.terminate(); reject(Error('Unexpected successful upgrade')); });
      ws.on('error', () => {});
    });
    assert.equal(result, status);
  }
  await rejected(url, ['tcp-proxy', 'invalid'], { Origin: origin }, 401);
  await rejected(url, ['tcp-proxy', token], { Origin: 'https://evil.example' }, 403);
  await rejected(url, ['tcp-proxy', token], {}, 403);
  await rejected(url.replace('/proxy?', '/unknown?'), ['tcp-proxy', token], { Origin: origin }, 404);
  await rejected(url.replace(`port=${tcp.address().port}`, 'port=0'), ['tcp-proxy', token], { Origin: origin }, 400);
  await rejected(url.replace(`port=${tcp.address().port}`, 'port=22'), ['tcp-proxy', token], { Origin: origin }, 403);
  await rejected(url, ['tcp-proxy', token], { Origin: 'https://horenso.github.io.evil.example' }, 403);
  const ws = new WebSocket(url, ['tcp-proxy', token], { origin: 'https://horenso.github.io' });
  await once(ws, 'open'); assert.equal(ws.protocol, 'tcp-proxy');
  const response = once(ws, 'message');
  ws.send(Buffer.from([0, 1, 255, 42]));
  const [data, binary] = await response;
  assert.equal(binary, true); assert.deepEqual(data, Buffer.from([0, 1, 255, 42]));
  const closed = once(ws, 'close'); ws.send('text is forbidden');
  assert.equal((await closed)[0], 1003);
  assert.deepEqual(records.map(record => record.event), ['proxy_connecting', 'proxy_open', 'proxy_closed']);
  const terminal = records.at(-1);
  assert.equal(terminal.initiator, 'invalid_message');
  assert.equal(terminal.sentBytes, 4); assert.equal(terminal.receivedBytes, 4);
  assert.equal(JSON.stringify(records).includes(token), false);
});

test('native history relay preserves client queries and enforces authentication, destination and size limits', async t => {
  const token = 'a'.repeat(43), origin = 'https://fox.horenso.dev';
  const query = '?uid=42&srcuid=7&time=1792700000&session=client-signature&token=%2B%2F8AAQ%3D%3D&host=evil.example';
  let requests = 0, mode = 'ok';
  const app = createApp({
    token, origins: [origin], targets: ['127.0.0.1:1'],
    fetchUpstream: async (target, options) => {
      requests++;
      assert.equal(target.origin, 'https://newframe.foxwq.com');
      assert.equal(target.pathname, '/chessbook/TXWQFetchChessList');
      assert.equal(target.search, query);
      assert.equal(options.headers, undefined, 'application credentials and Origin are not forwarded');
      assert.equal(options.redirect, 'manual');
      if (mode === 'error') throw Error('Upstream unavailable');
      if (mode === 'oversized') return new Response('x'.repeat(1024 * 1024 + 1));
      return new Response('fox-response', {
        status: mode === 'forbidden' ? 403 : 200, headers: { 'Content-Type': 'text/plain' },
      });
    },
  });
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening');
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const endpoint = base + '/fox/chessbook/TXWQFetchChessList' + query;
  const headers = { Origin: origin, Authorization: `Bearer ${token}` };
  const preflight = await fetch(endpoint, { method: 'OPTIONS', headers });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET');
  assert.equal((await fetch(endpoint, { headers: { ...headers, Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await fetch(endpoint, { headers: { ...headers, Authorization: 'wrong' } })).status, 401);
  assert.equal((await fetch(endpoint, { method: 'POST', headers })).status, 405);
  assert.equal((await fetch(base + '/fox/cgi/UpdateToken', { headers })).status, 404);
  assert.equal(requests, 0);
  const response = await fetch(endpoint, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(response.headers.get('Content-Type'), 'text/plain');
  assert.equal(await response.text(), 'fox-response');
  mode = 'forbidden';
  const forbidden = await fetch(endpoint, { headers });
  assert.equal(forbidden.status, 403); assert.equal(await forbidden.text(), 'fox-response');
  for (mode of ['oversized', 'error']) {
    const failed = await fetch(endpoint, { headers });
    assert.equal(failed.status, 502);
    assert.equal(await failed.text(), 'Fox game history failed');
  }
  assert.equal(requests, 4);
});
