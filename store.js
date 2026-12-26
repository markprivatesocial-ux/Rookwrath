/* Keeps accounts safe on hosts that wipe their disk, such as Render's free plan.
   The site works from a fast in-memory copy. Every change is also sent to a Postgres database (DATABASE_URL),
   and the whole lot is loaded back when the server starts. */
const crypto = require('crypto');
// What identifies a row in each table.
const KEYS = { users: 'id', sessions: 'hash', blocks: "uid||':'||other", games: 'id', reports: 'id', checks: "game||':'||uid", flags: 'id', audit: 'id', logs: 'id' };
const NUMBERED = ['users', 'games', 'reports', 'flags', 'audit', 'logs'];
const on = (k, row) => k.replace(/\b(id|hash|uid|other|game)\b/g, row + '.$1');

const SAVE = `INSERT INTO rw_rows(tbl,key,data,src) SELECT x.tbl,x.key,x.data,$2 FROM jsonb_to_recordset($1::jsonb) AS x(tbl text,key text,data text)
  ON CONFLICT(tbl,key) DO UPDATE SET data=EXCLUDED.data, src=EXCLUDED.src, seq=nextval('rw_seq')`;
const SETUP = ['CREATE SEQUENCE IF NOT EXISTS rw_seq', "CREATE TABLE IF NOT EXISTS rw_rows(tbl text NOT NULL, key text NOT NULL, data text, src text NOT NULL, seq bigint NOT NULL DEFAULT nextval('rw_seq'), PRIMARY KEY(tbl,key))"];
const LOAD = 'SELECT tbl,key,data,seq::text AS seq FROM rw_rows WHERE seq>$1 AND src<>$2 ORDER BY seq LIMIT 2000';

function create(db, query, { retry = 2000, follow = 300000, every = 10000 } = {}) {
  const src = crypto.randomUUID(); let last = '0', busy = null, timer = null, fails = 0;
  db.exec('CREATE TABLE rw_dirty(tbl TEXT, key TEXT, PRIMARY KEY(tbl,key)); CREATE TABLE rw_on(v INTEGER); INSERT INTO rw_on VALUES(0);');
  for (const [t, k] of Object.entries(KEYS)) for (const [ev, row] of [['INSERT', 'NEW'], ['UPDATE', 'NEW'], ['DELETE', 'OLD']])
    db.exec(`CREATE TRIGGER rw_${t}_${ev} AFTER ${ev} ON ${t} WHEN (SELECT v FROM rw_on)=1 BEGIN INSERT OR REPLACE INTO rw_dirty VALUES('${t}', ${on(k, row)}); END`);
  const dirty = db.prepare('SELECT tbl,key FROM rw_dirty LIMIT 500'), clean = db.prepare('DELETE FROM rw_dirty WHERE tbl=? AND key=?'), mark = db.prepare('INSERT OR REPLACE INTO rw_dirty VALUES(?,?)'), isDirty = db.prepare('SELECT 1 x FROM rw_dirty WHERE tbl=? AND key=?');
  const read = {}, wipe = {}; for (const [t, k] of Object.entries(KEYS)) { read[t] = db.prepare(`SELECT * FROM ${t} WHERE ${k}=${NUMBERED.includes(t) ? 'CAST(? AS INTEGER)' : '?'}`); wipe[t] = db.prepare(`DELETE FROM ${t} WHERE ${k}=${NUMBERED.includes(t) ? 'CAST(? AS INTEGER)' : '?'}`); }

  // Bring in rows saved by an earlier run, or by the old server while a new version takes over.
  async function pull() {
    for (;;) {
      const { rows } = await query(LOAD, [last, src]);
      db.exec('UPDATE rw_on SET v=0');
      try {
        for (const r of rows) {
          last = r.seq; if (!KEYS[r.tbl] || isDirty.get(r.tbl, r.key)) continue;
          if (r.data === null) { wipe[r.tbl].run(r.key); continue; }
          const o = JSON.parse(r.data), c = Object.keys(o);
          db.prepare(`INSERT OR REPLACE INTO ${r.tbl}(${c.map(n => '"' + n.replace(/"/g, '') + '"').join(',')}) VALUES(${c.map(() => '?').join(',')})`).run(...Object.values(o));
        }
      } finally { db.exec('UPDATE rw_on SET v=1'); }
      if (rows.length < 2000) return;
    }
  }
  async function load() {
    for (const s of SETUP) await query(s);
    await query('DELETE FROM rw_rows WHERE data IS NULL');
    await pull();
    // Leave a gap in the numbering, so a server that is still shutting down can't hand out the same numbers.
    for (const t of NUMBERED) { const m = db.prepare(`SELECT COALESCE(MAX(id),0) m FROM ${t}`).get().m; db.prepare('DELETE FROM sqlite_sequence WHERE name=?').run(t); db.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)').run(t, m + 1000); }
    const f = setInterval(() => pull().catch(e => console.error('Database:', e.message)), every); f.unref(); setTimeout(() => clearInterval(f), follow).unref();
  }
  async function send() {
    for (;;) {
      const keys = dirty.all(); if (!keys.length) return;
      const rows = keys.map(d => { const r = read[d.tbl].get(d.key); clean.run(d.tbl, d.key); return { tbl: d.tbl, key: d.key, data: r ? JSON.stringify(r) : null }; });
      try { await query(SAVE, [JSON.stringify(rows), src]); fails = 0; } catch (e) { for (const d of keys) mark.run(d.tbl, d.key); throw e; }
    }
  }
  function flush() {
    if (busy) return busy;
    clearTimeout(timer); timer = null;
    return busy = send().then(() => { busy = null; if (dirty.get()) return flush(); }, e => {
      busy = null; fails++; console.error('Could not save to the database, will try again:', e.message);
      timer = setTimeout(() => { timer = null; flush(); }, Math.min(60000, retry * fails)); timer.unref();
    });
  }
  const touch = () => { if (!busy && !timer) { timer = setTimeout(() => { timer = null; flush(); }, 20); timer.unref(); } };
  // Waits for changes to be safely stored, but never holds a player up for more than a few seconds.
  const saved = ms => Promise.race([flush(), new Promise(r => setTimeout(r, ms || 8000).unref())]);
  return { load, pull, flush, touch, saved, pending: () => !!dirty.get(), fails: () => fails };
}

function connect(url) {
  const { Pool } = require('pg'), u = new URL(url), local = ['localhost', '127.0.0.1'].includes(u.hostname);
  u.searchParams.delete('sslmode'); u.searchParams.delete('channel_binding');
  const pool = new Pool({ connectionString: u.toString(), ssl: local ? false : { rejectUnauthorized: true }, max: 2, idleTimeoutMillis: 20000, connectionTimeoutMillis: 15000 });
  pool.on('error', e => console.error('Database:', e.message));
  return (text, values) => pool.query(text, values);
}
module.exports = { create, connect, KEYS };
