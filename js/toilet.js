// 화장실 기록: 배뇨 일지(소변) + 변 기록(대변)
// 소변: 병원 비뇨기과의 "배뇨 일지"(3일) 방식 — 시각·양·불편함 → 밤에 깨는 횟수, 밤 소변 비율(야간 다뇨), 시간대별 어려움
//       + 국제 전립선 증상 점수(IPSS, 7문항 + 삶의 질 1문항)
// 대변: 브리스톨 대변 척도(1~7형) + 로마 IV 기능성 변비 기준
// 모두 참고용. 피·까만 변·소변이 전혀 안 나옴 같은 위험 신호는 진료·응급실로 안내한다.
import { getKey, setKey, getProfile, getMeds, dayKey } from './store.js?v=20261208o';
import { useSheet, oneOf, toInput } from './bp.js?v=20261208o';
import { stoolSvg, BRISTOL } from './stoolart.js?v=20261208o';

const KT = 'hc.toilet', KD = 'hc.udiary', KS = 'hc.toiletSet';
const getAll = () => getKey(KT, []);
const saveAll = list => setKey(KT, [...list].sort((a, b) => a.time - b.time).slice(-3000));
const sets = () => ({ bed: '23:00', wake: '07:00', ...(getKey(KS, {}) || {}) });
const hm2h = s => { const [h, m] = String(s).split(':').map(Number); return h + (m || 0) / 60; };
const pad = n => String(n).padStart(2, '0');
const DOT = ['d0', 'd1', 'd2', 'd3'];
function when(t) {
  const d = new Date(t), now = new Date();
  const hm = `${d.getHours() < 12 ? '오전' : '오후'} ${((d.getHours() + 11) % 12) + 1}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `오늘 ${hm}`;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `어제 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

// ── 소변 ──
const AMOUNT = [['0', '안 나왔어요'], ['60', '찔끔 (반 컵 안 됨)'], ['180', '종이컵 1컵쯤'], ['360', '2컵쯤'], ['520', '3컵 넘게'], ['', '모름']];
const U_TAGS = [['hes', '시작이 잘 안 됐어요'], ['weak', '줄기가 약했어요'], ['inter', '끊겼다 나왔어요'], ['strain', '힘을 줘야 했어요'],
  ['incomp', '다 못 본 느낌'], ['urg', '급해서 참기 힘들었어요'], ['leak', '참다가 샜어요'], ['pain', '아프거나 따가웠어요'], ['blood', '피가 보였어요']];
const VOID_TROUBLE = ['hes', 'weak', 'inter', 'strain', 'incomp'];
const U_WHEN = [['day', '깨어 있을 때'], ['night', '자다가 깨서'], ['morning', '아침에 일어나 첫 소변']];
// 잠자는 시간 안이면 "자다가 깨서", 일어난 뒤 1시간 안이면 "아침 첫 소변"으로 미리 골라 둔다
function guessWhen(t) {
  const { bed, wake } = sets(), h = new Date(t).getHours() + new Date(t).getMinutes() / 60, b = hm2h(bed), w = hm2h(wake);
  const inSleep = b > w ? (h >= b || h < w) : (h >= b && h < w);
  if (inSleep) return 'night';
  if (h >= w && h < w + 1.5) return 'morning';
  return 'day';
}
// 하루 = 일어난 시각부터 다음 날 일어난 시각까지. 아침 첫 소변은 "지난밤" 몫이라 전날에 넣는다
function uDay(r) {
  const w = hm2h(sets().wake);
  return dayKey(new Date(r.time - (w + (r.wake === 'morning' ? 3 : 0)) * 3600e3));
}

// ── 대변 ──
const S_TAGS = [['strain', '힘을 많이 줬어요'], ['incomp', '다 못 본 느낌'], ['block', '막힌 느낌'], ['manual', '손이나 자세를 바꿔 도와야 했어요'],
  ['pain', '항문이 아팠어요'], ['blood', '피가 보였어요'], ['black', '까만 변이었어요']];
const SIT = [['5', '5분 안'], ['10', '5~10분'], ['15', '10분 넘게']];
const SLOTS = [['dawn', '새벽', 0, 6], ['am', '아침', 6, 11], ['day', '낮', 11, 17], ['pm', '저녁', 17, 22], ['night', '밤', 22, 24]];
const slotOf = t => { const h = new Date(t).getHours(); return SLOTS.find(([, , a, b]) => h >= a && h < b)[0]; };

// ── 공통: 여러 개 고르기 버튼 ──
const multi = (key, opts, cur) => `<div class="choices two">${opts.map(([v, l]) => { const on = cur.includes(v);
  return `<button type="button" class="choice" data-multi="${key}" data-v="${v}" aria-pressed="${on}"><i class="material-icons">${on ? 'check_box' : 'check_box_outline_blank'}</i>${l}</button>`; }).join('')}</div>`;
function wire(body, d, extra) {
  body.onclick = e => {
    const o = e.target.closest('[data-one]');
    if (o) {
      d[o.dataset.one] = o.dataset.v;
      o.parentElement.querySelectorAll('.choice').forEach(x => {
        const on = x === o; x.setAttribute('aria-pressed', on);
        const ic = x.querySelector('.material-icons'); if (ic) ic.textContent = on ? 'radio_button_checked' : 'radio_button_unchecked';
      });
      return;
    }
    const m = e.target.closest('[data-multi]');
    if (m) {
      const k = m.dataset.multi, v = m.dataset.v;
      d[k] = d[k].includes(v) ? d[k].filter(x => x !== v) : [...d[k], v];
      const on = d[k].includes(v);
      m.setAttribute('aria-pressed', on); m.querySelector('.material-icons').textContent = on ? 'check_box' : 'check_box_outline_blank';
      return;
    }
    extra?.(e);
  };
}
function delBtn(rec) { return rec ? '<div class="q"><button type="button" class="btn ghost" id="tDel"><i class="material-icons">delete</i>이 기록 지우기</button></div>' : ''; }
function delWire(e, d, state, close, done) {
  const del = e.target.closest('#tDel');
  if (!del) return;
  if (!state.sure) { state.sure = true; del.classList.replace('ghost', 'danger'); del.innerHTML = '<i class="material-icons">delete</i>한 번 더 누르면 지워져요'; return; }
  saveAll(getAll().filter(r => r.id !== d.id)); close(); done?.();
}
function saveRec(d, body) {
  const t = new Date(body.querySelector('#tTime').value).getTime();
  if (Number.isFinite(t)) d.time = Math.min(t, Date.now() + 60e3);
  const list = getAll(), i = list.findIndex(r => r.id === d.id);
  if (i >= 0) list[i] = d; else list.push(d);
  saveAll(list);
}

export function openUrine(rec, done, preset) {
  const now = Date.now();
  const d = rec ? { ...rec, tags: [...(rec.tags || [])] } : { id: String(now), time: now, kind: 'u', vol: '180', tags: [], wake: guessWhen(now), ...(preset || {}) };
  const st = { sure: false };
  useSheet({
    icon: 'wc', title: rec ? '소변 기록 고치기' : '소변 기록', use: '본 그대로 눌러 주세요. 모르면 그냥 두세요.',
    body: `
      <div class="q"><h3>양이 얼마나 됐나요?</h3><p class="hint">종이컵 1컵이 약 180mL예요. 정확히 재려면 계량컵에 받아 보세요.</p>${oneOf('vol', AMOUNT, d.vol == null ? '' : String(d.vol), 'two')}</div>
      <div class="q"><h3>언제였나요?</h3>${oneOf('wake', U_WHEN, d.wake)}</div>
      <div class="q"><h3>불편한 점</h3><p class="hint">있으면 눌러 주세요. 여러 개 골라도 돼요.</p>${multi('tags', U_TAGS, d.tags)}</div>
      <div class="q"><h3>시각</h3><label class="numbox"><input type="datetime-local" id="tTime" value="${toInput(d.time)}"></label></div>${delBtn(rec)}`,
    onDraw: (body, { close }) => wire(body, d, e => delWire(e, d, st, close, done)),
    onSave: ({ close, body }) => {
      saveRec(d, body); close(); done?.(d);
      if (d.tags.includes('blood')) setTimeout(() => alertSheet('blood-u'), 300);
    },
  });
}

export function openStool(rec, done) {
  const now = Date.now();
  const d = rec ? { ...rec, tags: [...(rec.tags || [])] } : { id: String(now), time: now, kind: 's', type: '4', tags: [], sit: '5' };
  const st = { sure: false };
  const pics = [1, 2, 3, 4, 5, 6, 7].map(t => `<button type="button" class="choice bschoice" data-one="type" data-v="${t}" aria-pressed="${String(d.type) === String(t)}">
      ${stoolSvg(t)}<span class="bsn"><b>${t}형 · ${BRISTOL[t][0]}</b><small>${BRISTOL[t][1]}</small></span></button>`).join('')
    + `<button type="button" class="choice" data-one="type" data-v="0" aria-pressed="${String(d.type) === '0'}"><i class="material-icons">${String(d.type) === '0' ? 'radio_button_checked' : 'radio_button_unchecked'}</i>앉아 있었는데 못 봤어요</button>`;
  useSheet({
    icon: 'event_available', title: rec ? '변 기록 고치기' : '변 기록', use: '가장 비슷한 모양을 골라 주세요.',
    body: `
      <div class="q"><h3>모양</h3><div class="choices bslist">${pics}</div></div>
      <div class="q"><h3>불편한 점</h3><p class="hint">있으면 눌러 주세요.</p>${multi('tags', S_TAGS, d.tags)}</div>
      <div class="q"><h3>변기에 앉아 있던 시간</h3>${oneOf('sit', SIT, String(d.sit), 'three')}</div>
      <div class="q"><h3>시각</h3><label class="numbox"><input type="datetime-local" id="tTime" value="${toInput(d.time)}"></label></div>${delBtn(rec)}`,
    onDraw: (body, { close }) => wire(body, d, e => delWire(e, d, st, close, done)),
    onSave: ({ close, body }) => {
      saveRec(d, body); close(); done?.(d);
      if (d.tags.includes('blood') || d.tags.includes('black')) setTimeout(() => alertSheet(d.tags.includes('black') ? 'black' : 'blood-s'), 300);
    },
  });
}

// 위험 신호를 기록하면 바로 알려 준다
function alertSheet(kind) {
  const T = {
    'blood-u': ['소변에 피가 보였어요', '소변에 피가 섞이면 방광·콩팥의 염증이나 돌, 드물게 종양 때문일 수 있어요. 한 번이라도 보였다면, 아프지 않아도 꼭 비뇨의학과 진료를 받으세요.'],
    'blood-s': ['변에 피가 보였어요', '치질이 가장 흔하지만, 장의 염증이나 용종·암일 수도 있어요. 피가 계속 보이거나, 변 모양이 바뀌었거나, 몸무게가 빠지면 꼭 진료를 받으세요. 피를 묽게 하는 약을 드시면 더 빨리 알려 주세요.'],
    black: ['까만 변이었어요', '김처럼 까맣고 끈적한 변은 위나 십이지장에서 피가 날 때 나올 수 있어요. 어지럽거나 숨이 차면 바로 응급실로 가세요. 철분제·숯·김을 많이 먹은 뒤라면 그럴 수도 있어요.'],
  }[kind];
  useSheet({ icon: 'warning', title: T[0], use: '참고용 안내예요', body: `<div class="card finding l2"><p>${T[1]}</p></div>`, save: '<i class="material-icons">check</i>알겠어요', onSave: ({ close }) => close() });
}

// ── 국제 전립선 증상 점수 (IPSS) ──
const FREQ6 = [['0', '전혀 없어요'], ['1', '5번 중 1번 안 됨'], ['2', '절반 안 됨'], ['3', '절반쯤'], ['4', '절반 넘게'], ['5', '거의 늘']];
const IPSS_Q = [
  ['q1', '소변을 다 본 뒤에도 덜 본 느낌이 있었던 적이', FREQ6, 'v'],
  ['q2', '소변을 보고 2시간 안에 또 봐야 했던 적이', FREQ6, 's'],
  ['q3', '소변 줄기가 끊겼다 다시 나온 적이', FREQ6, 'v'],
  ['q4', '소변을 참기 힘들었던 적이', FREQ6, 's'],
  ['q5', '소변 줄기가 약했던 적이', FREQ6, 'v'],
  ['q6', '소변을 보려고 힘을 줘야 했던 적이', FREQ6, 'v'],
  ['q7', '밤에 자다가 소변 보러 일어난 횟수는 보통', [['0', '없어요'], ['1', '1번'], ['2', '2번'], ['3', '3번'], ['4', '4번'], ['5', '5번 이상']], 's'],
];
const QOL = [['0', '아주 좋아요'], ['1', '좋아요'], ['2', '대체로 괜찮아요'], ['3', '반반이에요'], ['4', '대체로 불만이에요'], ['5', '괴로워요'], ['6', '아주 괴로워요']];
function openIpss(done) {
  const d = {};
  useSheet({
    icon: 'quiz', title: '전립선 증상 점수', use: '지난 한 달을 떠올리며 골라 주세요 (8문항)',
    body: IPSS_Q.map(([k, q, opts], i) => `<div class="q"><h3>${i + 1}. ${q}</h3>${oneOf(k, opts, null, 'two')}</div>`).join('')
      + `<div class="q"><h3>8. 지금 소변 상태로 평생 지내야 한다면 기분이 어떨까요?</h3>${oneOf('qol', QOL, null, 'two')}</div>
      <p class="fine">남녀 모두 쓸 수 있는 질문이에요. 이름에 "전립선"이 들어가지만 방광 증상 전체를 봐요.</p>`,
    onDraw: body => wire(body, d),
    onSave: ({ close, fail }) => {
      const miss = [...IPSS_Q.map(x => x[0]), 'qol'].filter(k => d[k] == null);
      if (miss.length) return fail(`아직 고르지 않은 질문이 ${miss.length}개 있어요.`);
      const sc = k => Number(d[k]);
      const score = IPSS_Q.reduce((s, [k]) => s + sc(k), 0);
      const vsum = IPSS_Q.filter(q => q[3] === 'v').reduce((s, [k]) => s + sc(k), 0), ssum = IPSS_Q.filter(q => q[3] === 's').reduce((s, [k]) => s + sc(k), 0);
      const list = getAll(); list.push({ id: String(Date.now()), time: Date.now(), kind: 'ipss', score, v: vsum, s: ssum, qol: sc('qol'), a: d });
      saveAll(list); close(); done?.();
    },
  });
}
const ipssLevel = sc => (sc >= 20 ? { lv: 2, name: '심함' } : sc >= 8 ? { lv: 1, name: '중간' } : { lv: 0, name: '가벼움' });

// ── 소변 분석 ──
function urineStats(list) {
  const us = list.filter(r => r.kind === 'u');
  // 최근 기록이 있는 하루들 중 마지막 3일 (일지를 시작했으면 그 3일)
  const diary = getKey(KD, null);
  const byDay = new Map();
  us.forEach(r => { const k = uDay(r); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(r); });
  let keys = [...byDay.keys()].sort();
  if (diary) keys = keys.filter(k => k >= diary.start).slice(0, 3);
  else keys = keys.slice(-3);
  const today = uDay({ time: Date.now(), wake: 'day' });
  const done = keys.filter(k => k < today);
  const days = (done.length ? done : keys).map(k => {
    const rs = byDay.get(k);
    const voids = rs.filter(r => r.vol !== '0' && r.vol !== 0);
    const fails = rs.filter(r => String(r.vol) === '0');
    const known = voids.every(r => r.vol !== '' && r.vol != null);
    const sum = f => f.reduce((s, r) => s + Number(r.vol || 0), 0);
    const nightVol = sum(voids.filter(r => r.wake !== 'day')), total = sum(voids);
    return { k, n: voids.length, dayN: voids.filter(r => r.wake === 'day').length, night: rs.filter(r => r.wake === 'night').length, fails: fails.length,
      known, total: known ? total : null, npi: known && total ? nightVol / total : null, max: known ? Math.max(0, ...voids.map(r => Number(r.vol))) : null };
  });
  const avg = f => days.length ? days.reduce((s, d) => s + f(d), 0) / days.length : 0;
  const recent = us.filter(r => r.time > Date.now() - 30 * 864e5);
  const ratio = pred => (recent.length ? recent.filter(pred).length / recent.length : 0);
  // 시간대별 어려움 (안 나옴 + 배출 불편)
  const hard = r => String(r.vol) === '0' || (r.tags || []).some(t => VOID_TROUBLE.includes(t));
  const slots = SLOTS.map(([id, name]) => { const rs = recent.filter(r => slotOf(r.time) === id); return { id, name, n: rs.length, hard: rs.filter(hard).length }; });
  return { us, recent, days, dayN: avg(d => d.dayN), night: avg(d => d.night), fails: recent.filter(r => String(r.vol) === '0').length,
    vRatio: ratio(hard), uRatio: ratio(r => (r.tags || []).includes('urg')), leak: recent.some(r => (r.tags || []).includes('leak')),
    pain: recent.filter(r => (r.tags || []).includes('pain')).length, blood: recent.some(r => (r.tags || []).includes('blood')), slots };
}

function urineFindings(S) {
  const prof = getProfile() || {}, senior = prof.age === 'senior';
  const out = [];
  const npiCut = senior ? 0.33 : 0.2;
  const npis = S.days.filter(d => d.npi != null), totals = S.days.filter(d => d.total != null), maxes = S.days.filter(d => d.max != null);
  if (S.blood) out.push([2, '소변에 피가 보였어요', '방광·콩팥 염증, 돌, 드물게 종양 때문일 수 있어요.', '아프지 않아도 꼭 비뇨의학과 진료를 받으세요.']);
  if (S.pain >= 2) out.push([2, '소변 볼 때 아픈 날이 있어요', '방광염 같은 염증일 수 있어요. 열이 나거나 옆구리가 아프면 더 서둘러야 해요.', '진료를 받아 소변 검사를 해 보세요.']);
  // 저녁에 유독 잘 안 나옴
  const ev = S.slots.find(s => s.id === 'pm'), others = S.slots.filter(s => s.id !== 'pm');
  const oN = others.reduce((s, x) => s + x.n, 0), oH = others.reduce((s, x) => s + x.hard, 0);
  if (ev.n >= 3 && ev.hard / ev.n >= 0.4 && ev.hard / ev.n >= 1.5 * (oN ? oH / oN : 0)) {
    const evMeds = getMeds().filter(m => (m.times || []).some(t => hm2h(t) >= 17)).map(m => m.name);
    out.push([1, '저녁에 유독 잘 안 나와요', `저녁(5~10시)에 본 ${ev.n}번 중 ${ev.hard}번이 안 나오거나 힘들었어요. 다른 때는 ${oN ? Math.round((oH / oN) * 100) : 0}%예요. 이런 "시간대 모양"은 진료 때 아주 중요한 단서예요.`
      + `<br><br>생각해 볼 이유:<br>· 저녁·자기 전에 먹는 약 중 콧물·감기약, 일부 수면제·신경통약·근육 이완제는 방광이 짜는 힘을 약하게 할 수 있어요.${evMeds.length ? ` (저녁에 드시는 약: ${evMeds.map(n => `<b>${String(n).replace(/[<>&]/g, '')}</b>`).join(', ')})` : ''}`
      + '<br>· 뇌졸중 뒤에는 방광을 다스리는 신경이 약해져 소변 보기가 들쭉날쭉할 수 있어요.<br>· 남성이라면 전립선이 커져 있으면 피곤하거나 추울 때 더 잘 안 나와요.',
      '진료 때 이 일지를 보여 주세요. 병원에서 소변을 본 뒤 방광에 남은 양(잔뇨)을 초음파로 쉽게 재 볼 수 있어요. 그동안은 "두 번 누기"(다 본 뒤 1~2분 있다가 한 번 더 누기)와 앉아서 누기를 해 보세요.']);
  }
  if (S.night >= 2) {
    const np = npis.length ? npis.reduce((s, d) => s + d.npi, 0) / npis.length : null;
    const poly = np != null && np > npiCut;
    out.push([1, `밤에 평균 ${S.night.toFixed(1)}번 깨서 소변을 봐요`, (poly ? `밤과 아침 첫 소변이 하루 소변의 ${Math.round(np * 100)}%예요. ${senior ? '33%' : '20%'}가 넘으면 <b>밤에 소변이 많이 만들어지는 경우(야간 다뇨)</b>예요. 저녁에 물·국·과일을 많이 먹을 때, 다리가 붓는 사람(누우면 다리 물이 몸으로 돌아옴), 심장이 약할 때, <b>수면무호흡</b>이 있을 때 흔해요.`
      : np != null ? `밤 소변 비율은 ${Math.round(np * 100)}%로 많지 않아요. 그렇다면 방광이 작게 차도 깨는 경우일 수 있어요 (전립선·과민성 방광).` : '양을 적어 주시면 "밤에 소변이 많이 만들어지는지"도 알려 드려요.'),
      '잠자기 2시간 전부터는 물을 조금만 마시고, 낮에 충분히 드세요. 자다가 화장실 갈 때 넘어지지 않게 불을 켜 두세요. 밤에 2번 넘게 깨는 게 계속되면 진료 때 이야기해 주세요.']);
  } else if (S.days.length) out.push([0, `밤에 깨는 횟수 ${S.night.toFixed(1)}번`, '밤에 1번 정도는 나이 들면 흔해요.', '']);
  if (S.dayN >= 8) out.push([1, `낮에 하루 ${S.dayN.toFixed(1)}번 봐요`, '깨어 있을 때 8번 넘게 보면 "자주 본다(빈뇨)"고 해요.' + (maxes.length && Math.max(...maxes.map(d => d.max)) < 250 ? ' 한 번에 나오는 양도 적어서, 방광이 조금만 차도 마려운 경우(과민성 방광)일 수 있어요.' : ''), '커피·녹차·술을 줄여 보세요. 진료 때 일지를 보여 주면 약으로 좋아질 수 있어요.']);
  if (totals.length) {
    const tot = Math.round(totals.reduce((s, d) => s + d.total, 0) / totals.length);
    if (tot > 3000) out.push([1, `하루 소변이 많아요 (약 ${tot}mL)`, '하루 3L가 넘으면 혈당이 높거나, 물을 아주 많이 마실 때 그래요.', '혈당을 재 보고, 진료 때 이야기해 주세요.']);
    else if (tot < 800) out.push([1, `하루 소변이 적어요 (약 ${tot}mL)`, '물을 적게 마시면 소변이 진해지고, 변비·어지러움·방광염이 잘 생겨요.', '심장·콩팥 때문에 물을 줄이라는 말을 듣지 않았다면, 낮에 물을 조금씩 자주 드세요.']);
  }
  if (S.recent.length >= 5 && S.vRatio >= 0.3 && !out.some(o => o[1].startsWith('저녁'))) out.push([1, '소변 보기가 힘든 때가 많아요', `최근 기록의 ${Math.round(S.vRatio * 100)}%에서 시작이 어렵거나, 줄기가 약하거나, 덜 본 느낌이 있었어요. 남성이라면 전립선이 커졌을 때, 뇌졸중 뒤에는 방광 신경이 약해졌을 때 흔해요.`, '진료 때 일지를 보여 주세요. 둘 다 약으로 좋아지는 경우가 많아요. "두 번 누기"도 해 보세요.']);
  if (S.recent.length >= 5 && (S.uRatio >= 0.3 || S.leak)) out.push([1, '급하게 마렵거나 샌 적이 있어요', '방광이 다 차기 전에 갑자기 오그라드는 경우(과민성 방광)에 흔해요. 뇌졸중 뒤에도 자주 생겨요.', '정해진 시간마다 미리 화장실에 가 보세요. 진료 때 이야기하면 약이나 방광 훈련으로 좋아질 수 있어요.']);
  return out;
}

// ── 대변 분석 (로마 IV 기능성 변비 기준) ──
function stoolStats(list) {
  const ss = list.filter(r => r.kind === 's' && r.time > Date.now() - 28 * 864e5);
  const bm = ss.filter(r => Number(r.type) > 0);
  const span = ss.length ? Math.max(7, (Date.now() - ss[0].time) / 864e5) : 0;
  const perWeek = span ? (bm.length / span) * 7 : 0;
  const has = t => r => (r.tags || []).includes(t);
  const pct = f => (bm.length ? bm.filter(f).length / bm.length : 0);
  const crit = [
    ['힘을 많이 줌', pct(has('strain')), '변 볼 때 4번 중 1번 넘게'],
    ['딱딱한 변 (1~2형)', pct(r => Number(r.type) <= 2), '4번 중 1번 넘게'],
    ['다 못 본 느낌', pct(has('incomp')), '4번 중 1번 넘게'],
    ['막힌 느낌', pct(has('block')), '4번 중 1번 넘게'],
    ['손·자세로 도움', pct(has('manual')), '4번 중 1번 넘게'],
  ].map(([n, v, std]) => ({ n, v, std, met: v >= 0.25 }));
  crit.push({ n: '일주일에 본 횟수', v: perWeek, std: '3번보다 적으면', met: span >= 7 && perWeek < 3, wk: true });
  const met = crit.filter(c => c.met).length;
  const loose = pct(r => Number(r.type) >= 6);
  const slots = SLOTS.map(([id, name]) => { const rs = bm.filter(r => slotOf(r.time) === id); return { id, name, n: rs.length, easy: rs.filter(r => [3, 4, 5].includes(Number(r.type)) && !has('strain')(r)).length }; });
  return { ss, bm, span, perWeek, crit, met, loose, slots, longSit: ss.filter(r => String(r.sit) === '15').length,
    blood: ss.some(has('blood')), black: ss.some(has('black')), strainN: bm.filter(has('strain')).length };
}

// ── 화면 ──
export function drawToilet(box) {
  const list = getAll(), S = urineStats(list), T = stoolStats(list);
  const todayKey = dayKey(), isToday = r => dayKey(new Date(r.time)) === todayKey;
  const tu = list.filter(r => r.kind === 'u' && isToday(r)), ts = list.filter(r => r.kind === 's' && isToday(r) && Number(r.type) > 0);
  const diary = getKey(KD, null);
  const prof = getProfile() || {};

  let h = `<div class="hero glass"><div class="label">오늘</div>
    <div class="tlsum"><div><b>${tu.filter(r => String(r.vol) !== '0').length}</b><span>소변</span></div><div><b>${tu.filter(r => r.wake === 'night').length}</b><span>밤에 깸</span></div><div><b>${ts.length}</b><span>대변</span></div></div></div>
    <button class="btn big primary" data-t="u"><i class="material-icons">wc</i>소변 봤어요</button>
    <button class="btn big" data-t="fail"><i class="material-icons">block</i>소변이 안 나왔어요 <small class="btn-sub">나올 듯 말 듯</small></button>
    <button class="btn big" data-t="s"><i class="material-icons">event_available</i>대변 봤어요</button>`;

  // ── 소변 ──
  h += `<h2 class="sub">소변 · 배뇨 일지</h2>`;
  if (!diary) {
    h += `<div class="card glass"><p>비뇨의학과에서 가장 먼저 하는 방법이에요. <b>3일 동안</b> 화장실 갈 때마다 위 버튼을 눌러 주세요. 밤에 깬 횟수, 밤 소변 비율, 시간대별로 잘 안 나오는 때를 알려 드려요.</p>
      <button class="btn" data-t="dstart"><i class="material-icons">play_arrow</i>3일 일지 시작하기</button>
      <p class="fine" style="margin:8px 0 0">잠자는 시간: ${sets().bed} ~ ${sets().wake} <button class="linkbtn" data-t="sleep">바꾸기</button></p></div>`;
  } else {
    const idx = Math.round((new Date(uDay({ time: Date.now(), wake: 'day' }) + 'T12:00') - new Date(diary.start + 'T12:00')) / 864e5) + 1;
    const over = idx > 3, dayN = Math.min(3, idx);
    h += `<div class="card glass"><div class="label">${over ? '3일 일지를 마쳤어요' : `3일 일지 · ${Math.max(1, dayN)}일째`}</div>
      <div class="ddays">${[1, 2, 3].map(i => `<span class="${i < dayN || over ? 'on' : i === dayN ? 'now' : ''}">${i}일</span>`).join('')}</div>
      <p class="fine" style="margin:8px 0 0">${over ? '아래 결과를 진료 때 보여 주세요.' : '자다가 깨서 볼 때도, 아침 첫 소변도 꼭 눌러 주세요.'} 잠자는 시간: ${sets().bed} ~ ${sets().wake} <button class="linkbtn" data-t="sleep">바꾸기</button></p>
      <button class="btn ghost" data-t="dstop"><i class="material-icons">${over ? 'restart_alt' : 'stop_circle'}</i>${over ? '일지 다시 하기' : '일지 그만하기'}</button></div>`;
  }
  if (S.days.length) {
    h += `<div class="card"><table class="bptab tltab"><tr><th></th>${S.days.map(d => `<td>${d.k.slice(5).replace('-', '/')}</td>`).join('')}</tr>
      <tr><th>낮에 본 횟수</th>${S.days.map(d => `<td>${d.dayN}</td>`).join('')}</tr>
      <tr><th>밤에 깸</th>${S.days.map(d => `<td class="${d.night >= 2 ? 'bad' : ''}">${d.night}</td>`).join('')}</tr>
      <tr><th>안 나옴</th>${S.days.map(d => `<td class="${d.fails ? 'bad' : ''}">${d.fails}</td>`).join('')}</tr>
      <tr><th>하루 양</th>${S.days.map(d => `<td>${d.total != null ? `${(d.total / 1000).toFixed(1)}L` : '–'}</td>`).join('')}</tr>
      <tr><th>밤 소변 비율</th>${S.days.map(d => `<td>${d.npi != null ? `${Math.round(d.npi * 100)}%` : '–'}</td>`).join('')}</tr></table>
      <p class="fine" style="margin:8px 0 0">하루는 아침에 일어난 때부터 다음 날 일어날 때까지예요. 아침 첫 소변은 지난밤 몫으로 세요.</p></div>`;
  }
  if (S.recent.length >= 3) {
    h += `<div class="card"><div class="label">시간대별로 보면 (최근 30일)</div><div class="slotbars">${S.slots.filter(s => s.id !== 'dawn' || s.n).map(s => {
      const p = s.n ? s.hard / s.n : 0;
      return `<div class="slotbar"><span>${s.name}</span><i><em style="width:${Math.round(p * 100)}%" class="${p >= 0.4 ? 'hi' : ''}"></em></i><b>${s.n ? `${s.hard}/${s.n}` : '–'}</b></div>`;
    }).join('')}</div><p class="fine" style="margin:8px 0 0">막대: 안 나왔거나 힘들었던 비율</p></div>`;
  }
  h += urineFindings(S).map(([lv, t, p, a]) => `<div class="card finding l${lv}"><h3>${t}</h3><p>${p}</p>${a ? `<p class="act">${a}</p>` : ''}</div>`).join('');
  const ip = list.filter(r => r.kind === 'ipss').pop();
  if (ip) {
    const L = ipssLevel(ip.score);
    h += `<div class="card finding l${L.lv}"><h3>전립선 증상 점수 ${ip.score}점 · ${L.name}</h3>
      <p>${when(ip.time)} · 0~7 가벼움, 8~19 중간, 20~35 심함. ${ip.v >= ip.s ? `잘 안 나오는 쪽(배출) 점수 ${ip.v}가 자주·급한 쪽(저장) ${ip.s}보다 커요.` : `자주·급한 쪽(저장) 점수 ${ip.s}가 잘 안 나오는 쪽(배출) ${ip.v}보다 커요.`} 삶의 질 ${ip.qol}/6.</p>
      <p class="act">${L.lv >= 1 ? '중간 이상이면 비뇨의학과 진료를 권해요. 이 점수와 일지를 함께 보여 주세요.' : '좋아요. 증상이 바뀌면 다시 해 보세요.'}</p></div>`;
  }
  h += `<button class="btn" data-t="ipss"><i class="material-icons">quiz</i>${ip ? '전립선 증상 점수 다시 하기' : '전립선 증상 점수 (8문항)'} <small class="btn-sub">병원에서 쓰는 질문</small></button>
    <p class="notice"><i class="material-icons">emergency</i>소변이 <b>전혀</b> 안 나오고 아랫배가 땡땡하게 부풀며 아프면 "급성 요폐"예요. 바로 응급실로 가세요.</p>`;

  // ── 대변 ──
  h += `<h2 class="sub">대변 · 변비 점검</h2>`;
  if (T.bm.length) {
    const dist = [1, 2, 3, 4, 5, 6, 7].map(t => T.bm.filter(r => Number(r.type) === t).length);
    h += `<div class="card"><div class="label">최근 4주 모양 (${T.bm.length}번)</div><div class="bsdist">${dist.map((n, i) => `<div class="bsd ${BRISTOL[i + 1][2]}"><i style="height:${T.bm.length ? Math.max(4, (n / Math.max(...dist)) * 60) : 4}px"></i><b>${i + 1}</b><small>${n}</small></div>`).join('')}</div>
      <p class="fine" style="margin:6px 0 0">1~2형 딱딱함 · 3~5형 좋음 · 6~7형 묽음</p></div>`;
  }
  if (T.ss.length >= 4) {
    const enough = T.span >= 7 && T.bm.length >= 3;
    h += `<div class="card finding l${!enough ? 0 : T.met >= 2 ? 1 : 0}"><h3>${!enough ? '기록이 더 필요해요' : T.met >= 2 ? '기능성 변비 기준에 맞아요' : '변비 기준에는 맞지 않아요'}</h3>
      <p>세계 소화기 학회의 변비 기준(로마 기준)이에요. 아래 6개 중 <b>2개 이상</b>이면 변비예요.${enough ? ` 지금은 <b>${T.met}개</b>예요.` : ' 1주 넘게 기록하면 판정해 드려요.'}</p>
      <div class="crits">${T.crit.map(c => `<div class="crit ${!enough ? '' : c.met ? 'no' : 'ok'}"><span class="cn">${c.n}</span><b>${c.wk ? `${c.v.toFixed(1)}번` : `${Math.round(c.v * 100)}%`}</b><span class="cs">${c.std}</span><i class="material-icons">${!enough ? 'remove' : c.met ? 'error' : 'check_circle'}</i></div>`).join('')}</div>
      ${enough && T.met >= 2 ? '<p class="act">3개월 넘게 이런 상태라면 기능성 변비예요. 아래 방법을 2~4주 해 보고, 그래도 힘들면 진료를 받아 보세요. 드시는 약(철분제·칼슘, 일부 혈압약·진통제·우울증약)이 원인일 수도 있으니 약 목록도 함께 보여 주세요.</p>' : ''}
      ${enough && T.loose >= 0.25 ? '<p class="act">묽은 변(6~7형)도 자주 있어요. 변비와 설사가 번갈아 오면 과민성 장 증상일 수 있어요.</p>' : ''}</div>`;
  }
  const best = T.slots.filter(s => s.n >= 2 && s.easy >= 1).sort((a, b) => b.easy / b.n - a.easy / a.n || b.n - a.n)[0];
  h += `<div class="card finding l0"><h3>언제, 어떻게 보면 좋을까요</h3>
    <p>${best ? `내 기록에서는 <b>${best.name}</b>에 가장 수월했어요 (${best.n}번 중 ${best.easy}번 편하게). ` : ''}일반적으로는 <b>아침 식사 뒤 30분 안</b>이 가장 좋아요. 밥을 먹으면 장이 저절로 크게 움직이거든요. 신호가 오면 미루지 말고 바로 가세요.</p>
    <p class="act">· 발밑에 낮은 받침대를 놓아 무릎을 엉덩이보다 높게, 상체는 앞으로 살짝 숙여요<br>· 10분 넘게 앉아 있지 않아요. 안 나오면 일어났다가 다음 신호 때 다시 가요<br>· 물을 하루 6~8컵, 채소·과일·잡곡을 늘리고, 매일 조금이라도 걸어요</p></div>`;
  if (T.strainN || prof.stroke === 'yes') h += `<div class="card finding l1"><h3>세게 힘주지 마세요</h3><p>숨을 참고 세게 힘을 주면 혈압이 갑자기 크게 올라가요. ${prof.stroke === 'yes' ? '뇌졸중을 겪으신 분은 특히 조심해야 해요.' : '심장·혈관이 약한 분은 특히 조심해야 해요.'}</p><p class="act">숨을 참지 말고 "후—" 하고 내쉬면서 가볍게 힘주세요. 늘 세게 힘줘야 한다면 변을 부드럽게 하는 약을 진료 때 상의하세요.</p></div>`;
  if (T.longSit >= 2) h += `<p class="statnote"><i class="material-icons">timer</i><span>10분 넘게 앉아 있던 때가 ${T.longSit}번 있어요. 오래 앉아 힘주면 치질이 생기기 쉬워요.</span></p>`;
  if (T.blood || T.black) h += `<div class="card finding l2"><h3>${T.black ? '까만 변' : '변에 피'}를 기록했어요</h3><p>${T.black ? '위나 십이지장에서 피가 날 때 까만 변이 나올 수 있어요.' : '치질이 흔하지만 장 질환일 수도 있어요.'} 피가 섞이거나, 몸무게가 빠지거나, 50세 넘어 새로 변비가 생겼다면 대장 내시경이 필요할 수 있어요.</p><p class="act">진료를 받아 보세요.${T.black ? ' 어지럽거나 숨이 차면 바로 응급실로 가세요.' : ''}</p></div>`;

  // ── 기록 목록 ──
  const rows = [...list].filter(r => r.kind !== 'ipss').reverse().slice(0, 20);
  if (rows.length) {
    h += `<h2 class="sub">최근 기록</h2>` + rows.map(r => {
      if (r.kind === 'u') {
        const a = AMOUNT.find(x => x[0] === String(r.vol ?? ''));
        const bad = String(r.vol) === '0' || (r.tags || []).length;
        return `<button class="bprow" data-edit="${r.id}"><span class="dot ${(r.tags || []).includes('blood') ? 'd2' : bad ? 'd1' : 'd0'}"></span>
          <span class="bt"><b>소변 · ${a ? a[1] : '모름'}${r.wake === 'night' ? ' · 밤에 깸' : r.wake === 'morning' ? ' · 아침 첫' : ''}</b><small>${when(r.time)}${(r.tags || []).length ? ` · ${r.tags.map(t => U_TAGS.find(x => x[0] === t)?.[1]).filter(Boolean).join(', ')}` : ''}</small></span></button>`;
      }
      const t = Number(r.type);
      return `<button class="bprow" data-edit="${r.id}"><span class="dot ${(r.tags || []).some(x => x === 'blood' || x === 'black') ? 'd2' : t && BRISTOL[t][2] === 'ok' && !(r.tags || []).length ? 'd0' : 'd1'}"></span>
        <span class="bt"><b>대변 · ${t ? `${t}형 ${BRISTOL[t][0]}` : '못 봤어요'}</b><small>${when(r.time)}${(r.tags || []).length ? ` · ${r.tags.map(x => S_TAGS.find(y => y[0] === x)?.[1]).filter(Boolean).join(', ')}` : ''}</small></span></button>`;
    }).join('');
  }
  h += `<p class="fine">기록은 이 핸드폰에만 저장돼요. 하트로그는 참고용이에요. 진단은 의사와 상의하세요.</p>`;
  box.innerHTML = h;

  const redraw = () => drawToilet(box);
  box.onclick = e => {
    const b = e.target.closest('[data-t]');
    if (b) {
      const k = b.dataset.t;
      if (k === 'u') return openUrine(null, redraw);
      if (k === 'fail') return openUrine(null, redraw, { vol: '0', tags: ['hes'] });
      if (k === 's') return openStool(null, redraw);
      if (k === 'ipss') return openIpss(redraw);
      if (k === 'dstart') { setKey(KD, { start: uDay({ time: Date.now(), wake: 'day' }) }); return redraw(); }
      if (k === 'dstop') { setKey(KD, null); return redraw(); }
      if (k === 'sleep') return openSleep(redraw);
    }
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const r = getAll().find(x => x.id === ed.dataset.edit);
      if (r) return r.kind === 'u' ? openUrine(r, redraw) : openStool(r, redraw);
    }
  };
}

function openSleep(done) {
  const s = sets();
  useSheet({
    icon: 'bedtime', title: '잠자는 시간', use: '"자다가 깨서"를 미리 골라 두는 데 써요',
    body: `<div class="q"><h3>보통 잠자리에 드는 시각</h3><label class="numbox"><input type="time" id="sBed" value="${s.bed}"></label></div>
      <div class="q"><h3>보통 일어나는 시각</h3><label class="numbox"><input type="time" id="sWake" value="${s.wake}"></label></div>`,
    onSave: ({ close, body }) => { setKey(KS, { bed: body.querySelector('#sBed').value || '23:00', wake: body.querySelector('#sWake').value || '07:00' }); close(); done?.(); },
  });
}

// 홈 화면 한 줄
export function toiletHomeRow(el) {
  if (!el) return;
  const list = getAll(), k = dayKey();
  const tu = list.filter(r => r.kind === 'u' && dayKey(new Date(r.time)) === k), ts = list.filter(r => r.kind === 's' && dayKey(new Date(r.time)) === k && Number(r.type) > 0);
  const last = list.filter(r => r.kind === 's' && Number(r.type) > 0).pop();
  const days = last ? Math.floor((Date.now() - last.time) / 864e5) : null;
  el.innerHTML = `<span class="ic"><i class="material-icons">wc</i></span>
    <span class="mt"><b>${tu.length || ts.length ? `오늘 소변 ${tu.filter(r => String(r.vol) !== '0').length}번 · 대변 ${ts.length}번` : '화장실 기록하기'}</b><small>${days != null && days >= 3 ? `대변을 ${days}일째 못 봤어요` : '소변·대변을 버튼 하나로 기록해요'}</small></span>
    <i class="material-icons go">chevron_right</i>`;
}
