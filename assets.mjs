export const files = {
  '/avatars.js': ['avatars.js', 'text/javascript; charset=utf-8'],
  '/heroes.js': ['heroes.js', 'text/javascript; charset=utf-8'],
  '/minigame.js': ['minigame.js', 'text/javascript; charset=utf-8'],
  '/lounge.css': ['lounge.css', 'text/css; charset=utf-8'],
  '/lounge.js': ['lounge.js', 'text/javascript; charset=utf-8'],
  '/lounge-sitting.webp': ['lounge-sitting.webp', 'image/webp'],
  '/lounge-room.webp': ['lounge-room.webp', 'image/webp'],
  '/gift-ideas.json': ['gift-ideas.json', 'application/json; charset=utf-8'],
  '/lobby-forest.webp': ['lobby-forest.webp', 'image/webp'],
  '/lobby-bag.webp': ['lobby-bag.webp', 'image/webp'],
  '/lobby-hero-0.webp': ['lobby-hero-0.webp', 'image/webp'],
  '/lobby-hero-1.webp': ['lobby-hero-1.webp', 'image/webp'],
  '/lobby-hero-2.webp': ['lobby-hero-2.webp', 'image/webp'],
  '/lobby-hero-3.webp': ['lobby-hero-3.webp', 'image/webp'],
  '/lobby-hero-4.webp': ['lobby-hero-4.webp', 'image/webp'],
  '/lobby-hero-5.webp': ['lobby-hero-5.webp', 'image/webp'],
  '/lobby-hero-6.webp': ['lobby-hero-6.webp', 'image/webp'],
  '/lobby-hero-7.webp': ['lobby-hero-7.webp', 'image/webp'],
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/landing.css': ['landing.css', 'text/css; charset=utf-8'],
  '/winter.css': ['winter.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/winter.js': ['winter.js', 'text/javascript; charset=utf-8'],
  '/winter-invitation.webp': ['winter-invitation.webp', 'image/webp'],
  '/winter-poster.webp': ['winter-poster.webp', 'image/webp'],
  '/guide.js': ['guide.js', 'text/javascript; charset=utf-8'],
  '/guide-scene.bundle.js': ['guide-scene.bundle.js', 'text/javascript; charset=utf-8'],
  '/guide-poster.webp': ['guide-poster.webp', 'image/webp'],
  '/lapland.webp': ['lapland.webp', 'image/webp'],
  '/winter-gifts.webp': ['winter-gifts.webp', 'image/webp'],
  '/winter-mailbox.webp': ['winter-mailbox.webp', 'image/webp'],
  '/winter-story.webp': ['winter-story.webp', 'image/webp'],
  '/winter-post.webp': ['winter-post.webp', 'image/webp'],
  '/winter-demo.webp': ['winter-demo.webp', 'image/webp'],
  '/winter-demo.mp4': ['winter-demo.mp4', 'video/mp4'],
  '/intro-poster.webp': ['intro-poster.webp', 'image/webp'],
  '/intro.mp4': ['intro.mp4', 'video/mp4'],
  ...Object.fromEntries(
    ['ded-moroz', 'snegurochka', 'wolf', 'hare', 'girl-pink', 'big-ear', 'bear', 'crocodile', 'old-man', 'cat']
      .flatMap(id => [
        ...([128, 256, 512].map(sz => [`/assets/avatars/${id}-${sz}.webp`, [`assets/avatars/${id}-${sz}.webp`, 'image/webp']])),
        [`/assets/avatars/${id}-diecut-256.webp`, [`assets/avatars/${id}-diecut-256.webp`, 'image/webp']]
      ])
  )
};

function videoRange(range, length) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2]) || length < 1) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(length - 1, Number(match[2])) : length - 1;
  if (start < 0 || end < start || start >= length || !Number.isSafeInteger(start)) return null;
  return { start, end };
}

export function serveAsset(request, asset) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
  const pathname = new URL(request.url).pathname;
  if (pathname === '/mood') return Response.redirect(new URL('/#mood', request.url), 302);
  if (!asset) return new Response('Страница не найдена', { status: 404 });
  const { type, bytes } = asset;
  const headers = {
      'Content-Type': type,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': type.startsWith('image/') ? 'public, max-age=86400' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://resources.cdn-kaspi.kz https://*.ozone.ru https://*.wbbasket.ru; media-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'self'"
  };
  if (pathname === '/') {
    headers['Content-Security-Policy'] += '; frame-src https://rutube.ru https://ok.ru';
    headers['Referrer-Policy'] = 'strict-origin-when-cross-origin';
  }
  if (type.startsWith('video/')) {
    headers['Accept-Ranges'] = 'bytes';
    const range = request.method === 'GET' && request.headers.get('Range');
    if (range) {
      const bounds = videoRange(range, bytes.byteLength);
      if (!bounds) {
        headers['Content-Range'] = 'bytes */' + bytes.byteLength;
        headers['Content-Length'] = '0';
        return new Response(null, { status: 416, headers });
      }
      const { start, end } = bounds;
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + bytes.byteLength;
      headers['Content-Length'] = String(end - start + 1);
      return new Response(bytes.subarray(start, end + 1), { status: 206, headers });
    }
  }
  return new Response(request.method === 'HEAD' ? null : bytes, { headers });
}
