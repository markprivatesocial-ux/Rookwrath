/* Rookwrath server: serves the site and runs live games. Every move and clock is checked here, never trusted from the browser. */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game } = require('./public/core.js');
const A = require('./accounts.js'), names = require('./names.js'), Ranks = require('./public/ranks.js'), fair = require('./fairplay.js').start(A, +process.env.CHECK_MS || 120);

const PUB = path.join(__dirname, 'public'), PANEL = path.join(__dirname, 'admin');
// Errors go to the host's log as usual, and to the admin panel.
const toHost = console.error; console.error = (...a) => { toHost(...a); try { A.note('error', A.fmtErr(a)); } catch { /* never let logging break the site */ } };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const CSP = "default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";
const LEAVE_MS = +process.env.LEAVE_MS || 60000;      // how long a disconnected player has to come back
const FIRST_MS = +process.env.FIRST_MS || 60000;      // how long each side has to make its first move
const KEEP_MS = 10 * 60000;                           // how long a finished game stays open for a rematch
const INVITE_MS = 60 * 60000;
const STEP_MS = +process.env.STEP_MS || 10000;        // how often a competitive search widens
const COMP_TIME = { min: 10, inc: 0 };
const MAX_GAMES = 5000, MAX_SOCKETS = 10000;

const games = new Map(), queue = new Map(), socks = new Set();
const id = n => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < n; i++) s += a[crypto.randomInt(a.length)]; return s; };
const cleanName = s => { const n = names.guest(s); return n === 'Guest' ? n : n + ' (guest)'; };
const cleanTime = t => {
  const m = Math.round(+(t && t.min)), i = Math.round(+(t && t.inc));
  return { min: m >= 1 && m <= 120 ? m : 5, inc: i >= 0 && i <= 60 ? i : 0 };
};

const server = http.createServer((req, res) => {
  const head = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': CSP };
  if (process.env.TRUST_PROXY && req.headers['x-forwarded-proto'] === 'http') { res.writeHead(308, { Location: 'https://' + req.headers.host + req.url }); return res.end(); }
  if (/^\/api\/(?!status$)/.test(req.url.split('?')[0])) { let u; try { u = new URL(req.url, 'http://x'); } catch { res.writeHead(400, head); return res.end(); } return A.handle(req, res, u, head); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, head); return res.end(); }
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400, head); return res.end(); }
  if (p === '/api/status') {
    res.writeHead(200, { ...head, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(status()));
  }
  if (p === '/') p = '/index.html';
  if (p === '/admin' || p === '/admin/') { p = '/admin/index.html'; }
  const panel = p.startsWith('/admin/'), dir = panel ? PANEL : PUB, file = path.join(dir, panel ? p.slice(6) : p); if (panel) head['X-Frame-Options'] = 'DENY';
  if (!file.startsWith(dir + path.sep) || p.includes('\0')) { res.writeHead(404, head); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { ...head, 'Content-Type': 'text/plain' }); return res.end('Page not found'); }
    res.writeHead(200, { ...head, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p.startsWith('/voices/') ? 'public, max-age=2592000' : 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

const status = () => ({ ok: true, online: socks.size, playing: [...games.values()].filter(g => g.live && !g.result).length });
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const tell = (uid, o) => { for (const ws of socks) if (ws.user && ws.user.id === uid) send(ws, o); };
const isOn = uid => { for (const ws of socks) if (ws.user && ws.user.id === uid) return true; return false; };
const fail = (ws, msg) => send(ws, { t: 'error', msg });
const both = (g, o) => { for (const c of 'wb') send(g.p[c] && g.p[c].ws, o); };

function newGame(time, invite) {
  if (games.size >= MAX_GAMES) return null;
  let k; do k = id(6); while (games.has(k));
  const g = { id: k, time, invite, p: { w: null, b: null }, chess: new Game(), live: false, result: null, draw: null, times: [], away: { w: [], b: [] }, rematch: null, timers: {}, born: Date.now() };
  games.set(k, g);
  if (invite) g.timers.invite = setTimeout(() => { if (!g.live) { both(g, { t: 'expired' }); drop(g); } }, INVITE_MS);
  return g;
}
function drop(g) { if (g.to && !g.live) tell(g.to, { t: 'uncalled', id: g.id }); for (const t of Object.values(g.timers)) clearTimeout(t); games.delete(g.id); }

function seat(g, c, ws) {
  if (ws.game && ws.game !== g) detach(ws);
  g.p[c] = { ws, name: ws.name, token: id(24), uid: ws.user ? ws.user.id : null, rating: ws.user ? (g.comp ? A.byId(ws.user.id).crate : ws.user.rating) : null };
  ws.game = g; ws.color = c;
}
function clocks(g) {
  const c = { ...g.left };
  if (g.live && !g.result && g.chess.log.length >= 2) c[g.chess.turn()] = Math.max(0, c[g.chess.turn()] - (Date.now() - g.since));
  return c;
}
const view = (g, c) => ({
  t: 'game', id: g.id, you: c, token: g.p[c].token, time: g.time, moves: g.chess.log.map(d => d.uci), clocks: clocks(g), running: g.chess.log.length >= 2 && !g.result,
  names: { w: g.p.w ? g.p.w.name : '', b: g.p.b ? g.p.b.name : '' }, rated: !!g.rated, comp: !!g.comp, saved: g.saved, ratings: { w: g.p.w && g.p.w.rating, b: g.p.b && g.p.b.rating }, result: g.result, draw: g.draw, here: { w: !!(g.p.w && g.p.w.ws), b: !!(g.p.b && g.p.b.ws) }, firstMs: FIRST_MS,
});
function start(g) {
  clearTimeout(g.timers.invite);
  g.live = true; g.left = { w: g.time.min * 60000, b: g.time.min * 60000 }; g.since = Date.now();
  for (const c of 'wb') send(g.p[c].ws, view(g, c));
  arm(g);
}
// One timer per game: the first-move limit, then the clock of whoever is to move.
function arm(g) {
  clearTimeout(g.timers.flag);
  if (g.result) return;
  const c = g.chess.turn();
  if (g.chess.log.length < 2) { g.timers.flag = setTimeout(() => finish(g, null, 'cancelled, no first move', true), FIRST_MS); return; }
  g.timers.flag = setTimeout(() => {
    const o = c === 'w' ? 'b' : 'w';
    g.left[c] = 0;
    if (g.chess.canWin(o === 'w' ? 1 : -1)) finish(g, o, 'time ran out'); else finish(g, null, 'time ran out, but no mate was possible');
  }, Math.max(0, clocks(g)[c]) + 30);
}
function finish(g, winner, why, off) {
  if (g.result) return;
  const c = clocks(g); g.left = c;
  g.result = { winner, why, off: !!off }; g.draw = null;
  for (const t of Object.values(g.timers)) clearTimeout(t);
  g.timers = { keep: setTimeout(() => drop(g), KEEP_MS).unref() };
  let change = null, xp = null;
  if (!off && (g.p.w.uid || g.p.b.uid)) try {
    const s = A.saveGame({ w: g.p.w.uid, b: g.p.b.uid, names: { w: g.p.w.name, b: g.p.b.name }, moves: g.chess.log.map(d => d.uci), times: g.times, away: g.away, winner, why, rated: g.rated, comp: g.comp, tc: g.time.min + '+' + g.time.inc });
    g.saved = s.id; change = s.change; xp = s.xp;
    if (change) for (const c of 'wb') { g.p[c].rating = change[c].now; if (!g.comp) for (const ws of socks) if (ws.user && ws.user.id === g.p[c].uid) ws.user.rating = change[c].now; }
    fair.add(s.id);
  } catch (e) { console.error(e); }
  both(g, { t: 'over', id: g.id, result: g.result, clocks: c, saved: g.saved, change, xp });
}
function detach(ws) {
  for (const [k, L] of queue) { const i = L.indexOf(ws); if (i >= 0) L.splice(i, 1); if (!L.length) queue.delete(k); }
  const g = ws.game, c = ws.color;
  ws.game = null; ws.color = null;
  if (!g || !g.p[c] || g.p[c].ws !== ws) return;
  g.p[c].ws = null;
  const o = c === 'w' ? 'b' : 'w';
  if (!g.live) { if (!g.invite) drop(g); return; }     // an unused invite stays open so a refresh doesn't lose it
  send(g.p[o].ws, { t: 'left', id: g.id, ms: LEAVE_MS });
  if (g.result) { if (!g.p[o].ws) drop(g); return; }
  g.timers['gone' + c] = setTimeout(() => {
    if (g.p[c].ws || g.result) return;
    if (g.chess.log.length < 2 || !g.p[o].ws) finish(g, null, 'cancelled, player left', true); else finish(g, o, 'opponent left');
  }, LEAVE_MS);
}

// Competitive: always pairs the two closest players first. The allowed gap in points grows the longer someone has waited.
function matchComp() {
  for (const now = Date.now(); ;) {
    const L = (queue.get('comp') || []).filter(w => w.readyState === 1).sort((x, y) => x.comp.pts - y.comp.pts); let best = null, near = Infinity;
    for (let i = 0; i < L.length; i++) for (let k = i + 1; k < L.length; k++) {
      const a = L[i], b = L[k], diff = b.comp.pts - a.comp.pts; if (diff >= near) break; // sorted, so the rest are further away
      if (a.user.id !== b.user.id && diff <= Ranks.gap(now - Math.min(a.comp.at, b.comp.at), STEP_MS) && !A.blocked(a.user.id, b.user.id)) { best = [a, b]; near = diff; break; }
    }
    if (!best) return;
    const [a, b] = best, g = newGame(COMP_TIME); if (!g) return;
    for (const w of L) if (w !== a && w !== b && (w.user.id === a.user.id || w.user.id === b.user.id)) { detach(w); send(w, { t: 'idle' }); } // the same player searching in another tab
    detach(a); detach(b); g.rated = g.comp = true;
    const flip = crypto.randomInt(2) === 1; seat(g, 'w', flip ? a : b); seat(g, 'b', flip ? b : a); start(g);
  }
}
setInterval(matchComp, Math.min(2000, STEP_MS)).unref();

const on = {
  name(ws, m) { if (!ws.user) ws.name = cleanName(m.name); },
  status(ws) { send(ws, { t: 'status', ...status() }); },
  find(ws, m) {
    if (!ws.user) return fail(ws, 'Sign in to be matched with other players. Friend links work without an account.');
    if (ws.game && ws.game.live && !ws.game.result) return send(ws, { t: 'error', msg: 'Finish your current game first.' });
    if (m.comp) {
      const u = A.byId(ws.user.id); if (Ranks.level(u.xp) < Ranks.UNLOCK) return fail(ws, `Competitive unlocks at level ${Ranks.UNLOCK}. You're level ${Ranks.level(u.xp)}.`);
      detach(ws); ws.comp = { at: Date.now(), pts: u.crate };
      const L = queue.get('comp') || []; L.push(ws); queue.set('comp', L); send(ws, { t: 'waiting', time: COMP_TIME, comp: true }); return matchComp();
    }
    detach(ws);
    const time = cleanTime(m.time), k = time.min + '+' + time.inc, L = queue.get(k) || [], w = L.find(x => x !== ws && x.readyState === 1 && x.user.id !== ws.user.id && !A.blocked(x.user.id, ws.user.id));
    if (w) {
      detach(w);
      const g = newGame(time); if (!g) return send(ws, { t: 'error', msg: 'The server is full right now. Try again soon.' });
      g.rated = true;
      const flip = crypto.randomInt(2) === 1;
      seat(g, flip ? 'w' : 'b', w); seat(g, flip ? 'b' : 'w', ws); start(g);
    } else { L.push(ws); queue.set(k, L); send(ws, { t: 'waiting', time }); }
  },
  cancel(ws) { const g = ws.game; if (g && g.live) return; if (g && g.invite) { drop(g); ws.game = null; } detach(ws); send(ws, { t: 'idle' }); },
  invite(ws, m) {
    if (ws.game && ws.game.live && !ws.game.result) return send(ws, { t: 'error', msg: 'Finish your current game first.' });
    if (ws.game && !ws.game.live) drop(ws.game);
    detach(ws);
    const g = newGame(cleanTime(m.time), true); if (!g) return send(ws, { t: 'error', msg: 'The server is full right now. Try again soon.' });
    seat(g, m.color === 'w' || m.color === 'b' ? m.color : crypto.randomInt(2) ? 'w' : 'b', ws);
    send(ws, { t: 'invite', id: g.id, token: g.p[ws.color].token, time: g.time });
  },
  // Invite one player by username. They see it on every page, now or when they next open the site within the hour.
  challenge(ws, m) {
    if (!ws.user) return fail(ws, 'Sign in to challenge someone by username.');
    if (ws.game && ws.game.live && !ws.game.result) return fail(ws, 'Finish your current game first.');
    const me = A.byId(ws.user.id), u = A.byName(m.name);
    if (!u || A.banned(u)) return fail(ws, 'No player has that username. Check the spelling with your friend.');
    if (u.id === me.id) return fail(ws, 'That\'s you. Type your friend\'s username.');
    if (A.muted(me)) return fail(ws, 'You can\'t send challenges at the moment.');
    if (A.blocked(me.id, u.id)) return fail(ws, u.name + ' isn\'t taking challenges right now.');
    if (!A.limit('ch:' + me.id, 20, 600e3)) return fail(ws, 'That\'s a lot of challenges. Wait a few minutes.');
    if (ws.game && !ws.game.live) drop(ws.game);
    detach(ws);
    const g = newGame(cleanTime(m.time), true); if (!g) return fail(ws, 'The server is full right now. Try again soon.');
    g.to = u.id; g.from = me.id;
    seat(g, m.color === 'w' || m.color === 'b' ? m.color : crypto.randomInt(2) ? 'w' : 'b', ws);
    g.toName = u.name;
    send(ws, { t: 'invite', id: g.id, token: g.p[ws.color].token, time: g.time, to: u.name, here: isOn(u.id) });
    tell(u.id, called(g));
  },
  decline(ws, m) {
    const g = games.get(String(m.id || '')); if (!g || g.live || !ws.user || g.to !== ws.user.id) return;
    const c = g.p.w ? 'w' : 'b', o = g.p[c].ws;
    if (o) { send(o, { t: 'expired', msg: ws.user.name + ' declined.' }); o.game = null; o.color = null; }
    drop(g);
  },
  // The page says when a player comes back from another tab during their own turn. A weak hint, used only by the fair-play check.
  away(ws) { const g = ws.game; if (!g || !g.live || g.result || g.chess.turn() !== ws.color) return; const L = g.away[ws.color], n = g.chess.log.length; if (L[L.length - 1] !== n) L.push(n); },
  join(ws, m) {
    const g = games.get(String(m.id || '').toUpperCase());
    if (!g) return send(ws, { t: 'gone', msg: 'That game has ended or the link has expired.' });
    // Coming back to a seat you already hold.
    for (const c of 'wb') if (g.p[c] && m.token && g.p[c].token === m.token) {
      if (g.p[c].ws && g.p[c].ws !== ws) { const old = g.p[c].ws; old.game = null; old.color = null; send(old, { t: 'moved' }); }
      if (ws.game && ws.game !== g) detach(ws);
      g.p[c].ws = ws; ws.game = g; ws.color = c; ws.name = g.p[c].name;
      clearTimeout(g.timers['gone' + c]);
      if (!g.live) return send(ws, { t: 'invite', id: g.id, token: m.token, time: g.time, to: g.toName, here: g.to ? isOn(g.to) : undefined });
      send(ws, view(g, c)); send(g.p[c === 'w' ? 'b' : 'w'].ws, { t: 'back', id: g.id });
      return;
    }
    if (g.to && !(ws.user && ws.user.id === g.to)) return send(ws, { t: 'gone', msg: 'That challenge was sent to someone else.' });
    if (g.live) return send(ws, { t: 'gone', msg: 'That game already has two players.' });
    if (ws.game && ws.game.live && !ws.game.result) return send(ws, { t: 'error', msg: 'Finish your current game first.' });
    seat(g, g.p.w ? 'b' : 'w', ws); start(g);
  },
  move(ws, m) {
    const g = ws.game;
    if (!g || !g.live || g.result || m.id !== g.id) return;
    if (g.chess.turn() !== ws.color || m.ply !== g.chess.log.length) return send(ws, view(g, ws.color));
    const c = ws.color, now = Date.now();
    if (g.chess.log.length >= 2 && clocks(g)[c] <= 0) return;
    const d = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.uci) ? g.chess.move(m.uci) : null;
    if (!d) return send(ws, view(g, c));
    if (g.chess.log.length > 2) g.left[c] = Math.max(0, g.left[c] - (now - g.since)) + g.time.inc * 1000;
    g.times.push(g.chess.log.length > 2 ? now - g.since : 0); g.since = now;
    if (g.draw && g.draw !== c) g.draw = null;
    both(g, { t: 'move', id: g.id, ply: g.chess.log.length, uci: d.uci, clocks: { ...g.left }, running: g.chess.log.length >= 2, draw: g.draw });
    const o = g.chess.over();
    if (o) finish(g, o.winner, o.why); else arm(g);
  },
  resign(ws) {
    const g = ws.game; if (!g || !g.live || g.result) return;
    if (g.chess.log.length < 2) finish(g, null, 'cancelled', true); else finish(g, ws.color === 'w' ? 'b' : 'w', 'resignation');
  },
  draw(ws, m) {
    const g = ws.game; if (!g || !g.live || g.result || g.chess.log.length < 2) return;
    if (m.no) { if (g.draw && g.draw !== ws.color) { g.draw = null; both(g, { t: 'draw', id: g.id, by: null }); } return; }
    if (g.draw && g.draw !== ws.color) return finish(g, null, 'agreement');
    // One offer per player per move, so nobody can pester.
    if (ws.offerPly === g.chess.log.length && ws.offerGame === g.id) return;
    ws.offerPly = g.chess.log.length; ws.offerGame = g.id;
    g.draw = ws.color; both(g, { t: 'draw', id: g.id, by: ws.color });
  },
  rematch(ws) {
    const g = ws.game; if (!g || !g.result) return;
    if (g.comp) return fail(ws, 'Competitive games have no rematch. Look for your next opponent.');
    const o = ws.color === 'w' ? 'b' : 'w';
    if (!g.p[o].ws) return send(ws, { t: 'error', msg: 'Your opponent has left.' });
    if (g.rematch !== o) { g.rematch = ws.color; return both(g, { t: 'rematch', id: g.id, by: ws.color }); }
    const n = newGame(g.time); if (!n) return; n.rated = g.rated;
    const a = g.p.w.ws, b = g.p.b.ws;
    drop(g); a.game = b.game = null;
    seat(n, 'b', a); seat(n, 'w', b); start(n);
  },
  leave(ws) { detach(ws); },
};

const called = g => { const c = g.p.w ? 'w' : 'b'; return { t: 'challenged', id: g.id, from: g.p[c].name, rating: g.p[c].rating, time: g.time, you: c === 'w' ? 'b' : 'w' }; };
// Moderation reaches into live games: a suspended player forfeits and is signed out everywhere.
A.hooks.kick = (uid, msg) => {
  for (const g of [...games.values()]) if (g.live && !g.result) for (const c of 'wb') if (g.p[c].uid === uid) finish(g, g.chess.log.length < 2 ? null : c === 'w' ? 'b' : 'w', g.chess.log.length < 2 ? 'cancelled' : 'opponent left', g.chess.log.length < 2);
  for (const g of [...games.values()]) if (!g.live && (g.to === uid || g.from === uid)) { both(g, { t: 'expired' }); drop(g); }
  for (const ws of [...socks]) if (ws.user && ws.user.id === uid) { send(ws, { t: 'kicked', msg }); ws.close(1000); }
};
A.hooks.health = () => { const L = [...games.values()].filter(g => g.live && !g.result); return { up: process.uptime() * 1000, online: socks.size, searching: [...queue.values()].reduce((s, q) => s + q.length, 0), memory: process.memoryUsage().rss, games: L.slice(0, 100).map(g => ({ id: g.id, w: g.p.w.name, b: g.p.b.name, moves: g.chess.log.length, rated: !!g.rated, comp: !!g.comp, tc: g.time.min + '+' + g.time.inc })) }; };
A.hooks.endGame = k => { const g = games.get(k); if (!g || !g.live || g.result) return null; finish(g, null, 'stopped by a moderator', true); return g.p.w.name + ' v ' + g.p.b.name; };
A.hooks.renamed = (uid, name) => { for (const ws of socks) if (ws.user && ws.user.id === uid) { ws.user.name = ws.name = name; } };

const wss = new WebSocketServer({ server, path: '/live', maxPayload: 2048, verifyClient: i => A.sameSite(i.req) });
wss.on('connection', (ws, req) => {
  if (socks.size >= MAX_SOCKETS) return ws.close(1013);
  socks.add(ws); ws.user = A.user(req) || null; ws.name = ws.user ? ws.user.name : 'Guest'; ws.alive = true; ws.budget = 40; ws.stamp = Date.now();
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => { socks.delete(ws); detach(ws); });
  ws.on('message', raw => {
    // At most about 10 messages a second each, with room for short bursts.
    const now = Date.now(); ws.budget = Math.min(40, ws.budget + (now - ws.stamp) / 100); ws.stamp = now;
    if (--ws.budget < 0) return ws.close(1008);
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object' || !Object.hasOwn(on, m.t)) return;
    try { on[m.t](ws, m); } catch (e) { console.error(e); }
  });
  send(ws, { t: 'status', ...status() });
  if (ws.user) for (const g of games.values()) if (g.to === ws.user.id && !g.live) send(ws, called(g));
});
const beat = setInterval(() => { for (const ws of socks) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 25000);
beat.unref();

if (require.main === module) A.ready().then(() => { fair.resume(); server.listen(process.env.PORT || 3000, () => {
  console.log('Rookwrath is running on port ' + server.address().port); A.note('server', 'The server started');
  if (!A.hasAdmin()) console.log(process.env.ADMIN_CODE ? 'No admin yet. Sign up, then enter your ADMIN_CODE at /admin.' : 'No admin yet. Sign up, then enter this code at /admin: ' + A.adminCode);
}); }).catch(e => { console.error('Could not load the accounts, so the site did not start: ' + e.message); process.exit(1); });
// A bug that nothing caught: write it down, save, then stop so the host starts a fresh copy.
if (require.main === module) process.on('uncaughtException', async e => { console.error('Crashed:', e); try { if (A.store) await A.store.saved(3000); } finally { process.exit(1); } });
// Hosts send this before stopping the server. Save first.
if (require.main === module) for (const s of ['SIGTERM', 'SIGINT']) process.once(s, async () => { try { A.note('server', 'The server was asked to stop'); if (A.store) await A.store.saved(); } finally { process.exit(0); } });
module.exports = { server, wss, games, queue, fair };
