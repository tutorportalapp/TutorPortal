// Shared auth helper (Supabase Auth). Exposes window.TP.
(() => {
  const cfg = window.TUTORPORTAL || {};
  const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  const local = ['localhost', '127.0.0.1', ''].includes(location.hostname);
  let client = null;

  let loading = null;
  function load() {
    if (client || !configured) return Promise.resolve(client);
    // One script load, however many callers ask at once.
    return (loading ||= new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
      s.onload = () => {
        client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
        resolve(client);
      };
      s.onerror = () => { loading = null; reject(new Error('Could not load the sign-in library.')); };
      document.head.append(s);
    }));
  }

  // Paper history store: Supabase table saved_papers when connected, localStorage in local demo mode.
  // Record: { id, title, settings:{mc:[unitKey],wr:[unitKey],answers}, completed, created_at, updated_at }
  const LS = 'tutorportal.papers';
  const lsRead = () => { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch { return []; } };
  const lsWrite = (v) => { try { localStorage.setItem(LS, JSON.stringify(v)); } catch {} };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const papers = {
    async list() {
      if (!configured) return lsRead().sort((x, y) => (y.updated_at || '').localeCompare(x.updated_at || ''));
      const c = await load();
      const { data, error } = await c.from('saved_papers').select('*').order('updated_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async get(id) { return (await papers.list()).find((p) => p.id === id) || null; },
    async add(rec) {
      const now = new Date().toISOString();
      if (!configured) {
        const r = { id: uid(), completed: false, created_at: now, updated_at: now, ...rec };
        lsWrite([r, ...lsRead()]);
        return r;
      }
      const c = await load();
      const { data, error } = await c.from('saved_papers').insert({ ...rec, updated_at: now }).select().single();
      if (error) throw error;
      return data;
    },
    async update(id, patch) {
      const now = new Date().toISOString();
      if (!configured) {
        lsWrite(lsRead().map((r) => (r.id === id ? { ...r, ...patch, updated_at: now } : r)));
        return;
      }
      const c = await load();
      const { error } = await c.from('saved_papers').update({ ...patch, updated_at: now }).eq('id', id);
      if (error) throw error;
    },
    async remove(ids) {
      if (!ids.length) return;
      if (!configured) { lsWrite(lsRead().filter((r) => !ids.includes(r.id))); return; }
      const c = await load();
      const { error } = await c.from('saved_papers').delete().in('id', ids);
      if (error) throw error;
    },
  };


  // Starred papers and questions. Supabase table `favourites` (kind 'paper'|'question', item_key) when connected;
  // falls back to this browser's localStorage if the table is missing or in local demo mode.
  // Keys: paper = "School|Year", question = "School|Year|Section|Q".
  const FLS = 'tutorportal.favs';
  const favs = {
    set: { paper: new Set(), question: new Set() },
    useLocal: !configured,
    async load() {
      const fromLocal = () => { try { const o = JSON.parse(localStorage.getItem(FLS) || '{}'); for (const k of ['paper', 'question']) favs.set[k] = new Set(o[k] || []); } catch {} };
      if (!configured) { fromLocal(); return favs.set; }
      try {
        const c = await load();
        const { data, error } = await c.from('favourites').select('kind,item_key');
        if (error) throw error;
        favs.set = { paper: new Set(), question: new Set() };
        data.forEach((r) => favs.set[r.kind] && favs.set[r.kind].add(r.item_key));
      } catch { favs.useLocal = true; fromLocal(); }
      return favs.set;
    },
    has(kind, key) { return favs.set[kind].has(key); },
    async toggle(kind, key) {
      const on = !favs.set[kind].has(key);
      on ? favs.set[kind].add(key) : favs.set[kind].delete(key);
      const saveLocal = () => { try { localStorage.setItem(FLS, JSON.stringify({ paper: [...favs.set.paper], question: [...favs.set.question] })); } catch {} };
      if (favs.useLocal) { saveLocal(); return on; }
      try {
        const c = await load();
        const { error } = on
          ? await c.from('favourites').upsert({ kind, item_key: key }, { onConflict: 'user_id,kind,item_key' })
          : await c.from('favourites').delete().eq('kind', kind).eq('item_key', key);
        if (error) throw error;
      } catch { favs.useLocal = true; saveLocal(); }
      return on;
    },
  };

  const TP = {
    configured,
    // Local-only preview so you can test the builder before Supabase is connected. Never active on the live site.
    demo: !configured && local,
    client: load,
    async session() {
      const c = await load();
      if (!c) return null;
      return (await c.auth.getSession()).data.session;
    },
    // Call at the top of any protected page. Sends visitors to login.html if not signed in.
    async requireLogin() {
      if (TP.demo) return { user: { email: 'demo@localhost', user_metadata: { display_name: 'Demo' } } };
      const s = await TP.session();
      if (!s) {
        location.replace('login.html?next=' + encodeURIComponent(location.pathname.split('/').pop() || 'builder.html'));
        return new Promise(() => {});
      }
      return s;
    },
    // True for visitors who are not logged in (never in local demo mode). Used for the limited Builder preview and the Library prompt.
    async isPreview() {
      if (TP.demo) return false;
      return !(await TP.session().catch(() => null));
    },
    async signOut() {
      const c = await load();
      if (c) await c.auth.signOut();
      location.href = 'index.html';
    },
    // Fills the nav "Log in" button / account menu.
    async navState() {
      const slot = document.getElementById('authSlot');
      if (!slot) return;
      const s = TP.demo ? null : await TP.session().catch(() => null);
      if (s) {
        const name = (s.user.user_metadata && s.user.user_metadata.display_name) || s.user.email;
        slot.innerHTML = '';
        const pl = await TP.plan().catch(() => ({}));
        const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
        const wrap = mk('div', 'acct');
        const btn = mk('button', 'btn acct-btn');
        btn.type = 'button';
        btn.setAttribute('aria-haspopup', 'menu');
        btn.setAttribute('aria-expanded', 'false');
        btn.insertAdjacentHTML('beforeend', '<svg class="acct-ico" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>');
        btn.setAttribute('aria-label', 'Account menu: ' + name);
        btn.append(mk('span', 'acct-name', name));
        if (pl.pro) btn.append(mk('span', 'plan-badge', 'Pro'));
        btn.insertAdjacentHTML('beforeend', '<svg class="chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
        const menu = mk('div', 'acct-menu');
        menu.setAttribute('role', 'menu');
        menu.hidden = true;
        const head = mk('div', 'acct-head');
        head.append(mk('div', 'acct-email', s.user.email || name), mk('div', 'acct-plan', pl.pro ? (pl.status === 'trialing' ? 'Pro (free trial)' : 'Pro plan') : 'Free plan'));
        menu.append(head);
        const item = (label, onClick, href) => {
          const e = href ? mk('a', 'acct-item', label) : mk('button', 'acct-item', label);
          if (href) e.href = href; else { e.type = 'button'; e.onclick = onClick; }
          e.setAttribute('role', 'menuitem');
          menu.append(e);
          return e;
        };
        if (!pl.pro) item('Upgrade to Pro', null, 'pricing.html');
        if (pl.hasCustomer) {
          const m = item('Manage subscription', async () => {
            m.textContent = 'Opening\u2026'; m.disabled = true;
            try { await TP.manageBilling(); }
            catch (err) { m.textContent = 'Manage subscription'; m.disabled = false; alert(err.message); }
          });
        }
        item('Students', null, 'students.html');
        item('History', null, 'history.html');
        const th = mk('button', 'acct-item', null);
        th.type = 'button'; th.setAttribute('role', 'menuitem'); th.setAttribute('data-theme-toggle', '');
        th.append(mk('span', 'tt-label', 'Switch to light mode'));
        menu.append(th);
        const out = item('Log out', TP.signOut);
        out.classList.add('acct-out');
        const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
        btn.onclick = (e) => { e.stopPropagation(); const open = menu.hidden; menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) (menu.querySelector('.acct-item') || btn).focus(); };
        document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(); });
        wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
        wrap.append(btn, menu);
        slot.append(wrap);
        const tb = document.getElementById('themeBtn'); if (tb) tb.hidden = true;
        if (window.TPUI) TPUI.themeButton();
      }
    },
  };

  TP.MODULES = {
    'Functions & Algebra': ['Functions & Algebra', 'Exponentials & Logarithms'],
    'Trigonometry': ['Trigonometry', 'Trigonometric Functions & Identities'],
    'Calculus': ['Differentiation', 'Applications of Differentiation', 'Integration', 'Applications of Integration'],
    'Sequences and Series': ['Sequences & Series', 'Financial Mathematics'],
    'Probability and Statistics': ['Probability', 'Random Variables & Normal Distribution', 'Statistical Analysis'],
  };

  // Questions come from Supabase (logged-in users only). Local demo mode falls back to the sample JSON.
  let dataPromise = null;
  TP.loadData = () => (dataPromise ||= (async () => {
    if (configured) {
      const c = await load();
      const page = async (table, col) => {
        let out = [], from = 0;
        for (;;) {
          const { data, error } = await c.from(table).select(col).range(from, from + 999);
          if (error) throw error;
          out = out.concat(data);
          if (data.length < 1000) return out;
          from += 1000;
        }
      };
      const rows = (await page('questions', 'data')).map((r) => r.data);
      const diag = {};
      for (const r of await page('diagrams', 'question_id,figures')) diag[r.question_id] = r.figures;
      // Free accounts also get a teaser (first ten words) for the questions that are locked to Pro.
      if (!(await TP.plan()).pro && (await TP.session().catch(() => null))) {
        try {
          const have = new Set(rows.map((r) => r.id));
          for (const r of await page('locked_questions', 'data')) if (!have.has(r.data.id)) rows.push(r.data);
        } catch {}
      }
      return [rows, diag];
    }
    return Promise.all([
      fetch('data/questions.json').then((r) => r.json()),
      fetch('data/diagrams.json').then((r) => r.json()).catch(() => ({})),
    ]);
  })());

  // ---- Pro plan ----
  // TP.plan(): { signedIn, pro, status, trialEnd, periodEnd, cancelAtEnd, interval }. Cached; TP.plan(true) refreshes.
  let planPromise = null;
  TP.plan = (fresh) => {
    if (fresh) planPromise = null;
    return (planPromise ||= (async () => {
      if (TP.demo) return { signedIn: true, pro: true, status: 'demo' };
      const s = await TP.session().catch(() => null);
      if (!s) return { signedIn: false, pro: false, status: null };
      try {
        const c = await load();
        const { data, error } = await c.from('subscriptions').select('*').maybeSingle();
        if (error) throw error;
        const manual = data && data.manual_until && new Date(data.manual_until) > new Date();
        const live = data && ['active', 'trialing'].includes(data.status);
        return { signedIn: true, pro: !!(live || manual), status: data ? (manual && !live ? 'manual' : data.status) : null,
          trialEnd: data && data.trial_end, periodEnd: data && data.current_period_end, cancelAtEnd: !!(data && data.cancel_at_period_end),
          interval: data && data.price_interval, hasCustomer: !!(data && data.stripe_customer_id) };
      } catch { return { signedIn: true, pro: false, status: null }; }
    })());
  };
  // Free plan allowance: { pro, used, limit, resets }.
  TP.buildStatus = async () => {
    try { const c = await load(); const { data, error } = await c.rpc('build_status'); if (error) throw error; return data; }
    catch { return null; }
  };
  // Counts one paper against the free weekly limit. Returns { ok, pro, used, limit, resets }; ok:true if the build may go ahead.
  TP.consumeBuild = async () => {
    if (TP.demo) return { ok: true, pro: true };
    try { const c = await load(); const { data, error } = await c.rpc('consume_build'); if (error) throw error; return data; }
    catch { return { ok: true, unknown: true }; } // never block a tutor because the counter is unreachable
  };
  const callFn = async (name, body) => {
    const c = await load();
    const { data, error } = await c.functions.invoke(name, { body });
    if (error || !data || data.error || !data.url) throw new Error((data && data.error) || 'Could not reach the payment service. Please try again.');
    location.href = data.url;
  };
  // Send the user to Stripe Checkout (interval 'month' | 'year'). Logged-out visitors are sent to sign up first.
  TP.upgrade = async (interval = 'month') => {
    const s = await TP.session().catch(() => null);
    if (!s) { location.href = 'login.html?signup=1&next=' + encodeURIComponent('pricing.html') + '&go=' + interval; return; }
    await callFn('stripe-checkout', { interval });
  };
  TP.manageBilling = () => callFn('stripe-portal', {});
  const fmtResets = (iso) => new Date(iso).toLocaleString('en-AU', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Sydney' });
  TP.fmtResets = fmtResets;

  // Top-right masthead line, e.g. "10 PAPERS · 640 QUESTIONS · 2 SCHOOLS".
  TP.stats = (rows) => {
    const el = document.getElementById('mastStats');
    if (!el) return;
    const papers = new Set(rows.map((r) => r.s + '|' + r.y)).size;
    const units = new Set(rows.map((r) => [r.s, r.y, r.sec, r.q, r.ls || ''].join('|'))).size;
    const schools = new Set(rows.map((r) => r.s)).size;
    const base = `${papers} papers · ${units} questions · ${schools} ${schools === 1 ? 'school' : 'schools'}`;
    el.textContent = base;
    TP.meta().then((m) => { if (m && m.updated) el.textContent = `${base} · Updated ${fmtDate(m.updated)}`; });
  };

  // "Last updated" note: the sync job records when the question bank last changed (table site_meta).
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  TP.meta = async () => {
    try {
      if (!configured) return null;
      const c = await load();
      const { data, error } = await c.from('site_meta').select('value').eq('key', 'content').maybeSingle();
      return error ? null : data && data.value;
    } catch { return null; }
  };
  // Same line for signed-out pages (home), from the counts the sync job stored.
  TP.metaLine = async () => {
    const m = await TP.meta();
    if (!m || !m.papers) return '';
    return `${m.papers} papers · ${m.questions} questions · ${m.schools} ${m.schools === 1 ? 'school' : 'schools'} · Updated ${fmtDate(m.updated)}`;
  };

  // Name printed on papers: profile display name, else the part of the email before the @. Editable in the builder.
  TP.tutorName = async () => {
    try { const v = localStorage.getItem('tp.tutor'); if (v) return v; } catch {}
    if (TP.demo) return 'Demo Tutor';
    const s = await TP.session().catch(() => null);
    if (!s) return '';
    return (s.user.user_metadata && s.user.user_metadata.display_name) || (s.user.email || '').split('@')[0];
  };
  TP.papers = papers;
  TP.favs = favs;
  window.TP = TP;
  document.addEventListener('DOMContentLoaded', TP.navState);
})();
