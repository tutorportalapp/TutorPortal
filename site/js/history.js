// Paper history (history.html): every paper a Pro tutor builds is saved here so it can be reprinted.
// Papers that have been assigned to students show who they went to, and the list can be filtered by student.
// Needs js/auth.js and js/students.js. (Before the Students feature this was a script inside history.html.)
(() => {
  const $ = (id) => document.getElementById(id);
  let all = [];
  let byPaper = new Map(); // saved paper id -> Map(student id -> student) for the students it was assigned to
  let people = [];         // the students who have at least one paper from here
  const fmt = (iso) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  const stuOf = (r) => [...(byPaper.get(r.id) || new Map()).values()];
  function row(r) {
    const n = (r.settings.mc || []).length + (r.settings.wr || []).length;
    const d = document.createElement('div');
    d.className = 'h-row';
    const t = document.createElement('div');
    const a = document.createElement('a');
    a.href = 'builder.html?paper=' + encodeURIComponent(r.id);
    a.textContent = r.title || 'Untitled paper';
    a.className = 'h-name';
    const m = document.createElement('div');
    m.className = 'msg';
    m.textContent = `${n} question${n === 1 ? '' : 's'} · ${fmt(r.updated_at || r.created_at)}`;
    t.append(a, m);
    const who = stuOf(r);
    if (who.length) {
      const p = document.createElement('p');
      p.className = 'h-stu';
      p.append('Assigned to ');
      who.forEach((s, i) => {
        if (i) p.append(', ');
        const l = document.createElement('a');
        l.href = 'students.html?s=' + encodeURIComponent(s.id);
        l.textContent = TPAssign.full(s);
        p.append(l);
      });
      t.append(p);
    }
    const acts = document.createElement('div');
    acts.className = 'h-acts';
    const mk = (label, fn) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = label; b.onclick = fn; return b; };
    acts.append(
      mk(r.completed ? 'Undo complete' : 'Mark completed', async () => { await TP.papers.update(r.id, { completed: !r.completed, completed_at: r.completed ? null : new Date().toISOString() }); load(); }),
      mk('Delete', async () => { await TP.papers.remove([r.id]); load(); })
    );
    d.append(t, acts);
    return d;
  }
  function draw() {
    const sel = $('stuFilter').value;
    const mine = sel ? all.filter((r) => (byPaper.get(r.id) || new Map()).has(sel)) : all;
    const who = people.find((s) => s.id === sel);
    $('histTools').hidden = !!sel; // the clear buttons always act on everything, so they are hidden while the list is filtered
    const rec = mine.filter((r) => !r.completed), done = mine.filter((r) => r.completed);
    for (const [box, list, cnt] of [['recent', rec, 'nRecent'], ['done', done, 'nDone']]) {
      const empty = who
        ? TPUI.empty(`No ${box === 'recent' ? 'recent' : 'completed'} papers for ${who.name}`, 'Papers you assign to them from the Builder appear here.')
        : box === 'recent'
          ? TPUI.empty('Your history is empty', 'Papers you build appear here so you can reprint them later.', [{ label: 'Build your first paper', href: 'builder.html', primary: true }])
          : TPUI.empty('No completed papers yet', 'Mark a paper as completed once a student has finished it.');
      $(box).replaceChildren(...(list.length ? list.map(row) : [empty]));
      $(cnt).textContent = `${list.length} item${list.length === 1 ? '' : 's'}`;
    }
  }
  // who each paper was assigned to; History still works if the students tables are not set up
  async function loadStudents() {
    byPaper = new Map(); people = [];
    if (!TP.assignments) return;
    try {
      const [st, as] = await Promise.all([TP.students.list(), TP.assignments.list()]);
      const known = new Map(st.map((s) => [s.id, s]));
      for (const a of as) {
        if (!a.paper_id || !known.has(a.student_id)) continue;
        const m = byPaper.get(a.paper_id) || new Map();
        m.set(a.student_id, known.get(a.student_id));
        byPaper.set(a.paper_id, m);
      }
      const ids = new Set([...byPaper.values()].flatMap((m) => [...m.keys()]));
      people = st.filter((s) => ids.has(s.id)).sort((x, y) => TPAssign.full(x).localeCompare(TPAssign.full(y)));
    } catch { /* leave the lists empty */ }
  }
  function fillFilter() {
    const sel = $('stuFilter');
    const keep = sel.value;
    sel.replaceChildren(new Option('All students', ''), ...people.map((s) => new Option(TPAssign.full(s), s.id)));
    sel.value = people.some((s) => s.id === keep) ? keep : '';
    $('histFilter').hidden = people.length === 0;
  }
  async function load() {
    try { all = await TP.papers.list(); } catch { $('msg').textContent = 'Could not load your history.'; return; }
    await loadStudents();
    fillFilter();
    draw();
  }
  const clear = (pred) => async () => { await TP.papers.remove(all.filter(pred).map((r) => r.id)); load(); };
  $('clrRecent').onclick = clear((r) => !r.completed);
  $('clrDone').onclick = clear((r) => r.completed);
  $('clrAll').onclick = clear(() => true);
  $('stuFilter').onchange = draw;
  TP.requireLogin().then(() => TP.plan()).then((pl) => {
    $('gate-main').hidden = false;
    if (pl.pro) { load(); return; }
    $('histBody').hidden = true;
    const g = $('proGate');
    g.hidden = false;
    g.replaceChildren(TPUI.empty('History is a Pro feature', pl.status === 'canceled' || pl.hasCustomer ? 'Your saved papers are kept safe and come back as soon as you resubscribe.' : 'Pro saves every paper you build so you can reprint it later, and lets you mark papers as completed. Free accounts can still print or save any paper as a PDF when they build it.', [{ label: 'Try Pro free for 7 days', href: 'pricing.html', primary: true }, { label: 'Build a paper', href: 'builder.html' }]));
  });
})();
