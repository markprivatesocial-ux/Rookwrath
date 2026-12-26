process.env.DB_FILE = ':memory:'; process.env.LEAVE_MS = 400; process.env.FIRST_MS = 1500;
const test = require('node:test'), assert = require('node:assert'), WebSocket = require('ws');
const { server, wss, games, fair } = require('../server.js');
let url; const open = [];
test.before(() => new Promise(r => server.listen(0, () => { url = 'ws://127.0.0.1:' + server.address().port + '/live'; r(); })));
test.after(() => { open.forEach(w => w.terminate()); games.forEach(g => Object.values(g.timers).forEach(clearTimeout)); fair.stop(); wss.close(); server.close(); });
async function client(name, cookie) {
  const ws = new WebSocket(url, cookie ? { headers: { Cookie: cookie } } : {}), log = [], wait = []; open.push(ws);
  ws.on('message', d => { const m = JSON.parse(d); const i = wait.findIndex(w => w.t === m.t); if (i >= 0) wait.splice(i, 1)[0].r(m); else log.push(m); });
  await new Promise(r => ws.on('open', r));
  const c = { ws, log, send: o => ws.send(JSON.stringify(o)), next: t => { const i = log.findIndex(m => m.t === t); if (i >= 0) return Promise.resolve(log.splice(i, 1)[0]); return new Promise((r, j) => { wait.push({ t, r }); setTimeout(() => j(new Error('no ' + t)), 4000).unref(); }); } };
  c.send({ t: 'name', name }); return c;
}
async function member(name) { const r = await fetch(url.replace('ws', 'http').replace('/live', '/api/signup'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, pass: 'correct horse 9' }) }); assert.equal(r.status, 200); return client(name, r.headers.get('set-cookie').split(';')[0]); }
async function pair(time = { min: 3, inc: 2 }) {
  const a = await client('Ana'), b = await client('Ben');
  a.send({ t: 'invite', time, color: 'w' }); const i = await a.next('invite');
  b.send({ t: 'join', id: i.id });
  return { a, b, ga: await a.next('game'), gb: await b.next('game') };
}
async function play(a, b, g, ms) { for (let i = 0; i < ms.length; i++) { (i % 2 ? b : a).send({ t: 'move', id: g.id, ply: i, uci: ms[i] }); await a.next('move'); await b.next('move'); } }

test('friend link, full game to checkmate, rematch swaps colours', async () => {
  const { a, b, ga, gb } = await pair();
  assert.equal(ga.you, 'w'); assert.equal(gb.you, 'b'); assert.equal(gb.names.w, 'Ana (guest)');
  await play(a, b, ga, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  assert.deepEqual((await a.next('over')).result, { winner: 'b', why: 'checkmate', off: false });
  a.send({ t: 'rematch' }); await b.next('rematch'); b.send({ t: 'rematch' });
  assert.equal((await a.next('game')).you, 'b'); assert.equal((await b.next('game')).you, 'w');
});
test('quick match pairs the same time control only', async () => {
  const a = await member('Alma'), b = await member('Bert'), c = await member('Cleo');
  for (const min of [3, 5, 10, 30, 60, 120]) { a.send({ t: 'find', time: { min, inc: 0 } }); assert.equal((await a.next('waiting')).time.min, min); }
  a.send({ t: 'find', time: { min: 5, inc: 0 } }); await a.next('waiting');
  c.send({ t: 'find', time: { min: 10, inc: 0 } }); await c.next('waiting');
  b.send({ t: 'find', time: { min: 5, inc: 0 } });
  assert.equal((await a.next('game')).id, (await b.next('game')).id); assert.equal(c.log.length, 1);
});
test('illegal and out-of-turn moves are refused', async () => {
  const { a, b, ga } = await pair();
  b.send({ t: 'move', id: ga.id, ply: 0, uci: 'e7e5' }); assert.deepEqual((await b.next('game')).moves, []);
  a.send({ t: 'move', id: ga.id, ply: 0, uci: 'e2e5' }); assert.deepEqual((await a.next('game')).moves, []);
});
test('reconnect keeps the seat; strangers cannot take it', async () => {
  const { a, b, ga } = await pair(); await play(a, b, ga, ['e2e4', 'e7e5']);
  a.ws.terminate(); await b.next('left');
  const x = await client('X'); x.send({ t: 'join', id: ga.id, token: 'WRONG' }); await x.next('gone');
  const a2 = await client('Ana'); a2.send({ t: 'join', id: ga.id, token: ga.token });
  assert.deepEqual((await a2.next('game')).moves, ['e2e4', 'e7e5']); await b.next('back');
});
test('leaving loses the game', async () => {
  const { a, b, ga } = await pair(); await play(a, b, ga, ['e2e4', 'e7e5']);
  a.ws.terminate(); assert.deepEqual((await b.next('over')).result, { winner: 'b', why: 'opponent left', off: false });
});
test('clock runs out', async () => {
  const { a, b, ga } = await pair(); await play(a, b, ga, ['e2e4', 'e7e5']);
  games.get(ga.id).left.w = 150; a.send({ t: 'move', id: ga.id, ply: 2, uci: 'g1f3' }); await b.next('move');
  games.get(ga.id).left.b = 100; games.get(ga.id).left.w = 9e4;
  b.send({ t: 'draw' }); // no effect on clocks
  const g = games.get(ga.id); g.since = Date.now() - 200;
  b.send({ t: 'move', id: ga.id, ply: 3, uci: 'b8c6' });       // too late: refused
  assert.equal(g.chess.log.length, 3);
});
test('no first move cancels the game; draw by agreement; resign', async () => {
  const p = await pair(); assert.equal((await p.a.next('over')).result.off, true);
  const q = await pair(); await play(q.a, q.b, q.ga, ['e2e4', 'e7e5']);
  q.a.send({ t: 'draw' }); await q.b.next('draw'); q.b.send({ t: 'draw' }); assert.equal((await q.a.next('over')).result.why, 'agreement');
  const r = await pair(); await play(r.a, r.b, r.ga, ['e2e4', 'e7e5']); r.a.send({ t: 'resign' }); assert.equal((await r.b.next('over')).result.winner, 'b');
});
test('junk messages do not crash it', async () => {
  const a = await client('<img src=x>'); for (const m of ['x', '[]', 'null', '{"t":"constructor"}', '{"t":"move"}', '{"t":"join","id":{}}', '{"t":"find","time":"z"}']) a.ws.send(m);
  await a.next('gone'); await a.next('error');
});
test('files outside the site are not served', async () => {
  const h = url.replace('ws', 'http').replace('/live', '');
  for (const p of ['/..%2fserver.js', '/%2e%2e/package.json', '/server.js']) assert.equal((await fetch(h + p)).status, 404);
  assert.equal((await fetch(h + '/core.js')).status, 200); assert.equal((await fetch(h + '/api/status')).status, 200);
});
