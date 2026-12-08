// 맥박 파형으로 보는 혈관 탄력 (맥박 결과 화면 + 혈관 건강 화면에서 같이 쓴다)
// 근거: 손가락 맥파의 "두 번째 물결(반사파)" 모양 — 도버 분류(1~4형),
//       경직도 지수 SI = 키(m) ÷ 두 물결 사이 시간(초) (숫자가 클수록 큰 혈관이 딱딱)
// 핸드폰 카메라(1초 30장)로 본 값이라 참고용. 같은 조건으로 잰 내 기록끼리 비교하는 데 쓴다.

export const SHAPE_CLS = {
  1: ['두 번째 물결이 따로 뚜렷해요', '혈관이 말랑할 때 보이는 모양이에요. 심장에서 나간 물결이 몸 끝에서 되돌아오는 데 시간이 걸려 따로 보여요.', 0],
  2: ['두 번째 물결이 평평하게 이어져요', '되돌아오는 물결이 조금 빨라져 첫 물결에 붙기 시작한 모양이에요. 나이가 들면 흔히 이렇게 바뀌어요.', 0],
  3: ['두 번째 물결이 꺾임으로만 보여요', '되돌아오는 물결이 빨리 와서 첫 물결에 거의 섞였어요. 큰 혈관이 굳어 가거나 혈압이 높을 때 흔한 모양이에요.', 1],
  4: ['두 번째 물결이 보이지 않아요', '굳은 혈관에서 흔한 모양이에요. 다만 손가락을 세게 눌렀거나, 손이 차갑거나, 막 혈압약을 먹은 뒤에도 이렇게 보일 수 있어요.', 1],
};

// 경직도 지수 (키가 있을 때만)
export function stiffIndex(shape, profile = {}) {
  const h = Number(profile.height);
  if (!shape?.dt || !h) return null;
  return Math.round((h / 100 / (shape.dt / 1000)) * 10) / 10;
}

// 지난 기록과 비교: 같은 사람, 같은 방법으로 잰 값끼리만 의미가 있다
export function shapeTrend(recs, profile) {
  const ok = recs.filter(r => r.shape && !r.shape.bad && r.shape.cls);
  if (ok.length < 4) return null;
  const last = ok[ok.length - 1], prev = ok.slice(-6, -1);
  const val = r => stiffIndex(r.shape, profile) ?? (r.shape.dt ? 1000 / r.shape.dt : null);
  const pv = prev.map(val).filter(v => v != null).sort((a, b) => a - b);
  const lv = val(last);
  const clsAvg = prev.reduce((s, r) => s + r.shape.cls, 0) / prev.length;
  let dir = 0;
  if (lv != null && pv.length >= 3) { const md = pv[Math.floor(pv.length / 2)]; const ch = (lv - md) / md; dir = ch >= 0.1 ? 1 : ch <= -0.1 ? -1 : 0; }
  else if (last.shape.cls - clsAvg >= 1) dir = 1; else if (last.shape.cls - clsAvg <= -1) dir = -1;
  return { dir, n: prev.length };
}

// 평균 박동 모양 그림 (첫 물결·두 번째 물결 표시)
function waveSvg(s) {
  const t = s.tpl || [], W = 300, H = 120, n = t.length;
  if (n < 5) return '';
  const x = i => 14 + (i / (n - 1)) * (W - 28), y = v => H - 16 - Math.max(-0.1, Math.min(1.1, v)) * (H - 34);
  const pts = t.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const P = s.pre, fs = 30;
  let mark = `<circle cx="${x(P)}" cy="${y(t[P])}" r="5" fill="#FF5A3E"/><text x="${x(P)}" y="${y(t[P]) - 9}" text-anchor="middle" class="pwl">첫 물결</text>`;
  if (s.dt) {
    const i2 = P + (s.dt / 1000) * fs, k = Math.min(n - 1, Math.max(0, Math.round(i2)));
    const yy = y(t[k]);
    mark += `<line x1="${x(P)}" x2="${x(i2)}" y1="${H - 8}" y2="${H - 8}" stroke="#9aa3ae" stroke-width="2"/><path d="M${x(P)} ${H - 12} v8 M${x(i2)} ${H - 12} v8" stroke="#9aa3ae" stroke-width="2"/>
      <circle cx="${x(i2)}" cy="${yy}" r="5" fill="#5ec8ff"/><text x="${x(i2) + 8}" y="${yy - 8}" class="pwl" fill="#5ec8ff">두 번째 물결</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" class="pwsvg" role="img" aria-label="평균 맥박 모양">
    <polygon points="${x(0)},${y(0)} ${pts} ${x(n - 1)},${y(0)}" fill="rgba(255,79,54,.14)"/>
    <polyline points="${pts}" fill="none" stroke="#FF5A3E" stroke-width="3" stroke-linejoin="round"/>${mark}</svg>`;
}

export function shapeCardHtml(rec, recs, profile = {}) {
  const s = rec.shape;
  if (!s) return '';
  if (s.bad || !s.cls) {
    return `<div class="card"><div class="label">혈관 탄력 (맥박 모양)</div><p>이번에는 맥박 모양을 보기엔 신호가 부족했어요. 손가락을 <b>살짝만</b> 대고, 손이 따뜻할 때 재면 잘 나와요.</p></div>`;
  }
  const [t, p, lv] = SHAPE_CLS[s.cls];
  const si = stiffIndex(s, profile), tr = shapeTrend(recs.filter(r => r.time <= rec.time), profile);
  const trTxt = !tr ? '<p class="fine" style="margin:6px 0 0">같은 조건으로 4번 넘게 재면 지난 기록과 비교해 드려요.</p>'
    : `<p class="act">${tr.dir > 0 ? '지난 기록들보다 <b>딱딱한 쪽</b>으로 나왔어요. 한 번만으로는 모르니, 며칠 뒤 같은 시간에 다시 재 보세요. 계속 그러면 혈압 관리를 점검해 보세요.' : tr.dir < 0 ? '지난 기록들보다 <b>말랑한 쪽</b>으로 나왔어요. 좋아요.' : '지난 기록들과 <b>비슷해요</b>.'}</p>`;
  return `<div class="card finding l${lv}"><div class="label">혈관 탄력 (맥박 모양)</div>${waveSvg(s)}
    <h3>${t}</h3><p>${p}</p>
    <div class="facts">
      <div class="fact"><span>모양</span><b>${s.cls}형 / 4형</b></div>
      ${s.dt ? `<div class="fact"><span>두 물결 사이</span><b>${s.dt}ms</b></div>` : ''}
      ${si != null ? `<div class="fact"><span>경직도 지수</span><b>${si}</b></div>` : !profile.height && s.dt ? '<div class="fact"><span>경직도 지수</span><b>내 정보에 키를 넣으면 보여요</b></div>' : ''}
    </div>
    ${si != null ? '<p class="fine" style="margin:6px 0 0">경직도 지수 = 키 ÷ 두 물결 사이 시간. 클수록 큰 혈관이 딱딱해요. 젊은 사람은 대략 5~7이고 나이 들수록 커져요.</p>' : ''}
    ${trTxt}
    <p class="fine" style="margin:6px 0 0">핸드폰 카메라로 본 참고값이에요. 같은 시간대, 따뜻한 손, 살짝 댄 손가락으로 재야 비교가 돼요.</p></div>`;
}
