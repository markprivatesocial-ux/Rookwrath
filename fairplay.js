/* Fair-play checks. After each game between people, a background thread replays it with the chess engine and
   measures how closely each player followed the engine and how evenly they timed their moves.
   One odd game proves nothing, so this never bans anyone. It flags accounts with a pattern for an admin to judge. */
const path = require('path'), { Worker, isMainThread, parentPort } = require('worker_threads');
const SKIP = 12, LIMIT = 400, MIN_MOVES = 12, SUSPECT = 3, DEPTH = 5;
// The engine's view of one position. On a slow or busy server the search can be shallow, and a shallow engine agrees with
// ordinary players far too often. So every position is searched to the same least depth, or left out.
function look(Engine, g, ms) {
  const n = g.moves().length; if (!n) return { s: g.check() ? -Engine.MATE : 0, n: 0 };
  const r = Engine.think(g, { ms, min: DEPTH, full: true });
  return r.depth >= DEPTH || Math.abs(r.score) > Engine.MATE - 100 ? { s: r.score, best: r.uci, n } : undefined;
}

if (!isMainThread && parentPort) {
  const { Game } = require('./public/core.js'), Engine = require('./public/engine.js');
  parentPort.on('message', ({ id, moves, ms }) => {
    const g = new Game(), out = [];
    for (let i = 0; i <= moves.length; i++) {
      if (i >= SKIP) out[i] = look(Engine, g, ms);
      if (i < moves.length) g.move(moves[i]);
    }
    parentPort.postMessage({ id, out });
  });
}

// Scores one player's moves. evals[i] is the engine's view of the position before move i, for the side to move.
function judge(evals, moves, times, away, c) {
  let n = 0, best = 0, loss = 0, left = 0; const t = [];
  for (let i = Math.max(SKIP, c === 'w' ? 0 : 1); i < moves.length; i++) {
    if ((i % 2 ? 'b' : 'w') !== c) continue;
    const a = evals[i], z = evals[i + 1];
    if (!a || !z || a.n < 2 || Math.abs(a.s) > LIMIT) continue; // forced moves and decided positions say nothing
    n++; if (a.best === moves[i]) best++;
    loss += a.best === moves[i] ? 0 : Math.min(300, Math.max(0, a.s + z.s));
    if (times[i] > 0) t.push(times[i]);
    if (away.includes(i)) left++;
  }
  if (n < MIN_MOVES) return { n, points: 0, best: 0, loss: 0, steady: 0, away: 0 };
  const mean = t.reduce((s, v) => s + v, 0) / (t.length || 1), dev = Math.sqrt(t.reduce((s, v) => s + (v - mean) ** 2, 0) / (t.length || 1));
  const r = { n, best: best / n, loss: loss / n, steady: mean ? dev / mean : 1, away: left / n };
  let p = 0;
  if (r.loss <= 9 && r.best >= 0.7) p += 3; else if (r.loss <= 16 && r.best >= 0.58) p += 2;
  if (p) { // timing and tab switching only count alongside engine-like moves
    if (t.length >= MIN_MOVES && mean >= 1500 && r.steady < 0.4) p++;
    if (left >= 5 && r.away >= 0.4) p++;
  }
  r.points = p; return r;
}

function start(A, ms) {
  let worker = null, busy = null; const queue = [];
  const next = () => {
    if (busy || !queue.length) return;
    const g = A.get('SELECT * FROM games WHERE id=? AND checked=0', queue.shift()); if (!g) return next();
    busy = g;
    if (!worker) {
      worker = new Worker(path.join(__dirname, 'fairplay.js')); worker.unref();
      worker.on('message', m => { const b = busy; busy = null; try { if (b && b.id === m.id) finish(b, m.out); } catch (e) { console.error(e); } next(); });
      worker.on('error', e => { console.error(e); if (busy) A.run('UPDATE games SET checked=2 WHERE id=?', busy.id); worker = null; busy = null; next(); });
    }
    worker.postMessage({ id: g.id, moves: g.moves.split(' '), ms });
  };
  function finish(g, evals) {
    const moves = g.moves.split(' '), times = JSON.parse(g.times), away = JSON.parse(g.away);
    for (const c of 'wb') {
      const u = g[c] && A.byId(g[c]); if (!u) continue;
      const r = judge(evals, moves, times, away[c] || [], c);
      if (r.n >= MIN_MOVES) A.run('INSERT OR REPLACE INTO checks(game,uid,n,best,loss,steady,away,points,at) VALUES(?,?,?,?,?,?,?,?,?)', g.id, u.id, r.n, r.best, r.loss, r.steady, r.away, r.points, Date.now());
      consider(A, u.id);
    }
    A.run('UPDATE games SET checked=1 WHERE id=?', g.id);
  }
  const add = id => { if (queue.length < 500) queue.push(id); next(); };
  // Pick up games that were waiting for a check when the server last stopped.
  const resume = () => { for (const g of A.all('SELECT id FROM games WHERE checked=0 ORDER BY id DESC LIMIT 200')) queue.push(g.id); next(); };
  return { add, resume, stop: () => worker && worker.terminate() };
}
// Flags an account when a pattern shows: three or more engine-like games that are at least half of the latest ten, or one plus
// cheating reports from two people. Strong honest players have the odd game that looks like an engine, so a few alone mean nothing.
const habit = (odd, n) => odd >= 3 && odd >= n / 2;
function consider(A, uid) {
  const last = A.get("SELECT MAX(at) t FROM flags WHERE uid=? AND open=0", uid).t || 0; // only look at what is new since the last decision
  if (A.get('SELECT 1 x FROM flags WHERE uid=? AND open=1', uid)) return;
  const L = A.all('SELECT * FROM checks WHERE uid=? AND at>? ORDER BY at DESC LIMIT 10', uid, last), odd = L.filter(c => c.points >= SUSPECT);
  const by = A.get("SELECT COUNT(DISTINCT by) n FROM reports WHERE about=? AND reason='cheating' AND at>?", uid, last).n;
  if (!habit(odd.length, L.length) && !(odd.length && by >= 2)) return;
  const avg = k => odd.reduce((s, c) => s + c[k], 0) / odd.length;
  A.run('INSERT INTO flags(uid,why,at) VALUES(?,?,?)', uid, `${odd.length} of the last ${L.length} games looked engine-like: ${Math.round(avg('best') * 100)}% of moves were the engine's first choice, giving away ${(avg('loss') / 100).toFixed(2)} pawns a move.${by ? ` ${by} ${by === 1 ? 'player has' : 'players have'} reported cheating.` : ''}`, Date.now());
}
module.exports = { habit, look, start, judge, consider, SKIP, MIN_MOVES, SUSPECT };
