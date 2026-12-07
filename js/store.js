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
