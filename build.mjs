import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { files } from './assets.mjs';

const dir = name => new URL(name, import.meta.url);
const embedded = {};
for (const [path, [filename, type]] of Object.entries(files)) {
  const source = dir('./dist/' + filename);
  if (filename === 'intro.mp4' && !existsSync(source)) continue;
  embedded[path] = { type, data: readFileSync(source).toString('base64') };
}

mkdirSync(dir('./dist/server'), { recursive: true });
mkdirSync(dir('./dist/.openai'), { recursive: true });
cpSync(dir('./.openai/hosting.json'), dir('./dist/.openai/hosting.json'));
const server = readFileSync(dir('./server.mjs'), 'utf8');
const assetServer = readFileSync(dir('./assets.mjs'), 'utf8');
writeFileSync(dir('./dist/server/index.js'), server + '\n' + assetServer + '\n' + [
  'const embedded = ' + JSON.stringify(embedded) + ';',
  'const decodedAssets = new Map();',
  'export default {',
  '  scheduled(event, env, ctx) { ctx.waitUntil(maintainExchanges(env.DB, env)); },',
  '  fetch(request, env) {',
  '    const { pathname } = new URL(request.url);',
  "    if (pathname.startsWith('/api/')) return handleApi(request, env.DB, env);",
  '    if (!Object.hasOwn(embedded, pathname)) return serveAsset(request);',
  '    if (!decodedAssets.has(pathname)) {',
  '      const { type, data } = embedded[pathname];',
  '      decodedAssets.set(pathname, { type, bytes: Uint8Array.from(atob(data), char => char.charCodeAt(0)) });',
  '    }',
  '    return serveAsset(request, decodedAssets.get(pathname));',
  '  }',
  '};'
].join('\n') + '\n');
