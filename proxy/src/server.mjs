import { createServer } from 'node:http';
import { connect } from 'node:net';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { ConnectionDiagnostics, errorDetails } from './connection-diagnostics.ts';

const LIMIT = 1024 * 1024;
const list = value => (value ?? '').split(',').map(s => s.trim()).filter(Boolean);
export function configuredOrigins(value = process.env.ALLOWED_ORIGINS) {
  const origins = new Set(list(value));
  // Production and the alternate Pages frontend are operated by the same owner.
  if (origins.has('https://fox.horenso.dev')) origins.add('https://horenso.github.io');
  return [...origins];
}

const equal = (a, b) => !!a && !!b && Buffer.byteLength(a) === Buffer.byteLength(b)
  && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

export function createApp({
  token = process.env.PROXY_TOKEN,
  origins = configuredOrigins(),
  targets = list(process.env.ALLOWED_TARGETS),
  staticDir = resolve('client/dist'),
  fetchUpstream = fetch,
} = {}) {
  if (!token || !origins.length || !targets.length) throw Error('Proxy token, origins and targets are required');
  const root = resolve(staticDir);
  const sockets = new Set();
  const wss = new WebSocketServer({
    noServer: true, maxPayload: LIMIT, perMessageDeflate: false,
    handleProtocols: protocols => protocols.has('tcp-proxy') ? 'tcp-proxy' : false,
  });
  const reply = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', ...headers }); res.end(body);
  };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/health' && req.method === 'GET') {
        return reply(res, 200, '{"ok":true}', { 'Content-Type': 'application/json' });
      }
      if (url.pathname === '/proxy') return reply(res, 426, 'WebSocket required');
      if (url.pathname === '/fox/chessbook/TXWQFetchChessList') {
        const origin = req.headers.origin;
        if (!origins.includes(origin)) return reply(res, 403, 'Origin forbidden');
        const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
        if (req.method === 'OPTIONS') return reply(res, 204, '', {
          ...headers, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Allow-Headers': 'Authorization',
        });
        if (req.method !== 'GET') return reply(res, 405, 'GET required', headers);
        if (!equal(req.headers.authorization, `Bearer ${token}`)) return reply(res, 401, 'Unauthorized', headers);
        const target = new URL('https://newframe.foxwq.com/chessbook/TXWQFetchChessList');
        target.search = url.search;
        try {
          const upstream = await fetchUpstream(target, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
          const chunks = []; let size = 0;
          if (upstream.body) for await (const chunk of upstream.body) {
            size += chunk.length;
            if (size > LIMIT) throw Error('Oversized response');
            chunks.push(Buffer.from(chunk));
          }
          return reply(res, upstream.status, Buffer.concat(chunks), {
            ...headers, 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json',
          });
        } catch { return reply(res, 502, 'Fox game history failed', headers); }
      }
      if (url.pathname.startsWith('/fox/')) return reply(res, 404, 'Not found');
      if (!['GET', 'HEAD'].includes(req.method)) return reply(res, 405, 'GET required');
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); }
      catch { return reply(res, 400, 'Invalid path'); }
      let file = resolve(root, '.' + pathname);
      if (file !== root && !file.startsWith(root + sep)) return reply(res, 403, 'Forbidden');
      if (pathname.split('/').some(part => part.startsWith('.'))) return reply(res, 404, 'Not found');
      let info = await stat(file).catch(() => null);
      if (info?.isDirectory()) { file = resolve(file, 'index.html'); info = await stat(file).catch(() => null); }
      if (!info?.isFile()) {
        if (extname(pathname) || pathname.startsWith('/assets/')) return reply(res, 404, 'Not found');
        file = resolve(root, 'index.html'); info = await stat(file);
      }
      res.writeHead(200, {
        'Content-Type': types[extname(file)] ?? 'application/octet-stream',
        'Content-Length': info.size,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': file.startsWith(resolve(root, 'assets') + sep)
          ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(file);
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch { if (!res.headersSent) reply(res, 500, 'Internal server error'); else res.destroy(); }
  });
  server.on('upgrade', (req, socket, head) => {
    const reject = (status, message) => socket.end(
      `HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/proxy') return reject(404, 'Not Found');
    const protocols = list(req.headers['sec-websocket-protocol']);
    if (protocols[0] !== 'tcp-proxy' || !equal(protocols[1], token)) return reject(401, 'Unauthorized');
    if (!origins.includes(req.headers.origin)) return reject(403, 'Forbidden');
    const host = url.searchParams.get('host') ?? '', rawPort = url.searchParams.get('port') ?? '';
    const port = Number(rawPort);
    if (!/^[a-zA-Z0-9.-]+$/.test(host) || !/^\d{1,5}$/.test(rawPort) || port < 1 || port > 65535) return reject(400, 'Bad Request');
    if (!targets.includes(`${host}:${port}`)) return reject(403, 'Forbidden');
    // Validate the upgrade before opening the allowlisted TCP destination.
    if (req.method !== 'GET' || req.headers.upgrade?.toLowerCase() !== 'websocket'
      || req.headers['sec-websocket-version'] !== '13'
      || !/^[+/0-9A-Za-z]{22}==$/.test(req.headers['sec-websocket-key'] ?? '')) return reject(400, 'Bad Request');
    const suppliedId = url.searchParams.get('connection_id') ?? '';
    const diagnostics = new ConnectionDiagnostics({
      connectionId: /^[a-f0-9-]{36}$/i.test(suppliedId) ? suppliedId : randomUUID(),
      target: `${host}:${port}`,
    });
    diagnostics.event('proxy_connecting');
    const tcp = connect({ host, port });
    sockets.add(tcp);
    tcp.once('close', () => sockets.delete(tcp));
    tcp.pause();
    const timer = setTimeout(() => tcp.destroy(Error('TCP connection timeout')), 10000);
    let ws, closed = false;
    const shutdown = (code = 1000, reason = 'TCP connection closed', initiator = 'tcp_eof', details = {}) => {
      if (closed) return;
      closed = true; clearTimeout(timer);
      diagnostics.event('proxy_closed', { code, reason, initiator, ...details });
      tcp.destroy();
      if (ws) {
        ws.close(code, reason);
        const force = setTimeout(() => ws.terminate(), 5000); force.unref();
        ws.once('close', () => clearTimeout(force));
      } else if (!socket.destroyed) reject(502, 'Bad Gateway');
    };
    socket.on('error', () => shutdown(1011, 'WebSocket failed', 'websocket_error'));
    socket.once('close', () => shutdown(1000, 'TCP connection closed', 'websocket_close'));
    tcp.on('error', error => shutdown(1011, 'TCP connection failed', 'tcp_socket_error', errorDetails(error)));
    tcp.on('end', () => shutdown());
    tcp.once('connect', () => {
      clearTimeout(timer);
      if (closed || socket.destroyed) return tcp.destroy();
      wss.handleUpgrade(req, socket, head, client => {
        ws = client; diagnostics.event('proxy_open');
        let queued = 0;
        ws.on('message', (data, binary) => {
          if (closed) return;
          if (!binary) return shutdown(1003, 'Binary messages required', 'invalid_message');
          queued += data.length;
          if (queued > LIMIT) return shutdown(1009, 'Write buffer limit exceeded', 'write_buffer_limit');
          tcp.write(data, error => {
            queued -= data.length;
            if (error) shutdown(1011, 'TCP write failed', 'tcp_write_error', errorDetails(error));
            else diagnostics.sent(data.length);
          });
        });
        ws.on('close', (code, reason) => shutdown(1000, 'TCP connection closed', 'websocket_close', {
          peerCode: code, peerReason: reason.toString().slice(0, 123),
        }));
        ws.on('error', error => shutdown(1011, 'WebSocket failed', 'websocket_error', errorDetails(error)));
        tcp.on('data', data => {
          if (closed || ws.readyState !== WebSocket.OPEN) return;
          if (ws.bufferedAmount + data.length > LIMIT) return shutdown(1009, 'Read buffer limit exceeded', 'read_buffer_limit');
          tcp.pause();
          ws.send(data, { binary: true }, error => {
            if (error) shutdown(1011, 'WebSocket send failed', 'websocket_send_error', errorDetails(error));
            else { diagnostics.received(data.length); if (!closed) tcp.resume(); }
          });
        });
        tcp.resume();
      });
    });
  });
  return {
    server,
    close() {
      for (const ws of wss.clients) ws.terminate();
      for (const tcp of sockets) tcp.destroy();
      wss.close(); server.close();
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createApp();
  app.server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0', () => console.log('Fox client listening on port ' + (process.env.PORT ?? 8080)));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    app.close();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
