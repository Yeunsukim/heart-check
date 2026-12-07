// 길게 눌러 끌어서 순서 바꾸기 (손가락·마우스 모두)
// 짧게 누르거나 쓸어 넘기면 평소처럼 화면이 움직이고, 길게 눌렀을 때만 옮기기가 시작된다.
const HOLD_MS = 380;   // 이만큼 누르고 있으면 옮기기 시작
const SLOP = 10;       // 그 전에 이만큼 움직이면 화면 넘기기로 본다
const CORE = 0.22;     // 다른 칸의 가장자리 22%는 무시 (칸 한가운데에 와야 자리 바꿈 → 떨림 방지)

export function enableReorder(box, itemSel, onChange, onMode) {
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
    st.raf = requestAnimationFrame(tick);
  }

  // 화면 한 장 그릴 때마다 한 번만: 저절로 넘기기 + 칸 따라오기
  function tick() {
    if (!st?.dragging) return;
    autoScroll();
    follow();
    st.raf = requestAnimationFrame(tick);
  }

  // 손가락 위치를 상자 안 좌표로 (움직이는 효과와 상관없는 원래 자리 기준)
  function local() {
    const b = box.getBoundingClientRect();
    return { px: st.x - b.left, py: st.y - b.top };
  }

  function follow() {
    const el = st.el;
    const { px, py } = local();
    // 손가락이 다른 칸의 한가운데 부분에 들어왔을 때만 자리를 바꾼다
    const list = items();
    const under = list.find(n => {
      if (n === el) return false;
      const w = n.offsetWidth, h = n.offsetHeight;
      return px > n.offsetLeft + w * CORE && px < n.offsetLeft + w * (1 - CORE)
          && py > n.offsetTop + h * CORE && py < n.offsetTop + h * (1 - CORE);
    });
    if (under) {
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
        n.getBoundingClientRect(); // 바로 적용
        n.style.transition = 'transform .2s ease';
        n.style.transform = '';
      }
    }
    el.style.transform = `translate(${px - st.grabX - el.offsetLeft}px, ${py - st.grabY - el.offsetTop}px) scale(1.04)`;
  }

  // 화면 맨 위나 아래 메뉴 바로 위까지 끌면 천천히 넘기기
  function autoScroll() {
    const nav = document.querySelector('.nav');
    const head = document.querySelector('header.top');
    const bottom = nav && nav.offsetParent !== null ? nav.getBoundingClientRect().top : innerHeight;
    const top = head ? Math.max(0, head.getBoundingClientRect().bottom) : 0;
    const edge = 60;
    let v = 0;
    if (st.y < top + edge) v = -Math.min(8, Math.ceil((top + edge - st.y) / 6));
    else if (st.y > bottom - edge) v = Math.min(8, Math.ceil((st.y - (bottom - edge)) / 6));
    if (v) scrollBy(0, v);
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

  // 순서 바꾸기 모드: 켜져 있으면 칸 위에서 화면 넘기기가 멈추고, 누르자마자 바로 끌 수 있다
  let editing = false;
  function setEditing(on) {
    editing = !!on;
    box.classList.toggle('editing', editing);
    onMode?.(editing);
  }

  box.addEventListener('pointerdown', e => {
    if (e.button > 0 || st) return;
    const el = e.target.closest(itemSel);
    if (!el || !box.contains(el)) return;
    st = { el, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, id: e.pointerId, dragging: false };
    if (editing) { begin(); return; }
    // 모드가 꺼져 있을 때 길게 누르면 모드를 켠다
    st.timer = setTimeout(() => { if (st && !st.dragging) { setEditing(true); begin(); } }, HOLD_MS);
  });
  // 움직임은 위치만 기억하고, 실제 그리기는 tick에서 한 번만
  addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    st.x = e.clientX; st.y = e.clientY;
    if (!st.dragging && Math.hypot(st.x - st.sx, st.y - st.sy) > SLOP) { clearTimeout(st.timer); st = null; }
  });
  addEventListener('pointerup', end);
  // 브라우저가 화면 넘기기로 손가락을 가져가면(pointercancel) 칸을 제자리에 내려놓는다
  addEventListener('pointercancel', e => { if (st && e.pointerId === st.id) end(); });
  // 옮기는 동안에는 화면이 같이 넘어가지 않게 막는다 (아이폰은 touchmove를 막아야 한다)
  box.addEventListener('touchmove', e => {
    if (!st?.dragging && !(editing && st)) return;
    if (e.cancelable) e.preventDefault();
    const t = e.touches[0];
    if (t && st) { st.x = t.clientX; st.y = t.clientY; }
  }, { passive: false });
  box.addEventListener('touchend', () => { if (st?.dragging) end(); });
  box.addEventListener('touchcancel', () => { if (st?.dragging) end(); });

  return { setEditing, isEditing: () => editing };
  // 길게 누를 때 뜨는 메뉴(복사 등)와 글자 선택 막기
  box.addEventListener('contextmenu', e => { if (e.target.closest(itemSel)) e.preventDefault(); });
  box.addEventListener('selectstart', e => { if (e.target.closest?.(itemSel) || e.target.parentElement?.closest(itemSel)) e.preventDefault(); });
}
