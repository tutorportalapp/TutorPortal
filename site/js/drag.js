// Drag and drop with a mouse, a finger or a pen. Built on pointer events: no library, no browser drag-and-drop.
//   TPDrag.attach(el, { data, label, targets, accepts, onDrop, handle })
//     el       the thing you pick up
//     data     handed back to onDrop
//     label    text on the small card that follows the pointer (a string, or a function that returns one)
//     targets  CSS selector for the places it can be dropped
//     accepts  optional (targetEl, data) => true when that target may take it
//     handle   optional child of el. Touch screens pick the card up only by this, so the rest of the card still scrolls the page.
//              A mouse or pen can pick the card up anywhere except on its buttons and links.
//     onDrop   (targetEl, data) => void
//     describe optional (targetEl) => short phrase read out by screen readers while the card is over that target
// Every drag also has a button or keyboard route on the page that uses it. This is the quick way, not the only way.
(() => {
  const STEP = 6;       // pixels to move before a press becomes a drag, so a click is still a click
  const EDGE = 72;      // pixels from the top or bottom of the window where the page starts to scroll
  let busy = false;     // one drag at a time

  function liveRegion() {
    let r = document.getElementById('dragLive');
    if (!r) {
      r = document.createElement('div');
      r.id = 'dragLive';
      r.className = 'sr-only';
      r.setAttribute('role', 'status');
      r.setAttribute('aria-live', 'polite');
      document.body.append(r);
    }
    return r;
  }
  const say = (t) => { liveRegion().textContent = t; };

  function attach(el, o) {
    let s = null;
    const text = () => (typeof o.label === 'function' ? o.label() : o.label) || '';
    el.addEventListener('dragstart', (e) => e.preventDefault()); // images and links inside must not start the browser's own drag

    function targetAt(x, y) {
      const hit = document.elementFromPoint(x, y);
      const t = hit && hit.closest ? hit.closest(o.targets) : null;
      return t && (!o.accepts || o.accepts(t, o.data)) ? t : null;
    }
    function mark(t) {
      if (t === s.over) return;
      if (s.over) s.over.classList.remove('is-drop');
      s.over = t;
      if (t) { t.classList.add('is-drop'); say(o.describe ? o.describe(t) : 'Over a place you can drop it. Release to drop.'); }
    }
    function place(x, y) {
      s.ghost.style.transform = `translate3d(${Math.round(x + 14)}px, ${Math.round(y + 14)}px, 0)`;
      mark(targetAt(x, y));
    }
    function begin() {
      s.on = true; busy = true;
      s.ghost = document.createElement('div');
      s.ghost.className = 'drag-ghost';
      s.ghost.setAttribute('aria-hidden', 'true');
      s.ghost.textContent = text();
      document.body.append(s.ghost);
      document.body.classList.add('is-dragging');
      el.classList.add('is-lifted');
      say(`Picked up ${text()}. Move over a place to drop it, or press Escape to cancel.`);
      const tick = () => {
        if (!s || !s.on) return;
        const y = s.y;
        const v = y < EDGE ? -Math.ceil((EDGE - y) / 5) : y > innerHeight - EDGE ? Math.ceil((y - (innerHeight - EDGE)) / 5) : 0;
        if (v) { scrollBy(0, v); place(s.x, s.y); }
        s.raf = requestAnimationFrame(tick);
      };
      s.raf = requestAnimationFrame(tick);
    }
    function end() {
      if (!s) return;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('keydown', key, true);
      cancelAnimationFrame(s.raf);
      if (s.ghost) s.ghost.remove();
      if (s.over) s.over.classList.remove('is-drop');
      document.body.classList.remove('is-dragging');
      el.classList.remove('is-lifted');
      try { el.releasePointerCapture(s.id); } catch { /* not captured */ }
      if (s.on) busy = false;
      s = null;
    }
    function move(e) {
      if (!s || e.pointerId !== s.id) return;
      if (!s.on) {
        if (Math.hypot(e.clientX - s.sx, e.clientY - s.sy) < STEP) return;
        begin();
      }
      e.preventDefault();
      s.x = e.clientX; s.y = e.clientY;
      place(s.x, s.y);
    }
    function up(e) {
      if (!s || e.pointerId !== s.id) return;
      const was = s.on;
      const t = was ? targetAt(e.clientX, e.clientY) : null;
      end();
      if (!was) return;
      // the click that follows a drag must not open or press whatever was under the pointer
      const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', swallow, true);
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      if (t) { say('Dropped.'); o.onDrop(t, o.data); } else say('Not dropped. Nothing changed.');
    }
    function cancel(e) {
      if (!s || e.pointerId !== s.id) return;
      const was = s.on;
      end();
      if (was) say('Drag cancelled. Nothing changed.');
    }
    function key(e) {
      if (e.key !== 'Escape' || !s || !s.on) return;
      e.preventDefault(); e.stopPropagation();
      end();
      say('Drag cancelled. Nothing changed.');
    }

    el.addEventListener('pointerdown', (e) => {
      if (busy || s) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const t = e.target;
      const onHandle = !!(o.handle && t && o.handle.contains(t));
      if (!onHandle && t.closest && t.closest('a, button, input, select, textarea, label, summary')) return;
      if (e.pointerType === 'touch' && !onHandle) return;
      s = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, on: false, over: null, ghost: null, raf: 0 };
      try { el.setPointerCapture(e.pointerId); } catch { /* the pointer may already be gone */ }
      document.addEventListener('pointermove', move, { passive: false });
      document.addEventListener('pointerup', up);
      document.addEventListener('pointercancel', cancel);
      document.addEventListener('keydown', key, true);
    });
  }

  window.TPDrag = { attach };
})();
