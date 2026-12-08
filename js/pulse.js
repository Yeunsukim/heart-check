// 카메라로 손가락 맥박 재기
// 손가락이 카메라를 덮고 있는 동안의 밝기를 "구간"으로 모은다.
import { fakeRR, fakePPG, segmentRR, median, pulseShape } from './signal.js?v=20261208p';

export const MEASURE_SEC = 60;
const SETTLE_MS = 1500; // 손가락을 대고 처음 1.5초는 흔들려서 버린다
const LOST_FRAMES = 12; // 이만큼 연속으로 손가락이 안 보이면 떨어진 것으로 본다

export class PulseMeter {
  constructor({ video, onStatus, onProgress, onSample, onBpm, onDone }) {
    Object.assign(this, { video, onStatus, onProgress, onSample, onBpm, onDone });
    this.segments = [];
    this.cur = null;
    this.acc = 0; // 손가락이 붙어 있던 누적 시간(ms)
    this.lost = 0;
    this.stopped = false;
    this.torch = false;
    this.cv = document.createElement('canvas');
    this.cv.width = 40; this.cv.height = 30;
    this.cx = this.cv.getContext('2d', { willReadFrequently: true });
    this.lastBpmAt = 0;
  }

  async start() {
    const test = new URLSearchParams(location.search).get('test');
    if (test) return this.startFake(test);
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocam');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } },
    });
    const track = this.stream.getVideoTracks()[0];
    this.track = track;
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => {});
    // 플래시 켜기 (안 되는 핸드폰도 있다: 아이폰 사파리 등)
    try {
      const cap = track.getCapabilities ? track.getCapabilities() : {};
      if (cap.torch) { await track.applyConstraints({ advanced: [{ torch: true }] }); this.torch = true; }
    } catch { this.torch = false; }
    try { this.wake = await navigator.wakeLock?.request('screen'); } catch {}
    this.loop();
    return { torch: this.torch };
  }

  // 시험 모드: 주소 끝에 ?test=normal (또는 af, slow, fast, pvc, sinusarr, motion)
  startFake(kind) {
    const motion = kind === 'motion';
    // 파형 모양 시험: young(말랑) · older(나이 든) · stiff(딱딱)
    const SHAPE = { young: { dia: 0.42, diaAmp: 0.5, diaW: 0.07 }, older: { dia: 0.30, diaAmp: 0.45, diaW: 0.09 }, stiff: { dia: 0.22, diaAmp: 0.6, diaW: 0.08 } };
    const rrKind = motion || SHAPE[kind] ? 'normal' : kind;
    const sig = fakePPG(fakeRR(rrKind, MEASURE_SEC + 10, 5), { motion, noise: motion ? 2 : 0.6, ...(SHAPE[kind] || {}) });
    const t0 = performance.now();
    let i = 0;
    const tick = () => {
      if (this.stopped) return;
      const el = performance.now() - t0 + 800; // 처음 0.8초는 손가락 없는 척
      while (i < sig.t.length && sig.t[i] <= el - 800) {
        this.feed(sig.t[i] + t0 + 800, sig.r[i], sig.g[i], 20, true);
        i++;
      }
      if (el < 800) this.feed(performance.now(), 60, 60, 60, false);
      requestAnimationFrame(tick);
    };
    this.torch = true;
    requestAnimationFrame(tick);
    return { torch: true, fake: true };
  }

  loop() {
    const v = this.video;
    const step = (now) => {
      if (this.stopped) return;
      if (v.readyState >= 2 && v.videoWidth) {
        // 가운데 부분만 작게 줄여 평균 색을 낸다
        const s = Math.min(v.videoWidth, v.videoHeight) * 0.6;
        this.cx.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, 40, 30);
        const d = this.cx.getImageData(0, 0, 40, 30).data;
        let r = 0, g = 0, b = 0;
        for (let k = 0; k < d.length; k += 4) { r += d[k]; g += d[k + 1]; b += d[k + 2]; }
        const n = d.length / 4;
        r /= n; g /= n; b /= n;
        const finger = r > 45 && r > 1.7 * g && r > 1.7 * b;
        this.feed(now ?? performance.now(), r, g, b, finger);
      }
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step);
      else requestAnimationFrame(step);
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step);
    else requestAnimationFrame(step);
  }

  feed(t, r, g, b, finger) {
    if (this.stopped) return;
    if (finger) {
      this.lost = 0;
      if (!this.cur) {
        this.cur = { t: [], r: [], g: [], start: t };
        this.onStatus?.('settle');
      }
      const c = this.cur;
      if (t - c.start < SETTLE_MS) return;
      if (c.t.length === 0) this.onStatus?.('measure');
      const prev = c.t[c.t.length - 1];
      c.t.push(t); c.r.push(r); c.g.push(g);
      if (prev != null) this.acc += Math.min(200, t - prev);
      this.onSample?.(r > 245 ? -g : -r);
      this.onProgress?.(Math.min(1, this.acc / (MEASURE_SEC * 1000)), Math.max(0, MEASURE_SEC - this.acc / 1000));
      if (t - this.lastBpmAt > 2000 && c.t.length > 30 * 8) { this.lastBpmAt = t; this.liveBpm(); }
      if (this.acc >= MEASURE_SEC * 1000) this.finish();
    } else if (this.cur) {
      this.lost++;
      if (this.lost >= LOST_FRAMES) {
        this.closeSegment();
        this.onStatus?.('lost');
      }
    } else {
      this.onStatus?.('wait');
    }
  }

  // 최근 10초로 지금 맥박을 대충 보여 준다
  liveBpm() {
    const c = this.cur, n = c.t.length, k = Math.max(0, n - 300);
    const seg = segmentRR({ t: c.t.slice(k), r: c.r.slice(k), g: c.g.slice(k) });
    const rr = seg.rr.filter(v => v != null);
    if (rr.length >= 4) this.onBpm?.(Math.round(60 / median(rr)));
  }

  closeSegment() {
    if (this.cur && this.cur.t.length > 30 * 6) this.segments.push(this.cur);
    this.cur = null;
  }

  finish() {
    if (this.stopped) return;
    this.closeSegment();
    const segs = this.segments.map(s => segmentRR(s));
    // 맥박 파형 모양: 좋은 박동이 가장 많은 구간 하나로 본다
    let shape = null;
    try {
      const all = this.segments.map((s, i) => pulseShape(s, segs[i])).filter(Boolean);
      shape = all.filter(x => !x.bad && x.fit >= 0.9).sort((a, b) => b.beats - a.beats)[0] || (all.length ? { bad: 'noisy' } : null);
    } catch { shape = null; }
    this.stop();
    this.onDone?.(segs, shape);
  }

  stop() {
    this.stopped = true;
    try { this.wake?.release(); } catch {}
    if (this.track && this.torch) { try { this.track.applyConstraints({ advanced: [{ torch: false }] }); } catch {} }
    this.stream?.getTracks().forEach(t => t.stop());
    if (this.video) this.video.srcObject = null;
  }
}
