/**
 * 홀덤 온라인 서버: 빌드된 웹 페이지(dist/)와 WebSocket(/ws)을 한 포트에서 제공.
 *   npm run build && npm run server   →  http://localhost:8787
 * 게임 진행(카드, 베팅 규칙)은 전부 서버가 하고, 각 접속자에게는 자기 카드만 보낸다.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import type { ServerMsg } from '../src/net/protocol';
import { Conn, Lobby } from './lobby';

const PORT = Number(process.env.PORT) || 8787;
const DIST = resolve(process.env.DIST_DIR ?? 'dist');
const MAX_MSG_BYTES = 4096;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const server = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    return;
  }
  if (!existsSync(DIST)) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }).end('dist/ 가 없습니다. 먼저 npm run build 를 실행하세요.');
    return;
  }
  let urlPath: string;
  try {
    urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = normalize(join(DIST, urlPath));
  if (file !== DIST && !file.startsWith(DIST + sep)) {
    res.writeHead(403).end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
});

const lobby = new Lobby();
lobby.startSweeper();
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG_BYTES });

wss.on('connection', (ws: WebSocket) => {
  const conn: Conn = {
    send(msg: ServerMsg) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
  };
  let alive = true;
  ws.on('pong', () => (alive = true));
  const ping = setInterval(() => {
    if (!alive) return ws.terminate();
    alive = false;
    ws.ping();
  }, 20_000);

  ws.on('message', (data) => {
    let msg: unknown;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return conn.send({ t: 'error', message: '잘못된 메시지' });
    }
    try {
      lobby.handle(conn, msg);
    } catch (e) {
      console.error('handle error', e);
      conn.send({ t: 'error', message: '서버 오류' });
    }
  });
  ws.on('close', () => {
    clearInterval(ping);
    lobby.disconnect(conn);
  });
});

server.listen(PORT, () => {
  console.log(`홀덤 서버: http://localhost:${PORT}`);
  for (const list of Object.values(networkInterfaces()))
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) console.log(`  같은 네트워크: http://${a.address}:${PORT}`);
});

const shutdown = () => {
  lobby.dispose();
  wss.close();
  server.close(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
