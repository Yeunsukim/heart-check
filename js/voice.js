// 말로 혈압 넣기: "백삼십에 팔십오, 맥박 칠십이" → { sys: 130, dia: 85, pulse: 72 }
// 핸드폰에 들어 있는 받아쓰기 기능을 쓴다.

const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = () => !!Rec;

const DIG = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 륙: 6, 칠: 7, 팔: 8, 구: 9 };
const UNIT = { 십: 10, 백: 100, 천: 1000 };

// "백삼십" → 130
function sino(w) {
  let total = 0, cur = 0;
  for (const ch of w) {
    if (ch in DIG) cur = DIG[ch];
    else if (ch in UNIT) { total += (cur || 1) * UNIT[ch]; cur = 0; }
  }
  return total + cur;
}

// 한글 숫자 말을 아라비아 숫자로 (한 글자짜리 "이", "오"는 조사일 수 있어 빼고, 십·백이 들어간 것만)
const toDigits = text => String(text || '').replace(/,/g, ' ')
  .replace(/[영공일이삼사오육륙칠팔구십백천]{2,}/g, w => (/[십백천]/.test(w) ? ` ${sino(w)} ` : w));

// 혈당처럼 숫자 하나: "백오" → 105
export function parseOne(text, min = 20, max = 600) {
  const m = toDigits(text).match(/\d{2,3}/g) || [];
  const n = m.map(Number).find(v => v >= min && v <= max);
  return n ?? null;
}

export function parseBp(text) {
  const t = toDigits(text);
  const out = { sys: null, dia: null, pulse: null };
  const nums = [];
  const re = /(\d{2,3})/g;
  let m;
  while ((m = re.exec(t))) nums.push({ n: Number(m[1]), at: m.index });
  const before = (at, words) => { const s = t.slice(Math.max(0, at - 8), at); return words.some(w => s.includes(w)); };
  const rest = [];
  for (const x of nums) {
    if (before(x.at, ['맥박', '심박', '맥이', '펄스'])) out.pulse ??= x.n;
    else if (before(x.at, ['아래', '이완', '최저', '낮은'])) out.dia ??= x.n;
    else if (before(x.at, ['위', '수축', '최고', '높은'])) out.sys ??= x.n;
    else rest.push(x.n);
  }
  for (const k of ['sys', 'dia', 'pulse']) if (out[k] == null && rest.length) out[k] = rest.shift();
  if (out.sys != null && (out.sys < 60 || out.sys > 260)) out.sys = null;
  if (out.dia != null && (out.dia < 30 || out.dia > 160)) out.dia = null;
  if (out.pulse != null && (out.pulse < 30 || out.pulse > 220)) out.pulse = null;
  return out;
}

// 듣기 시작. 끝나면 onDone(읽은 글, 숫자) 또는 onError(이유)
export function listen({ onHear, onDone, onError, parse = parseBp }) {
  const r = new Rec();
  r.lang = 'ko-KR';
  r.interimResults = true;
  r.maxAlternatives = 3;
  r.continuous = false;
  let final = '', best = null;
  r.onresult = e => {
    let txt = '';
    for (let i = 0; i < e.results.length; i++) {
      const res = e.results[i];
      // 여러 후보 중 숫자가 가장 많이 나온 것을 고른다
      let pick = res[0].transcript, pickN = -1;
      for (let j = 0; j < res.length; j++) {
        const p = parse(res[j].transcript), n = typeof p === 'number' ? 1 : p && typeof p === 'object' ? Object.values(p).filter(v => v != null).length : 0;
        if (n > pickN) { pickN = n; pick = res[j].transcript; }
      }
      txt += pick;
      if (res.isFinal) final = txt;
    }
    onHear?.(txt);
    best = txt;
  };
  let over = false;
  r.onerror = e => {
    if (over || (e.error === 'no-speech' && best)) return;
    over = true;
    onError?.(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'no-speech' ? 'silent' : 'fail');
  };
  r.onend = () => {
    if (over) return;
    over = true;
    const t = final || best || '';
    if (t) onDone?.(t, parse(t)); else onError?.('silent');
  };
  try { r.start(); } catch { onError?.('fail'); }
  return { stop: () => { try { r.stop(); } catch {} } };
}
