// XP, levels, ranks and balanced competitive matches.
process.env.DB_FILE = ':memory:'; process.env.ADMIN_CODE = 'X'; process.env.STEP_MS = 300; process.env.LEAVE_MS = 400; process.env.CHECK_MS = 5;
const test = require('node:test'), assert = require('node:assert'), WebSocket = require('ws');
const { server, wss, games, queue, fair } = require('../server.js'), A = require('../accounts.js'), R = require('../public/ranks.js');
let host; const open = [], P = {};
const post = async (p, body, cookie) => { const r = await fetch('http://' + host + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) }), c = r.headers.get('set-cookie'); return { status: r.status, ...(await r.json()), cookie: c && c.split(';')[0] }; };
async function client(cookie) {
  const ws = new WebSocket('ws://' + host + '/live', { headers: { Cookie: cookie } }), log = [], wait = []; open.push(ws);
  ws.on('message', d => { const m = JSON.parse(d), i = wait.findIndex(w => w.t === m.t); if (i >= 0) wait.splice(i, 1)[0].r(m); else log.push(m); });
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  return { ws, log, send: o => ws.send(JSON.stringify(o)), next: t => { const i = log.findIndex(m => m.t === t); if (i >= 0) return Promise.resolve(log.splice(i, 1)[0]); return new Promise((r, j) => { wait.push({ t, r }); setTimeout(() => j(new Error('no ' + t)), 5000).unref(); }); } };
}
const set = (n, xp, pts) => A.run('UPDATE users SET xp=?, crate=? WHERE key=?', xp, pts, n.toLowerCase());
const wait = ms => new Promise(r => setTimeout(r, ms));
const MATE = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
async function mate(a, b, g) { const [w, k] = g.you === 'w' ? [a, b] : [b, a]; for (let i = 0; i < 4; i++) { (i % 2 ? k : w).send({ t: 'move', id: g.id, ply: i, uci: MATE[i] }); await w.next('move'); await k.next('move'); } return k; }
test.before(async () => { await new Promise(r => server.listen(0, () => { host = '127.0.0.1:' + server.address().port; r(); })); for (const n of ['Alda', 'Brom', 'Cade', 'Dorn']) P[n] = (await post('signup', { name: n, pass: 'correct horse 9' })).cookie; });
test.after(() => { open.forEach(w => w.terminate()); games.forEach(g => Object.values(g.timers).forEach(clearTimeout)); fair.stop(); wss.close(); server.close(); });

test('levels, eight ranks and the widening search', () => {
  assert.deepEqual([0, 99, 100, 299, 300, 999, 1000, 1499, 1500].map(R.level), [1, 1, 2, 2, 3, 4, 5, 5, 6]);
  for (let l = 1; l < 200; l++) { assert.equal(R.level(R.total(l)), l); assert.equal(R.level(R.total(l + 1) - 1), l); }
  assert.equal(R.RANKS.length, 8); assert.equal(R.rank(R.START), 0); R.RANKS.forEach((r, i) => { assert.equal(R.rank(r.at), i); if (i) assert.equal(R.rank(r.at - 1), i - 1); });
  assert.ok(R.gap(0) < R.gap(10000) && R.gap(10000) < R.gap(50000)); assert.equal(R.gap(60000), Infinity);
});
test('points are fair: even games mirror, upsets pay more, swings settle, nobody wins nothing', () => {
  const P = R.points;
  for (const [n, d] of [[0, 20], [10, 20], [40, 8], [500, 8]]) { assert.equal(P(1200, 1200, 1, n, n), d); assert.equal(P(1200, 1200, 0, n, n), -d); assert.equal(P(1200, 1200, 0.5, n, n), 0); }
  for (let gap = -900; gap <= 900; gap += 25) for (const n of [0, 5, 10, 25, 40, 100]) for (const s of [0, 0.5, 1]) assert.equal(P(1500, 1500 + gap, s, n, n) + P(1500 + gap, 1500, 1 - s, n, n), 0, 'equal experience: one side gains what the other loses');
  for (let n = 0; n < 60; n++) { assert.ok(R.swing(n + 1) <= R.swing(n) && R.swing(n) - R.swing(n + 1) < 1, 'no sudden jump'); }
  for (let gap = -400; gap < 400; gap += 50) { assert.ok(P(1500, 1550 + gap, 1, 50, 50) >= P(1500, 1500 + gap, 1, 50, 50)); assert.ok(P(1500, 1550 + gap, 0, 50, 50) >= P(1500, 1500 + gap, 0, 50, 50)); }
  assert.equal(P(2000, 800, 1, 50, 50), 1); assert.equal(P(800, 2000, 0, 50, 50), -1); assert.ok(P(1300, 1500, 0.5, 50, 50) > 0 && P(1500, 1300, 0.5, 50, 50) < 0);
  assert.equal(P(100, 1500, 0, 50, 50), 0); assert.ok(P(1200, 1200, 0, 50, 3) > P(1200, 1200, 0, 50, 50), 'losing to a newcomer costs a settled player less');
});
test('bot wins give XP only for a real checkmate, up to a daily limit', async () => {
  const w = { level: 6, you: 'b', moves: MATE.join(' ') };
  assert.equal((await post('win', w)).status, 401);
  for (const bad of [{ you: 'w' }, { level: 7 }, { level: '6' }, { moves: 'e2e4' }, { moves: 'e2e5' }, { moves: '' }]) assert.equal((await post('win', { ...w, ...bad }, P.Dorn)).status, 400, JSON.stringify(bad));
  const r = await post('win', w, P.Dorn); assert.equal(r.xp.gain, 80); assert.equal(r.me.xp, 80);
  let last; for (let i = 0; i < 8; i++) last = await post('win', w, P.Dorn); assert.equal(last.full, true); assert.equal(last.me.xp, R.BOT_DAY);
});
test('competitive is refused below level 5, by the server', async () => {
  set('Alda', 999, 1000); const a = await client(P.Alda); a.send({ t: 'find', comp: true }); assert.match((await a.next('error')).msg, /level 5/); assert.ok(!queue.get('comp')); a.ws.close();
});
test('matches the closest rank, moves points and XP, and has no rematch', async () => {
  set('Alda', 1000, 1000); set('Brom', 1000, 1090); set('Cade', 1000, 1010);
  const a = await client(P.Alda), b = await client(P.Brom), c = await client(P.Cade);
  await post('block', { name: 'Cade', on: true }, P.Brom);
  // Both others are waiting and can't meet each other. Alda must get the closer one.
  b.send({ t: 'find', comp: true }); await b.next('waiting'); c.send({ t: 'find', comp: true }); await c.next('waiting'); a.send({ t: 'find', comp: true });
  const g = await a.next('game'), gc = await c.next('game'); assert.equal(g.id, gc.id); assert.ok(g.comp); assert.equal(g.time.min, 10);
  b.send({ t: 'cancel' }); await b.next('idle');
  const won = await mate(a, c, g), o = await won.next('over'), s = won === a ? 'w' === g.you ? 'w' : 'b' : gc.you;
  assert.equal(s, 'b'); assert.ok(o.change.b.diff > 0 && o.change.w.diff < 0); assert.equal(o.xp.b.gain, R.WIN.comp); assert.equal(o.xp.w, null);
  const u = A.byName(won === a ? 'Alda' : 'Cade'); assert.equal(u.cwins, 1); assert.equal(u.rating, 1200, 'casual rating is separate'); assert.equal(u.xp, 1000 + R.WIN.comp);
  a.send({ t: 'rematch' }); assert.match((await a.next('error')).msg, /no rematch/);
  for (const x of [a, b, c]) x.ws.close(); await post('block', { name: 'Cade', on: false }, P.Brom);
});
test('far-apart ranks wait first, then meet; an upset is worth more', async () => {
  set('Alda', 1000, 1000); set('Dorn', 1000, 1600); const a = await client(P.Alda), d = await client(P.Dorn);
  a.send({ t: 'find', comp: true }); d.send({ t: 'find', comp: true }); await wait(400); assert.ok(!a.log.some(m => m.t === 'game'), 'not matched straight away');
  const g = await a.next('game'); await d.next('game'); const w = await mate(a, d, g), o = await w.next('over');
  if (w === a) assert.ok(o.change.b.diff > 35); else assert.ok(o.change.b.diff < 5);
  a.ws.close(); d.ws.close();
});
test('one player searching in two tabs gets one game', async () => {
  set('Alda', 1000, 1000); set('Brom', 1000, 1000); const a = await client(P.Alda), a2 = await client(P.Alda), b = await client(P.Brom);
  a.send({ t: 'find', comp: true }); await a.next('waiting'); a2.send({ t: 'find', comp: true }); await a2.next('waiting'); b.send({ t: 'find', comp: true }); await b.next('game');
  await wait(50); assert.equal([a, a2].filter(x => x.log.some(m => m.t === 'game')).length, 1); assert.ok(!queue.get('comp')); for (const x of [a, a2, b]) x.ws.close();
});
test('XP from one opponent stops after five games a day, and early resignations give none', () => {
  const w = A.byName('Alda').id, b = A.byName('Dorn').id, win = (why, n) => A.saveGame({ w, b, names: { w: 'Alda', b: 'Dorn' }, moves: Array(n).fill('e2e4'), times: [], away: {}, winner: 'w', why, tc: '5+0' }).xp.w;
  A.run('DELETE FROM games'); assert.equal(win('resignation', 2), null); for (let i = 0; i < 4; i++) assert.equal(win('resignation', 12).gain, R.WIN.online); assert.equal(win('checkmate', 40), null);
});

test('Journey levels count in order, only when really solved, and stars only go up', async () => {
  const J = require('../public/journey.js'), Gen = require('../public/gen.js'), lv = (l, x) => post('level', { level: l, fen: (J[l - 1] || [])[0], moves: (J[l - 1] || [])[1], stars: 2, ...x }, P.Brom);
  assert.equal(new Set(J.map(p => p[0])).size, 300); J.forEach(([f, m], i) => assert.deepEqual([(m.split(' ').length + 1) / 2, !!Gen.prove(f, R.kind(i + 1))], [R.kind(i + 1), true], 'level ' + (i + 1)));
  set('Brom', 0, 1000); assert.equal((await lv(2)).status, 400, 'no skipping ahead'); assert.equal((await lv(1, { fen: J[1][0], moves: J[1][1] })).status, 400, 'wrong position'); assert.equal((await lv(1, { moves: J[0][1].slice(0, 2) })).status, 400);
  const a = await lv(1); assert.equal(a.xp.gain, 10); assert.deepEqual(a.me.journey, { n: 1, stars: '2' });
  const b = await lv(1, { stars: 3 }); assert.equal(b.xp, null); assert.equal(b.me.journey.stars, '3'); assert.equal((await lv(1, { stars: 1 })).me.journey.stars, '3');
  await lv(2); const [f, m] = J[4]; A.run("UPDATE users SET jlevel=304, jmap=?, jstars=304 WHERE key='brom'", '1'.repeat(304)); // past the ready-made levels
  assert.equal((await lv(305, { fen: 'nonsense', moves: m })).status, 400); assert.equal((await lv(305, { fen: f, moves: m })).me.journey.n, 305);
});
test('the leaderboard lists every player, best first, without anything private', async () => {
  const get = async (by, c) => (await fetch('http://' + host + '/api/leaders?by=' + by, { headers: c ? { Cookie: c } : {} })).json(), d = await get('journey', P.Cade);
  assert.equal(d.total, 4); assert.equal(d.rows.length, 4); assert.equal(d.rows[0].name, 'Brom'); assert.equal(d.rows[0].journey, 305); assert.equal(d.mine.name, 'Cade'); assert.ok(!/pass|recover|"id"/.test(JSON.stringify(d)));
  const x = await get('xp'); assert.equal(x.mine, null); assert.ok(x.rows.every((r, i) => !i || x.rows[i - 1].xp >= r.xp)); assert.equal((await get('; DROP TABLE users')).total, 4);
});
