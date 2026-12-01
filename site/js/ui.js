// Small shared UI pieces: light/dark theme, toasts, skip link, animated expanding filter groups, empty states.
(() => {
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;

  // ---- theme (set before first paint) ----
  const getTheme = () => {
    // A saved choice wins. With none, follow the visitor's device: dark if the device is set to dark, otherwise light.
    try { const saved = localStorage.getItem('tp.theme'); if (saved === 'light' || saved === 'dark') return saved; } catch {}
    try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch { return 'dark'; }
  };
  root.dataset.theme = getTheme();

  const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

  function paintTheme() {
    const light = root.dataset.theme === 'light';
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      const lab = b.querySelector('.tt-label');
      if (lab) lab.textContent = light ? 'Switch to dark mode' : 'Switch to light mode';
      else {
        b.innerHTML = light ? MOON : SUN;
        b.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
        b.title = light ? 'Dark mode' : 'Light mode';
      }
    });
  }
  // Wires every [data-theme-toggle] control (header icon, phone menu row, account menu row). Safe to call again for new ones.
  function themeButton() {
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      if (b.dataset.wired) return;
      b.dataset.wired = '1';
      b.addEventListener('click', () => {
        root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
        try { localStorage.setItem('tp.theme', root.dataset.theme); } catch {}
        paintTheme();
      });
    });
    paintTheme();
  }
  // Phone menu button: shows/hides the main nav.
  function menuButton() {
    const btn = document.getElementById('menuBtn'), nav = document.getElementById('siteNav');
    if (!btn || !nav) return;
    const set = (open) => { nav.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); set(!nav.classList.contains('open')); });
    document.addEventListener('click', (e) => { if (!nav.contains(e.target) && e.target !== btn) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); btn.focus(); } });
  }

  // ---- toast ----
  function toast(msg) {
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      document.body.append(box);
    }
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    box.append(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 2600);
  }

  // ---- empty state ----  actions: [{ label, href?, onClick?, primary? }]
  function empty(title, text, actions = []) {
    const d = document.createElement('div');
    d.className = 'empty-state';
    d.innerHTML = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M24 12c-4-3-10-4-17-4v28c7 0 13 1 17 4 4-3 10-4 17-4V8c-7 0-13 1-17 4z"/><path d="M24 12v28"/></svg>';
    const h = document.createElement('h3'); h.textContent = title;
    const p = document.createElement('p'); p.textContent = text;
    d.append(h, p);
    if (actions.length) {
      const row = document.createElement('div');
      row.className = 'actions';
      actions.forEach((a) => {
        const el = document.createElement(a.href ? 'a' : 'button');
        el.className = 'btn' + (a.primary ? ' primary' : '');
        el.textContent = a.label;
        if (a.href) el.href = a.href; else el.addEventListener('click', a.onClick);
        row.append(el);
      });
      d.append(row);
    }
    return d;
  }

  // ---- expanding filter groups: arrow rotates, list slides down from the summary ----
  document.addEventListener('click', (e) => {
    const s = e.target.closest && e.target.closest('details.group > summary');
    if (!s) return;
    e.preventDefault();
    const d = s.parentElement;
    const inner = d.querySelector('.inner');
    if (d._anim) { d._anim.cancel(); d._anim = null; }
    const opening = !d.classList.contains('is-open');
    d.classList.toggle('is-open', opening);
    if (opening) d.open = true;
    s.setAttribute('aria-expanded', String(opening));
    if (reduced() || !inner) { if (!opening) d.open = false; return; }
    const cs = getComputedStyle(inner);
    const pad = { paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom };
    const full = inner.scrollHeight;
    const closed = { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0, transform: 'translateY(-8px)' };
    const open = { height: full + 'px', ...pad, opacity: 1, transform: 'translateY(0)' };
    const a = inner.animate(opening ? [closed, open] : [open, closed], { duration: opening ? 240 : 180, easing: 'cubic-bezier(.2,.7,.2,1)' });
    d._anim = a;
    a.onfinish = () => { d._anim = null; if (!opening) d.open = false; };
    a.oncancel = () => { d._anim = null; };
  });

  document.addEventListener('DOMContentLoaded', () => {
    themeButton();
    menuButton();
    const main = document.querySelector('main');
    if (main && !document.querySelector('.skip')) {
      main.id = main.id || 'main-content';
      main.tabIndex = -1;
      const a = document.createElement('a');
      a.className = 'skip';
      a.href = '#' + main.id;
      a.textContent = 'Skip to content';
      document.body.prepend(a);
    }
  });

  // ---- upgrade / message dialog ----
  // TPUI.dialog({ title, text, primary: { label, href|onClick }, secondary: 'Not now' })
  function dialog({ title, text, primary, secondary = 'Not now' }) {
    const d = document.createElement('dialog');
    d.className = 'tp-dialog';
    const h = document.createElement('h2'); h.textContent = title;
    const p = document.createElement('p'); p.textContent = text;
    const acts = document.createElement('div'); acts.className = 'tp-dialog-acts';
    const close = document.createElement('button'); close.className = 'btn'; close.textContent = secondary; close.onclick = () => d.close();
    if (primary) {
      const go = primary.href ? Object.assign(document.createElement('a'), { href: primary.href }) : document.createElement('button');
      go.className = 'btn primary'; go.textContent = primary.label;
      if (primary.onClick) go.onclick = () => { d.close(); primary.onClick(); };
      acts.append(go);
    }
    acts.append(close);
    d.append(h, p, acts);
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
  }
  // The standard "this is a Pro feature" prompt.
  const proPrompt = (feature) => dialog({
    title: 'This is a Pro feature',
    text: `${feature} is part of TutorPortal Pro: $5.99 a month, with a 7-day free trial.`,
    primary: { label: 'See Pro', href: 'pricing.html' },
  });

  window.TPUI = { toast, empty, reduced, dialog, proPrompt, themeButton };
})();
