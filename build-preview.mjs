import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';

const output = resolve(process.argv[2] || 'pod-yolkoy-cinema.html');
const dist = new URL('./dist/', import.meta.url);
const names = ['index.html', 'style.css', 'landing.css', 'winter.css', 'winter.js', 'guide.js', 'app.js', 'guide-scene.bundle.js', 'lounge.css', 'lounge.js'];
let [html, base, landing, winterCSS, winter, guide, app, bundle, loungeCSS, lounge] = await Promise.all(
  names.map(name => readFile(new URL(name, dist), 'utf8'))
);
const alias = exportName => {
  const match = bundle.match(new RegExp('([\\w$]+) as ' + exportName + '\\b'));
  if (!match) throw new Error('Missing export: ' + exportName);
  return match[1];
};
const fileData = async name => 'data:image/webp;base64,' + (await readFile(new URL(name, dist))).toString('base64');
const urls = new Map(await Promise.all(['lobby-forest.webp', 'lobby-bag.webp', 'lobby-hero-0.webp', 'lobby-hero-1.webp', 'lobby-hero-2.webp', 'intro-poster.webp', 'winter-poster.webp', 'winter-invitation.webp', 'winter-gifts.webp', 'winter-mailbox.webp', 'winter-demo.webp', 'lapland.webp', 'guide-poster.webp', 'lounge-room.webp', 'lounge-sitting.webp'].map(async name =>
  ['/' + name, await fileData(name)]
)));
let css = base + '\n' + landing + '\n' + winterCSS + '\n' + loungeCSS;
for (const [path, uri] of urls) {
  css = css.replaceAll(path, uri);
  html = html.replaceAll('src="' + path + '"', 'src="' + uri + '"');
}
const replaceImport = (source, name) => source.replace(
  "import('/guide-scene.bundle.js')", 'Promise.resolve({' + name + ':' + alias(name) + '})'
);
guide = replaceImport(guide, 'createGuideScene');
winter = replaceImport(winter, 'createWinterScene');
for (const asset of ['intro.mp4', 'winter-demo.mp4']) {
  const uri = 'data:video/mp4;base64,' + (await readFile(new URL(asset, dist))).toString('base64');
  html = html.replace('="/' + asset + '"', '="' + uri + '"');
}
const notice = `
{
  const message = document.getElementById('toast');
  function offline(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    message.textContent = 'Формы обмена работают при запуске проекта из ZIP.';
    message.hidden = false;
    setTimeout(() => { message.hidden = true; }, 4600);
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-action="create"], [data-action="join"], [data-action="rooms"], [data-action="profile"], [data-action="demo"]')) offline(event);
    if (event.target.closest('[data-preview-home]')) {
      event.preventDefault();
      const start = new URL(location.href);
      start.hash = '';
      if (location.href !== start.href) history.pushState(null, '', start);
      location.reload();
    }
  }, true);
  document.getElementById('quick-join').addEventListener('submit', offline, true);
}`;
const giftData = 'window.__giftIdeas=' + JSON.stringify(JSON.parse(await readFile(new URL('gift-ideas.json', dist), 'utf8'))) + ';';
const module = [giftData, bundle, '{'+winter+'}', '{'+guide+'}', '{'+app+'}', '{'+lounge+'}', notice].join('\n').replace(/<\/script/gi, '<\\/script');
html = html
  .replace(/^\s*<link rel="preload"[^\n]+\n/m, '\n')
  .replace(/^\s*<link rel="stylesheet"[^\n]+\n/gm, '\n')
  .replace(/^\s*<script type="module" src="[^"]+"><\/script>[^\n]*\n/gm, '\n')
  .replace('</head>', '<style>' + css + '</style></head>')
  .replace('poster="/intro-poster.webp"', 'poster="' + urls.get('/intro-poster.webp') + '"')
  .replace('poster="/winter-demo.webp"', 'poster="' + urls.get('/winter-demo.webp') + '"')
  .replaceAll('href="/#', 'href="#')
  .replaceAll('href="/"', 'href="#" data-preview-home')
  .replace('</body>', () => '<script type="module">' + module + '</script></body>');
await writeFile(output, html);

console.log('Offline preview bytes:', Buffer.byteLength(html));



