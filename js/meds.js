// 일정: 오늘 먹을 약, 먹었어요 기록, 약 등록·고치기
import { getMeds, saveMeds, getMedLog, setTaken, dayKey } from './store.js?v=20261208b';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const PRESETS = [['07:30', '식전'], ['08:00', '아침'], ['12:30', '점심'], ['18:30', '저녁'], ['22:00', '자기 전']];

// '08:00' → '오전 8:00'
export function hmText(hm) {
  const [h, m] = hm.split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')}`;
}
const takesOn = (med, d) => !med.days?.length || med.days.length === 7 || med.days.includes(d.getDay());

// 오늘 먹을 약을 시간 순서로: [{ time, meds: [med...] }]
export function todaySlots(now = new Date()) {
  const map = new Map();
  for (const m of getMeds()) {
    if (!takesOn(m, now)) continue;
    for (const t of m.times) { if (!map.has(t)) map.set(t, []); map.get(t).push(m); }
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([time, meds]) => ({ time, meds }));
}

// 홈 화면용 짧은 요약: { total, done, next }
export function todaySummary(now = new Date()) {
  const day = dayKey(now), log = getMedLog();
  let total = 0, done = 0, next = null;
  const nowHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  for (const s of todaySlots(now)) for (const m of s.meds) {
    total++;
    if (log.some(l => l.medId === m.id && l.day === day && l.time === s.time)) done++;
    else if (!next && s.time >= nowHm) next = s.time;
  }
  return { total, done, next };
}

export function drawSchedule(box, { onChange } = {}) {
  const now = new Date(), day = dayKey(now), log = getMedLog(), meds = getMeds();
  const nowHm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const slots = todaySlots(now);
  const taken = (m, t) => log.find(l => l.medId === m.id && l.day === day && l.time === t);

  let h = `<h2 class="sub">오늘 먹을 약 <small>${now.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })}</small></h2>`;
  if (!slots.length) {
    h += `<div class="card glass"><p class="empty">${meds.length ? '오늘은 먹을 약이 없어요.' : '아직 등록한 약이 없어요. 아래 "약 추가"를 눌러 주세요.'}</p></div>`;
  } else {
    h += slots.map(s => {
      const late = s.time < nowHm;
      return `<div class="slot glass"><div class="slot-time">${hmText(s.time)}</div>${s.meds.map(m => {
        const t = taken(m, s.time);
        const at = t ? new Date(t.at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) : '';
        return `<div class="dose ${t ? 'done' : late ? 'late' : ''}">
          <div class="dose-name"><b>${esc(m.name)}</b><small>${t ? `${at}에 먹었어요` : late ? '아직 안 먹었어요' : '먹을 시간이 아직 안 됐어요'}</small></div>
          ${t
            ? `<button class="mini undo" data-undo="${m.id}" data-t="${s.time}"><i class="material-icons">undo</i><span>취소</span></button>`
            : `<button class="take" data-take="${m.id}" data-t="${s.time}"><i class="material-icons">check</i><span>먹었어요</span></button>`}
        </div>`;
      }).join('')}</div>`;
    }).join('');
  }

  h += `<div id="pushCard"></div>`;
  h += `<h2 class="sub">내 약</h2>`;
  h += meds.length
    ? meds.map(m => `<button class="medrow" data-edit="${m.id}"><span class="ic"><i class="material-icons">medication</i></span>
        <span class="mt"><b>${esc(m.name)}</b><small>${daysText(m.days)} · ${m.times.map(hmText).join(', ')}</small></span>
        <i class="material-icons go">chevron_right</i></button>`).join('')
    : '';
  h += `<button class="btn primary" data-add><i class="material-icons">add</i>약 추가</button>`;
  box.innerHTML = h;

  box.onclick = e => {
    const tk = e.target.closest('[data-take]'), un = e.target.closest('[data-undo]');
    if (tk || un) {
      const b = tk || un;
      setTaken(b.dataset.take || b.dataset.undo, day, b.dataset.t, !!tk);
      try { if (tk) navigator.vibrate?.(20); } catch {}
      drawSchedule(box, { onChange }); onChange?.('log');
      return;
    }
    const ed = e.target.closest('[data-edit]');
    if (ed) return openMedSheet(getMeds().find(m => m.id === ed.dataset.edit), () => { drawSchedule(box, { onChange }); onChange?.('meds'); });
    if (e.target.closest('[data-add]')) openMedSheet(null, () => { drawSchedule(box, { onChange }); onChange?.('meds'); });
  };
}

function daysText(days) {
  if (!days?.length || days.length === 7) return '매일';
  const s = [...days].sort().join();
  if (s === '1,2,3,4,5') return '평일';
  if (s === '0,6') return '주말';
  return [...days].sort().map(d => DAYS[d]).join('·');
}

// 약 추가·고치기 창 (내 정보와 같은 아래에서 올라오는 창을 쓴다)
export function openMedSheet(med, onSaved) {
  const d = med ? JSON.parse(JSON.stringify(med)) : { id: String(Date.now()), name: '', times: [], days: [0, 1, 2, 3, 4, 5, 6] };
  if (!d.days?.length) d.days = [0, 1, 2, 3, 4, 5, 6];
  const sheet = document.getElementById('sheet');
  const body = sheet.querySelector('.sheet-body');
  const msg = sheet.querySelector('.sheet-msg');
  sheet.querySelector('.sheet-title').innerHTML = `<i class="material-icons">medication</i>${med ? '약 고치기' : '약 추가'}`;
  sheet.querySelector('.sheet-use').textContent = '정한 시간에 알림을 보내 드려요';
  sheet.querySelector('.sheet-notice').hidden = true;
  msg.hidden = true;
  let sureDelete = false;

  const draw = () => {
    const custom = d.times.filter(t => !PRESETS.some(p => p[0] === t));
    body.innerHTML = `
      <div class="q"><h3>약 이름</h3>
        <label class="numbox textbox"><input type="text" id="medName" maxlength="30" placeholder="예: 혈압약" value="${esc(d.name)}" autocomplete="off"></label></div>
      <div class="q"><h3>먹는 시간</h3><p class="hint">해당하는 때를 모두 눌러 주세요. 다른 시간은 아래에서 골라 넣을 수 있어요.</p>
        <div class="choices two">${PRESETS.map(([t, n]) => {
          const on = d.times.includes(t);
          return `<button class="choice" data-preset="${t}" aria-pressed="${on}"><i class="material-icons">${on ? 'check_box' : 'check_box_outline_blank'}</i><span class="pn">${n}<small>${hmText(t)}</small></span></button>`;
        }).join('')}</div>
        ${custom.length ? `<div class="timechips">${custom.map(t => `<button class="tchip" data-rm="${t}">${hmText(t)}<i class="material-icons">close</i></button>`).join('')}</div>` : ''}
        <div class="addtime"><label class="numbox"><input type="time" id="medTime" value="09:00"></label>
          <button class="mini" id="addTime"><i class="material-icons">add</i><span>이 시간 넣기</span></button></div></div>
      <div class="q"><h3>먹는 요일</h3><p class="hint">모두 켜져 있으면 매일이에요.</p>
        <div class="days">${DAYS.map((n, i) => `<button class="day" data-day="${i}" aria-pressed="${d.days.includes(i)}">${n}</button>`).join('')}</div></div>
      ${med ? `<div class="q"><button class="btn ${sureDelete ? 'danger' : 'ghost'}" id="delMed"><i class="material-icons">delete</i>${sureDelete ? '한 번 더 누르면 지워져요' : '이 약 지우기'}</button></div>` : ''}`;
  };
  draw();

  body.onclick = e => {
    d.name = body.querySelector('#medName')?.value ?? d.name;
    const p = e.target.closest('[data-preset]');
    if (p) { const t = p.dataset.preset; d.times = d.times.includes(t) ? d.times.filter(x => x !== t) : [...d.times, t].sort(); draw(); return; }
    const rm = e.target.closest('[data-rm]');
    if (rm) { d.times = d.times.filter(x => x !== rm.dataset.rm); draw(); return; }
    if (e.target.closest('#addTime')) {
      const t = body.querySelector('#medTime').value;
      if (/^\d\d:\d\d$/.test(t) && !d.times.includes(t)) { d.times = [...d.times, t].sort(); draw(); }
      return;
    }
    const dy = e.target.closest('[data-day]');
    if (dy) {
      const i = Number(dy.dataset.day);
      d.days = d.days.includes(i) ? d.days.filter(x => x !== i) : [...d.days, i].sort();
      draw(); return;
    }
    if (e.target.closest('#delMed')) {
      if (!sureDelete) { sureDelete = true; draw(); return; }
      saveMeds(getMeds().filter(m => m.id !== d.id));
      close(); onSaved?.();
    }
  };

  sheet.querySelector('.sheet-save').onclick = () => {
    d.name = (body.querySelector('#medName')?.value || '').trim();
    const bad = !d.name ? '약 이름을 넣어 주세요.' : !d.times.length ? '먹는 시간을 하나 이상 골라 주세요.' : !d.days.length ? '먹는 요일을 하나 이상 골라 주세요.' : '';
    if (bad) { msg.textContent = bad; msg.hidden = false; return; }
    const list = getMeds();
    const i = list.findIndex(m => m.id === d.id);
    if (i >= 0) list[i] = d; else list.push(d);
    saveMeds(list);
    close(); onSaved?.();
  };
  const close = () => { sheet.classList.remove('open'); setTimeout(() => { sheet.hidden = true; }, 250); };
  sheet.querySelector('.sheet-close').onclick = close;
  sheet.querySelector('.sheet-back').onclick = close;
  sheet.hidden = false;
  requestAnimationFrame(() => sheet.classList.add('open'));
  body.scrollTop = 0;
}
