// Accounts, challenges by username, blocking, moderation and fair play.
process.env.DB_FILE = ':memory:'; process.env.ADMIN_CODE = 'TEST-CODE'; process.env.LEAVE_MS = 400; process.env.FIRST_MS = 3000; process.env.CHECK_MS = 5;
const test = require('node:test'), assert = require('node:assert'), WebSocket = require('ws');
const { server, wss, games, fair } = require('../server.js'), A = require('../accounts.js'), names = require('../names.js'), FP = require('../fairplay.js');
const { Game } = require('../public/core.js'), Ranks = require('../public/ranks.js'), Engine = require('../public/engine.js');
let host; const open = [];
test.before(() => new Promise(r => server.listen(0, () => { host = '127.0.0.1:' + server.address().port; r(); })));
test.after(() => { open.forEach(w => w.terminate()); games.forEach(g => Object.values(g.timers).forEach(clearTimeout)); fair.stop(); wss.close(); server.close(); });
async function api(method, p, body, cookie, extra) {
  const r = await fetch('http://' + host + '/api/' + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...extra }, body: body && JSON.stringify(body) });
  const c = r.headers.get('set-cookie'); return { status: r.status, ...(await r.json()), cookie: c && c.split(';')[0], raw: c };
}
const PASS = 'correct horse 9';
let reset = 0;
async function signup(name) { A.limit.reset && A.limit.reset(); const r = await api('POST', 'signup', { name, pass: PASS }); assert.equal(r.status, 200, r.error); return r; }
async function client(cookie, headers) {
  const ws = new WebSocket('ws://' + host + '/live', { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } }), log = [], wait = []; open.push(ws);
  ws.on('message', d => { const m = JSON.parse(d), i = wait.findIndex(w => w.t === m.t); if (i >= 0) wait.splice(i, 1)[0].r(m); else log.push(m); });
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  return { ws, log, send: o => ws.send(JSON.stringify(o)), next: t => { const i = log.findIndex(m => m.t === t); if (i >= 0) return Promise.resolve(log.splice(i, 1)[0]); return new Promise((r, j) => { wait.push({ t, r }); setTimeout(() => j(new Error('no ' + t)), 4000).unref(); }); } };
}
async function play(a, b, id, ms) { for (let i = 0; i < ms.length; i++) { (i % 2 ? b : a).send({ t: 'move', id, ply: i, uci: ms[i] }); await a.next('move'); await b.next('move'); } }
const T = { min: 5, inc: 0 }; let ann, bob;

test('usernames: format, reserved, rude and innocent look-alikes', () => {
  for (const n of ['ab', '1abc', 'a b c', '<b>x</b>', 'Admin1', 'R00kwrath', 'm0derator', 'F_u_c_k', 'fuuuuck', 'sh1thead', 'xXass_manXx']) assert.ok(names.problem(n), n);
  for (const n of ['Ann', 'Classy', 'Nigerian_King', 'spicyknight', 'GrapeJuice', 'Torpedo9', 'dragon-7', 'Cassandra', 'Essex']) assert.equal(names.problem(n), null, n);
  assert.equal(names.guest('Admin'), 'Guest');
});
test('sign up, sign in, wrong password, recovery', async () => {
  ann = await signup('Ann'); bob = await signup('Bob_7');
  assert.match(ann.raw, /HttpOnly; SameSite=Lax/); assert.equal((await api('GET', 'me', null, ann.cookie)).me.name, 'Ann');
  assert.equal((await api('POST', 'signup', { name: 'ANN', pass: PASS })).status, 400);
  assert.equal((await api('POST', 'signup', { name: 'Zed', pass: 'short' })).status, 400);
  assert.equal((await api('POST', 'login', { name: 'ann', pass: 'nope nope' })).status, 401);
  assert.equal((await api('POST', 'login', { name: 'ann', pass: PASS })).status, 200);
  const r = await api('POST', 'recover', { name: 'Bob_7', code: bob.recovery, pass: 'brand new 123' }); assert.equal(r.status, 200);
  assert.equal((await api('GET', 'me', null, bob.cookie)).me, null, 'old sign-ins end'); bob = r;
  assert.ok(!JSON.stringify(A.all('SELECT * FROM users')).includes(PASS));
});
test('other websites cannot act for a signed-in player', async () => {
  assert.equal((await api('POST', 'logout', {}, ann.cookie, { Origin: 'https://evil.example' })).status, 403);
  await assert.rejects(client(ann.cookie, { Origin: 'https://evil.example' }));
});
test('challenge by username: accept, play, saved to both histories', async () => {
  const a = await client(ann.cookie), b = await client(bob.cookie), x = await client();
  a.send({ t: 'challenge', name: 'nobody9', time: T }); await a.next('error');
  a.send({ t: 'challenge', name: 'Ann', time: T }); await a.next('error');
  x.send({ t: 'challenge', name: 'Ann', time: T }); await x.next('error');
  a.send({ t: 'challenge', name: 'bob_7', time: T, color: 'w' });
  const i = await a.next('invite'), c = await b.next('challenged'); assert.equal(i.to, 'Bob_7'); assert.equal(i.here, true); assert.equal(c.from, 'Ann'); assert.equal(c.you, 'b');
  x.send({ t: 'join', id: c.id }); await x.next('gone');
  b.send({ t: 'join', id: c.id }); const g = await a.next('game'); await b.next('game');
  await play(a, b, g.id, ['f2f3', 'e7e5', 'g2g4', 'd8h4']); const o = await a.next('over'); assert.ok(o.saved); assert.equal(o.change, null);
  assert.equal((await api('GET', 'mine', null, bob.cookie)).games[0].winner, 'b');
  a.ws.close(); b.ws.close(); x.ws.close();
});
test('a challenge waits for a friend who is offline; decline tells the sender', async () => {
  const a = await client(ann.cookie); a.send({ t: 'challenge', name: 'Bob_7', time: T }); assert.equal((await a.next('invite')).here, false);
  const b = await client(bob.cookie), c = await b.next('challenged'); b.send({ t: 'decline', id: c.id }); assert.match((await a.next('expired')).msg, /declined/);
  a.send({ t: 'challenge', name: 'Bob_7', time: T }); await a.next('invite'); await b.next('challenged'); a.send({ t: 'cancel' }); await b.next('uncalled');
  a.ws.close(); b.ws.close();
});
test('matchmaking needs an account, changes ratings, never pairs you with yourself or someone blocked', async () => {
  const x = await client(); x.send({ t: 'find', time: T }); await x.next('error');
  const a = await client(ann.cookie), a2 = await client(ann.cookie), b = await client(bob.cookie);
  a.send({ t: 'find', time: T }); await a.next('waiting'); a2.send({ t: 'find', time: T }); await a2.next('waiting'); a2.ws.close();
  await api('POST', 'block', { name: 'Bob_7', on: true }, ann.cookie); b.send({ t: 'find', time: T }); await b.next('waiting');
  b.send({ t: 'cancel' }); await b.next('idle'); b.send({ t: 'challenge', name: 'Ann', time: T }); assert.match((await b.next('error')).msg, /isn't taking/);
  await api('POST', 'block', { name: 'Bob_7', on: false }, ann.cookie); b.send({ t: 'find', time: T });
  const ga = await a.next('game'); await b.next('game'); assert.ok(ga.rated);
  const [w, k] = ga.you === 'w' ? [a, b] : [b, a]; await play(w, k, ga.id, ['e2e4', 'e7e5']); k.send({ t: 'resign' });
  const o = await a.next('over'); assert.equal(o.change.w.now, 1220); assert.equal(o.change.b.now, 1180);
  a.ws.close(); b.ws.close(); x.ws.close();
});
test('admin: claim once, reports, rename, mute, suspend mid-game', async () => {
  assert.equal((await api('GET', 'admin', null, ann.cookie)).status, 403);
  assert.equal((await api('POST', 'claim', { code: 'wrong' }, ann.cookie)).status, 403);
  assert.equal((await api('POST', 'claim', { code: 'testcode' }, ann.cookie)).status, 200);
  assert.equal((await api('POST', 'claim', { code: 'TEST-CODE' }, bob.cookie)).status, 403);
  assert.equal((await api('POST', 'report', { name: 'Ann', reason: 'cheating', note: '<script>' }, bob.cookie)).status, 200);
  const cy = await signup('Cyrus'); await api('POST', 'report', { name: 'Cyrus', reason: 'name' }, bob.cookie);
  const d = await api('GET', 'admin', null, ann.cookie); assert.equal(d.reports.length, 2); assert.ok(!JSON.stringify(d).includes('pass'));
  assert.equal((await api('POST', 'admin', { act: 'ban', name: 'Cyrus' }, bob.cookie)).status, 403);
  await api('POST', 'admin', { act: 'mute', name: 'Bob_7', days: 1 }, ann.cookie);
  const b = await client(bob.cookie); b.send({ t: 'challenge', name: 'Cyrus', time: T }); await b.next('error'); await api('POST', 'admin', { act: 'unmute', name: 'Bob_7' }, ann.cookie);
  const c = await client(cy.cookie); b.send({ t: 'challenge', name: 'Cyrus', time: T, color: 'w' }); c.send({ t: 'join', id: (await c.next('challenged')).id }); const g = await b.next('game'); await c.next('game'); await play(b, c, g.id, ['e2e4', 'e7e5']);
  assert.equal((await api('POST', 'admin', { act: 'ban', name: 'Cyrus', days: 3, note: 'test' }, ann.cookie)).status, 200);
  assert.equal((await b.next('over')).result.winner, 'w'); await c.next('kicked');
  assert.equal((await api('GET', 'me', null, cy.cookie)).me, null); assert.match((await api('POST', 'login', { name: 'Cyrus', pass: PASS })).error, /suspended/);
  await api('POST', 'admin', { act: 'unban', name: 'Cyrus' }, ann.cookie); assert.equal((await api('POST', 'login', { name: 'Cyrus', pass: PASS })).status, 200);
  const n = (await api('POST', 'admin', { act: 'rename', name: 'Cyrus' }, ann.cookie)).name; assert.match(n, /^Player\d{6}$/);
  assert.ok((await api('GET', 'admin/logs?kind=admin', null, ann.cookie)).rows.length >= 5); b.ws.close();
});
test('admin panel: only for admins; players, games, logs, health and actions', async () => {
  for (const p of ['admin', 'admin/players', 'admin/player?name=Ann', 'admin/games', 'admin/logs']) { assert.equal((await api('GET', p, null, bob.cookie)).status, 403, p); assert.equal((await api('GET', p)).status, 401, p); }
  const pg = await fetch('http://' + host + '/admin'); assert.equal(pg.status, 200); assert.equal(pg.headers.get('x-frame-options'), 'DENY'); for (const p of ['/admin/admin.js', '/admin/..%2faccounts.js', '/admin/../accounts.js', '/accounts.js']) assert.equal((await fetch('http://' + host + p)).status, p === '/admin/admin.js' ? 200 : 404, p);
  await api('POST', 'login', { name: 'Bob_7', pass: 'my secret typo' }); console.error(new Error('test fault postgres://me:hunter2@db/x'));
  const logs = await api('GET', 'admin/logs', null, ann.cookie), s = JSON.stringify(logs); assert.ok(logs.rows.some(l => l.name === 'Bob_7' && /wrong password/.test(l.text))); assert.ok(logs.rows.some(l => l.kind === 'error' && /test fault/.test(l.text))); assert.ok(!/hunter2|secret typo/.test(s));
  assert.ok((await api('GET', 'admin/logs?kind=error', null, ann.cookie)).rows.every(l => l.kind === 'error'));
  const find = async q => (await api('GET', 'admin/players?q=' + encodeURIComponent(q), null, ann.cookie)).rows.map(u => u.name); assert.deepEqual(await find('ob_'), ['Bob_7']); assert.deepEqual(await find('%'), []);
  const one = await api('GET', 'admin/player?name=bob_7', null, ann.cookie); assert.ok(one.user.games.length); assert.ok(one.user.games[0].times); assert.ok(!/"pass"|recover"|"hash"/.test(JSON.stringify(one))); assert.equal((await api('GET', 'admin/player?name=nobody9', null, ann.cookie)).status, 404);
  const zoe = await signup('Zoe'), a = await client(bob.cookie), z = await client(zoe.cookie); a.send({ t: 'challenge', name: 'Zoe', time: T, color: 'w' }); z.send({ t: 'join', id: (await z.next('challenged')).id }); const g = await a.next('game'); await z.next('game');
  const h = (await api('GET', 'admin', null, ann.cookie)).health; assert.equal(h.games[0].id, g.id); assert.ok(h.errors >= 1); assert.ok(h.online >= 2);
  assert.equal((await api('POST', 'admin', { act: 'endGame', id: g.id }, ann.cookie)).status, 200); assert.equal((await z.next('over')).result.winner, null); assert.equal((await api('POST', 'admin', { act: 'endGame', id: g.id }, ann.cookie)).status, 400);
  A.run("UPDATE users SET xp=900, jlevel=2, jmap='33', jstars=6 WHERE key='zoe'"); await api('POST', 'admin', { act: 'reset', name: 'Zoe' }, ann.cookie); const r = (await api('GET', 'me', null, zoe.cookie)).me; assert.equal(r.xp, 0); assert.deepEqual(r.journey, { n: 0, stars: '' });
  await api('POST', 'admin', { act: 'signout', name: 'Zoe' }, ann.cookie); await z.next('kicked'); assert.equal((await api('GET', 'me', null, zoe.cookie)).me, null); a.ws.close();
});
test('an admin can set their own level for testing, and only their own', async () => {
  const set = (level, cookie, more) => api('POST', 'admin', { act: 'level', level, ...more }, cookie), lv = n => Ranks.level(A.byName(n).xp), bobs = A.byName('Bob_7').xp;
  assert.equal((await set(9, bob.cookie)).status, 403); assert.equal((await set(9)).status, 401); assert.equal(A.byName('Bob_7').xp, bobs);
  for (const n of [1, 5, 50, 4]) { assert.equal((await set(n, ann.cookie)).me.xp, Ranks.total(n)); assert.equal(lv('Ann'), n); }
  const c = await client(ann.cookie); c.send({ t: 'find', comp: true }); assert.match((await c.next('error')).msg, /level 5/);
  await set(5, ann.cookie); c.send({ t: 'find', comp: true }); assert.equal((await c.next('waiting')).comp, true, 'opens without signing in again'); c.ws.close();
  for (const n of [0, 51, -3, 2.5, '7', null, undefined, 1e9]) assert.equal((await set(n, ann.cookie)).status, 400, String(n)); assert.equal(lv('Ann'), 5);
  await set(8, ann.cookie, { name: 'Bob_7' }); assert.equal(lv('Ann'), 8); assert.equal(A.byName('Bob_7').xp, bobs, 'a name in the request is ignored');
  A.run('UPDATE users SET xp=xp+30 WHERE key=?', 'ann'); assert.equal((await set(8, ann.cookie)).me.xp, Ranks.total(8) + 30, 'picking the level you have keeps your XP');
  await set(1, ann.cookie); assert.ok((await api('GET', 'admin/logs?kind=admin', null, ann.cookie)).rows.some(l => l.text === `Ann set their own level to 1 (it was 8, with ${Ranks.total(8) + 30} XP)`));
});
test('sign-in attempts are limited', async () => { let s; for (let i = 0; i < 25; i++) s = (await api('POST', 'login', { name: 'Ann', pass: 'guess' + i })).status; assert.equal(s, 429); });
test('delete account', async () => {
  assert.equal((await api('POST', 'delete', { pass: 'nope' }, bob.cookie)).status, 401);
  assert.equal((await api('POST', 'delete', { pass: 'brand new 123' }, bob.cookie)).status, 200); assert.equal(A.byName('Bob_7'), undefined);
});

test('three suspicious games raise one flag; a cleared flag needs new evidence', () => {
  const u = A.byName('Ann'), add = (g, p) => A.run('INSERT INTO checks(game,uid,n,best,loss,steady,away,points,at) VALUES(?,?,20,.8,5,.2,0,?,?)', g, u.id, p, Date.now());
  add(901, 3); add(902, 4); FP.consider(A, u.id); const n = () => A.get('SELECT COUNT(*) n FROM flags WHERE uid=?', u.id).n; assert.equal(n(), 0);
  add(903, 3); FP.consider(A, u.id); FP.consider(A, u.id); assert.equal(n(), 1);
  A.run('UPDATE flags SET open=0 WHERE uid=?', u.id); FP.consider(A, u.id); assert.equal(n(), 1);
  assert.equal(FP.habit(3, 10), false, 'a strong player with a few odd games'); assert.equal(FP.habit(5, 10), true);
});
