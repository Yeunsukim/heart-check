// 혈압: 기록하기(사진·말·버튼), 측정 도우미, 특별 점검(7일 집 혈압·양팔 비교·누웠다 일어서기), 그래프, 병원용 요약
// 판정 기준: 대한고혈압학회 진료지침(진료실 혈압), 집 혈압 평균은 135/85 기준
import { getBp, saveBp, getBp7, setBp7, getProfile, getMeds, getMedLog, dayKey, getVessel, addVessel } from './store.js?v=20261208p';
import { todaySlots, hmText } from './meds.js?v=20261208p';
import { openPhotoReader } from './bpread.js?v=20261208p';
import { canListen, listen } from './voice.js?v=20261208p';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');

// ── 판정 ──
export const CLS = {
  ok: { name: '정상', level: 0 },
  elev: { name: '주의 혈압', level: 1 },
  pre: { name: '고혈압 전단계', level: 1 },
  h1: { name: '고혈압 1기', level: 2 },
  h2: { name: '고혈압 2기', level: 2 },
  crisis: { name: '매우 높음', level: 3 },
  low: { name: '낮은 편', level: 1 },
};
export function bpClass(s, d) {
  if (s >= 180 || d >= 110) return 'crisis';
  if (s >= 160 || d >= 100) return 'h2';
  if (s >= 140 || d >= 90) return 'h1';
  if (s >= 130 || d >= 80) return 'pre';
  if (s < 90 || d < 60) return 'low';
  if (s >= 120) return 'elev';
  return 'ok';
}
const HOME_LIMIT = { sys: 135, dia: 85 };

const ARM = { left: '왼팔', right: '오른팔' };
const POS = { sit: '앉아서', lie: '누워서', stand: '서서' };
const PART = { am: '아침', pm: '저녁', day: '낮' };
const TAGS = [
  ['ihb', '혈압계에 불규칙 맥박 표시'], ['headache', '두통'], ['dizzy', '어지러움'], ['chest', '가슴 답답함'],
  ['caffeine', '30분 안에 커피·담배'], ['active', '운동·일 직후'], ['nosleep', '잠을 설쳤어요'], ['stress', '긴장·스트레스'],
];

// ── 작은 도우미 ──
// 새벽 4시 전에 잰 것은 전날 저녁으로 본다
const bpDay = t => dayKey(new Date(t - 4 * 3600e3));
const part = t => { const h = new Date(t).getHours(); return h >= 4 && h < 12 ? 'am' : (h >= 18 || h < 4) ? 'pm' : 'day'; };
function when(t) {
  const d = new Date(t), now = new Date(), y = new Date(now);
  y.setDate(now.getDate() - 1);
  const hm = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
  if (d.toDateString() === y.toDateString()) return `어제 ${hm}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
}
export const mdT = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
const md = day => { const [, m, d] = day.split('-').map(Number); return `${m}/${d}`; };
// 여러 번 잰 기록은 한 번씩 따로 펼친다
export const flat = recs => recs.flatMap(r => (r.readings?.length ? r.readings : [r]));
export function mean(list) {
  if (!list.length) return null;
  const avg = k => Math.round(list.reduce((s, x) => s + x[k], 0) / list.length);
  const ps = list.filter(x => x.pulse);
  return { sys: avg('sys'), dia: avg('dia'), pulse: ps.length ? Math.round(ps.reduce((s, x) => s + x.pulse, 0) / ps.length) : null, n: list.length };
}
// 평소 집에서 앉아서 잰 기록 (특별 점검의 누운·선 값과 병원 값은 뺀다)
export const homeSit = list => list.filter(r => r.place !== 'clinic' && (r.pos || 'sit') === 'sit' && r.kind !== 'orth');

// 그날 약을 다 먹었는지 (약이 없거나 아직 먹을 때가 안 됐으면 null)
function dayMedsOk(day) {
  const meds = getMeds();
  if (!meds.length) return null;
  const end = new Date(day + 'T23:59:59').getTime();
  const slots = todaySlots(new Date(day + 'T12:00'))
    .map(s => ({ ...s, meds: s.meds.filter(m => !(Number(m.id) > end)) }))
    .filter(s => s.meds.length);
  const now = new Date();
  const due = day === dayKey(now) ? slots.filter(s => s.time <= `${pad(now.getHours())}:${pad(now.getMinutes())}`) : slots;
  if (!due.length) return null;
  const log = getMedLog();
  return due.every(s => s.meds.every(m => log.some(l => l.medId === m.id && l.day === day && l.time === s.time)));
}

// ── 한 번 잰 혈압 설명 ──
function explain(r) {
  const prof = getProfile() || {};
  const c = bpClass(r.sys, r.dia), out = [];
  const htn = prof.htn === 'yes';
  const T = {
    crisis: { t: '혈압이 매우 높아요', p: '위 180 또는 아래 110을 넘었어요. 긴장하거나 방금 움직여서 잠깐 오른 것일 수도 있어요.', a: '5분 동안 편히 앉아 쉰 뒤 다시 재 주세요. 아래 증상이 하나라도 있으면 바로 119에 전화하세요.', crisis: true },
    h2: { t: '고혈압 2기 범위예요', p: '위 160 또는 아래 100 이상이에요.', a: htn ? '처방한 의사에게 이 기록을 보여 주세요. 며칠 계속 이렇게 높으면 약을 조절해야 할 수 있어요.' : '며칠 안에 내과에서 진료를 받아 보세요. 다시 재도 높으면 더 서둘러 주세요.' },
    h1: { t: '고혈압 1기 범위예요', p: '위 140~159 또는 아래 90~99예요.', a: '한 번 높게 나온 것만으로 고혈압이라고 하지 않아요. "7일 집 혈압 점검"으로 아침·저녁 평균을 확인해 보세요.' },
    pre: { t: '고혈압 전단계예요', p: '위 130~139 또는 아래 80~89예요.', a: '싱겁게 먹기, 매일 걷기, 술 줄이기가 도움이 돼요. 꾸준히 기록하면서 지켜봐요.' },
    elev: { t: '주의 혈압이에요', p: '위 120~129, 아래 80 미만이에요. 아직 고혈압은 아니에요.', a: '지금처럼 생활 습관을 챙기면서 가끔 재 보세요.' },
    ok: { t: '정상 혈압이에요', p: '위 120 미만, 아래 80 미만이에요.', a: '좋아요. 같은 시간대에 꾸준히 재면 변화를 알기 쉬워요.' },
    low: { t: '혈압이 낮은 편이에요', p: '위 90 또는 아래 60보다 낮아요. 어지럽지 않으면 대개 괜찮아요.', a: '어지러움, 눈앞이 캄캄함, 쓰러질 것 같은 느낌이 있으면 진료를 받으세요. 혈압약을 먹고 있다면 의사와 상의하세요.' },
  }[c];
  out.push({ lv: CLS[c].level, ...T });
  const sym = (r.tags || []).filter(t => ['headache', 'dizzy', 'chest'].includes(t));
  if (sym.length && r.sys >= 160) out.push({ lv: 3, t: '높은 혈압과 증상이 함께 있어요', p: `${sym.map(t => TAGS.find(x => x[0] === t)[1]).join(', ')}이(가) 혈압이 높을 때 같이 있어요.`, a: '오늘 진료를 받으세요. 증상이 심하거나 점점 나빠지면 바로 119에 전화하세요.', crisis: true });
  if (r.tags?.includes('ihb')) out.push({ lv: 1, t: '혈압계에 불규칙 맥박 표시가 떴어요', p: '혈압계가 맥박 간격이 고르지 않다고 알려 준 거예요. 심방세동 같은 부정맥일 때 자주 떠요.', a: '하트로그 맥박·박자 검사로 박자를 한 번 확인해 보세요.', go: 'pulse-intro' });
  if (r.pulse > 100) out.push({ lv: 1, t: '맥박이 빨라요', p: `쉬고 있을 때 분당 ${r.pulse}회예요.`, a: '5분 쉬고 다시 재 보세요. 계속 100이 넘으면 맥박·박자 검사를 해 보세요.', go: 'pulse-intro' });
  if (r.pulse && r.pulse < 50) out.push({ lv: 1, t: '맥박이 느려요', p: `분당 ${r.pulse}회예요. 맥박을 느리게 하는 약을 먹거나 운동을 꾸준히 하면 그럴 수 있어요.`, a: '어지럽거나 기운이 없으면 진료 때 이야기해 주세요.' });
  if (r.sys - r.dia >= 60 && prof.age === 'senior') out.push({ lv: 1, t: '위아래 숫자 차이(맥압)가 커요', p: `위와 아래 차이가 ${r.sys - r.dia}이에요. 나이가 들며 혈관이 딱딱해지면 커지는 값이에요.`, a: '급한 것은 아니에요. 진료 때 이 값도 같이 이야기해 보세요.' });
  if (r.readings?.length >= 2) {
    const dif = Math.abs(r.readings[0].sys - r.readings[1].sys);
    if (dif > 10) out.push({ lv: 1, t: '두 번 잰 값 차이가 커요', p: `첫 번째와 두 번째의 위 숫자가 ${dif}만큼 달라요. 아직 몸이 덜 쉬었거나 띠가 헐거우면 그래요.`, a: '1분 쉬고 한 번 더 재서 평균을 보세요.' });
  }
  return out;
}
const CRISIS_SYM = '가슴 통증·조이는 느낌, 심한 두통, 숨이 참, 눈이 갑자기 흐려짐, 말이 어눌함, 한쪽 팔다리 힘 빠짐, 정신이 흐려짐';
function findingCards(fs) {
  return fs.map(f => `<div class="card finding l${f.lv}"><h3>${f.t}</h3><p>${f.p}</p><p class="act">${f.a}</p>
    ${f.crisis ? `<p class="fine" style="margin:10px 0 12px">${CRISIS_SYM}</p><a class="btn big danger" href="tel:119"><i class="material-icons">call</i>119 전화하기</a>
      <button class="btn" data-bp-run="guide"><i class="material-icons">self_improvement</i>5분 쉬고 다시 재기</button>` : ''}
    ${f.go ? `<button class="btn" data-go="${f.go}" style="margin-top:12px"><i class="material-icons">favorite</i>맥박·박자 검사 하기</button>` : ''}</div>`).join('');
}

// 위·아래 숫자가 어디쯤인지 보여 주는 색 막대
function gbar(v, lo, hi, cuts, label) {
  const pct = x => (((Math.min(hi, Math.max(lo, x)) - lo) / (hi - lo)) * 100).toFixed(1);
  let prev = 0;
  const stops = cuts.map(([upto, col]) => { const p = pct(upto); const s = `${col} ${prev}%, ${col} ${p}%`; prev = p; return s; });
  return `<div class="gbar"><span class="glab">${label}</span><div class="gtrack" style="background:linear-gradient(90deg,${stops.join(',')})"><i style="left:${pct(v)}%"></i></div></div>`;
}
const SYS_CUTS = [[90, '#5b9cff'], [120, '#34D27B'], [130, '#b9dc55'], [140, '#FFD23F'], [160, '#FF9A3C'], [180, '#FF6440'], [210, '#FF3B3B']];
const DIA_CUTS = [[60, '#5b9cff'], [80, '#34D27B'], [90, '#FFD23F'], [100, '#FF9A3C'], [110, '#FF6440'], [130, '#FF3B3B']];

// ── 숫자 넣는 칸 (+ − 버튼, 사진으로 읽기, 말로 넣기) ──
const FIELDS = [['sys', '위', '수축기 · 큰 숫자', 60, 260], ['dia', '아래', '이완기', 30, 160], ['pulse', '맥박', '회/분', 30, 220]];
function readingForm(el, init, { onVia } = {}) {
  el.innerHTML = `<div class="bpform">${FIELDS.map(([k, n, s, min, max]) => `
    <div class="stp-row" data-k="${k}">
      <div class="stp-lab"><b>${n}</b><small>${s}</small></div>
      <div class="stp-ctl">
        <button type="button" class="stp" data-d="-1" aria-label="${n} 줄이기"><i class="material-icons">remove</i></button>
        <input class="stp-num" type="number" inputmode="numeric" min="${min}" max="${max}" value="${init[k] ?? ''}" aria-label="${n}">
        <button type="button" class="stp" data-d="1" aria-label="${n} 늘리기"><i class="material-icons">add</i></button>
      </div></div>`).join('')}
    <div class="bpprev" aria-live="polite"></div>
    <div class="bpquick ${canListen() ? 'two' : ''}">
      <button type="button" class="btn" data-photo><i class="material-icons">photo_camera</i>사진으로 읽기</button>
      ${canListen() ? '<button type="button" class="btn" data-voice><i class="material-icons">mic</i>말로 넣기</button>' : ''}
    </div>
    <p class="bpmsg" hidden></p></div>`;
  const inp = k => el.querySelector(`.stp-row[data-k="${k}"] input`);
  const msg = (t, warn) => { const p = el.querySelector('.bpmsg'); p.hidden = !t; p.textContent = t || ''; p.classList.toggle('warn', !!warn); };
  const prev = () => {
    const s = Number(inp('sys').value), d = Number(inp('dia').value), box = el.querySelector('.bpprev');
    if (s >= 60 && d >= 30 && s > d) {
      const c = bpClass(s, d);
      box.innerHTML = `<span class="chip"><span class="dot d${CLS[c].level}"></span>${CLS[c].name}</span>`;
    } else box.innerHTML = '';
  };
  const set = (k, n, flash) => {
    const i = inp(k); i.value = n;
    if (flash) { i.classList.remove('flash'); void i.offsetWidth; i.classList.add('flash'); }
    prev();
  };
  // 한 번 누르면 1씩, 누르고 있으면 빠르게 바뀐다
  let rep = null;
  const stopRep = () => { clearTimeout(rep); clearInterval(rep); rep = null; };
  el.querySelectorAll('.stp').forEach(b => {
    const k = b.closest('.stp-row').dataset.k, dlt = Number(b.dataset.d);
    const [, , , min, max] = FIELDS.find(f => f[0] === k);
    const bump = () => {
      const cur = Number(inp(k).value) || init[k] || (k === 'sys' ? 120 : k === 'dia' ? 80 : 70);
      set(k, Math.min(max, Math.max(min, cur + dlt)));
    };
    b.addEventListener('pointerdown', e => { e.preventDefault(); bump(); stopRep(); rep = setTimeout(() => { rep = setInterval(bump, 70); }, 420); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, stopRep));
    b.addEventListener('click', e => { if (e.detail === 0) bump(); });
    b.addEventListener('contextmenu', e => e.preventDefault());
  });
  el.querySelectorAll('.stp-num').forEach(i => i.addEventListener('input', prev));
  el.querySelector('[data-photo]').addEventListener('click', () => {
    openPhotoReader(r => {
      let n = 0;
      for (const k of ['sys', 'dia', 'pulse']) if (r[k] != null) { set(k, r[k], true); n++; }
      if (n) { onVia?.('photo'); msg('사진에서 읽은 숫자를 넣었어요. 혈압계 화면과 같은지 꼭 확인해 주세요.'); }
    });
  });
  let lis = null;
  el.querySelector('[data-voice]')?.addEventListener('click', e => {
    const btn = e.currentTarget;
    if (lis) { lis.stop(); return; }
    btn.classList.add('listening');
    btn.innerHTML = '<i class="material-icons">graphic_eq</i>듣고 있어요';
    msg('"백삼십에 팔십오, 맥박 칠십이"처럼 말해 주세요.');
    const reset = () => { lis = null; btn.classList.remove('listening'); btn.innerHTML = '<i class="material-icons">mic</i>말로 넣기'; };
    lis = listen({
      onHear: t => msg(`들은 말: "${t}"`),
      onDone: (t, r) => {
        reset();
        const got = ['sys', 'dia', 'pulse'].filter(k => r[k] != null);
        got.forEach(k => set(k, r[k], true));
        if (got.length) { onVia?.('voice'); msg(`"${t}" → 넣었어요. 숫자가 맞는지 확인해 주세요.`); }
        else msg(`"${t}"에서 숫자를 찾지 못했어요. 다시 말해 주세요.`, true);
      },
      onError: why => {
        reset();
        msg(why === 'denied' ? '마이크나 음성 인식이 막혀 있어요. 핸드폰 설정에서 허용해 주세요.'
          : why === 'silent' ? '소리를 듣지 못했어요. 버튼을 누르고 바로 말해 주세요.'
          : '지금은 말로 넣기를 쓸 수 없어요. 숫자를 직접 넣어 주세요.', true);
      },
    });
  });
  prev();
  return {
    get() {
      const o = {};
      for (const [k, n, , min, max] of FIELDS) {
        const x = Number(inp(k).value);
        if (!inp(k).value || !Number.isFinite(x) || x < min || x > max) return { error: `${n} 숫자를 확인해 주세요 (${min}~${max}).` };
        o[k] = Math.round(x);
      }
      if (o.sys <= o.dia) return { error: '위 숫자가 아래 숫자보다 커야 해요.' };
      return o;
    },
  };
}

// 처음 칸에 넣어 둘 숫자: 지난번 값 → 내 정보의 평소 혈압 → 120/80
function startValues() {
  const last = homeSit(getBp()).pop(), p = getProfile() || {};
  return { sys: last?.sys ?? p.bp?.sys ?? 120, dia: last?.dia ?? p.bp?.dia ?? 80, pulse: last?.pulse ?? 72 };
}

// ── 아래에서 올라오는 창 (약·내 정보와 같은 창을 쓴다) ──
const SAVE_HTML = '<i class="material-icons">check</i>저장하기';
export function useSheet({ icon, title, use, body, save, onSave, onDraw }) {
  const sheet = document.getElementById('sheet');
  const bodyEl = sheet.querySelector('.sheet-body'), msg = sheet.querySelector('.sheet-msg'), btn = sheet.querySelector('.sheet-save');
  sheet.querySelector('.sheet-title').innerHTML = `<i class="material-icons">${icon}</i>${title}`;
  sheet.querySelector('.sheet-use').textContent = use || '';
  sheet.querySelector('.sheet-notice').hidden = true;
  msg.hidden = true;
  bodyEl.innerHTML = body;
  bodyEl.onclick = null;
  btn.innerHTML = save || SAVE_HTML;
  const close = () => {
    sheet.classList.remove('open');
    setTimeout(() => { sheet.hidden = true; btn.innerHTML = SAVE_HTML; }, 250);
  };
  const fail = t => { msg.textContent = t; msg.hidden = false; };
  btn.onclick = () => { msg.hidden = true; onSave({ close, fail, body: bodyEl }); };
  sheet.querySelector('.sheet-close').onclick = close;
  sheet.querySelector('.sheet-back').onclick = close;
  onDraw?.(bodyEl, { close, fail });
  sheet.hidden = false;
  requestAnimationFrame(() => sheet.classList.add('open'));
  bodyEl.scrollTop = 0;
}
export const oneOf = (key, opts, cur, cls = '') => `<div class="choices ${cls}">${opts.map(([v, l]) =>
  `<button type="button" class="choice" data-one="${key}" data-v="${v}" aria-pressed="${cur === v}"><i class="material-icons">${cur === v ? 'radio_button_checked' : 'radio_button_unchecked'}</i>${l}</button>`).join('')}</div>`;
export const toInput = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

// 혈압 기록하기·고치기 창
export function openBpSheet(rec, onSaved) {
  const prof = getProfile() || {};
  const last = getBp().filter(r => r.kind !== 'orth').pop();
  const d = rec ? JSON.parse(JSON.stringify(rec)) : {
    id: String(Date.now()), time: Date.now(), ...startValues(), arm: last?.arm || prof.bpArm || 'left',
    pos: 'sit', place: 'home', tags: [], via: 'hand', kind: 'one',
  };
  d.tags = d.tags || [];
  let form = null, sure = false;
  useSheet({
    icon: 'bloodtype', title: rec ? '혈압 기록 고치기' : '혈압 기록하기', use: '혈압계에 나온 숫자를 넣어 주세요',
    body: `
      <div class="q"><h3>혈압계 숫자</h3><p class="hint">+ − 를 누르면 1씩, 누르고 있으면 빨리 바뀌어요. 숫자를 눌러 직접 써도 돼요.</p><div id="bpForm"></div></div>
      <div class="q"><h3>어느 팔로 쟀나요?</h3>${oneOf('arm', [['left', '왼팔'], ['right', '오른팔']], d.arm, 'two')}</div>
      <div class="q"><h3>자세</h3>${oneOf('pos', [['sit', '앉아서'], ['lie', '누워서'], ['stand', '서서']], d.pos || 'sit', 'three')}</div>
      <div class="q"><h3>어디서 쟀나요?</h3><p class="hint">병원·약국에서 잰 값도 넣어 두면, 집과 병원 혈압이 다른지 알려 드려요.</p>${oneOf('place', [['home', '집'], ['clinic', '병원·약국']], d.place || 'home', 'two')}</div>
      <div class="q"><h3>같이 있었던 일</h3><p class="hint">있으면 눌러 주세요. 없으면 그냥 두세요.</p>
        <div class="choices two">${TAGS.map(([v, l]) => { const on = d.tags.includes(v); return `<button type="button" class="choice" data-tag="${v}" aria-pressed="${on}"><i class="material-icons">${on ? 'check_box' : 'check_box_outline_blank'}</i>${l}</button>`; }).join('')}</div></div>
      <div class="q"><h3>잰 시각</h3><label class="numbox"><input type="datetime-local" id="bpTime" value="${toInput(d.time)}"></label></div>
      ${rec ? '<div class="q"><button type="button" class="btn ghost" id="bpDel"><i class="material-icons">delete</i>이 기록 지우기</button></div>' : ''}`,
    onDraw: (body, { close }) => {
      form = readingForm(body.querySelector('#bpForm'), d, { onVia: v => { d.via = v; } });
      body.onclick = e => {
        const o = e.target.closest('[data-one]');
        if (o) {
          d[o.dataset.one] = o.dataset.v;
          o.parentElement.querySelectorAll('.choice').forEach(x => {
            const on = x === o; x.setAttribute('aria-pressed', on);
            x.querySelector('.material-icons').textContent = on ? 'radio_button_checked' : 'radio_button_unchecked';
          });
          return;
        }
        const t = e.target.closest('[data-tag]');
        if (t) {
          const v = t.dataset.tag;
          d.tags = d.tags.includes(v) ? d.tags.filter(x => x !== v) : [...d.tags, v];
          const on = d.tags.includes(v);
          t.setAttribute('aria-pressed', on);
          t.querySelector('.material-icons').textContent = on ? 'check_box' : 'check_box_outline_blank';
          return;
        }
        const del = e.target.closest('#bpDel');
        if (del) {
          if (!sure) { sure = true; del.classList.replace('ghost', 'danger'); del.innerHTML = '<i class="material-icons">delete</i>한 번 더 누르면 지워져요'; return; }
          saveBp(getBp().filter(r => r.id !== d.id));
          close(); onSaved?.(null);
        }
      };
    },
    onSave: ({ close, fail, body }) => {
      const v = form.get();
      if (v.error) return fail(v.error);
      if (rec && (v.sys !== rec.sys || v.dia !== rec.dia || v.pulse !== rec.pulse)) delete d.readings;
      Object.assign(d, v);
      const t = new Date(body.querySelector('#bpTime').value).getTime();
      if (Number.isFinite(t)) d.time = Math.min(t, Date.now() + 60e3);
      const list = getBp(), i = list.findIndex(r => r.id === d.id);
      if (i >= 0) list[i] = d; else list.push(d);
      saveBp(list);
      close(); onSaved?.(d);
    },
  });
}

// ── 7일 집 혈압 점검 ──
function bp7Days(st) {
  const s = new Date(st.start + 'T12:00');
  return [...Array(7)].map((_, i) => { const d = new Date(s); d.setDate(s.getDate() + i); return dayKey(d); });
}
function bp7Html(list) {
  const st = getBp7();
  if (!st) return '';
  const days = bp7Days(st), today = bpDay(Date.now());
  const home = homeSit(list).filter(r => days.includes(bpDay(r.time)) && part(r.time) !== 'day');
  const cell = (day, p) => flat(home.filter(r => bpDay(r.time) === day && part(r.time) === p)).length;
  const idx = days.indexOf(today), over = today > days[6];
  const sessions = days.reduce((s, d) => s + (cell(d, 'am') > 0) + (cell(d, 'pm') > 0), 0);
  const dot = n => `<i class="b7 ${n >= 2 ? 'full' : n ? 'half' : ''}"></i>`;
  let h = `<div class="card glass bp7" id="bp7">
    <div class="b7head"><h3><i class="material-icons">calendar_month</i>7일 집 혈압 점검</h3><button class="mini" data-bp7-stop>${over ? '닫기' : '그만하기'}</button></div>
    <div class="b7grid"><span></span>${days.map((d, i) => `<span class="b7d ${d === today ? 'today' : ''}">${i + 1}일<small>${md(d)}</small></span>`).join('')}
      <span class="b7p">아침</span>${days.map(d => dot(cell(d, 'am'))).join('')}
      <span class="b7p">저녁</span>${days.map(d => dot(cell(d, 'pm'))).join('')}</div>`;
  if (!over && sessions < 14) {
    const amN = idx >= 0 ? cell(today, 'am') : 0, pmN = idx >= 0 ? cell(today, 'pm') : 0;
    h += `<p class="b7now">오늘은 <b>${idx + 1}일째</b>예요. ${amN >= 2 ? '아침 ✔' : `아침 ${amN}/2번`} · ${pmN >= 2 ? '저녁 ✔' : `저녁 ${pmN}/2번`}</p>
      <p class="fine" style="margin:4px 0 0">아침은 일어나 1시간 안(화장실 다녀온 뒤, 약·아침밥 전), 저녁은 잠자기 전에 재요. "측정 도우미"로 재면 저절로 2번 재서 평균을 내요.</p>`;
  } else {
    const all = mean(flat(home));
    if (!all || sessions < 6) {
      h += `<p class="b7now">기록이 적어서(아침·저녁 ${sessions}번) 판정하기 어려워요. 다시 시작해 보세요.</p>`;
    } else {
      const high = all.sys >= HOME_LIMIT.sys || all.dia >= HOME_LIMIT.dia;
      h += `<div class="b7res ${high ? 'high' : 'ok'}"><span>7일 집 혈압 평균</span><b>${all.sys}/${all.dia}</b><small>${all.n}번 잰 평균</small></div>
        <p class="b7now">${high
          ? '집 혈압 기준(135/85)보다 높아요. <b>고혈압일 가능성이 커요.</b> 이 결과를 가지고 내과 진료를 받아 보세요.'
          : '집 혈압 기준(135/85) 안이에요. <b>지금은 고혈압이 아니에요.</b> 가끔 다시 점검해 보세요.'}</p>`;
      const am = mean(flat(home.filter(r => part(r.time) === 'am'))), pm = mean(flat(home.filter(r => part(r.time) === 'pm')));
      if (am && pm) h += `<p class="fine" style="margin:6px 0 0">아침 평균 ${am.sys}/${am.dia} · 저녁 평균 ${pm.sys}/${pm.dia}</p>`;
    }
  }
  return h + '</div>';
}
function openBp7Sheet(onStart) {
  useSheet({
    icon: 'calendar_month', title: '7일 집 혈압 점검', use: '병원에서 고혈압을 진단할 때 쓰는 방법이에요',
    save: '<i class="material-icons">play_arrow</i>오늘부터 시작하기',
    body: `<div class="q"><p style="margin:0 0 12px">병원에서 한 번 잰 혈압은 긴장해서 높게 나오기도 하고, 반대로 집에서만 높은 사람도 있어요. 그래서 <b>집에서 7일 동안 잰 평균</b>으로 진짜 고혈압인지 판단해요.</p>
      <ul class="checks">
        <li><i class="material-icons">wb_twilight</i><span><b>아침</b>: 일어나 1시간 안, 화장실 다녀온 뒤, 약·아침밥 먹기 전</span></li>
        <li><i class="material-icons">bedtime</i><span><b>저녁</b>: 잠자기 전</span></li>
        <li><i class="material-icons">looks_two</i><span>한 번에 <b>2번</b> 재요. "측정 도우미"로 재면 저절로 2번 재서 평균을 내요</span></li>
        <li><i class="material-icons">insights</i><span>7일이 지나면 평균이 <b>135/85</b>를 넘는지 알려 드려요</span></li>
      </ul></div>`,
    onSave: ({ close }) => { setBp7({ start: bpDay(Date.now()) }); close(); onStart?.(); },
  });
}

// ── 양팔 비교, 누웠다 일어서기 결과 ──
function armsResult(recs) {
  const L = recs.find(r => r.arm === 'left'), R = recs.find(r => r.arm === 'right');
  if (!L || !R) return null;
  const ds = Math.abs(L.sys - R.sys), dd = Math.abs(L.dia - R.dia);
  const hi = L.sys >= R.sys ? 'left' : 'right';
  const lv = ds >= 15 ? 2 : ds >= 10 ? 1 : 0;
  return {
    lv, ds, dd, hi, L, R, time: R.time,
    t: lv === 2 ? '양팔 혈압 차이가 커요' : lv === 1 ? '양팔 혈압이 조금 달라요' : '양팔 혈압이 비슷해요',
    p: `왼팔 ${L.sys}/${L.dia}, 오른팔 ${R.sys}/${R.dia} — 위 숫자 차이 ${ds}.` + (lv === 2 ? ' 차이가 15 이상이면 팔로 가는 큰 혈관이 좁아졌을 수 있어서, 심장·혈관 검사가 필요할 수 있어요.' : lv === 1 ? ' 차례로 재면 이 정도는 달라질 수 있어요.' : ' 차이가 10보다 작으면 괜찮아요.'),
    a: (lv === 2 ? '한 번 더 점검해 보고, 그래도 차이가 크면 진료 때 이 결과를 보여 주세요. ' : lv === 1 ? '다른 날 한 번 더 점검해 보세요. ' : '') + `앞으로는 높게 나온 ${ARM[hi]}로 재는 게 좋아요.`,
    note: '한쪽 팔에 마비가 있으면 그쪽 혈압이 다르게 나올 수 있어요. 이럴 때는 의사와 어느 팔로 잴지 정해 두세요.',
  };
}
function orthResult(recs) {
  const lie = recs.find(r => r.step === 'lie'), s1 = recs.find(r => r.step === 's1'), s3 = recs.find(r => r.step === 's3');
  if (!lie || (!s1 && !s3)) return null;
  const st = [s1, s3].filter(Boolean);
  const dropS = Math.max(...st.map(s => lie.sys - s.sys)), dropD = Math.max(...st.map(s => lie.dia - s.dia));
  const rise = lie.pulse ? Math.max(...st.map(s => (s.pulse || 0) - lie.pulse)) : 0;
  const dizzy = recs.some(r => r.dizzy === 'yes');
  const ortho = dropS >= 20 || dropD >= 10;
  const lv = ortho ? 2 : (dizzy || rise >= 30) ? 1 : 0;
  let t, p, a;
  if (ortho) {
    t = '일어설 때 혈압이 많이 떨어져요';
    p = `누웠을 때보다 선 뒤에 위 숫자가 최대 ${Math.max(0, dropS)}, 아래 숫자가 최대 ${Math.max(0, dropD)} 떨어졌어요. "기립성 저혈압"일 때 보이는 모양이에요. 넘어지거나 쓰러질 위험이 커져요.`;
    a = '일어날 때는 앉았다가 천천히 일어서고, 물을 충분히 드세요. 혈압약을 먹고 있다면 약 조절이 필요할 수 있으니 진료 때 이 결과를 보여 주세요.';
  } else if (rise >= 30) {
    t = '혈압은 괜찮은데 맥박이 많이 올라가요';
    p = `일어선 뒤 맥박이 ${rise}회 늘었어요. 물이 부족하거나 오래 누워 있었을 때 그럴 수 있어요.`;
    a = '자주 어지럽다면 진료 때 이야기해 주세요.';
  } else if (dizzy) {
    t = '혈압은 크게 안 떨어졌지만 어지러웠어요';
    p = '혈압 변화는 기준(위 20, 아래 10)보다 작았어요. 어지러움은 다른 이유일 수 있어요.';
    a = '어지러움이 자주 있으면 진료 때 이야기해 주세요.';
  } else {
    t = '일어설 때 혈압이 잘 유지돼요';
    p = '누웠다 일어서도 혈압이 크게 떨어지지 않았어요.';
    a = '좋아요. 일어날 때 어지러운 날이 생기면 다시 점검해 보세요.';
  }
  return { lv, t, p, a, lie, s1, s3, time: (s3 || s1).time, dropS, dropD, rise, dizzy };
}
// 발목-팔 혈압 비율: 발목 위 숫자 ÷ 팔 위 숫자 (미국심장학회 기준)
//   0.90 이하 다리 혈관이 좁아짐(말초동맥질환) 의심, 0.91~0.99 경계, 1.00~1.40 정상, 1.40 초과 혈관이 딱딱해 제대로 못 잼
export function abiClass(v) {
  if (v == null) return null;
  if (v > 1.4) return { lv: 2, name: '혈관이 딱딱함', hi: true };
  if (v >= 1.0) return { lv: 0, name: '정상' };
  if (v >= 0.91) return { lv: 1, name: '경계' };
  return { lv: 2, name: v < 0.5 ? '많이 좁아짐 의심' : '좁아짐 의심' };
}
export function abiResult(r) {
  const legs = [['오른쪽', r.abiR], ['왼쪽', r.abiL]].filter(([, v]) => v != null).map(([n, v]) => ({ n, v, c: abiClass(v) }));
  if (!legs.length) return null;
  const low = legs.filter(l => !l.c.hi).sort((a, b) => a.v - b.v)[0], high = legs.find(l => l.c.hi);
  const worst = low && low.c.lv >= (high ? 2 : 0) ? low : high || low;
  const lv = Math.max(...legs.map(l => l.c.lv));
  let t, p, a;
  if (low && low.c.lv === 2) {
    t = '다리 혈관이 좁아졌을 수 있어요';
    p = `${low.n} 발목 혈압이 팔의 ${Math.round(low.v * 100)}%예요. 0.90보다 낮으면 다리로 가는 혈관이 좁아졌을 때(말초동맥질환) 보이는 값이에요. 다리 혈관이 좁으면 심장·뇌 혈관도 좁아져 있을 때가 많아요.`;
    a = '진료 때 이 결과를 보여 주고 병원 "발목-팔 혈압 지수(ABI) 검사"를 받아 보세요. 걸을 때 종아리가 아프다가 쉬면 나아지거나, 발에 잘 낫지 않는 상처가 있으면 꼭 말씀하세요.';
  } else if (high) {
    t = '발목 혈관이 딱딱해서 제대로 재지 못했을 수 있어요';
    p = `${high.n} 발목 값이 팔의 ${Math.round(high.v * 100)}%예요. 1.40보다 높으면 혈관 벽이 굳어서 띠로 눌러도 잘 안 눌리는 경우예요. 당뇨나 콩팥병이 오래되면 흔해요.`;
    a = '이 값만으로는 혈관이 좁은지 알 수 없어요. 진료 때 보여 주고, 필요하면 병원에서 발가락 혈압 검사를 받아 보세요.';
  } else if (lv === 1) {
    t = '경계 값이에요';
    p = `${low.n} 발목 혈압이 팔의 ${Math.round(low.v * 100)}%예요. 0.91~0.99는 정상과 좁아짐 사이의 경계예요.`;
    a = '다른 날 한 번 더 재 보세요. 혈압·혈당·콜레스테롤 관리와 금연, 걷기 운동이 다리 혈관을 지켜 줘요.';
  } else {
    t = '다리 혈관 흐름이 괜찮아요';
    p = `발목 혈압이 팔과 비슷하거나 조금 높아요 (${legs.map(l => `${l.n} ${l.v.toFixed(2)}`).join(', ')}). 1.00~1.40이 정상이에요.`;
    a = '좋아요. 1년에 한 번쯤 다시 재 보세요. 걸을 때 다리가 아파지면 그때 다시 재요.';
  }
  return { lv, t, p, a, legs, worst, time: r.time };
}
const groupsOf = (list, kind) => {
  const m = new Map();
  list.filter(r => r.kind === kind && r.group).forEach(r => { if (!m.has(r.group)) m.set(r.group, []); m.get(r.group).push(r); });
  return [...m.values()];
};
export const lastArms = list => groupsOf(list, 'arms').map(armsResult).filter(Boolean).pop();
const lastOrth = list => groupsOf(list, 'orth').map(orthResult).filter(Boolean).pop();
function orthTable(o) {
  const row = (n, r, base) => r ? `<tr><th>${n}</th><td><b>${r.sys}/${r.dia}</b>${base && base !== r ? `<small class="${base.sys - r.sys >= 20 ? 'bad' : ''}">${r.sys - base.sys > 0 ? '+' : ''}${r.sys - base.sys}</small>` : ''}</td><td>${r.pulse ?? '-'}</td></tr>` : '';
  return `<table class="bptab"><tr><th></th><td>혈압</td><td>맥박</td></tr>${row('누워서', o.lie)}${row('서서 1분', o.s1, o.lie)}${row('서서 3분', o.s3, o.lie)}</table>`;
}

// ── 측정 도우미 (5분 쉬기 → 재기 → 1분 쉬기 → 다시 재기) ──
let run = null, tick = null, wake = null, actx = null;
const PREP = [
  '화장실은 미리 다녀와요',
  '30분 안에는 커피·담배·운동을 하지 않아요',
  '등을 기대고 앉아 두 발을 바닥에 붙여요',
  '맨팔에 띠를 감고, 팔은 탁자에 올려 심장 높이에 둬요',
  '재는 동안에는 말하지 않아요',
];
const RUN_NAME = { guide: '측정 도우미', arms: '양팔 비교', orth: '누웠다 일어서기', abi: '발목-팔 혈압 비율' };
function stepsFor(kind) {
  if (kind === 'abi') return [
    { t: 'check', title: '발목-팔 혈압 비율을 준비해요', img: 'img/abi.svg?v=20261208p', items: ['침대나 바닥에 반듯이 누워서 해요', '바지는 무릎 아래까지 걷고, 양말은 벗어요', '띠는 팔에 쓰던 혈압계 띠 하나로 해요. 팔 → 오른 발목 → 왼 발목 차례로 옮겨 감아요', '발목에 감기 힘들면 가족에게 도와 달라고 하세요'], note: '발목 띠는 복숭아뼈 바로 위(2~3cm)에, 호스가 발등 쪽으로 오게 감아요. 띠가 발목 굵기에 너무 크거나 작으면 값이 틀려요.' },
    { t: 'rest', secs: 300, title: '누워서 5분 쉬어요', sub: '팔과 다리가 심장과 같은 높이에 있어야 해요' },
    { t: 'read', key: 'arm', title: '누운 채로 팔에서 재 주세요', sub: '평소 재는 팔(힘이 있는 쪽)에 감아요' },
    { t: 'wait', secs: 60, title: '띠를 오른쪽 발목에 감아요', sub: '복숭아뼈 위 2~3cm, 호스는 발등 쪽' },
    { t: 'read', key: 'ankR', title: '오른쪽 발목에서 재 주세요', skip: '오른쪽은 못 재요' },
    { t: 'wait', secs: 60, title: '띠를 왼쪽 발목으로 옮겨요', sub: '같은 자리(복숭아뼈 위)에 감아요' },
    { t: 'read', key: 'ankL', title: '왼쪽 발목에서 재 주세요', skip: '왼쪽은 못 재요' },
  ];
  if (kind === 'arms') return [
    { t: 'check', title: '양팔 비교를 준비해요', items: [...PREP.slice(0, 3), '두 팔 모두 맨팔로 해요. 띠를 다른 팔로 옮겨 감아야 해요'], note: '한쪽 팔에 마비가 있으면 그쪽 혈압이 다르게 나올 수 있어요. 결과를 볼 때 참고해 주세요.' },
    { t: 'rest', secs: 300, title: '5분 동안 편히 쉬어요', sub: '원이 커지면 들이마시고, 작아지면 내쉬어요' },
    { t: 'read', key: 'L', arm: 'left', title: '왼팔에 띠를 감고 재 주세요' },
    { t: 'wait', secs: 60, title: '띠를 오른팔로 옮겨 감아요', sub: '1분 뒤에 다시 재요' },
    { t: 'read', key: 'R', arm: 'right', title: '오른팔로 재 주세요' },
  ];
  if (kind === 'orth') return [
    { t: 'check', title: '누웠다 일어서기를 준비해요', items: ['침대나 소파처럼 누울 곳 옆에서 해요', '혼자 서기 힘들면 꼭 보호자와 함께 해요', '띠를 팔에 감은 채로 누워요', '일어설 때 어지러우면 바로 앉거나 누워요'], note: '선 채로 재는 동안 넘어지지 않게 벽이나 가구를 짚어 주세요. 어지러우면 위의 "어지러워요" 버튼을 누르고 앉으세요.' },
    { t: 'rest', secs: 300, title: '누워서 5분 쉬어요', sub: '원이 커지면 들이마시고, 작아지면 내쉬어요' },
    { t: 'read', key: 'lie', pos: 'lie', title: '누운 채로 재 주세요' },
    { t: 'stand', title: '천천히 일어서요', sub: '무언가를 짚고 천천히 일어선 뒤 아래 버튼을 눌러요. 그때부터 시간을 재요.' },
    { t: 'wait', secs: 60, title: '선 채로 1분 기다려요', sub: '띠를 감은 팔은 가슴 높이로 받쳐요' },
    { t: 'read', key: 's1', pos: 'stand', title: '선 채로 재 주세요 (1분)' },
    { t: 'wait', until: 180, title: '3분이 될 때까지 서 있어요', sub: '어지러우면 바로 앉아요' },
    { t: 'read', key: 's3', pos: 'stand', title: '선 채로 한 번 더 재 주세요 (3분)' },
    { t: 'ask', key: 'dizzy', title: '일어설 때 어지러웠나요?', opts: [['yes', '네, 어지러웠어요'], ['no', '아니요, 괜찮았어요']] },
  ];
  return [
    { t: 'check', title: '재기 전에 준비해요', items: PREP },
    { t: 'rest', secs: 300, title: '5분 동안 편히 쉬어요', sub: '원이 커지면 들이마시고, 작아지면 내쉬어요' },
    { t: 'read', key: 'r1', title: '첫 번째로 재 주세요' },
    { t: 'wait', secs: 60, title: '1분만 쉬었다가 한 번 더 재요', sub: '띠는 감은 채로 팔을 편히 둬요' },
    { t: 'read', key: 'r2', title: '두 번째로 재 주세요' },
  ];
}
export function startBpRun(kind, back) {
  clearInterval(tick); tick = null;
  run = { kind, steps: stepsFor(kind), i: 0, vals: {}, group: String(Date.now()), back };
  const box = document.getElementById('bpRunBox');
  if (location.hash === '#bp-run' && box) { keepAwake(); renderStep(box); } else location.hash = 'bp-run';
}
export function stopBpRun() {
  clearInterval(tick); tick = null;
  wake?.release?.().catch(() => {}); wake = null;
  run = null;
}
export const bpRunning = () => !!run && !run.done;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch {}
}
document.addEventListener('visibilitychange', () => { if (run && !run.done && document.visibilityState === 'visible') keepAwake(); });
function chime() {
  try { navigator.vibrate?.([200, 100, 200]); } catch {}
  try {
    if (!actx) return;
    [0, 0.35].forEach(dt => {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + dt;
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.55);
    });
  } catch {}
}

export function drawBpRun(box) {
  if (!run) { location.replace('#bp'); return; }
  keepAwake();
  renderStep(box);
}
function renderStep(box) {
  clearInterval(tick); tick = null;
  const s = run.steps[run.i];
  const total = run.steps.length;
  const head = run.done ? '' : `<div class="runhead"><span>${RUN_NAME[run.kind]} · ${run.i + 1} / ${total}</span>
    <button class="mini" data-run-stop><i class="material-icons">${run.kind === 'orth' ? 'airline_seat_recline_normal' : 'close'}</i><span>${run.kind === 'orth' ? '어지러워요 · 그만' : '그만하기'}</span></button></div>`;
  let h = head;
  let form = null;
  if (run.done) {
    h += run.html + `<button class="btn big primary" data-go="${run.back || 'bp'}"><i class="material-icons">check</i>끝내기</button>`;
  } else if (s.t === 'check') {
    h += `<h1>${s.title}</h1>${s.img ? `<img src="${s.img}" class="bwimg" width="340" height="210" alt="누워서 팔꿈치 위와 발목 복숭아뼈 위에 혈압계 띠를 감은 그림">` : ''}<ul class="checks">${s.items.map(i => `<li><i class="material-icons">check_circle</i><span>${i}</span></li>`).join('')}</ul>
      ${s.note ? `<p class="notice"><i class="material-icons">info</i>${s.note}</p>` : ''}
      <button class="btn big primary" data-next><i class="material-icons">play_arrow</i>준비됐어요</button>`;
  } else if (s.t === 'rest' || s.t === 'wait') {
    h += `<h1>${s.title}</h1><p class="lead">${s.sub || ''}</p>
      <div class="breath"><div class="bcircle ${s.t === 'rest' ? 'on' : ''}"></div><div class="btext"><b id="cd"></b><span id="bword">${s.t === 'rest' ? '들이마시고' : '기다려요'}</span></div></div>
      <p class="fine" style="text-align:center;margin:10px 0 14px">시간이 되면 소리와 진동으로 알려 드려요. 화면은 꺼지지 않아요.</p>
      <button class="btn ghost" data-next><i class="material-icons">skip_next</i>건너뛰기</button>`;
  } else if (s.t === 'read') {
    h += `<h1>${s.title}</h1><p class="lead">${s.sub ? `${s.sub}. ` : ''}혈압계 시작 버튼을 누르고, 끝나면 나온 숫자를 넣어 주세요.</p><div id="runForm"></div>
      <p class="warn" id="runMsg" hidden></p>
      <button class="btn big primary" data-next><i class="material-icons">arrow_forward</i>다음</button>
      ${s.skip ? `<button class="btn ghost" data-skip><i class="material-icons">skip_next</i>${s.skip}</button>` : ''}`;
  } else if (s.t === 'stand') {
    h += `<h1>${s.title}</h1><p class="lead">${s.sub}</p><div class="standart"><i class="material-icons">accessibility_new</i></div>
      <button class="btn big primary" data-next><i class="material-icons">check</i>일어섰어요</button>`;
  } else if (s.t === 'ask') {
    h += `<h1>${s.title}</h1><div class="choices">${s.opts.map(([v, l]) => `<button class="choice" data-ask="${v}"><i class="material-icons">radio_button_unchecked</i>${l}</button>`).join('')}</div>`;
  }
  box.innerHTML = h;
  window.scrollTo(0, 0);

  if (!run.done && s.t === 'read') {
    const prevVals = Object.values(run.vals).filter(v => v && v.sys).pop();
    const init = prevVals || startValues();
    const vv = { via: 'hand' };
    form = readingForm(box.querySelector('#runForm'), init, { onVia: v => { vv.via = v; } });
    s._get = () => ({ ...form.get(), via: vv.via });
  }
  if (!run.done && (s.t === 'rest' || s.t === 'wait')) {
    const end = s.until ? (run.standAt || Date.now()) + s.until * 1000 : Date.now() + s.secs * 1000;
    const startAt = Date.now();
    const upd = () => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      const cd = box.querySelector('#cd');
      if (!cd) { clearInterval(tick); return; }
      cd.textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`;
      if (s.t === 'rest') box.querySelector('#bword').textContent = ((Date.now() - startAt) % 10000) < 4000 ? '들이마시고' : '내쉬고';
      if (left <= 0) { clearInterval(tick); chime(); next(box); }
    };
    upd();
    tick = setInterval(upd, 250);
  }
}
function next(box) {
  run.i++;
  if (run.i >= run.steps.length) finishRun();
  renderStep(box);
}
export function bpRunClick(e, box) {
  if (!run) return;
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} }
  actx?.resume?.();
  const again = e.target.closest('[data-bp-run]');
  if (again) { startBpRun(again.dataset.bpRun, run.back); return; }
  const s = run.steps[run.i];
  if (e.target.closest('[data-run-stop]')) {
    // 누웠다 일어서기에서 어지러워 멈추면, 그때까지 잰 값으로 결과를 보여 준다
    if (run.kind === 'orth' && run.vals.lie) { run.vals.dizzy = 'yes'; finishRun(); renderStep(box); return; }
    if (run.kind === 'guide' && run.vals.r1) { finishRun(); renderStep(box); return; }
    if (run.kind === 'abi' && run.vals.arm && (run.vals.ankR || run.vals.ankL)) { finishRun(); renderStep(box); return; }
    const back = run.back || 'bp';
    stopBpRun(); location.hash = back; return;
  }
  if (e.target.closest('[data-skip]')) {
    // 발목 하나는 못 재도 다른 쪽으로 결과를 낸다
    run.vals[s.key] = null;
    if (s.key === 'ankL' && !run.vals.ankR) { const m = box.querySelector('#runMsg'); m.textContent = '발목을 한쪽은 재야 결과를 낼 수 있어요.'; m.hidden = false; return; }
    if (s.key === 'ankR') { run.i++; } // 오른쪽을 건너뛰면 "옮겨 감기" 기다림도 건너뛴다
    next(box);
    return;
  }
  if (e.target.closest('[data-next]')) {
    if (s.t === 'read') {
      const v = s._get();
      if (v.error) { const m = box.querySelector('#runMsg'); m.textContent = v.error; m.hidden = false; return; }
      run.vals[s.key] = { ...v, at: Date.now() };
    }
    if (s.t === 'stand') run.standAt = Date.now();
    next(box);
    return;
  }
  const a = e.target.closest('[data-ask]');
  if (a) { run.vals[s.key] = a.dataset.ask; next(box); }
}
function finishRun() {
  clearInterval(tick); tick = null;
  wake?.release?.().catch(() => {}); wake = null;
  const prof = getProfile() || {}, V = run.vals, g = run.group;
  const list = getBp();
  const mk = (v, extra) => ({
    id: `${v.at}${Math.random().toString(36).slice(2, 5)}`, time: v.at, sys: v.sys, dia: v.dia, pulse: v.pulse,
    arm: prof.bpArm || 'left', pos: 'sit', place: 'home', tags: [], via: v.via || 'hand', kind: run.kind, group: g, ...extra,
  });
  let html = '';
  if (run.kind === 'guide') {
    const rs = [V.r1, V.r2].filter(Boolean);
    const m = mean(rs);
    const rec = mk(rs[rs.length - 1], {
      sys: m.sys, dia: m.dia, pulse: m.pulse, readings: rs.map(({ sys, dia, pulse }) => ({ sys, dia, pulse })),
      via: rs.some(r => r.via === 'photo') ? 'photo' : rs.some(r => r.via === 'voice') ? 'voice' : 'hand',
    });
    list.push(rec);
    const c = bpClass(rec.sys, rec.dia);
    html = `<div class="verdict v${CLS[c].level}"><i class="material-icons">bloodtype</i><h1>${rec.sys}/${rec.dia}</h1><p>${rs.length}번 잰 평균 · ${CLS[c].name}</p></div>
      <div class="card"><div class="facts">${rs.map((r, i) => `<div class="fact"><span>${i + 1}번째</span><b>${r.sys}/${r.dia} · 맥박 ${r.pulse}</b></div>`).join('')}</div></div>
      ${findingCards(explain(rec))}`;
  } else if (run.kind === 'arms') {
    const recs = [V.L && mk(V.L, { arm: 'left', step: 'L' }), V.R && mk(V.R, { arm: 'right', step: 'R' })].filter(Boolean);
    list.push(...recs);
    const r = armsResult(recs);
    html = r ? `<div class="verdict v${r.lv}"><i class="material-icons">compare_arrows</i><h1>${r.t}</h1><p>위 숫자 차이 ${r.ds} · 아래 숫자 차이 ${r.dd}</p></div>
      <div class="card armcmp"><div><span>왼팔</span><b>${r.L.sys}/${r.L.dia}</b></div><i class="material-icons">sync_alt</i><div><span>오른팔</span><b>${r.R.sys}/${r.R.dia}</b></div></div>
      <div class="card finding l${r.lv}"><h3>${r.t}</h3><p>${r.p}</p><p class="act">${r.a}</p></div><p class="fine">${r.note}</p>`
      : '<div class="card"><p>두 팔을 모두 재야 비교할 수 있어요. 다음에 다시 해 주세요.</p></div>';
  } else if (run.kind === 'orth') {
    const recs = [
      V.lie && mk(V.lie, { pos: 'lie', step: 'lie' }), V.s1 && mk(V.s1, { pos: 'stand', step: 's1' }), V.s3 && mk(V.s3, { pos: 'stand', step: 's3' }),
    ].filter(Boolean).map(r => ({ ...r, dizzy: V.dizzy || null }));
    list.push(...recs);
    const o = orthResult(recs);
    html = o ? `<div class="verdict v${o.lv}"><i class="material-icons">airline_seat_recline_normal</i><h1>${o.t}</h1><p>${o.dizzy ? '일어설 때 어지러웠어요' : '어지러움 없음'}</p></div>
      <div class="card">${orthTable(o)}</div>
      <div class="card finding l${o.lv}"><h3>${o.t}</h3><p>${o.p}</p><p class="act">${o.a}</p></div>`
      : `<div class="card finding l1"><h3>선 뒤에 재지 못했어요</h3><p>${V.dizzy === 'yes' ? '어지러워서 멈췄어요. 일어설 때 어지럽다는 것 자체가 중요한 정보예요.' : '서서 잰 값이 없어서 비교하지 못했어요.'}</p><p class="act">지금은 앉거나 누워서 쉬세요. 자주 그러면 진료 때 이야기해 주세요.</p></div>`;
  }
  if (run.kind === 'abi') {
    const arm = V.arm, r2 = v => Math.round(v * 100) / 100;
    const ab = v => (v && arm ? r2(v.sys / arm.sys) : null);
    const rec = addVessel({ kind: 'abi', time: Date.now(), arm, armSide: prof.bpArm || 'left', ankR: V.ankR || null, ankL: V.ankL || null, abiR: ab(V.ankR), abiL: ab(V.ankL) });
    const r = abiResult(rec);
    const cell = (n, v, x) => `<div><span>${n}</span><b>${x ? `${x.sys}/${x.dia}` : '–'}</b>${v != null ? `<small class="abiv l${abiClass(v).lv}">비율 ${v.toFixed(2)} · ${abiClass(v).name}</small>` : ''}</div>`;
    html = r ? `<div class="verdict v${r.lv}"><i class="material-icons">timeline</i><h1>${r.t}</h1><p>발목 ÷ 팔 = ${r.legs.map(l => `${l.n} ${l.v.toFixed(2)}`).join(' · ')}</p></div>
      <div class="card abicmp">${cell('팔', null, arm)}${cell('오른 발목', rec.abiR, rec.ankR)}${cell('왼 발목', rec.abiL, rec.ankL)}</div>
      <div class="card finding l${r.lv}"><h3>${r.t}</h3><p>${r.p}</p><p class="act">${r.a}</p></div>
      <p class="fine">집 혈압계로 잰 값은 병원 검사보다 덜 정확해요. 특히 혈관이 좁은 경우를 놓칠 수 있어서, 결과가 정상이어도 걸을 때 다리가 아프면 진료를 받아 보세요. 누워서 잰 값이라 혈압 기록에는 넣지 않았어요.</p>`
      : '<div class="card"><p>팔과 발목을 모두 재야 비율을 낼 수 있어요. 다음에 다시 해 주세요.</p></div>';
    run.done = true; run.html = html;
    return;
  }
  saveBp(list);
  run.done = true;
  run.html = html;
}

// ── 그래프: 막대 하나가 한 번 잰 혈압 (위 끝 = 위 숫자, 아래 끝 = 아래 숫자) ──
function drawBpChart(el, recs) {
  const col = ['#34D27B', '#FFD23F', '#FF9A3C', '#FF3B3B'];
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || H < 80) return;
    const padL = 34, padR = 10, padT = 10, padB = 24;
    const t1 = Date.now() + 12 * 3600e3, t0 = Math.min(recs[0].time, Date.now() - 6 * 864e5) - 12 * 3600e3;
    const lo = Math.floor((Math.min(55, ...recs.map(r => r.dia)) - 5) / 10) * 10;
    const hi = Math.ceil((Math.max(160, ...recs.map(r => r.sys)) + 5) / 10) * 10;
    const x = t => padL + ((t - t0) / (t1 - t0)) * (W - padL - padR);
    const y = v => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="혈압 변화 그래프">`;
    for (let v = lo; v <= hi; v += 20) s += `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" stroke="#fff" stroke-opacity=".06"/><text x="${padL - 6}" y="${y(v) + 4}" text-anchor="end" fill="#6c727b" font-size="11">${v}</text>`;
    s += `<line x1="${padL}" x2="${W - padR}" y1="${y(135)}" y2="${y(135)}" stroke="#FF9A3C" stroke-opacity=".7" stroke-dasharray="5 5"/><text x="${W - padR}" y="${y(135) - 5}" text-anchor="end" fill="#FF9A3C" font-size="11" font-weight="700" stroke="#121417" stroke-width="4" paint-order="stroke">집 기준 135</text>`;
    s += `<line x1="${padL}" x2="${W - padR}" y1="${y(85)}" y2="${y(85)}" stroke="#FF9A3C" stroke-opacity=".5" stroke-dasharray="5 5"/><text x="${W - padR}" y="${y(85) - 5}" text-anchor="end" fill="#FF9A3C" font-size="11" font-weight="700" stroke="#121417" stroke-width="4" paint-order="stroke">85</text>`;
    // 날짜 눈금과 약을 거른 날 표시
    const days = Math.round((t1 - t0) / 864e5), stepD = days > 20 ? 7 : days > 10 ? 3 : 1;
    const first = new Date(t0); first.setHours(12, 0, 0, 0);
    for (let i = 0; i <= days; i++) {
      const d = new Date(first); d.setDate(first.getDate() + i);
      if (d.getTime() > t1) break;
      const k = dayKey(d);
      if (i % stepD === 0) s += `<text x="${x(d.getTime())}" y="${H - 6}" text-anchor="middle" fill="#6c727b" font-size="11">${md(k)}</text>`;
      if (dayMedsOk(k) === false) s += `<path d="M${x(d.getTime()) - 5} ${H - padB + 2} l5 7 l5 -7z" fill="#FFD23F" fill-opacity=".85"/>`;
    }
    const bw = Math.max(5, Math.min(11, (W - padL - padR) / (recs.length * 1.8)));
    recs.forEach(r => {
      const c = col[CLS[bpClass(r.sys, r.dia)].level], cx = x(r.time);
      const pm = part(r.time) === 'pm';
      s += `<rect x="${cx - bw / 2}" y="${y(r.sys)}" width="${bw}" height="${Math.max(2, y(r.dia) - y(r.sys))}" rx="${bw / 2}" fill="${pm ? 'none' : c}" stroke="${c}" stroke-width="${pm ? 2 : 0}" fill-opacity=".9"/>`;
    });
    const lab = s.match(/<text[^>]*paint-order[^>]*>[^<]*<\/text>/g) || [];
    lab.forEach(t => { s = s.replace(t, ''); });
    el.innerHTML = s + lab.join('') + '</svg>';
  };
  draw();
  new ResizeObserver(draw).observe(el);
}

// ── 혈압 화면 ──
const SPECIAL = [
  ['bp7', 'calendar_month', '7일 집 혈압 점검', '진짜 고혈압인지 평균으로 확인'],
  ['arms', 'compare_arrows', '양팔 비교', '팔로 가는 혈관이 좁아졌는지 단서'],
  ['orth', 'airline_seat_recline_normal', '누웠다 일어서기', '일어설 때 어지러운 이유 찾기'],
  ['abi', 'timeline', '발목-팔 혈압 비율', '다리 혈관이 좁아졌는지 단서'],
  ['report', 'description', '병원에 보여 주기', '2주 기록을 한 장으로'],
];
let showAll = false;
export function drawBp(box) {
  const list = getBp();
  const main = list.filter(r => r.kind !== 'orth');
  const last = main[main.length - 1];
  let h = '';
  if (!last) {
    h += `<div class="hero glass bphero"><div class="label">최근 혈압</div>
      <p class="bpempty">아직 기록이 없어요.<br>혈압계로 잰 숫자를 넣어 보세요. <b>사진을 찍거나 말로</b> 넣을 수도 있어요.</p></div>`;
  } else {
    const c = bpClass(last.sys, last.dia);
    h += `<div class="hero glass bphero">
      <div class="label">최근 혈압 · ${when(last.time)}${last.readings?.length > 1 ? ` · ${last.readings.length}번 잰 평균` : ''}</div>
      <div class="bpbig"><b>${last.sys}</b><span class="sl">/</span><b>${last.dia}</b><small>mmHg</small></div>
      <div class="bpsub">${last.pulse ? `<span><i class="material-icons">favorite</i>맥박 ${last.pulse}</span>` : ''}<span>${ARM[last.arm] || ''}${last.place === 'clinic' ? ' · 병원' : ''}</span></div>
      ${gbar(last.sys, 70, 210, SYS_CUTS, '위')}${gbar(last.dia, 40, 130, DIA_CUTS, '아래')}
      <span class="chip"><span class="dot d${CLS[c].level}"></span>${CLS[c].name}</span></div>`;
    // 방금(3시간 안) 잰 기록이면 설명을 바로 보여 준다
    if (Date.now() - last.time < 3 * 3600e3) h += findingCards(explain(last));
  }
  h += `<button class="btn big primary" data-bp-add><i class="material-icons">add</i>혈압 기록하기</button>
    <button class="btn" data-bp-run="guide"><i class="material-icons">self_improvement</i>측정 도우미로 재기 <small class="btn-sub">5분 쉬고 2번 재서 평균</small></button>`;
  h += bp7Html(list);

  const arms = lastArms(list), orth = lastOrth(list);
  const sub = {
    arms: arms ? `지난번 차이 ${arms.ds} · ${mdT(arms.time)}` : null,
    orth: orth ? `지난번: ${orth.lv >= 2 ? '많이 떨어짐' : '괜찮음'} · ${mdT(orth.time)}` : null,
    bp7: getBp7() ? '진행 중' : null,
    abi: (() => { const v = getVessel().filter(x => x.kind === 'abi').pop(); const r = v && abiResult(v); return r ? `지난번 ${r.worst.v.toFixed(2)} · ${mdT(r.time)}` : null; })(),
  };
  h += `<h2 class="sub">특별 점검</h2><div class="sptiles">${SPECIAL.map(([k, ic, t, d]) => `
    <button class="sptile" data-sp="${k}"><span class="ic"><i class="material-icons">${ic}</i></span><b>${t}</b><small>${sub[k] || d}</small></button>`).join('')}</div>`;

  const home = homeSit(main);
  const wk = home.filter(r => r.time > Date.now() - 7 * 864e5);
  if (wk.length) {
    const am = mean(flat(wk.filter(r => part(r.time) === 'am'))), pm = mean(flat(wk.filter(r => part(r.time) === 'pm'))), all = mean(flat(wk));
    const cellv = (n, m) => `<div class="stat"><span>${n}</span><b>${m ? `${m.sys}/${m.dia}` : '–'}</b><small>${m ? `${m.n}번` : '기록 없음'}</small></div>`;
    h += `<h2 class="sub">최근 7일</h2><div class="card glass stats"><div class="statrow">${cellv('아침 평균', am)}${cellv('저녁 평균', pm)}${cellv('전체 평균', all)}</div>`;
    const notes = [];
    if (am && pm && am.n >= 2 && pm.n >= 2 && am.sys - pm.sys >= 15) notes.push(['wb_twilight', `아침 혈압이 저녁보다 ${am.sys - pm.sys} 높아요. 아침에 혈압이 많이 오르면 뇌졸중·심장병 위험과 관련이 있어서, 진료 때 꼭 이야기해 주세요.`]);
    if (all.n >= 6) notes.push(all.sys >= HOME_LIMIT.sys || all.dia >= HOME_LIMIT.dia
      ? ['trending_up', `집 혈압 평균이 기준(135/85)보다 높아요. "7일 집 혈압 점검"으로 확인하고 진료를 받아 보세요.`]
      : ['check_circle', '집 혈압 평균이 기준(135/85) 안이에요.']);
    // 약 먹은 날과 거른 날 비교 (최근 30일)
    const m30 = home.filter(r => r.time > Date.now() - 30 * 864e5).map(r => ({ r, ok: dayMedsOk(bpDay(r.time)) })).filter(x => x.ok != null);
    const A = mean(flat(m30.filter(x => x.ok).map(x => x.r))), B = mean(flat(m30.filter(x => !x.ok).map(x => x.r)));
    if (A && B && A.n >= 2 && B.n >= 2 && B.sys - A.sys >= 5) notes.push(['medication', `약을 거른 날은 혈압이 평균 ${B.sys - A.sys} 더 높았어요 (다 먹은 날 ${A.sys}/${A.dia}, 거른 날 ${B.sys}/${B.dia}). 정한 시간에 약을 챙겨 드세요.`]);
    // 병원 혈압과 집 혈압 비교
    const clinic = main.filter(r => r.place === 'clinic' && r.time > Date.now() - 180 * 864e5);
    // 집 평균은 위와 같은 최근 7일 값을 쓰고, 7일 기록이 적을 때만 30일 값을 쓴다
    const h30 = all.n >= 6 ? flat(wk) : flat(home.filter(r => r.time > Date.now() - 30 * 864e5));
    if (clinic.length && h30.length >= 6) {
      const C = mean(flat(clinic)), Hm = mean(h30);
      const cHigh = C.sys >= 140 || C.dia >= 90, hHigh = Hm.sys >= HOME_LIMIT.sys || Hm.dia >= HOME_LIMIT.dia;
      if (cHigh && !hHigh) notes.push(['local_hospital', `병원 혈압(${C.sys}/${C.dia})은 높은데 집 평균(${Hm.sys}/${Hm.dia})은 괜찮아요. 병원에서 긴장해서 오르는 "백의 고혈압"일 수 있어요. 진료 때 집 기록을 보여 주세요.`]);
      if (!cHigh && hHigh) notes.push(['warning', `병원 혈압(${C.sys}/${C.dia})은 괜찮은데 집 평균(${Hm.sys}/${Hm.dia})이 높아요. 병원에서는 놓치기 쉬운 "가면 고혈압"일 수 있어요. 이 기록을 꼭 보여 주세요.`]);
    }
    h += notes.map(([ic, t]) => `<p class="statnote"><i class="material-icons">${ic}</i><span>${t}</span></p>`).join('') + '</div>';
  }

  const chartRecs = main.filter(r => r.time > Date.now() - 30 * 864e5);
  if (chartRecs.length >= 2) {
    h += `<h2 class="sub">30일 변화</h2><div class="card glass"><div class="bpchart" id="bpChart"></div>
      <p class="fine" style="margin:8px 0 0">막대 하나가 한 번 잰 혈압이에요. 위 끝이 위 숫자, 아래 끝이 아래 숫자예요. 속이 찬 막대는 아침·낮, 빈 막대는 저녁이에요.${getMeds().length ? ' 아래 노란 세모는 약을 거른 날이에요.' : ''}</p></div>`;
  }

  if (list.length) {
    const rows = [...list].reverse();
    const shown = showAll ? rows : rows.slice(0, 12);
    h += `<h2 class="sub">기록</h2>` + shown.map(r => {
      const c = bpClass(r.sys, r.dia);
      const badge = r.kind === 'arms' ? '양팔 비교' : r.kind === 'orth' ? '누웠다 일어서기' : r.kind === 'guide' ? `${r.readings?.length || 1}번 평균` : '';
      return `<button class="bprow" data-bp-edit="${esc(r.id)}"><span class="dot d${CLS[c].level}"></span>
        <span class="bt"><b>${r.sys}/${r.dia}${r.pulse ? `<small> · 맥박 ${r.pulse}</small>` : ''}</b>
        <small>${when(r.time)} · ${ARM[r.arm] || ''}${r.pos && r.pos !== 'sit' ? ` · ${POS[r.pos]}` : ''}${r.place === 'clinic' ? ' · 병원' : ''}${badge ? ` · ${badge}` : ''}</small></span>
        <span class="bpi">${r.via === 'photo' ? '<i class="material-icons">photo_camera</i>' : r.via === 'voice' ? '<i class="material-icons">mic</i>' : ''}${r.tags?.length ? '<i class="material-icons">sell</i>' : ''}</span></button>`;
    }).join('');
    if (rows.length > 12 && !showAll) h += `<button class="btn ghost" data-bp-more><i class="material-icons">expand_more</i>${rows.length - 12}개 더 보기</button>`;
  }
  h += `<p class="fine">하트로그는 혈압계로 잰 값을 정리해 주는 참고용이에요. 진단과 약 조절은 의사와 상의하세요.</p>`;
  box.innerHTML = h;
  const ch = box.querySelector('#bpChart');
  if (ch) drawBpChart(ch, chartRecs);

  box.onclick = e => {
    const redraw = () => drawBp(box);
    if (e.target.closest('[data-bp-add]')) return openBpSheet(null, () => { redraw(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    const r = e.target.closest('[data-bp-run]');
    if (r) return startBpRun(r.dataset.bpRun);
    const ed = e.target.closest('[data-bp-edit]');
    if (ed) return openBpSheet(getBp().find(x => x.id === ed.dataset.bpEdit), redraw);
    if (e.target.closest('[data-bp-more]')) { showAll = true; return redraw(); }
    if (e.target.closest('[data-bp7-stop]')) { setBp7(null); return redraw(); }
    const sp = e.target.closest('[data-sp]');
    if (sp) {
      const k = sp.dataset.sp;
      if (k === 'bp7') {
        if (getBp7()) return box.querySelector('#bp7')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return openBp7Sheet(() => { redraw(); box.querySelector('#bp7')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      }
      if (k === 'report') { location.hash = 'bp-report'; return; }
      startBpRun(k);
    }
  };
}

// ── 홈 화면 한 줄 ──
export function bpHomeRow(el) {
  const last = getBp().filter(r => r.kind !== 'orth').pop();
  if (!last) {
    el.innerHTML = `<span class="ic"><i class="material-icons">bloodtype</i></span><span class="mt"><b>혈압 기록하기</b><small>사진을 찍거나 말로도 넣을 수 있어요</small></span><i class="material-icons go">chevron_right</i>`;
    return;
  }
  const c = bpClass(last.sys, last.dia);
  el.innerHTML = `<span class="ic"><i class="material-icons">bloodtype</i></span>
    <span class="mt"><b>혈압 ${last.sys}/${last.dia}</b><small>${when(last.time)} · ${CLS[c].name}</small></span>
    <span class="dot d${CLS[c].level}"></span>`;
}

// ── 병원에 보여 주기 ──
// 화면 표와 사진(이미지) 둘 다 같은 자료로 만든다
function reportData() {
  const list = getBp(), prof = getProfile() || {};
  const now = new Date(), from = new Date(now); from.setDate(now.getDate() - 13);
  const days = [...Array(14)].map((_, i) => { const d = new Date(from); d.setDate(from.getDate() + i); return dayKey(d); });
  const home = homeSit(list).filter(r => r.time >= new Date(days[0] + 'T04:00').getTime());
  const am = mean(flat(home.filter(r => part(r.time) === 'am'))), pm = mean(flat(home.filter(r => part(r.time) === 'pm'))), all = mean(flat(home));
  const bpT = m => (m ? `${m.sys}/${m.dia}` : '–');
  const vals = flat(home);
  const by = [...vals].sort((a, b) => b.sys - a.sys || b.dia - a.dia);
  const hasMeds = getMeds().length > 0;
  const clinic = list.filter(r => r.place === 'clinic').slice(-3);
  const tagCount = TAGS.map(([k, n]) => [n, home.filter(r => r.tags?.includes(k)).length]).filter(x => x[1]);
  const arms = lastArms(list), orth = lastOrth(list);
  const info = [];
  if (clinic.length) info.push(`병원·약국에서 잰 혈압: ${clinic.map(r => `${r.sys}/${r.dia} (${mdT(r.time)})`).join(', ')}`);
  if (arms) info.push(`양팔 비교 (${mdT(arms.time)}): 왼팔 ${arms.L.sys}/${arms.L.dia}, 오른팔 ${arms.R.sys}/${arms.R.dia}, 차이 ${arms.ds}`);
  if (orth) info.push(`누웠다 일어서기 (${mdT(orth.time)}): 누워서 ${orth.lie.sys}/${orth.lie.dia}${orth.s1 ? `, 서서 1분 ${orth.s1.sys}/${orth.s1.dia}` : ''}${orth.s3 ? `, 서서 3분 ${orth.s3.sys}/${orth.s3.dia}` : ''}${orth.dizzy ? ', 어지러움 있음' : ''}`);
  if (tagCount.length) info.push(`함께 있었던 일: ${tagCount.map(([n, c]) => `${n} ${c}번`).join(', ')}`);
  if (hasMeds) info.push(`먹는 약: ${getMeds().map(m => `${m.name} (${m.times.map(hmText).join(', ')})`).join(' / ')}`);
  info.push(`고혈압 치료: ${prof.htn === 'yes' ? '예' : prof.htn === 'no' ? '아니오' : '모름'} · 재는 팔: ${ARM[prof.bpArm] || '정하지 않음'}`);
  return {
    title: '혈압 기록 요약',
    sub: `${md(days[0])} ~ ${md(days[13])} (최근 2주) · 집에서 앉아서 잰 값 · 만든 날 ${now.toLocaleDateString('ko-KR')}`,
    sum: [['아침', bpT(am), am?.pulse ?? '–', am?.n ?? 0], ['저녁', bpT(pm), pm?.pulse ?? '–', pm?.n ?? 0], ['전체', bpT(all), all?.pulse ?? '–', all?.n ?? 0, true]],
    hi: by.length ? `${by[0].sys}/${by[0].dia}` : null, lo: by.length ? `${by[by.length - 1].sys}/${by[by.length - 1].dia}` : null,
    hasMeds,
    days: days.map(d => {
      const dd = home.filter(r => bpDay(r.time) === d);
      const a = mean(flat(dd.filter(r => part(r.time) === 'am'))), p = mean(flat(dd.filter(r => part(r.time) === 'pm')));
      const ok = hasMeds ? dayMedsOk(d) : null;
      return { day: `${md(d)} (${'일월화수목금토'[new Date(d + 'T12:00').getDay()]})`, am: a, pm: p, meds: ok == null ? '' : ok ? '다 먹음' : '거름' };
    }),
    info,
  };
}

export function drawBpReport(box) {
  const R = reportData();
  const fmt = m => (m ? `<b>${m.sys}/${m.dia}</b>${m.pulse ? `<small>${m.pulse}</small>` : ''}` : '<span class="nil">–</span>');
  box.innerHTML = `<div class="report">
    <div class="rp-head"><h1>${R.title}</h1><p>${R.sub}</p></div>
    <table class="rp-sum"><tr><th></th><th>평균 혈압</th><th>맥박</th><th>횟수</th></tr>
      ${R.sum.map(([n, b, p, c, tot]) => `<tr${tot ? ' class="tot"' : ''}><td>${n}</td><td>${b}</td><td>${p}</td><td>${c}</td></tr>`).join('')}
      ${R.hi ? `<tr><td>가장 높음</td><td colspan="3">${R.hi}</td></tr><tr><td>가장 낮음</td><td colspan="3">${R.lo}</td></tr>` : ''}
    </table>
    <table class="rp-days"><tr><th>날짜</th><th>아침</th><th>저녁</th>${R.hasMeds ? '<th>약</th>' : ''}</tr>
      ${R.days.map(d => `<tr><td>${d.day}</td><td>${fmt(d.am)}</td><td>${fmt(d.pm)}</td>${R.hasMeds ? `<td>${d.meds === '거름' ? '<span class="miss">거름</span>' : d.meds}</td>` : ''}</tr>`).join('')}
    </table>
    <p class="rp-note">숫자 옆 작은 글씨는 맥박이에요. 여러 번 잰 날은 평균이에요.</p>
    <div class="rp-sec"><h3>그 밖의 정보</h3><ul>${R.info.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>
    <p class="rp-note">하트로그 앱으로 정리한 자료예요. 혈압계로 잰 값을 사용자가 넣은 기록이에요.</p>
  </div>
  <button class="btn big primary rp-share" data-share><i class="material-icons">ios_share</i>사진으로 저장·보내기·인쇄</button>
  <p class="warn rp-msg" hidden></p>
  <button class="btn" data-go="bp"><i class="material-icons">arrow_back</i>돌아가기</button>
  <p class="fine noprint">"사진으로 저장·보내기·인쇄"를 누르면 이 표가 사진 한 장으로 만들어져요. 나오는 창에서 <b>이미지 저장</b>(사진첩), <b>카카오톡</b>, <b>프린트</b> 중에 고르면 돼요.</p>`;
  box.querySelector('[data-share]').onclick = async e => {
    const btn = e.currentTarget, msg = box.querySelector('.rp-msg');
    btn.disabled = true; msg.hidden = true;
    try {
      const blob = await reportImage(R);
      const name = `혈압기록_${dayKey()}.png`;
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: '혈압 기록 요약' }); } catch (err) { if (err?.name !== 'AbortError') throw err; }
      } else showImage(blob);
    } catch {
      msg.textContent = '사진을 만들지 못했어요. 이 화면을 캡처해서 보여 주세요.'; msg.hidden = false;
    }
    btn.disabled = false;
  };
}

// 공유 창을 못 쓰는 곳(컴퓨터 등): 사진을 크게 띄우고 내려받기·인쇄를 할 수 있게
function showImage(blob) {
  const url = URL.createObjectURL(blob);
  const ov = document.createElement('div');
  ov.className = 'rp-view';
  ov.innerHTML = `<img src="${url}" alt="혈압 기록 요약 사진"><div class="row2">
    <a class="btn primary" href="${url}" download="혈압기록_${dayKey()}.png"><i class="material-icons">download</i>내려받기</a>
    <button class="btn" data-close><i class="material-icons">close</i>닫기</button></div>`;
  document.body.appendChild(ov);
  ov.querySelector('[data-close]').onclick = () => { ov.remove(); URL.revokeObjectURL(url); };
}

// 요약표를 사진(PNG)으로 그리기
async function reportImage(R) {
  try { await document.fonts?.ready; } catch {}
  const W = 1080, P = 64, F = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", sans-serif';
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = 4000;
  const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, cv.height);
  const font = (sz, wt = 500) => { c.font = `${wt} ${sz}px ${F}`; };
  const text = (t, x, y, col = '#121417', align = 'left') => { c.fillStyle = col; c.textAlign = align; c.fillText(t, x, y); };
  const rule = y => { c.fillStyle = '#d9dce0'; c.fillRect(P, y, W - P * 2, 2); };
  // 긴 글은 줄을 나눈다
  const wrap = (t, x, y, maxW, lh) => {
    let line = '';
    for (const ch of t) {
      if (c.measureText(line + ch).width > maxW && line) { text(line, x, y); y += lh; line = ch; } else line += ch;
    }
    if (line) { text(line, x, y); y += lh; }
    return y;
  };
  let y = P + 40;
  c.fillStyle = '#E8174F'; c.fillRect(P, P - 10, 120, 8);
  font(56, 800); text(R.title, P, y + 20); y += 70;
  font(26); y = wrap(R.sub, P, y, W - P * 2, 38) + 16;

  // 평균 표
  const cx = [P, P + 260, P + 560, P + 800];
  font(24, 700); ['', '평균 혈압', '맥박', '횟수'].forEach((h, i) => text(h, cx[i], y, '#555b63')); y += 18; rule(y); y += 50;
  for (const [n, b, p, cnt, tot] of R.sum) {
    font(32, tot ? 800 : 600); text(n, cx[0], y); text(b, cx[1], y); text(String(p), cx[2], y); text(String(cnt), cx[3], y);
    y += 22; rule(y); y += 50;
  }
  if (R.hi) {
    for (const [n, v] of [['가장 높음', R.hi], ['가장 낮음', R.lo]]) { font(30, 600); text(n, cx[0], y); text(v, cx[1], y); y += 22; rule(y); y += 50; }
  }
  y += 24;

  // 날짜별 표
  const dx = R.hasMeds ? [P, P + 250, P + 540, P + 830] : [P, P + 300, P + 640];
  font(24, 700); ['날짜', '아침', '저녁', ...(R.hasMeds ? ['약'] : [])].forEach((h, i) => text(h, dx[i], y, '#555b63')); y += 18; rule(y); y += 48;
  const cell = (m, x) => {
    if (!m) { font(30); text('–', x, y, '#b0b5bb'); return; }
    font(32, 800); const s = `${m.sys}/${m.dia}`; text(s, x, y);
    if (m.pulse) { const w = c.measureText(s).width; font(22, 600); text(String(m.pulse), x + w + 10, y, '#6c727b'); }
  };
  for (const d of R.days) {
    font(26, 600); text(d.day, dx[0], y);
    cell(d.am, dx[1]); cell(d.pm, dx[2]);
    if (R.hasMeds && d.meds) { font(26, d.meds === '거름' ? 800 : 600); text(d.meds, dx[3], y, d.meds === '거름' ? '#c2410c' : '#121417'); }
    y += 20; rule(y); y += 46;
  }
  font(22); text('숫자 옆 작은 글씨는 맥박이에요. 여러 번 잰 날은 평균이에요.', P, y, '#6c727b'); y += 60;

  font(30, 800); text('그 밖의 정보', P, y); y += 48;
  font(26);
  for (const t of R.info) { text('•', P, y); y = wrap(t, P + 28, y, W - P * 2 - 28, 38) + 8; }
  y += 20;
  font(22); text('하트로그 앱으로 정리한 자료예요. 혈압계로 잰 값을 사용자가 넣은 기록이에요.', P, y, '#6c727b'); y += P;

  const out = document.createElement('canvas');
  out.width = W; out.height = Math.ceil(y);
  out.getContext('2d').drawImage(cv, 0, 0);
  return new Promise((ok, no) => out.toBlob(b => (b ? ok(b) : no(new Error('blob'))), 'image/png'));
}
