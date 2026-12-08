// 호흡: 호흡수 재기(배 위 핸드폰의 움직임), 한 숨에 길게 소리 내기(마이크, 최대 발성 시간),
// 숨 고르기 연습(1분에 6번, 따라 쉬었는지 점수), 숨찬 정도 점검(mMRC)
// 측정 중에는 화면을 못 보니 핸드폰이 말로 안내한다.
import { getKey, setKey, getProfile } from './store.js?v=20261208k';
import { useSheet, oneOf } from './bp.js?v=20261208k';
import { analyze, judgeBreath, fakeRaw, resample, band, FS, blowAnalyze, fakeBlow } from './breathsig.js?v=20261208k';

const KB = 'hc.breath';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const getList = () => getKey(KB, []) || [];
function addRec(r) {
  const all = getList();
  r.id = r.id || String(Date.now()); r.time = r.time || Date.now();
  all.push(r);
  setKey(KB, all.slice(-1000));
  return r;
}
const TEST = new URLSearchParams(location.search).get('test');
const SPEED = TEST ? 4 : 1; // 시험 모드는 4배 빠르게

function when(t) {
  const d = new Date(t), now = new Date();
  const hm = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
}

// ── 소리·말·진동·화면 켜 두기 ──
let actx = null;
export function unlockSound() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} }
  actx?.resume?.();
}
function tone(f0, f1, dur = 0.35, vol = 0.12) {
  if (!actx) return;
  try {
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.04); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.05);
  } catch {}
}
const chime = () => { tone(660, 660, 0.25); setTimeout(() => tone(880, 880, 0.4), 260); };
const buzz = ms => { try { navigator.vibrate?.(ms); } catch {} };
let voice = null;
function speak(text, onEnd) {
  const ss = window.speechSynthesis;
  if (!ss || TEST) { onEnd && setTimeout(onEnd, 300); return; }
  try {
    ss.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR'; u.rate = 0.95;
    voice = voice || ss.getVoices().find(v => v.lang?.startsWith('ko'));
    if (voice) u.voice = voice;
    let done = false;
    const fin = () => { if (!done) { done = true; onEnd?.(); } };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, 1500 + text.length * 260); // 말이 끝났다는 신호가 안 와도 넘어간다
    ss.speak(u);
  } catch { onEnd?.(); }
}
const hush = () => { try { window.speechSynthesis?.cancel(); } catch {} };
let wake = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    if (!on && wake) { await wake.release(); wake = null; }
  } catch {}
}

// ── 움직임 감지기 ──
// 아이폰은 사용자가 버튼을 누른 그 순간에 허락을 받아야 한다 → 시작 버튼 누를 때 부른다
export async function askMotion() {
  if (TEST) return 'granted';
  const D = window.DeviceMotionEvent;
  if (!D) return 'none';
  if (typeof D.requestPermission === 'function') {
    try { return (await D.requestPermission()) === 'granted' ? 'granted' : 'denied'; } catch { return 'denied'; }
  }
  return 'granted';
}
let motionOn = null;
function motionStart(push) {
  motionStop();
  if (TEST) {
    // 가짜 신호를 실제 시간 흐름(×SPEED)에 맞춰 흘려 보낸다
    const kind = ['slow', 'fast', 'vfast', 'apnea', 'motion', 'longexh', 'irregular'].includes(TEST) ? TEST : 'normal';
    const raw = fakeRaw(run?.mode === 'practice' ? 'practice' : kind, 400, run?.mode === 'practice' ? 1e9 : 3);
    let i = 0, base = null;
    const id = setInterval(() => {
      const now = clock();
      if (base == null) base = now;
      while (i < raw.length && raw[i].t <= now - base) push({ ...raw[i], t: raw[i].t + base }), i++;
    }, 50);
    motionOn = () => clearInterval(id);
    return;
  }
  const h = e => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    push({ t: clock(), x: a.x, y: a.y, z: a.z });
  };
  addEventListener('devicemotion', h);
  motionOn = () => removeEventListener('devicemotion', h);
}
function motionStop() { motionOn?.(); motionOn = null; }

// 시계 (초). 시험 모드는 빠르게 흐른다
let t0 = 0;
const clock = () => (performance.now() - t0) / 1000 * SPEED;

// ── 실행 상태 ──
// run: { mode: 'rate'|'mpt'|'practice', pos: 'lie'|'sit', phase, raw: [], ... }
let run = null, loop = null, raf = 0;
export function startBreath(mode, opts = {}) {
  unlockSound();
  // 첫 말은 버튼을 누른 순간에 해야 아이폰이 소리를 낸다
  try { if (!TEST) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis?.speak(u); } } catch {}
  run = { mode, ...opts, phase: 'ready', raw: [] };
  location.hash = 'breath-run';
}
export function stopBreath() {
  clearInterval(loop); loop = null; cancelAnimationFrame(raf);
  motionStop(); micStop(); camStop(); hush(); keepAwake(false);
  if (run && run.phase !== 'result') run = null;
}
export const breathRunning = () => !!run;

// ── 그리기: 측정 화면 ──
export function drawBreathRun(box) {
  if (!run) { location.hash = 'breath'; return; }
  clearInterval(loop); cancelAnimationFrame(raf);
  if (run.phase === 'result') return drawRunResult(box);
  if (run.mode === 'rate') return rateRun(box);
  if (run.mode === 'mpt') return mptRun(box);
  if (run.mode === 'practice') return practiceRun(box);
  if (run.mode === 'blow') return blowRun(box);
}

const POS_TEXT = {
  lie: { t: '누워서 배 위에 올려요', s: ['편하게 <b>천장을 보고 누워요</b>.', '핸드폰을 <b>배꼽 바로 위</b>에 화면이 위로 오게 올려요.', '손은 몸 옆에 내려놓고, <b>말하지 않고</b> 평소처럼 숨 쉬어요.'] },
  sit: { t: '앉아서 가슴에 대요', s: ['등을 기대고 <b>편히 앉아요</b>.', '핸드폰을 <b>가슴 한가운데</b>에 화면이 바깥을 보게 대고, 한 손으로 살짝 눌러요.', '팔을 몸에 붙이고 <b>움직이지 않고</b> 평소처럼 숨 쉬어요.'] },
};

function rateRun(box) {
  const P = POS_TEXT[run.pos || 'lie'];
  box.innerHTML = `
    <p class="status" id="brStatus">핸드폰을 놓아 주세요</p>
    <div class="brstage">
      <div class="brcircle" id="brCircle"><div class="brnum"><b id="brBig">${run.pos === 'sit' ? '' : ''}</b><small id="brSmall"></small></div></div>
    </div>
    <div class="wave brwave"><canvas id="brWave"></canvas></div>
    <div class="card glass brplace" id="brPlace">
      ${run.pos === 'sit' ? '' : `<img src="img/breath.svg?v=20261208k" width="340" height="190" alt="천장을 보고 누워 배꼽 위에 핸드폰을 올린 모습">`}
      <h3>${P.t}</h3><ol class="steps" style="margin:0">${P.s.map(x => `<li>${x}</li>`).join('')}</ol>
      <p class="hint" style="margin:10px 0 0">핸드폰을 가만히 놓으면 <b>저절로 시작</b>하고, 핸드폰이 <b>말로 안내</b>해요. 화면은 보지 않아도 돼요.</p>
    </div>
    <p class="note" id="brNote"></p>
    <button class="btn big" data-br="now" id="brNow"><i class="material-icons">play_arrow</i>바로 시작</button>
    <button class="btn big ghost" data-br="stop"><i class="material-icons">stop_circle</i>그만하기</button>`;
  run.raw = []; run.phase = 'place'; run.stillSince = null; run.n = 0;
  t0 = performance.now();
  keepAwake(true);
  motionStart(s => run?.raw.push(s));
  speak(run.pos === 'sit' ? '핸드폰을 가슴 한가운데에 대고 가만히 있어 주세요.' : '편하게 누워서, 핸드폰을 배꼽 위에 올려 놓아 주세요. 가만히 있으면 저절로 시작해요.');
  setTimeout(() => { if (run?.mode === 'rate' && !run.raw.length && run.phase === 'place') $('#brNote', box).textContent = '움직임 감지기 값이 들어오지 않아요. 핸드폰 설정에서 "동작 및 방향" 접근을 허용해 주세요.'; }, 2500);
  loop = setInterval(() => rateTick(box), 100);
  raf = requestAnimationFrame(() => drawLive(box));
}
const $ = (s, b = document) => b.querySelector(s);

function rateTick(box) {
  if (!run) return;
  const now = clock(), raw = run.raw;
  if (run.phase === 'place') {
    // 2초 동안 흔들림이 작으면 "놓았다"고 본다
    const rec = raw.filter(s => s.t > now - 2);
    const still = rec.length > 10 && ['x', 'y', 'z'].every(k => sd(rec.map(s => s[k])) < 0.12);
    if (still) { run.stillSince ??= now; } else run.stillSince = null;
    if (TEST ? now >= 3 : run.stillSince != null && now - run.stillSince > 2.5) beginCalib(box);
    return;
  }
  if (run.phase === 'calib') {
    const e = now - run.calibAt;
    if (e < 4) { setStatus(box, '숨을 크게 들이쉬세요', ''); circle(box, 0.75 + 0.45 * Math.min(1, e / 4)); }
    else if (e < 8) {
      if (!run.saidOut) { run.saidOut = true; tone(520, 330, 0.5); buzz(40); speak('천천히 내쉬세요.'); }
      setStatus(box, '천천히 내쉬세요', ''); circle(box, 1.2 - 0.45 * Math.min(1, (e - 4) / 4));
    } else beginMeasure(box);
    return;
  }
  if (run.phase === 'measure') {
    const e = now - run.measureAt, left = Math.max(0, 60 - e);
    $('#brBig', box).textContent = run.n;
    $('#brSmall', box).textContent = `번 숨 쉬었어요 · ${Math.ceil(left)}초 남음`;
    if (!run.half && e >= 30) { run.half = true; speak('30초 남았어요.'); }
    // 1초마다 지금까지 센 숨 수
    if (!run.lastCount || now - run.lastCount > 1) {
      run.lastCount = now;
      if (e > 8) {
        const r = analyze(raw, { start: run.measureAt });
        if (!r.bad || r.bad === 'weak') run.n = r.n || 0;
        // 움직임이 크면 알려 준다
        const rec = raw.filter(s => s.t > now - 1);
        const moving = rec.length > 5 && ['x', 'y', 'z'].some(k => sd(rec.map(s => s[k])) > 0.35);
        $('#brNote', box).textContent = moving ? '움직임이 느껴져요. 가만히 있어 주세요.' : '';
      }
    }
    if (left <= 0) finishRate(box);
  }
}
const sd = a => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); };
function setStatus(box, s, small) { const el = $('#brStatus', box); if (el && el.textContent !== s) el.textContent = s; if (small != null) $('#brSmall', box).textContent = small; }
function circle(box, k) { const c = $('#brCircle', box); if (c) c.style.transform = `scale(${k.toFixed(3)})`; }

function beginCalib(box) {
  run.phase = 'calib'; run.calibAt = clock(); run.saidOut = false;
  $('#brPlace', box)?.remove(); $('#brNow', box)?.remove();
  $('#brBig', box).textContent = '';
  tone(330, 520, 0.5); buzz(40);
  speak('좋아요. 숨을 크게 들이쉬세요.');
}
function beginMeasure(box) {
  run.phase = 'measure'; run.measureAt = clock();
  run.calib = { from: run.calibAt, to: run.calibAt + 4 };
  chime(); buzz(60);
  speak('이제 평소처럼 편하게 숨 쉬세요. 1분 동안 재요.');
  setStatus(box, '평소처럼 편하게 숨 쉬세요', '');
  $('#brBig', box).textContent = '';
}
function finishRate(box) {
  clearInterval(loop); loop = null;
  motionStop();
  const r = analyze(run.raw, { calib: run.calib, start: run.measureAt });
  const prof = getProfile() || {};
  const j = judgeBreath(r, prof);
  const rec = addRec({ kind: 'rate', pos: run.pos || 'lie', rate: r.rate ?? null, n: r.n, cv: r.cv ?? null, pauses: r.pauses || [], ie: r.ie || null,
    bad: r.bad || null, lv: j.lv, wave: r.wave, ups: r.ups || [], test: TEST || undefined });
  chime(); buzz([80, 80, 80]);
  speak(r.bad ? '측정이 잘 되지 않았어요. 화면을 봐 주세요.' : `다 됐어요. 1분에 ${Math.round(r.rate)}번 숨 쉬었어요.`);
  keepAwake(false);
  run.phase = 'result'; run.rec = rec;
  drawRunResult(box);
}

// 살아 있는 원과 파형 (호흡수·연습 공통)
function liveSignal() {
  const now = clock();
  const raw = run.raw.filter(s => s.t > now - 24);
  if (raw.length < 60) return null;
  const R = resample(raw);
  const f = R.a.map(x => band(x, true));
  // 크게 들이쉰 방향을 알면 그 방향으로, 모르면 가장 크게 움직이는 방향으로
  let v = run.dir;
  if (!v) {
    const C = [0, 1, 2].map(p => [0, 1, 2].map(q => f[p].reduce((s, _, i) => s + f[p][i] * f[q][i], 0)));
    v = [1, 1, 1];
    for (let it = 0; it < 20; it++) { const w = [0, 1, 2].map(p => C[p][0] * v[0] + C[p][1] * v[1] + C[p][2] * v[2]); const m = Math.hypot(...w) || 1; v = w.map(x => x / m); }
  }
  const sig = f[0].map((_, i) => f[0][i] * v[0] + f[1][i] * v[1] + f[2][i] * v[2]);
  const s = [...sig].sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.05)], hi = s[Math.floor(s.length * 0.95)];
  return { sig, lo, hi, amp: hi - lo };
}
function drawLive(box) {
  if (!run || !document.getElementById('s-breath-run')?.classList.contains('on')) return;
  if (run.mode === 'rate' && run.phase === 'calib' && !run.dir && clock() - run.calibAt > 3.8) {
    // 크게 들이쉰 4초 동안 움직인 방향 = 들숨 방향
    const a = run.raw.filter(s => s.t >= run.calibAt && s.t < run.calibAt + 0.6), b = run.raw.filter(s => s.t > run.calibAt + 3.2 && s.t <= run.calibAt + 4);
    if (a.length && b.length) {
      const m = (arr, k) => arr.reduce((s, x) => s + x[k], 0) / arr.length;
      const d = ['x', 'y', 'z'].map(k => m(b, k) - m(a, k)), L = Math.hypot(...d);
      if (L > 0.02) run.dir = d.map(x => x / L);
    }
  }
  const live = (run.phase === 'measure' || run.mode === 'practice') ? liveSignal() : null;
  const cv = $('#brWave', box);
  if (cv) {
    const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (live && live.amp > 0.004) {
      const pts = live.sig.slice(-200);
      c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = '#5ec8ff'; c.shadowColor = 'rgba(94,200,255,.5)'; c.shadowBlur = 10;
      c.beginPath();
      pts.forEach((v, i) => { const x = (i / 199) * W, y = H - 8 - ((v - live.lo) / (live.amp || 1)) * (H - 16); i ? c.lineTo(x, Math.max(4, Math.min(H - 4, y))) : c.moveTo(x, y); });
      c.stroke();
    }
  }
  if (run.mode === 'rate' && run.phase === 'measure' && live && live.amp > 0.004) {
    const k = (live.sig[live.sig.length - 1] - live.lo) / live.amp;
    circle(box, 0.78 + 0.4 * Math.max(0, Math.min(1, k)));
  }
  raf = requestAnimationFrame(() => drawLive(box));
}

// ── 결과 ──
const FT = {
  vfast: r => ({ t: '숨이 매우 빨라요', p: `쉬고 있는데 1분에 ${Math.round(r.rate)}번 숨 쉬었어요. 30번이 넘으면 몸이 산소를 많이 필요로 하는 상태일 수 있어요.`, a: '숨이 차거나, 가슴이 아프거나, 입술이 파래지거나, 정신이 흐리면 바로 119. 증상이 없어도 오늘 진료를 받으세요.' }),
  fast: r => ({ t: '숨이 빨라요', p: `1분에 ${Math.round(r.rate)}번이에요. 쉬고 있을 때 24번이 넘으면 열·폐렴, 심장이 약해졌을 때(심부전), 빈혈, 불안할 때 빨라질 수 있어요.`, a: '5분 더 쉬고 다시 재 보세요. 다시 재도 24번이 넘으면 진료를 받으세요.' }),
  bitfast: r => ({ t: '숨이 조금 빨라요', p: `1분에 ${Math.round(r.rate)}번이에요. 방금 움직였거나 말을 했거나, 긴장했으면 이럴 수 있어요.`, a: '편히 5분 쉰 뒤 다시 재 보세요.' }),
  bitslow: r => ({ t: '숨이 느린 편이에요', p: `1분에 ${Math.round(r.rate)}번이에요. 아주 편히 쉬고 있거나 운동을 꾸준히 한 분은 이럴 수 있어요.`, a: '어지럽거나 많이 졸리지 않으면 괜찮아요.' }),
  slow: r => ({ t: '숨이 느려요', p: `1분에 ${Math.round(r.rate)}번이에요. 수면제·진통제처럼 숨을 느리게 하는 약을 먹었을 때 느려질 수 있어요.`, a: '많이 졸리거나 깨우기 어려우면 바로 119. 아니면 다시 재 보고, 계속 느리면 진료 때 이야기해 주세요.' }),
  vslow: r => ({ t: '숨이 매우 느려요', p: `1분에 ${Math.round(r.rate)}번밖에 숨 쉬지 않았어요.`, a: '깨워도 잘 안 깨거나, 입술이 파랗거나, 숨이 얕으면 바로 119에 전화하세요.' }),
  pause: r => ({ t: `숨이 ${Math.max(...r.pauses)}초 동안 멈춘 곳이 있어요`, p: '깨어 있을 때 10초 넘게 숨을 쉬지 않은 곳이 있었어요. 침을 삼키거나, 말을 하거나, 숨을 참거나, 핸드폰이 미끄러져도 이렇게 보일 수 있어요.', a: '다시 재서 또 보이면 진료 때 이야기해 주세요. 잘 때 숨이 멈춘다는 말을 들은 적이 있으면 "수면 무호흡 검사"를 받아 보세요.' }),
  irregular: () => ({ t: '숨 쉬는 간격이 들쭉날쭉해요', p: '숨과 숨 사이 간격이 고르지 않았어요. 한숨을 쉬거나, 하품을 하거나, 몸을 조금 움직여도 그럴 수 있어요.', a: '편히 누워 다시 재 보세요. 자주 이러면 진료 때 이야기해 주세요.' }),
  longexh: r => ({ t: '내쉬는 숨이 길어요', p: `들이쉬는 시간보다 내쉬는 시간이 ${r.ie.ratio.toFixed(1)}배 길어요. 숨길(기관지)이 좁아지면 숨을 내쉬기 힘들어 날숨이 길어질 수 있어요(천식, 만성폐쇄성폐질환).`, a: '기침, 쌕쌕거림, 숨참이 있으면 진료 때 "폐 기능 검사"를 받아 보세요. 일부러 천천히 내쉬어도 이렇게 나와요.' }),
};
const LVV = ['l0', 'l1', 'l2', 'l3'];
function waveSvg(rec) {
  const w = rec.wave || [];
  if (w.length < 20) return '';
  const W = 340, H = 110, s = [...w].sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.02)], hi = s[Math.floor(s.length * 0.98)] || lo + 1;
  const x = i => (i / (w.length - 1)) * W, y = v => H - 10 - ((v - lo) / ((hi - lo) || 1)) * (H - 20);
  const dur = (w.length * 2) / FS;
  const marks = (rec.ups || []).map(u => `<line x1="${(u / dur) * W}" x2="${(u / dur) * W}" y1="${H - 6}" y2="${H}" stroke="#5ec8ff" stroke-width="2"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="brsvg" role="img" aria-label="1분 동안의 숨 모양">
    <polyline fill="none" stroke="#5ec8ff" stroke-width="2.5" stroke-linejoin="round" points="${w.map((v, i) => `${x(i).toFixed(1)},${Math.max(2, Math.min(H - 2, y(v))).toFixed(1)}`).join(' ')}"/>${marks}
    <text x="0" y="12" class="brax">0초</text><text x="${W}" y="12" text-anchor="end" class="brax">${Math.round(dur)}초</text></svg>`;
}
function rateResultHtml(rec) {
  const prof = getProfile() || {};
  const j = judgeBreath(rec.bad ? { bad: rec.bad } : rec, prof);
  if (rec.bad) {
    const why = { moved: ['몸이 많이 움직였어요', '숨 쉬는 움직임보다 몸의 움직임이 커서 셀 수 없었어요.', '손을 몸 옆에 내려놓고, 말하지 않고 1분 동안 가만히 있어 주세요.'],
      weak: ['숨 쉬는 움직임이 거의 느껴지지 않았어요', '핸드폰이 배에서 미끄러졌거나, 배 대신 이불 위에 놓였을 수 있어요.', '옷 위라도 괜찮으니 배꼽 바로 위에 핸드폰을 올리고 다시 재 주세요. 누워서 하면 가장 잘 돼요.'],
      short: ['측정 시간이 짧았어요', '', '1분 동안 다시 재 주세요.'] }[rec.bad] || ['다시 재 주세요', '', ''];
    return `<div class="card finding l1"><h3>${why[0]}</h3><p>${why[1]}</p><p class="act">${why[2]}</p></div>`;
  }
  const top = [...j.f].sort((a, b) => b.lv - a.lv)[0];
  const title = top && top.lv >= 1 ? FT[top.key](rec).t : '숨 쉬는 빠르기가 정상이에요';
  let h = `<div class="verdict v${j.lv}"><i class="material-icons">${j.lv >= 3 ? 'warning' : j.lv >= 2 ? 'local_hospital' : j.lv ? 'info' : 'check_circle'}</i><h1>${title}</h1><p>쉬고 있는 어른은 1분에 12~20번이 정상이에요.</p></div>`;
  if (j.f.some(f => f.key === 'vfast' || f.key === 'vslow')) h += `<a class="btn big danger" href="tel:119"><i class="material-icons">call</i>119 전화하기</a>`;
  const ieTxt = rec.ie ? `1 : ${rec.ie.ratio.toFixed(1)}` : '–';
  h += `<div class="card"><div class="label">1분 동안 숨 쉰 횟수</div>
    <div class="bignum"><b>${Math.round(rec.rate)}</b><span>회/분</span></div>
    <div class="facts">
      <div class="fact"><span>고르기</span><b>${rec.cv == null ? '–' : rec.cv <= 0.2 ? '고름' : rec.cv <= 0.4 ? '조금 들쭉날쭉' : '들쭉날쭉'}</b></div>
      <div class="fact"><span>들숨 : 날숨</span><b>${ieTxt}</b></div>
      <div class="fact"><span>10초 넘는 멈춤</span><b>${rec.pauses?.length ? `${rec.pauses.length}번` : '없음'}</b></div>
    </div>
    ${waveSvg(rec)}<p class="fine" style="margin:6px 0 0">파란 선이 배가 오르내린 모양이에요. 아래 짧은 눈금 하나가 숨 한 번이에요.${rec.ie ? ' 보통 내쉬는 숨이 들이쉬는 숨보다 1~2배 길어요.' : ''}</p></div>`;
  for (const f of [...j.f].sort((a, b) => b.lv - a.lv)) {
    const t = FT[f.key](rec);
    h += `<div class="card finding ${LVV[f.lv]}"><h3>${t.t}</h3><p>${t.p}</p><p class="act">${t.a}</p></div>`;
  }
  if (!j.f.length) h += `<div class="card finding l0"><h3>좋아요</h3><p>숨 쉬는 빠르기와 고르기가 모두 괜찮아요.</p><p class="act">감기·몸살일 때나 숨이 찰 때 재서 평소와 비교하면 도움이 돼요.</p></div>`;
  h += `<p class="fine">숨 쉬는 횟수는 열, 폐렴, 심장이 약해질 때 가장 먼저 바뀌는 신호예요. 평소에 몇 번 재 두면 아플 때 비교하기 좋아요. 이 결과는 참고용이에요.</p>`;
  return h;
}
function drawRunResult(box) {
  const rec = run.rec;
  let h = rec.kind === 'rate' ? rateResultHtml(rec) : rec.kind === 'mpt' ? mptResultHtml(rec) : rec.kind === 'blow' || rec.kind === 'cough' ? blowResultHtml(rec) : practiceResultHtml(rec);
  h += `<div class="row2"><button class="btn big primary" data-br="again"><i class="material-icons">replay</i>다시 하기</button>
    <a class="btn big" href="#breath"><i class="material-icons">air</i>호흡 화면으로</a></div>`;
  box.innerHTML = h;
}

// ── 한 숨에 길게 소리 내기 (최대 발성 시간) ──
// 마이크 소리 크기 재기. 아이폰 사파리는 소리 길이 스피커까지 이어져 있어야 값이 들어와서,
// 소리를 0으로 줄인 길로 스피커에 이어 둔다(실제로 소리는 안 남).
function makeMeter(stream, size = 1024) {
  unlockSound();
  const src = actx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())), an = actx.createAnalyser(), mute = actx.createGain();
  mute.gain.value = 0; an.fftSize = size; src.connect(an); an.connect(mute); mute.connect(actx.destination);
  const buf = new Float32Array(an.fftSize);
  return { stream, src, level: () => { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; return 10 * Math.log10(s / buf.length + 1e-10); } };
}
let mic = null;
function micStop() { try { mic?.stream?.getTracks().forEach(t => t.stop()); mic?.src?.disconnect(); } catch {} mic = null; }
async function micStart() {
  if (TEST) {
    // 가짜: 2초 조용 → 13초 "아—"
    const start = clock();
    mic = { level: () => { const e = clock() - start; return e > 4 && e < 17 + (run.tries?.length || 0) * 3 ? -22 + Math.sin(e * 7) * 3 : -68; } };
    return;
  }
  unlockSound();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  mic = makeMeter(stream, 2048);
}
function mptRun(box) {
  run.tries ||= [];
  box.innerHTML = `
    <p class="status" id="mpStatus">준비해요</p>
    <div class="brstage"><div class="brcircle mp" id="brCircle"><div class="brnum"><b id="mpSec">0.0</b><small>초</small></div></div></div>
    <div class="mpbar"><i id="mpLv"></i></div>
    <div class="card glass" id="mpHow"><ol class="steps" style="margin:0">
      <li>핸드폰을 입에서 <b>한 뼘(20cm)</b>쯤 떨어지게 들어요.</li>
      <li>숨을 <b>크게 들이쉬고</b>, 편한 높이로 <b>"아—"</b> 소리를 <b>최대한 길게</b> 내요.</li>
      <li>숨이 다할 때까지 소리를 내면 돼요. 소리가 멈추면 저절로 끝나요.</li>
    </ol><p class="hint" style="margin:10px 0 0">3번 해서 가장 긴 것을 기록해요. 어지러우면 바로 멈추세요.</p></div>
    <p class="note" id="mpNote">${run.tries.length ? `지금까지: ${run.tries.map(x => x.toFixed(1) + '초').join(', ')}` : ''}</p>
    <button class="btn big primary" data-br="mpgo" id="mpGo"><i class="material-icons">mic</i>${run.tries.length ? `${run.tries.length + 1}번째 하기` : '시작'}</button>
    ${run.tries.length ? '<button class="btn big" data-br="mpdone"><i class="material-icons">check</i>이걸로 기록하기</button>' : ''}
    <button class="btn big ghost" data-br="stop"><i class="material-icons">stop_circle</i>그만하기</button>`;
  keepAwake(true);
}
async function mptGo(box) {
  $('#mpGo', box).disabled = true;
  t0 = performance.now();
  try { await micStart(); } catch (e) {
    $('#mpNote', box).textContent = '마이크를 쓸 수 없어요. 마이크 사용을 허용해 주세요.';
    $('#mpGo', box).disabled = false; return;
  }
  $('#mpHow', box).hidden = true;
  setText(box, '#mpStatus', '조용히 해 주세요… 주변 소리를 재요');
  const st = { phase: 'quiet', q: [], start: null, lastVoice: null, end: null };
  const q0 = clock();
  loop = setInterval(() => {
    const now = clock(), lv = mic.level();
    const bar = $('#mpLv', box); if (bar) bar.style.width = `${Math.max(2, Math.min(100, (lv + 70) * 1.6))}%`;
    if (st.phase === 'quiet') {
      st.q.push(lv);
      if (now - q0 > 1.5) {
        const s = [...st.q].sort((a, b) => a - b); st.floor = s[Math.floor(s.length / 2)];
        st.thr = Math.max(st.floor + 14, -52);
        st.phase = 'wait'; st.waitAt = now;
        tone(440, 660, 0.3); buzz(40);
        setText(box, '#mpStatus', '숨을 크게 들이쉬고 "아—" 소리를 내세요');
      }
    } else if (st.phase === 'wait') {
      if (lv > st.thr) { st.start ??= now; if (now - st.start > 0.3) { st.phase = 'voice'; st.lastVoice = now; } }
      else st.start = null;
      if (now - st.waitAt > 10) { endMpt(box, null); }
    } else if (st.phase === 'voice') {
      if (lv > st.thr - 4) st.lastVoice = now;
      const dur = st.lastVoice - st.start;
      $('#mpSec', box).textContent = dur.toFixed(1);
      circle(box, 0.8 + Math.min(0.4, dur / 60));
      setText(box, '#mpStatus', '좋아요, 계속… 숨이 다할 때까지');
      if (now - st.lastVoice > 0.6) endMpt(box, dur);
    }
  }, 50);
}
function setText(box, sel, s) { const el = $(sel, box); if (el && el.textContent !== s) el.textContent = s; }
function endMpt(box, dur) {
  clearInterval(loop); loop = null; micStop();
  if (dur == null) { $('#mpNote', box).textContent = '소리가 들리지 않았어요. 핸드폰을 입 가까이 들고 다시 해 주세요.'; $('#mpGo', box).disabled = false; $('#mpHow', box).hidden = false; return; }
  chime(); buzz(60);
  run.tries.push(Math.round(dur * 10) / 10);
  if (run.tries.length >= 3) return saveMpt(box);
  speak(`${dur.toFixed(0)}초였어요. 숨을 고르고 한 번 더 해 보세요.`);
  mptRun(box);
}
function saveMpt(box) {
  const best = Math.max(...run.tries);
  const prev = getList().filter(r => r.kind === 'mpt' && !r.test).pop();
  const rec = addRec({ kind: 'mpt', sec: best, tries: [...run.tries], prev: prev?.sec ?? null, test: TEST || undefined });
  speak(`가장 길게 ${best.toFixed(0)}초 소리를 냈어요.`);
  keepAwake(false);
  run.phase = 'result'; run.rec = rec;
  drawRunResult(box);
}
function mptResultHtml(rec) {
  const s = rec.sec, lv = s >= 15 ? 0 : s >= 10 ? 1 : 2;
  const t = lv === 0 ? '한 숨에 소리를 충분히 길게 냈어요' : lv === 1 ? '조금 짧은 편이에요' : '소리를 내는 시간이 짧아요';
  let h = `<div class="verdict v${lv}"><i class="material-icons">${lv ? 'info' : 'check_circle'}</i><h1>${t}</h1><p>어른은 보통 15초 넘게 소리를 낼 수 있어요.</p></div>
    <div class="card"><div class="label">한 숨에 소리 낸 시간 (가장 긴 것)</div><div class="bignum"><b>${s.toFixed(1)}</b><span>초</span></div>
    <div class="facts"><div class="fact"><span>잰 횟수</span><b>${rec.tries.map(x => x.toFixed(1)).join(' / ')}</b></div>
    <div class="fact"><span>지난번</span><b>${rec.prev != null ? `${rec.prev.toFixed(1)}초` : '–'}</b></div></div></div>`;
  if (lv) h += `<div class="card finding ${LVV[lv]}"><h3>왜 짧을까요?</h3><p>숨을 깊게 들이쉬지 못하거나(폐 기능), 숨을 아껴 내보내는 목소리 근육이 약하면 짧아져요. 뇌졸중 뒤 목·혀 근육이 약해지거나 파킨슨병이 있을 때도 짧아질 수 있어요.</p>
    <p class="act">${lv === 2 ? '10초가 안 되면 진료 때 이야기해 주세요. 말하기·삼키기가 불편하면 언어 재활 치료가 도움이 돼요.' : '매일 3번씩 길게 소리 내기 연습을 하면 숨과 목소리 근육이 좋아져요.'}</p></div>`;
  if (rec.prev != null) {
    const d = s - rec.prev;
    h += `<div class="card finding ${d <= -4 ? 'l2' : 'l0'}"><h3>${d >= 1 ? `지난번보다 ${d.toFixed(1)}초 늘었어요` : d <= -1 ? `지난번보다 ${(-d).toFixed(1)}초 줄었어요` : '지난번과 비슷해요'}</h3>
      <p class="act">${d <= -4 ? '갑자기 많이 줄었고 목소리가 변했거나 숨이 차면 진료를 받으세요.' : '같은 방법으로 꾸준히 재면 재활이 잘 되고 있는지 볼 수 있어요.'}</p></div>`;
  }
  h += `<p class="fine">"최대 발성 시간"이라는 실제 검사 방법이에요. 주변이 시끄러우면 짧게 나올 수 있어요.</p>`;
  return h;
}

// ── 숨 고르기 연습 (공명 호흡: 4초 들이쉬고 6초 내쉬기, 1분에 6번) ──
const IN = 4, OUT = 6;
function practiceRun(box) {
  if (run.phase === 'ready') {
    box.innerHTML = `
      <h1>숨 고르기 연습</h1>
      <div class="card glass"><p style="margin:0">원이 <b>커지면 코로 들이쉬고</b>, <b>작아지면 입으로 천천히 내쉬어요</b>. 1분에 6번, 아주 천천히 쉬는 연습이에요. 몸의 긴장이 풀리고 혈압과 맥박이 내려가는 데 도움이 돼요.</p>
      <p class="hint" style="margin:10px 0 0">누워서 핸드폰을 <b>배 위에 올려 두면</b> 내 숨이 안내를 얼마나 잘 따랐는지 <b>점수</b>가 나와요. 눈을 감고 소리만 들어도 돼요.</p></div>
      <h2 class="sub">얼마 동안 할까요?</h2>
      <div class="row3">${[1, 3, 5].map(m => `<button class="btn big ${m === 3 ? 'primary' : ''}" data-br="pmin" data-min="${m}">${m}분</button>`).join('')}</div>
      <button class="btn big ghost" data-br="stop"><i class="material-icons">close</i>닫기</button>`;
    return;
  }
  box.innerHTML = `
    <p class="status" id="brStatus">들이쉬세요</p>
    <div class="brstage"><div class="brcircle guide" id="brCircle"><div class="brnum"><b id="brBig"></b><small id="brSmall"></small></div></div></div>
    <div class="wave brwave"><canvas id="brWave"></canvas></div>
    <p class="note" id="brNote">파란 선이 내 배의 움직임이에요 (핸드폰을 배 위에 올렸을 때)</p>
    <button class="btn big ghost" data-br="stop"><i class="material-icons">stop_circle</i>그만하기</button>`;
  run.raw = []; t0 = performance.now(); run.lastPhase = '';
  keepAwake(true);
  if (run.motion === 'granted') motionStart(s => run?.raw.push(s));
  speak('원이 커지면 들이쉬고, 작아지면 천천히 내쉬세요.', () => { if (run) { run.startAt = clock(); } });
  run.startAt = 1e9;
  loop = setInterval(() => practiceTick(box), 50);
  raf = requestAnimationFrame(() => drawLive(box));
}
function practiceTick(box) {
  if (!run) return;
  const now = clock(), e = now - run.startAt, total = run.min * 60;
  if (e < 0) return;
  if (e >= total) return finishPractice(box);
  const ph = e % (IN + OUT), inh = ph < IN;
  const k = inh ? (1 - Math.cos(Math.PI * ph / IN)) / 2 : (1 + Math.cos(Math.PI * (ph - IN) / OUT)) / 2;
  circle(box, 0.7 + 0.5 * k);
  const name = inh ? 'in' : 'out';
  if (name !== run.lastPhase) {
    run.lastPhase = name;
    if (inh) { tone(330, 494, 0.6, 0.1); buzz(30); } else { tone(494, 330, 0.8, 0.1); buzz(15); }
  }
  setText(box, '#brStatus', inh ? '코로 들이쉬세요' : '입으로 천천히 내쉬세요');
  $('#brBig', box).textContent = inh ? Math.ceil(IN - ph) : Math.ceil(IN + OUT - ph);
  $('#brSmall', box).textContent = `${Math.floor((total - e) / 60)}분 ${Math.ceil((total - e) % 60)}초 남음`;
}
function finishPractice(box) {
  clearInterval(loop); loop = null; motionStop();
  chime(); buzz([80, 80, 80]);
  // 점수: 안내 모양과 내 배의 움직임이 얼마나 닮았나 (0~100)
  let score = null, rate = null;
  if (run.raw.length > 200) {
    const R = resample(run.raw.map(s => ({ ...s, t: s.t - run.startAt })).filter(s => s.t >= 0));
    const f = R.a.map(x => band(x, true));
    const C = [0, 1, 2].map(p => [0, 1, 2].map(q => f[p].reduce((s, _, i) => s + f[p][i] * f[q][i], 0)));
    let v = [1, 1, 1];
    for (let it = 0; it < 30; it++) { const w = [0, 1, 2].map(p => C[p][0] * v[0] + C[p][1] * v[1] + C[p][2] * v[2]); const m = Math.hypot(...w) || 1; v = w.map(x => x / m); }
    const sig = f[0].map((_, i) => f[0][i] * v[0] + f[1][i] * v[1] + f[2][i] * v[2]);
    const sorted = [...sig].sort((a, b) => a - b), amp = sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)];
    if (amp > 0.012) {
      const guide = R.t.map(t => { const ph = t % (IN + OUT); return ph < IN ? (1 - Math.cos(Math.PI * ph / IN)) / 2 : (1 + Math.cos(Math.PI * (ph - IN) / OUT)) / 2; });
      const corr = lag => {
        const a = [], b = [];
        for (let i = Math.max(0, lag); i < sig.length && i - lag < guide.length; i++) { a.push(sig[i]); b.push(guide[i - lag]); }
        const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
        let n = 0, da = 0, db = 0; a.forEach((x, i) => { n += (x - ma) * (b[i] - mb); da += (x - ma) ** 2; db += (b[i] - mb) ** 2; });
        return n / Math.sqrt(da * db || 1);
      };
      let best = 0;
      for (let lag = 0; lag <= 25; lag++) best = Math.max(best, Math.abs(corr(lag)));
      score = Math.round(best * 100);
      // 실제로 쉰 횟수: 안내 모양과 같은 방향으로 센다
      let ups = 0, st = 0; const h = (amp / 2) * 0.3, mid = (sorted[Math.floor(sorted.length * 0.95)] + sorted[Math.floor(sorted.length * 0.05)]) / 2;
      for (const x of sig) { if (st !== 1 && x > mid + h) { ups++; st = 1; } else if (st !== -1 && x < mid - h) st = -1; }
      rate = Math.round((ups / (R.t.length / FS / 60)) * 10) / 10;
    }
  }
  const rec = addRec({ kind: 'practice', min: run.min, score, rate, test: TEST || undefined });
  speak(score != null ? `수고했어요. 따라 쉬기 점수는 ${score}점이에요.` : '수고했어요. 연습을 마쳤어요.');
  keepAwake(false);
  run.phase = 'result'; run.rec = rec;
  drawRunResult(box);
}
function practiceResultHtml(rec) {
  let h = `<div class="verdict v0"><i class="material-icons">self_improvement</i><h1>${rec.min}분 숨 고르기를 마쳤어요</h1><p>하루 2번, 5분씩 하면 좋아요.</p></div>`;
  if (rec.score != null) {
    const w = rec.score >= 80 ? '안내를 아주 잘 따라 쉬었어요' : rec.score >= 55 ? '대체로 잘 따라 쉬었어요' : '안내보다 빠르거나 불규칙하게 쉬었어요';
    h += `<div class="card"><div class="label">따라 쉬기 점수</div><div class="bignum"><b>${rec.score}</b><span>점</span></div>
      <div class="meter"><i style="width:${Math.max(4, rec.score)}%"></i></div>
      <div class="facts"><div class="fact"><span>실제로 쉰 횟수</span><b>${rec.rate ?? '–'}회/분</b></div><div class="fact"><span>목표</span><b>6회/분</b></div></div>
      <p style="margin:10px 0 0">${w}.</p></div>`;
  } else h += `<div class="card"><p style="margin:0">다음에는 누워서 핸드폰을 배 위에 올리고 해 보세요. 내 숨이 안내를 얼마나 잘 따랐는지 점수가 나와요.</p></div>`;
  h += `<p class="fine">숨을 1분에 6번쯤 천천히 쉬면 맥박과 혈압이 함께 출렁이며 몸이 편안해지는 상태(공명 호흡)가 돼요. 연습 뒤에 맥박 검사를 하면 "몸의 긴장도" 점수가 올라가는지 볼 수 있어요.</p>`;
  return h;
}

// ── 숨찬 정도 점검 (mMRC 호흡곤란 척도) ──
const MMRC = [
  ['0', '힘든 운동을 할 때만 숨이 차요'],
  ['1', '평지를 빨리 걷거나 약한 오르막을 오를 때 숨이 차요'],
  ['2', '숨이 차서 같은 나이 사람보다 천천히 걷거나, 내 속도로 걸어도 쉬어야 해요'],
  ['3', '평지를 100미터쯤(몇 분) 걸으면 숨이 차서 멈춰야 해요'],
  ['4', '숨이 너무 차서 집 밖에 못 나가거나, 옷을 입고 벗을 때도 숨이 차요'],
];
function openMmrcSheet(onDone) {
  let v = null;
  const prev = getList().filter(r => r.kind === 'mmrc').pop();
  useSheet({
    icon: 'directions_walk', title: '숨찬 정도 점검', use: '병원에서 쓰는 질문 하나 · 30초', save: '<i class="material-icons">check</i>기록하기',
    body: `<div class="q"><h3>요즘 나와 가장 가까운 것을 골라 주세요</h3>
      <p class="hint">마비나 다리 통증 때문에 천천히 걷는다면, <b>숨이 차서</b> 멈추는지만 생각해서 골라 주세요.</p>
      ${oneOf('mmrc', MMRC, null)}</div>${prev ? `<p class="hint">지난번(${when(prev.time)}): ${MMRC[prev.v][1]}</p>` : ''}`,
    onDraw: body => {
      body.onclick = e => {
        const c = e.target.closest('[data-one]');
        if (!c) return;
        v = c.dataset.v;
        body.querySelectorAll('[data-one]').forEach(b => { const on = b === c; b.setAttribute('aria-pressed', on); b.querySelector('.material-icons').textContent = on ? 'radio_button_checked' : 'radio_button_unchecked'; });
      };
    },
    onSave: ({ fail, close }) => {
      if (v == null) return fail('하나를 골라 주세요.');
      const n = Number(v);
      addRec({ kind: 'mmrc', v: n, prev: prev?.v ?? null });
      close();
      const worse = prev && n > prev.v;
      setTimeout(() => useSheet({
        icon: 'directions_walk', title: '숨찬 정도', use: `${n}단계 (0~4단계)`, save: '<i class="material-icons">check</i>닫기',
        body: `<div class="card finding ${n >= 2 || worse ? 'l2' : 'l0'}" style="margin:0"><h3>${n >= 3 ? '숨이 많이 차는 편이에요' : n === 2 ? '숨이 찬 편이에요' : '숨참은 심하지 않아요'}</h3>
          <p>${n >= 2 ? '2단계 이상이면 심장이나 폐에 원인이 있는지 살펴보는 게 좋아요(심부전, 만성폐쇄성폐질환, 빈혈 등).' : '힘든 일을 할 때 숨이 차는 것은 자연스러워요.'}</p>
          ${worse ? `<p><b>지난번 ${prev.v}단계보다 숨이 더 차졌어요.</b></p>` : ''}
          <p class="act">${n >= 2 || worse ? '진료 때 "숨찬 정도가 몇 단계"라고 이야기해 주세요. 갑자기 심해졌거나 누우면 숨이 차면 빨리 진료를 받으세요.' : '한 달에 한 번 점검해서 변화를 보세요.'}</p></div>`,
        onSave: ({ close: c2 }) => { c2(); onDone?.(); },
      }), 300);
    },
  });
}

// ── 호흡 첫 화면 ──
const SPECIAL = [
  ['mpt', 'record_voice_over', '한 숨에 길게 소리 내기', '마이크로 재는 폐·목소리 힘'],
  ['practice', 'self_improvement', '숨 고르기 연습', '1분에 6번, 따라 쉬면 점수'],
  ['mmrc', 'directions_walk', '숨찬 정도 점검', '병원에서 쓰는 질문 하나'],
  ['blow', 'air', '세게 불기 검사', '입 크기 맞추고 "후—", 기관지 점검'],
  ['cough', 'sick', '기침 세기', '사레를 뱉어 내는 힘'],
  ['sit', 'event_seat', '앉아서 재기', '눕기 힘들 때 가슴에 대고'],
];
export function drawBreath(box) {
  const list = getList(), rates = list.filter(r => r.kind === 'rate' && !r.bad);
  const last = rates[rates.length - 1];
  let h = '';
  if (!last) {
    h += `<div class="hero glass bphero"><div class="label">최근 호흡수</div>
      <p class="bpempty">아직 기록이 없어요.<br>누워서 핸드폰을 <b>배 위에 올려 두기만</b> 하면 1분 동안 숨 쉬는 횟수를 세요.</p></div>`;
  } else {
    const j = judgeBreath(last, getProfile() || {});
    h += `<div class="hero glass bphero"><div class="label">최근 호흡수 · ${when(last.time)}</div>
      <div class="bpbig"><b>${Math.round(last.rate)}</b><small>회/분</small></div>
      ${waveSvg(last)}
      <span class="chip"><span class="dot d${j.lv}"></span>${j.name}</span></div>`;
  }
  h += `<button class="btn big primary" data-br="start" data-pos="lie"><i class="material-icons">air</i>호흡수 재기 (누워서 1분)</button>`;
  const mpt = list.filter(r => r.kind === 'mpt').pop(), pr = list.filter(r => r.kind === 'practice').pop(), mm = list.filter(r => r.kind === 'mmrc').pop();
  const bw = list.filter(r => r.kind === 'blow').pop(), cg = list.filter(r => r.kind === 'cough').pop();
  const sub = { blow: bw ? `지난번 ${bw.dur}초 · 1초에 ${bw.r1}%` : null, cough: cg ? `지난번 ${Math.round(cg.power)}점` : null, mpt: mpt ? `지난번 ${mpt.sec.toFixed(1)}초` : null, practice: pr ? `지난번 ${pr.min}분${pr.score != null ? ` · ${pr.score}점` : ''}` : null, mmrc: mm ? `지난번 ${mm.v}단계` : null };
  h += `<h2 class="sub">특별 점검</h2><div class="sptiles">${SPECIAL.map(([k, ic, t, d]) => `
    <button class="sptile" data-br="${k}"><span class="ic"><i class="material-icons">${ic}</i></span><b>${t}</b><small>${sub[k] || d}</small></button>`).join('')}</div>`;
  // 변화 그래프
  if (rates.length >= 2) h += `<h2 class="sub">호흡수 변화</h2><div class="card glass">${trendSvg(rates.slice(-14))}</div>`;
  // 지난 기록
  const recent = list.filter(r => r.kind !== 'practice' || r.score != null || true).slice(-12).reverse();
  if (recent.length) {
    h += `<h2 class="sub">지난 기록</h2><div class="bplist">${recent.map(r => {
      const txt = r.kind === 'rate' ? (r.bad ? ['호흡수', '다시 재기 필요'] : [`호흡수 ${Math.round(r.rate)}회/분`, `${r.pos === 'sit' ? '앉아서' : '누워서'}${r.pauses?.length ? ' · 멈춤 ' + r.pauses.length + '번' : ''}`])
        : r.kind === 'blow' ? [`세게 불기 ${r.dur}초`, `처음 1초에 ${r.r1}% · 세기 ${Math.round(r.power)}점`] : r.kind === 'cough' ? [`기침 세기 ${Math.round(r.power)}점`, r.prevBest ? `내 최고 ${Math.round(r.prevBest)}점` : '첫 기록']
        : r.kind === 'mpt' ? [`소리 내기 ${r.sec.toFixed(1)}초`, '한 숨에 길게'] : r.kind === 'mmrc' ? [`숨찬 정도 ${r.v}단계`, MMRC[r.v][1]] : [`숨 고르기 ${r.min}분`, r.score != null ? `${r.score}점` : '점수 없음'];
      const lv = r.kind === 'blow' ? (r.dur > 6 || r.r1 < 70 ? 1 : 0) : r.kind === 'cough' ? 0 : r.kind === 'rate' ? (r.bad ? 1 : r.lv) : r.kind === 'mpt' ? (r.sec >= 15 ? 0 : r.sec >= 10 ? 1 : 2) : r.kind === 'mmrc' ? (r.v >= 2 ? 2 : 0) : 0;
      return `<div class="bprow"><span class="dot d${lv}"></span><span class="mt"><b>${txt[0]}</b><small>${when(r.time)} · ${esc(txt[1])}</small></span></div>`;
    }).join('')}</div>`;
  }
  h += `<p class="fine">숨 쉬는 횟수는 열, 폐렴, 심장이 약해질 때 맥박보다 먼저 바뀌기도 해요. 이 결과는 참고용이에요.</p>`;
  box.innerHTML = h;
}
function trendSvg(recs) {
  const W = 340, H = 150, pad = 24, v = recs.map(r => r.rate);
  const lo = Math.min(6, ...v) - 2, hi = Math.max(30, ...v) + 2;
  const x = i => pad + (i / Math.max(1, recs.length - 1)) * (W - pad * 2), y = r => H - pad - ((r - lo) / (hi - lo)) * (H - pad * 2);
  const col = ['#3ccf7a', '#ffd23f', '#ff9a3c', '#ff3b3b'];
  return `<svg viewBox="0 0 ${W} ${H}" class="brsvg" role="img" aria-label="호흡수 변화 그래프">
    <rect x="0" y="${y(20)}" width="${W}" height="${y(12) - y(20)}" fill="#3ccf7a" fill-opacity=".1"/>
    <text x="4" y="${y(20) - 5}" class="brax">정상 12~20</text>
    <polyline fill="none" stroke="#5ec8ff" stroke-width="3" points="${recs.map((r, i) => `${x(i)},${y(r.rate)}`).join(' ')}"/>
    ${recs.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.rate)}" r="6" fill="${col[r.lv] || '#c9ced4'}" stroke="#101214" stroke-width="2"/>`).join('')}</svg>`;
}

// 홈 화면 한 줄
export function breathHomeRow(el) {
  const last = getList().filter(r => r.kind === 'rate' && !r.bad).pop();
  if (!last) {
    el.innerHTML = `<span class="ic"><i class="material-icons">air</i></span><span class="mt"><b>호흡수 재기</b><small>누워서 배 위에 핸드폰만 올려 두면 돼요</small></span><i class="material-icons go">chevron_right</i>`;
    return;
  }
  const j = judgeBreath(last, getProfile() || {});
  el.innerHTML = `<span class="ic"><i class="material-icons">air</i></span><span class="mt"><b>호흡 ${Math.round(last.rate)}회/분</b><small>${when(last.time)} · ${j.name}</small></span><span class="dot d${j.lv}"></span>`;
}

// 누르기 (호흡 첫 화면·측정 화면 공통)
export async function breathClick(e, box) {
  const b = e.target.closest('[data-br]');
  if (!b) return;
  const k = b.dataset.br;
  if (k === 'start' || k === 'sit') {
    const m = await askMotion();
    if (m !== 'granted') return motionHelp(m);
    return startBreath('rate', { pos: k === 'sit' ? 'sit' : 'lie' });
  }
  if (k === 'mpt') return startBreath('mpt');
  if (k === 'blow' || k === 'cough') return startBreath('blow', { kind: k });
  if (k === 'bwcam') return blowCam(box);
  if (k === 'bwgo') return blowGo(box);
  if (k === 'bwdone') return saveBlow(box);
  if (k === 'practice') { const m = await askMotion(); return startBreath('practice', { motion: m }); }
  if (k === 'mmrc') return openMmrcSheet(() => drawBreath(box));
  if (k === 'stop') { stopBreath(); location.hash = 'breath'; return; }
  if (k === 'now' && run?.phase === 'place') return beginCalib(box);
  if (k === 'mpgo') return mptGo(box);
  if (k === 'mpdone') return saveMpt(box);
  if (k === 'pmin') { run.min = Number(b.dataset.min); run.phase = 'go'; unlockSound(); return practiceRun(box); }
  if (k === 'again') {
    const mode = run.rec.kind === 'rate' ? 'rate' : run.rec.kind === 'mpt' ? 'mpt' : run.rec.kind === 'blow' || run.rec.kind === 'cough' ? 'blow' : 'practice';
    if (mode === 'blow') { run = { mode, kind: run.rec.kind, phase: 'ready', raw: [], tries: [] }; unlockSound(); return drawBreathRun(box); }
    if (mode === 'rate') { const m = await askMotion(); if (m !== 'granted') return motionHelp(m); }
    run = { mode, pos: run.rec.pos, motion: run.motion, phase: mode === 'practice' ? 'ready' : 'ready', raw: [] };
    if (mode === 'mpt') run.tries = [];
    unlockSound();
    drawBreathRun(box);
  }
}
function motionHelp(m) {
  useSheet({
    icon: 'screen_rotation', title: '움직임 감지기를 쓸 수 없어요', use: '', save: '<i class="material-icons">check</i>알겠어요',
    body: `<p>${m === 'none' ? '이 브라우저는 핸드폰의 움직임 감지기를 쓸 수 없어요. 사파리나 크롬으로 열어 주세요.' : '움직임 감지기 사용을 허락하지 않았어요.'}</p>
      <p class="hint">아이폰: 하트로그를 완전히 껐다가 다시 열고, "호흡수 재기"를 누를 때 나오는 창에서 <b>허용</b>을 눌러 주세요.</p>`,
    onSave: ({ close }) => close(),
  });
}

// ── 세게 불기 검사 · 기침 세기 ──
// 매번 같은 조건: 입은 손가락 2개가 세로로 들어갈 만큼, 핸드폰은 얼굴 앞에 세워 한 뼘(약 20cm).
// 앞 카메라로 내 얼굴을 비추고 얼굴 테두리·입 크기 표시를 겹쳐 보여 줘서 거울 보듯 맞춘다.
const BLOW = {
  blow: { title: '세게 불기 검사', go: '숨을 끝까지 크게 들이쉬고… 입을 벌린 채 "후—" 하고 세게, 끝까지 불어요!', say: '숨을 끝까지 크게 들이쉬고, 세게 끝까지 불어요.' },
  cough: { title: '기침 세기', go: '숨을 크게 들이쉬고… "콜록" 하고 한 번 세게 기침해요!', say: '숨을 크게 들이쉬고, 한 번 세게 기침하세요.' },
};
let cam = null;
function camStop() { try { cam?.getTracks().forEach(t => t.stop()); } catch {} cam = null; }
async function avStart(video) {
  if (TEST) {
    const f = fakeBlow(run.kind === 'cough' ? 'cough' : ['obstruct', 'weak'].includes(TEST) ? TEST : 'normal');
    const start = clock();
    mic = { level: () => { const e = clock() - start; const i = Math.min(f.s.length - 1, Math.floor(e / 0.02)); return f.s[i].db; } };
    return 'test';
  }
  unlockSound();
  let stream, withCam = true;
  const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  try { stream = await navigator.mediaDevices.getUserMedia({ audio, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } }); }
  catch { withCam = false; stream = await navigator.mediaDevices.getUserMedia({ audio }); }
  cam = stream;
  if (withCam && video) { video.srcObject = stream; video.play?.().catch(() => {}); }
  mic = makeMeter(stream);
  return withCam ? 'cam' : 'mic';
}
// 얼굴·입 맞춤 테두리 (카메라 위에 겹침)
const GUIDE = `<svg viewBox="0 0 300 400" class="bguide" aria-hidden="true">
  <ellipse cx="150" cy="185" rx="96" ry="132" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="8 8" opacity=".85"/>
  <ellipse cx="150" cy="268" rx="29" ry="23" fill="rgba(255,79,54,.12)" stroke="#FF4F36" stroke-width="3"/>
  <text x="150" y="44" text-anchor="middle" class="bgt">얼굴을 점선에 꽉 차게</text>
  <text x="150" y="312" text-anchor="middle" class="bgt">입을 빨간 원만큼</text></svg>`;

function blowRun(box) {
  const B = BLOW[run.kind];
  run.tries ||= [];
  const isBlow = run.kind === 'blow';
  box.innerHTML = `
    <h1 style="margin-bottom:8px">${B.title}</h1>
    <p class="status" id="bwStatus">${run.tries.length ? `${run.tries.length}번 했어요. 숨을 고르고 다시 해요` : '먼저 자세를 맞춰요'}</p>
    <div class="bcam" id="bwCam" ${run.av ? '' : 'hidden'}><video id="bwVid" playsinline muted autoplay></video>${GUIDE}
      <div class="bclive"><b id="bwSec">0.0</b><small>초</small></div></div>
    <div class="mpbar"><i id="mpLv"></i></div>
    <div class="card glass" id="bwHow" ${run.av ? 'hidden' : ''}>
      <img src="img/blow.svg?v=20261208k" width="340" height="200" alt="입은 손가락 두 개가 세로로 들어갈 만큼 벌리고, 핸드폰은 얼굴 앞에 세워 한 뼘 떨어뜨려 드는 그림" class="bwimg">
      <ol class="steps" style="margin:0">
        <li><b>앉아서</b> 허리를 펴요. 매번 같은 자세로 해요.</li>
        <li>입은 <b>손가락 2개가 세로로 들어갈 만큼</b> 벌려요. 오므리지 않아요.</li>
        <li>핸드폰은 화면이 나를 보게 <b>얼굴 앞에 세워 들고</b>, 입에서 <b>한 뼘(약 20cm)</b> 떨어뜨려요.</li>
        ${isBlow ? '<li>숨을 끝까지 들이쉬고, <b>"후—" 하고 한 번에 세게, 더 안 나올 때까지</b> 불어요.</li>' : '<li>숨을 크게 들이쉬고 <b>"콜록" 하고 한 번 세게</b> 기침해요.</li>'}
      </ol>
      <p class="hint" style="margin:10px 0 0;display:block;font-size:15px;line-height:1.5">카메라를 켜면 내 얼굴 위에 테두리가 나와서 <b>거울 보듯</b> 거리와 입 크기를 맞출 수 있어요. 3번 해서 가장 센 것을 기록해요. 어지러우면 바로 멈추세요.</p>
    </div>
    <div id="bwTry"></div>
    <p class="note" id="bwNote">${run.tries.length ? `지금까지: ${run.tries.map(x => `${Math.round(x.power)}점${isBlow ? `·${x.dur}초` : ''}`).join(', ')}` : ''}</p>
    ${run.av ? `<button class="btn big primary" data-br="bwgo" id="bwGo"><i class="material-icons">${isBlow ? 'air' : 'record_voice_over'}</i>${run.tries.length ? `${run.tries.length + 1}번째 하기` : '준비됐어요, 시작'}</button>`
      : '<button class="btn big primary" data-br="bwcam"><i class="material-icons">photo_camera_front</i>카메라 켜고 자세 맞추기</button>'}
    ${run.tries.length ? '<button class="btn big" data-br="bwdone"><i class="material-icons">check</i>이걸로 기록하기</button>' : ''}
    <button class="btn big ghost" data-br="stop"><i class="material-icons">stop_circle</i>그만하기</button>`;
  if (run.av && cam && !TEST) { const v = $('#bwVid', box); v.srcObject = cam; v.play?.().catch(() => {}); }
  if (run.av === 'mic') $('#bwCam', box).classList.add('nocam');
  keepAwake(true);
}
async function blowCam(box) {
  t0 = performance.now();
  try { run.av = await avStart(null); } catch {
    $('#bwNote', box).textContent = '마이크를 쓸 수 없어요. 마이크 사용을 허용해 주세요.'; return;
  }
  blowRun(box);
  if (run.av === 'mic') $('#bwNote', box).textContent = '카메라를 쓸 수 없어서 그림을 보고 맞춰 주세요.';
  speak('얼굴을 점선에 꽉 차게 맞추고, 입을 빨간 원만큼 벌려 보세요. 준비되면 시작을 눌러요.');
}
function blowGo(box) {
  const B = BLOW[run.kind];
  const go = $('#bwGo', box);
  go.disabled = true;
  unlockSound();
  if (!TEST && mic?.stream) { try { mic.src.disconnect(); } catch {} mic = makeMeter(mic.stream, 1024); } // 누를 때마다 새로 이어서 끊긴 소리 길 살리기
  if (TEST) { t0 = performance.now(); avStart(null); }
  // 진행 글을 버튼에도 보여 줘서 "눌렸다"는 걸 알게 함
  const say = (txt, icon = 'hearing', short = txt) => { setText(box, '#bwStatus', txt); go.innerHTML = `<i class="material-icons">${icon}</i>${short}`; };
  say('조용히… 주변 소리를 재요', 'hourglass_top');
  const st = { phase: 'quiet', q: [], rec: [] };
  const q0 = clock();
  clearInterval(loop);
  loop = setInterval(() => {
    const now = clock(), lv = mic.level();
    const bar = $('#mpLv', box); if (bar) bar.style.width = `${Math.max(2, Math.min(100, (lv + 70) * 1.6))}%`;
    if (st.phase === 'quiet') {
      st.q.push(lv);
      if (now - q0 > 1.5) {
        const s = [...st.q].sort((a, b) => a - b); st.floor = s[Math.floor(s.length / 2)];
        if (s[s.length - 1] < -95) return endBlow(box, null, 'dead'); // 마이크 값이 아예 0
        st.phase = 'wait'; st.waitAt = now;
        tone(440, 660, 0.3); buzz(40);
        say(B.go, run.kind === 'blow' ? 'air' : 'record_voice_over', run.kind === 'blow' ? '지금 "후—" 세게 불어요!' : '지금 세게 기침해요!');
      }
      return;
    }
    st.rec.push({ t: now, db: lv });
    if (st.phase === 'wait') {
      if (lv > st.floor + 15) { st.phase = 'blow'; st.startAt = now; st.lastLoud = now; }
      else if (now - st.waitAt > 12) return endBlow(box, null);
      st.rec = st.rec.filter(x => x.t > now - 0.5); // 시작 전 0.5초만 남김
      return;
    }
    if (lv > st.floor + 8) st.lastLoud = now;
    $('#bwSec', box).textContent = (now - st.startAt).toFixed(1);
    if (now - st.lastLoud > (run.kind === 'cough' ? 0.5 : 0.6) || now - st.startAt > 20) endBlow(box, st);
  }, 20);
}
function endBlow(box, st, why) {
  clearInterval(loop); loop = null;
  const reset = () => { const g = $('#bwGo', box); g.disabled = false; g.innerHTML = `<i class="material-icons">replay</i>다시 시작`; };
  if (!st) {
    $('#bwNote', box).textContent = why === 'dead'
      ? '마이크 소리가 들어오지 않아요. "그만하기"를 누르고 처음부터 다시 해 주세요. 그래도 안 되면 다른 앱이 마이크를 쓰고 있지 않은지 봐 주세요.'
      : '소리가 들리지 않았어요. 핸드폰을 한 뼘 거리로 들고, 신호음이 나면 바로 "후—" 하고 불어 주세요.';
    return reset();
  }
  const r = blowAnalyze(st.rec.map(x => ({ t: x.t, db: x.db })), st.floor);
  if (r.bad) { $('#bwNote', box).textContent = '소리가 너무 작았어요. 다시 해 주세요.'; return reset(); }
  chime(); buzz(50);
  // 잘 된 불기인지 (폐활량 검사의 "받아들일 만한 검사" 조건을 본뜸)
  const warn = run.kind === 'blow'
    ? (r.dur < 1.5 ? '끝까지 불지 않은 것 같아요. 더 안 나올 때까지 불어 주세요.' : r.rise > 400 ? '처음부터 세게 불어 주세요. 천천히 시작하면 낮게 나와요.' : r.broken ? '중간에 끊겼어요(기침이나 숨 멈춤). 한 번에 쭉 불어 주세요.' : '')
    : (r.dur > 1.2 ? '기침을 한 번만 짧고 세게 해 주세요.' : '');
  run.tries.push({ ...r, warn });
  if (run.tries.length >= 3) return saveBlow(box);
  speak(warn || '좋아요. 숨을 고르고 한 번 더 해 보세요.');
  blowRun(box);
  $('#bwTry', box).innerHTML = `<div class="card ${warn ? 'finding l1' : ''}" style="margin:0 0 12px">${warn ? `<h3>${warn}</h3>` : ''}${curveSvg(r, run.kind)}
    <p class="fine" style="margin:6px 0 0">${run.kind === 'blow' ? `${r.dur}초 · 처음 1초에 ${r.r1}% · 세기 ${Math.round(r.power)}점` : `세기 ${Math.round(r.power)}점`}</p></div>`;
}
function curveSvg(r, kind) {
  const c = r.curve || [], W = 340, H = 140, span = Math.max(kind === 'blow' ? 7 : 1.5, c.length * 0.04);
  const x = t => 8 + (t / span) * (W - 16), y = v => H - 18 - Math.sqrt(v) * (H - 30);
  const pts = c.map((v, i) => `${x(i * 0.04).toFixed(1)},${y(v).toFixed(1)}`);
  const lines = kind === 'blow' ? [[1, '1초'], [6, '6초']].filter(([t]) => t <= span).map(([t, l]) => `<line x1="${x(t)}" x2="${x(t)}" y1="6" y2="${H - 18}" stroke="#fff" stroke-opacity=".35" stroke-dasharray="4 5"/><text x="${x(t)}" y="${H - 4}" text-anchor="middle" class="brax">${l}</text>`).join('') : '';
  return `<svg viewBox="0 0 ${W} ${H}" class="brsvg" role="img" aria-label="바람 세기 모양">${lines}
    <polygon points="${x(0)},${y(0)} ${pts.join(' ')} ${x((c.length - 1) * 0.04)},${y(0)}" fill="rgba(255,79,54,.18)"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="#FF5A3E" stroke-width="3" stroke-linejoin="round"/></svg>`;
}
function saveBlow(box) {
  clearInterval(loop); loop = null; micStop(); camStop();
  const tries = run.tries.filter(t => !t.warn).length ? run.tries.filter(t => !t.warn) : run.tries;
  const best = [...tries].sort((a, b) => b.power - a.power)[0];
  const prevBest = Math.max(0, ...getList().filter(r => r.kind === run.kind && !r.test).map(r => r.power || 0)) || null;
  const pw = run.tries.map(t => t.power).sort((a, b) => b - a);
  const rec = addRec({ kind: run.kind, power: best.power, dur: best.dur, r1: best.r1, rise: best.rise, curve: best.curve,
    good: !best.warn, steady: pw.length >= 2 ? pw[0] - pw[1] <= 3 : null, prevBest, tries: run.tries.map(t => ({ power: t.power, dur: t.dur, r1: t.r1 })), test: TEST || undefined });
  speak(run.kind === 'blow' ? `다 됐어요. ${best.dur.toFixed(0)}초 동안 불었어요.` : '다 됐어요.');
  keepAwake(false);
  run.phase = 'result'; run.rec = rec;
  drawRunResult(box);
}
// 내 최고 기록과 비교한 구역 (천식 환자가 쓰는 "최대호기유량 구역"과 같은 방식)
function zone(power, best) {
  if (!best) return null;
  // dB는 로그라서 세기 비율로 바꿔서 비교한다
  const pct = Math.round(10 ** ((power - best) / 20) * 100);
  return { pct, lv: pct >= 80 ? 0 : pct >= 50 ? 1 : 2, name: pct >= 80 ? '초록 (평소만큼)' : pct >= 50 ? '노랑 (조금 약해짐)' : '빨강 (많이 약해짐)' };
}
function blowResultHtml(rec) {
  const z = zone(rec.power, rec.prevBest);
  const row = (n, v, std, ok) => `<div class="crit ${ok == null ? '' : ok ? 'ok' : 'no'}"><span class="cn">${n}</span><b>${v}</b><span class="cs">${std}</span><i class="material-icons">${ok == null ? 'remove' : ok ? 'check_circle' : 'error'}</i></div>`;
  if (rec.kind === 'cough') {
    const lv = z ? z.lv : 0;
    let h = `<div class="verdict v${lv}"><i class="material-icons">${lv ? 'info' : 'check_circle'}</i><h1>${!z ? '오늘 기침 세기를 기록했어요' : lv === 0 ? '평소만큼 세게 기침했어요' : lv === 1 ? '기침이 조금 약해졌어요' : '기침이 많이 약해졌어요'}</h1><p>내 가장 센 기록과 비교해요.</p></div>
      <div class="card"><div class="label">기침 세기</div><div class="bignum"><b>${Math.round(rec.power)}</b><span>점</span></div>${curveSvg(rec, 'cough')}
      <div class="crits">${row('내 최고 기록', rec.prevBest ? `${Math.round(rec.prevBest)}점` : '–', '이것의 80% 이상', z ? z.lv === 0 : null)}${row('오늘', z ? `${z.pct}%` : '첫 기록', z ? z.name : '오늘이 기준이 돼요', z ? z.lv === 0 : null)}</div></div>
      <div class="card finding ${lv >= 2 ? 'l2' : 'l0'}"><h3>기침 힘이 왜 중요할까요?</h3><p>기침은 목에 들어간 음식이나 침을 밖으로 내보내는 힘이에요. 뇌졸중 뒤 기침이 약해지면 사레가 들려도 잘 뱉지 못해서 <b>흡인성 폐렴</b>이 생기기 쉬워요.</p>
      <p class="act">${lv >= 2 ? '평소보다 많이 약해졌어요. 사레가 자주 들리거나 열이 나면 진료를 받으세요.' : '숨을 크게 들이쉬고 세게 기침하는 연습을 하루 몇 번 하면 도움이 돼요.'}</p></div>`;
    return h + `<p class="fine">점수는 이 핸드폰, 이 자세에서만 비교할 수 있는 값이에요. 다른 핸드폰이나 다른 거리에서 잰 값과 비교하지 마세요.</p>`;
  }
  const obstruct = rec.dur > 6 || rec.r1 < 70;
  const lv = obstruct ? (rec.dur > 6 && rec.r1 < 70 ? 2 : 1) : z && z.lv ? z.lv : 0;
  let h = `<div class="verdict v${lv}"><i class="material-icons">${lv ? 'info' : 'check_circle'}</i><h1>${obstruct ? '숨을 내쉬는 길이 좁아졌을 수 있어요' : z && z.lv ? '부는 힘이 평소보다 약해요' : '숨을 잘 내쉬었어요'}</h1><p>세게 불어서 숨이 얼마나 빨리 나오는지 봤어요.</p></div>
    <div class="card"><div class="label">바람 모양 (가장 센 것)</div>${curveSvg(rec, 'blow')}
    <p class="fine" style="margin:4px 0 10px">건강하면 처음에 확 나오고 금방 끝나요. 기관지가 좁으면 낮고 길게 끌려요.</p>
    <div class="crits">
      ${row('다 내쉬는 시간', `${rec.dur}초`, '6초 이하', rec.dur <= 6)}
      ${row('처음 1초에 나온 비율', `${rec.r1}%`, '70% 이상', rec.r1 >= 70)}
      ${row('세기', `${Math.round(rec.power)}점`, z ? `내 최고의 ${z.pct}% · 80% 이상` : '오늘이 기준이 돼요', z ? z.lv === 0 : null)}
    </div></div>`;
  if (obstruct) h += `<div class="card finding ${lv === 2 ? 'l2' : 'l1'}"><h3>왜 이렇게 나올까요?</h3><p>기관지가 좁아지면(천식, 만성폐쇄성폐질환) 숨이 한 번에 빠져나오지 못해서 <b>처음 1초에 나오는 양이 줄고, 다 내쉬는 시간이 6초보다 길어져요</b>. 병원 폐활량 검사에서 보는 것과 같은 원리예요.</p>
    <p class="act">기침, 가래, 쌕쌕거림, 숨참이 있거나 담배를 피웠다면 진료 때 "폐 기능 검사(폐활량 검사)"를 받아 보세요.</p></div>`;
  else if (z && z.lv) h += `<div class="card finding l${z.lv}"><h3>내 최고 기록의 ${z.pct}%예요</h3><p>같은 자세로 쟀는데 평소보다 약하면 감기, 기관지염, 천식 악화일 수 있어요. 피곤하거나 덜 들이쉬어도 낮게 나와요.</p><p class="act">${z.lv === 2 ? '숨이 차거나 쌕쌕거리면 오늘 진료를 받으세요.' : '내일 다시 재 보세요.'}</p></div>`;
  if (rec.steady === false) h += `<div class="card finding l1"><h3>3번의 세기가 많이 달랐어요</h3><p class="act">기록을 믿으려면 매번 같은 힘으로 끝까지 불어야 해요. 다음에 다시 해 보세요.</p></div>`;
  h += `<p class="fine">리터 같은 폐활량 숫자는 나오지 않아요. 핸드폰 마이크로는 정확한 공기 양을 잴 수 없어서, <b>같은 핸드폰·같은 자세로 잰 내 기록끼리</b> 비교하는 참고용이에요.</p>`;
  return h;
}
