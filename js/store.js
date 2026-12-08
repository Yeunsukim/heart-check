// 핸드폰 안에만 저장하는 기록과 내 정보 (서버로 보내지 않는다)
const KP = 'hc.profile', KR = 'hc.records';

function read(k, d) {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; }
}
function write(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
}

export const getProfile = () => read(KP, null);
export const saveProfile = p => write(KP, p);

export const getRecords = () => read(KR, []);
export function addRecord(rec) {
  const all = getRecords();
  rec.id = rec.id || String(Date.now());
  rec.time = rec.time || Date.now();
  all.push(rec);
  // 너무 많이 쌓이면 오래된 것부터 정리(최근 500개)
  write(KR, all.slice(-500));
  return rec;
}
export const findRecord = id => getRecords().find(r => r.id === id);
export const clearRecords = () => write(KR, []);

// ── 약: 약 목록과 먹은 기록 ──
// 약: { id, name, times: ['08:00', ...], days: [0..6] (0=일요일, 비어 있으면 매일) }
// 먹은 기록: { medId, day: 'YYYY-MM-DD', time: '08:00', at: 먹은 시각 }
const KM = 'hc.meds', KL = 'hc.medlog';
export const getMeds = () => read(KM, []);
export function saveMeds(list) { const ok = write(KM, list); mirrorMeds(list); return ok; }
export const getMedLog = () => read(KL, []);
export function setTaken(medId, day, time, taken) {
  let all = getMedLog().filter(l => !(l.medId === medId && l.day === day && l.time === time));
  if (taken) all.push({ medId, day, time, at: Date.now() });
  // 1년 넘은 기록은 정리
  const cut = dayKey(new Date(Date.now() - 400 * 864e5));
  write(KL, all.filter(l => l.day >= cut));
}
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// 알림 장치(sw.js)는 핸드폰 저장소를 못 읽어서, 약 목록 사본을 따로 넣어 둔다 (알림에 약 이름을 보여 주려고)
export function mirrorMeds(list = getMeds()) {
  if (!('caches' in self)) return;
  caches.open('heartlog-data')
    .then(c => c.put('./__meds.json', new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } })))
    .catch(() => {});
}

// ── 혈압 ──
// { id, time, sys, dia, pulse, arm: 'left'|'right', pos: 'sit'|'lie'|'stand', place: 'home'|'clinic',
//   tags: [], readings: [{ sys, dia, pulse }] (여러 번 잰 값), via: 'hand'|'photo'|'voice',
//   kind: 'one'|'guide'|'arms'|'orth', group: 같은 점검끼리 묶는 번호, step, medsOk: 그때까지 약을 다 먹었는지 }
const KB = 'hc.bp', KB7 = 'hc.bp7';
export const getBp = () => read(KB, []);
export const saveBp = list => write(KB, [...list].sort((a, b) => a.time - b.time).slice(-3000));
// 7일 집 혈압 점검: { start: 'YYYY-MM-DD' }
export const getBp7 = () => read(KB7, null);
export const setBp7 = v => { if (v) write(KB7, v); else { try { localStorage.removeItem(KB7); } catch {} } };

// ── 혈당 ──
// { id, time, v(mg/dL), when: 'fast'|'pre'|'post1'|'post2'|'bed'|'any', tags: [], via, meal: 음식 점검 번호, food, photo }
const KG = 'hc.glu';
export const getGlu = () => read(KG, []);
export const saveGlu = list => write(KG, [...list].sort((a, b) => a.time - b.time).slice(-3000));
// 그 밖의 작은 저장값 (음식 점검 진행 중, 발 점검, 위험 점검)
export const getKey = (k, d = null) => read(k, d);
export const setKey = (k, v) => { if (v == null) { try { localStorage.removeItem(k); } catch {} return true; } return write(k, v); };

// ── 혈관 건강: 발목-팔 혈압 비율 결과 ──
// { id, time, kind: 'abi', arm: {sys,dia,pulse}, armSide, ankR: {sys,dia,pulse}|null, ankL: …|null, abiR, abiL }
const KV = 'hc.vessel';
export const getVessel = () => read(KV, []);
export function addVessel(rec) {
  rec.id = rec.id || String(Date.now());
  rec.time = rec.time || Date.now();
  write(KV, [...getVessel(), rec].slice(-300));
  return rec;
}
