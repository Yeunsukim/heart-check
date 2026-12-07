// 내 정보: 사람 몸 그림의 부위를 누르면 그 부위 정보를 넣고 고친다
import { getProfile, saveProfile } from './store.js?v=20261207c';

const YN = [['yes', '예'], ['no', '아니오']];

// 부위별 질문. type: one(하나 고르기), many(여러 개 고르기), num(숫자), bp(혈압 두 숫자)
export const REGIONS = [
  {
    id: 'heart', name: '심장', icon: 'favorite', use: '맥박·박자 검사',
    fields: [
      { key: 'age', title: '나이가 어떻게 되세요?', type: 'one', opts: [['child', '18세 이하'], ['adult', '19~64세'], ['senior', '65세 이상']] },
      { key: 'exercise', title: '운동을 꾸준히 하세요?', hint: '일주일에 3번 넘게, 숨이 찰 정도로', type: 'one', opts: YN },
      { key: 'betablocker', title: '맥박을 느리게 하는 약을 드세요?', hint: '일부 혈압약·심장약이에요. 약 이름이 "~롤"로 끝나면(예: 비소프롤롤, 카르베딜롤) 대개 해당돼요.', type: 'one', opts: [['yes', '예'], ['no', '아니오'], ['unknown', '모르겠어요']] },
      { key: 'pacemaker', title: '심장 박동기(페이스메이커)를 달았나요?', type: 'one', opts: YN },
    ],
  },
  {
    id: 'brain', name: '머리·뇌', icon: 'psychology', use: '뇌졸중 경고 점검 · 손가락 두드리기',
    fields: [
      { key: 'stroke', title: '뇌졸중(뇌출혈·뇌경색)을 겪은 적이 있나요?', type: 'one', opts: YN },
      { key: 'weakSide', title: '힘이 약하거나 마비된 쪽이 있나요?', hint: '"평소의 나"와 비교할 때 기준이 돼요.', type: 'one', opts: [['left', '왼쪽'], ['right', '오른쪽'], ['none', '없어요']] },
    ],
  },
  {
    id: 'lung', name: '폐·호흡', icon: 'air', use: '호흡수 검사',
    fields: [
      { key: 'lung', title: '천식이나 만성 폐 질환이 있나요?', hint: '만성폐쇄성폐질환(COPD), 폐섬유화 등', type: 'one', opts: YN },
      { key: 'smoke', title: '담배를 피우세요?', type: 'one', opts: [['now', '지금 피워요'], ['past', '끊었어요'], ['never', '안 피워요']] },
    ],
  },
  {
    id: 'arm', name: '팔·혈압', icon: 'bloodtype', use: '혈압 기록',
    fields: [
      { key: 'htn', title: '고혈압이 있거나 치료 중이세요?', type: 'one', opts: YN },
      { key: 'bpArm', title: '혈압은 어느 팔로 재세요?', hint: '마비가 있으면 힘이 있는 쪽 팔로 재는 게 좋아요.', type: 'one', opts: [['left', '왼팔'], ['right', '오른팔']] },
      { key: 'bp', title: '평소 혈압 (모르면 비워 두세요)', type: 'bp', optional: true },
    ],
  },
  {
    id: 'body', name: '몸·체중', icon: 'monitor_weight', use: '몸무게 기록',
    fields: [
      { key: 'height', title: '키', type: 'num', unit: 'cm', min: 100, max: 220 },
      { key: 'weight', title: '몸무게', type: 'num', unit: 'kg', min: 25, max: 250, step: 0.1 },
      { key: 'diabetes', title: '당뇨가 있거나 치료 중이세요?', type: 'one', opts: YN },
    ],
  },
  {
    id: 'leg', name: '다리·걷기', icon: 'directions_walk', use: '6분 걷기 · 균형 검사',
    fields: [
      { key: 'aid', title: '걸을 때 무엇을 쓰세요?', type: 'one', opts: [['none', '아무것도 안 써요'], ['cane', '지팡이'], ['walker', '보행기'], ['wheel', '휠체어']] },
      { key: 'fall', title: '최근 1년 안에 넘어진 적이 있나요?', type: 'one', opts: YN },
    ],
  },
  {
    id: 'meds', name: '먹는 약', icon: 'medication', use: '약 먹기',
    fields: [
      { key: 'medTimes', title: '약은 언제 드세요?', hint: '해당하는 때를 모두 골라 주세요.', type: 'many', opts: [['morning', '아침'], ['noon', '점심'], ['evening', '저녁'], ['bed', '자기 전'], ['none', '약 안 먹어요']] },
    ],
  },
];

const filled = (p, f) => {
  if (f.optional) return true;
  const v = p[f.key];
  if (f.type === 'many') return Array.isArray(v) && v.length > 0;
  return v != null && v !== '';
};
export const regionDone = (p, id) => REGIONS.find(r => r.id === id).fields.every(f => filled(p || {}, f));

// 판정에 쓰는 정보: 고혈압·당뇨·뇌졸중 중 하나라도 있으면 위험 요인
export function profileForJudge(p = {}) {
  const any = ['htn', 'diabetes', 'stroke'].some(k => p[k] === 'yes');
  const known = ['htn', 'diabetes', 'stroke'].some(k => p[k] != null);
  return { ...p, risk: any ? 'yes' : known ? 'no' : (p.risk || 'no') };
}

function summary(p, r) {
  const parts = [];
  for (const f of r.fields) {
    const v = p[f.key];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (f.type === 'one') parts.push(f.opts.find(o => o[0] === v)?.[1]);
    else if (f.type === 'many') parts.push(v.map(x => f.opts.find(o => o[0] === x)?.[1]).join('·'));
    else if (f.type === 'num') parts.push(`${v}${f.unit}`);
    else if (f.type === 'bp' && v.sys) parts.push(`${v.sys}/${v.dia}`);
  }
  return parts.filter(Boolean).slice(0, 3).join(' · ');
}

// ── 몸 그림 ──
// 앞모습. 사람의 왼쪽 = 그림의 오른쪽
const SPOTS = [
  { id: 'brain', x: 150, y: 46, lx: 232, ly: 40, side: 'r' },
  { id: 'lung', x: 132, y: 138, lx: 40, ly: 120, side: 'l' },
  { id: 'heart', x: 166, y: 146, lx: 240, ly: 128, side: 'r' },
  { id: 'arm', x: 88, y: 190, lx: 30, ly: 210, side: 'l' },
  { id: 'body', x: 150, y: 222, lx: 248, ly: 226, side: 'r' },
  { id: 'leg', x: 128, y: 340, lx: 36, ly: 330, side: 'l' },
];

function bodySvg(p) {
  const spot = s => {
    const r = REGIONS.find(x => x.id === s.id);
    const done = regionDone(p, s.id);
    const anchor = s.side === 'r' ? 'start' : 'end';
    const tx = s.side === 'r' ? s.lx + 6 : s.lx - 6;
    return `<g class="spot ${done ? 'done' : 'todo'}" data-region="${s.id}" role="button" tabindex="0" aria-label="${r.name} 정보 ${done ? '고치기' : '넣기'}">
      <line x1="${s.x}" y1="${s.y}" x2="${s.lx}" y2="${s.ly}" class="lead"/>
      <circle cx="${s.lx}" cy="${s.ly}" r="3" class="tip"/>
      <text x="${tx}" y="${s.ly + 5}" text-anchor="${anchor}" class="sl">${r.name}</text>
      <circle cx="${s.x}" cy="${s.y}" r="22" class="hit"/>
      <circle cx="${s.x}" cy="${s.y}" r="13" class="halo"/>
      <circle cx="${s.x}" cy="${s.y}" r="8" class="dot"/>
    </g>`;
  };
  return `<svg viewBox="-56 0 412 430" class="bodysvg" role="group" aria-label="사람 몸 그림. 부위를 누르면 정보를 넣을 수 있어요">
    <defs>
      <linearGradient id="bf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF6A45" stop-opacity=".22"/><stop offset="1" stop-color="#E8174F" stop-opacity=".06"/></linearGradient>
      <linearGradient id="bs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF8A60"/><stop offset="1" stop-color="#E8174F" stop-opacity=".5"/></linearGradient>
      <radialGradient id="hg"><stop offset="0" stop-color="#FF4F36" stop-opacity=".8"/><stop offset="1" stop-color="#FF4F36" stop-opacity="0"/></radialGradient>
    </defs>
    <g class="figure" fill="url(#bf)" stroke="url(#bs)" stroke-width="2" stroke-linejoin="round">
      <ellipse cx="150" cy="46" rx="26" ry="31"/>
      <path d="M138 74 L138 88 Q150 94 162 88 L162 74"/>
      <path d="M104 96 Q150 82 196 96 Q214 102 216 124 L224 214 Q226 236 216 252 L206 250 L200 168 L196 168 L194 238 Q194 262 188 280 L112 280 Q106 262 106 238 L104 168 L100 168 L94 250 L84 252 Q74 236 76 214 L84 124 Q86 102 104 96 Z"/>
      <path d="M112 280 L188 280 L184 400 Q184 414 172 414 L164 414 L156 300 L144 300 L136 414 L128 414 Q116 414 116 400 Z"/>
    </g>
    <path d="M150 110 L150 260" stroke="#FF8A60" stroke-opacity=".18" stroke-width="1.5" stroke-dasharray="3 5"/>
    <circle cx="166" cy="146" r="30" fill="url(#hg)" class="heartglow"/>
    ${SPOTS.map(spot).join('')}
  </svg>`;
}

// ── 화면 그리기 ──
export function drawProfilePage(box, { onOpen }) {
  const p = getProfile() || {};
  const done = REGIONS.filter(r => regionDone(p, r.id)).length;
  box.innerHTML = `
    <div class="bodywrap glass">${bodySvg(p)}
      <div class="progress"><b>${done}</b> / ${REGIONS.length} 완료</div>
    </div>
    <div class="regions">${REGIONS.map(r => {
      const ok = regionDone(p, r.id);
      const sm = summary(p, r);
      return `<button class="region ${ok ? 'done' : ''}" data-region="${r.id}">
        <span class="ic"><i class="material-icons">${r.icon}</i></span>
        <span class="rt"><b>${r.name}</b><small>${ok ? (sm || '입력 완료') : r.use + '에 쓰여요'}</small></span>
        <span class="st">${ok ? '<i class="material-icons">check_circle</i>' : '<em>입력</em>'}</span>
      </button>`;
    }).join('')}</div>
    <p class="fine">이 정보는 이 핸드폰에만 저장돼요. 아이폰은 사파리와 홈 화면 아이콘의 저장 공간이 따로라서, 한쪽에서만 쓰시는 게 좋아요.</p>`;
  const open = e => {
    const t = e.target.closest('[data-region]');
    if (t) onOpen(t.dataset.region);
  };
  box.onclick = open;
  box.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } };
}

// ── 부위 입력창(아래에서 올라오는 창) ──
export function openSheet(id, { onSaved, notice } = {}) {
  const r = REGIONS.find(x => x.id === id);
  const p = getProfile() || {};
  const d = JSON.parse(JSON.stringify(p));
  const sheet = document.getElementById('sheet');
  const body = sheet.querySelector('.sheet-body');
  sheet.querySelector('.sheet-title').innerHTML = `<i class="material-icons">${r.icon}</i>${r.name}`;
  sheet.querySelector('.sheet-use').textContent = `${r.use}에 쓰여요`;
  const msg = sheet.querySelector('.sheet-msg');
  msg.hidden = true;
  const nt = sheet.querySelector('.sheet-notice');
  nt.hidden = !notice; nt.textContent = notice || '';

  const field = f => {
    let h = `<div class="q" data-key="${f.key}"><h3>${f.title}</h3>${f.hint ? `<p class="hint">${f.hint}</p>` : ''}`;
    if (f.type === 'one' || f.type === 'many') {
      const cur = d[f.key];
      h += `<div class="choices ${f.opts.length > 3 ? 'two' : ''}">${f.opts.map(([v, label]) => {
        const on = f.type === 'many' ? (cur || []).includes(v) : cur === v;
        const ic = f.type === 'many' ? (on ? 'check_box' : 'check_box_outline_blank') : (on ? 'radio_button_checked' : 'radio_button_unchecked');
        return `<button class="choice" data-k="${f.key}" data-v="${v}" data-t="${f.type}" aria-pressed="${on}"><i class="material-icons">${ic}</i>${label}</button>`;
      }).join('')}</div>`;
    } else if (f.type === 'num') {
      h += `<label class="numbox"><input type="number" inputmode="decimal" data-k="${f.key}" min="${f.min}" max="${f.max}" step="${f.step || 1}" value="${d[f.key] ?? ''}" placeholder="숫자"><span>${f.unit}</span></label>`;
    } else if (f.type === 'bp') {
      const v = d.bp || {};
      h += `<div class="bpbox"><label class="numbox"><input type="number" inputmode="numeric" data-k="bp.sys" min="60" max="260" value="${v.sys ?? ''}" placeholder="위"><span>위</span></label>
        <span class="slash">/</span>
        <label class="numbox"><input type="number" inputmode="numeric" data-k="bp.dia" min="30" max="160" value="${v.dia ?? ''}" placeholder="아래"><span>아래</span></label></div>`;
    }
    return h + '</div>';
  };
  body.innerHTML = r.fields.map(field).join('');

  body.onclick = e => {
    const c = e.target.closest('.choice');
    if (!c) return;
    const k = c.dataset.k, v = c.dataset.v;
    if (c.dataset.t === 'many') {
      let a = Array.isArray(d[k]) ? [...d[k]] : [];
      if (v === 'none') a = a.includes('none') ? [] : ['none'];
      else { a = a.filter(x => x !== 'none'); a = a.includes(v) ? a.filter(x => x !== v) : [...a, v]; }
      d[k] = a;
      c.parentElement.querySelectorAll('.choice').forEach(x => {
        const on = a.includes(x.dataset.v);
        x.setAttribute('aria-pressed', on);
        x.querySelector('.material-icons').textContent = on ? 'check_box' : 'check_box_outline_blank';
      });
    } else {
      d[k] = v;
      c.parentElement.querySelectorAll('.choice').forEach(x => {
        const on = x === c;
        x.setAttribute('aria-pressed', on);
        x.querySelector('.material-icons').textContent = on ? 'radio_button_checked' : 'radio_button_unchecked';
      });
    }
  };

  sheet.querySelector('.sheet-save').onclick = () => {
    // 숫자 칸 읽기
    let bad = null;
    body.querySelectorAll('input[data-k]').forEach(inp => {
      const k = inp.dataset.k, raw = inp.value.trim();
      const n = raw === '' ? null : Number(raw);
      if (n != null && (isNaN(n) || n < Number(inp.min) || n > Number(inp.max))) bad = bad || inp;
      if (k.startsWith('bp.')) { d.bp = d.bp || {}; d.bp[k.slice(3)] = n; }
      else d[k] = n;
    });
    if (d.bp && (d.bp.sys == null) !== (d.bp.dia == null)) bad = bad || body.querySelector('input[data-k^="bp."]');
    if (bad) { msg.textContent = '숫자를 다시 확인해 주세요.'; msg.hidden = false; bad.focus(); return; }
    if (d.bp && d.bp.sys == null) delete d.bp;
    const missing = r.fields.find(f => !filled(d, f));
    if (missing) {
      msg.textContent = '아직 고르지 않은 질문이 있어요.'; msg.hidden = false;
      body.querySelector(`.q[data-key="${missing.key}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    saveProfile(d);
    closeSheet();
    onSaved?.(id);
  };
  sheet.querySelector('.sheet-close').onclick = closeSheet;
  sheet.querySelector('.sheet-back').onclick = closeSheet;
  sheet.hidden = false;
  requestAnimationFrame(() => sheet.classList.add('open'));
  body.scrollTop = 0;
}

export function closeSheet() {
  const sheet = document.getElementById('sheet');
  sheet.classList.remove('open');
  setTimeout(() => { sheet.hidden = true; }, 250);
}
