// 혈압계 화면을 카메라로 찍어 숫자 읽기
// 혈압계 숫자는 막대 7개(획)로 된 글자라서, 어느 획이 켜졌는지 보고 숫자를 정한다.
// 사진은 핸드폰 안에서만 읽고 어디에도 보내거나 저장하지 않는다.

// 획 순서: 위(a) 오른위(b) 오른아래(c) 아래(d) 왼아래(e) 왼위(f) 가운데(g)
const PATTERNS = {
  '1111110': 0, '0110000': 1, '1101101': 2, '1111001': 3, '0110011': 4,
  '1011011': 5, '1011111': 6, '1110000': 7, '1111111': 8, '1111011': 9,
  '0011111': 6, '1110010': 7, '1110011': 9, '0000110': 1,
};
const SHEARS = [0, 0.09, 0.17, 0.25, -0.09];

// 상자 평균(빠른 흐리기): 사진의 밝기 얼룩을 펴는 데 쓴다
function boxBlur(src, W, H, r) {
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += src[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; }
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(W, x + r + 1);
      const s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
      out[y * W + x] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

// 글자와 바탕을 가르는 기준값(오츠 방법)
function otsu(v, lo, hi) {
  const N = 256, hist = new Float64Array(N);
  for (let i = 0; i < v.length; i++) {
    const b = Math.max(0, Math.min(N - 1, Math.floor(((v[i] - lo) / (hi - lo)) * (N - 1))));
    hist[b]++;
  }
  let sum = 0; for (let i = 0; i < N; i++) sum += i * hist[i];
  let wB = 0, sB = 0, best = 0, th = 0;
  for (let i = 0; i < N; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = v.length - wB; if (!wF) break;
    sB += i * hist[i];
    const mB = sB / wB, mF = (sum - sB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; th = i; }
  }
  return lo + (th / (N - 1)) * (hi - lo);
}

// 떨어진 점·화면 테두리처럼 숫자가 아닌 덩어리 지우기
function clean(bin, W, H) {
  const lab = new Int32Array(W * H).fill(-1);
  const stack = [];
  for (let s = 0; s < W * H; s++) {
    if (!bin[s] || lab[s] >= 0) continue;
    const pix = [];
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    stack.push(s); lab[s] = s;
    while (stack.length) {
      const p = stack.pop(); pix.push(p);
      const x = p % W, y = (p / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [p - 1, p + 1, p - W, p + W]) {
        if (q < 0 || q >= W * H) continue;
        if ((q === p - 1 && x === 0) || (q === p + 1 && x === W - 1)) continue;
        if (bin[q] && lab[q] < 0) { lab[q] = s; stack.push(q); }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const edge = x0 === 0 || y0 === 0 || x1 === W - 1 || y1 === H - 1;
    const tiny = pix.length < 10;
    const frame = (bw > 0.6 * W && bh > 0.5 * H) || (edge && (bw > 0.4 * W || bh > 0.45 * H)) || bw > 0.85 * W;
    if (tiny || frame) for (const p of pix) bin[p] = 0;
  }
}

function shear(bin, W, H, s) {
  if (!s) return bin;
  const out = new Uint8Array(W * H), cy = H / 2;
  for (let y = 0; y < H; y++) {
    const dx = Math.round(s * (cy - y));
    for (let x = 0; x < W; x++) {
      const sx = x + dx;
      if (sx >= 0 && sx < W) out[y * W + x] = bin[y * W + sx];
    }
  }
  return out;
}

// 숫자 하나 읽기: 7개 획 자리에 잉크가 있는지 본다
function classify(bin, W, b) {
  const { x0, y0, w, h } = b;
  if (w < 0.42 * h) return 1;
  const at = (x, y) => bin[y * W + x];
  const X = u => Math.min(x0 + w - 1, Math.max(x0, Math.round(x0 + u * (w - 1))));
  const Y = v => Math.min(y0 + h - 1, Math.max(y0, Math.round(y0 + v * (h - 1))));
  // 가로 획: 가운데 세로 띠에서 해당 높이에 잉크 줄이 있는지
  const hseg = (v0, v1) => {
    const xa = X(0.3), xb = X(0.7);
    let best = 0;
    for (let y = Y(v0); y <= Y(v1); y++) {
      let c = 0; for (let x = xa; x <= xb; x++) c += at(x, y);
      best = Math.max(best, c / (xb - xa + 1));
    }
    return best >= 0.5;
  };
  // 세로 획: 해당 높이의 가로 띠에서 왼쪽/오른쪽에 잉크 기둥이 있는지
  const vseg = (u0, u1, v0, v1) => {
    const ya = Y(v0), yb = Y(v1);
    let best = 0;
    for (let x = X(u0); x <= X(u1); x++) {
      let c = 0; for (let y = ya; y <= yb; y++) c += at(x, y);
      best = Math.max(best, c / (yb - ya + 1));
    }
    return best >= 0.5;
  };
  const segs = [
    hseg(0, 0.22), vseg(0.6, 1, 0.2, 0.36), vseg(0.6, 1, 0.64, 0.8), hseg(0.78, 1),
    vseg(0, 0.4, 0.64, 0.8), vseg(0, 0.4, 0.2, 0.36), hseg(0.38, 0.62),
  ];
  const key = segs.map(s => (s ? 1 : 0)).join('');
  return PATTERNS[key] ?? null;
}

// 잉크가 있는 줄(가로 띠)과 그 안의 숫자 칸 찾기
function runs(arr, minGapFn) {
  const out = [];
  let s = -1;
  for (let i = 0; i <= arr.length; i++) {
    const on = i < arr.length && arr[i];
    if (on && s < 0) s = i;
    if (!on && s >= 0) { out.push([s, i - 1]); s = -1; }
  }
  // 가까운 띠는 합친다
  for (let i = 0; i < out.length - 1;) {
    const a = out[i], b = out[i + 1], gap = b[0] - a[1] - 1;
    if (gap <= minGapFn(a, b)) { out.splice(i, 2, [a[0], b[1]]); } else i++;
  }
  return out;
}

function decode(bin, W, H, mode) {
  const rowInk = new Array(H).fill(0);
  for (let y = 0; y < H; y++) { let c = 0; for (let x = 0; x < W; x++) c += bin[y * W + x]; rowInk[y] = c >= 2; }
  const bands = runs(rowInk, (a, b) => Math.max(2, 0.08 * (b[1] - a[0]))).filter(([a, b]) => b - a + 1 >= 12);
  const lines = [];
  for (const [ya, yb] of bands) {
    const h = yb - ya + 1;
    const colInk = new Array(W).fill(0);
    for (let x = 0; x < W; x++) { let c = 0; for (let y = ya; y <= yb; y++) c += bin[y * W + x]; colInk[x] = c > 0; }
    const cols = runs(colInk, () => Math.max(1, Math.round(0.05 * h)));
    const boxes = [];
    for (const [xa, xb] of cols) {
      let top = yb, bot = ya;
      for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) if (bin[y * W + x]) { if (y < top) top = y; if (y > bot) bot = y; break; }
      const bh = bot - top + 1, bw = xb - xa + 1;
      if (bh < 0.6 * h || bw < 2) continue;
      boxes.push({ x0: xa, y0: top, w: bw, h: bh });
    }
    if (!boxes.length) continue;
    const hh = Math.max(...boxes.map(b => b.h));
    const digits = boxes.map(b => ({ b, d: classify(bin, W, b) }));
    lines.push({ y: ya, h: hh, digits });
  }
  if (!lines.length) return { score: -1 };
  const maxH = Math.max(...lines.map(l => l.h));
  const big = lines.filter(l => l.h >= 0.35 * maxH);
  // 한 줄에서 읽은 숫자: 앞뒤의 읽지 못한 칸(아이콘 등)은 버린다
  const num = l => {
    const ds = l.digits.map(x => x.d);
    while (ds.length && ds[0] == null) ds.shift();
    while (ds.length && ds[ds.length - 1] == null) ds.pop();
    if (!ds.length || ds.some(d => d == null) || ds.length > 3) return null;
    return Number(ds.join(''));
  };
  const cand = big.map(l => ({ ...l, n: num(l) })).filter(l => l.n != null);
  const byH = [...cand].sort((a, b) => b.h - a.h);
  const top2 = byH.slice(0, 2).sort((a, b) => a.y - b.y);
  const rest = byH.slice(2).sort((a, b) => b.h - a.h || b.y - a.y);
  const decoded0 = big.reduce((s, l) => s + l.digits.filter(x => x.d != null).length, 0);
  const failed0 = big.reduce((s, l) => s + l.digits.filter(x => x.d == null).length, 0);
  // 혈당계: 가장 큰 숫자 하나
  if (mode === 'one') {
    const v = byH[0]?.n ?? null, ok = v != null && v >= 20 && v <= 600;
    return { score: 10 * ok + decoded0 - 2 * failed0, result: { value: ok ? v : null } };
  }
  const sys = top2[0]?.n ?? null, dia = top2[1]?.n ?? null, pulse = rest[0]?.n ?? null;
  const okS = sys != null && sys >= 60 && sys <= 260;
  const okD = dia != null && dia >= 30 && dia <= 160 && (!okS || dia < sys);
  const okP = pulse != null && pulse >= 30 && pulse <= 220;
  const decoded = big.reduce((s, l) => s + l.digits.filter(x => x.d != null).length, 0);
  const failed = big.reduce((s, l) => s + l.digits.filter(x => x.d == null).length, 0);
  return {
    score: 10 * (okS + okD + okP) + decoded - 2 * failed,
    result: { sys: okS ? sys : null, dia: okD ? dia : null, pulse: okP ? pulse : null },
  };
}

// 사진(캔버스)에서 혈압 숫자 읽기 → { sys, dia, pulse } (못 읽은 칸은 null)
export function readDisplay(src, mode = 'bp') {
  const H = 260;
  let W = Math.round((src.width * H) / src.height);
  if (W > 520) W = 520;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  const g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const bg = boxBlur(g, W, H, Math.round(H / 6));
  let best = { score: -1 };
  // 어두운 숫자(보통 혈압계)와 밝은 숫자(불 켜지는 혈압계) 둘 다 해 보고 더 잘 읽힌 쪽을 쓴다
  for (const dark of [true, false]) {
    const c = new Float32Array(W * H);
    // 바탕 밝기와의 차이를 바탕 밝기로 나눈다 (어두운 바탕에서 잡음이 커지지 않게 30을 더함)
    for (let i = 0; i < W * H; i++) { const n = (g[i] - bg[i]) / (bg[i] + 30); c[i] = dark ? -n : n; }
    const t = Math.max(0.1, otsu(c, -0.5, 1));
    const bin = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) bin[i] = c[i] > t ? 1 : 0;
    clean(bin, W, H);
    for (const s of SHEARS) {
      const r = decode(shear(bin, W, H, s), W, H, mode);
      if (r.score > best.score) best = r;
    }
  }
  return best.result || (mode === 'one' ? { value: null } : { sys: null, dia: null, pulse: null });
}

// ── 카메라 화면 ──
// 네모 안에 혈압계 숫자 화면을 맞추고 "찍기"를 누르면 숫자를 읽는다.
// opts.mode: 'bp'(혈압계: 위·아래·맥박) 또는 'one'(혈당계: 숫자 하나)
export function openPhotoReader(onResult, opts = {}) {
  const mode = opts.mode || 'bp';
  const what = mode === 'one' ? '혈당계' : '혈압계';
  const ov = document.createElement('div');
  ov.className = 'camov';
  ov.innerHTML = `
    <video playsinline muted autoplay></video>
    <div class="cam-shade"></div>
    <div class="cam-frame ${mode === 'one' ? 'wide' : ''}"><i></i><i></i><i></i><i></i></div>
    <p class="cam-hint">${what}의 <b>숫자 화면</b>이 네모 안에 꽉 차게 맞춰 주세요.<br>불빛이 비치면 핸드폰을 살짝 기울여요.</p>
    <div class="cam-bar">
      <button class="cam-side" data-close><i class="material-icons">close</i><span>닫기</span></button>
      <button class="cam-shot" data-shot aria-label="찍기"><i class="material-icons">photo_camera</i></button>
      <label class="cam-side"><input type="file" accept="image/*" hidden><i class="material-icons">photo_library</i><span>사진 고르기</span></label>
    </div>
    <div class="cam-review" hidden></div>`;
  document.body.appendChild(ov);
  document.body.classList.add('camopen');
  const video = ov.querySelector('video');
  let stream = null;

  const close = () => {
    stream?.getTracks().forEach(t => t.stop());
    ov.remove();
    document.body.classList.remove('camopen');
  };
  const hint = t => { ov.querySelector('.cam-hint').innerHTML = t; };

  navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
    .then(s => { stream = s; video.srcObject = s; return video.play(); })
    .catch(() => hint(`카메라를 켤 수 없어요. 아래 <b>"사진 고르기"</b>로 ${what} 화면 사진을 골라 주세요.`));

  // 화면에 보이는 네모 부분만 잘라 오기 (영상은 화면을 꽉 채우게 확대돼 있다)
  const grabFrame = () => {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return null;
    const r = video.getBoundingClientRect(), f = ov.querySelector('.cam-frame').getBoundingClientRect();
    const scale = Math.max(r.width / vw, r.height / vh);
    const offX = (r.width - vw * scale) / 2, offY = (r.height - vh * scale) / 2;
    const sx = (f.left - r.left - offX) / scale, sy = (f.top - r.top - offY) / scale;
    const sw = f.width / scale, sh = f.height / scale;
    const cv = document.createElement('canvas');
    cv.width = Math.round(sw); cv.height = Math.round(sh);
    cv.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    return cv;
  };

  const review = cv => {
    const r = readDisplay(cv, mode);
    const want = mode === 'one' ? 1 : 3;
    const got = (mode === 'one' ? [r.value] : [r.sys, r.dia, r.pulse]).filter(v => v != null).length;
    const box = ov.querySelector('.cam-review');
    const cell = (n, v) => `<div class="rv"><span>${n}</span><b>${v ?? '?'}</b></div>`;
    box.innerHTML = `<div class="rv-panel">
      <img alt="찍은 ${what} 화면" src="${cv.toDataURL('image/jpeg', 0.8)}">
      ${got ? `<div class="rv-nums ${mode === 'one' ? 'one' : ''}">${mode === 'one' ? cell('혈당 mg/dL', r.value) : cell('위', r.sys) + cell('아래', r.dia) + cell('맥박', r.pulse)}</div>
        <p>${got === want ? `숫자를 읽었어요. ${what} 화면과 같은지 확인해 주세요.` : '일부만 읽었어요. 못 읽은 칸(?)은 직접 맞춰 주세요.'}</p>`
        : '<p class="warn">숫자를 읽지 못했어요. 네모 안에 숫자 화면만 꽉 차게 맞추고, 불빛이 비치지 않게 다시 찍어 주세요.</p>'}
      <div class="row2">
        <button class="btn" data-again><i class="material-icons">replay</i>다시 찍기</button>
        ${got ? '<button class="btn primary" data-use><i class="material-icons">check</i>이 숫자 쓰기</button>' : '<button class="btn" data-close><i class="material-icons">edit</i>직접 넣기</button>'}
      </div></div>`;
    box.hidden = false;
    box.querySelector('[data-use]')?.addEventListener('click', () => { close(); onResult(r); });
    box.querySelector('[data-again]').addEventListener('click', () => { box.hidden = true; });
    box.querySelector('[data-close]')?.addEventListener('click', close);
  };

  ov.querySelector('[data-close]').addEventListener('click', close);
  ov.querySelector('[data-shot]').addEventListener('click', () => {
    const cv = grabFrame();
    if (!cv) { hint('카메라가 아직 켜지지 않았어요. 잠시 뒤 다시 눌러 주세요.'); return; }
    try { navigator.vibrate?.(15); } catch {}
    review(cv);
  });
  ov.querySelector('input[type=file]').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      review(cv);
    };
    img.src = URL.createObjectURL(file);
  });
}
