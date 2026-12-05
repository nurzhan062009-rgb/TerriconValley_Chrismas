import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { files, serveAsset } from './assets.mjs';
import { startBot } from './bot.mjs';
import { handleApi, maintainExchanges } from './server.mjs';

export function openDatabase(location = ':memory:') {
  const sqlite = new DatabaseSync(location);
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const name of ['0000_exchange', '0001_accounts', '0002_telegram'])
    sqlite.exec(readFileSync(new URL('./drizzle/' + name + '.sql', import.meta.url), 'utf8'));
  return {
    prepare(query) {
      const statement = sqlite.prepare(query);
      return { bind: (...params) => ({
        all: async () => ({ results: statement.all(...params) }),
        first: async () => statement.get(...params) || null,
        run: async () => ({ meta: { changes: Number(statement.run(...params).changes) } })
      }) };
    },
    close: () => sqlite.close()
  };
}

export function fetchLocal(request, db) {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith('/api/')) return handleApi(request, db, process.env);
  const file = Object.hasOwn(files, pathname) && files[pathname];
  if (!file) return serveAsset(request);
  const [filename, type] = file;
  const path = new URL('./dist/' + filename, import.meta.url);
  return serveAsset(request, existsSync(path) && { type, bytes: readFileSync(path) });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const envFile = new URL('./.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(fileURLToPath(envFile));
  const db = openDatabase(process.env.EXCHANGE_DATABASE || fileURLToPath(new URL('./exchange.sqlite', import.meta.url)));
  const tick = () => maintainExchanges(db, process.env).catch(console.error);
  startBot(db, process.env);
  tick();
  setInterval(tick, 60000).unref();
  const port = Number(process.env.PORT || 4173);
  const host = process.env.EXCHANGE_HOST || '127.0.0.1';
  createServer(async (req, res) => {
    try {
      const method = req.method;
      const request = new Request(new URL(req.url, 'http://' + req.headers.host), {
        headers: req.headers, method,
        ...(method === 'GET' || method === 'HEAD' ? {} : { body: req, duplex: 'half' })
      });
      const result = await fetchLocal(request, db);
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  }).listen(port, host, () => console.log('Local: http://' + host + ':' + port));
}
