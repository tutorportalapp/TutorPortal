// Library: browse the past-paper questions, star favourites, tick questions to assign, filter, shuffle, build.
(() => {
  const { el } = TPR;
  const $ = (id) => document.getElementById(id);
  const PAGE = 10;
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';

  const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  let DIAG = {}, UNITS = [], PRO = false;
  const f = { year: new Set(), topic: new Set(), level: new Set(), type: new Set(), star: false, text: '', page: 0 };
  let rank = null; // Map unitKey -> random number while shuffled
  const picked = new Set(); // unit keys ticked to assign to a student (kept while paging and filtering)
  let lastList = [];        // the unlocked questions in the current results

  const FILTER_KEYS = ['year', 'topic', 'level', 'type'];
  const FILTER_LABEL = { year: 'Year', topic: 'Topic', level: 'Difficulty', type: 'Type' };
  const valueLabel = (k, v) => (k === 'level' ? TPR.LEVELS[v] : k === 'type' ? (v === 'I' ? 'Multiple choice' : 'Written response') : v);
  let resultCount = 0;

  function prepare(rows) {
    UNITS = TPR.buildUnits(rows);
    UNITS.forEach((u) => {
      u.level = TPR.level(u);
      u.topics = TPR.topicsOf(u);
      u.subs = TPR.subtopicsOf(u);
      u.marks = TPR.totalMarks(u);
      u.locked = !!u.parts[0].locked;
      u.search = `${u.plabel} ${u.topics.join(' ')} ${u.subs.join(' ')} ${u.parts.map((p) => p.x).join(' ')}`.toLowerCase();
    });
  }

  // ---- filters ----
  const none = (set) => set.size === 0;
  const topicOk = (topics) => none(f.topic) || [...topics].some((t) => f.topic.has(t));
  const text = () => f.text.trim().toLowerCase();
  const unitOk = (u) =>
    (none(f.year) || f.year.has(String(u.year))) &&
    topicOk(u.topics) &&
    (none(f.level) || f.level.has(String(u.level))) &&
    (none(f.type) || f.type.has(u.sec)) &&
    (!f.star || TP.favs.has('question', u.key)) &&
    (!text() || text().split(/\s+/).every((w) => u.search.includes(w)));

  // Expanding checkbox filters, the same system as the builder's topic groups. Nothing ticked means all.
  const boxes = []; // { key, value, input }
  const counters = []; // functions that refresh each group's "All / n chosen" label
  function group(key, title, items, opts = {}) {
    const count = el('small', { text: 'All' });
    const inner = el('div', { class: 'inner' });
    const inputs = items.map(([value, label, n]) => {
      const cb = el('input', { type: 'checkbox', value: String(value) });
      cb.addEventListener('change', () => { cb.checked ? f[key].add(String(value)) : f[key].delete(String(value)); f.page = 0; refresh(); draw(); });
      boxes.push({ key, value: String(value), input: cb });
      inner.append(el('label', { class: 'fitem' }, el('span', { class: 'l' }, cb, label), el('span', { class: 'n', text: String(n) })));
      return cb;
    });
    const all = el('input', { type: 'checkbox' });
    if (opts.selectAll) {
      inner.prepend(el('label', { class: 'fitem all' }, el('span', { class: 'l' }, all, 'Select all')));
      all.addEventListener('change', () => { inputs.forEach((cb) => { cb.checked = all.checked; all.checked ? f[key].add(cb.value) : f[key].delete(cb.value); }); f.page = 0; refresh(); draw(); });
    }
    counters.push(() => { const n = inputs.filter((c) => c.checked).length; count.textContent = n === 0 ? 'All' : `${n} chosen`; all.checked = n === inputs.length; });
    const d = el('details', { class: 'group' + (opts.top ? ' top' : '') }, el('summary', {}, el('span', { class: 't', text: title }), count), inner);
    if (opts.id) d.id = opts.id;
    return d;
  }
  const refresh = () => counters.forEach((c) => c());
  const countBy = (fn) => (v) => UNITS.filter((u) => fn(u, v)).length;

  function fillFilters() {
    const F = $('filters');
    F.innerHTML = '';
    const years = [...new Set(UNITS.map((u) => u.year))].sort((a, b) => b - a);
    F.append(
      group('year', 'Year', years.map((y) => [y, y, countBy((u, v) => u.year === v)(y)]), { top: true }),
      group('level', 'Difficulty', [1, 2, 3, 4, 5].map((d) => [d, TPR.LEVELS[d], countBy((u, v) => u.level === v)(d)]), { top: true }),
      group('type', 'Question type', [['I', 'Multiple choice', countBy((u) => u.sec === 'I')()], ['II', 'Written response', countBy((u) => u.sec === 'II')()]], { top: true, id: 'typeBox' }));
    const T = $('topics');
    T.innerHTML = '';
    for (const [mod, topics] of Object.entries(TP.MODULES)) {
      T.append(group('topic', mod, topics.map((t) => [t, t, countBy((u, v) => u.topics.includes(v))(t)]), { selectAll: true }));
    }
  }

  // ---- assigning to a student (Pro) ----
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // Section I in bank order, Section II easy to hard (the same order the Builder uses)
  async function assignUnits(title, units, after) {
    if (!PRO) { TPUI.proPrompt('Assigning questions to students'); return; }
    const sel = units.filter((u) => !u.locked);
    if (!sel.length || !window.TPAssign) return;
    const mc = sel.filter((u) => u.sec === 'I');
    const wr = sel.filter((u) => u.sec === 'II').sort((a, b) => TPR.avgDiff(a) - TPR.avgDiff(b) || a.marks - b.marks);
    const marks = sel.reduce((t, u) => t + u.marks, 0);
    const tutor = await TP.tutorName().catch(() => '');
    TPAssign.open({
      title,
      summary: `${pl(sel.length, 'question')} \u00b7 ${pl(marks, 'mark')}`,
      payload: { paper_id: null, settings: { mc: mc.map((u) => u.key), wr: wr.map((u) => u.key), tutor: tutor || '', cover: true, lines: false, formulas: false }, question_ids: [...mc, ...wr].flatMap((u) => u.parts.map((p) => p.id)), score_total: marks },
      onDone: after,
    });
  }
  const pickedUnits = () => UNITS.filter((u) => picked.has(u.key));

  // ---- star button ----
  function starBtn(kind, key, what) {
    const b = el('button', { class: 'star' + (TP.favs.has(kind, key) ? ' on' : ''), type: 'button', 'aria-label': `Star ${what}`, title: 'Star', 'aria-pressed': String(TP.favs.has(kind, key)) });
    b.innerHTML = STAR;
    if (!PRO) b.classList.add('pro-locked');
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!PRO) { TPUI.proPrompt('Starring questions'); return; }
      const on = await TP.favs.toggle(kind, key);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      if (f.star) draw(); else updateStarBar();
    });
    return b;
  }

  function resetAll() { FILTER_KEYS.forEach((k) => f[k].clear()); Object.assign(f, { star: false, text: '', page: 0 }); sync(); draw(); }
  function emptyFor() {
    const noFilters = !f.text && FILTER_KEYS.every((k) => f[k].size === 0);
    if (f.star && noFilters) {
      return TPUI.empty('No starred questions yet', 'Click the star beside a question to save it here for next time.', [{ label: 'Show all questions', onClick: resetAll, primary: true }]);
    }
    return TPUI.empty('No results', 'No questions match those filters. Try removing a filter or searching for something broader.', [{ label: 'Clear filters', onClick: resetAll, primary: true }]);
  }

  // ---- questions view ----
  function card(u) {
    const kind = u.sec === 'I' ? 'Multiple choice' : 'Written response';
    const meta = el('div', { class: 'qc-meta' }, document.createTextNode(u.plabel),
      el('span', { text: ` · ${TPR.partLabel(u)} · ` }), document.createTextNode(kind),
      el('span', { text: ` · ${u.marks} mark${u.marks === 1 ? '' : 's'}` }));
    const dots = el('span', { class: 'dots', title: TPR.LEVELS[u.level] });
    for (let i = 1; i <= 5; i++) dots.append(el('i', { class: i <= u.level ? 'on' : '' }));
    const tags = el('div', { class: 'qc-tags' });
    u.topics.forEach((t) => tags.append(el('span', { class: 'badge topic', text: t })));
    tags.append(dots);
    const body = u.locked
      ? el('div', { class: 'qpaper qlocked' },
          el('p', { class: 'teaser', text: u.parts[0].x || '' }),
          el('div', { class: 'lock-bar' },
            (() => { const s = el('span', { class: 'lk' }); s.innerHTML = LOCK; return s; })(),
            el('span', { class: 'lt', text: 'Locked. Upgrade to Pro to see the full question and add it to a paper.' }),
            el('a', { class: 'btn primary', href: 'pricing.html', text: 'Unlock with Pro' })))
      : el('div', { class: 'qpaper' }, TPR.renderUnit(u, null, DIAG));
    const art = el('article', { class: 'qcard' + (u.locked ? ' locked' : '') + (picked.has(u.key) ? ' picked' : '') });
    const acts = el('div', { class: 'qc-acts' });
    if (!u.locked) {
      const cb = el('input', { type: 'checkbox', 'aria-label': `Select ${u.plabel} ${TPR.partLabel(u)} to assign to a student` });
      cb.checked = picked.has(u.key);
      cb.addEventListener('click', (e) => { if (!PRO) { e.preventDefault(); TPUI.proPrompt('Assigning questions to students'); } });
      cb.addEventListener('change', () => { cb.checked ? picked.add(u.key) : picked.delete(u.key); art.classList.toggle('picked', cb.checked); updateStarBar(); });
      acts.append(el('label', { class: 'qsel' }, cb, el('span', { text: 'Select' })));
    }
    acts.append(starBtn('question', u.key, `${u.plabel} ${TPR.partLabel(u)}`));
    art.append(el('div', { class: 'qc-head' }, meta, acts), tags, body);
    return art;
  }

  function drawQuestions() {
    let list = UNITS.filter(unitOk);
    list.sort((a, b) => (rank
      ? (rank.get(a.key) || 0) - (rank.get(b.key) || 0)
      : b.year - a.year || a.paper.localeCompare(b.paper, 'en', { numeric: true }) || (a.sec === b.sec ? 0 : a.sec === 'I' ? -1 : 1) || Number(a.q) - Number(b.q)));
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    f.page = Math.min(f.page, pages - 1);
    resultCount = list.length;
    lastList = list.filter((u) => !u.locked);
    $('shown').textContent = `${list.length} of ${UNITS.length} questions${rank ? ' \u00b7 shuffled' : ''}`;
    $('unshuffle').hidden = !rank;
    const L = $('qlist');
    L.innerHTML = '';
    if (!list.length) L.append(emptyFor());
    list.slice(f.page * PAGE, f.page * PAGE + PAGE).forEach((u) => L.append(card(u)));

    const P = $('pager');
    P.innerHTML = '';
    if (list.length > PAGE) {
      const go = (d) => () => { f.page += d; draw(); $('questionsView').scrollIntoView(); };
      const prev = el('button', { class: 'btn', text: '← Previous' });
      const next = el('button', { class: 'btn', text: 'Next →' });
      prev.disabled = f.page === 0;
      next.disabled = f.page >= pages - 1;
      prev.addEventListener('click', go(-1));
      next.addEventListener('click', go(1));
      P.append(prev, el('span', { text: `Page ${f.page + 1} of ${pages}` }), next);
    }
  }

  function renderChips() {
    const box = $('chips');
    box.replaceChildren();
    const items = [];
    FILTER_KEYS.forEach((k) => {
      [...f[k]].forEach((v) => items.push([`${FILTER_LABEL[k]}: ${valueLabel(k, v)}`, () => { f[k].delete(v); after(); }]));
    });
    if (f.star) items.push(['Starred only', () => { f.star = false; after(); }]);
    if (text()) items.push([`Search: ${f.text.trim()}`, () => { f.text = ''; after(); }]);
    items.forEach(([label, remove]) => {
      const b = el('button', { class: 'fchip', type: 'button', 'aria-label': `Remove filter ${label}` }, document.createTextNode(label + ' '), el('span', { 'aria-hidden': 'true', text: '\u00d7' }));
      b.addEventListener('click', remove);
      box.append(b);
    });
    if (items.length > 1) { const c = el('button', { class: 'linkbtn', type: 'button', text: 'Clear all' }); c.addEventListener('click', resetAll); box.append(c); }
    box.hidden = items.length === 0;
    const n = FILTER_KEYS.reduce((t, k) => t + f[k].size, 0) + (f.star ? 1 : 0);
    $('filterCount').textContent = String(n);
    $('filterCount').hidden = n === 0;
    $('filtersBtn').setAttribute('aria-label', n ? `Filters, ${n} active` : 'Filters');
    $('reset').hidden = n === 0 && !text();
  }
  const after = () => { f.page = 0; sync(); draw(); };

  function draw() {
    drawQuestions();
    renderChips();
    $('sheetDone').textContent = `Show ${resultCount} result${resultCount === 1 ? '' : 's'}`;
    updateStarBar();
  }

  // Sticky bars for Pro users: "Build a paper from N starred", or, while questions are ticked, "N selected: Assign to student".
  // Only one shows at a time; the selection bar takes over until it is cleared. Free accounts cannot star or select, so they never see either.
  function updateStarBar() {
    const n = PRO ? TP.favs.set.question.size : 0;
    const k = picked.size;
    $('selBar').hidden = k === 0;
    $('starBar').hidden = n === 0 || k > 0;
    document.body.classList.toggle('has-starbar', n > 0 || k > 0);
    $('starBarBtn').textContent = `Build a paper from ${n} starred`;
    if (k) $('selText').textContent = `${pl(k, 'question')} selected \u00b7 ${pl(pickedUnits().reduce((t, u) => t + u.marks, 0), 'mark')}`;
    const tools = PRO && lastList.length > 0;
    $('selTools').hidden = !tools;
    if (tools) $('selAll').textContent = lastList.every((u) => picked.has(u.key)) ? `Deselect these ${lastList.length}` : `Select all ${lastList.length} results`;
  }

  const setStarBox = () => { $('starBox').classList.toggle('on', f.star); $('starBox').setAttribute('aria-pressed', String(f.star)); };

  // keep the filter boxes showing the state (e.g. after Clear all)
  const sync = () => {
    boxes.forEach((b) => (b.input.checked = f[b.key].has(b.value)));
    $('q').value = f.text;
    setStarBox();
    refresh();
  };

  // ---- filters sheet (phones and tablets) ----
  const narrow = window.matchMedia('(max-width: 900px)');
  let sheetFrom = null;
  function openSheet() {
    const side = $('filterPanel');
    sheetFrom = document.activeElement;
    side.classList.add('open');
    side.setAttribute('role', 'dialog');
    side.setAttribute('aria-modal', 'true');
    $('sheetBackdrop').hidden = false;
    $('filtersBtn').setAttribute('aria-expanded', 'true');
    document.body.classList.add('no-scroll');
    $('sheetClose').focus();
  }
  function closeSheet() {
    const side = $('filterPanel');
    if (!side.classList.contains('open')) return;
    side.classList.remove('open');
    side.removeAttribute('role');
    side.removeAttribute('aria-modal');
    $('sheetBackdrop').hidden = true;
    $('filtersBtn').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('no-scroll');
    if (sheetFrom && document.contains(sheetFrom)) sheetFrom.focus();
  }

  function wire() {
    $('starBox').addEventListener('click', () => { if (!PRO) { TPUI.proPrompt('Starring and filtering to your starred questions'); return; } f.star = !f.star; setStarBox(); f.page = 0; draw(); });
    $('q').addEventListener('input', () => { f.text = $('q').value; f.page = 0; draw(); });
    $('shuffle').addEventListener('click', () => { rank = new Map(UNITS.map((u) => [u.key, Math.random()])); f.page = 0; draw(); });
    $('unshuffle').addEventListener('click', () => { rank = null; f.page = 0; draw(); });
    $('reset').addEventListener('click', resetAll);
    $('selAll').addEventListener('click', () => { const all = lastList.every((u) => picked.has(u.key)); lastList.forEach((u) => (all ? picked.delete(u.key) : picked.add(u.key))); draw(); });
    $('selClear').addEventListener('click', () => { picked.clear(); draw(); ($('selTools').hidden ? $('q') : $('selAll')).focus(); });
    $('selAssign').addEventListener('click', () => {
      const us = pickedUnits();
      const from = [...new Set(us.map((u) => u.plabel))];
      assignUnits(from.length === 1 ? `${from[0]} selected questions` : 'Selected questions', us, () => { picked.clear(); draw(); });
    });
    $('filtersBtn').addEventListener('click', openSheet);
    $('sheetClose').addEventListener('click', closeSheet);
    $('sheetDone').addEventListener('click', closeSheet);
    $('sheetBackdrop').addEventListener('click', closeSheet);
    document.addEventListener('keydown', (e) => {
      const side = $('filterPanel');
      if (!side.classList.contains('open')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
      if (e.key === 'Tab') { // keep focus inside the open sheet
        const els = [...side.querySelectorAll('button, input, summary, a[href]')].filter((n) => n.offsetParent !== null);
        if (!els.length) return;
        const first = els[0], last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    narrow.addEventListener('change', () => { if (!narrow.matches) closeSheet(); });
  }

  TP.isPreview()
    .then((p) => {
      if (!p) return TP.requireLogin();
      // Logged out: nothing but a prompt to log in or sign up.
      $('gate-main').remove();
      $('loggedOut').hidden = false;
      TP.meta().then((m) => { if (m && m.questions) $('loTotal').textContent = m.questions.toLocaleString('en-AU') + ' past-paper questions'; });
      return new Promise(() => {});
    })
    .then(() => TP.plan())
    .then((pl) => {
      PRO = !!pl.pro;
      $('gate-main').hidden = false;
      return Promise.all([TP.loadData(), PRO ? TP.favs.load() : null]);
    })
    .then(([[rows, diag]]) => {
      DIAG = diag;
      prepare(rows);
      $('skel').hidden = true;
      TP.stats(rows.filter((r) => !r.locked).concat(rows.filter((r) => r.locked)));
      if (!PRO) {
        const n = UNITS.filter((u) => u.locked).length;
        if (n) { $('libPlan').hidden = false; $('libPlanText').textContent = `You are on the free plan, so ${n} of the ${UNITS.length} questions are locked. They show the first ten words only.`; }
      }
      fillFilters();
      wire();
      const qs = new URLSearchParams(location.search);
      draw();
      if (qs.get('focus')) $('q').focus();
    })
    .catch(() => { $('gate-main').hidden = false; $('skel').hidden = true; $('shown').textContent = 'Could not load the library. Please refresh or log in again.'; });
})();
