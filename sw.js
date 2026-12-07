// 하트로그 새 판 확인 장치
// 앱이 파일을 달라고 할 때마다 먼저 인터넷에서 새 파일을 받아 오고,
// 인터넷이 안 될 때만 핸드폰에 보관해 둔 파일을 쓴다.
const STORE = 'heartlog-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// ── 약 알림 ──
// 서버는 { hm: '08:00' } 처럼 시간만 보낸다. 약 이름은 핸드폰에 보관한 약 목록에서 찾는다.
const hmText = hm => { const [h, m] = hm.split(':').map(Number); return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')}`; };
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let data = {};
    try { data = e.data ? e.data.json() : {}; } catch {}
    const hm = data.hm || '';
    let names = [];
    try {
      const res = await caches.open('heartlog-data').then(c => c.match(new URL('./__meds.json', self.registration.scope).href));
      const meds = res ? await res.json() : [];
      const day = new Date().getDay();
      names = meds.filter(m => m.times.includes(hm) && (!m.days?.length || m.days.includes(day))).map(m => m.name);
    } catch {}
    const title = data.test ? '하트로그 시험 알림' : `약 드실 시간이에요${hm ? ' · ' + hmText(hm) : ''}`;
    const body = data.test ? '알림이 잘 와요. 약 먹을 시간에도 이렇게 알려 드려요.'
      : names.length ? `${names.join(', ')}을(를) 드실 시간이에요. 눌러서 "먹었어요"를 표시해 주세요.`
      : '눌러서 오늘 먹을 약을 확인해 주세요.';
    await self.registration.showNotification(title, {
      body, tag: 'med-' + (hm || 'test'), renotify: true,
      icon: new URL('./icons/icon-192.png', self.registration.scope).href,
      badge: new URL('./icons/icon-192.png', self.registration.scope).href,
      data: { url: new URL('./#schedule', self.registration.scope).href },
    });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || self.registration.scope;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if ('focus' in w) { await w.focus(); w.navigate?.(url).catch(() => {}); return; } }
    await self.clients.openWindow(url);
  })());
});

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
