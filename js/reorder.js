// 길게 눌러 끌어서 순서 바꾸기 (손가락·마우스 모두)
// 짧게 누르거나 쓸어 넘기면 평소처럼 화면이 움직이고, 길게 눌렀을 때만 옮기기가 시작된다.
const HOLD_MS = 380;   // 이만큼 누르고 있으면 옮기기 시작
const SLOP = 10;       // 그 전에 이만큼 움직이면 화면 넘기기로 본다

export function enableReorder(box, itemSel, onChange) {
  let st = null; // 진행 중인 누르기 상태

  const items = () => [...box.querySelectorAll(itemSel)];

  function begin() {
    const el = st.el;
    const r = el.getBoundingClientRect();
    st.grabX = st.x - r.left;
    st.grabY = st.y - r.top;
    st.dragging = true;
    st.before = items().map(i => i.dataset.id).join();
    try { getSelection()?.removeAllRanges(); } catch {}
    el.classList.add('lift');
    box.classList.add('sorting');
    try { navigator.vibrate?.(15); } catch {}
    follow();
    st.raf = requestAnimationFrame(autoScroll);
  }

  // 끌고 있는 칸을 손가락 위치에 붙이고, 아래에 있는 칸과 자리를 바꾼다
  function follow() {
    const el = st.el;
    el.style.transform = '';
    const under = document.elementsFromPoint(st.x, st.y).find(n => n !== el && n.matches?.(itemSel) && box.contains(n));
    if (under) {
      const list = items();
      const from = list.indexOf(el), to = list.indexOf(under);
      const first = new Map(list.map(n => [n, n.getBoundingClientRect()]));
      if (from < to) under.after(el); else under.before(el);
      // 다른 칸들은 새 자리로 부드럽게 미끄러지게
      for (const n of list) {
        if (n === el) continue;
        const a = first.get(n), b = n.getBoundingClientRect();
        const dx = a.left - b.left, dy = a.top - b.top;
        if (!dx && !dy) continue;
        n.style.transition = 'none';
        n.style.transform = `translate(${dx}px, ${dy}px)`;
        requestAnimationFrame(() => { n.style.transition = 'transform .22s ease'; n.style.transform = ''; });
      }
    }
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${st.x - st.grabX - r.left}px, ${st.y - st.grabY - r.top}px) scale(1.06)`;
  }

  // 화면 위·아래 끝 가까이 끌면 저절로 넘기기
  function autoScroll() {
    if (!st?.dragging) return;
    const edge = 110;
    let v = 0;
    if (st.y < edge) v = -Math.ceil((edge - st.y) / 8);
    else if (st.y > innerHeight - edge) v = Math.ceil((st.y - (innerHeight - edge)) / 8);
    if (v) { scrollBy(0, v); follow(); }
    st.raf = requestAnimationFrame(autoScroll);
  }

  function end() {
    if (!st) return;
    clearTimeout(st.timer);
    cancelAnimationFrame(st.raf);
    if (st.dragging) {
      const el = st.el;
      el.classList.remove('lift');
      el.classList.add('drop');
      el.style.transition = 'transform .2s ease';
      el.style.transform = '';
      setTimeout(() => { el.classList.remove('drop'); el.style.transition = ''; }, 220);
      box.classList.remove('sorting');
      const after = items().map(i => i.dataset.id);
      if (after.join() !== st.before) onChange?.(after);
      // 놓은 직후 눌림으로 처리되지 않게
      const stop = e => { e.stopPropagation(); e.preventDefault(); };
      box.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => box.removeEventListener('click', stop, { capture: true }), 50);
    }
    st = null;
  }

  box.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const el = e.target.closest(itemSel);
    if (!el || !box.contains(el)) return;
    st = { el, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId, dragging: false };
    st.timer = setTimeout(() => { if (st && !st.dragging) begin(); }, HOLD_MS);
  });
  addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    st.x = e.clientX; st.y = e.clientY;
    if (!st.dragging) {
      if (Math.hypot(st.x - st.sx, st.y - st.sy) > SLOP) { clearTimeout(st.timer); st = null; }
      return;
    }
    follow();
  });
  addEventListener('pointerup', end);
  // 옮기는 중에 브라우저가 손가락 추적을 끊어도(pointercancel) 아래 터치 신호로 계속한다
  addEventListener('pointercancel', () => { if (st && !st.dragging) end(); });
  // 옮기는 동안에는 화면이 같이 넘어가지 않게 막는다 (아이폰은 touchmove를 막아야 한다)
  box.addEventListener('touchmove', e => {
    if (!st?.dragging) return;
    e.preventDefault();
    const t = e.touches[0];
    if (t) { st.x = t.clientX; st.y = t.clientY; follow(); }
  }, { passive: false });
  box.addEventListener('touchend', () => { if (st?.dragging) end(); });
  box.addEventListener('touchcancel', () => { if (st?.dragging) end(); });
  // 길게 누를 때 뜨는 메뉴(복사 등)와 글자 선택 막기
  box.addEventListener('contextmenu', e => { if (e.target.closest(itemSel)) e.preventDefault(); });
  box.addEventListener('selectstart', e => { if (e.target.closest?.(itemSel) || e.target.parentElement?.closest(itemSel)) e.preventDefault(); });
}
