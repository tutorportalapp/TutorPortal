// Lessons: where they are stored (TP.lessons) and the date, time and calendar-file helpers (TPLesson).
//   TP.lessons   the tutor's lessons (Supabase tables `lessons` and `lesson_students`; this browser's localStorage in local demo mode)
//   TPLesson     small helpers for dates, times and the .ics calendar file
// A lesson: { id, title, lesson_date 'YYYY-MM-DD', start_time 'HH:MM', duration_min, status 'scheduled'|'done'|'cancelled', notes, series_id, student_ids: [id, ...] }
// The date and time are plain local values with no time zone, so a 4pm lesson is 4pm all year and a weekly repeat never shifts.
// A weekly repeat is separate lessons that share a series_id, so one can be moved or cancelled on its own.
// Needs js/auth.js (window.TP). Pro accounts only; the Students page checks the plan before using it.
(() => {
  const TP = window.TP;
  if (!TP) return;
  const configured = TP.configured;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const stamp = () => new Date().toISOString();
  const LS = 'tutorportal.lessons';
  const lsRead = () => { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch { return []; } };
  const lsWrite = (v) => { try { localStorage.setItem(LS, JSON.stringify(v)); } catch {} };
  const db = async () => { const c = await TP.client(); if (!c) throw new Error('Not connected'); return c; };
  const clean = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
  const hhmm = (t) => String(t || '').slice(0, 5);
  const uniq = (a) => [...new Set(a)];

  // Reads every row of a table, 1000 at a time (the database sends at most 1000 per request).
  async function fetchAll(c, table, cols, order) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      let q = c.from(table).select(cols);
      for (const o of order) q = q.order(o);
      const { data, error } = await q.range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  }
  // Only the columns a tutor can change, cleaned.
  function fields(r) {
    const o = {};
    if ('title' in r) o.title = clean(r.title, 80) || null;
    if ('lesson_date' in r) o.lesson_date = r.lesson_date;
    if ('start_time' in r) o.start_time = hhmm(r.start_time);
    if ('duration_min' in r) o.duration_min = Math.max(5, Math.min(480, Math.round(Number(r.duration_min)) || 60));
    if ('status' in r) o.status = r.status;
    if ('notes' in r) o.notes = String(r.notes == null ? '' : r.notes).trim().slice(0, 1000) || null;
    return o;
  }

  const lessons = {
    // Every lesson, each with its student_ids. Oldest first.
    async list() {
      if (!configured) return lsRead();
      const c = await db();
      const [rows, links] = await Promise.all([
        fetchAll(c, 'lessons', '*', ['lesson_date', 'start_time', 'id']),
        fetchAll(c, 'lesson_students', 'lesson_id, student_id', ['lesson_id', 'student_id']),
      ]);
      const by = new Map();
      links.forEach((l) => { (by.get(l.lesson_id) || by.set(l.lesson_id, []).get(l.lesson_id)).push(l.student_id); });
      return rows.map((r) => ({ ...r, start_time: hhmm(r.start_time), student_ids: by.get(r.id) || [] }));
    },
    // recs: one object per lesson ({ title, lesson_date, start_time, duration_min, notes, series_id, student_ids }). Returns the created lessons.
    async add(recs) {
      const now = stamp();
      const made = recs.map((r) => ({
        id: r.id || uid(), status: 'scheduled', series_id: r.series_id || null, created_at: now, updated_at: now,
        ...fields({ duration_min: 60, ...r }), student_ids: uniq(r.student_ids || []),
      }));
      if (!configured) { lsWrite([...lsRead(), ...made]); return made; }
      const c = await db();
      const { error } = await c.from('lessons').insert(made.map(({ student_ids, ...r }) => r));
      if (error) throw error;
      const links = made.flatMap((m) => m.student_ids.map((s) => ({ lesson_id: m.id, student_id: s })));
      if (links.length) {
        const { error: e2 } = await c.from('lesson_students').insert(links);
        if (e2) { await c.from('lessons').delete().in('id', made.map((m) => m.id)); throw e2; } // never leave lessons with nobody in them
      }
      return made;
    },
    // Changes the same fields on each lesson in `list`. studentIds (optional) is the new set of students for every one of them.
    // New students are added first and removed ones last, so a lesson is never left empty half way (an empty lesson is deleted by the database).
    async updateMany(list, patch, studentIds) {
      const p = { ...fields(patch), updated_at: stamp() };
      const want = studentIds ? uniq(studentIds) : null;
      const add = [], drop = new Map(); // drop: student id -> lesson ids
      if (want) list.forEach((l) => {
        want.filter((s) => !l.student_ids.includes(s)).forEach((s) => add.push({ lesson_id: l.id, student_id: s }));
        l.student_ids.filter((s) => !want.includes(s)).forEach((s) => drop.set(s, [...(drop.get(s) || []), l.id]));
      });
      const ids = list.map((l) => l.id);
      if (!configured) {
        lsWrite(lsRead().map((r) => (ids.includes(r.id) ? { ...r, ...p, student_ids: want || r.student_ids } : r)));
        return;
      }
      const c = await db();
      if (add.length) { const { error } = await c.from('lesson_students').insert(add); if (error) throw error; }
      const { error } = await c.from('lessons').update(p).in('id', ids);
      if (error) throw error;
      for (const [s, lids] of drop) {
        const { error: e3 } = await c.from('lesson_students').delete().in('lesson_id', lids).eq('student_id', s);
        if (e3) throw e3;
      }
    },
    async remove(ids) {
      if (!ids.length) return;
      if (!configured) { lsWrite(lsRead().filter((r) => !ids.includes(r.id))); return; }
      const c = await db();
      const { error } = await c.from('lessons').delete().in('id', ids);
      if (error) throw error;
    },
    // Puts back lessons that were just deleted (used by "Undo"). Papers that were on them are not relinked.
    async restore(list) {
      if (!list.length) return;
      if (!configured) { lsWrite([...lsRead(), ...list]); return; }
      const c = await db();
      const { error } = await c.from('lessons').insert(list.map(({ student_ids, user_id, ...r }) => r));
      if (error) throw error;
      const links = list.flatMap((m) => m.student_ids.map((s) => ({ lesson_id: m.id, student_id: s })));
      if (links.length) {
        const { error: e2 } = await c.from('lesson_students').insert(links);
        if (e2) { await c.from('lessons').delete().in('id', list.map((m) => m.id)); throw e2; }
      }
    },
  };
  TP.lessons = lessons;

  // ---- dates and times ----
  const pad = (n) => String(n).padStart(2, '0');
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const toIso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return toIso(d); };
  // The same day of the month, n months on, kept inside the month (31 Jan + 1 month = 28 Feb).
  const addMonths = (iso, n) => {
    const d = parse(iso); const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return toIso(d);
  };
  const mondayIndex = (iso) => (parse(iso).getDay() + 6) % 7; // Monday 0 ... Sunday 6; weeks start on Monday
  const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const fromMins = (n) => `${pad(Math.floor(n / 60) % 24)}:${pad(n % 60)}`;
  const time12 = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? 'pm' : 'am'}`; };
  // "4:00–5:00 pm", or "11:30 am–12:30 pm" when it crosses noon
  const range = (start, dur) => {
    const a = time12(start), b = time12(fromMins(mins(start) + dur));
    return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a}–${b}`;
  };
  const dayLong = (iso) => { const d = parse(iso); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  const dayShort = (iso) => { const d = parse(iso); return `${DAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
  const monthYear = (y, m) => `${MONTHS[m]} ${y}`;
  const byTime = (a, b) => (a.lesson_date + a.start_time).localeCompare(b.lesson_date + b.start_time) || (a.id || '').localeCompare(b.id || '');
  const overlap = (a, b) => a.lesson_date === b.lesson_date && mins(a.start_time) < mins(b.start_time) + b.duration_min && mins(b.start_time) < mins(a.start_time) + a.duration_min;

  // ---- the calendar file (.ics) ----
  // Floating local times (no time zone), so each lesson lands at the same clock time in whatever calendar it is opened in.
  function ics(list, nameOf) {
    const enc = new TextEncoder();
    const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const fold = (line) => { // lines are at most 75 bytes; a continuation line starts with one space
      if (enc.encode(line).length <= 75) return line;
      let out = '', cur = '', len = 0, first = true;
      for (const ch of line) {
        const n = enc.encode(ch).length;
        if (len + n > (first ? 75 : 74)) { out += (first ? '' : ' ') + cur + '\r\n'; cur = ''; len = 0; first = false; }
        cur += ch; len += n;
      }
      return out + (first ? '' : ' ') + cur;
    };
    const local = (iso, t, plus = 0) => {
      const [y, mo, d] = iso.split('-').map(Number); const [h, mi] = t.split(':').map(Number);
      const x = new Date(y, mo - 1, d, h, mi + plus);
      return `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}T${pad(x.getHours())}${pad(x.getMinutes())}00`;
    };
    const now = new Date();
    const utc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
    const rows = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TutorPortal//Lessons//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:TutorPortal lessons'];
    list.filter((l) => l.status !== 'cancelled').sort(byTime).forEach((l) => {
      const who = l.student_ids.map(nameOf).join(', ');
      rows.push('BEGIN:VEVENT', `UID:${l.id}@tutorportal`, `DTSTAMP:${utc}`,
        `DTSTART:${local(l.lesson_date, l.start_time)}`, `DTEND:${local(l.lesson_date, l.start_time, l.duration_min)}`,
        `SUMMARY:${esc(`${l.title || 'Lesson'}${who ? ': ' + who : ''}`)}`);
      if (l.notes) rows.push(`DESCRIPTION:${esc(l.notes)}`);
      rows.push('STATUS:CONFIRMED', 'END:VEVENT');
    });
    rows.push('END:VCALENDAR');
    return rows.map(fold).join('\r\n') + '\r\n';
  }

  window.TPLesson = { pad, toIso, parse, addDays, addMonths, mondayIndex, mins, fromMins, time12, range, dayLong, dayShort, monthYear, byTime, overlap, ics, uid, MONTHS, DAYS };
})();
