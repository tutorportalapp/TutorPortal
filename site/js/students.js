// Students and assignments.
//   TP.students     the tutor's students (Supabase table `students`; this browser's localStorage in local demo mode)
//   TP.assignments  papers or sets of questions given to a student (table `assignments`)
//   TPAssign.open   the "Assign to a student" dialog, shared by the Builder, the Library and the Students page
// An assignment keeps its own copy of the paper ({ settings, question_ids }), so clearing History never erases a student's record.
// Needs js/auth.js (window.TP) and js/ui.js (window.TPUI). Pro accounts only; the pages check the plan before calling.
(() => {
  const TP = window.TP;
  if (!TP) return;
  const configured = TP.configured;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const stamp = () => new Date().toISOString();
  const LS_S = 'tutorportal.students', LS_A = 'tutorportal.assignments', LS_L = 'tutorportal.lessons'; // LS_L: lessons (js/lessons.js)
  const lsRead = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
  const lsWrite = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const db = async () => { const c = await TP.client(); if (!c) throw new Error('Not connected'); return c; };
  const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);

  // ---- students ----
  const students = {
    // Newest first. Archived students are included; filter on .archived.
    async list() {
      if (!configured) return lsRead(LS_S).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      const c = await db();
      const { data, error } = await c.from('students').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async get(id) { return (await students.list()).find((s) => s.id === id) || null; },
    // subject (for example "Mathematics Advanced") is optional. It is only sent when there is one, so adding a student still works
    // on a database that has not had supabase/student-subject.sql run yet.
    async add({ name, label, subject }) {
      const rec = { name: clean(name, 40), label: clean(label, 24) || null };
      const sub = clean(subject, 40);
      if (sub) rec.subject = sub;
      if (!rec.name) throw new Error('Enter a name.');
      if (!configured) {
        const r = { id: uid(), notes: null, archived: false, subject: null, created_at: stamp(), updated_at: stamp(), ...rec };
        lsWrite(LS_S, [r, ...lsRead(LS_S)]);
        return r;
      }
      const c = await db();
      const { data, error } = await c.from('students').insert(rec).select().single();
      if (error) throw error;
      return data;
    },
    async update(id, patch) {
      const p = { ...patch, updated_at: stamp() };
      if ('name' in p) p.name = clean(p.name, 40);
      if ('label' in p) p.label = clean(p.label, 24) || null;
      if ('subject' in p) p.subject = clean(p.subject, 40) || null;
      if ('notes' in p) p.notes = String(p.notes == null ? '' : p.notes).trim().slice(0, 2000) || null; // keeps line breaks
      if (!configured) { lsWrite(LS_S, lsRead(LS_S).map((r) => (r.id === id ? { ...r, ...p } : r))); return; }
      const c = await db();
      const { error } = await c.from('students').update(p).eq('id', id);
      if (error) throw error;
    },
    // Deleting a student also deletes their assignments, takes them out of their lessons, and deletes any lesson left with nobody in it
    // (the database does all of this itself when connected).
    async remove(id) {
      if (!configured) {
        lsWrite(LS_S, lsRead(LS_S).filter((r) => r.id !== id));
        lsWrite(LS_A, lsRead(LS_A).filter((r) => r.student_id !== id));
        lsWrite(LS_L, lsRead(LS_L).map((l) => ({ ...l, student_ids: (l.student_ids || []).filter((x) => x !== id) })).filter((l) => l.student_ids.length));
        return;
      }
      const c = await db();
      const { error } = await c.from('students').delete().eq('id', id);
      if (error) throw error;
    },
  };

  // ---- assignments ----
  // Record: { id, student_id, paper_id, title, settings, question_ids, status, assigned_at, due_on, completed_at, score, score_total, note }
  const assignments = {
    async list() {
      if (!configured) return lsRead(LS_A).sort((a, b) => (b.assigned_at || '').localeCompare(a.assigned_at || ''));
      const c = await db();
      const { data, error } = await c.from('assignments').select('*').order('assigned_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    async get(id) { return (await assignments.list()).find((a) => a.id === id) || null; },
    // recs: one object per student. Returns the created rows.
    async add(recs) {
      const rows = recs.map((r) => ({
        student_id: r.student_id, paper_id: r.paper_id || null, title: clean(r.title, 120) || 'Practice paper',
        settings: r.settings, question_ids: r.question_ids || [], score_total: r.score_total || null,
        due_on: r.due_on || null, note: clean(r.note, 500) || null,
      }));
      if (!configured) {
        const made = rows.map((r) => ({ id: uid(), status: 'assigned', assigned_at: stamp(), completed_at: null, score: null, updated_at: stamp(), ...r }));
        lsWrite(LS_A, [...made, ...lsRead(LS_A)]);
        return made;
      }
      const c = await db();
      const { data, error } = await c.from('assignments').insert(rows).select();
      if (error) throw error;
      return data;
    },
    async update(id, patch) {
      const p = { ...patch, updated_at: stamp() };
      if (!configured) { lsWrite(LS_A, lsRead(LS_A).map((r) => (r.id === id ? { ...r, ...p } : r))); return; }
      const c = await db();
      const { error } = await c.from('assignments').update(p).eq('id', id);
      if (error) throw error;
    },
    // The fields that change together when the status changes.
    statusPatch(status, extra = {}) {
      if (status === 'assigned') return { status, completed_at: null, score: null, ...extra };
      if (status === 'completed') return { status, completed_at: stamp(), score: null, ...extra };
      return { status: 'marked', completed_at: extra.completed_at || stamp(), ...extra };
    },
    async remove(ids) {
      if (!ids.length) return;
      if (!configured) { lsWrite(LS_A, lsRead(LS_A).filter((r) => !ids.includes(r.id))); return; }
      const c = await db();
      const { error } = await c.from('assignments').delete().in('id', ids);
      if (error) throw error;
    },
    // Puts back rows that were just removed (used by "Undo").
    async restore(rows) {
      if (!rows.length) return;
      if (!configured) { lsWrite(LS_A, [...rows, ...lsRead(LS_A)]); return; }
      const c = await db();
      const { error } = await c.from('assignments').insert(rows.map(({ user_id, ...r }) => r));
      if (error) throw error;
    },
  };
  TP.students = students;
  TP.assignments = assignments;

  // ---- small helpers shared by the pages ----
  const dateFmt = (iso) => (iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const dueFmt = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const isOverdue = (a) => a.status === 'assigned' && !!a.due_on && a.due_on < todayIso();
  const full = (s) => (s.label ? `${s.name} (${s.label})` : s.name);
  const nameKey = (n) => clean(n, 40).toLowerCase();
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // Toast with an action button ("Undo"), and optionally a second one: toastAction(message, label, onClick, { label, onClick }).
  function toastAction(message, label, onClick, second) {
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      document.body.append(box);
    }
    const t = document.createElement('div');
    t.className = 'toast toast--action';
    const m = document.createElement('span'); m.textContent = message;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-btn'; b.textContent = label;
    t.append(m, b);
    box.append(t);
    let done = false;
    const gone = () => { t.classList.add('out'); setTimeout(() => t.remove(), 300); };
    b.addEventListener('click', () => { if (done) return; done = true; gone(); onClick(); });
    if (second) {
      const b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'toast-btn'; b2.textContent = second.label;
      t.append(b2);
      b2.addEventListener('click', () => { if (done) return; done = true; gone(); second.onClick(); });
    }
    setTimeout(() => { if (!done) gone(); }, 8000);
    // toasts are normally click-through; this one has a button
    t.style.pointerEvents = 'auto';
  }

  // ---- the Assign dialog ----
  // TPAssign.open({ title, summary, payload: { settings, question_ids, score_total, paper_id }, onDone(created, chosenStudents) })
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v == null) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
    kids.forEach((c) => c != null && e.append(c));
    return e;
  }

  async function open(spec) {
    let all = [], mine = [];
    try { [all, mine] = await Promise.all([students.list(), assignments.list()]); }
    catch { TPUI.toast('Could not load your students. Please try again.'); return; }
    const last = new Map(); // student id -> most recent assignment time, so the students you use most come first
    mine.forEach((a) => { if (!last.has(a.student_id) || a.assigned_at > last.get(a.student_id)) last.set(a.student_id, a.assigned_at); });
    let list = all.filter((s) => !s.archived).sort((a, b) => (last.get(b.id) || b.created_at || '').localeCompare(last.get(a.id) || a.created_at || ''));
    const picked = new Set();

    const dlg = h('dialog', { class: 'tp-dialog asg-dialog', 'aria-labelledby': 'asg-h' });
    const heading = h('h2', { id: 'asg-h', text: 'Assign to a student' });
    const sum = h('p', { class: 'asg-sum' });
    sum.append(h('strong', { text: spec.title || 'Practice paper' }));
    if (spec.summary) sum.append(document.createTextNode(' · ' + spec.summary));

    const titleIn = h('input', { type: 'text', id: 'asg-title', maxlength: '120', value: spec.title || 'Practice paper', autocomplete: 'off' });
    const titleField = h('div', { class: 'tp-field' }, h('label', { for: 'asg-title', text: 'Paper title' }), titleIn);

    const legend = h('legend', { text: 'Students' });
    const box = h('div', { class: 'asg-list', role: 'group', 'aria-label': 'Choose students' });
    const findIn = h('input', { type: 'search', id: 'asg-find', placeholder: 'Search your students', 'aria-label': 'Search your students', autocomplete: 'off' });
    const findWrap = h('div', { class: 'asg-find' }, findIn);
    const nameIn = h('input', { type: 'text', id: 'asg-name', maxlength: '40', placeholder: 'First name', autocomplete: 'off' });
    const labelIn = h('input', { type: 'text', id: 'asg-label', maxlength: '24', placeholder: 'Year or class', autocomplete: 'off' });
    const addBtn = h('button', { type: 'button', class: 'btn', text: 'Add student' });
    const addRow = h('div', { class: 'asg-new' },
      h('label', { class: 'sr-only', for: 'asg-name', text: 'New student first name' }), nameIn,
      h('label', { class: 'sr-only', for: 'asg-label', text: 'New student year or class' }), labelIn, addBtn);
    const msg = h('p', { class: 'msg asg-msg', role: 'status', 'aria-live': 'polite' });
    const fs = h('fieldset', { class: 'asg-students' }, legend, findWrap, box, h('p', { class: 'asg-addh', text: 'Add a new student' }), addRow, msg);

    const dueIn = h('input', { type: 'date', id: 'asg-due', min: todayIso() });
    const dueField = h('div', { class: 'tp-field' }, h('label', { for: 'asg-due', text: 'Due date (optional)' }), dueIn);
    const noteIn = h('textarea', { id: 'asg-note', rows: '2', maxlength: '500', placeholder: 'For example: redo question 4 first' });
    const noteField = h('div', { class: 'tp-field' }, h('label', { for: 'asg-note', text: 'Note for yourself (optional)' }), noteIn);

    const go = h('button', { type: 'button', class: 'btn primary', text: 'Assign' });
    const cancel = h('button', { type: 'button', class: 'btn', text: 'Cancel' });
    const acts = h('div', { class: 'tp-dialog-acts' }, go, cancel);
    dlg.append(heading, sum, titleField, fs, h('div', { class: 'asg-opts' }, dueField, noteField), acts);

    const sync = () => {
      go.disabled = picked.size === 0;
      go.textContent = picked.size > 1 ? `Assign to ${picked.size} students` : 'Assign';
    };
    function drawList() {
      box.replaceChildren();
      const q = nameKey(findIn.value);
      findWrap.hidden = list.length < 7;
      const shown = list.filter((s) => !q || nameKey(full(s)).includes(q));
      if (!list.length) box.append(h('p', { class: 'asg-none', text: 'You have no students yet. Add your first one below.' }));
      else if (!shown.length) box.append(h('p', { class: 'asg-none', text: 'No students match that search.' }));
      shown.forEach((s) => {
        const cb = h('input', { type: 'checkbox', value: s.id });
        cb.checked = picked.has(s.id);
        cb.addEventListener('change', () => { cb.checked ? picked.add(s.id) : picked.delete(s.id); sync(); });
        const row = h('label', { class: 'fitem' }, h('span', { class: 'l' }, cb, h('span', { text: s.name })), h('span', { class: 'n', text: s.label || '' }));
        box.append(row);
      });
    }
    async function addStudent() {
      const name = clean(nameIn.value, 40), label = clean(labelIn.value, 24);
      msg.textContent = '';
      if (!name) { msg.textContent = 'Enter a first name.'; nameIn.focus(); return; }
      const dup = list.find((s) => nameKey(s.name) === nameKey(name) && nameKey(s.label || '') === nameKey(label));
      if (dup) {
        msg.textContent = `You already have ${full(dup)}. Tick them above, or give this student a different year or class.`;
        picked.add(dup.id); drawList(); sync();
        return;
      }
      const same = list.find((s) => nameKey(s.name) === nameKey(name));
      addBtn.disabled = true;
      try {
        const s = await students.add({ name, label });
        list = [s, ...list]; picked.add(s.id);
        nameIn.value = ''; labelIn.value = '';
        drawList(); sync();
        msg.textContent = same ? `Added ${full(s)}. You also have ${full(same)}.` : `Added ${full(s)}.`;
      } catch (e) { msg.textContent = 'Could not add that student. Please try again.'; }
      addBtn.disabled = false;
    }
    addBtn.addEventListener('click', addStudent);
    for (const i of [nameIn, labelIn]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addStudent(); } });
    findIn.addEventListener('input', drawList);
    cancel.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => dlg.remove());

    go.addEventListener('click', async () => {
      if (!picked.size) return;
      const chosen = list.filter((s) => picked.has(s.id));
      go.disabled = true; go.textContent = 'Assigning…';
      const p = spec.payload || {};
      try {
        const made = await assignments.add(chosen.map((s) => ({
          student_id: s.id, paper_id: p.paper_id || null, title: titleIn.value, settings: p.settings, question_ids: p.question_ids,
          score_total: p.score_total, due_on: dueIn.value || null, note: noteIn.value,
        })));
        dlg.close();
        if (spec.onDone) spec.onDone(made, chosen, clean(titleIn.value, 120));
        const to = chosen.length === 1 ? `students.html?s=${chosen[0].id}` : 'students.html';
        const text = chosen.length === 1 ? `Assigned to ${chosen[0].name}` : `Assigned to ${chosen.length} students`;
        toastAction(text, chosen.length === 1 ? 'View folder' : 'View students', () => { location.href = to; });
      } catch (e) {
        msg.textContent = 'Could not assign. Please try again.';
        sync();
      }
    });

    document.body.append(dlg);
    drawList(); sync();
    dlg.showModal();
    (list.length ? titleIn : nameIn).focus();
  }

  window.TPAssign = { open, toastAction, dateFmt, dueFmt, todayIso, isOverdue, full, plural, nameKey, clean };
})();
