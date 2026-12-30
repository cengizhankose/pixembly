import { SQL } from 'bun';
import { createApp, type Asset } from './app';
import { KEEP_DAYS, Store } from './store';

function need(name: string): string {
  const v = Bun.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

/** The whole site is about a megabyte: keep it packed in memory. */
export async function loadAssets(dist: string, own: string): Promise<Map<string, Asset>> {
  const assets = new Map<string, Asset>();
  const add = async (path: string, file: string) => {
    const body = new Uint8Array(await Bun.file(file).arrayBuffer());
    const type = file.endsWith('.wasm') ? 'application/wasm' : Bun.file(file).type;
    const gzip = /woff2?$/.test(file) ? null : new Uint8Array(Bun.gzipSync(body, { level: 9 }));
    assets.set(path, { body, gzip, type });
  };
  for await (const f of new Bun.Glob('**/*').scan(dist)) await add(`/${f}`, `${dist}/${f}`);
  for (const f of ['inbox.html', 'inbox.js', 'privacy.html']) await add(`/${f}`, `${own}/${f}`);
  return assets;
}

if (import.meta.main) {
  // The database sits behind a transaction pooler, where a prepared statement may meet another connection.
  const store = new Store(new SQL(need('DATABASE_URL'), { max: 5, idleTimeout: 60, connectionTimeout: 10, prepare: false }));
  // Only the code: a database error can quote the row.
  const code = (e: unknown) => (e as { code?: string }).code ?? 'error';
  const cleanup = async () => {
    try {
      console.log(`deleted ${await store.cleanup()} visits older than ${KEEP_DAYS} days`);
    } catch (e) {
      console.error(`cleanup failed: ${code(e)}`);
    }
  };
  // Joined players can play without the database, so a slow one must not keep the site from starting.
  void (async () => {
    for (let wait = 1000; ; wait = Math.min(wait * 2, 60_000)) {
      try {
        await store.migrate();
        console.log('storage ready');
        break;
      } catch (e) {
        console.error(`storage not ready: ${code(e)}`);
        await Bun.sleep(wait);
      }
    }
    await cleanup();
    setInterval(cleanup, 86_400_000);
  })();
  const app = createApp({
    store,
    assets: await loadAssets(Bun.env.DIST ?? `${import.meta.dir}/../web/dist`, import.meta.dir),
    secret: need('SESSION_SECRET'),
    inboxPassword: need('INBOX_PASSWORD'),
    secure: Bun.env.INSECURE_COOKIES !== '1',
    log: (line) => console.error(line),
  });
  const server = Bun.serve({
    port: Number(Bun.env.PORT ?? 3000),
    maxRequestBodySize: 64 * 1024,
    fetch: (req, srv) => app(req, req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? srv.requestIP(req)?.address ?? ''),
  });
  console.log(`Pixembly site on :${server.port}`);
}
