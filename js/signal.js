// 공통 신호 계산: 고르게 다시 뽑기, 잡음 거르기, 꼭짓점 찾기, 맥박 판정
// 화면과 상관없는 순수 계산만 있어서 node 시험으로도 돌릴 수 있다.

export const FS = 30; // 1초에 30번으로 맞춰서 계산

// 들쭉날쭉한 시각(ms)의 값을 1초에 fs번 고른 간격으로 다시 뽑는다
export function resample(times, values, fs = FS) {
  const n = times.length;
  if (n < 2) return new Float64Array(0);
  const t0 = times[0], t1 = times[n - 1];
  const m = Math.floor(((t1 - t0) / 1000) * fs);
  const out = new Float64Array(m);
  let j = 0;
  for (let i = 0; i < m; i++) {
    const t = t0 + (i * 1000) / fs;
    while (j < n - 2 && times[j + 1] < t) j++;
    const dt = times[j + 1] - times[j] || 1;
    const a = Math.min(1, Math.max(0, (t - times[j]) / dt));
    out[i] = values[j] * (1 - a) + values[j + 1] * a;
  }
  return out;
}

function biquad(type, f, fs, q = Math.SQRT1_2) {
  const w = (2 * Math.PI * f) / fs, c = Math.cos(w), al = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  const a0 = 1 + al;
  return [b0 / a0, b1 / a0, b2 / a0, (-2 * c) / a0, (1 - al) / a0];
}

function runBiquad(x, k) {
  const [b0, b1, b2, a1, a2] = k;
  const y = new Float64Array(x.length);
  let x1 = x[0], x2 = x[0], y1 = 0, y2 = 0;
  // 첫 값에서 출발한 상태로 시작해서 처음 튀는 것을 줄인다
  if (b0 + b1 + b2 > 0.5) { y1 = x[0]; y2 = x[0]; }
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

function filtfilt(x, k) {
  const f = runBiquad(x, k).reverse();
  return runBiquad(f, k).reverse();
}

// lo~hi Hz 사이만 남긴다 (앞뒤로 두 번 걸러 모양이 밀리지 않게)
export function bandpass(x, fs = FS, lo = 0.7, hi = 3.5) {
  const pad = Math.min(x.length - 1, Math.round(fs * 2));
  const p = new Float64Array(x.length + 2 * pad);
  for (let i = 0; i < pad; i++) p[i] = 2 * x[0] - x[pad - i];
  p.set(x, pad);
  for (let i = 0; i < pad; i++) p[pad + x.length + i] = 2 * x[x.length - 1] - x[x.length - 2 - i];
  let y = filtfilt(p, biquad('hp', lo, fs));
  y = filtfilt(y, biquad('lp', hi, fs));
  return y.slice(pad, pad + x.length);
}

const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
export const median = a => {
  if (!a.length) return NaN;
  const s = [...a].sort((p, q) => p - q), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) ** 2))); };
const variance = a => { let m = 0; for (const v of a) m += v; m /= a.length || 1; let s = 0; for (const v of a) s += (v - m) ** 2; return s / (a.length || 1); };

// 박자가 얼마나 또렷이 반복되는지 (0~1). 채널 고르기와 품질 판단에 쓴다
export function periodicity(x, fs = FS, minS = 0.28, maxS = 1.6) {
  const n = x.length, m = mean(x);
  let e = 0;
  for (let i = 0; i < n; i++) e += (x[i] - m) ** 2;
  if (!e) return 0;
  let best = 0;
  for (let lag = Math.round(minS * fs); lag <= Math.round(maxS * fs) && lag < n / 2; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += (x[i] - m) * (x[i + lag] - m);
    best = Math.max(best, (s / e) * (n / (n - lag)));
  }
  return best;
}

// 맥박 꼭짓점 찾기. 돌려주는 값: 꼭짓점 위치(소수점까지 다듬은 표본 번호)
export function findPeaks(x, fs = FS) {
  const n = x.length, w = Math.round(fs * 0.75);
  const env = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let mx = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) mx = Math.max(mx, x[j]);
    env[i] = mx;
  }
  const cand = [];
  for (let i = 1; i < n - 1; i++) {
    if (x[i] > 0 && x[i] > x[i - 1] && x[i] >= x[i + 1] && x[i] > 0.35 * env[i]) cand.push(i);
  }
  const minD = Math.round(0.27 * fs);
  const taken = [];
  for (const i of [...cand].sort((a, b) => x[b] - x[a])) {
    if (taken.every(j => Math.abs(j - i) >= minD)) taken.push(i);
  }
  let pk = taken.sort((a, b) => a - b);
  // 너무 붙은 꼭짓점(맥박 하나가 둘로 보인 것)은 큰 쪽만 남긴다
  if (pk.length > 3) {
    const m = median(pk.slice(1).map((v, i) => v - pk[i]));
    const keep = [pk[0]];
    for (let k = 1; k < pk.length; k++) {
      const last = keep[keep.length - 1];
      if (pk[k] - last < 0.42 * m) { if (x[pk[k]] > x[last]) keep[keep.length - 1] = pk[k]; }
      else keep.push(pk[k]);
    }
    pk = keep;
  }
  return pk.map(i => {
    const a = x[i - 1], b = x[i], c = x[i + 1], d = a - 2 * b + c;
    return d ? i + (0.5 * (a - c)) / d : i;
  });
}

// 맥박 하나하나가 평균 모양과 얼마나 닮았는지 (흔들림·잡음 찾기)
function beatQuality(x, peaks, fs) {
  const iv = peaks.slice(1).map((v, i) => v - peaks[i]);
  const m = median(iv) || fs;
  const pre = Math.round(0.3 * m), len = Math.round(0.7 * m);
  const beats = peaks.map(p => {
    const s = Math.round(p) - pre;
    if (s < 0 || s + len > x.length) return null;
    const seg = Array.from(x.subarray(s, s + len));
    const mu = mean(seg), sd = std(seg) || 1;
    return seg.map(v => (v - mu) / sd);
  });
  const ok = beats.filter(Boolean);
  if (ok.length < 3) return peaks.map(() => 0);
  const tpl = ok[0].map((_, k) => mean(ok.map(b => b[k])));
  const ts = std(tpl) || 1;
  const amp = peaks.map(p => x[Math.round(p)]);
  const ma = median(amp);
  return beats.map((b, i) => {
    if (!b) return 0;
    const c = mean(b.map((v, k) => v * tpl[k])) / ts;
    // 키가 평소의 3배 넘거나 1/4 안 되면 흔들림으로 본다
    if (amp[i] > 3 * ma || amp[i] < 0.25 * ma) return 0;
    return c;
  });
}

// 한 구간(손가락이 계속 붙어 있던 동안)의 박동 간격을 구한다
export function segmentRR(seg, fs = FS) {
  const chans = ['r', 'g'].filter(k => seg[k] && seg[k].length);
  let best = null;
  for (const k of chans) {
    const raw = resample(seg.t, seg[k], fs);
    if (raw.length < fs * 6) continue;
    const f = bandpass(raw, fs).map(v => -v); // 피가 오면 어두워지므로 뒤집는다
    const p = periodicity(f, fs);
    // 맥박 대역(0.7~3.5Hz) 힘 ÷ 그보다 빠른 잡음(4Hz 이상) 힘. 맥박이면 크고, 잡음뿐이면 작다
    const hf = bandpass(raw, fs, 4, fs * 0.45);
    const snr = variance(f) / (variance(hf) || 1e-9);
    if (!best || p > best.p) best = { k, f, p, snr };
  }
  if (!best) return { rr: [], beats: 0, good: 0, periodicity: 0, snr: 0, wave: [] };
  if (best.snr < 1.2) {
    return { rr: [], beats: 1, good: 0, periodicity: best.p, snr: best.snr, wave: Array.from(best.f), peaks: [] };
  }
  const peaks = findPeaks(best.f, fs);
  const q = beatQuality(best.f, peaks, fs);
  const rr = [];
  for (let i = 1; i < peaks.length; i++) {
    const s = (peaks[i] - peaks[i - 1]) / fs;
    if (q[i] >= 0.75 && q[i - 1] >= 0.75 && s >= 0.27 && s <= 2.0) rr.push(s);
    else rr.push(null); // 끊긴 곳 표시
  }
  return {
    rr, channel: best.k, periodicity: best.p, snr: best.snr,
    beats: peaks.length, good: q.filter(v => v >= 0.75).length,
    wave: Array.from(best.f), peaks,
  };
}

// 끊긴 곳(null)을 건너 이어진 간격 묶음으로 나눈다
function runs(rr) {
  const out = []; let cur = [];
  for (const v of rr) { if (v == null) { if (cur.length) out.push(cur); cur = []; } else cur.push(v); }
  if (cur.length) out.push(cur);
  return out;
}

function turningPointRatio(r) {
  if (r.length < 3) return 0;
  let tp = 0;
  for (let i = 1; i < r.length - 1; i++) {
    if ((r[i] > r[i - 1] && r[i] > r[i + 1]) || (r[i] < r[i - 1] && r[i] < r[i + 1])) tp++;
  }
  return tp / (r.length - 2);
}

// 박자 간격 목록 묶음 → 숫자들
export function rrMetrics(rrRuns) {
  const all = rrRuns.flat();
  const ect = []; // 일찍 뛰고(짧고) 쉬는(길고) 박동 쌍
  const clean = [];
  for (const r of rrRuns) {
    const drop = new Set();
    for (let i = 0; i < r.length - 1; i++) {
      const loc = [];
      for (let j = Math.max(0, i - 5); j <= Math.min(r.length - 1, i + 6); j++) if (j !== i && j !== i + 1) loc.push(r[j]);
      if (loc.length < 3) continue;
      const m = median(loc);
      if (r[i] < 0.82 * m && r[i + 1] > 1.1 * m) { ect.push(i); drop.add(i); drop.add(i + 1); i++; }
    }
    clean.push(r.filter((_, i) => !drop.has(i)));
  }
  const diffs = [];
  const cdiffs = [];
  rrRuns.forEach(r => { for (let i = 1; i < r.length; i++) diffs.push(r[i] - r[i - 1]); });
  clean.forEach(r => { for (let i = 1; i < r.length; i++) cdiffs.push(r[i] - r[i - 1]); });
  const cAll = clean.flat();
  const mRR = mean(all), cm = mean(cAll);
  const rmssd = Math.sqrt(mean(diffs.map(d => d * d)));
  const crmssd = Math.sqrt(mean(cdiffs.map(d => d * d)));
  const tprs = clean.filter(r => r.length >= 8);
  const tpr = tprs.length ? mean(tprs.map(turningPointRatio)) : 0;
  return {
    count: all.length,
    hr: 60 / median(all),
    meanRR: mRR,
    rmssd, nrmssd: rmssd / mRR,
    cleanRmssd: crmssd, cleanNrmssd: crmssd / cm,
    ectopic: ect.length,
    ectopicRate: ect.length / (all.length || 1),
    tpr,
  };
}

// 처음에 물어본 정보에 맞춘 기준
export function limitsFor(profile = {}) {
  const child = profile.age === 'child';
  const lowOk = profile.exercise === 'yes' || profile.betablocker === 'yes';
  return {
    slow: child ? 60 : lowOk ? 40 : 50,
    fast: child ? 120 : 100,
    verySlow: child ? 50 : lowOk ? 35 : 40,
    veryFast: child ? 160 : 150,
    highRisk: profile.age === 'senior' || profile.risk === 'yes',
  };
}

// 신호가 약해 맥박 하나를 놓친 곳(간격이 평소의 2배)과
// 맥박 하나를 둘로 센 곳(짧은 간격 두 개의 합이 평소 하나)을 바로잡는다
export function fixMissed(rrRuns) {
  let fixes = 0;
  const out = rrRuns.map(r0 => {
    const r = [...r0];
    const loc = i => {
      const a = [];
      for (let j = Math.max(0, i - 6); j <= Math.min(r.length - 1, i + 6); j++) if (j !== i) a.push(r[j]);
      return median(a);
    };
    for (let i = 0; i < r.length; i++) {
      const m = loc(i);
      if (!(m > 0)) continue;
      const prevShort = i > 0 && r[i - 1] < 0.85 * m; // 조기수축 뒤 쉬는 박동은 그대로 둔다
      if (r[i] > 1.7 * m && r[i] < 2.35 * m && !prevShort) {
        r.splice(i, 1, r[i] / 2, r[i] / 2); fixes++; i++;
      } else if (i < r.length - 1 && r[i] < 0.62 * m && r[i + 1] < 0.62 * m) {
        const s = r[i] + r[i + 1];
        if (s > 0.75 * m && s < 1.25 * m) { r.splice(i, 2, s); fixes++; }
      }
    }
    return r;
  });
  return { runs: out, fixes };
}

// 여러 구간 결과를 합쳐 최종 판정을 만든다
export function judgePulse(segResults, profile = {}) {
  const raw = segResults.flatMap(s => runs(s.rr)).filter(r => r.length >= 3);
  const { runs: rrRuns, fixes } = fixMissed(raw);
  const totalBeats = segResults.reduce((s, r) => s + r.beats, 0);
  const goodBeats = segResults.reduce((s, r) => s + r.good, 0);
  const m = rrMetrics(rrRuns);
  m.fixes = fixes;
  const quality = totalBeats ? goodBeats / totalBeats : 0;
  const res = { metrics: m, quality, findings: [], level: 0, rr: rrRuns };
  // 바로잡은 곳이 너무 많으면 믿을 수 없는 신호
  if (m.count < 20 || quality < 0.6 || fixes > 0.1 * m.count) {
    res.bad = true;
    res.level = -1;
    return res;
  }
  const L = limitsFor(profile);
  const add = (level, key) => { res.findings.push({ level, key }); res.level = Math.max(res.level, level); };

  // 박자 판정
  const irregular = (m.cleanNrmssd > 0.12 && m.tpr > 0.5) || (m.ectopicRate > 0.2 && m.nrmssd > 0.12);
  // 불규칙이 나왔는데 신호가 깨끗하지 않으면, 흔들림 탓일 수 있으니 다시 재게 한다
  if ((irregular || m.ectopic > 0) && quality < 0.85) {
    res.bad = true; res.level = -1; res.reason = 'shaky';
    return res;
  }
  const borderline = !irregular && m.cleanNrmssd > 0.085 && m.tpr > 0.55;
  if (irregular) { res.rhythm = 'irregular'; add(L.highRisk ? 3 : 2, 'af'); }
  else if (m.ectopic > 0) {
    res.rhythm = 'ectopic';
    add(m.ectopicRate >= 0.1 ? 2 : 1, 'ectopic');
  } else if (borderline) { res.rhythm = 'borderline'; add(1, 'borderline'); }
  else res.rhythm = 'regular';

  // 빠르기 판정
  const hr = m.hr;
  if (hr >= L.veryFast) { res.rate = 'veryfast'; add(3, 'veryfast'); }
  else if (hr > L.fast) { res.rate = 'fast'; add(1, 'fast'); }
  else if (hr < L.verySlow) { res.rate = 'veryslow'; add(3, 'veryslow'); }
  else if (hr < L.slow) { res.rate = 'slow'; add(1, 'slow'); }
  else res.rate = 'normal';

  // 몸의 긴장도(심박변이도): 박자가 고를 때만 계산
  if (res.rhythm === 'regular' || (res.rhythm === 'ectopic' && m.ectopicRate < 0.05)) {
    const ms = m.cleanRmssd * 1000;
    const sc = (Math.log(ms) - Math.log(12)) / (Math.log(70) - Math.log(12));
    res.relax = Math.round(Math.max(0, Math.min(1, sc)) * 100);
    res.rmssdMs = Math.round(ms);
  }
  return res;
}

// ── 시험용 가짜 맥박 신호 ──
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function fakeRR(kind, seconds = 65, seed = 7) {
  const r = rng(seed), rr = [];
  let t = 0, i = 0;
  while (t < seconds) {
    let v;
    if (kind === 'normal') v = 60 / 70 * (1 + 0.05 * Math.sin(i / 4 * 2 * Math.PI / 1.0) + 0.015 * (r() - 0.5));
    else if (kind === 'slow') v = 60 / 45 * (1 + 0.04 * Math.sin(i / 3) + 0.01 * (r() - 0.5));
    else if (kind === 'fast') v = 60 / 118 * (1 + 0.01 * (r() - 0.5));
    else if (kind === 'af') v = 0.45 + r() * 0.6;
    else if (kind === 'pvc') v = 60 / 72 * (1 + 0.02 * (r() - 0.5));
    else if (kind === 'sinusarr') v = 60 / 62 * (1 + 0.1 * Math.sin(i * 2 * Math.PI / 4.5) + 0.01 * (r() - 0.5));
    else v = 60 / 75;
    if (kind === 'pvc' && i % 11 === 5) { rr.push(v * 0.65); rr.push(v * 1.35); t += v * 2; i += 2; continue; }
    rr.push(v); t += v; i++;
  }
  return rr;
}

// 박동 간격 목록으로 카메라 빨간색 밝기 흉내 (시각 ms, 빨강, 초록)
export function fakePPG(rr, { fs = 29.5, noise = 0.6, jitter = 4, motion = false, weak = 0, seed = 3, dia = 0.38, diaAmp = 0.35, diaW = 0.08 } = {}) {
  const r = rng(seed);
  const beats = [], amps = []; let acc = 0.5;
  for (const v of rr) { beats.push(acc); amps.push(r() < weak ? 0.12 : 1); acc += v; }
  const dur = acc, t = [], red = [], green = [];
  let tm = 0;
  while (tm / 1000 < dur) {
    const s = tm / 1000;
    let p = 0;
    for (let k = 0; k < beats.length; k++) {
      const d = s - beats[k];
      if (d < -0.3 || d > 1.2) continue;
      p += amps[k] * (Math.exp(-((d - 0.12) ** 2) / (2 * 0.06 ** 2)) + diaAmp * Math.exp(-((d - dia) ** 2) / (2 * diaW ** 2)));
    }
    let base = 190 + 6 * Math.sin(2 * Math.PI * 0.25 * s) + 3 * Math.sin(2 * Math.PI * 0.05 * s);
    if (motion && r() < 0.03) base += (r() - 0.5) * 80;
    t.push(tm);
    red.push(base - 3 * p + noise * (r() - 0.5) * 2);
    green.push(40 - 0.8 * p + noise * (r() - 0.5) * 2);
    tm += 1000 / fs + (r() - 0.5) * jitter;
  }
  return { t, r: red, g: green };
}

// ── 맥박 파형 모양 (혈관 탄력 단서) ──
// 심장이 피를 내보내면 첫 물결(수축기)이 오고, 피가 다리 쪽에서 되돌아온 물결(반사파)이 뒤따라 온다.
// 혈관이 말랑하면 되돌아오는 물결이 늦고 뚜렷하게 따로 보이고(두 번째 봉우리),
// 굳으면 빨리 돌아와 첫 물결에 섞여서 모양이 뭉툭해진다.
// 좋은 박동 여러 개를 겹쳐 평균 내서 잡음을 줄인 뒤 본다.
//   cls: 도버 분류 1(골이 뚜렷) 2(평평) 3(꺾임만) 4(안 보임)  ·  dt: 두 물결 사이 시간(ms)
//   ri: 두 번째 물결 높이 ÷ 첫 물결 높이(%)  ·  rise: 발에서 꼭대기까지(ms)
// (가속도 맥파 지수는 1초 30장 카메라로는 너무 흔들려서 쓰지 않는다)
export function pulseShape(seg, res, fs = FS) {
  if (!seg || !res?.peaks?.length || res.peaks.length < 12 || !res.channel) return null;
  const raw = resample(seg.t, seg[res.channel], fs);
  const x = bandpass(raw, fs, 0.5, 8).map(v => -v);
  const pk = res.peaks.map(p => Math.round(p));
  const m = median(pk.slice(1).map((v, i) => v - pk[i]));
  if (!m) return null;
  const pre = Math.round(0.3 * m), len = Math.round(1.0 * m);
  // 박동마다 잘라서 높이를 맞춘다 (발=0, 꼭대기=1)
  const cut = pk.map(p => {
    if (p - pre < 0 || p - pre + len > x.length) return null;
    const s = Array.from(x.slice(p - pre, p - pre + len));
    const lo = Math.min(...s.slice(0, pre + 1)), hi = s[pre];
    if (!(hi - lo > 0)) return null;
    return s.map(v => (v - lo) / (hi - lo));
  }).filter(Boolean);
  if (cut.length < 10) return null;
  const avgOf = arr => arr[0].map((_, k) => arr.reduce((s, b) => s + b[k], 0) / arr.length);
  const corr = (a, b) => { const ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0; for (let k = 0; k < a.length; k++) { n += (a[k] - ma) * (b[k] - mb); da += (a[k] - ma) ** 2; db += (b[k] - mb) ** 2; } return n / Math.sqrt(da * db || 1); };
  let tpl = avgOf(cut);
  const good = cut.filter(b => corr(b, tpl) >= 0.9);
  if (good.length < 10) return { bad: 'noisy', beats: good.length };
  tpl = avgOf(good);
  const fit = mean(good.map(b => corr(b, tpl)));
  // 8배로 촘촘하게 (부드러운 곡선으로 사이를 채움)
  const U = 8, fu = fs * U, n = tpl.length;
  const y = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = tpl[Math.max(0, i - 1)], p1 = tpl[i], p2 = tpl[i + 1], p3 = tpl[Math.min(n - 1, i + 2)];
    for (let k = 0; k < U; k++) { const t = k / U; y.push(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)); }
  }
  // 살짝 부드럽게 (잡음이 미분에서 커지지 않게)
  const sm = (a, w) => a.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - w); j <= Math.min(a.length - 1, i + w); j++) { s += a[j]; c++; } return s / c; });
  const ys = sm(y, 6);
  const d1 = sm(ys.map((v, i) => (i ? v - ys[i - 1] : 0) * fu), 6);
  const d2 = sm(d1.map((v, i) => (i ? v - d1[i - 1] : 0) * fu), 6);
  const P = pre * U;                                   // 첫 물결 꼭대기
  // 발: 꼭대기 앞 0.3박동 안에서 가장 낮은 곳
  let foot = Math.max(0, P - Math.round(0.3 * m * U)); for (let i = foot + 1; i < P; i++) if (ys[i] < ys[foot]) foot = i;
  // 볼 범위: 꼭대기 뒤 60ms부터, 파형이 바닥(15%) 가까이 내려올 때까지
  let end = P + 1; while (end < ys.length - 2 && ys[end] > 0.15) end++;
  const st = P + Math.round(0.06 * fu);
  const d1max = Math.max(...d1.slice(foot, P + 1)) || 1;
  let cls = 4, dia = null;
  // 1형: 내려오다 골(notch)이 생기고 다시 올라오는 두 번째 봉우리
  for (let i = st; i < end - 2; i++) {
    if (d1[i - 1] < 0 && d1[i] >= 0) {
      let j = i; while (j < ys.length - 2 && d1[j] >= 0) j++;
      if (ys[j] - ys[i] > 0.015 && ys[j] > 0.15) { cls = 1; dia = j; }
      break;
    }
  }
  if (!dia) {
    // 2·3형: 내려오는 기울기가 처음으로 눈에 띄게 느려지는 곳 (기울기의 첫 국소 최대)
    let lo = null;
    for (let i = st; i < end - 1; i++) {
      if (lo == null || d1[i] < d1[lo]) lo = i;
      if (d1[i] > d1[i - 1] && d1[i] >= d1[i + 1] && d1[i] < 0 && (d1[i] - d1[lo]) / d1max > 0.04) {
        const r = d1[i] / d1max;
        if (r > -0.06) { cls = 2; dia = i; } else if (r > -0.45) { cls = 3; dia = i; }
        break;
      }
    }
  }
  const r2 = v => Math.round(v * 100) / 100;
  return {
    beats: good.length, fit: r2(fit), cls,
    dt: dia ? Math.round(((dia - P) / fu) * 1000) : null,
    ri: dia ? Math.round(ys[dia] * 100) : null,
    rise: (() => { let im = foot; for (let i = foot; i <= P; i++) if (d1[i] > d1[im]) im = i; const ft = im - ((ys[im] - ys[foot]) / (d1[im] || 1)) * fu; return Math.round(((P - Math.max(foot, ft)) / fu) * 1000); })(), // 접선으로 찾은 발부터
    tpl: tpl.map(v => Math.round(v * 1000) / 1000), pre,
  };
}
