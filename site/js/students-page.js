// Students page: your students, and one folder per student holding every paper or set of questions assigned to them.
// Needs js/auth.js, js/ui.js and js/students.js. Pro accounts only.
(() => {
  const $ = (id) => document.getElementById(id);
  const { dateFmt, dueFmt, isOverdue, full, plural, nameKey, clean, toastAction } = TPAssign;
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
    kids.flat().forEach((c) => c != null && e.append(c));
    return e;
  };
  const fmt = (n) => String(Math.round(Number(n) * 100) / 100);
  const LABEL = { assigned: 'Assigned', completed: 'Completed', marked: 'Marked' };

  let students = [], asgs = [];
  let tab = 'active';   // list view: active | archived
  let find = '';        // list view: search text
  let filt = 'all';     // folder view: all | assigned | completed | marked
  let panel = null;     // the open inline form in a folder: { id, kind: 'score' | 'edit' }
  let renaming = false; // folder view: the rename form is open
  let flushNotes = () => {};

  const sid = () => new URLSearchParams(location.search).get('s');
  const by = (id) => asgs.filter((a) => a.student_id === id);
  const pct = (a) => (a.score != null && a.score_total ? Math.round((100 * a.score) / a.score_total) : null);
  const nQ = (a) => ((a.settings || {}).mc || []).length + ((a.settings || {}).wr || []).length;
  const sortAsg = () => asgs.sort((a, b) => (b.assigned_at || '').localeCompare(a.assigned_at || ''));
  function summary(list) {
    const of = (st) => list.filter((a) => a.status === st);
    const scored = of('marked').filter((a) => pct(a) != null);
    return {
      assigned: of('assigned'), completed: of('completed'), marked: of('marked'),
      overdue: list.filter(isOverdue),
      avg: scored.length ? Math.round(scored.reduce((t, a) => t + (100 * a.score) / a.score_total, 0) / scored.length) : null,
    };
  }
  const lastTouched = (s) => by(s.id).reduce((m, a) => (a.assigned_at > m ? a.assigned_at : m), s.created_at || '');

  // in-page navigation: links still work on their own (open in a new tab, copy the address) and are caught on a plain click
  const link = (a, id) => {
    a.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return; e.preventDefault(); go(id); });
    return a;
  };
  function go(id) {
    flushNotes();
    history.pushState({}, '', id ? `students.html?s=${encodeURIComponent(id)}` : 'students.html');
    panel = null; renaming = false; filt = 'all';
    render();
    window.scrollTo(0, 0);
    $('stu-title').focus();
  }
  window.addEventListener('popstate', () => { flushNotes(); panel = null; renaming = false; filt = 'all'; render(); });

  // ---------------------------------------------------------------- list of students
  function stuRow(s) {
    const S = summary(by(s.id));
    const total = S.assigned.length + S.completed.length + S.marked.length;
    const meta = !total ? 'No papers assigned yet'
      : [plural(total, 'paper'), S.assigned.length && `${S.assigned.length} assigned`, S.completed.length && `${S.completed.length} completed`, S.marked.length && `${S.marked.length} marked`].filter(Boolean).join(' · ');
    const flags = h('span', { class: 'stu-flags' });
    if (S.avg != null) flags.append(h('span', { class: 'stbadge st-avg', text: `Average ${S.avg}%` }));
    if (S.overdue.length) flags.append(h('span', { class: 'stbadge st-over', text: `${S.overdue.length} overdue` }));
    const a = h('a', { class: 'stu-row', href: `students.html?s=${encodeURIComponent(s.id)}` },
      h('span', { class: 'stu-id' },
        h('span', { class: 'stu-name', text: s.name }),
        s.label ? h('span', { class: 'stu-label', text: s.label }) : null),
      h('span', { class: 'stu-meta', text: meta }),
      flags);
    a.insertAdjacentHTML('beforeend', '<svg class="stu-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>');
    return link(a, s.id);
  }
  function drawList() {
    const act = students.filter((s) => !s.archived), arc = students.filter((s) => s.archived);
    if (tab === 'archived' && !arc.length) tab = 'active';
    $('stuTabs').hidden = !arc.length;
    $('nActive').textContent = String(act.length);
    $('nArch').textContent = String(arc.length);
    $('stuTabs').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === tab)));
    const pool = (tab === 'archived' ? arc : act).sort((a, b) => lastTouched(b).localeCompare(lastTouched(a)));
    $('stuFindWrap').hidden = pool.length < 7;
    const q = nameKey(find);
    const shown = pool.filter((s) => !q || nameKey(full(s)).includes(q));
    const box = $('stuList');
    if (!pool.length) box.replaceChildren(TPUI.empty(tab === 'archived' ? 'No archived students' : 'Add your first student', tab === 'archived' ? 'Students you archive appear here.' : 'Each student gets a folder holding every paper you assign to them. You can also add a student while you are assigning a paper.'));
    else if (!shown.length) box.replaceChildren(TPUI.empty('No students match that search', 'Try a different name or clear the search.'));
    else box.replaceChildren(...shown.map(stuRow));
  }

  // adding a student; the same duplicate rule as the Assign dialog
  async function addStudent(e) {
    e.preventDefault();
    const name = clean($('newName').value, 40), label = clean($('newLabel').value, 24), msg = $('addMsg');
    msg.textContent = '';
    if (!name) { msg.textContent = 'Enter a first name.'; $('newName').focus(); return; }
    const dup = students.find((s) => nameKey(s.name) === nameKey(name) && nameKey(s.label || '') === nameKey(label));
    if (dup) { msg.textContent = `You already have ${full(dup)}. Give this student a different year or class, or open their folder.`; return; }
    const same = students.find((s) => nameKey(s.name) === nameKey(name));
    $('addBtn').disabled = true;
    try {
      const s = await TP.students.add({ name, label });
      students = [s, ...students];
      $('newName').value = ''; $('newLabel').value = '';
      tab = 'active';
      drawList();
      msg.textContent = same ? `Added ${full(s)}. You also have ${full(same)}.` : `Added ${full(s)}.`;
    } catch { msg.textContent = 'Could not add that student. Please try again.'; }
    $('addBtn').disabled = false;
    $('newName').focus();
  }

  // ---------------------------------------------------------------- one student's folder
  async function change(a, patch, msg) {
    const prev = {};
    Object.keys(patch).forEach((k) => { prev[k] = a[k] == null ? null : a[k]; });
    try { await TP.assignments.update(a.id, patch); } catch { TPUI.toast('Could not save that. Please try again.'); return false; }
    Object.assign(a, patch);
    panel = null;
    render(a.id);
    if (msg) toastAction(msg, 'Undo', async () => {
      try { await TP.assignments.update(a.id, prev); Object.assign(a, prev); render(a.id); } catch { TPUI.toast('Could not undo that.'); }
    });
    return true;
  }
  async function removeAsg(a) {
    try { await TP.assignments.remove([a.id]); } catch { TPUI.toast('Could not remove that. Please try again.'); return; }
    asgs = asgs.filter((x) => x.id !== a.id); panel = null; render();
    const short = a.title.length > 36 ? a.title.slice(0, 35) + '…' : a.title;
    toastAction(`Removed “${short}”`, 'Undo', async () => {
      try {
        try { await TP.assignments.restore([a]); } catch { await TP.assignments.restore([{ ...a, paper_id: null }]); } // its History entry may have been cleared since
        asgs = [a, ...asgs]; sortAsg(); render(a.id);
      } catch { TPUI.toast('Could not undo that.'); }
    });
  }
  const again = (a) => TPAssign.open({
    title: a.title,
    summary: `${plural(nQ(a), 'question')}${a.score_total ? ' · ' + plural(a.score_total, 'mark') : ''}`,
    payload: { paper_id: a.paper_id, settings: a.settings, question_ids: a.question_ids, score_total: a.score_total },
    onDone: (made) => { asgs = [...made, ...asgs]; sortAsg(); render(); },
  });

  function scoreForm(a) {
    const sc = h('input', { type: 'number', id: `sc-${a.id}`, min: '0', step: '0.5', inputmode: 'decimal', value: a.score != null ? fmt(a.score) : '' });
    const tot = h('input', { type: 'number', id: `st-${a.id}`, min: '0.5', step: '0.5', inputmode: 'decimal', value: a.score_total ? fmt(a.score_total) : '' });
    const msg = h('p', { class: 'msg sa-msg', role: 'alert' });
    const f = h('form', { class: 'sa-panel', 'aria-label': `Score for ${a.title}`, novalidate: true },
      h('div', { class: 'sa-fields' },
        h('div', { class: 'tp-field' }, h('label', { for: sc.id, text: 'Score' }), sc),
        h('div', { class: 'tp-field' }, h('label', { for: tot.id, text: 'Out of' }), tot)),
      msg,
      h('div', { class: 'sa-btns' }, h('button', { type: 'submit', class: 'btn primary', text: 'Save score' }), h('button', { type: 'button', class: 'btn', text: 'Cancel' })));
    f.querySelector('button[type=button]').addEventListener('click', () => { panel = null; render(a.id); });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const s = sc.value.trim(), t = tot.value.trim();
      if (s === '' || t === '') { msg.textContent = 'Enter the score and the total.'; return; }
      const sn = Number(s), tn = Number(t);
      if (!(sn >= 0) || !(tn > 0)) { msg.textContent = 'The score must be 0 or more, and the total more than 0.'; return; }
      if (sn > tn) { msg.textContent = 'The score cannot be more than the total.'; return; }
      change(a, { status: 'marked', score: sn, score_total: tn, completed_at: a.completed_at || new Date().toISOString() }, a.status === 'marked' ? 'Score updated' : 'Marked and scored');
    });
    return f;
  }
  function editForm(a, s) {
    const title = h('input', { type: 'text', id: `et-${a.id}`, maxlength: '120', value: a.title });
    const due = h('input', { type: 'date', id: `ed-${a.id}`, value: a.due_on || '' });
    const note = h('textarea', { id: `en-${a.id}`, rows: '2', maxlength: '500' });
    note.value = a.note || '';
    const msg = h('p', { class: 'msg sa-msg', role: 'alert' });
    const more = h('div', { class: 'sa-more' });
    const mk = (label, fn, cls) => { const b = h('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: label }); b.addEventListener('click', fn); return b; };
    more.append(mk('Assign to another student', () => again(a)));
    if (a.status !== 'assigned') more.append(mk('Back to assigned', () => change(a, TP.assignments.statusPatch('assigned'), 'Moved back to assigned')));
    more.append(mk('Remove from folder', () => removeAsg(a), 'danger'));
    const f = h('form', { class: 'sa-panel', 'aria-label': `Edit ${a.title}`, novalidate: true },
      h('div', { class: 'tp-field' }, h('label', { for: title.id, text: 'Title' }), title),
      h('div', { class: 'tp-field sa-due' }, h('label', { for: due.id, text: 'Due date (optional)' }), due),
      h('div', { class: 'tp-field' }, h('label', { for: note.id, text: 'Note (optional)' }), note),
      msg,
      h('div', { class: 'sa-btns' }, h('button', { type: 'submit', class: 'btn primary', text: 'Save' }), h('button', { type: 'button', class: 'btn', text: 'Cancel' })),
      more);
    f.querySelector('.sa-btns button[type=button]').addEventListener('click', () => { panel = null; render(a.id); });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const t = clean(title.value, 120);
      if (!t) { msg.textContent = 'The title cannot be empty.'; title.focus(); return; }
      change(a, { title: t, due_on: due.value || null, note: clean(note.value, 500) || null });
    });
    return f;
  }

  function asgRow(a, s) {
    const over = isOverdue(a);
    const row = h('article', { class: 'stu-asg' + (over ? ' is-over' : ''), 'data-asg': a.id });
    const plain = h('a', { class: 'h-name', href: `builder.html?assignment=${encodeURIComponent(a.id)}`, text: a.title });
    const info = [`Assigned ${dateFmt(a.assigned_at)}`, plural(nQ(a), 'question'), a.score_total ? plural(a.score_total, 'mark') : null, a.due_on ? `Due ${dueFmt(a.due_on)}` : null].filter(Boolean).join(' · ');
    const badges = h('span', { class: 'sa-badges' }, h('span', { class: 'stbadge st-' + a.status, text: LABEL[a.status] }));
    if (over) badges.append(h('span', { class: 'stbadge st-over', text: 'Overdue' }));
    const p = pct(a);
    const head = h('div', { class: 'sa-head' },
      h('div', { class: 'sa-title' }, plain, h('p', { class: 'msg', text: info })),
      badges);
    row.append(head);
    if (a.status === 'marked' && a.score != null) row.append(h('p', { class: 'sa-score' }, h('b', { text: `${fmt(a.score)} / ${fmt(a.score_total)}` }), p != null ? h('span', { text: ` (${p}%)` }) : null));
    if (a.note) row.append(h('p', { class: 'sa-note', text: a.note }));
    const acts = h('div', { class: 'sa-acts' });
    const mk = (label, fn, cls) => { const b = h('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: label }); b.addEventListener('click', fn); return b; };
    const show = (kind) => () => { panel = panel && panel.id === a.id && panel.kind === kind ? null : { id: a.id, kind }; render(a.id, kind); };
    acts.append(h('a', { class: 'btn', href: plain.getAttribute('href'), text: 'Open paper' }));
    if (a.status === 'assigned') acts.append(mk('Mark completed', () => change(a, TP.assignments.statusPatch('completed'), 'Marked as completed'), 'primary'));
    else acts.append(mk(a.status === 'marked' ? 'Edit score' : 'Add score', show('score'), a.status === 'completed' ? 'primary' : ''));
    acts.append(mk('Edit', show('edit')));
    row.append(acts);
    if (panel && panel.id === a.id) row.append(panel.kind === 'score' ? scoreForm(a) : editForm(a, s));
    return row;
  }

  function folderTools(s) {
    const box = h('div', { class: 'stu-tools' });
    if (renaming) {
      const nm = h('input', { type: 'text', id: 'rnName', maxlength: '40', value: s.name });
      const lb = h('input', { type: 'text', id: 'rnLabel', maxlength: '24', value: s.label || '', placeholder: 'e.g. Year 12' });
      const msg = h('p', { class: 'msg', role: 'alert' });
      const f = h('form', { class: 'stu-add stu-rename', novalidate: true },
        h('div', { class: 'tp-field' }, h('label', { for: 'rnName', text: 'First name' }), nm),
        h('div', { class: 'tp-field' }, h('label', { for: 'rnLabel', text: 'Year or class (optional)' }), lb),
        h('button', { type: 'submit', class: 'btn primary', text: 'Save' }),
        h('button', { type: 'button', class: 'btn', text: 'Cancel' }));
      f.querySelector('button[type=button]').addEventListener('click', () => { renaming = false; render(); });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = clean(nm.value, 40), label = clean(lb.value, 24);
        if (!name) { msg.textContent = 'Enter a first name.'; return; }
        const dup = students.find((x) => x.id !== s.id && nameKey(x.name) === nameKey(name) && nameKey(x.label || '') === nameKey(label));
        if (dup) { msg.textContent = `You already have ${full(dup)}. Give this student a different year or class.`; return; }
        try { await TP.students.update(s.id, { name, label }); } catch { msg.textContent = 'Could not save that. Please try again.'; return; }
        s.name = name; s.label = label || null; renaming = false; render();
      });
      box.append(f, msg);
      return box;
    }
    const mk = (label, fn, cls) => { const b = h('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: label }); b.addEventListener('click', fn); return b; };
    const give = h('div', { class: 'stu-give' },
      h('a', { class: 'btn primary', href: 'builder.html', text: 'Build a paper' }),
      h('a', { class: 'btn', href: 'library.html?view=questions', text: 'Choose questions in the Library' }));
    const manage = h('div', { class: 'stu-manage' },
      mk('Rename', () => { renaming = true; render(); $('rnName').focus(); }),
      mk(s.archived ? 'Restore' : 'Archive', async () => {
        try { await TP.students.update(s.id, { archived: !s.archived }); } catch { TPUI.toast('Could not save that. Please try again.'); return; }
        s.archived = !s.archived; render();
        toastAction(s.archived ? `${s.name} archived` : `${s.name} restored`, 'Undo', async () => {
          try { await TP.students.update(s.id, { archived: !s.archived }); s.archived = !s.archived; render(); } catch { TPUI.toast('Could not undo that.'); }
        });
      }),
      mk('Delete', () => {
        const n = by(s.id).length;
        TPUI.dialog({
          title: `Delete ${s.name}?`,
          text: `${n ? `This also deletes the ${plural(n, 'paper')} assigned to them, and your notes.` : 'This also deletes your notes about them.'} It cannot be undone. To keep the records, archive the student instead.`,
          primary: { label: 'Delete student', onClick: async () => {
            try { await TP.students.remove(s.id); } catch { TPUI.toast('Could not delete. Please try again.'); return; }
            students = students.filter((x) => x.id !== s.id); asgs = asgs.filter((a) => a.student_id !== s.id);
            go(null);
            TPUI.toast(`Deleted ${s.name}`);
          } },
          secondary: 'Cancel',
        });
      }, 'danger'));
    box.append(give, manage);
    return box;
  }

  function drawFolder(s) {
    const root = $('folder');
    const list = by(s.id);
    const S = summary(list);
    root.replaceChildren();
    root.append(folderTools(s));
    const tile = (l, v) => h('div', { class: 'stat' }, h('span', { text: l }), h('b', { text: v }));
    root.append(h('div', { class: 'statstrip' }, tile('Assigned', String(S.assigned.length)), tile('Completed', String(S.completed.length)), tile('Marked', String(S.marked.length)), tile('Average score', S.avg == null ? '–' : `${S.avg}%`)));

    const sec = h('section', { class: 'stu-sec', 'aria-labelledby': 'papersH' });
    const counts = { all: list.length, assigned: S.assigned.length, completed: S.completed.length, marked: S.marked.length };
    const seg = h('div', { class: 'tp-seg', role: 'group', 'aria-label': 'Show papers' });
    for (const [k, l] of [['all', 'All'], ['assigned', 'Assigned'], ['completed', 'Completed'], ['marked', 'Marked']]) {
      const b = h('button', { type: 'button', 'data-f': k, 'aria-pressed': String(filt === k) }, l, h('small', { text: String(counts[k]) }));
      b.addEventListener('click', () => { filt = k; panel = null; render(); const nb = document.querySelector(`[data-f="${k}"]`); if (nb) nb.focus(); });
      seg.append(b);
    }
    sec.append(h('div', { class: 'h-head' }, h('h2', { class: 'h-h', id: 'papersH', text: 'Papers' }), seg));
    const shown = list.filter((a) => filt === 'all' || a.status === filt);
    const box = h('div', { class: 'h-list' });
    if (!list.length) box.append(TPUI.empty(`Nothing assigned to ${s.name} yet`, 'Build a paper, or choose questions in the Library, then choose Assign to student.'));
    else if (!shown.length) box.append(TPUI.empty('Nothing here yet', filt === 'assigned' ? 'Every paper has been completed.' : `No ${LABEL[filt].toLowerCase()} papers yet.`));
    else shown.forEach((a) => box.append(asgRow(a, s)));
    sec.append(box);
    root.append(sec);

    // notes: saved when you pause typing or leave the box
    const ta = h('textarea', { id: 'stuNotes', rows: '4', maxlength: '2000', placeholder: `Anything worth remembering about ${s.name}: goals, topics to revisit, exam dates.` });
    ta.value = s.notes || '';
    const st = h('span', { class: 'msg', role: 'status', 'aria-live': 'polite' });
    let nt;
    const save = async () => {
      clearTimeout(nt);
      if (ta.value.trim() === (s.notes || '')) return;
      try { await TP.students.update(s.id, { notes: ta.value }); s.notes = ta.value.trim() || null; st.textContent = 'Saved'; } catch { st.textContent = 'Could not save your notes.'; }
    };
    flushNotes = save;
    ta.addEventListener('input', () => { st.textContent = ''; clearTimeout(nt); nt = setTimeout(save, 800); });
    ta.addEventListener('blur', save);
    root.append(h('section', { class: 'stu-sec stu-notes', 'aria-labelledby': 'notesH' },
      h('div', { class: 'h-head' }, h('h2', { class: 'h-h', id: 'notesH', text: 'Notes' }), st),
      h('div', { class: 'tp-field' }, h('label', { class: 'sr-only', for: 'stuNotes', text: `Notes about ${s.name}` }), ta)));
  }

  // ---------------------------------------------------------------- page
  function render(focusId, kind) {
    const id = sid();
    const s = id ? students.find((x) => x.id === id) : null;
    const folder = !!id;
    $('listView').hidden = folder;
    $('folderView').hidden = !folder;
    if (!folder) {
      flushNotes = () => {};
      $('stuEyebrow').textContent = 'Students';
      $('stu-title').textContent = 'Your students';
      $('stuLead').textContent = 'Each student has a folder holding every paper and set of questions you assign to them.';
      document.title = 'Students | TutorPortal';
      drawList();
      return;
    }
    $('stuEyebrow').replaceChildren(link(h('a', { href: 'students.html', text: '← All students' }), null));
    if (!s) {
      flushNotes = () => {};
      $('stu-title').textContent = 'Student not found';
      $('stuLead').textContent = 'That student may have been deleted.';
      $('folder').replaceChildren(TPUI.empty('We could not find that student', 'Go back to your list of students to choose one.', [{ label: 'All students', href: 'students.html', primary: true }]));
      document.title = 'Students | TutorPortal';
      return;
    }
    $('stu-title').textContent = s.name;
    $('stuLead').textContent = [s.label, s.archived ? 'Archived' : null, `Added ${dateFmt(s.created_at)}`].filter(Boolean).join(' · ');
    document.title = `${s.name} | Students | TutorPortal`;
    drawFolder(s);
    if (focusId) {
      const row = document.querySelector(`[data-asg="${CSS.escape(focusId)}"]`);
      const target = row && (kind ? row.querySelector('.sa-panel input, .sa-panel textarea') : row.querySelector('.h-name'));
      if (target) target.focus();
    }
  }

  async function load() {
    try {
      [students, asgs] = await Promise.all([TP.students.list(), TP.assignments.list()]);
      sortAsg();
    } catch { $('loadMsg').textContent = 'Could not load your students. Please refresh the page.'; return; }
    $('loadMsg').textContent = '';
    render();
  }

  $('addForm').addEventListener('submit', addStudent);
  $('stuTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; drawList(); } });
  $('stuFind').addEventListener('input', () => { find = $('stuFind').value; drawList(); });
  // the header's "Students" link on this page goes back to the list
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('#siteNav a[href="students.html"]');
    if (a && sid() && !(e.metaKey || e.ctrlKey || e.shiftKey || e.button)) { e.preventDefault(); go(null); }
  });

  TP.requireLogin().then(() => TP.plan()).then((pl) => {
    $('gate-main').hidden = false;
    if (pl.pro) { $('stuBody').hidden = false; load(); return; }
    const g = $('proGate');
    g.hidden = false;
    g.replaceChildren(TPUI.empty('Students are a Pro feature',
      pl.status === 'canceled' || pl.hasCustomer ? 'Your students and the papers you assigned them are kept safe and come back as soon as you resubscribe.'
        : 'Pro lets you assign a paper to one or more students, keeps each student’s papers in a folder, and tracks what is done and how it went. Free accounts can still build and print papers.',
      [{ label: 'Try Pro free for 7 days', href: 'pricing.html', primary: true }, { label: 'Build a paper', href: 'builder.html' }]));
  });
})();
