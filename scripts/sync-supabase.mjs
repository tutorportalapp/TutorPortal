// Uploads build/questions.json and build/diagrams.json into Supabase tables (readable only by logged-in users).
// Needs env: SUPABASE_URL and SUPABASE_SERVICE_KEY (service_role key; keep it secret, never commit it).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { pickPreview } from './pick-preview.mjs';
import { pickFree } from './pick-free.mjs';

const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
if (!fs.existsSync('build/questions.json')) { console.log('No build/questions.json. Nothing to sync.'); process.exit(0); }
if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY.'); process.exit(1); }

const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
  Prefer: 'resolution=merge-duplicates,return=minimal' };
const post = async (table, body, onConflict) => {
  const r = await fetch(`${url}/rest/v1/${table}?on_conflict=${onConflict}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`);
};
const chunks = (a, n = 200) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const del = async (table, col, keep) => {
  // Remove rows no longer in the workbook. Reads the stored IDs first and deletes only the stale ones, in small batches:
  // listing every ID to keep in one address fails once the bank passes about 1,000 questions (headers too large).
  const kept = new Set(keep), stale = [];
  for (let last = null; ;) {
    const after = last === null ? '' : `&${col}=gt.${encodeURIComponent(last)}`;
    const r = await fetch(`${url}/rest/v1/${table}?select=${col}&order=${col}.asc&limit=1000${after}`, { headers });
    if (!r.ok) throw new Error(`read ${table}: ${r.status} ${await r.text()}`);
    const rows = await r.json();
    if (!rows.length) break;
    for (const row of rows) if (!kept.has(row[col])) stale.push(row[col]);
    last = rows[rows.length - 1][col];
  }
  for (const c of chunks(stale, 100)) {
    const list = encodeURIComponent(c.map((k) => `"${k.replace(/["\\]/g, '\\$&')}"`).join(','));
    const r = await fetch(`${url}/rest/v1/${table}?${col}=in.(${list})`, { method: 'DELETE', headers });
    if (!r.ok) throw new Error(`delete ${table}: ${r.status} ${await r.text()}`);
  }
};

const qs = JSON.parse(fs.readFileSync('build/questions.json', 'utf8'));
const dg = JSON.parse(fs.readFileSync('build/diagrams.json', 'utf8'));
for (const c of chunks(qs)) await post('questions', c.map((d) => ({ id: d.id, data: d })), 'id');
const dRows = Object.entries(dg).map(([question_id, figures]) => ({ question_id, figures }));
for (const c of chunks(dRows, 50)) await post('diagrams', c, 'question_id');
if (qs.length) await del('questions', 'id', qs.map((d) => d.id));
if (dRows.length) await del('diagrams', 'question_id', dRows.map((d) => d.question_id));
// Record when the question bank last changed (shown as "Updated ..." on the site). Needs the site_meta table from setup.sql.
try {
  const hash = crypto.createHash('sha256').update(JSON.stringify([qs, dg])).digest('hex');
  const got = await fetch(`${url}/rest/v1/site_meta?key=eq.content&select=value`, { headers });
  const prev = got.ok ? ((await got.json())[0] || {}).value : null;
  const units = new Set(qs.map((d) => [d.s, d.y, d.sec, d.q, d.ls || ''].join('|'))).size;
  const value = {
    hash, papers: new Set(qs.map((d) => `${d.s}|${d.y}`)).size, questions: units, schools: new Set(qs.map((d) => d.s)).size,
    updated: prev && prev.hash === hash && prev.updated ? prev.updated : new Date().toISOString(),
  };
  await post('site_meta', [{ key: 'content', value, updated_at: new Date().toISOString() }], 'key');
} catch (e) { console.warn('Could not record last-updated time (run supabase/setup.sql?):', e.message); }
// Questions that logged-out visitors may use in the Builder preview (table preview_questions, see supabase/preview.sql).
try {
  const ids = pickPreview(qs, dg);
  await post('preview_questions', ids.map((id) => ({ id })), 'id');
  await del('preview_questions', 'id', ids);
  console.log(`Preview set: ${ids.length} question parts.`);
} catch (e) { console.warn('Could not update the preview set (run supabase/preview.sql?):', e.message); }
// Free plan: half of the questions are free, the rest are locked (Pro). See supabase/pro.sql.
try {
  const prevIds = pickPreview(qs, dg);
  const { freeIds, locked } = pickFree(qs, prevIds);
  for (const c of chunks(freeIds.map((id) => ({ id })), 500)) await post('free_questions', c, 'id');
  await del('free_questions', 'id', freeIds);
  for (const c of chunks(locked, 200)) await post('locked_questions', c, 'id');
  if (locked.length) await del('locked_questions', 'id', locked.map((l) => l.id));
  else await fetch(`${url}/rest/v1/locked_questions?id=neq.`, { method: 'DELETE', headers });
  console.log(`Free set: ${freeIds.length} question parts free, ${locked.length} locked.`);
} catch (e) { console.warn('Could not update the free/locked split (run supabase/pro.sql?):', e.message); }
console.log(`Synced ${qs.length} questions and ${dRows.length} diagram sets to Supabase.`);
