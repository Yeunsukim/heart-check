// 약 알림(푸시) 켜기·끄기와 서버에 알림 시간 알려 주기
// 서버에는 알림 시간·요일·시간대만 보낸다. 약 이름은 보내지 않는다(알림이 오면 핸드폰 안에서 채운다).
import { getMeds, mirrorMeds } from './store.js?v=20261208c';

// 알림 서버 주소 (Cloudflare에 올린 뒤 채운다. 비어 있으면 "준비 중"으로 보인다)
export const PUSH_SERVER = 'https://heartlog-push.heartlog-push.workers.dev';
const VAPID_PUBLIC = 'BHZk8WLtiecvwnercUZH6TqnZFOxV1ME17iXSh8ucF5uSFATo3Q6TisgCHSMDaTDTnM6GhN1RUFT0_e-6zguMbg';
const KID = 'hc.pushId';

const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function myId() {
  let id = localStorage.getItem(KID);
  if (!id) { id = crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now(); localStorage.setItem(KID, id); }
  return id;
}
function keyBytes(b64) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - b64.length % 4) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
// 서버로 보낼 알림 시간표: [{ hm: '08:00', days: [0..6] }] (같은 시간은 요일을 합친다)
function slotsForServer() {
  const map = new Map();
  for (const m of getMeds()) {
    const days = m.days?.length ? m.days : [0, 1, 2, 3, 4, 5, 6];
    for (const t of m.times) { const s = map.get(t) || new Set(); days.forEach(d => s.add(d)); map.set(t, s); }
  }
  return [...map.entries()].map(([hm, s]) => ({ hm, days: [...s].sort() }));
}
async function currentSub() {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
async function post(path, body) {
  const r = await fetch(PUSH_SERVER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('server ' + r.status);
  return r.json().catch(() => ({}));
}

// 약 목록이 바뀌면 서버의 알림 시간표도 바꾼다
export async function syncPush() {
  mirrorMeds();
  if (!PUSH_SERVER) return;
  try {
    const sub = await currentSub();
    if (!sub || Notification.permission !== 'granted') return;
    await post('/subscribe', { id: myId(), sub: sub.toJSON(), slots: slotsForServer(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  } catch {}
}

async function turnOn() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'denied';
  const reg = await navigator.serviceWorker.register('./sw.js');
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
  mirrorMeds();
  await post('/subscribe', { id: myId(), sub: sub.toJSON(), slots: slotsForServer(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  return 'on';
}
async function turnOff() {
  const sub = await currentSub();
  try { await post('/unsubscribe', { id: myId() }); } catch {}
  if (sub) await sub.unsubscribe().catch(() => {});
}

// 일정 화면의 "약 알림" 카드
export async function drawPushCard(el) {
  if (!el) return;
  const card = (body) => { el.innerHTML = `<div class="card glass pushcard"><h3><i class="material-icons">notifications_active</i>약 알림</h3>${body}</div>`; };
  if (!PUSH_SERVER) return card('<p>약 먹을 시간에 핸드폰 알림을 보내 주는 기능을 준비하고 있어요.</p>');
  if (isIOS && !standalone) return card('<p>아이폰은 <b>홈 화면에 추가한 하트로그 앱</b>에서만 알림을 받을 수 있어요. 사파리 아래 공유 버튼 → "홈 화면에 추가"를 누른 뒤, 홈 화면의 하트로그로 열어 주세요.</p>');
  if (!supported()) return card('<p>이 핸드폰(또는 브라우저)은 알림을 받을 수 없어요. 아이폰은 iOS 16.4 이상이 필요해요.</p>');
  if (Notification.permission === 'denied') return card('<p>알림이 꺼져 있어요. 핸드폰 <b>설정 → 알림 → 하트로그</b>에서 "알림 허용"을 켜 주세요.</p>');

  const sub = await currentSub();
  const on = sub && Notification.permission === 'granted';
  if (on) {
    card(`<p class="on-state">알림이 켜져 있어요. 정한 시간마다 알림이 와요.</p>
      <div class="row2"><button class="btn" id="pushTest"><i class="material-icons">send</i>시험 알림</button>
      <button class="btn ghost" id="pushOff"><i class="material-icons">notifications_off</i>알림 끄기</button></div>`);
    syncPush();
  } else {
    card(`<p>약 먹을 시간이 되면 앱이 꺼져 있어도 알림을 보내 드려요. 처음 한 번 "허용"을 눌러 주세요.</p>
      <button class="btn primary" id="pushOn"><i class="material-icons">notifications</i>알림 켜기</button>`);
  }
  const say = t => { const p = el.querySelector('p'); if (p) { p.className = ''; p.textContent = t; } };
  el.querySelector('#pushOn')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true; say('알림을 켜는 중이에요…');
    try {
      const r = await turnOn();
      if (r === 'denied') { drawPushCard(el); return; }
      drawPushCard(el);
    } catch { say('알림을 켜지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'); e.currentTarget.disabled = false; }
  });
  el.querySelector('#pushOff')?.addEventListener('click', async () => { await turnOff(); drawPushCard(el); });
  el.querySelector('#pushTest')?.addEventListener('click', async e => {
    e.currentTarget.disabled = true;
    try { await syncPush(); await post('/test', { id: myId() }); say('시험 알림을 보냈어요. 몇 초 안에 와요.'); }
    catch { say('시험 알림을 보내지 못했어요. 인터넷 연결을 확인해 주세요.'); }
    setTimeout(() => { e.currentTarget.disabled = false; }, 3000);
  });
}
