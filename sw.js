// 하트로그 새 판 확인 장치
// 앱이 파일을 달라고 할 때마다 먼저 인터넷에서 새 파일을 받아 오고,
// 인터넷이 안 될 때만 핸드폰에 보관해 둔 파일을 쓴다.
const STORE = 'heartlog-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-store' });
      if (res.ok) {
        const copy = res.clone();
        caches.open(STORE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      return hit || Response.error();
    }
  })());
});
