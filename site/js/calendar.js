// The lessons calendar on the Students page: a month grid, the lessons on the selected day, add / edit / cancel / delete, weekly repeats,
// and a calendar file (.ics) to download. Also builds the "Lessons" section inside a student's folder.
//   TPCal.mount(root, { students: () => [...], onChange: () => {} })   draw into root; onChange runs after any change to a lesson
//   TPCal.load()            fetch the lessons and draw
//   TPCal.setScope(id|null) show only one student's lessons (their folder), or everyone's
//   TPCal.folderSection(s)  the Lessons section for one student's folder
//   TPCal.soleLessons(id)   lessons that only this student is in (they go when the student is deleted)
//   TPCal.dropStudent(id)   forget a deleted student locally (the database removes the empty lessons itself)
// Needs js/auth.js, js/ui.js, js/students.js and js/lessons.js. Pro accounts only.
(() => {
  const L = window.TPLesson;
  const { plural, nameKey, clean, toastAction, todayIso } = TPAssign;
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
    kids.flat().forEach((c) => c != null && e.append(c));
    return e;
  };
  const STATUS = { scheduled: 'Scheduled', done: 'Done', cancelled: 'Cancelled' };
  const DURATIONS = [30, 45, 60, 75, 90, 120];
  const REPEATS = [4, 6, 8, 10, 12, 20, 40];
  const ARROW = { prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>', next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' };

  let root = null, opts = null;
  let lessons = [], loaded = false, failed = false;
  let scope = null;                         // a student id, or null for every student
  let sel = todayIso();                     // the selected day
  let view = L.parse(sel);                  // the month on show (a Date; only its year and month matter)
  const last = { start: '16:00', dur: 60 }; // the time and length of the lesson you added last, offered for the next one

  const students = () => (opts ? opts.students() : []);
  const nameOf = (id) => (students().find((s) => s.id === id) || {}).name || 'A student';
  const inScope = (l) => !scope || l.student_ids.includes(scope);
  const shown = () => lessons.filter(inScope);
  const changed = () => { if (opts && opts.onChange) opts.onChange(); };
  const who = (l) => l.student_ids.map(nameOf).join(', ') || 'No students';
  // The line under the time. In one student's view that student is left out: "With Noah" for a group lesson, the title (or "Lesson") for a solo one.
  function heading(l, only) {
    if (!only) return { main: who(l), sub: l.title };
    const others = l.student_ids.filter((x) => x !== only).map(nameOf);
    return others.length ? { main: `With ${others.join(', ')}`, sub: l.title } : { main: l.title || 'Lesson', sub: null };
  }
  const later = (l) => (l.series_id ? lessons.filter((x) => x.series_id === l.series_id && x.id !== l.id && L.byTime(x, l) > 0) : []);

  // ------------------------------------------------------------ the month grid
  function grid() {
    const y = view.getFullYear(), m = view.getMonth();
    const first = L.toIso(new Date(y, m, 1));
    const start = L.addDays(first, -L.mondayIndex(first));
    const byDay = new Map();
    shown().forEach((l) => { (byDay.get(l.lesson_date) || byDay.set(l.lesson_date, []).get(l.lesson_date)).push(l); });
    const today = todayIso();
    const g = h('div', { class: 'cal-grid', role: 'grid', 'aria-labelledby': 'calH' });
    const head = h('div', { class: 'cal-row cal-dow', role: 'row' });
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].forEach((d) => head.append(h('div', { role: 'columnheader', 'aria-label': d, text: d.slice(0, 3) })));
    g.append(head);
    for (let w = 0; w < 6; w++) {
      const row = h('div', { class: 'cal-row', role: 'row' });
      for (let i = 0; i < 7; i++) {
        const iso = L.addDays(start, w * 7 + i);
        const d = L.parse(iso);
        const list = byDay.get(iso) || [];
        const live = list.filter((l) => l.status !== 'cancelled').length;
        const gone = list.length - live;
        const label = `${L.dayLong(iso)}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}, ${live ? plural(live, 'lesson') : 'no lessons'}${gone ? `, ${gone} cancelled` : ''}${iso === today ? ', today' : ''}`;
        const b = h('button', { type: 'button', class: 'cal-cell' + (d.getMonth() !== m ? ' is-out' : '') + (iso === today ? ' is-today' : '') + (iso === sel ? ' is-sel' : ''), 'data-d': iso, tabindex: iso === sel ? '0' : '-1', 'aria-label': label });
        if (iso === today) b.setAttribute('aria-current', 'date');
        b.append(h('span', { class: 'cal-num', text: String(d.getDate()) }));
        const dots = h('span', { class: 'cal-dots', 'aria-hidden': 'true' });
        for (let k = 0; k < Math.min(live, 3); k++) dots.append(h('i'));
        if (live > 3) dots.append(h('b', { text: '+' }));
        b.append(dots);
        row.append(h('div', { role: 'gridcell', 'aria-selected': String(iso === sel) }, b));
      }
      g.append(row);
    }
    g.addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) pick(b.dataset.d, true); });
    g.addEventListener('keydown', (e) => {
      if (!e.target.closest('[data-d]')) return;
      const step = { ArrowLeft: () => L.addDays(sel, -1), ArrowRight: () => L.addDays(sel, 1), ArrowUp: () => L.addDays(sel, -7), ArrowDown: () => L.addDays(sel, 7),
        Home: () => L.addDays(sel, -L.mondayIndex(sel)), End: () => L.addDays(sel, 6 - L.mondayIndex(sel)), PageUp: () => L.addMonths(sel, -1), PageDown: () => L.addMonths(sel, 1) }[e.key];
      if (step) { e.preventDefault(); pick(step(), true); }
    });
    return g;
  }
  function pick(iso, focus) {
    sel = iso; view = L.parse(iso);
    draw(focus ? iso : null);
  }
  function stepMonth(n) {
    const t = L.parse(L.addMonths(L.toIso(new Date(view.getFullYear(), view.getMonth(), 1)), n));
    const today = L.parse(todayIso());
    sel = t.getFullYear() === today.getFullYear() && t.getMonth() === today.getMonth() ? todayIso() : L.toIso(t); // today if it is in that month, else the 1st
    view = t;
    draw();
  }

  // ------------------------------------------------------------ the lessons on the selected day
  function item(l, o = {}) {
    const li = h('li', { class: `les les--${l.status}`, 'data-lesson': l.id });
    const time = h('p', { class: 'les-time', text: `${o.date ? L.dayShort(l.lesson_date) + ' · ' : ''}${L.range(l.start_time, l.duration_min)}` });
    const hd = heading(l, o.only);
    const main = h('div', { class: 'les-main' }, time, h('p', { class: 'les-who', text: hd.main }));
    if (hd.sub) main.append(h('p', { class: 'les-title', text: hd.sub }));
    if (l.notes && !o.compact) main.append(h('p', { class: 'les-notes', text: l.notes }));
    const badges = h('div', { class: 'les-badges' });
    if (l.status !== 'scheduled') badges.append(h('span', { class: 'stbadge les-b-' + l.status, text: STATUS[l.status] }));
    if (l.series_id) badges.append(h('span', { class: 'stbadge les-b-series', text: 'Weekly' }));
    const acts = h('div', { class: 'les-acts' });
    const edit = h('button', { type: 'button', class: 'btn les-edit', text: 'Edit' });
    edit.setAttribute('aria-label', `Edit the lesson ${L.dayLong(l.lesson_date)}, ${L.range(l.start_time, l.duration_min)}, ${who(l)}`);
    edit.addEventListener('click', () => lessonDialog({ lesson: l }));
    acts.append(edit);
    if (l.status === 'scheduled' && l.lesson_date <= todayIso() && !o.compact) {
      const done = h('button', { type: 'button', class: 'btn', text: 'Mark done' });
      done.addEventListener('click', () => setStatus([l], 'done', 'Marked as done'));
      acts.append(done);
    }
    li.append(main, badges, acts);
    return li;
  }
  function dayPanel() {
    const list = shown().filter((l) => l.lesson_date === sel).sort(L.byTime);
    const sec = h('section', { class: 'cal-day', 'aria-labelledby': 'calDayH' });
    const add = h('button', { type: 'button', class: 'btn cal-add', text: 'Add lesson' });
    add.setAttribute('aria-label', `Add a lesson on ${L.dayLong(sel)}`);
    add.addEventListener('click', () => lessonDialog({ date: sel }));
    sec.append(h('div', { class: 'cal-day-head' }, h('h3', { id: 'calDayH', text: L.dayLong(sel) + (sel === todayIso() ? ' (today)' : '') }), add));
    if (!list.length) sec.append(h('p', { class: 'cal-none', text: scope ? `No lessons for ${nameOf(scope)} on this day.` : 'No lessons on this day.' }));
    else sec.append(h('ul', { class: 'les-list', role: 'list' }, ...list.map((l) => item(l, { only: scope }))));
    return sec;
  }

  // ------------------------------------------------------------ the calendar file
  function download() {
    const from = L.addDays(todayIso(), -14); // a short look back, then everything that is coming up
    const list = shown().filter((l) => l.lesson_date >= from && l.status !== 'cancelled');
    if (!list.length) { TPUI.toast('There are no lessons to download yet.'); return; }
    const blob = new Blob([L.ics(list, nameOf)], { type: 'text/calendar;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: scope ? `tutorportal-lessons-${nameKey(nameOf(scope)).replace(/[^a-z0-9]+/g, '-') || 'student'}.ics` : 'tutorportal-lessons.ics' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    TPUI.toast(`Downloaded ${plural(list.length, 'lesson')}`);
  }

  // ------------------------------------------------------------ drawing the whole calendar
  // What has the keyboard focus inside the calendar, as a selector, so it can go back there after a redraw
  function focusKey() {
    const a = document.activeElement;
    if (!a || !root || !root.contains(a)) return null;
    if (a.dataset && a.dataset.d) return `[data-d="${a.dataset.d}"]`;
    const li = a.closest && a.closest('[data-lesson]');
    if (li && a.classList.contains('les-edit')) return `[data-lesson="${CSS.escape(li.dataset.lesson)}"] .les-edit`;
    if (a.classList.contains('cal-add')) return '.cal-add';
    if (a.classList.contains('cal-today')) return '.cal-today';
    const l = a.getAttribute && a.getAttribute('aria-label');
    return l === 'Previous month' || l === 'Next month' ? `.cal-nav-btn[aria-label="${l}"]` : null;
  }
  function draw(focusDate) {
    if (!root) return;
    const again = focusKey();
    const box = h('div', { class: 'cal' });
    const title = h('h2', { class: 'cal-month', id: 'calH', text: L.monthYear(view.getFullYear(), view.getMonth()) });
    const mk = (label, icon, fn) => { const b = h('button', { type: 'button', class: 'cal-nav-btn' }); b.setAttribute('aria-label', label); b.innerHTML = icon; b.addEventListener('click', fn); return b; };
    const today = h('button', { type: 'button', class: 'btn cal-today', text: 'Today' });
    today.addEventListener('click', () => pick(todayIso(), true));
    box.append(h('div', { class: 'cal-head' }, title, h('div', { class: 'cal-nav' }, mk('Previous month', ARROW.prev, () => stepMonth(-1)), mk('Next month', ARROW.next, () => stepMonth(1)), today)));
    if (scope) box.append(h('p', { class: 'cal-scope', text: `Showing ${nameOf(scope)}’s lessons only.` }));
    if (failed) {
      const retry = h('button', { type: 'button', class: 'btn', text: 'Try again' });
      retry.addEventListener('click', load);
      box.append(h('p', { class: 'msg cal-msg', role: 'alert', text: 'Could not load your lessons. Please try again.' }), retry);
    } else if (!loaded) {
      box.append(h('p', { class: 'msg cal-msg', role: 'status', text: 'Loading your lessons…' }));
    } else {
      box.append(grid(), dayPanel());
      const dl = h('button', { type: 'button', class: 'btn cal-dl', text: 'Download calendar file (.ics)' });
      dl.addEventListener('click', download);
      box.append(h('div', { class: 'cal-foot' }, dl, h('p', { class: 'cal-hint', text: 'Opens in Google Calendar, Apple Calendar and Outlook. It is a copy as of today, so download it again after you change a lesson.' })));
    }
    root.replaceChildren(box);
    const target = focusDate ? `[data-d="${focusDate}"]` : again;
    if (target) { const b = root.querySelector(target); if (b) b.focus(); }
  }
  async function load() {
    failed = false; loaded = false; draw();
    try { lessons = await TP.lessons.list(); loaded = true; } catch { failed = true; lessons = []; }
    draw(); changed();
  }
  // After a failed save, show what the database really holds
  async function resync() { try { lessons = await TP.lessons.list(); loaded = true; failed = false; } catch { /* keep what is on screen */ } draw(); changed(); }

  // ------------------------------------------------------------ changing lessons
  async function setStatus(list, status, message) {
    const prev = list.map((l) => [l, l.status]);
    try { await TP.lessons.updateMany(list, { status }); } catch { TPUI.toast('Could not save that. Please try again.'); resync(); return; }
    list.forEach((l) => { l.status = status; });
    draw(); changed();
    toastAction(message, 'Undo', async () => {
      try { for (const [l, s] of prev) await TP.lessons.updateMany([l], { status: s }); prev.forEach(([l, s]) => { l.status = s; }); draw(); changed(); } catch { TPUI.toast('Could not undo that.'); resync(); }
    });
  }
  async function removeLessons(list) {
    try { await TP.lessons.remove(list.map((l) => l.id)); } catch { TPUI.toast('Could not delete that. Please try again.'); resync(); return; }
    const ids = new Set(list.map((l) => l.id));
    lessons = lessons.filter((l) => !ids.has(l.id));
    draw(); changed();
    toastAction(list.length > 1 ? `Deleted ${list.length} lessons` : 'Deleted the lesson', 'Undo', async () => {
      try { await TP.lessons.restore(list); lessons = [...lessons, ...list]; draw(); changed(); } catch { TPUI.toast('Could not undo that.'); resync(); }
    });
  }

  // A choice between "just this lesson" and "this and the lessons after it in the series"
  function chooseScope({ title, text, one, many }) {
    return new Promise((resolve) => {
      let answer = null;
      const dlg = h('dialog', { class: 'tp-dialog', 'aria-labelledby': 'sc-h' });
      const mk = (label, value, cls) => { const b = h('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: label }); b.addEventListener('click', () => { answer = value; dlg.close(); }); return b; };
      dlg.append(h('h2', { id: 'sc-h', text: title }), h('p', { text }), h('div', { class: 'tp-dialog-acts' }, mk(one, 'one', 'primary'), mk(many, 'many'), mk('Keep it as it is', null)));
      dlg.addEventListener('close', () => { dlg.remove(); resolve(answer); });
      document.body.append(dlg);
      dlg.showModal();
    });
  }

  // ------------------------------------------------------------ the lesson dialog (add and edit)
  function lessonDialog({ lesson = null, date = sel, studentIds = null } = {}) {
    const editing = !!lesson;
    const mine = students().filter((s) => !s.archived || (lesson && lesson.student_ids.includes(s.id))).sort((a, b) => nameKey(a.name).localeCompare(nameKey(b.name)) || nameKey(a.label || '').localeCompare(nameKey(b.label || '')));
    if (!mine.length) { TPUI.toast('Add a student first, then you can add a lesson.'); return; }
    const picked = new Set(editing ? lesson.student_ids : (studentIds || (scope ? [scope] : [])));
    const opener = document.activeElement;

    const dlg = h('dialog', { class: 'tp-dialog asg-dialog les-dialog', 'aria-labelledby': 'les-h' });
    const msg = h('p', { class: 'msg asg-msg', role: 'alert' });
    const warn = h('p', { class: 'msg les-warn', role: 'status', 'aria-live': 'polite' });

    // students
    const box = h('div', { class: 'asg-list', role: 'group', 'aria-label': 'Choose students' });
    const find = h('input', { type: 'search', id: 'les-find', placeholder: 'Search your students', 'aria-label': 'Search your students', autocomplete: 'off' });
    const findWrap = h('div', { class: 'asg-find' }, find);
    findWrap.hidden = mine.length < 7;
    const drawStudents = () => {
      box.replaceChildren();
      const q = nameKey(find.value);
      const list = mine.filter((s) => !q || nameKey(TPAssign.full(s)).includes(q));
      if (!list.length) box.append(h('p', { class: 'asg-none', text: 'No students match that search.' }));
      list.forEach((s) => {
        const cb = h('input', { type: 'checkbox', value: s.id });
        cb.checked = picked.has(s.id);
        cb.addEventListener('change', () => { cb.checked ? picked.add(s.id) : picked.delete(s.id); });
        box.append(h('label', { class: 'fitem' }, h('span', { class: 'l' }, cb, h('span', { text: s.name })), h('span', { class: 'n', text: s.label || (s.archived ? 'Archived' : '') })));
      });
    };
    find.addEventListener('input', drawStudents);
    const fs = h('fieldset', { class: 'asg-students' }, h('legend', { text: 'Students' }), findWrap, box);

    // when
    const dateIn = h('input', { type: 'date', id: 'les-date', value: editing ? lesson.lesson_date : date, required: true });
    const timeIn = h('input', { type: 'time', id: 'les-time', value: editing ? lesson.start_time : last.start, required: true });
    const durIn = h('select', { id: 'les-dur' });
    const durs = editing && !DURATIONS.includes(lesson.duration_min) ? [...DURATIONS, lesson.duration_min].sort((a, b) => a - b) : DURATIONS;
    durs.forEach((d) => durIn.append(h('option', { value: String(d), text: d >= 60 && d % 60 === 0 ? plural(d / 60, 'hour') : `${d} minutes` })));
    durIn.value = String(editing ? lesson.duration_min : last.dur);
    const when = h('div', { class: 'les-when' },
      h('div', { class: 'tp-field' }, h('label', { for: 'les-date', text: 'Date' }), dateIn),
      h('div', { class: 'tp-field' }, h('label', { for: 'les-time', text: 'Start time' }), timeIn),
      h('div', { class: 'tp-field' }, h('label', { for: 'les-dur', text: 'Length' }), durIn));

    const titleIn = h('input', { type: 'text', id: 'les-title', maxlength: '80', autocomplete: 'off', placeholder: 'For example: Integration', value: editing ? lesson.title || '' : '' });
    const notesIn = h('textarea', { id: 'les-notes', rows: '2', maxlength: '1000', placeholder: 'Anything to remember for this lesson' });
    notesIn.value = editing ? lesson.notes || '' : '';

    // repeat (new lessons) or "apply to the following lessons" (edited ones in a series)
    let repeatIn = null, followIn = null, repeatField = null;
    const after = editing ? later(lesson) : [];
    if (!editing) {
      repeatIn = h('select', { id: 'les-repeat' }, h('option', { value: '1', text: 'Does not repeat' }), ...REPEATS.map((n) => h('option', { value: String(n), text: `Every week, ${n} lessons in total` })));
      repeatField = h('div', { class: 'tp-field' }, h('label', { for: 'les-repeat', text: 'Repeat' }), repeatIn);
    } else if (after.length) {
      followIn = h('input', { type: 'checkbox', id: 'les-follow' });
      repeatField = h('div', { class: 'les-follow' }, h('label', { class: 'fitem', for: 'les-follow' }, h('span', { class: 'l' }, followIn, h('span', { text: `Also change the ${plural(after.length, 'later lesson')} in this weekly series` }))),
        h('p', { class: 'les-follow-note msg', text: 'Their students, start time, length, title and notes change. Their dates stay the same.' }));
    }

    // a gentle heads-up when this overlaps another lesson (it never stops you saving: group lessons share a time on purpose)
    const check = () => {
      const t = timeIn.value, d = dateIn.value;
      if (!t || !d) { warn.textContent = ''; return; }
      const probe = { id: editing ? lesson.id : '', lesson_date: d, start_time: t, duration_min: Number(durIn.value) };
      const hit = lessons.filter((l) => l.status !== 'cancelled' && l.id !== probe.id && L.overlap(l, probe));
      warn.textContent = hit.length ? `This overlaps ${hit.length === 1 ? 'a lesson' : plural(hit.length, 'lesson')} that day: ${hit.slice(0, 2).map((l) => `${who(l)}, ${L.range(l.start_time, l.duration_min)}`).join('; ')}${hit.length > 2 ? '…' : ''}.` : '';
    };
    for (const i of [dateIn, timeIn, durIn]) i.addEventListener('input', check);

    const save = h('button', { type: 'button', class: 'btn primary', text: editing ? 'Save lesson' : 'Add lesson' });
    const close = h('button', { type: 'button', class: 'btn', text: 'Close' });
    close.addEventListener('click', () => dlg.close());
    const acts = h('div', { class: 'tp-dialog-acts' }, save, close);

    // more actions on an existing lesson
    let more = null;
    if (editing) {
      more = h('div', { class: 'sa-more les-more' });
      const mk = (label, fn, cls) => { const b = h('button', { type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), text: label }); b.addEventListener('click', fn); return b; };
      if (lesson.status !== 'done') more.append(mk('Mark done', async () => { dlg.close(); await setStatus([lesson], 'done', 'Marked as done'); }));
      else more.append(mk('Back to scheduled', async () => { dlg.close(); await setStatus([lesson], 'scheduled', 'Back to scheduled'); }));
      if (lesson.status !== 'cancelled') {
        more.append(mk('Cancel lesson', async () => {
          let list = [lesson];
          if (after.length) {
            const a = await chooseScope({ title: 'Cancel this lesson?', text: `It is one of a weekly series, with ${plural(after.length, 'lesson')} after it.`, one: 'Cancel this lesson only', many: `Cancel this and the ${after.length} after it` });
            if (!a) return;
            if (a === 'many') list = [lesson, ...after];
          }
          dlg.close(); await setStatus(list, 'cancelled', list.length > 1 ? `Cancelled ${list.length} lessons` : 'Lesson cancelled');
        }));
      } else more.append(mk('Restore lesson', async () => { dlg.close(); await setStatus([lesson], 'scheduled', 'Lesson restored'); }));
      more.append(mk('Delete', async () => {
        let list = [lesson];
        if (after.length) {
          const a = await chooseScope({ title: 'Delete this lesson?', text: `It is one of a weekly series, with ${plural(after.length, 'lesson')} after it.`, one: 'Delete this lesson only', many: `Delete this and the ${after.length} after it` });
          if (!a) return;
          if (a === 'many') list = [lesson, ...after];
        }
        dlg.close(); await removeLessons(list);
      }, 'danger'));
    }

    dlg.append(...[h('h2', { id: 'les-h', text: editing ? 'Edit lesson' : 'Add a lesson' }), fs, when, warn,
      h('div', { class: 'tp-field' }, h('label', { for: 'les-title', text: 'Title (optional)' }), titleIn),
      h('div', { class: 'tp-field' }, h('label', { for: 'les-notes', text: 'Notes (optional)' }), notesIn),
      repeatField, msg, acts, more].filter(Boolean)); // repeatField and more are empty for some lessons
    dlg.addEventListener('close', () => {
      dlg.remove();
      const b = root && (lesson ? root.querySelector(`[data-lesson="${CSS.escape(lesson.id)}"] .les-edit`) : null);
      const target = b || (opener && document.contains(opener) ? opener : root && root.querySelector('.cal-add'));
      if (target) target.focus();
    });

    save.addEventListener('click', async () => {
      msg.textContent = '';
      const ids = students().filter((s) => picked.has(s.id)).map((s) => s.id);
      if (!ids.length) { msg.textContent = 'Choose at least one student.'; return; }
      if (!dateIn.value) { msg.textContent = 'Choose a date.'; dateIn.focus(); return; }
      if (!timeIn.value) { msg.textContent = 'Choose a start time.'; timeIn.focus(); return; }
      const f = { title: clean(titleIn.value, 80), lesson_date: dateIn.value, start_time: timeIn.value, duration_min: Number(durIn.value), notes: notesIn.value };
      save.disabled = true;
      try {
        if (!editing) {
          const n = Number(repeatIn.value) || 1;
          const series = n > 1 ? L.uid() : null;
          const recs = Array.from({ length: n }, (_, i) => ({ ...f, lesson_date: L.addDays(f.lesson_date, 7 * i), series_id: series, student_ids: ids }));
          const made = await TP.lessons.add(recs);
          lessons = [...lessons, ...made];
          last.start = f.start_time; last.dur = f.duration_min;
          sel = f.lesson_date; view = L.parse(sel);
          dlg.close(); draw(); changed();
          toastAction(made.length > 1 ? `Added ${made.length} weekly lessons` : 'Lesson added', 'Undo', async () => {
            try { await TP.lessons.remove(made.map((m) => m.id)); const gone = new Set(made.map((m) => m.id)); lessons = lessons.filter((l) => !gone.has(l.id)); draw(); changed(); } catch { TPUI.toast('Could not undo that.'); resync(); }
          });
        } else {
          const follow = followIn && followIn.checked ? after : [];
          await TP.lessons.updateMany([lesson], f, ids);
          Object.assign(lesson, { ...f, title: f.title || null, notes: f.notes.trim() || null, student_ids: ids });
          if (follow.length) {
            const { lesson_date, ...rest } = f;
            await TP.lessons.updateMany(follow, rest, ids);
            follow.forEach((l) => Object.assign(l, { ...rest, title: rest.title || null, notes: rest.notes.trim() || null, student_ids: ids }));
          }
          sel = lesson.lesson_date; view = L.parse(sel);
          dlg.close(); draw(); changed();
          TPUI.toast(follow.length ? `Saved. ${plural(follow.length, 'later lesson')} changed too.` : 'Lesson saved');
        }
      } catch {
        msg.textContent = 'Could not save that. Please try again.';
        save.disabled = false;
        if (editing) resync();
      }
    });

    document.body.append(dlg);
    drawStudents(); check();
    dlg.showModal();
    (picked.size ? dateIn : fs.querySelector('input[type=checkbox]') || dateIn).focus();
  }

  // ------------------------------------------------------------ a student's folder
  function folderSection(s) {
    const today = todayIso();
    const mine = lessons.filter((l) => l.student_ids.includes(s.id) && l.status !== 'cancelled');
    const coming = mine.filter((l) => l.lesson_date >= today && l.status === 'scheduled').sort(L.byTime);
    const sec = h('section', { class: 'stu-sec stu-lessons', 'aria-labelledby': 'lessonsH' });
    const add = h('button', { type: 'button', class: 'btn', text: `Add lesson for ${s.name}` });
    add.addEventListener('click', () => lessonDialog({ studentIds: [s.id], date: sel >= today ? sel : today }));
    sec.append(h('div', { class: 'h-head' }, h('h2', { class: 'h-h', id: 'lessonsH', text: 'Lessons' }), add));
    if (failed) sec.append(h('p', { class: 'msg', text: 'Could not load your lessons. Please refresh the page.' }));
    else if (!loaded) sec.append(h('p', { class: 'msg', text: 'Loading lessons…' }));
    else if (!coming.length) sec.append(h('p', { class: 'cal-none', text: `No lessons coming up for ${s.name}. Add one, or repeat it every week.` }));
    else {
      sec.append(h('ul', { class: 'les-list', role: 'list' }, ...coming.slice(0, 4).map((l) => item(l, { date: true, compact: true, only: s.id }))));
      if (coming.length > 4) sec.append(h('p', { class: 'cal-more msg', text: `and ${plural(coming.length - 4, 'more lesson')}. Use the calendar to see them all.` }));
    }
    return sec;
  }

  window.TPCal = {
    mount(el, o) { root = el; opts = o; draw(); },
    load,
    setScope(id) { const next = id || null; if (next === scope) return; scope = next; draw(); },
    folderSection,
    lessons: () => lessons,
    soleLessons: (id) => lessons.filter((l) => l.student_ids.length === 1 && l.student_ids[0] === id),
    dropStudent(id) {
      lessons = lessons.map((l) => ({ ...l, student_ids: l.student_ids.filter((x) => x !== id) })).filter((l) => l.student_ids.length);
      if (scope === id) scope = null;
      draw();
    },
    resync,
  };
})();
