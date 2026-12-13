// Students page: your students, and one folder per student holding every paper or set of questions assigned to them.
// "Add student" (above the list) opens a dialog for name, year and subject. Recent papers (from History) sit below the list:
// drag one onto a student, or use its Assign button.
// The lessons calendar (js/calendar.js) sits to the right of the list and follows the open student's folder.
// Needs js/auth.js, js/ui.js, js/students.js, js/drag.js, js/lessons.js and js/calendar.js. Pro accounts only.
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

  let students = [], asgs = [], recent = []; // recent: the newest saved papers from History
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
    // the papers summary sits at the right of the row; the average score is on the student's folder, not here
    const flags = h('span', { class: 'stu-flags' });
    if (S.overdue.length) flags.append(h('span', { class: 'stbadge st-over', text: `${S.overdue.length} overdue` }));
    const a = h('a', { class: 'stu-row', href: `students.html?s=${encodeURIComponent(s.id)}`, 'data-sid': s.archived ? null : s.id, 'data-name': s.name },
      h('span', { class: 'stu-id' },
        h('span', { class: 'stu-name', text: s.name }),
        s.label ? h('span', { class: 'stu-label', text: s.label }) : null,
        s.subject ? h('span', { class: 'stu-sub', text: s.subject }) : null),
      h('span', { class: 'stu-end' }, flags, h('span', { class: 'stu-meta', text: meta })));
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
    if (!pool.length) box.replaceChildren(TPUI.empty(tab === 'archived' ? 'No archived students' : 'Add your first student', tab === 'archived' ? 'Students you archive appear here.' : 'Choose Add student to start. Each student gets a folder holding every paper you assign to them. You can also add a student while you are assigning a paper.'));
    else if (!shown.length) box.replaceChildren(TPUI.empty('No students match that search', 'Try a different name or clear the search.'));
    else box.replaceChildren(...shown.map(stuRow));
  }

  // ---------------------------------------------------------------- recent papers
  const RECENT = 8;
  const paperName = (p) => p.title || 'Untitled paper';
  const clip = (t, n = 36) => (t.length > n ? t.slice(0, n - 1) + '…' : t);
  const nPaperQ = (p) => ((p.settings || {}).mc || []).length + ((p.settings || {}).wr || []).length;
  const holders = (p) => [...new Map(asgs.filter((a) => a.paper_id === p.id).map((a) => [a.student_id, students.find((x) => x.id === a.student_id)]).filter(([, st]) => st)).values()];
  const GRIP = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';

  // Gives one saved paper to one student at once. The toast offers Undo and a due date.
  async function giveRecent(p, s) {
    if (asgs.some((a) => a.student_id === s.id && a.paper_id === p.id)) { TPUI.toast(`${s.name} already has “${clip(paperName(p))}”.`); return; }
    let made;
    try {
      [made] = await TP.assignments.add([{ student_id: s.id, paper_id: p.id, title: paperName(p), settings: p.settings, question_ids: p.question_ids || [], score_total: null }]);
    } catch { TPUI.toast('Could not assign that. Please try again.'); return; }
    asgs = [made, ...asgs]; sortAsg(); render();
    toastAction(`Assigned to ${s.name}`, 'Undo', async () => {
      try { await TP.assignments.remove([made.id]); asgs = asgs.filter((x) => x.id !== made.id); render(); } catch { TPUI.toast('Could not undo that.'); }
    }, { label: 'Add due date', onClick: () => dueDialog(made.id, s) });
  }

  // A small dialog for the due date and note of one assignment (from the toast after a drop)
  function dueDialog(id, s) {
    const a = asgs.find((x) => x.id === id);
    if (!a) return;
    const dlg = h('dialog', { class: 'tp-dialog asg-dialog', 'aria-labelledby': 'dd-h' });
    const due = h('input', { type: 'date', id: 'dd-due', min: TPAssign.todayIso(), value: a.due_on || '' });
    const note = h('textarea', { id: 'dd-note', rows: '2', maxlength: '500', placeholder: 'For example: redo question 4 first' });
    note.value = a.note || '';
    const msg = h('p', { class: 'msg asg-msg', role: 'alert' });
    const save = h('button', { type: 'button', class: 'btn primary', text: 'Save' });
    const cancel = h('button', { type: 'button', class: 'btn', text: 'Cancel' });
    dlg.append(
      h('h2', { id: 'dd-h', text: 'Due date and note' }),
      h('p', { class: 'asg-sum' }, h('strong', { text: a.title }), ` · for ${s.name}`),
      h('div', { class: 'tp-field' }, h('label', { for: 'dd-due', text: 'Due date (optional)' }), due),
      h('div', { class: 'tp-field' }, h('label', { for: 'dd-note', text: 'Note for yourself (optional)' }), note),
      msg,
      h('div', { class: 'tp-dialog-acts' }, save, cancel));
    cancel.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => dlg.remove());
    save.addEventListener('click', async () => {
      const patch = { due_on: due.value || null, note: clean(note.value, 500) || null };
      save.disabled = true;
      try { await TP.assignments.update(a.id, patch); } catch { msg.textContent = 'Could not save that. Please try again.'; save.disabled = false; return; }
      Object.assign(a, patch);
      dlg.close(); render();
      TPUI.toast('Saved');
    });
    document.body.append(dlg);
    dlg.showModal();
    due.focus();
  }

  // The row of recent papers. In the list each card can be dragged onto a student; in a folder (s given) each has an "Assign to" button for that student.
  function recentStrip(s) {
    if (!recent.length) return null;
    const sec = h('section', { class: 'rp' + (s ? ' rp--folder' : ''), 'aria-labelledby': 'rpH' });
    sec.append(
      h('div', { class: 'h-head' }, h('h2', { class: 'h-h', id: 'rpH', text: 'Recent papers' }), h('a', { class: 'rp-all', href: 'history.html', text: 'All papers in History' })),
      h('p', { class: 'rp-hint', text: s ? `Give one of your latest papers to ${s.name} with one press.` : 'Drag a paper onto a student in the list above, or choose Assign to on the paper.' }));
    const row = h('ul', { class: 'rp-row', role: 'list' });
    recent.forEach((p) => {
      const n = nPaperQ(p);
      const has = holders(p);
      const names = has.slice(0, 3).map((x) => x.name).join(', ') + (has.length > 3 ? ` and ${has.length - 3} more` : '');
      const grip = h('span', { class: 'rp-grip', 'aria-hidden': 'true' });
      grip.innerHTML = GRIP;
      const card = h('li', { class: 'rp-card' + (s ? ' rp-card--give' : ''), 'data-paper': p.id });
      if (!s) card.append(grip);
      card.append(
        h('p', { class: 'rp-name', text: paperName(p) }),
        h('p', { class: 'rp-meta', text: `${plural(n, 'question')} · ${dateFmt(p.updated_at || p.created_at)}` }),
        h('p', { class: 'rp-who', text: has.length ? `Given to ${names}` : 'Not given to anyone yet' }));
      if (s) {
        if (has.some((x) => x.id === s.id)) card.append(h('span', { class: 'rp-done', text: `${s.name} has this` }));
        else {
          const b = h('button', { type: 'button', class: 'btn', text: `Assign to ${s.name}` });
          b.setAttribute('aria-label', `Assign “${paperName(p)}” to ${s.name}`);
          b.addEventListener('click', () => giveRecent(p, s));
          card.append(b);
        }
      } else {
        const b = h('button', { type: 'button', class: 'btn', text: 'Assign to…' });
        b.setAttribute('aria-label', `Assign “${paperName(p)}” to students`);
        b.addEventListener('click', () => TPAssign.open({
          title: paperName(p),
          summary: plural(n, 'question'),
          payload: { paper_id: p.id, settings: p.settings, question_ids: p.question_ids || [], score_total: null },
          onDone: (made) => { asgs = [...made, ...asgs]; sortAsg(); render(); },
        }));
        card.append(b);
        TPDrag.attach(card, {
          data: p, handle: grip, targets: '.stu-row[data-sid]',
          label: () => `${clip(paperName(p), 30)} · ${plural(n, 'question')}`,
          describe: (t) => `Over ${t.dataset.name}. Release to assign.`,
          onDrop: (t, paper) => { const st = students.find((x) => x.id === t.dataset.sid); if (st) giveRecent(paper, st); },
        });
      }
      row.append(card);
    });
    sec.append(row);
    return sec;
  }
  function drawRecent() {
    const box = $('listRecent');
    const keep = box.querySelector('.rp-row');
    const x = keep ? keep.scrollLeft : 0;
    const strip = recentStrip(null);
    box.replaceChildren(...(strip ? [strip] : []));
    const row = box.querySelector('.rp-row');
    if (row) row.scrollLeft = x;
  }

  // Adding a student: a dialog like the lesson one. Name is needed; year and subject are optional.
  // The same duplicate rule as the Assign dialog: the same name with the same year is refused.
  const YEARS = ['Year 7', 'Year 8', 'Year 9', 'Year 10', 'Year 11', 'Year 12'];
  const SUBJECTS = ['Mathematics Advanced', 'Mathematics Extension 1', 'Mathematics Extension 2', 'Mathematics Standard'];
  const options = (id, list) => h('datalist', { id }, ...list.map((v) => h('option', { value: v })));
  function addStudentDialog() {
    const opener = document.activeElement;
    const dlg = h('dialog', { class: 'tp-dialog asg-dialog stu-dialog', 'aria-labelledby': 'ns-h' });
    const nameIn = h('input', { type: 'text', id: 'ns-name', maxlength: '40', autocomplete: 'off', placeholder: 'For example: Mia' });
    const yearIn = h('input', { type: 'text', id: 'ns-year', maxlength: '24', autocomplete: 'off', list: 'ns-years', placeholder: 'Year 12' });
    const subjIn = h('input', { type: 'text', id: 'ns-subject', maxlength: '40', autocomplete: 'off', list: 'ns-subjects', placeholder: 'Mathematics Advanced' });
    const msg = h('p', { class: 'msg asg-msg', role: 'alert' });
    const save = h('button', { type: 'submit', class: 'btn primary', text: 'Add student' });
    const close = h('button', { type: 'button', class: 'btn', text: 'Close' });
    close.addEventListener('click', () => dlg.close());
    const form = h('form', { novalidate: true, autocomplete: 'off' },
      h('div', { class: 'tp-field' }, h('label', { for: 'ns-name', text: 'Student name' }), nameIn, h('p', { class: 'msg ns-hint', text: 'First name only.' })),
      h('div', { class: 'stu-two' },
        h('div', { class: 'tp-field' }, h('label', { for: 'ns-year', text: 'Student year (optional)' }), yearIn),
        h('div', { class: 'tp-field' }, h('label', { for: 'ns-subject', text: 'Subject (optional)' }), subjIn)),
      options('ns-years', YEARS), options('ns-subjects', SUBJECTS),
      msg,
      h('div', { class: 'tp-dialog-acts' }, save, close));
    dlg.append(h('h2', { id: 'ns-h', text: 'Add a student' }), form);
    dlg.addEventListener('close', () => { dlg.remove(); if (opener && document.contains(opener)) opener.focus(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.textContent = '';
      const name = clean(nameIn.value, 40), label = clean(yearIn.value, 24), subject = clean(subjIn.value, 40);
      if (!name) { msg.textContent = 'Enter the student’s first name.'; nameIn.focus(); return; }
      const dup = students.find((x) => nameKey(x.name) === nameKey(name) && nameKey(x.label || '') === nameKey(label));
      if (dup) { msg.textContent = `You already have ${full(dup)}. Give this student a different year, or open their folder.`; return; }
      const same = students.find((x) => nameKey(x.name) === nameKey(name));
      save.disabled = true;
      let made;
      try { made = await TP.students.add({ name, label, subject }); } catch { msg.textContent = 'Could not add that student. Please try again.'; save.disabled = false; return; }
      students = [made, ...students];
      tab = 'active'; find = ''; $('stuFind').value = '';
      drawList();
      dlg.close();
      TPUI.toast(same ? `Added ${full(made)}. You also have ${full(same)}.` : `Added ${full(made)}.`);
    });
    document.body.append(dlg);
    dlg.showModal();
    nameIn.focus();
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
      const lb = h('input', { type: 'text', id: 'rnLabel', maxlength: '24', value: s.label || '', placeholder: 'e.g. Year 12', list: 'ns-years' });
      const sb = h('input', { type: 'text', id: 'rnSubject', maxlength: '40', value: s.subject || '', placeholder: 'e.g. Mathematics Advanced', list: 'ns-subjects' });
      const msg = h('p', { class: 'msg', role: 'alert' });
      const f = h('form', { class: 'stu-add stu-rename', novalidate: true },
        h('div', { class: 'tp-field' }, h('label', { for: 'rnName', text: 'First name' }), nm),
        h('div', { class: 'tp-field' }, h('label', { for: 'rnLabel', text: 'Year or class (optional)' }), lb),
        h('div', { class: 'tp-field' }, h('label', { for: 'rnSubject', text: 'Subject (optional)' }), sb),
        options('ns-years', YEARS), options('ns-subjects', SUBJECTS),
        h('button', { type: 'submit', class: 'btn primary', text: 'Save' }),
        h('button', { type: 'button', class: 'btn', text: 'Cancel' }));
      f.querySelector('button[type=button]').addEventListener('click', () => { renaming = false; render(); });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = clean(nm.value, 40), label = clean(lb.value, 24), subject = clean(sb.value, 40);
        if (!name) { msg.textContent = 'Enter a first name.'; return; }
        const dup = students.find((x) => x.id !== s.id && nameKey(x.name) === nameKey(name) && nameKey(x.label || '') === nameKey(label));
        if (dup) { msg.textContent = `You already have ${full(dup)}. Give this student a different year or class.`; return; }
        const patch = { name, label };
        if (subject !== (s.subject || '')) patch.subject = subject; // only sent when it changed, so a student can be renamed before the subject column exists
        try { await TP.students.update(s.id, patch); } catch { msg.textContent = 'Could not save that. Please try again.'; return; }
        s.name = name; s.label = label || null; if ('subject' in patch) s.subject = subject || null; renaming = false; render();
      });
      box.append(f, msg);
      return box;
    }
    const mk = (label, fn, cls) => { const b = h('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: label }); b.addEventListener('click', fn); return b; };
    const give = h('div', { class: 'stu-give' },
      h('a', { class: 'btn primary', href: 'builder.html', text: 'Build a paper' }),
      h('a', { class: 'btn', href: 'library.html', text: 'Choose questions in the Library' }));
    const manage = h('div', { class: 'stu-manage' },
      mk('Edit details', () => { renaming = true; render(); $('rnName').focus(); }),
      mk(s.archived ? 'Restore' : 'Archive', async () => {
        try { await TP.students.update(s.id, { archived: !s.archived }); } catch { TPUI.toast('Could not save that. Please try again.'); return; }
        s.archived = !s.archived; render();
        toastAction(s.archived ? `${s.name} archived` : `${s.name} restored`, 'Undo', async () => {
          try { await TP.students.update(s.id, { archived: !s.archived }); s.archived = !s.archived; render(); } catch { TPUI.toast('Could not undo that.'); }
        });
      }),
      mk('Delete', () => {
        const n = by(s.id).length;
        const nl = TPCal.soleLessons(s.id).length; // lessons with only this student in them; shared lessons stay
        const base = n ? `This also deletes the ${plural(n, 'paper')} assigned to them, and your notes` : 'This also deletes your notes about them';
        TPUI.dialog({
          title: `Delete ${s.name}?`,
          text: `${base}${nl ? `, and the ${plural(nl, 'lesson')} that only they are in. Lessons shared with other students stay` : ''}. It cannot be undone. To keep the records, archive the student instead.`,
          primary: { label: 'Delete student', onClick: async () => {
            try { await TP.students.remove(s.id); } catch { TPUI.toast('Could not delete. Please try again.'); return; }
            students = students.filter((x) => x.id !== s.id); asgs = asgs.filter((a) => a.student_id !== s.id);
            TPCal.dropStudent(s.id);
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
    root.append(TPCal.folderSection(s));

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
    const strip = recentStrip(s); // recently built papers come after the papers already assigned
    if (strip) root.append(strip);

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

  // A lesson changed (or the lessons arrived): redraw only the folder's Lessons section, so anything being typed elsewhere on the page is left alone
  function refreshLessons() {
    const id = sid();
    const s = id ? students.find((x) => x.id === id) : null;
    const cur = document.querySelector('#folder .stu-lessons');
    if (cur && s) cur.replaceWith(TPCal.folderSection(s));
  }

  // ---------------------------------------------------------------- page
  function render(focusId, kind) {
    const id = sid();
    const s = id ? students.find((x) => x.id === id) : null;
    const folder = !!id;
    TPCal.setScope(s ? s.id : null); // the calendar shows only the open student's lessons
    $('listView').hidden = folder;
    $('folderView').hidden = !folder;
    if (!folder) {
      flushNotes = () => {};
      $('stuEyebrow').hidden = true; $('stuLead').hidden = true; // the list needs only its title
      $('stu-title').textContent = 'Your students';
      document.title = 'Students | TutorPortal';
      drawList();
      drawRecent();
      return;
    }
    $('stuEyebrow').hidden = false; $('stuLead').hidden = false;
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
    $('stuLead').textContent = [s.label, s.subject, s.archived ? 'Archived' : null, `Added ${dateFmt(s.created_at)}`].filter(Boolean).join(' · ');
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
    try { recent = (await TP.papers.list()).slice(0, RECENT); } catch { recent = []; } // the strip is a shortcut; the page works without it
    render();
    TPCal.load(); // lessons load after the students are on screen; the calendar and the folder's Lessons section draw themselves when they arrive
  }

  $('addStuBtn').addEventListener('click', addStudentDialog);
  $('stuTabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; drawList(); } });
  $('stuFind').addEventListener('input', () => { find = $('stuFind').value; drawList(); });
  // the header's "Students" link on this page goes back to the list
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('#siteNav a[href="students.html"]');
    if (a && sid() && !(e.metaKey || e.ctrlKey || e.shiftKey || e.button)) { e.preventDefault(); go(null); }
  });

  TP.requireLogin().then(() => TP.plan()).then((pl) => {
    $('gate-main').hidden = false;
    if (pl.pro) {
      $('stuBody').hidden = false;
      TPCal.mount($('calendar'), { students: () => students, onChange: refreshLessons });
      load();
      return;
    }
    const g = $('proGate');
    g.hidden = false;
    g.replaceChildren(TPUI.empty('Students are a Pro feature',
      pl.status === 'canceled' || pl.hasCustomer ? 'Your students and the papers you assigned them are kept safe and come back as soon as you resubscribe.'
        : 'Pro lets you assign a paper to one or more students, keeps each student’s papers in a folder, and tracks what is done and how it went. Free accounts can still build and print papers.',
      [{ label: 'Try Pro free for 7 days', href: 'pricing.html', primary: true }, { label: 'Build a paper', href: 'builder.html' }]));
  });
})();
