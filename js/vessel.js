// 혈관 건강: 혈압계 하나로 보는 혈관 단서 네 가지
//   ① 혈압 목표 지키기 (지난 14일)  ② 맥압 (위 − 아래, 지난 30일)
//   ③ 양팔 혈압 차이 (혈압 화면의 "양팔 비교")  ④ 발목-팔 혈압 비율
// 모두 참고용. 위험 신호는 진료로 안내한다.
import { getBp, getProfile, getVessel, dayKey, getRecords } from './store.js?v=20261208p';
import { startBpRun, homeSit, flat, mean, lastArms, abiResult, abiClass, mdT } from './bp.js?v=20261208p';
import { SHAPE_CLS, stiffIndex, shapeTrend } from './pwave.js?v=20261208p';

const DOT = ['d0', 'd1', 'd2', 'd3'];

// 뇌졸중·당뇨가 있으면 더 낮게(130/80), 아니면 집 혈압 기준(135/85)
function target() {
  const p = getProfile() || {};
  const strict = p.stroke === 'yes' || p.diabetes === 'yes';
  return strict ? { sys: 130, dia: 80, why: p.stroke === 'yes' ? '뇌졸중을 겪은 분' : '당뇨가 있는 분' } : { sys: 135, dia: 85, why: '집에서 잰 혈압' };
}

function goalInfo() {
  const T = target();
  const since = Date.now() - 14 * 864e5;
  const recs = homeSit(getBp()).filter(r => r.time > since);
  const byDay = new Map();
  recs.forEach(r => { const k = dayKey(new Date(r.time)); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(r); });
  const days = [...byDay.values()].map(rs => mean(flat(rs)));
  if (days.length < 3) return { T, n: days.length, lv: null };
  const ok = days.filter(m => m.sys < T.sys && m.dia < T.dia).length;
  const ratio = ok / days.length;
  return { T, n: days.length, ok, lv: ratio >= 0.8 ? 0 : ratio >= 0.5 ? 1 : 2 };
}

function ppInfo() {
  const rs = flat(homeSit(getBp()).filter(r => r.time > Date.now() - 30 * 864e5));
  if (rs.length < 3) return { n: rs.length, lv: null };
  const pp = Math.round(rs.reduce((s, r) => s + (r.sys - r.dia), 0) / rs.length);
  return { n: rs.length, pp, lv: pp >= 60 ? 1 : 0 };
}

function row(icon, name, val, sub, lv) {
  return `<div class="vrow"><span class="ic"><i class="material-icons">${icon}</i></span>
    <span class="vt"><b>${name}</b><small>${sub}</small></span>
    <span class="vv">${val}</span><span class="dot ${lv == null ? 'dnone' : DOT[lv]}"></span></div>`;
}

export function drawVessel(box) {
  const g = goalInfo(), pp = ppInfo(), arms = lastArms(getBp());
  const abiRec = getVessel().filter(x => x.kind === 'abi').pop(), abi = abiRec && abiResult(abiRec);
  const abiAll = getVessel().filter(x => x.kind === 'abi');
  const prof = getProfile() || {};
  const pulses = getRecords().filter(r => r.type === 'pulse' && !r.bad);
  const pw = pulses.filter(r => r.shape && !r.shape.bad && r.shape.cls).pop();
  const pwSi = pw && stiffIndex(pw.shape, prof), pwTr = pw && shapeTrend(pulses, prof);

  let h = `<div class="hero glass"><div class="label">혈관 건강 한눈에</div>
    <div class="vrows">
      ${row('flag', '혈압 목표', g.lv == null ? '–' : `${g.ok}/${g.n}일`, g.lv == null ? `지난 14일 기록이 ${g.n}일뿐이에요 (3일 이상 필요)` : `지난 14일 중 ${g.T.sys}/${g.T.dia} 아래인 날`, g.lv)}
      ${row('height', '맥압', pp.lv == null ? '–' : `${pp.pp}`, pp.lv == null ? '혈압 기록이 3번 이상 필요해요' : `위 − 아래 숫자, 30일 평균 · ${pp.lv ? '60 이상' : '60 아래'}`, pp.lv)}
      ${row('compare_arrows', '양팔 차이', arms ? `${arms.ds}` : '–', arms ? `위 숫자 차이 · ${mdT(arms.time)} · ${arms.lv === 2 ? '큼' : arms.lv === 1 ? '조금 다름' : '비슷함'}` : '아직 안 했어요', arms ? arms.lv : null)}
      ${row('timeline', '발목-팔 비율', abi ? abi.worst.v.toFixed(2) : '–', abi ? `${mdT(abi.time)} · ${abiClass(abi.worst.v).name}` : '아직 안 했어요', abi ? abi.lv : null)}
      ${row('ssid_chart', '맥박 모양', pw ? (pwSi != null ? `${pwSi}` : `${pw.shape.cls}형`) : '–', pw ? `${mdT(pw.time)} · ${pw.shape.cls}형${pwSi != null ? ' · 경직도 지수' : ''}${pwTr ? ` · 지난 기록보다 ${pwTr.dir > 0 ? '딱딱' : pwTr.dir < 0 ? '말랑' : '비슷'}` : ''}` : '맥박 검사를 하면 함께 봐요', pw ? SHAPE_CLS[pw.shape.cls][2] : null)}
    </div></div>`;

  h += `<button class="btn big primary" data-vs="abi"><i class="material-icons">timeline</i>발목-팔 혈압 비율 재기 <small class="btn-sub">누워서 · 약 10분</small></button>
    <button class="btn big" data-vs="arms"><i class="material-icons">compare_arrows</i>양팔 혈압 비교하기 <small class="btn-sub">앉아서 · 약 8분</small></button>
    <button class="btn big" data-go="pulse-intro"><i class="material-icons">ssid_chart</i>맥박 모양 보기 <small class="btn-sub">맥박 검사 · 1분</small></button>`;

  // 하나씩 풀어서 설명
  const card = (lv, title, body, act) => `<div class="card finding l${lv ?? 0}"><h3>${title}</h3><p>${body}</p>${act ? `<p class="act">${act}</p>` : ''}</div>`;
  h += `<h2 class="sub">무엇을 보나요</h2>`;
  h += card(g.lv, '① 혈압 목표', `혈관을 지키는 가장 큰 힘은 혈압 관리예요. ${g.T.why}의 목표는 <b>${g.T.sys}/${g.T.dia} 아래</b>예요.`
    + (g.lv == null ? '' : ` 지난 14일 중 ${g.n}일을 쟀고, 그중 <b>${g.ok}일</b>이 목표 안이었어요.`),
    g.lv == null ? '아침·저녁으로 혈압을 기록하면 여기에 쌓여요.' : g.lv === 0 ? '아주 잘 지키고 있어요.' : g.lv === 1 ? '절반 넘게 지켰어요. 약을 정한 시간에 드시고, 짜게 드시지 않게 해 보세요.' : '목표를 넘는 날이 많아요. 진료 때 이 기록을 보여 주고 약 조절을 상의해 보세요.');
  h += card(pp.lv, '② 맥압 (위 − 아래)', `심장이 뛸 때 혈관이 받는 충격이에요. 큰 혈관이 말랑하면 충격을 받아 주지만, 굳어 가면 위 숫자는 오르고 아래 숫자는 내려가서 <b>차이가 60을 넘어요</b>.`
    + (pp.lv == null ? '' : ` 지난 30일 평균은 <b>${pp.pp}</b>이에요.`),
    pp.lv == null ? '' : pp.lv ? '나이가 들면 조금씩 커지는 값이지만, 계속 60 이상이면 혈관이 굳어 가는 신호일 수 있어요. 진료 때 이야기해 주세요.' : '괜찮은 범위예요.');
  h += card(arms?.lv, '③ 양팔 혈압 차이', '양팔을 차례로 재서 위 숫자가 <b>10 이상</b> 차이 나면 팔로 가는 큰 혈관이 좁아졌을 수 있다는 단서예요. <b>15 이상</b>이면 진료를 권해요.'
    + (arms ? ` 지난번 차이는 <b>${arms.ds}</b>이었어요.` : ''), '한쪽 팔에 마비가 있으면 그쪽 혈압이 다르게 나올 수 있어서, 결과를 볼 때 참고해 주세요.');
  h += `<div class="card finding l${abi?.lv ?? 0}"><h3>④ 발목-팔 혈압 비율</h3>
    <img src="img/abi.svg?v=20261208p" class="bwimg" width="340" height="210" alt="누워서 팔꿈치 위와 발목 복숭아뼈 위에 혈압계 띠를 감은 그림">
    <p>누워서 발목 혈압을 팔 혈압으로 나눈 값이에요. 다리 혈관이 좁아지면 발목 혈압이 낮아져요. 병원 혈관 검사(ABI)와 같은 원리예요.</p>
    <div class="crits">
      <div class="crit ok"><span class="cn">정상</span><b>1.00~1.40</b><span class="cs">다리 혈관 흐름이 괜찮아요</span><i class="material-icons">check_circle</i></div>
      <div class="crit"><span class="cn">경계</span><b>0.91~0.99</b><span class="cs">다른 날 다시 재 봐요</span><i class="material-icons">remove</i></div>
      <div class="crit no"><span class="cn">좁아짐 의심</span><b>0.90 이하</b><span class="cs">진료 권장 — 심장·뇌 혈관도 함께 살펴요</span><i class="material-icons">error</i></div>
      <div class="crit no"><span class="cn">혈관이 딱딱함</span><b>1.40 초과</b><span class="cs">당뇨·콩팥병에서 흔해요 — 진료 권장</span><i class="material-icons">error</i></div>
    </div>
    ${abi ? `<p class="act">${abi.a}</p>` : ''}</div>`;

  if (abiAll.length) {
    h += `<h2 class="sub">발목-팔 비율 기록</h2>` + [...abiAll].reverse().slice(0, 10).map(r => {
      const x = abiResult(r);
      return `<div class="bprow"><span class="dot ${DOT[x.lv]}"></span><span class="bt"><b>${x.legs.map(l => `${l.n} ${l.v.toFixed(2)}`).join(' · ')}</b>
        <small>${mdT(r.time)} · 팔 ${r.arm.sys}/${r.arm.dia}${r.ankR ? ` · 오른 발목 ${r.ankR.sys}` : ''}${r.ankL ? ` · 왼 발목 ${r.ankL.sys}` : ''}</small></span></div>`;
    }).join('');
  }

  h += card(pw ? SHAPE_CLS[pw.shape.cls][2] : 0, '⑤ 맥박 모양 (혈관 탄력)', '손가락 맥박 검사 때 파형 모양도 함께 봐요. 심장에서 나간 물결이 몸 끝에서 되돌아오는데, 혈관이 말랑하면 되돌아오는 물결이 늦게 따로 보이고, 굳으면 빨리 와서 첫 물결에 섞여요. 이 둘 사이 시간으로 <b>경직도 지수</b>(키 ÷ 시간)를 구해요.'
    + (pw ? ` 지난번에는 <b>${pw.shape.cls}형</b>${pwSi != null ? `, 경직도 지수 <b>${pwSi}</b>` : ''}이었어요.` : ''),
    '핸드폰 카메라로 본 참고값이라, 같은 시간대·따뜻한 손·살짝 댄 손가락으로 재서 내 기록끼리 비교하세요.' + (prof.height ? '' : ' 내 정보에 키를 넣으면 경직도 지수도 보여요.'));
  h += `<p class="fine">하트로그는 참고용이에요. 진단은 의사와 상의하세요.</p>`;
  box.innerHTML = h;
  box.onclick = e => {
    const b = e.target.closest('[data-vs]');
    if (b) startBpRun(b.dataset.vs, 'vessel');
  };
}

// 홈 화면 한 줄: 가장 최근에 본 혈관 단서 하나 + 가장 나쁜 상태 점
export function vesselHomeRow(el) {
  if (!el) return;
  const g = goalInfo(), pp = ppInfo(), arms = lastArms(getBp());
  const abiRec = getVessel().filter(x => x.kind === 'abi').pop(), abi = abiRec && abiResult(abiRec);
  const pw = getRecords().filter(r => r.type === 'pulse' && !r.bad && r.shape && !r.shape.bad && r.shape.cls).pop();
  const parts = [], lvs = [];
  if (g.lv != null) { parts.push(`목표 ${g.ok}/${g.n}일`); lvs.push(g.lv); }
  if (pp.lv != null) { parts.push(`맥압 ${pp.pp}`); lvs.push(pp.lv); }
  if (arms) { parts.push(`양팔 차이 ${arms.ds}`); lvs.push(arms.lv); }
  if (abi) { parts.push(`발목-팔 ${abi.worst.v.toFixed(2)}`); lvs.push(abi.lv); }
  if (pw) { parts.push(`맥박 모양 ${pw.shape.cls}형`); lvs.push(SHAPE_CLS[pw.shape.cls][2]); }
  const lv = lvs.length ? Math.max(...lvs) : null;
  el.innerHTML = `<span class="ic"><i class="material-icons">timeline</i></span>
    <span class="mt"><b>${parts.length ? '혈관 건강' : '혈관 건강 점검하기'}</b><small>${parts.length ? parts.slice(0, 3).join(' · ') : '혈압 기록으로 맥압·혈압 목표를 봐요'}</small></span>
    ${lv != null ? `<span class="dot ${DOT[lv]}"></span>` : '<i class="material-icons go">chevron_right</i>'}`;
}
