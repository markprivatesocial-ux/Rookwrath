// Accounts must survive a server that loses its disk. Uses a stand-in for the database that keeps rows the way Postgres does.
process.env.DB_FILE = ':memory:';
const test = require('node:test'), assert = require('node:assert'), { DatabaseSync } = require('node:sqlite');
const A = require('../accounts.js'), Store = require('../store.js');
const schema = A.all("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").map(r => r.sql);
const wait = ms => new Promise(r => setTimeout(r, ms));
function cloud() {
  const rows = new Map(); let seq = 0; const c = { rows, down: false, calls: 0 };
  c.query = async (text, v) => {
    c.calls++; await wait(1); if (c.down) throw new Error('database is away');
    if (/^CREATE/.test(text)) return { rows: [] };
    if (/^DELETE/.test(text)) { for (const [k, r] of rows) if (r.data === null) rows.delete(k); return { rows: [] }; }
    if (/^INSERT/.test(text)) { for (const r of JSON.parse(v[0])) rows.set(r.tbl + '/' + r.key, { ...r, src: v[1], seq: ++seq }); return { rows: [] }; }
    return { rows: [...rows.values()].filter(r => r.seq > +v[0] && r.src !== v[1]).sort((a, b) => a.seq - b.seq).slice(0, 2000).map(r => ({ ...r, seq: String(r.seq) })) };
  };
  return c;
}
async function boot(c, o) { const db = new DatabaseSync(':memory:'); for (const s of schema) db.exec(s); const st = Store.create(db, c.query, { retry: 20, every: 1e6, ...o }); await st.load(); return { db, st }; }
const add = (s, name) => Number(s.db.prepare('INSERT INTO users(name,key,pass,recover,made) VALUES(?,?,?,?,?)').run(name, name.toLowerCase(), 'p', 'r', 1).lastInsertRowid);
const names = s => s.db.prepare('SELECT name FROM users ORDER BY id').all().map(r => r.name);

test('everything comes back after a restart, including edits and deletions', async () => {
  const c = cloud(), a = await boot(c), ann = add(a, 'Ann'), bob = add(a, 'Bob'), cy = add(a, 'Cy');
  a.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('abc', ann, 8640000000000000); a.db.prepare('INSERT INTO blocks VALUES(?,?)').run(ann, bob);
  a.db.prepare('INSERT INTO reports(by,about,reason,note,at) VALUES(?,?,?,?,?)').run(ann, bob, 'other', 'odd \u0000 text \ud83d "quoted" \\u0041', 5);
  a.db.prepare('INSERT INTO checks(game,uid,best) VALUES(9,?,0.5)').run(ann); await a.st.flush();
  a.db.prepare('UPDATE users SET rating=1300 WHERE id=?').run(ann); a.db.prepare('DELETE FROM users WHERE id=?').run(cy); a.db.prepare('DELETE FROM blocks WHERE uid=?').run(ann); await a.st.flush();
  assert.ok(!a.st.pending());
  const b = await boot(c); assert.deepEqual(names(b), ['Ann', 'Bob']);
  for (const t of Object.keys(Store.KEYS)) assert.deepEqual(b.db.prepare(`SELECT * FROM ${t}`).all(), a.db.prepare(`SELECT * FROM ${t}`).all(), t);
  assert.equal(b.db.prepare('SELECT rating r FROM users WHERE id=?').get(ann).r, 1300); assert.ok(!b.st.pending(), 'loading is not a change');
  const d = add(b, 'Dee'); assert.ok(d > bob); await b.st.flush(); assert.deepEqual(names(await boot(c)), ['Ann', 'Bob', 'Dee']);
});
test('if the database is away, changes wait and are saved when it returns', async () => {
  const c = cloud(), a = await boot(c); c.down = true; add(a, 'Ann'); await a.st.saved(200); assert.ok(a.st.pending()); assert.equal(c.rows.size, 0);
  c.down = false; add(a, 'Bob'); for (let i = 0; i < 50 && a.st.pending(); i++) await wait(20); await a.st.flush(); assert.equal(c.rows.size, 2);
});
test('a server that cannot load its accounts does not start empty', async () => { const c = cloud(); c.down = true; await assert.rejects(boot(c)); });
test('during an update, the new server picks up what the old one saves last', async () => {
  const c = cloud(), old = await boot(c); add(old, 'Ann'); await old.st.flush();
  const fresh = await boot(c), late = add(old, 'Late'), mine = add(fresh, 'New'); assert.notEqual(late, mine); await old.st.flush(); await fresh.st.flush(); await fresh.st.pull();
  assert.deepEqual(names(fresh).sort(), ['Ann', 'Late', 'New']); assert.ok(!fresh.st.pending());
});
test('thousands of rows load', async () => { const c = cloud(), a = await boot(c); a.db.exec('BEGIN'); for (let i = 0; i < 4500; i++) add(a, 'P' + i); a.db.exec('COMMIT'); await a.st.flush(); assert.equal(names(await boot(c)).length, 4500); });
