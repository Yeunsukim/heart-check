// 혈당: 기록하기(사진·말·버튼), 저혈당 도우미(15-15 규칙), 음식 반응 점검, 추정 당화혈색소,
// 하루 시계 그래프, 당뇨 위험 점검, 발 감각 점검(입스위치 터치 검사)
// 판정 기준: 대한당뇨병학회 진료지침 (공복 100/126, 식후 2시간 140/200, 저혈당 70/54)
// 핸드폰 카메라로 혈당을 재는 방법은 아직 정확하지 않아서 넣지 않았다. 혈당계 값을 기록·분석한다.
import { getGlu, saveGlu, getKey, setKey, getProfile, saveProfile, dayKey } from './store.js?v=20261208c';
import { useSheet, oneOf, toInput } from './bp.js?v=20261208c';
import { openPhotoReader } from './bpread.js?v=20261208c';
import { canListen, listen, parseOne } from './voice.js?v=20261208c';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const KMEAL = 'hc.gluMeal', KFOOT = 'hc.gluFoot', KRISK = 'hc.gluRisk';

export const WHEN = [
  ['fast', '공복', '아침 먹기 전 (8시간 넘게 안 먹음)'], ['pre', '식사 전', '점심·저녁 먹기 전'],
  ['post1', '식후 1시간', ''], ['post2', '식후 2시간', '먹기 시작한 때부터 2시간'],
  ['bed', '자기 전', ''], ['any', '아무 때', ''],
];
const WN = Object.fromEntries(WHEN.map(w => [w[0], w[1]]));
const TAGS = [
  ['sweat', '식은땀·떨림·어지러움'], ['thirst', '목마름·소변 자주'], ['exercise', '운동 후'], ['walk', '식후 10분 걷기'],
  ['bigmeal', '많이 먹음'], ['sick', '감기·아픔'], ['stress', '스트레스·잠 부족'], ['insulin', '인슐린 맞음'],
];
const isDm = () => (getProfile() || {}).diabetes === 'yes';

// ── 판정 ──
export function judgeGlu(v, when, dm = isDm()) {
  if (v < 54) return { key: 'vlow', lv: 3, name: '매우 낮음' };
  if (v < 70) return { key: 'low', lv: 2, name: '저혈당' };
  if (v >= 300) return { key: 'vhigh', lv: 3, name: '매우 높음' };
  const fasting = when === 'fast' || when === 'pre';
  if (dm) {
    if (fasting) return v < 80 ? { key: 'dmlow', lv: 1, name: '목표보다 낮음' } : v <= 130 ? { key: 'dmok', lv: 0, name: '목표 안' } : v <= 180 ? { key: 'dmhi', lv: 1, name: '목표보다 높음' } : { key: 'dmhigh', lv: 2, name: '높음' };
    return v < 180 ? { key: 'dmok', lv: 0, name: '목표 안' } : v < 250 ? { key: 'dmhi', lv: 1, name: '목표보다 높음' } : { key: 'dmhigh', lv: 2, name: '높음' };
  }
  if (when === 'fast') return v < 100 ? { key: 'ok', lv: 0, name: '정상' } : v < 126 ? { key: 'ifg', lv: 1, name: '공복혈당장애 범위' } : { key: 'dmrange', lv: 2, name: '당뇨 범위' };
  if (when === 'pre') return v < 100 ? { key: 'ok', lv: 0, name: '정상' } : v < 126 ? { key: 'prehi', lv: 1, name: '조금 높음' } : { key: 'prehigh', lv: 2, name: '높음' };
  return v < 140 ? { key: 'ok', lv: 0, name: '정상' } : v < 200 ? { key: when === 'post2' ? 'igt' : 'posthi', lv: 1, name: when === 'post2' ? '내당능장애 범위' : '조금 높음' } : { key: 'posthigh', lv: 2, name: '당뇨 범위' };
}

function explain(r) {
  const j = judgeGlu(r.v, r.when), out = [];
  const T = {
    vlow: { t: '혈당이 매우 낮아요', p: `${r.v} mg/dL이에요. 54보다 낮으면 위험한 저혈당이에요.`, a: '지금 바로 주스나 사탕을 드세요. 혼자 먹기 힘들거나 정신이 흐리면 입에 넣지 말고 바로 119에 전화하세요.', low: true, sos: true },
    low: { t: '저혈당이에요', p: `${r.v} mg/dL이에요. 70보다 낮으면 저혈당이에요.`, a: '"저혈당 도우미"를 눌러 15-15 규칙대로 해 주세요. 당 15g을 먹고 15분 뒤 다시 재요.', low: true },
    vhigh: { t: '혈당이 매우 높아요', p: `${r.v} mg/dL이에요. 300이 넘으면 몸에 해로운 물질(케톤)이 쌓일 수 있어요.`, a: '물을 충분히 마시고 1~2시간 뒤 다시 재 주세요. 토하거나 배가 아프거나 숨이 차거나 많이 졸리면 바로 119. 증상이 없어도 오늘 진료를 받으세요.', sos: true },
    dmok: { t: '목표 범위 안이에요', p: r.when === 'fast' || r.when === 'pre' ? '당뇨가 있는 분의 식사 전 목표(80~130) 안이에요.' : '당뇨가 있는 분의 식후 목표(180 미만) 안이에요.', a: '잘 관리하고 있어요. 지금처럼 꾸준히 재 주세요.' },
    dmlow: { t: '목표보다 조금 낮아요', p: '식사 전 목표(80~130)보다 낮아요. 저혈당으로 내려갈 수 있어요.', a: '자주 이렇게 낮으면 약 양을 조절해야 할 수 있어요. 진료 때 이야기해 주세요.' },
    dmhi: { t: '목표보다 조금 높아요', p: r.when === 'fast' || r.when === 'pre' ? '식사 전 목표(80~130)보다 높아요.' : '식후 목표(180 미만)보다 높아요.', a: '무엇을 먹었는지 함께 적어 두면 원인을 찾기 쉬워요. "음식 반응 점검"을 써 보세요.' },
    dmhigh: { t: '혈당이 높아요', p: '목표보다 꽤 높아요.', a: '며칠 계속 높으면 약을 조절해야 할 수 있어요. 처방한 의사에게 이 기록을 보여 주세요.' },
    ok: { t: '정상 혈당이에요', p: r.when === 'fast' ? '공복 혈당 100 미만은 정상이에요.' : r.when === 'pre' ? '식사 전 100 미만이에요.' : '식후·평소 140 미만은 정상이에요.', a: '좋아요.' },
    ifg: { t: '공복혈당장애 범위예요', p: '공복 혈당 100~125는 "당뇨 전단계"예요. 아직 당뇨는 아니지만 그대로 두면 당뇨로 갈 수 있어요.', a: '밥·빵·단 음료를 줄이고, 식후에 10분씩 걸어 보세요. 1년에 한 번 당화혈색소 검사를 받아 보세요.' },
    dmrange: { t: '공복 혈당이 당뇨 범위예요', p: '공복 혈당이 126 이상이에요. 다른 날 다시 재도 126이 넘으면 당뇨일 수 있어요.', a: '내일 아침 공복에 한 번 더 재 보세요. 또 높으면 내과에서 당화혈색소 검사를 받아 보세요.' },
    prehi: { t: '식사 전 혈당이 조금 높아요', p: '식사 전 100~125예요. 공복 혈당(아침 먹기 전)으로 재야 정확히 판단할 수 있어요.', a: '아침에 일어나 먹기 전에 한 번 재 보세요.' },
    prehigh: { t: '식사 전 혈당이 높아요', p: '식사 전인데 126 이상이에요.', a: '아침 공복에 다시 재 보고, 높으면 진료를 받아 보세요.' },
    igt: { t: '식후 2시간 혈당이 조금 높아요', p: '140~199는 "내당능장애" 범위예요. 몸이 당을 처리하는 힘이 조금 약해진 상태예요.', a: '밥 양을 줄이고 채소부터 먹기, 식후 걷기가 도움이 돼요. "음식 반응 점검"으로 어떤 음식이 많이 올리는지 찾아보세요.' },
    posthi: { t: '혈당이 조금 높아요', p: '140~199예요. 먹은 지 얼마 안 됐으면 그럴 수 있어요.', a: '식후 2시간이나 아침 공복에 다시 재서 비교해 보세요.' },
    posthigh: { t: '혈당이 당뇨 범위예요', p: '200 이상이에요. 목마름·소변 자주·살 빠짐이 같이 있으면 당뇨일 가능성이 커요.', a: '가까운 시일 안에 내과에서 진료를 받아 보세요.' },
  }[j.key];
  out.push({ lv: j.lv, ...T });
  if (r.tags?.includes('sweat') && r.v >= 70 && r.v < 100) out.push({ lv: 1, t: '저혈당 느낌이 있었어요', p: '혈당이 아주 낮지는 않지만, 빨리 떨어질 때 이런 느낌이 들 수 있어요.', a: '15분 뒤 한 번 더 재 보세요. 자주 그러면 진료 때 이야기해 주세요.' });
  if (r.tags?.includes('thirst') && r.v >= 200) out.push({ lv: 2, t: '높은 혈당과 목마름이 함께 있어요', p: '당뇨의 대표 증상이에요.', a: '진료를 받아 보세요.' });
  return out;
}
function cards(fs) {
  return fs.map(f => `<div class="card finding l${f.lv}"><h3>${f.t}</h3><p>${f.p}</p><p class="act">${f.a}</p>
    ${f.low ? '<button class="btn big primary" data-go="glu-low" style="margin-top:14px"><i class="material-icons">emergency</i>저혈당 도우미</button>' : ''}
    ${f.sos ? '<a class="btn big danger" href="tel:119" style="margin-top:10px"><i class="material-icons">call</i>119 전화하기</a>' : ''}</div>`).join('');
}

// ── 작은 도우미 ──
function when(t) {
  const d = new Date(t), now = new Date(), y = new Date(now);
  y.setDate(now.getDate() - 1);
  const hm = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
  if (d.toDateString() === y.toDateString()) return `어제 ${hm}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
}
const hmOf = t => new Date(t).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
const avg = a => (a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : null);
const guessWhen = () => {
  const meal = getKey(KMEAL);
  if (meal && Date.now() - meal.start > 100 * 60e3 && Date.now() - meal.start < 4 * 3600e3) return 'post2';
  const h = new Date().getHours();
  return h >= 4 && h < 10 ? 'fast' : h >= 21 || h < 2 ? 'bed' : 'any';
};
let actx = null, wake = null;
const unlockSound = () => { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} } actx?.resume?.(); };
function chime() {
  try { navigator.vibrate?.([200, 100, 200]); } catch {}
  try {
    if (!actx) return;
    [0, 0.35, 0.7].forEach(dt => {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + dt;
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.55);
    });
  } catch {}
}
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    if (!on) { await wake?.release?.(); wake = null; }
  } catch {}
}

// ── 숫자 하나 넣는 칸 (+ −, 사진으로 읽기, 말로 넣기) ──
function numberForm(el, init, { onVia, getWhen } = {}) {
  const MIN = 20, MAX = 600;
  el.innerHTML = `<div class="bpform">
    <div class="glu-ctl">
      <button type="button" class="stp" data-d="-1" aria-label="혈당 줄이기"><i class="material-icons">remove</i></button>
      <label class="glu-num"><input class="stp-num" type="number" inputmode="numeric" min="${MIN}" max="${MAX}" value="${init ?? ''}" aria-label="혈당"><small>mg/dL</small></label>
      <button type="button" class="stp" data-d="1" aria-label="혈당 늘리기"><i class="material-icons">add</i></button>
    </div>
    <p class="hint" style="justify-content:center;margin:0">누르고 있으면 점점 빨리 바뀌어요</p>
    <div class="bpprev" aria-live="polite"></div>
    <div class="bpquick ${canListen() ? 'two' : ''}">
      <button type="button" class="btn" data-photo><i class="material-icons">photo_camera</i>사진으로 읽기</button>
      ${canListen() ? '<button type="button" class="btn" data-voice><i class="material-icons">mic</i>말로 넣기</button>' : ''}
    </div>
    <p class="bpmsg" hidden></p></div>`;
  const inp = el.querySelector('input');
  const msg = (t, warn) => { const p = el.querySelector('.bpmsg'); p.hidden = !t; p.textContent = t || ''; p.classList.toggle('warn', !!warn); };
  const prev = () => {
    const v = Number(inp.value), box = el.querySelector('.bpprev');
    if (v >= MIN && v <= MAX) { const j = judgeGlu(v, getWhen?.() || 'any'); box.innerHTML = `<span class="chip"><span class="dot d${j.lv}"></span>${j.name}</span>`; } else box.innerHTML = '';
  };
  const set = (n, flash) => { inp.value = n; if (flash) { inp.classList.remove('flash'); void inp.offsetWidth; inp.classList.add('flash'); } prev(); };
  let rep = null, count = 0;
  const stopRep = () => { clearTimeout(rep); clearInterval(rep); rep = null; };
  el.querySelectorAll('.stp').forEach(b => {
    const d = Number(b.dataset.d);
    // 오래 누르면 1씩 → 5씩 빨라진다
    const bump = () => { count++; const step = count > 12 ? 5 : 1; set(Math.min(MAX, Math.max(MIN, (Number(inp.value) || init || 100) + d * step))); };
    b.addEventListener('pointerdown', e => { e.preventDefault(); count = 0; bump(); stopRep(); rep = setTimeout(() => { rep = setInterval(bump, 80); }, 420); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, stopRep));
    b.addEventListener('click', e => { if (e.detail === 0) { count = 0; bump(); } });
    b.addEventListener('contextmenu', e => e.preventDefault());
  });
  inp.addEventListener('input', prev);
  el.querySelector('[data-photo]').addEventListener('click', () => openPhotoReader(r => {
    if (r.value != null) { set(r.value, true); onVia?.('photo'); msg('사진에서 읽은 숫자를 넣었어요. 혈당계 화면과 같은지 꼭 확인해 주세요.'); }
  }, { mode: 'one' }));
  let lis = null;
  el.querySelector('[data-voice]')?.addEventListener('click', e => {
    const btn = e.currentTarget;
    if (lis) { lis.stop(); return; }
    btn.classList.add('listening'); btn.innerHTML = '<i class="material-icons">graphic_eq</i>듣고 있어요';
    msg('"백오"처럼 숫자를 말해 주세요.');
    const reset = () => { lis = null; btn.classList.remove('listening'); btn.innerHTML = '<i class="material-icons">mic</i>말로 넣기'; };
    lis = listen({
      parse: t => parseOne(t),
      onHear: t => msg(`들은 말: "${t}"`),
      onDone: (t, n) => { reset(); if (n != null) { set(n, true); onVia?.('voice'); msg(`"${t}" → ${n} 넣었어요. 맞는지 확인해 주세요.`); } else msg(`"${t}"에서 숫자를 찾지 못했어요. 다시 말해 주세요.`, true); },
      onError: why => { reset(); msg(why === 'denied' ? '마이크나 음성 인식이 막혀 있어요. 핸드폰 설정에서 허용해 주세요.' : why === 'silent' ? '소리를 듣지 못했어요. 버튼을 누르고 바로 말해 주세요.' : '지금은 말로 넣기를 쓸 수 없어요. 숫자를 직접 넣어 주세요.', true); },
    });
  });
  prev();
  return {
    get() { const v = Number(inp.value); if (!inp.value || !Number.isFinite(v) || v < MIN || v > MAX) return { error: `혈당 숫자를 확인해 주세요 (${MIN}~${MAX}).` }; return { v: Math.round(v) }; },
    refresh: prev,
  };
}
const lastValue = () => getGlu().filter(r => !r.lowFix).pop()?.v ?? 100;

// ── 혈당 기록하기·고치기 창 ──
export function openGluSheet(rec, { preset, meal, onSaved } = {}) {
  const d = rec ? JSON.parse(JSON.stringify(rec)) : { id: String(Date.now()), time: Date.now(), v: lastValue(), when: preset || guessWhen(), tags: [], via: 'hand' };
  if (meal && !rec) { d.meal = meal.id; d.food = meal.food; }
  d.tags = d.tags || [];
  let form = null, sure = false;
  useSheet({
    icon: 'water_drop', title: rec ? '혈당 기록 고치기' : '혈당 기록하기', use: meal ? `${meal.food} 먹은 뒤 2시간 혈당` : '혈당계에 나온 숫자를 넣어 주세요',
    body: `
      <div class="q"><h3>혈당계 숫자</h3><div id="gluForm"></div></div>
      <div class="q"><h3>언제 쟀나요?</h3>${oneOf('when', WHEN.map(w => [w[0], w[1]]), d.when, 'two')}</div>
      <div class="q"><h3>같이 있었던 일</h3><p class="hint">있으면 눌러 주세요.</p>
        <div class="choices two">${TAGS.map(([v, l]) => { const on = d.tags.includes(v); return `<button type="button" class="choice" data-tag="${v}" aria-pressed="${on}"><i class="material-icons">${on ? 'check_box' : 'check_box_outline_blank'}</i>${l}</button>`; }).join('')}</div></div>
      <div class="q"><h3>잰 시각</h3><label class="numbox"><input type="datetime-local" id="gluTime" value="${toInput(d.time)}"></label></div>
      ${rec ? '<div class="q"><button type="button" class="btn ghost" id="gluDel"><i class="material-icons">delete</i>이 기록 지우기</button></div>' : ''}`,
    onDraw: (body, { close }) => {
      form = numberForm(body.querySelector('#gluForm'), d.v, { onVia: v => { d.via = v; }, getWhen: () => d.when });
      body.onclick = e => {
        const o = e.target.closest('[data-one]');
        if (o) {
          d[o.dataset.one] = o.dataset.v;
          o.parentElement.querySelectorAll('.choice').forEach(x => { const on = x === o; x.setAttribute('aria-pressed', on); x.querySelector('.material-icons').textContent = on ? 'radio_button_checked' : 'radio_button_unchecked'; });
          form.refresh(); return;
        }
        const t = e.target.closest('[data-tag]');
        if (t) {
          const v = t.dataset.tag;
          d.tags = d.tags.includes(v) ? d.tags.filter(x => x !== v) : [...d.tags, v];
          const on = d.tags.includes(v);
          t.setAttribute('aria-pressed', on); t.querySelector('.material-icons').textContent = on ? 'check_box' : 'check_box_outline_blank';
          return;
        }
        const del = e.target.closest('#gluDel');
        if (del) {
          if (!sure) { sure = true; del.classList.replace('ghost', 'danger'); del.innerHTML = '<i class="material-icons">delete</i>한 번 더 누르면 지워져요'; return; }
          saveGlu(getGlu().filter(r => r.id !== d.id)); close(); onSaved?.(null);
        }
      };
    },
    onSave: ({ close, fail, body }) => {
      const v = form.get();
      if (v.error) return fail(v.error);
      d.v = v.v;
      const t = new Date(body.querySelector('#gluTime').value).getTime();
      if (Number.isFinite(t)) d.time = Math.min(t, Date.now() + 60e3);
      const list = getGlu(), i = list.findIndex(r => r.id === d.id);
      if (i >= 0) list[i] = d; else list.push(d);
      saveGlu(list);
      if (d.meal && d.when === 'post2' && getKey(KMEAL)?.id === d.meal) setKey(KMEAL, null);
      close(); onSaved?.(d, !rec);
    },
  });
}

// ── 음식 반응 점검: 먹기 전 혈당 + 음식 → 2시간 뒤 혈당, 얼마나 올랐는지 ──
function shrinkPhoto(file) {
  return new Promise(ok => {
    const img = new Image();
    img.onload = () => {
      const k = 200 / Math.max(img.width, img.height), cv = document.createElement('canvas');
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      ok(cv.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => ok(null);
    img.src = URL.createObjectURL(file);
  });
}
function openMealSheet(onStart) {
  let form = null, photo = null;
  useSheet({
    icon: 'restaurant', title: '음식 반응 점검', use: '이 음식이 혈당을 얼마나 올리는지 알아봐요',
    save: '<i class="material-icons">play_arrow</i>먹기 시작해요',
    body: `<div class="q"><p style="margin:0">먹기 <b>바로 전</b> 혈당을 재고, 먹기 시작한 때부터 <b>2시간 뒤</b>에 다시 재요. 음식마다 얼마나 올랐는지 순위로 보여 드려요.</p></div>
      <div class="q"><h3>무엇을 먹나요?</h3><label class="numbox textbox"><input type="text" id="food" maxlength="30" placeholder="예: 비빔밥, 짜장면" autocomplete="off"></label>
        <div class="foodpic"><label class="mini"><input type="file" accept="image/*" capture="environment" hidden><i class="material-icons">add_a_photo</i><span>음식 사진 (안 찍어도 돼요)</span></label><img alt="" hidden></div></div>
      <div class="q"><h3>먹기 전 혈당</h3><div id="mealForm"></div></div>`,
    onDraw: body => {
      form = numberForm(body.querySelector('#mealForm'), lastValue(), { getWhen: () => 'pre' });
      body.querySelector('.foodpic input').addEventListener('change', async e => {
        const f = e.target.files?.[0]; if (!f) return;
        photo = await shrinkPhoto(f);
        const im = body.querySelector('.foodpic img'); if (photo) { im.src = photo; im.hidden = false; }
      });
    },
    onSave: ({ close, fail, body }) => {
      const food = body.querySelector('#food').value.trim();
      if (!food) return fail('무엇을 먹는지 적어 주세요.');
      const v = form.get(); if (v.error) return fail(v.error);
      const id = 'm' + Date.now();
      const list = getGlu();
      list.push({ id: String(Date.now()), time: Date.now(), v: v.v, when: 'pre', tags: [], via: 'hand', meal: id, food, photo });
      saveGlu(list);
      setKey(KMEAL, { id, food, photo, start: Date.now(), pre: v.v });
      close(); onStart?.();
    },
  });
}
function mealPairs(list) {
  const pre = new Map(list.filter(r => r.meal && r.when === 'pre').map(r => [r.meal, r]));
  return list.filter(r => r.meal && r.when === 'post2' && pre.has(r.meal)).map(r => {
    const p = pre.get(r.meal);
    return { food: p.food || r.food || '음식', photo: p.photo, pre: p.v, post: r.v, rise: r.v - p.v, time: p.time, walk: r.tags?.includes('walk') };
  });
}
function mealCard(meal) {
  if (!meal) return '';
  const due = meal.start + 2 * 3600e3, left = due - Date.now();
  if (Date.now() - meal.start > 6 * 3600e3) return `<div class="card glass mealcard"><div class="mc-row">${meal.photo ? `<img src="${meal.photo}" alt="">` : '<span class="ic"><i class="material-icons">restaurant</i></span>'}
    <div><b>${esc(meal.food)} 점검</b><small>2시간 혈당을 넣지 않아 끝났어요</small></div></div><button class="mini" data-meal-cancel><i class="material-icons">close</i><span>닫기</span></button></div>`;
  return `<div class="card glass mealcard ${left <= 0 ? 'due' : ''}">
    <div class="mc-row">${meal.photo ? `<img src="${meal.photo}" alt="">` : '<span class="ic"><i class="material-icons">restaurant</i></span>'}
      <div><b>${esc(meal.food)} · 먹기 전 ${meal.pre}</b><small>${left <= 0 ? '지금 식후 2시간 혈당을 잴 때예요' : `${hmOf(due)}에 식후 2시간 혈당을 재요`}</small></div></div>
    ${left > 0 ? `<div class="mc-left" data-due="${due}">${Math.floor(left / 3600e3)}:${pad(Math.floor(left / 60e3) % 60)}<small>남음</small></div>` : ''}
    <div class="row2"><button class="btn ${left <= 0 ? 'primary' : ''}" data-meal-post><i class="material-icons">water_drop</i>2시간 혈당</button>
      <button class="btn ghost" data-meal-cancel><i class="material-icons">close</i>그만하기</button></div>
    <p class="fine" style="margin:8px 0 0">먹고 나서 10분 걸으면 얼마나 덜 오르는지도 비교해 보세요. 걸었다면 2시간 혈당을 넣을 때 "식후 10분 걷기"를 눌러 주세요.</p></div>`;
}

// ── 하루 시계 그래프: 가로는 하루 0시~24시, 점 하나가 한 번 잰 혈당 ──
function drawDayChart(el, recs, dm) {
  const col = ['#34D27B', '#FFD23F', '#FF9A3C', '#FF3B3B'];
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || H < 80) return;
    const pL = 34, pR = 10, pT = 10, pB = 24;
    const hi = Math.ceil(Math.max(250, ...recs.map(r => r.v)) / 50) * 50, lo = 40;
    const x = h => pL + (h / 24) * (W - pL - pR);
    const y = v => pT + ((hi - Math.min(hi, v)) / (hi - lo)) * (H - pT - pB);
    const top = dm ? 180 : 140;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="하루 시간대별 혈당 그래프">`;
    s += `<rect x="${pL}" y="${y(top)}" width="${W - pL - pR}" height="${y(70) - y(top)}" fill="#34D27B" fill-opacity=".1"/>`;
    for (let v = 50; v <= hi; v += 50) s += `<line x1="${pL}" x2="${W - pR}" y1="${y(v)}" y2="${y(v)}" stroke="#fff" stroke-opacity=".06"/><text x="${pL - 6}" y="${y(v) + 4}" text-anchor="end" fill="#6c727b" font-size="11">${v}</text>`;
    s += `<line x1="${pL}" x2="${W - pR}" y1="${y(70)}" y2="${y(70)}" stroke="#5b9cff" stroke-opacity=".6" stroke-dasharray="4 5"/>`;
    for (const h of [0, 6, 12, 18, 24]) s += `<text x="${x(h)}" y="${H - 6}" text-anchor="middle" fill="#6c727b" font-size="11">${h === 0 ? '0시' : h === 12 ? '낮12시' : h + '시'}</text>`;
    // 음식 점검: 먹기 전 → 2시간 뒤를 선으로 잇는다
    const byMeal = new Map();
    recs.filter(r => r.meal).forEach(r => { if (!byMeal.has(r.meal)) byMeal.set(r.meal, []); byMeal.get(r.meal).push(r); });
    const hod = t => { const d = new Date(t); return d.getHours() + d.getMinutes() / 60; };
    byMeal.forEach(a => { if (a.length === 2) { a.sort((p, q) => p.time - q.time); s += `<line x1="${x(hod(a[0].time))}" y1="${y(a[0].v)}" x2="${x(hod(a[1].time))}" y2="${y(a[1].v)}" stroke="#fff" stroke-opacity=".35" stroke-width="2"/>`; } });
    recs.forEach(r => { s += `<circle cx="${x(hod(r.time))}" cy="${y(r.v)}" r="6" fill="${col[judgeGlu(r.v, r.when, dm).lv]}" stroke="#121417" stroke-width="2"/>`; });
    s += `<text x="${W - pR}" y="${y(top) - 5}" text-anchor="end" fill="#34D27B" font-size="11" font-weight="700" stroke="#121417" stroke-width="4" paint-order="stroke">${dm ? '목표 70~180' : '정상 70~140'}</text>`;
    el.innerHTML = s + '</svg>';
  };
  draw();
  new ResizeObserver(draw).observe(el);
}

// ── 혈당 화면 ──
const SPECIAL = [
  ['meal', 'restaurant', '음식 반응 점검', '어떤 음식이 혈당을 많이 올리나'],
  ['low', 'emergency', '저혈당 도우미', '15g 먹고 15분 뒤 다시 재기'],
  ['risk', 'fact_check', '당뇨 위험 점검', '1분 질문으로 위험도 확인'],
  ['foot', 'do_not_step', '발 감각 점검', '보호자가 발가락을 살짝 대 보기'],
];
let showAll = false, mealTimer = null;
export function drawGlu(box) {
  clearInterval(mealTimer);
  const list = getGlu(), dm = isDm();
  const last = list[list.length - 1];
  const meal = getKey(KMEAL);
  let h = '';
  if (!last) {
    h += `<div class="hero glass bphero"><div class="label">최근 혈당</div>
      <p class="bpempty">아직 기록이 없어요.<br>혈당계로 잰 숫자를 넣어 보세요. <b>사진을 찍거나 말로</b> 넣을 수도 있어요.</p>
      <p class="fine" style="margin:12px 0 0">핸드폰 카메라만으로 혈당을 재는 방법은 아직 정확하지 않아서, 혈당계로 잰 값을 기록하고 분석해요.</p></div>`;
  } else {
    const j = judgeGlu(last.v, last.when, dm);
    h += `<div class="hero glass bphero">
      <div class="label">최근 혈당 · ${when(last.time)} · ${WN[last.when] || ''}</div>
      <div class="bpbig"><b>${last.v}</b><small>mg/dL</small></div>
      <div class="glugauge">${gluGauge(last.v)}</div>
      <span class="chip"><span class="dot d${j.lv}"></span>${j.name}</span></div>`;
    if (Date.now() - last.time < 3 * 3600e3) h += cards(explain(last));
  }
  h += mealCard(meal);
  h += `<button class="btn big primary" data-glu-add><i class="material-icons">add</i>혈당 기록하기</button>`;

  const foot = (getKey(KFOOT, []) || []).slice(-1)[0], risk = getKey(KRISK);
  const sub = {
    meal: mealPairs(list).length ? `${mealPairs(list).length}가지 음식 비교 중` : null,
    risk: risk ? `지난번 ${risk.score}점 · ${risk.score >= 5 ? '위험 높음' : '위험 낮음'}` : null,
    foot: foot ? `지난번 못 느낀 곳 ${foot.no}곳` : null,
  };
  h += `<h2 class="sub">특별 점검</h2><div class="sptiles">${SPECIAL.filter(s => !(s[0] === 'risk' && dm)).map(([k, ic, t, d]) => `
    <button class="sptile" data-gsp="${k}"><span class="ic"><i class="material-icons">${ic}</i></span><b>${t}</b><small>${sub[k] || d}</small></button>`).join('')}</div>`;

  // 최근 30일 요약
  const m30 = list.filter(r => r.time > Date.now() - 30 * 864e5);
  if (m30.length) {
    const vs = m30.map(r => r.v), all = avg(vs);
    const fast = avg(m30.filter(r => r.when === 'fast').map(r => r.v)), post = avg(m30.filter(r => r.when === 'post2').map(r => r.v));
    const inRange = Math.round((vs.filter(v => v >= 70 && v <= (dm ? 180 : 140)).length / vs.length) * 100);
    const lows = vs.filter(v => v < 70).length;
    const cell = (n, v, s) => `<div class="stat"><span>${n}</span><b>${v ?? '–'}</b><small>${s}</small></div>`;
    h += `<h2 class="sub">최근 30일</h2><div class="card glass stats"><div class="statrow">${cell('공복 평균', fast, 'mg/dL')}${cell('식후 2시간', post, 'mg/dL')}${cell('전체 평균', all, `${vs.length}번`)}</div>
      <div class="tir"><div class="tir-top"><span>${dm ? '목표 범위(70~180)' : '정상 범위(70~140)'} 안</span><b>${inRange}%</b></div><div class="meter"><i style="width:${Math.max(3, inRange)}%"></i></div></div>`;
    const span = (Math.max(...m30.map(r => r.time)) - Math.min(...m30.map(r => r.time))) / 864e5;
    if (m30.length >= 10 && span >= 7) {
      const a1c = ((all + 46.7) / 28.7).toFixed(1);
      h += `<p class="statnote"><i class="material-icons">science</i><span><b>추정 당화혈색소 ${a1c}%</b> — 30일 평균 혈당으로 계산한 대략의 값이에요. 병원 피검사(당화혈색소)와 다를 수 있어요. ${dm ? '당뇨가 있으면 보통 6.5% 미만을 목표로 해요.' : '5.7% 미만이 정상, 6.5% 이상이면 당뇨 범위예요.'}</span></p>`;
    }
    if (lows) h += `<p class="statnote"><i class="material-icons">south</i><span>저혈당(70 미만)이 <b>${lows}번</b> 있었어요. 자주 있으면 약 조절이 필요할 수 있어요. 진료 때 꼭 이야기해 주세요.</span></p>`;
    // 아침 공복이 자꾸 높으면 (새벽 현상)
    const fh = m30.filter(r => r.when === 'fast').map(r => r.v);
    if (fh.length >= 3 && avg(fh) >= 126 && !dm) h += `<p class="statnote"><i class="material-icons">wb_twilight</i><span>아침 공복 혈당이 평균 ${avg(fh)}로 높아요. 진료를 받아 보세요.</span></p>`;
    h += '</div>';
  }

  // 음식 순위
  const pairs = mealPairs(list).slice(-30);
  if (pairs.length) {
    const sorted = [...pairs].sort((a, b) => b.rise - a.rise);
    h += `<h2 class="sub">음식별 혈당 오름</h2><div class="card glass foods">${sorted.map(p => {
      const c = p.rise >= 60 ? 'hi' : p.rise >= 30 ? 'mid' : 'lo';
      return `<div class="food ${c}">${p.photo ? `<img src="${p.photo}" alt="">` : '<span class="ic"><i class="material-icons">restaurant</i></span>'}
        <div class="fd"><b>${esc(p.food)}</b><small>${p.pre} → ${p.post}${p.walk ? ' · 식후 걸음' : ''} · ${new Date(p.time).getMonth() + 1}/${new Date(p.time).getDate()}</small></div>
        <span class="rise">${p.rise > 0 ? '+' : ''}${p.rise}</span></div>`;
    }).join('')}
      <p class="fine" style="margin:10px 0 0">2시간 뒤 60 넘게 오르면 많이 오른 거예요. 같은 음식도 양을 줄이거나, 채소부터 먹거나, 먹고 10분 걸으면 덜 올라요.</p></div>`;
  }

  const recent = list.filter(r => r.time > Date.now() - 14 * 864e5);
  if (recent.length >= 2) {
    h += `<h2 class="sub">하루 중 언제 높은지 <small>최근 2주</small></h2><div class="card glass"><div class="bpchart" id="gluChart"></div>
      <p class="fine" style="margin:8px 0 0">점 하나가 한 번 잰 혈당이에요. 가로는 하루 시간, 초록 띠가 ${dm ? '목표' : '정상'} 범위, 파란 점선이 저혈당 기준(70)이에요. 흰 선은 음식 점검(먹기 전 → 2시간 뒤)이에요.</p></div>`;
  }

  if (list.length) {
    const rows = [...list].reverse(), shown = showAll ? rows : rows.slice(0, 12);
    h += `<h2 class="sub">기록</h2>` + shown.map(r => {
      const j = judgeGlu(r.v, r.when, dm);
      return `<button class="bprow" data-glu-edit="${esc(r.id)}"><span class="dot d${j.lv}"></span>
        <span class="bt"><b>${r.v}<small> mg/dL · ${WN[r.when] || ''}</small></b><small>${when(r.time)}${r.food ? ` · ${esc(r.food)}` : ''}</small></span>
        <span class="bpi">${r.via === 'photo' ? '<i class="material-icons">photo_camera</i>' : r.via === 'voice' ? '<i class="material-icons">mic</i>' : ''}${r.tags?.length ? '<i class="material-icons">sell</i>' : ''}</span></button>`;
    }).join('');
    if (rows.length > 12 && !showAll) h += `<button class="btn ghost" data-glu-more><i class="material-icons">expand_more</i>${rows.length - 12}개 더 보기</button>`;
  }
  h += `<p class="fine">하트로그는 혈당계로 잰 값을 정리해 주는 참고용이에요. 진단과 약 조절은 의사와 상의하세요.</p>`;
  box.innerHTML = h;
  const ch = box.querySelector('#gluChart');
  if (ch) drawDayChart(ch, recent, dm);
  // 음식 점검 남은 시간을 1분마다 바꾼다
  mealTimer = setInterval(() => {
    const el = box.querySelector('.mc-left');
    if (!el || !box.isConnected) return;
    const left = Number(el.dataset.due) - Date.now();
    if (left <= 0) { unlockSound(); chime(); drawGlu(box); return; }
    el.firstChild.textContent = `${Math.floor(left / 3600e3)}:${pad(Math.floor(left / 60e3) % 60)}`;
  }, 30e3);

  box.onclick = e => {
    unlockSound();
    const redraw = () => drawGlu(box);
    const after = (r, isNew) => {
      redraw(); window.scrollTo({ top: 0, behavior: 'smooth' });
      if (r && isNew && r.v < 70) location.hash = 'glu-low';
    };
    if (e.target.closest('[data-glu-add]')) return openGluSheet(null, { onSaved: after });
    const ed = e.target.closest('[data-glu-edit]');
    if (ed) return openGluSheet(getGlu().find(r => r.id === ed.dataset.gluEdit), { onSaved: redraw });
    if (e.target.closest('[data-glu-more]')) { showAll = true; return redraw(); }
    if (e.target.closest('[data-meal-post]')) return openGluSheet(null, { preset: 'post2', meal: getKey(KMEAL), onSaved: after });
    if (e.target.closest('[data-meal-cancel]')) { setKey(KMEAL, null); return redraw(); }
    const sp = e.target.closest('[data-gsp]');
    if (!sp) return;
    const k = sp.dataset.gsp;
    if (k === 'meal') {
      if (getKey(KMEAL)) return box.querySelector('.mealcard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return openMealSheet(() => { redraw(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    }
    if (k === 'low') { location.hash = 'glu-low'; return; }
    if (k === 'risk') return openRiskSheet(redraw);
    if (k === 'foot') return openFootSheet(redraw);
  };
}
function gluGauge(v) {
  const lo = 40, hi = 300, pct = x => (((Math.min(hi, Math.max(lo, x)) - lo) / (hi - lo)) * 100).toFixed(1);
  const cuts = [[54, '#FF3B3B'], [70, '#5b9cff'], [100, '#34D27B'], [140, '#b9dc55'], [200, '#FFD23F'], [250, '#FF9A3C'], [300, '#FF6440']];
  let prev = 0;
  const stops = cuts.map(([u, c]) => { const p = pct(u); const s = `${c} ${prev}%, ${c} ${p}%`; prev = p; return s; });
  return `<div class="gbar"><span class="glab">혈당</span><div class="gtrack" style="background:linear-gradient(90deg,${stops.join(',')})"><i style="left:${pct(v)}%"></i></div></div>`;
}

// ── 홈 화면 한 줄 ──
export function gluHomeRow(el) {
  const meal = getKey(KMEAL), last = getGlu().pop();
  if (meal && Date.now() - meal.start < 6 * 3600e3) {
    const due = meal.start + 2 * 3600e3, now = Date.now() >= due;
    el.innerHTML = `<span class="ic"><i class="material-icons">restaurant</i></span><span class="mt"><b>${esc(meal.food)} 식후 혈당</b><small>${now ? '지금 잴 때예요' : `${hmOf(due)}에 재요`}</small></span><i class="material-icons go">chevron_right</i>`;
    el.classList.toggle('due', now);
    return;
  }
  el.classList.remove('due');
  if (!last) {
    el.innerHTML = `<span class="ic"><i class="material-icons">water_drop</i></span><span class="mt"><b>혈당 기록하기</b><small>사진을 찍거나 말로도 넣을 수 있어요</small></span><i class="material-icons go">chevron_right</i>`;
    return;
  }
  const j = judgeGlu(last.v, last.when);
  el.innerHTML = `<span class="ic"><i class="material-icons">water_drop</i></span>
    <span class="mt"><b>혈당 ${last.v}</b><small>${when(last.time)} · ${WN[last.when] || ''} · ${j.name}</small></span><span class="dot d${j.lv}"></span>`;
}

// ── 저혈당 도우미 (15-15 규칙) ──
let low = null, lowTick = null;
export function stopGluLow() { clearInterval(lowTick); lowTick = null; keepAwake(false); low = null; }
export function drawGluLow(box) {
  if (!low) low = { step: 'eat', round: 1 };
  clearInterval(lowTick);
  let h = `<div class="runhead"><span>저혈당 도우미 · ${low.round}번째</span><button class="mini" data-go="glu"><i class="material-icons">close</i><span>그만하기</span></button></div>`;
  if (low.step === 'eat') {
    h += `<h1>지금 바로 당 15g을 드세요</h1>
      <div class="card always" style="margin-bottom:14px"><h3><i class="material-icons">emergency</i> 정신이 흐리거나 삼키기 힘들면</h3><p style="margin:0">입에 아무것도 넣지 말고 바로 119에 전화하세요.</p>
        <a class="btn danger" href="tel:119" style="margin:12px 0 0"><i class="material-icons">call</i>119 전화하기</a></div>
      <p class="lead">아래 중 <b>하나</b>만 드세요.</p>
      <ul class="checks">
        <li><i class="material-icons">local_drink</i><span>오렌지 주스나 단 음료 <b>반 컵</b> (150~200ml) — 제로 음료는 안 돼요</span></li>
        <li><i class="material-icons">cookie</i><span>사탕 <b>3~4개</b> (씹어 드세요)</span></li>
        <li><i class="material-icons">emoji_food_beverage</i><span>설탕이나 꿀 <b>한 숟가락</b></span></li>
        <li><i class="material-icons">medication</i><span>포도당 사탕(약국) <b>3~4알</b></span></li>
      </ul>
      <p class="fine" style="margin:0 0 16px">초콜릿·빵처럼 기름진 음식은 혈당이 늦게 올라서 저혈당일 때는 좋지 않아요.</p>
      <button class="btn big primary" data-low-ate><i class="material-icons">check</i>먹었어요 · 15분 기다리기</button>`;
  } else if (low.step === 'wait') {
    h += `<h1>15분 동안 앉아서 쉬어요</h1><p class="lead">움직이거나 운전하지 마세요. 시간이 되면 소리로 알려 드려요.</p>
      <div class="breath"><div class="bcircle"></div><div class="btext"><b id="lowCd"></b><span>기다려요</span></div></div>
      <button class="btn ghost" data-low-skip style="margin-top:18px"><i class="material-icons">skip_next</i>지금 다시 재기</button>`;
  } else if (low.step === 'check') {
    h += `<h1>혈당을 다시 재 주세요</h1><div id="lowForm"></div><p class="warn" id="lowMsg" hidden></p>
      <button class="btn big primary" data-low-save style="margin-top:20px"><i class="material-icons">arrow_forward</i>다음</button>`;
  } else if (low.step === 'still') {
    h += `<div class="verdict v2"><i class="material-icons">south</i><h1>아직 낮아요 (${low.v})</h1><p>70보다 낮아요. 한 번 더 해요.</p></div>
      ${low.round >= 3 ? `<div class="card always"><h3><i class="material-icons">emergency</i> 3번 해도 올라가지 않아요</h3><p style="margin:0">지금 119에 전화하세요.</p><a class="btn danger" href="tel:119" style="margin:12px 0 0"><i class="material-icons">call</i>119 전화하기</a></div>` : ''}
      <button class="btn big primary" data-low-again><i class="material-icons">replay</i>당 15g 한 번 더 먹기</button>`;
  } else if (low.step === 'done') {
    h += `<div class="verdict v0"><i class="material-icons">check_circle</i><h1>올라왔어요 (${low.v})</h1><p>저혈당에서 벗어났어요.</p></div>
      <div class="card finding l1"><h3>이제 이렇게 하세요</h3><p>다음 식사까지 1시간 넘게 남았으면 빵 한 조각이나 우유 한 잔처럼 조금 든든한 간식을 드세요. 다시 떨어지는 것을 막아 줘요.</p>
        <p class="act">저혈당이 자주 오면 약 양을 바꿔야 할 수 있어요. 진료 때 꼭 이야기해 주세요.</p></div>
      <button class="btn big primary" data-go="glu"><i class="material-icons">check</i>끝내기</button>`;
  }
  box.innerHTML = h;
  window.scrollTo(0, 0);
  if (low.step === 'wait') {
    keepAwake(true);
    const upd = () => {
      const left = Math.max(0, Math.ceil((low.until - Date.now()) / 1000)), el = box.querySelector('#lowCd');
      if (!el) { clearInterval(lowTick); return; }
      el.textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`;
      if (left <= 0) { clearInterval(lowTick); chime(); low.step = 'check'; drawGluLow(box); }
    };
    upd(); lowTick = setInterval(upd, 250);
  }
  if (low.step === 'check') {
    keepAwake(false);
    low.form = numberForm(box.querySelector('#lowForm'), low.v || 70, { getWhen: () => 'any' });
  }
}
export function gluLowClick(e, box) {
  if (!low) return;
  unlockSound();
  if (e.target.closest('[data-low-ate]') || e.target.closest('[data-low-again]')) {
    if (e.target.closest('[data-low-again]')) low.round++;
    low.step = 'wait'; low.until = Date.now() + 15 * 60e3; drawGluLow(box); return;
  }
  if (e.target.closest('[data-low-skip]')) { low.step = 'check'; drawGluLow(box); return; }
  if (e.target.closest('[data-low-save]')) {
    const v = low.form.get();
    if (v.error) { const m = box.querySelector('#lowMsg'); m.textContent = v.error; m.hidden = false; return; }
    low.v = v.v;
    const list = getGlu();
    list.push({ id: String(Date.now()), time: Date.now(), v: v.v, when: 'any', tags: ['lowcheck'], via: 'hand', lowFix: true });
    saveGlu(list);
    low.step = v.v < 70 ? 'still' : 'done';
    drawGluLow(box);
  }
}

// ── 당뇨 위험 점검 (미국당뇨병학회 위험 점검표, 체질량지수는 아시아인 기준) ──
function openRiskSheet(onDone) {
  const p = getProfile() || {};
  const bmi0 = p.height && p.weight ? p.weight / (p.height / 100) ** 2 : null;
  const a = {
    age: p.age === 'senior' ? '60' : null, sex: null, gdm: 'no', family: null,
    htn: p.htn || null, active: p.exercise || null,
  };
  const Q = [
    ['age', '나이', [['39', '40세 미만'], ['40', '40대'], ['50', '50대'], ['60', '60세 이상']]],
    ['sex', '성별', [['m', '남자'], ['f', '여자']]],
    ['gdm', '임신했을 때 당뇨가 있었나요?', [['yes', '예'], ['no', '아니오 · 해당 없음']]],
    ['family', '부모·형제·자매 중에 당뇨가 있나요?', [['yes', '예'], ['no', '아니오']]],
    ['htn', '고혈압이 있거나 혈압약을 드세요?', [['yes', '예'], ['no', '아니오']]],
    ['active', '운동을 꾸준히 하세요? (일주일에 3번 넘게 숨찰 정도)', [['yes', '예'], ['no', '아니오']]],
  ];
  useSheet({
    icon: 'fact_check', title: '당뇨 위험 점검', use: '질문 7개 · 1분이면 돼요', save: '<i class="material-icons">insights</i>결과 보기',
    body: Q.map(([k, t, o]) => `<div class="q" data-key="${k}"><h3>${t}</h3>${oneOf(k, o, a[k], o.length > 3 ? 'two' : o.length === 3 ? 'three' : 'two')}</div>`).join('') +
      `<div class="q"><h3>키와 몸무게</h3>${bmi0 ? `<p class="hint">내 정보에 넣은 값을 써요 (체질량지수 ${bmi0.toFixed(1)}).</p>` : ''}
        <div class="bpbox"><label class="numbox"><input type="number" inputmode="decimal" id="rkH" min="100" max="220" value="${p.height ?? ''}" placeholder="키"><span>cm</span></label><span class="slash"></span>
        <label class="numbox"><input type="number" inputmode="decimal" id="rkW" min="25" max="250" value="${p.weight ?? ''}" placeholder="몸무게"><span>kg</span></label></div></div>
      <div class="q" id="rkOut"></div>`,
    onDraw: body => {
      body.onclick = e => {
        const o = e.target.closest('[data-one]');
        if (!o) return;
        a[o.dataset.one] = o.dataset.v;
        o.parentElement.querySelectorAll('.choice').forEach(x => { const on = x === o; x.setAttribute('aria-pressed', on); x.querySelector('.material-icons').textContent = on ? 'radio_button_checked' : 'radio_button_unchecked'; });
      };
    },
    onSave: ({ fail, body, close }) => {
      const miss = Q.find(([k]) => !a[k]);
      if (miss) { body.querySelector(`.q[data-key="${miss[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return fail('아직 고르지 않은 질문이 있어요.'); }
      const H = Number(body.querySelector('#rkH').value), Wt = Number(body.querySelector('#rkW').value);
      if (!(H >= 100 && H <= 220 && Wt >= 25 && Wt <= 250)) return fail('키와 몸무게를 넣어 주세요.');
      const bmi = Wt / (H / 100) ** 2;
      let sc = { 39: 0, 40: 1, 50: 2, 60: 3 }[a.age];
      sc += a.sex === 'm' ? 1 : 0;
      sc += a.gdm === 'yes' ? 1 : 0;
      sc += a.family === 'yes' ? 1 : 0;
      sc += a.htn === 'yes' ? 1 : 0;
      sc += a.active === 'no' ? 1 : 0;
      sc += bmi >= 32.5 ? 3 : bmi >= 27.5 ? 2 : bmi >= 23 ? 1 : 0;
      setKey(KRISK, { time: Date.now(), score: sc, bmi: +bmi.toFixed(1) });
      saveProfile({ ...(getProfile() || {}), height: H, weight: Wt });
      const high = sc >= 5;
      body.querySelector('#rkOut').innerHTML = `<div class="b7res ${high ? 'high' : 'ok'}"><span>당뇨 위험 점수 (10점 만점)</span><b>${sc}점</b><small>${high ? '위험이 높아요' : '위험이 낮아요'} · 체질량지수 ${bmi.toFixed(1)}</small></div>
        <p style="margin:12px 0 0">${high
          ? '<b>공복 혈당과 당화혈색소 검사</b>를 받아 보세요. 국가건강검진에도 공복 혈당 검사가 있어요. 살을 5%만 빼도 당뇨 위험이 크게 줄어요.'
          : '지금은 위험이 낮아요. 건강검진 때 공복 혈당을 꾸준히 확인하세요.'}</p>
        <p class="fine" style="margin:8px 0 0">미국당뇨병학회의 위험 점검표를 한국인 체형 기준으로 맞춘 참고용이에요.</p>`;
      body.querySelector('#rkOut').scrollIntoView({ behavior: 'smooth', block: 'center' });
      const btn = document.querySelector('#sheet .sheet-save');
      btn.innerHTML = '<i class="material-icons">check</i>닫기';
      btn.onclick = () => { close(); onDone?.(); };
    },
  });
}

// ── 발 감각 점검 (입스위치 터치 검사) ──
// 보호자가 엄지·가운데·새끼발가락 끝 위를 집게손가락으로 1~2초 살짝 대고, 느꼈는지 묻는다. 양발 6곳.
const SPOTS = [['L1', 118, 76], ['L3', 82, 76], ['L5', 56, 98], ['R1', 222, 76], ['R3', 258, 76], ['R5', 284, 98]];
function footSvg(st) {
  const foot = (cx, flip) => {
    const s = flip ? -1 : 1;
    const toes = [[22, 0, 15], [2, -4, 11], [-14, 0, 10], [-28, 8, 9], [-40, 22, 8]];
    return `<g transform="translate(${cx} 0) scale(${s} 1)">
      <path d="M-46 110 C-60 160 -52 230 -22 262 C-2 282 26 278 38 252 C52 220 46 160 40 110 C36 84 -36 80 -46 110 Z" class="sole"/>
      ${toes.map(([x, y, r]) => `<ellipse cx="${x}" cy="${y + 78}" rx="${r}" ry="${r * 1.25}" class="toe"/>`).join('')}</g>`;
  };
  return `<svg viewBox="0 0 340 290" class="feetsvg" role="group" aria-label="발 그림. 동그라미를 누르면 느꼈는지 표시돼요">
    ${foot(96, false)}${foot(244, true)}
    <text x="80" y="285" text-anchor="middle" class="ft-l">왼발</text><text x="260" y="285" text-anchor="middle" class="ft-l">오른발</text>
    ${SPOTS.map(([id, x, y]) => { const v = st[id]; return `<g class="fspot ${v || ''}" data-spot="${id}" role="button" tabindex="0" aria-label="${id[0] === 'L' ? '왼발' : '오른발'} ${id[1]}번째 발가락: ${v === 'yes' ? '느꼈어요' : v === 'no' ? '못 느꼈어요' : '아직'}">
      <circle cx="${x}" cy="${y}" r="22" class="hit"/><circle cx="${x}" cy="${y}" r="13" class="fdot"/>
      <text x="${x}" y="${y + 5}" text-anchor="middle" class="fmark">${v === 'yes' ? '✓' : v === 'no' ? '✕' : ''}</text></g>`; }).join('')}
  </svg>`;
}
const FOOT_LOOK = [['wound', '상처·물집·까진 곳'], ['color', '색이 검거나 빨갛게 변한 곳'], ['callus', '두꺼운 굳은살·갈라짐'], ['nail', '파고든 발톱·발톱 무좀'], ['swell', '한쪽만 붓거나 뜨거움']];
function openFootSheet(onDone) {
  const st = {}, look = [];
  const p = getProfile() || {};
  useSheet({
    icon: 'do_not_step', title: '발 감각 점검', use: '보호자가 해 주세요 · 1분', save: '<i class="material-icons">insights</i>결과 보기',
    body: `<div class="q"><ol class="steps" style="margin:0">
        <li>점검받는 사람은 <b>누워서 눈을 감아요</b>.</li>
        <li>보호자는 집게손가락 끝을 발가락 끝 위에 <b>1~2초 살짝</b> 올려요. 누르거나 톡톡 치지 않아요.</li>
        <li>느끼면 "네"라고 말해요. 그림의 동그라미를 한 번 누르면 <b>느꼈어요(✓)</b>, 두 번 누르면 <b>못 느꼈어요(✕)</b>예요.</li>
      </ol>${p.stroke === 'yes' || (p.weakSide && p.weakSide !== 'none') ? '<p class="notice"><i class="material-icons">info</i>뇌졸중으로 감각이 줄어든 쪽은 결과가 다르게 나올 수 있어요. 그쪽은 참고만 해 주세요.</p>' : ''}</div>
      <div class="q"><div class="feetbox">${footSvg(st)}</div></div>
      <div class="q"><h3>발을 살펴봐요</h3><p class="hint">보이는 것이 있으면 눌러 주세요. 발바닥은 핸드폰 셀카로 비춰 보면 쉬워요.</p>
        <div class="choices">${FOOT_LOOK.map(([v, l]) => `<button type="button" class="choice" data-look="${v}" aria-pressed="false"><i class="material-icons">check_box_outline_blank</i>${l}</button>`).join('')}</div></div>
      <div class="q" id="ftOut"></div>`,
    onDraw: body => {
      body.onclick = e => {
        const s = e.target.closest('[data-spot]');
        if (s) {
          const id = s.dataset.spot;
          st[id] = !st[id] ? 'yes' : st[id] === 'yes' ? 'no' : undefined;
          body.querySelector('.feetbox').innerHTML = footSvg(st);
          return;
        }
        const l = e.target.closest('[data-look]');
        if (l) {
          const v = l.dataset.look, i = look.indexOf(v);
          if (i >= 0) look.splice(i, 1); else look.push(v);
          const on = look.includes(v); l.setAttribute('aria-pressed', on); l.querySelector('.material-icons').textContent = on ? 'check_box' : 'check_box_outline_blank';
        }
      };
    },
    onSave: ({ fail, body, close }) => {
      const done = SPOTS.filter(([id]) => st[id]).length;
      if (done < 6) return fail(`발가락 6곳을 모두 점검해 주세요 (지금 ${done}곳).`);
      const no = SPOTS.filter(([id]) => st[id] === 'no').length;
      const hist = getKey(KFOOT, []) || [];
      hist.push({ time: Date.now(), spots: { ...st }, look: [...look], no });
      setKey(KFOOT, hist.slice(-50));
      const bad = no >= 2, lv = bad || look.includes('wound') || look.includes('color') ? 2 : no === 1 || look.length ? 1 : 0;
      body.querySelector('#ftOut').innerHTML = `<div class="card finding l${lv}" style="margin:0"><h3>${bad ? '발 감각이 줄었을 수 있어요' : no === 1 ? '한 곳을 못 느꼈어요' : '발 감각은 괜찮아요'}</h3>
        <p>${bad ? `6곳 중 ${no}곳을 못 느꼈어요. 2곳 이상 못 느끼면 당뇨로 발 신경이 약해졌을 수 있어요. 그러면 상처가 나도 모르고 지나가서 큰 병이 될 수 있어요.` : no === 1 ? '한 곳만 못 느낀 것은 크게 걱정하지 않아도 돼요. 다음 달에 다시 해 보세요.' : '6곳 모두 느꼈어요.'}</p>
        ${look.length ? `<p>살펴본 결과: ${look.map(v => FOOT_LOOK.find(x => x[0] === v)[1]).join(', ')}</p>` : ''}
        <p class="act">${lv === 2 ? '진료 때 발 검사(신경 검사)를 받아 보세요. 상처나 색 변화가 있으면 며칠 안에 진료를 받으세요.' : '매일 밤 발을 살펴보고, 맨발로 다니지 마세요. 한 달에 한 번 이 점검을 해 보세요.'}</p></div>`;
      body.querySelector('#ftOut').scrollIntoView({ behavior: 'smooth', block: 'center' });
      const btn = document.querySelector('#sheet .sheet-save');
      btn.innerHTML = '<i class="material-icons">check</i>닫기';
      btn.onclick = () => { close(); onDone?.(); };
    },
  });
}
