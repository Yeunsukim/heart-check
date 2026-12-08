// 화면 이동과 그리기
import { judgePulse, limitsFor } from './signal.js?v=20261208p';
import { PulseMeter } from './pulse.js?v=20261208p';
import { getProfile, getRecords, addRecord, findRecord, clearRecords } from './store.js?v=20261208p';
import { drawProfilePage, openSheet, regionDone, profileForJudge } from './profile.js?v=20261208p';
import { enableReorder } from './reorder.js?v=20261208p';
import { drawSchedule, todaySummary, hmText } from './meds.js?v=20261208p';
import { drawPushCard, syncPush } from './push.js?v=20261208p';
import { drawGlu, drawGluLow, gluHomeRow, stopGluLow, gluLowClick } from './glucose.js?v=20261208p';
import { drawBreath, drawBreathRun, breathHomeRow, stopBreath, breathClick } from './breath.js?v=20261208p';
import { drawBp, drawBpRun, drawBpReport, bpHomeRow, stopBpRun, bpRunClick } from './bp.js?v=20261208p';
import { drawVessel, vesselHomeRow } from './vessel.js?v=20261208p';
import { drawToilet, toiletHomeRow } from './toilet.js?v=20261208p';
import { shapeCardHtml } from './pwave.js?v=20261208p';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── 검사 목록 (홈과 "검사" 메뉴가 같은 목록·같은 순서를 쓴다) ──
// [아이콘(고유 표시), 이름, 열 화면(없으면 준비 중), 한 줄 설명]
const TESTS = [
  ['favorite', '맥박·박자 검사', 'pulse-intro', '손가락을 카메라에 대고 1분'],
  ['medication', '약 먹기', 'schedule', '오늘 먹을 약과 알림'],
  ['bloodtype', '혈압 기록', 'bp', '혈압계 사진·말로 넣기, 병원용 요약'],
  ['timeline', '혈관 건강', 'vessel', '양팔 혈압 차이, 발목-팔 비율, 맥압, 혈압 목표'],
  ['water_drop', '혈당 기록', 'glu', '혈당계 사진 읽기, 음식 반응, 저혈당 도우미'],
  ['air', '호흡', 'breath', '호흡수, 한 숨에 길게 소리 내기, 숨 고르기 연습'],
  ['wc', '화장실 기록', 'toilet', '배뇨 일지, 변 모양, 전립선 증상 점수, 변비 기준'],
  ['accessibility_new', '기립 검사', '', '누웠다 일어설 때 맥박 변화'],
  ['monitor_weight', '몸무게', '', ''],
  ['edit_note', '증상 일기', '', ''],
  ['directions_walk', '6분 걷기', '', ''],
  ['touch_app', '손가락 두드리기', '', ''],
  ['face', '뇌졸중 경고 점검', '', ''],
  ['bedtime', '코골이·숨 멈춤', '', ''],
  ['hearing', '심장 소리 녹음', '', ''],
  ['sensors', '가슴+손가락 측정', '', ''],
  ['tag_faces', '얼굴로 맥박', '', ''],
  ['self_improvement', '균형 검사', '', ''],
];

const LEVEL = {
  '-1': { icon: 'refresh', title: '다시 재 주세요', sub: '신호가 깨끗하지 않아서 판정하지 않았어요.' },
  0: { icon: 'check_circle', title: '정상 범위예요', sub: '맥박 빠르기와 박자가 모두 괜찮아요.' },
  1: { icon: 'info', title: '조금 살펴볼 점이 있어요', sub: '급하지는 않아요. 아래 설명을 읽어 주세요.' },
  2: { icon: 'local_hospital', title: '병원 진료를 권해요', sub: '가까운 내과나 순환기내과(심장내과)에 가 보세요.' },
  3: { icon: 'warning', title: '빨리 진료를 받으세요', sub: '되도록 빨리 병원에 가세요. 아래 증상이 있으면 바로 119예요.' },
};

function findingText(f, rec) {
  const L = rec.limits || {};
  switch (f.key) {
    case 'af': return {
      t: '박자가 불규칙해요',
      p: '심장이 뛰는 간격이 고르지 않고 제멋대로예요. 이런 모양은 "심방세동"일 때 자주 보여요. 심방세동은 그냥 두면 뇌졸중 위험이 크게 높아지지만, 약으로 잘 관리할 수 있어요.',
      a: f.level >= 3
        ? '65세 이상이거나 고혈압·당뇨·뇌졸중 경험이 있으면 위험이 더 커요. 되도록 이번 주 안에 순환기내과에서 심전도 검사를 받으세요.'
        : '가까운 내과나 순환기내과에서 심전도 검사를 받아 보세요. 이 화면을 보여 주면 도움이 돼요.',
    };
    case 'afcheck': return {
      t: '박자가 불규칙해 보여요. 한 번 더 재 주세요',
      p: '이번 측정에서 맥박 간격이 고르지 않게 나왔어요. 하지만 손가락이 조금 움직이거나 빛이 약해도 이렇게 보일 수 있어서, 한 번만으로는 판단하지 않아요.',
      a: '5분쯤 편히 쉰 뒤 "다시 재기"를 눌러 주세요. 다시 재도 불규칙하면 진료 안내를 해 드려요.',
    };
    case 'ectopic': return {
      t: `가끔 박동이 일찍 뛰었어요 (${rec.ectopic}번)`,
      p: '맥박이 한 번 일찍 뛰고 잠깐 쉬는 모양이 보였어요. "조기수축"일 때 보이는 모양이에요. 건강한 사람에게도 흔하고 대부분 걱정하지 않아도 돼요.',
      a: f.level >= 2 ? '1분 동안 꽤 자주 나타났어요. 진료 때 이야기하고 심전도 검사를 받아 보세요.' : '두근거림이 자주 느껴지거나 어지러우면 진료 때 이야기해 주세요.',
    };
    case 'borderline': return {
      t: '박자가 조금 들쭉날쭉해요',
      p: '정상인지 아닌지 판단하기 애매한 정도예요. 숨 쉴 때 맥박이 조금씩 바뀌는 것은 정상이지만, 그보다 조금 커요.',
      a: '편히 5분 쉰 뒤 다시 재 보세요. 여러 번 반복되면 진료 때 이 기록을 보여 주세요.',
    };
    case 'fast': return {
      t: '맥박이 조금 빨라요',
      p: `나의 기준(분당 ${L.fast}회)보다 빨라요. 방금 움직였거나, 커피·긴장·열이 있으면 빨라질 수 있어요.`,
      a: '5분 쉬고 다시 재 보세요. 쉬어도 계속 빠르면 진료를 받아 보세요.',
    };
    case 'veryfast': return {
      t: '맥박이 매우 빨라요',
      p: `쉬고 있는데 분당 ${L.veryFast}회가 넘으면 진료가 필요해요.`,
      a: '두근거림, 어지러움, 숨참, 가슴 통증이 같이 있으면 바로 119에 전화하세요. 증상이 없어도 오늘 진료를 받으세요.',
    };
    case 'slow': return {
      t: '맥박이 조금 느려요',
      p: `나의 기준(분당 ${L.slow}회)보다 느려요. 어지러움이나 기운 없음이 없으면 대개 괜찮아요. 맥박을 느리게 하는 약을 먹고 있다면 그 영향일 수 있어요.`,
      a: '어지럽거나 쓰러질 것 같으면 진료를 받으세요. 약 때문이라면 처방한 의사에게 이 기록을 보여 주세요.',
    };
    case 'veryslow': return {
      t: '맥박이 매우 느려요',
      p: `분당 ${L.verySlow}회보다 느려요. 심장의 전기 신호가 늦게 전달되는 경우일 수 있어요.`,
      a: '어지러움, 쓰러짐, 숨참이 있으면 바로 119. 증상이 없어도 오늘 진료를 받아 보세요.',
    };
  }
  return { t: '', p: '', a: '' };
}

const RHYTHM = { regular: '고름', ectopic: '가끔 일찍 뛰는 박동', borderline: '조금 들쭉날쭉', irregular: '불규칙' };

// ── 화면 이동 ──
const SCREENS = ['home', 'tests', 'profile', 'pulse-intro', 'pulse-run', 'pulse-result', 'records', 'schedule', 'bp', 'bp-run', 'bp-report', 'glu', 'glu-low', 'breath', 'breath-run', 'vessel', 'toilet'];
let meter = null;
let shownRecord = null;

function route() {
  let name = location.hash.slice(1) || 'home';
  if (!SCREENS.includes(name)) name = 'home';
  // 맥박 검사는 "심장" 정보만 있으면 된다. 없으면 그 자리에서 심장 입력창만 띄운다
  if ((name === 'pulse-intro' || name === 'pulse-run') && !regionDone(getProfile(), 'heart')) {
    const back = location.hash;
    history.replaceState(null, '', '#home');
    name = 'home';
    openSheet('heart', {
      notice: '맥박 검사 전에 심장 정보를 먼저 골라 주세요. 저장하면 바로 검사 화면으로 가요.',
      onSaved: () => { location.hash = back === '#pulse-run' ? 'pulse-intro' : back.slice(1); },
    });
  }
  if (name !== 'pulse-run' && meter) { meter.stop(); meter = null; }
  if (name !== 'bp-run') stopBpRun();
  if (name !== 'glu-low') stopGluLow();
  if (name !== 'breath-run') stopBreath();
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === 's-' + name));
  // 아래 메뉴에서 지금 화면 표시
  const tab = name.startsWith('pulse') ? 'tests' : name.startsWith('bp') || name.startsWith('glu') || name.startsWith('breath') || name === 'vessel' || name === 'toilet' ? 'records' : name;
  document.querySelectorAll('.nav a').forEach(a => {
    const on = a.dataset.tab === tab;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  // 측정 중에는 메뉴를 숨기고 배경을 차분하게
  document.body.classList.toggle('running', name === 'pulse-run' || name === 'bp-run' || name === 'glu-low' || name === 'breath-run');
  document.body.classList.toggle('calm', name === 'pulse-run');
  window.scrollTo(0, 0);
  ({ home: drawHome, tests: drawTests, profile: drawProfile, 'pulse-run': startRun, 'pulse-result': drawResult, records: drawRecords, schedule: drawScheduleScreen,
    bp: () => drawBp($('#bpBox')), 'bp-run': () => drawBpRun($('#bpRunBox')), 'bp-report': () => drawBpReport($('#bpReportBox')),
    vessel: () => drawVessel($('#vsBox')), toilet: () => drawToilet($('#wcBox')),
    breath: () => drawBreath($('#brBox')), 'breath-run': () => drawBreathRun($('#brRunBox')),
    glu: () => drawGlu($('#gluBox')), 'glu-low': () => drawGluLow($('#gluLowBox')) })[name]?.();
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]');
  if (b) location.hash = b.dataset.go;
});

// ── 첫 화면 ──
function fmtTime(t) {
  const d = new Date(t), now = new Date();
  const same = d.toDateString() === now.toDateString();
  const hm = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return same ? `오늘 ${hm}` : `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
}

const heroGo = '<span class="hero-go"><i class="material-icons">touch_app</i>이 카드를 누르면 맥박 검사<i class="material-icons">chevron_right</i></span>';
const heartIcon = beat => `<div class="heartbeat" style="--beat:${beat}s"><i class="ring1"></i><i class="ring2"></i><div class="core"><i class="material-icons">favorite</i></div></div>`;

function drawHome() {
  const now = new Date();
  $('#today-date').textContent = now.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
  const recs = getRecords().filter(r => r.type === 'pulse');
  const good = recs.filter(r => !r.bad);
  const last = recs[recs.length - 1];
  const box = $('#today');
  if (!last) {
    box.innerHTML = `<div class="hero-empty">${heartIcon(1)}<div><div class="label">최근 맥박</div>
      <p>아직 기록이 없어요.<br>첫 검사를 해 볼까요?</p></div></div>${heroGo}`;
  } else {
    const lv = LEVEL[last.level];
    const hr = last.bad ? null : Math.round(last.hr);
    box.innerHTML = `<div class="label">최근 맥박 · ${esc(fmtTime(last.time))}</div>
      <div class="hero-top">
        <div class="hero-num">${hr ?? '--'}<small>회/분</small></div>
        ${heartIcon(hr ? (60 / hr).toFixed(2) : 1)}
      </div>
      ${good.length >= 2 ? '<div class="spark" id="spark"></div>' : ''}
      <span class="chip"><span class="dot d${last.level}"></span>${esc(lv.title)}</span>${heroGo}`;
    if (good.length >= 2) drawSpark($('#spark'), good.slice(-10));
  }
  // 오늘 약 요약 (약을 등록했을 때만)
  const ms = todaySummary(now), mt = $('#medToday');
  mt.hidden = !ms.total;
  if (ms.total) {
    const all = ms.done >= ms.total;
    mt.innerHTML = `<span class="ic"><i class="material-icons">${all ? 'task_alt' : 'medication'}</i></span>
      <span class="mt"><b>오늘 약 ${ms.done} / ${ms.total}</b><small>${all ? '오늘 약을 모두 먹었어요' : ms.next ? `다음 약 ${hmText(ms.next)}` : '아직 안 먹은 약이 있어요'}</small></span>
      <i class="material-icons go">chevron_right</i>`;
    mt.classList.toggle('alldone', all);
  }
  bpHomeRow($('#bpToday'));
  gluHomeRow($('#gluToday'));
  breathHomeRow($('#brToday'));
  toiletHomeRow($('#wcToday'));
  vesselHomeRow($('#vsToday'));
  $('#tiles').innerHTML = tilesHtml();
  orderHomeRows();
}

// 홈 위쪽 줄(약·혈압·혈당)도 검사 목록과 같은 순서로
const HOME_ROWS = { medication: '#medToday', bloodtype: '#bpToday', timeline: '#vsToday', water_drop: '#gluToday', air: '#brToday', wc: '#wcToday' };
function orderHomeRows() {
  let at = $('#today');
  for (const [id] of orderedTests()) {
    const el = HOME_ROWS[id] && $(HOME_ROWS[id]);
    if (el) { at.after(el); at = el; }
  }
}

// 검사 칸 그리기 (list=true면 "검사" 메뉴의 한 줄짜리 큰 목록)
function tilesHtml(list) {
  return orderedTests().map(([ic, name, href, desc]) => href
    ? `<div class="tile live" role="listitem" data-id="${ic}" data-href="${href}" tabindex="0" aria-label="${name} 열기"><span class="ic"><i class="material-icons">${ic}</i></span><span class="tn">${name}${list && desc ? `<small>${desc}</small>` : ''}</span><span class="soon">${list ? '열기' : '열림'}</span></div>`
    : `<div class="tile" role="listitem" data-id="${ic}" aria-disabled="true"><span class="ic"><i class="material-icons">${ic}</i></span><span class="tn">${name}</span><span class="soon">준비 중</span></div>`).join('');
}
function drawTests() { $('#testTiles').innerHTML = tilesHtml(true); }

// 검사 칸 순서: 내가 끌어서 바꾼 순서를 핸드폰에 저장
const ORDER_KEY = 'hc.tileOrder';
// 저장된 순서에 없는 새 검사: 열린 검사는 맨 앞, 준비 중은 맨 뒤
function orderedTests() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(ORDER_KEY)) || []; } catch {}
  const pos = t => { const i = saved.indexOf(t[0]); return i >= 0 ? i : t[2] ? -1 : 1e6; };
  return TESTS.map((t, i) => [t, i]).sort((a, b) => (pos(a[0]) - pos(b[0])) || (a[1] - b[1])).map(x => x[0]);
}
// 홈 목록과 "검사" 메뉴 목록 둘 다 순서 바꾸기
function makeSorter(box, btn, hint) {
  const sorter = enableReorder(box, '.tile', ids => {
    try { localStorage.setItem(ORDER_KEY, JSON.stringify(ids)); } catch {}
    orderHomeRows();
  }, on => {
    btn.classList.toggle('on', on);
    btn.innerHTML = on
      ? '<i class="material-icons">check</i><span>다 했어요</span>'
      : '<i class="material-icons">swap_vert</i><span>순서 바꾸기</span>';
    hint.querySelector('span').textContent = on
      ? '칸을 끌어서 원하는 자리에 놓으세요. 끝나면 \'다 했어요\'를 눌러요'
      : '\'순서 바꾸기\'를 누르거나 칸을 길게 누르면 옮길 수 있어요';
  });
  // 열린 검사 칸을 누르면 그 화면으로 (순서 바꾸는 중에는 열지 않는다)
  const openTile = t => { if (t?.dataset.href && !sorter.isEditing()) location.hash = t.dataset.href; };
  box.addEventListener('click', e => openTile(e.target.closest('.tile')));
  box.addEventListener('keydown', e => { if (e.key === 'Enter') openTile(e.target.closest('.tile')); });
  btn.addEventListener('click', () => sorter.setEditing(!sorter.isEditing()));
  addEventListener('hashchange', () => { if (sorter.isEditing()) sorter.setEditing(false); });
  return sorter;
}
const sorters = [makeSorter($('#tiles'), $('#sortBtn'), $('#sortHint')), makeSorter($('#testTiles'), $('#sortBtn2'), $('#sortHint2'))];
// 홈의 맥박 카드(뛰는 하트)를 누르면 맥박 검사
$('#today').addEventListener('keydown', e => { if (e.key === 'Enter') location.hash = 'pulse-intro'; });
$('#bpRunBox').addEventListener('click', e => bpRunClick(e, $('#bpRunBox')));
$('#gluLowBox').addEventListener('click', e => gluLowClick(e, $('#gluLowBox')));
$('#brBox').addEventListener('click', e => breathClick(e, $('#brBox')));
$('#brRunBox').addEventListener('click', e => breathClick(e, $('#brRunBox')));

// 홈 카드 안의 최근 맥박 곡선
function drawSpark(el, recs) {
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W) return;
    const v = recs.map(r => r.hr);
    const lo = Math.min(...v) - 6, hi = Math.max(...v) + 6;
    const x = i => 8 + (i / (v.length - 1)) * (W - 16);
    const y = h => H - 8 - ((h - lo) / (hi - lo)) * (H - 16);
    const pts = v.map((h, i) => `${x(i).toFixed(1)},${y(h).toFixed(1)}`);
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-label="최근 맥박 변화">
      <defs><linearGradient id="spf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF4F36" stop-opacity=".35"/><stop offset="1" stop-color="#FF4F36" stop-opacity="0"/></linearGradient></defs>
      <polygon points="${x(0)},${H} ${pts.join(' ')} ${x(v.length - 1)},${H}" fill="url(#spf)"/>
      <polyline points="${pts.join(' ')}" fill="none" stroke="#FF5A3E" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(v.length - 1)}" cy="${y(v[v.length - 1])}" r="6" fill="#fff" stroke="#FF4F36" stroke-width="3"/>
    </svg>`;
  };
  draw();
  new ResizeObserver(draw).observe(el);
}

// ── 아래 메뉴를 화면 맨 아래에 맞추기 ──
// 홈 화면 아이콘으로 연 아이폰 앱에서, 웹 화면이 실제 화면보다 짧게 잡혀
// 아래에 빈 띠가 생기는 경우가 있다. 그 높이를 재서 메뉴를 그만큼 내린다.
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;left:0;top:0;width:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
document.body.appendChild(probe);
export const screenInfo = {};
function fitNav() {
  const cs = getComputedStyle(probe);
  const safeTop = parseFloat(cs.paddingTop) || 0, safeBottom = parseFloat(cs.paddingBottom) || 0;
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const portrait = innerHeight >= innerWidth;
  const sh = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  let gap = 0;
  // 상태 표시줄 아래까지 화면을 쓰는 경우(safeTop > 0)에만, 화면과 웹 화면 높이 차이를 아래 틈으로 본다
  if (standalone && safeTop > 0) {
    gap = Math.round(sh - innerHeight);
    if (gap < 0 || gap > 150) gap = 0;
  }
  document.documentElement.style.setProperty('--navGap', gap + 'px');
  Object.assign(screenInfo, { standalone, screenH: sh, winH: innerHeight, vvH: Math.round(visualViewport?.height || 0), safeTop, safeBottom, gap });
  const d = document.getElementById('diag');
  if (d) d.textContent = diagText();
}
const diagText = () => {
  const s = screenInfo;
  return `화면 정보: ${s.standalone ? '앱' : '브라우저'} · 화면 ${s.screenH} · 창 ${s.winH} · 보이는 창 ${s.vvH} · 위 ${s.safeTop} · 아래 ${s.safeBottom} · 틈 ${s.gap}`;
};
fitNav();
addEventListener('resize', fitNav);
addEventListener('orientationchange', () => setTimeout(fitNav, 300));
addEventListener('pageshow', fitNav);

// 배경을 지나가는 심전도선 만들기
function buildEcg() {
  const beat = x => `L${x + 70} 100 Q${x + 82} 84 ${x + 94} 100 L${x + 108} 100 L${x + 116} 116 L${x + 128} 22 L${x + 140} 160 L${x + 150} 100 L${x + 182} 100 Q${x + 206} 70 ${x + 230} 100`;
  let d = 'M0 100';
  for (let x = 0; x < 1600; x += 320) d += ' ' + beat(x) + ` L${x + 320} 100`;
  $('#ecgBase').setAttribute('d', d);
  $('#ecgSweep').setAttribute('d', d);
}
buildEcg();

// ── 내 정보 ──
function drawProfile() {
  drawProfilePage($('#profileBox'), { onOpen: id => openSheet(id, { onSaved: drawProfile }) });
  // 아래 메뉴 위치 문제를 찾기 위한 임시 측정값 (문제가 풀리면 지운다)
  const d = document.createElement('p');
  d.id = 'diag'; d.className = 'diag'; d.textContent = diagText();
  $('#profileBox').appendChild(d);
}

// ── 측정 ──
const STATUS = {
  wait: '손가락으로 뒷면 카메라와 플래시를 살짝 덮어 주세요',
  settle: '좋아요. 그대로 가만히 있어 주세요',
  measure: '재는 중이에요. 움직이지 말고 편히 숨 쉬세요',
  lost: '손가락이 떨어졌어요. 다시 살짝 덮어 주세요',
};
let wave = [];
let lastStatus = '';
let lastTorch = false;

function startRun() {
  if (meter) { meter.stop(); meter = null; }
  wave = []; lastStatus = '';
  $('#runSecs').textContent = '60';
  $('#ringFg').style.strokeDashoffset = 553;
  $('#liveBpm').textContent = '--';
  $('#runNote').textContent = '';
  $('#runStatus').textContent = '카메라를 켜는 중이에요…';
  meter = new PulseMeter({
    video: $('#cam'),
    onStatus: s => {
      if (s === lastStatus) return;
      lastStatus = s;
      $('#runStatus').textContent = STATUS[s];
      if (s === 'lost' || s === 'wait') $('#liveBpm').textContent = '--';
    },
    onProgress: (p, left) => {
      $('#ringFg').style.strokeDashoffset = 553 * (1 - p);
      $('#runSecs').textContent = Math.ceil(left);
    },
    onSample: v => { wave.push(v); if (wave.length > 150) wave.shift(); },
    onBpm: b => {
      $('#liveBpm').textContent = b;
      const h = document.querySelector('.livebpm .beat');
      h.classList.remove('on'); void h.offsetWidth; h.classList.add('on');
    },
    onDone: (segs, shape) => {
      const m = meter; meter = null;
      showResult(segs, shape);
      void m;
    },
  });
  lastTorch = false;
  meter.start().then(info => {
    lastTorch = info.torch;
    $('#cam').hidden = !!info.fake;
    if (!info.torch) $('#runNote').textContent = '플래시를 켤 수 없는 핸드폰이에요. 밝은 곳에서 해 주세요.';
  }).catch(err => {
    meter = null;
    $('#runStatus').textContent = '카메라를 켤 수 없어요';
    $('#runNote').textContent = err && err.name === 'NotAllowedError'
      ? '카메라 사용을 허용해 주세요. 주소창 옆 자물쇠 모양을 누르면 바꿀 수 있어요.'
      : '이 브라우저에서는 카메라를 쓸 수 없어요. 크롬이나 사파리로 열어 주세요.';
  });
  requestAnimationFrame(drawWave);
}

// 흐르는 맥박선
function drawWave() {
  const cv = $('#waveCv');
  if (!document.getElementById('s-pulse-run').classList.contains('on')) return;
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  if (wave.length > 10) {
    // 1초 평균을 빼서 천천히 바뀌는 부분을 없애고 위아래를 맞춘다
    const avg = (arr, i, k) => { const a = arr.slice(Math.max(0, i - k), i + k + 1); return a.reduce((s, x) => s + x, 0) / a.length; };
    const d = wave.map((_, i) => avg(wave, i, 2) - avg(wave, i, 15));
    const mx = Math.max(...d.map(Math.abs)) || 1;
    c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = '#FF4F36';
    c.shadowColor = 'rgba(255,79,54,.6)'; c.shadowBlur = 12;
    c.beginPath();
    d.forEach((v, i) => {
      const x = (i / 149) * W, y = H / 2 - (v / mx) * (H * 0.38);
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    });
    c.stroke();
  }
  requestAnimationFrame(drawWave);
}

$('#stopRun').addEventListener('click', () => { if (meter) { meter.stop(); meter = null; } location.hash = 'pulse-intro'; });

function showResult(segs, shape) {
  const profile = profileForJudge(getProfile() || {});
  const j = judgePulse(segs, profile);
  // 불규칙이 처음 나오면 바로 진료 안내를 하지 않고 한 번 더 재서 확인한다.
  // 1시간 안에 잰 기록도 불규칙이었을 때만 진료 안내를 한다.
  if (j.rhythm === 'irregular') {
    const hourAgo = Date.now() - 60 * 60 * 1000;
    const again = getRecords().some(r => r.type === 'pulse' && r.time > hourAgo && r.rhythm === 'irregular');
    if (!again) {
      j.findings = j.findings.map(f => (f.key === 'af' ? { level: 1, key: 'afcheck' } : f));
      j.level = Math.max(0, ...j.findings.map(f => f.level));
    }
  }
  const rr = j.rr.flatMap(r => [...r.map(v => Math.round(v * 1000)), null]);
  const rec = addRecord({
    type: 'pulse',
    hr: j.metrics.hr, level: j.level, bad: !!j.bad, reason: j.reason || null,
    rhythm: j.rhythm || null, rate: j.rate || null, findings: j.findings,
    ectopic: j.metrics.ectopic, relax: j.relax ?? null, rmssd: j.rmssdMs ?? null,
    quality: Math.round(j.quality * 100), rr, limits: limitsFor(profile),
    pacemaker: profile.pacemaker === 'yes',
    torch: !!lastTorch,
    shape: j.bad ? null : shape || null,
  });
  shownRecord = rec;
  location.hash = 'pulse-result';
}

// ── 결과 ──
function drawResult() {
  const rec = shownRecord || getRecords().filter(r => r.type === 'pulse').pop();
  const box = $('#resultBox');
  if (!rec) { box.innerHTML = '<p class="empty">아직 결과가 없어요.</p>'; return; }
  const lv = LEVEL[rec.level];
  let h = `<div class="verdict v${rec.level}"><i class="material-icons">${lv.icon}</i><h1>${lv.title}</h1><p>${lv.sub}</p></div>`;
  if (rec.findings?.some(f => f.key === 'veryfast' || f.key === 'veryslow')) h +=`<a class="btn big danger" href="tel:119"><i class="material-icons">call</i>119 전화하기</a>`;

  if (rec.bad) {
    h += `<div class="card finding"><h3>${rec.reason === 'shaky' ? '흔들림 때문일 수 있어요' : '신호가 깨끗하지 않아요'}</h3>
      <p>${rec.reason === 'shaky' ? '박자가 고르지 않게 보였지만, 손가락이 움직여서 그렇게 보였을 수도 있어요.' : '손가락이 움직였거나, 너무 세게 눌렀거나, 카메라를 다 덮지 못했을 수 있어요.'}</p>
      <p class="act">손과 팔을 탁자에 올리고, 손가락 끝으로 카메라와 플래시를 살짝 덮은 채 다시 재 주세요.</p></div>`;
  } else {
    h += `<div class="card"><div class="label">맥박 빠르기</div>
      <div class="bignum"><b>${Math.round(rec.hr)}</b><span>회/분</span></div>
      <div class="facts">
        <div class="fact"><span>박자</span><b>${RHYTHM[rec.rhythm] || '-'}</b></div>
        <div class="fact"><span>나의 정상 기준</span><b>${rec.limits.slow}~${rec.limits.fast}회</b></div>
        <div class="fact"><span>측정 시각</span><b>${esc(fmtTime(rec.time))}</b></div>
      </div></div>`;
    h += `<div class="card"><div class="label">박동 사이 간격</div><div class="tacho" id="tacho"></div>
      <p class="fine" style="margin:8px 0 0">막대 하나가 박동 하나예요. 키가 고르면 박자가 고른 것이고, 노란 막대는 평소보다 많이 짧거나 긴 박동이에요.</p></div>`;
    if (!rec.findings.length) {
      h += `<div class="card finding l0"><h3>좋아요</h3><p>맥박 빠르기와 박자가 모두 나의 정상 범위 안이에요.</p><p class="act">하루 한 번, 비슷한 시간에 재면 변화를 알기 좋아요.</p></div>`;
    }
    for (const f of rec.findings) {
      const t = findingText(f, rec);
      h += `<div class="card finding l${f.level}"><h3>${t.t}</h3><p>${t.p}</p><p class="act">${t.a}</p></div>`;
    }
    h += shapeCardHtml(rec, getRecords().filter(r => r.type === 'pulse' && !r.bad), getProfile() || {});
    if (rec.relax != null) {
      const word = rec.relax >= 60 ? '편안해요' : rec.relax >= 30 ? '보통이에요' : '긴장·피로가 있어요';
      h += `<div class="card"><div class="label">몸의 긴장도 (심박변이도)</div>
        <div style="font-size:20px;font-weight:800;margin-top:4px">${rec.relax}점 · ${word}</div>
        <div class="meter"><i style="width:${Math.max(4, rec.relax)}%"></i></div>
        <p class="fine" style="margin:6px 0 0">박동 간격이 자연스럽게 흔들릴수록 몸이 편안한 상태예요. 나이가 많거나 맥박을 느리게 하는 약을 먹으면 낮게 나올 수 있어서, 남과 비교하지 말고 나의 지난 기록과 비교해 보세요.</p></div>`;
    }
    if (rec.torch === false) h += `<div class="card"><p style="margin:0">이 핸드폰은 웹 화면에서 플래시를 켤 수 없어서(아이폰 등) 신호가 약할 수 있어요. 밝은 창가나 불 아래에서 재면 더 정확해요.</p></div>`;
    if (rec.pacemaker) h += `<div class="card"><p style="margin:0">심장 박동기를 달고 있으면 박동기가 정한 빠르기로 뛰어서 결과가 다르게 나올 수 있어요. 박동기 점검 때 이 기록을 보여 주세요.</p></div>`;
  }
  h += `<div class="card always"><h3><i class="material-icons">emergency</i> 결과와 상관없이 바로 119</h3>
    <p style="margin:0">가슴 통증·조이는 느낌, 숨이 많이 참, 식은땀, 쓰러질 것 같음, 한쪽 얼굴·팔 힘 빠짐, 말이 어눌해짐</p></div>
    <p class="fine">이 결과는 핸드폰 카메라로 잰 참고용이에요. 심전도 검사와 의사의 진단을 대신하지 않아요.</p>`;
  box.innerHTML = h;
  const tacho = $('#tacho');
  if (tacho) drawTacho(tacho, rec.rr);
}

// 박동 간격 막대 그림
function drawTacho(el, rr) {
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight;
    const vals = rr.filter(v => v != null);
    if (!vals.length || !W || H < 30) return;
    // 0.25초부터 시작하는 고정 눈금: 고른 박자는 고르게, 불규칙은 불규칙하게 보인다
    const lo = 250, hi = Math.max(1500, Math.max(...vals) * 1.05);
    const n = rr.length, bw = W / n;
    let s = `<svg viewBox="0 0 ${W} ${H}" aria-label="박동 간격 막대 그림">`;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    rr.forEach((v, i) => {
      if (v == null) return;
      const h = Math.max(1, ((v - lo) / (hi - lo)) * (H - 24));
      const off = Math.abs(v - avg) / avg > 0.15;
      s += `<rect x="${(i * bw + bw * 0.15).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${Math.max(1, bw * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3, bw * 0.3).toFixed(1)}" fill="${off ? '#ffd23f' : '#FF4F36'}"/>`;
    });
    const ya = H - ((avg - lo) / (hi - lo)) * (H - 24);
    s += `<line x1="0" x2="${W}" y1="${ya}" y2="${ya}" stroke="#fff" stroke-opacity=".35" stroke-dasharray="4 6"/>`;
    s += `</svg>`;
    el.innerHTML = s;
  };
  draw();
  new ResizeObserver(draw).observe(el);
}

// ── 기록 ──
// ── 일정(약) ──
function drawScheduleScreen() {
  drawSchedule($('#scheduleBox'), { onChange: kind => { if (kind === 'meds') syncPush(); drawPushCard($('#pushCard')); } });
  drawPushCard($('#pushCard'));
}

function drawRecords() {
  const recs = getRecords().filter(r => r.type === 'pulse').reverse();
  $('#recList').innerHTML = recs.length ? recs.map(r => `
    <button class="rec" data-id="${esc(r.id)}">
      <span class="dot d${r.level}"></span>
      <span><b>${LEVEL[r.level].title}</b><span class="when">${esc(fmtTime(r.time))} · 박자 ${RHYTHM[r.rhythm] || '-'}</span></span>
      <span class="hr">${r.bad ? '--' : Math.round(r.hr)}</span>
    </button>`).join('') : '<p class="empty">아직 기록이 없어요.</p>';
  drawTrend($('#trend'), recs.filter(r => !r.bad).slice(0, 14).reverse());
}
$('#recList').addEventListener('click', e => {
  const b = e.target.closest('.rec');
  if (!b) return;
  shownRecord = findRecord(b.dataset.id);
  location.hash = 'pulse-result';
});

function drawTrend(box, recs) {
  if (recs.length < 2) { box.innerHTML = '<div class="label">맥박 변화</div><p class="empty">기록이 2개 넘게 쌓이면 변화 그림이 나와요.</p>'; return; }
  box.innerHTML = '<div class="label">맥박 변화 (최근 14번)</div><div class="trendfig"></div>';
  const el = box.querySelector('.trendfig');
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight, pad = 26;
    if (!W || H < 60) return;
    const v = recs.map(r => r.hr);
    const lo = Math.min(40, ...v) - 5, hi = Math.max(110, ...v) + 5;
    const x = i => pad + (i / (recs.length - 1)) * (W - pad * 2);
    const y = hr => H - pad - ((hr - lo) / (hi - lo)) * (H - pad * 2);
    const L = recs[recs.length - 1].limits || { slow: 50, fast: 100 };
    let s = `<svg viewBox="0 0 ${W} ${H}">`;
    s += `<rect x="0" y="${y(L.fast)}" width="${W}" height="${y(L.slow) - y(L.fast)}" fill="#3ccf7a" fill-opacity=".09"/>`;
    s += `<text x="4" y="${y(L.fast) - 6}" fill="#a9b0b8" font-size="13">정상 범위 ${L.slow}~${L.fast}</text>`;
    s += `<polyline fill="none" stroke="#FF4F36" stroke-width="3" points="${recs.map((r, i) => `${x(i)},${y(r.hr)}`).join(' ')}"/>`;
    const col = ['#3ccf7a', '#ffd23f', '#ff9a3c', '#ff3b3b'];
    recs.forEach((r, i) => { s += `<circle cx="${x(i)}" cy="${y(r.hr)}" r="7" fill="${col[r.level] || '#c9ced4'}" stroke="#101214" stroke-width="2"/>`; });
    s += '</svg>';
    el.innerHTML = s;
  };
  draw();
  new ResizeObserver(draw).observe(el);
}

// 지우기 확인 창
$('#clearAll').addEventListener('click', () => {
  $('#dlgText').textContent = '맥박 기록을 모두 지울까요? 지우면 되살릴 수 없어요.';
  $('#dlg').hidden = false;
});
$('#dlgNo').addEventListener('click', () => { $('#dlg').hidden = true; });
$('#dlgYes').addEventListener('click', () => { clearRecords(); $('#dlg').hidden = true; drawRecords(); });

window.addEventListener('hashchange', route);
route();

// ── 새 판 확인: 항상 새 파일을 먼저 받는 장치를 켜고, 앱으로 돌아올 때 새 판이면 새로 고친다 ──
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
const MY_VER = new URL(import.meta.url).searchParams.get('v');
let lastCheck = 0;
async function checkNewVersion() {
  if (!MY_VER || Date.now() - lastCheck < 30000) return;
  // 측정 중이거나 입력 창·순서 바꾸기가 열려 있으면 방해하지 않는다
  if (document.body.classList.contains('running') || !$('#sheet').hidden || sorters.some(x => x.isEditing())) return;
  lastCheck = Date.now();
  try {
    const html = await (await fetch(`./index.html?check=${Date.now()}`, { cache: 'no-store' })).text();
    const v = html.match(/js\/app\.js\?v=(\w+)/)?.[1];
    if (v && v !== MY_VER) location.reload();
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkNewVersion(); });
addEventListener('pageshow', e => { if (e.persisted) checkNewVersion(); });
setTimeout(checkNewVersion, 3000);
