import { LIMITS } from '../../web/src/online/types';
import { createApp, DEFAULT_ORIGINS } from './app';
import { openDatabase } from './db';

const env = Bun.env;
const host = env.PIXEMBLY_HOST ?? '127.0.0.1';
const port = Number(env.PIXEMBLY_PORT ?? 5190);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PIXEMBLY_PORT must be a port number');
const dbPath = env.PIXEMBLY_DB ?? `${import.meta.dir}/../pixembly.sqlite`;
const origins = env.PIXEMBLY_ORIGINS
  ? env.PIXEMBLY_ORIGINS.split(',').map((o) => o.trim()).filter((o) => o !== '')
  : DEFAULT_ORIGINS;

const app = createApp({
  db: openDatabase(dbPath),
  origins,
  log: (line) => console.log(`${new Date().toISOString()} ${line}`),
});

const server = Bun.serve({
  hostname: host,
  port,
  // Bun stops anything larger before the app sees it; routes enforce their own smaller limits.
  maxRequestBodySize: LIMITS.snapshotBytes + 1024,
  fetch: (req, srv) => app.handle(req, srv.requestIP(req)?.address ?? 'unknown'),
});

console.log(`Pixembly registry on http://${server.hostname}:${server.port} (origins: ${origins.join(', ')})`);
