// Library: browse past papers and individual questions, star favourites, filter, shuffle, build.
(() => {
  const { el } = TPR;
  const $ = (id) => document.getElementById(id);
  const PAGE = 10;
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';

  const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const moduleOf = {};
  for (const [m, ts] of Object.entries(TP.MODULES)) ts.forEach((t) => (moduleOf[t] = m));

  let DIAG = {}, UNITS = [], PAPERS = [], PRO = false;
  const f = { school: new Set(), year: new Set(), topic: new Set(), level: new Set(), type: new Set(), star: false, text: '', view: 'papers', sort: 'school', page: 0 };
  let openKey = null;
  let rank = null; // Map unitKey -> random number while shuffled
  const picked = new Set(); // unit keys ticked to assign to a student (kept while paging and filtering)
  let lastList = [];        // the unlocked questions in the current results

  const paperKey = (x) => `${x.school}|${x.year}`;
  const FILTER_KEYS = ['school', 'year', 'topic', 'level', 'type'];
  const FILTER_LABEL = { school: 'School', year: 'Year', topic: 'Topic', level: 'Difficulty', type: 'Type' };
  const valueLabel = (k, v) => (k === 'level' ? TPR.LEVELS[v] : k === 'type' ? (v === 'I' ? 'Multiple choice' : 'Written response') : v);
  let focusAfter = null; // data-key of a control to re-focus after a redraw
  let resultCount = 0;

  function prepare(rows) {
    UNITS = TPR.buildUnits(rows);
    UNITS.forEach((u) => {
      u.level = TPR.level(u);
      u.topics = TPR.topicsOf(u);
      u.subs = TPR.subtopicsOf(u);
      u.marks = TPR.totalMarks(u);
      u.locked = !!u.parts[0].locked;
      u.modules = new Set(u.topics.map((t) => moduleOf[t]).filter(Boolean));
      u.search = `${u.school} ${u.year} ${u.topics.join(' ')} ${u.subs.join(' ')} ${u.parts.map((p) => p.x).join(' ')}`.toLowerCase();
    });
    const map = new Map();
    for (const u of UNITS) {
      const k = paperKey(u);
      if (!map.has(k)) map.set(k, { key: k, school: u.school, year: u.year, units: [], mc: 0, wr: 0, marks: 0, modules: new Set(), levels: new Set(), topics: new Set() });
      const p = map.get(k);
      p.units.push(u);
      u.sec === 'I' ? p.mc++ : p.wr++;
      p.marks += u.marks;
      u.modules.forEach((m) => p.modules.add(m));
      u.topics.forEach((t) => p.topics.add(t));
      p.levels.add(u.level);
    }
    PAPERS = [...map.values()];
  }

  // ---- filters ----
  const none = (set) => set.size === 0;
  const topicOk = (topics) => none(f.topic) || [...topics].some((t) => f.topic.has(t));
  const text = () => f.text.trim().toLowerCase();
  const unitOk = (u) =>
    (none(f.school) || f.school.has(u.school)) &&
    (none(f.year) || f.year.has(String(u.year))) &&
    topicOk(u.topics) &&
    (none(f.level) || f.level.has(String(u.level))) &&
    (none(f.type) || f.type.has(u.sec)) &&
    (!f.star || TP.favs.has('question', u.key)) &&
    (!text() || text().split(/\s+/).every((w) => u.search.includes(w)));
  const paperOk = (p) =>
    (none(f.school) || f.school.has(p.school)) &&
    (none(f.year) || f.year.has(String(p.year))) &&
    topicOk(p.topics) &&
    (none(f.level) || [...p.levels].some((l) => f.level.has(String(l)))) &&
    (!f.star || TP.favs.has('paper', p.key)) &&
    (!text() || `${p.school} ${p.year}`.toLowerCase().includes(text()));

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
    const schools = [...new Set(PAPERS.map((p) => p.school))].sort();
    const years = [...new Set(PAPERS.map((p) => p.year))].sort((a, b) => b - a);
    F.append(
      group('school', 'School', schools.map((s) => [s, s, countBy((u, v) => u.school === v)(s)]), { top: true }),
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
    if (!PRO) { TPUI.proPrompt('Assigning papers and questions to students'); return; }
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
      if (!PRO) { TPUI.proPrompt('Starring papers and questions'); return; }
      const on = await TP.favs.toggle(kind, key);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      if (f.star) draw(); else updateStarBar();
    });
    return b;
  }

  function resetAll() { FILTER_KEYS.forEach((k) => f[k].clear()); Object.assign(f, { star: false, text: '', page: 0 }); sync(); draw(); }
  function emptyFor(what) {
    const noFilters = !f.text && FILTER_KEYS.every((k) => f[k].size === 0);
    if (f.star && noFilters) {
      return TPUI.empty(`No starred ${what} yet`, `Click the star beside a ${what === 'papers' ? 'paper' : 'question'} to save it here for next time.`, [{ label: `Show all ${what}`, onClick: resetAll, primary: true }]);
    }
    return TPUI.empty('No results', `No ${what} match those filters. Try removing a filter or searching for something broader.`, [{ label: 'Clear filters', onClick: resetAll, primary: true }]);
  }

  // ---- papers view (a real table: Year, Paper, Questions, Marks, Type) ----
  function drawPapers() {
    const list = PAPERS.filter(paperOk);
    resultCount = list.length;
    const qs = list.reduce((s, p) => s + p.units.length, 0);
    const years = list.map((p) => p.year);
    const range = years.length ? (Math.min(...years) === Math.max(...years) ? String(years[0]) : `${Math.min(...years)}\u2013${Math.max(...years)}`) : '\u2013';
    $('strip').innerHTML = [['Papers', list.length], ['Questions', qs], ['Schools', new Set(list.map((p) => p.school)).size], ['Years covered', range]]
      .map(([l, v]) => `<div class="stat"><span>${l}</span><b>${v}</b></div>`).join('');
    $('shown').textContent = `Showing ${list.length} of ${PAPERS.length} papers`;
    $('groupBy').value = f.sort;

    const T = $('paperTable');
    T.querySelectorAll('tbody').forEach((n) => n.remove());
    const E = $('papersEmpty');
    E.replaceChildren();
    T.hidden = !list.length;
    if (!list.length) { E.append(emptyFor('papers')); return; }
    const byYear = f.sort === 'year';
    const sorted = list.slice().sort((a, b) => byYear ? b.year - a.year || a.school.localeCompare(b.school) : a.school.localeCompare(b.school) || b.year - a.year);
    const groupOf = (p) => (byYear ? String(p.year) : p.school);
    const groups = [];
    sorted.forEach((p) => { const g = groupOf(p); const last = groups[groups.length - 1]; if (last && last.name === g) last.items.push(p); else groups.push({ name: g, items: [p] }); });
    groups.forEach((g) => {
      const tb = el('tbody');
      tb.append(el('tr', { class: 'gh' }, el('th', { scope: 'colgroup', colspan: '6' }, el('div', { class: 'grp' }, el('h3', { text: g.name }), el('span', { text: `${g.items.length} paper${g.items.length === 1 ? '' : 's'}` })))));
      g.items.forEach((p) => {
        const isOpen = openKey === p.key;
        const did = 'detail-' + p.key.replace(/[^A-Za-z0-9]/g, '-');
        const name = el('button', { class: 'rt', type: 'button', 'aria-expanded': String(isOpen), 'aria-controls': did, 'data-key': p.key, text: `${p.school} ${p.year}` });
        const row = el('tr', { class: 'prow' + (isOpen ? ' open' : '') },
          el('td', { class: 'c-star' }, starBtn('paper', p.key, `${p.school} ${p.year}`)),
          el('td', { class: 'yr', text: String(p.year) }),
          el('th', { scope: 'row', class: 'nm' }, name),
          el('td', { class: 'c', text: `${p.units.length} questions` }),
          el('td', { class: 'c', text: `${p.marks} marks` }),
          el('td', { class: 'b' }, el('span', { class: 'badge', text: 'Trial' })));
        const toggle = () => { openKey = isOpen ? null : p.key; focusAfter = p.key; draw(); };
        name.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
        row.addEventListener('click', (e) => { if (!e.target.closest('button, a')) toggle(); }); // mouse convenience; the name button is the keyboard control
        tb.append(row);
        if (isOpen) {
          const tags = el('div', { class: 'tags' });
          [...p.modules].sort().forEach((m) => tags.append(el('span', { class: 'badge', text: m })));
          const view = el('button', { class: 'btn', type: 'button', text: 'View its questions' });
          view.addEventListener('click', () => { f.school = new Set([p.school]); f.year = new Set([String(p.year)]); f.view = 'questions'; f.page = 0; sync(); draw(); window.scrollTo(0, 0); });
          const asg = el('button', { class: 'btn', type: 'button', text: 'Assign this paper' });
          asg.addEventListener('click', () => assignUnits(`${p.school} ${p.year} Trial`, p.units));
          tb.append(el('tr', { class: 'drow', id: did }, el('td', { colspan: '6' }, el('div', { class: 'detail' },
            el('div', {},
              el('div', { class: 't', text: `${p.school} ${p.year} \u00b7 Maths Advanced` }),
              el('p', { text: `${p.mc} multiple choice \u00b7 ${p.wr} written response \u00b7 ${p.marks} marks` }),
              tags),
            el('div', { class: 'h-acts' }, view, asg,
              el('a', { class: 'btn primary', href: `builder.html?school=${encodeURIComponent(p.school)}`, text: `Build from ${p.school}` }))))));
        }
      });
      T.append(tb);
    });
  }

  // ---- questions view ----
  function card(u) {
    const kind = u.sec === 'I' ? 'Multiple choice' : 'Written response';
    const meta = el('div', { class: 'qc-meta' }, document.createTextNode(`${u.school} ${u.year}`),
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
      const cb = el('input', { type: 'checkbox', 'aria-label': `Select ${u.school} ${u.year} ${TPR.partLabel(u)} to assign to a student` });
      cb.checked = picked.has(u.key);
      cb.addEventListener('click', (e) => { if (!PRO) { e.preventDefault(); TPUI.proPrompt('Assigning questions to students'); } });
      cb.addEventListener('change', () => { cb.checked ? picked.add(u.key) : picked.delete(u.key); art.classList.toggle('picked', cb.checked); updateStarBar(); });
      acts.append(el('label', { class: 'qsel' }, cb, el('span', { text: 'Select' })));
    }
    acts.append(starBtn('question', u.key, `${u.school} ${u.year} ${TPR.partLabel(u)}`));
    art.append(el('div', { class: 'qc-head' }, meta, acts), tags, body);
    return art;
  }

  function drawQuestions() {
    let list = UNITS.filter(unitOk);
    list.sort((a, b) => (rank
      ? (rank.get(a.key) || 0) - (rank.get(b.key) || 0)
      : a.school.localeCompare(b.school) || b.year - a.year || (a.sec === b.sec ? 0 : a.sec === 'I' ? -1 : 1) || Number(a.q) - Number(b.q)));
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    f.page = Math.min(f.page, pages - 1);
    resultCount = list.length;
    lastList = list.filter((u) => !u.locked);
    $('shown').textContent = `${list.length} of ${UNITS.length} questions${rank ? ' \u00b7 shuffled' : ''}`;
    $('unshuffle').hidden = !rank;
    const L = $('qlist');
    L.innerHTML = '';
    if (!list.length) L.append(emptyFor('questions'));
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
      if (k === 'type' && f.view !== 'questions') return; // the type filter only applies to questions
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
    const n = FILTER_KEYS.reduce((t, k) => t + (k === 'type' && f.view !== 'questions' ? 0 : f[k].size), 0) + (f.star ? 1 : 0);
    $('filterCount').textContent = String(n);
    $('filterCount').hidden = n === 0;
    $('filtersBtn').setAttribute('aria-label', n ? `Filters, ${n} active` : 'Filters');
    $('reset').hidden = n === 0 && !text();
  }
  const after = () => { f.page = 0; sync(); draw(); };

  function draw() {
    const q = f.view === 'questions';
    $('papersView').hidden = q;
    $('questionsView').hidden = !q;
    $('typeBox').hidden = !q;
    $('groupWrap').hidden = q;
    $('shuffleWrap').hidden = !q;
    $('resHead').textContent = q ? 'Questions' : 'Papers';
    $('view').querySelectorAll('button').forEach((b) => {
      const on = b.dataset.v === f.view;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    q ? drawQuestions() : drawPapers();
    renderChips();
    $('sheetDone').textContent = `Show ${resultCount} result${resultCount === 1 ? '' : 's'}`;
    updateStarBar();
    if (focusAfter) { const t = document.querySelector(`.rt[data-key="${CSS.escape(focusAfter)}"]`); focusAfter = null; if (t) t.focus(); }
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
    const tools = f.view === 'questions' && PRO && lastList.length > 0;
    $('selTools').hidden = !tools;
    if (tools) $('selAll').textContent = lastList.every((u) => picked.has(u.key)) ? `Deselect these ${lastList.length}` : `Select all ${lastList.length} results`;
  }

  const setStarBox = () => { $('starBox').classList.toggle('on', f.star); $('starBox').setAttribute('aria-pressed', String(f.star)); };

  // keep the filter boxes showing the state (e.g. after "View its questions")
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
    $('groupBy').addEventListener('change', () => { f.sort = $('groupBy').value; draw(); });
    const tabs = [...$('view').querySelectorAll('button')];
    const pick = (b) => { f.view = b.dataset.v; f.page = 0; draw(); };
    tabs.forEach((b, i) => {
      b.addEventListener('click', () => pick(b));
      b.addEventListener('keydown', (e) => {
        const to = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
        if (to < 0) return;
        e.preventDefault();
        pick(tabs[to]);
        tabs[to].focus();
      });
    });
    $('shuffle').addEventListener('click', () => { rank = new Map(UNITS.map((u) => [u.key, Math.random()])); f.page = 0; draw(); });
    $('unshuffle').addEventListener('click', () => { rank = null; f.page = 0; draw(); });
    $('reset').addEventListener('click', resetAll);
    $('selAll').addEventListener('click', () => { const all = lastList.every((u) => picked.has(u.key)); lastList.forEach((u) => (all ? picked.delete(u.key) : picked.add(u.key))); draw(); });
    $('selClear').addEventListener('click', () => { picked.clear(); draw(); ($('selTools').hidden ? $('q') : $('selAll')).focus(); });
    $('selAssign').addEventListener('click', () => {
      const us = pickedUnits();
      const from = [...new Set(us.map((u) => `${u.school} ${u.year}`))];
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
      if (qs.get('view') === 'questions') f.view = 'questions';
      draw();
      if (qs.get('focus')) $('q').focus();
    })
    .catch(() => { $('gate-main').hidden = false; $('skel').hidden = true; $('shown').textContent = 'Could not load the library. Please refresh or log in again.'; });
})();
