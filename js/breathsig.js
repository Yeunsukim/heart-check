// 호흡 신호 계산: 배 위에 올린 핸드폰의 기울기 변화(움직임 감지기)로 숨을 센다.
// 숨을 들이쉬면 배가 부풀어 핸드폰이 아주 조금 기울고, 내쉬면 돌아온다. 그 오르내림을 센다.

export const FS = 10; // 계산은 1초에 10번 값으로 맞춘다

// 50~60Hz 원래 값 → 0.1초 칸마다 평균 (사라진 칸은 앞 값으로 채움)
export function resample(raw) {
  if (!raw.length) return { t: [], a: [[], [], []], mot: [] };
  const t0 = raw[0].t, n = Math.floor((raw[raw.length - 1].t - t0) * FS) + 1;
  const sum = [new Float64Array(n), new Float64Array(n), new Float64Array(n)], cnt = new Float64Array(n);
  const sq = new Float64Array(n), mag = new Float64Array(n);
  for (const s of raw) {
    const i = Math.min(n - 1, Math.floor((s.t - t0) * FS));
    sum[0][i] += s.x; sum[1][i] += s.y; sum[2][i] += s.z; cnt[i]++;
    const m = Math.hypot(s.x, s.y, s.z); mag[i] += m; sq[i] += m * m;
  }
  const a = [[], [], []], t = [], mot = [];
  for (let i = 0; i < n; i++) {
    if (cnt[i]) for (let k = 0; k < 3; k++) a[k].push(sum[k][i] / cnt[i]);
    else for (let k = 0; k < 3; k++) a[k].push(i ? a[k][i - 1] : 0);
    t.push(i / FS);
    // 0.1초 안에서 흔들린 정도 (몸을 움직이면 커진다)
    mot.push(cnt[i] > 1 ? Math.sqrt(Math.max(0, sq[i] / cnt[i] - (mag[i] / cnt[i]) ** 2)) : 0);
  }
  return { t, a, mot };
}

const movAvg = (x, w) => {
  const h = Math.floor(w / 2), out = new Array(x.length);
  let s = 0, lo = 0, hi = -1;
  for (let i = 0; i < x.length; i++) {
    const L = Math.max(0, i - h), R = Math.min(x.length - 1, i + h);
    while (hi < R) s += x[++hi];
    while (lo < L) s -= x[lo++];
    out[i] = s / (hi - lo + 1);
  }
  return out;
};
const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
const median = a => { const b = [...a].sort((p, q) => p - q); return b.length ? (b[b.length >> 1] + b[(b.length - 1) >> 1]) / 2 : 0; };
const pct = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.max(0, Math.round((b.length - 1) * p)))]; };

// 숨 쉬는 빠르기(분당 4~45회)만 남기기: 12초 평균을 빼고 0.5초씩 두 번 부드럽게
export function band(x, light = false) {
  const slow = movAvg(x, 12 * FS + 1);
  const d = x.map((v, i) => v - slow[i]);
  return light ? movAvg(d, 3) : movAvg(movAvg(d, 5), 5);
}

// 세 방향 중 숨 때문에 가장 크게 움직이는 방향(주성분)으로 한 줄 신호를 만든다
export function principal(axes) {
  const n = axes[0].length, C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < n; i++) for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) C[p][q] += axes[p][i] * axes[q][i];
  let v = [1, 1, 1];
  for (let it = 0; it < 40; it++) {
    const w = [0, 1, 2].map(p => C[p][0] * v[0] + C[p][1] * v[1] + C[p][2] * v[2]);
    const m = Math.hypot(...w) || 1;
    v = w.map(x => x / m);
  }
  const sig = new Array(n);
  for (let i = 0; i < n; i++) sig[i] = axes[0][i] * v[0] + axes[1][i] * v[1] + axes[2][i] * v[2];
  return { sig, v };
}

// 들숨·날숨 찾기: 위아래 문턱을 넘나드는 것을 한 번의 숨으로 센다
export function findBreaths(x, t, xl = x) {
  const sd = std(x), h = 0.3 * sd;
  const ups = [], downs = [];
  let state = 0; // 0: 모름, 1: 위, -1: 아래
  for (let i = 0; i < x.length; i++) {
    if (state !== 1 && x[i] > h) {
      // 너무 짧은 숨(1.3초 미만)은 떨림으로 보고 합친다
      if (!ups.length || t[i] - ups[ups.length - 1] >= 1.3) { ups.push(t[i]); state = 1; } else state = 1;
    } else if (state !== -1 && x[i] < -h) { downs.push(t[i]); state = -1; }
  }
  // 꼭대기·바닥
  const peaks = [], troughs = [];
  const idx = tt => Math.round(tt * FS);
  const evs = [...ups.map(u => ({ t: u, k: 'u' })), ...downs.map(d => ({ t: d, k: 'd' }))].sort((a, b) => a.t - b.t);
  for (let e = 0; e < evs.length - 1; e++) {
    const a = idx(evs[e].t), b = idx(evs[e + 1].t);
    if (b <= a) continue;
    let best = a;
    // 꼭대기·바닥 시각은 덜 부드럽게 만든 신호(xl)에서 찾는다 (들숨·날숨 길이가 덜 뭉개지게)
    const lo = Math.max(0, a - 8), hi = Math.min(xl.length, b + 8);
    best = lo;
    for (let i = lo; i < hi; i++) if (evs[e].k === 'u' ? xl[i] > xl[best] : xl[i] < xl[best]) best = i;
    (evs[e].k === 'u' ? peaks : troughs).push(t[best]);
  }
  return { ups, downs, peaks, troughs, h };
}

// 들숨:날숨 비율. sign = 1이면 신호가 올라가는 쪽이 들숨
function ieRatio(peaks, troughs, sign) {
  const top = sign > 0 ? peaks : troughs, bot = sign > 0 ? troughs : peaks;
  const ins = [], exs = [];
  for (const p of top) {
    const before = bot.filter(b => b < p).pop(), after = bot.find(b => b > p);
    if (before != null && after != null && p - before < 10 && after - p < 15) { ins.push(p - before); exs.push(after - p); }
  }
  if (ins.length < 3) return null;
  return { inh: median(ins), exh: median(exs), ratio: median(exs) / median(ins) };
}

// 전체 분석. raw: [{t(초), x, y, z}], calib: { from, to } (크게 들이쉰 구간, 초) 있으면 들숨 방향을 정한다
export function analyze(raw, { calib, start = 0 } = {}) {
  if (raw.length < 20) return { bad: 'short', n: 0 };
  // 시각은 첫 값 기준으로 바꾼다
  const T0 = raw[0].t;
  start -= T0;
  if (calib) calib = { from: calib.from - T0, to: calib.to - T0 };
  const R = resample(raw);
  const fil = R.a.map(band);
  // 측정 구간만 (처음 start초는 자리 잡기)
  const i0 = Math.min(R.t.length, Math.round(start * FS));
  const cut = arr => arr.slice(i0);
  const t = cut(R.t).map(v => v - start), axes = fil.map(cut), mot = cut(R.mot);
  const dur = t.length / FS;
  if (dur < 20) return { bad: 'short' };
  // 움직임: 0.1초 흔들림이 큰 칸이 많으면 몸을 움직인 것
  const movedSec = mot.filter(m => m > 0.18).length / FS;
  const { sig, v } = principal(axes);
  const lightAxes = R.a.map(x => cut(band(x, true)));
  const sigL = lightAxes[0].map((_, i) => lightAxes[0][i] * v[0] + lightAxes[1][i] * v[1] + lightAxes[2][i] * v[2]);
  const amp = pct(sig, 0.95) - pct(sig, 0.05);
  const B = findBreaths(sig, t, sigL);
  const n = B.ups.length;
  const iv = B.ups.slice(1).map((u, i) => u - B.ups[i]);
  const out = { dur: Math.round(dur), amp, moved: Math.round(movedSec), n, wave: sig.filter((_, i) => i % 2 === 0).map(x => +x.toFixed(4)) };
  if (movedSec > dur * 0.25) return { ...out, bad: 'moved' };
  if (amp < 0.012 || n < 2) return { ...out, bad: 'weak' };
  const rate = (n - 1) / (B.ups[n - 1] - B.ups[0]) * 60;
  const med = median(iv);
  const cv = iv.length >= 3 ? std(iv) / mean(iv) : 0;
  // 숨 멈춤: 10초 넘게 숨이 없던 곳 (처음과 끝 포함)
  const gaps = [B.ups[0], ...iv, dur - B.ups[n - 1]];
  const pauses = gaps.filter(g => g >= Math.max(10, med * 2.2)).map(g => Math.round(g));
  // 들숨 방향: 크게 들이쉰 구간에서 신호가 오른 쪽
  let sign = 0;
  if (calib) {
    const c0 = Math.round(calib.from * FS), c1 = Math.round(calib.to * FS);
    if (c1 > c0 + 5 && c1 < R.t.length) {
      // 자리 잡기 구간은 12초 평균이 덜 쌓였을 수 있어 원래 값(부드럽게만)으로 본다
      const sm = R.a.map(x => movAvg(x, 5));
      const d = [0, 1, 2].map(k => sm[k][c1] - sm[k][c0]);
      const proj = d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
      if (Math.abs(proj) > amp * 0.25) sign = Math.sign(proj);
    }
  }
  const ie = sign ? ieRatio(B.peaks, B.troughs, sign) : null;
  return { ...out, rate: Math.round(rate * 10) / 10, cv: Math.round(cv * 100) / 100, pauses, ie, ups: B.ups.map(u => +u.toFixed(1)), sign };
}

// 판정 (쉬고 있는 어른 기준. 대한의학회·영국 NEWS2 조기경보 점수를 참고)
export function judgeBreath(r, prof = {}) {
  if (r.bad) return { lv: -1, name: '다시 재 주세요' };
  const f = [];
  const R = r.rate;
  if (R >= 30) f.push({ key: 'vfast', lv: 3 });
  else if (R > 24) f.push({ key: 'fast', lv: 2 });
  else if (R > 20) f.push({ key: 'bitfast', lv: 1 });
  else if (R < 8) f.push({ key: 'vslow', lv: 3 });
  else if (R < 10) f.push({ key: 'slow', lv: 2 });
  else if (R < 12 && !r.pauses?.length) f.push({ key: 'bitslow', lv: 0 }); // 숨 멈춤이 있으면 그 때문에 느리게 나온 것
  if (r.pauses?.length) f.push({ key: 'pause', lv: r.pauses.some(p => p >= 20) ? 2 : 1 });
  if (r.cv > 0.4 && !r.pauses?.length) f.push({ key: 'irregular', lv: 1 });
  if (r.ie && r.ie.ratio >= 2.5) f.push({ key: 'longexh', lv: 1 }); // 계산이 조금 짧게 나오는 편이라 2.5 (실제 약 3.5배)
  const lv = Math.max(0, ...f.map(x => x.lv));
  const name = R >= 30 ? '매우 빨라요' : R > 24 ? '빨라요' : R > 20 ? '조금 빨라요' : R < 8 ? '매우 느려요' : R < 10 ? '느려요' : '정상 범위예요';
  return { lv, name: r.pauses?.length && R >= 8 && R < 30 ? '숨 멈춤 있음' : name, f };
}

// ── 시험용 가짜 신호 (컴퓨터에는 움직임 감지기가 없어서) ──
// kind: normal(분당 16) slow(8) fast(28) apnea(숨 멈춤) motion(몸 움직임) longexh(날숨 김) irregular
export function fakeRaw(kind = 'normal', secs = 75, calibAt = 6) {
  const rate = { slow: 8, fast: 28, vfast: 34, practice: 6 }[kind] || 15;
  const period = 60 / rate, inFrac = kind === 'longexh' ? 0.2 : 0.4;
  const g = [0.4, 0.9, 9.7], d = [0.55, 0.3, -0.04]; // 들숨 때 기울어지는 방향
  const out = [];
  let ph = 0, lastT = 0, seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let i = 0; i < secs * 50; i++) {
    const tt = i / 50;
    let p = period;
    if (kind === 'irregular') p = period * (0.6 + 0.8 * Math.abs(Math.sin(tt * 0.37) * Math.cos(tt * 0.11)));
    ph += (tt - lastT) / p; lastT = tt;
    const q = ph % 1;
    let s = q < inFrac ? (1 - Math.cos(Math.PI * q / inFrac)) / 2 : (1 + Math.cos(Math.PI * (q - inFrac) / (1 - inFrac))) / 2;
    // 자리 잡은 뒤 크게 들이쉬기 4초
    if (tt >= calibAt && tt < calibAt + 4) s = 1.8 * (tt - calibAt) / 4;
    else if (tt >= calibAt + 4 && tt < calibAt + 8) s = 1.8 * (1 - (tt - calibAt - 4) / 4);
    if (kind === 'apnea' && tt > 30 && tt < 47) s = 0.15;
    const A = 0.12 * s;
    let m = 0;
    if (kind === 'motion' && (Math.floor(tt) % 5 < 2)) m = 0.9;
    out.push({ t: tt, x: g[0] + d[0] * A + rnd() * 0.02 + m * rnd(), y: g[1] + d[1] * A + rnd() * 0.02 + m * rnd(), z: g[2] + d[2] * A + rnd() * 0.02 + m * rnd() });
  }
  return out;
}
