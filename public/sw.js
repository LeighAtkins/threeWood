// ThreeWood service worker: makes the game playable in a tunnel.
// Pages are network-first (so a new deploy shows up), everything else is
// served from cache and refreshed in the background.
const CACHE = 'threewood-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

// Media elements seek and loop using byte ranges. Keep one complete recording
// in the offline cache; a partial response cannot be stored in Cache Storage.
async function musicResponse(event) {
  const req = event.request;
  const cache = await caches.open(CACHE);
  let recording = await cache.match(req.url);
  if (!recording) {
    recording = await fetch(req.url);
    if (recording.status !== 200) return recording;
    event.waitUntil(cache.put(req.url, recording.clone()).catch(() => {}));
  }
  const range = req.headers.get('Range');
  if (!range) return recording;
  const size = Number(recording.headers.get('Content-Length'));
  if (range === 'bytes=0-' && size > 0 && !recording.headers.has('Content-Encoding')) {
    return new Response(recording.body, { status: 206, headers: {
      'Content-Type': 'audio/mpeg', 'Content-Length': String(size),
      'Content-Range': `bytes 0-${size - 1}/${size}`, 'Accept-Ranges': 'bytes',
    } });
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return recording;
  const data = await recording.blob();
  const start = match[1] ? Number(match[1]) : Math.max(0, data.size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), data.size - 1) : data.size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + data.size } });
  return new Response(data.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': 'audio/mpeg', 'Content-Length': String(end - start + 1),
    'Content-Range': `bytes ${start}-${end}/${data.size}`, 'Accept-Ranges': 'bytes',
  } });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/music/') && url.pathname.endsWith('.mp3')) {
    event.respondWith(musicResponse(event));
    return;
  }
  if (new URL(req.url).pathname.startsWith('/play-events/')) return; // never cache or replay engagement events
  if (req.url.includes('fresh=')) return; // the "is there a newer game?" check
  const put = (res) => {
    if (res && (res.ok || res.type === 'opaque')) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  };
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then(put).catch(() => caches.match(req).then((r) => r || caches.match('/'))));
    return;
  }
  event.respondWith(caches.match(req).then((hit) => {
    const fresh = fetch(req).then(put).catch(() => hit);
    return hit || fresh;
  }));
});
