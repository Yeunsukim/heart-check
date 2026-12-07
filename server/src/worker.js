// 하트로그 약 알림 서버 (Cloudflare Workers)
// - POST /subscribe   { id, sub, slots: [{hm, days}], tz }  알림 받을 핸드폰과 시간표 저장
// - POST /unsubscribe { id }                                  알림 끄기
// - POST /test        { id }                                  시험 알림 바로 보내기
// - 1분마다: 지금이 누군가의 약 시간이면 알림 보내기
// 저장하는 것: 핸드폰 알림 주소, 알림 시간·요일, 시간대. 약 이름은 받지도 저장하지도 않는다.
import { sendPush } from './webpush.js';

// 알림 통로로 쓸 수 있는 곳 (다른 곳으로는 보내지 않는다)
const PUSH_HOSTS = [/\.googleapis\.com$/, /\.push\.apple\.com$/, /\.mozilla\.com$/, /\.notify\.windows\.com$/, /\.mozaws\.net$/];

function cors(req, env) {
  const origin = req.headers.get('Origin') || '';
  const ok = (env.ALLOW_ORIGINS || '').split(',').map(s => s.trim()).includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

const validId = id => typeof id === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(id);
function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && s.endpoint.length < 1200 && PUSH_HOSTS.some(r => r.test(u.hostname))
      && typeof s.keys?.p256dh === 'string' && s.keys.p256dh.length < 200
      && typeof s.keys?.auth === 'string' && s.keys.auth.length < 100;
  } catch { return false; }
}
function cleanSlots(slots) {
  if (!Array.isArray(slots)) return null;
  const out = [];
  for (const s of slots.slice(0, 60)) {
    if (typeof s?.hm !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.hm)) return null;
    const days = Array.isArray(s.days) ? [...new Set(s.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
    out.push({ hm: s.hm, days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] });
  }
  return out;
}
function validTz(tz) {
  if (typeof tz !== 'string' || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

function vapidOf(env) {
  return { publicKey: env.VAPID_PUBLIC, privateJwk: JSON.parse(env.VAPID_PRIVATE), subject: env.VAPID_SUBJECT };
}

// 그 시간대의 지금 시각: { hm: '08:00', day: 0~6 }
function localNow(ms, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, hour: '2-digit', minute: '2-digit', weekday: 'short',
  }).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  const h = parts.hour === '24' ? '00' : parts.hour;
  return { hm: `${h}:${parts.minute}`, day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday) };
}

// 알림 하나 보내고, 핸드폰이 알림을 끊었으면(404·410) 저장된 것도 지운다
async function deliver(env, row, payload) {
  const res = await sendPush(row, payload, vapidOf(env));
  if (res.status === 404 || res.status === 410) await env.DB.prepare('DELETE FROM subs WHERE id = ?').bind(row.id).run();
  return res.status;
}

export default {
  async fetch(req, env) {
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const path = new URL(req.url).pathname;
    if (req.method === 'GET' && path === '/') return json({ ok: true, name: 'heartlog-push' }, 200, h);
    if (req.method !== 'POST') return json({ error: 'method' }, 405, h);
    let b;
    try { b = await req.json(); } catch { return json({ error: 'json' }, 400, h); }
    if (!validId(b?.id)) return json({ error: 'id' }, 400, h);

    if (path === '/subscribe') {
      const slots = cleanSlots(b.slots);
      if (!validSub(b.sub) || !slots || !validTz(b.tz)) return json({ error: 'input' }, 400, h);
      await env.DB.prepare(`INSERT INTO subs (id, endpoint, p256dh, auth, slots, tz, updated) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
        slots = excluded.slots, tz = excluded.tz, updated = excluded.updated`)
        .bind(b.id, b.sub.endpoint, b.sub.keys.p256dh, b.sub.keys.auth, JSON.stringify(slots), b.tz, Date.now()).run();
      return json({ ok: true, slots: slots.length }, 200, h);
    }
    if (path === '/unsubscribe') {
      await env.DB.prepare('DELETE FROM subs WHERE id = ?').bind(b.id).run();
      return json({ ok: true }, 200, h);
    }
    if (path === '/test') {
      const row = await env.DB.prepare('SELECT * FROM subs WHERE id = ?').bind(b.id).first();
      if (!row) return json({ error: 'not subscribed' }, 404, h);
      const status = await deliver(env, row, { test: true });
      return json({ ok: status < 300, status }, status < 300 ? 200 : 502, h);
    }
    return json({ error: 'path' }, 404, h);
  },

  // 1분마다 실행
  async scheduled(event, env, ctx) {
    const { results } = await env.DB.prepare('SELECT * FROM subs').all();
    const jobs = [];
    for (const row of results || []) {
      let slots; try { slots = JSON.parse(row.slots); } catch { continue; }
      const now = localNow(event.scheduledTime, row.tz);
      if (slots.some(s => s.hm === now.hm && s.days.includes(now.day))) {
        jobs.push(deliver(env, row, { hm: now.hm }).catch(() => 0));
      }
    }
    ctx.waitUntil(Promise.all(jobs));
  },
};
