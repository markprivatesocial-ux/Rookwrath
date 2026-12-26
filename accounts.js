/* Accounts, reports and moderation. Kept in the Postgres database at DATABASE_URL if there is one (see store.js),
   otherwise in one SQLite file in DATA_DIR.
   Passwords, recovery codes and sign-in tokens are only ever stored as hashes. */
const crypto = require('crypto'), fs = require('fs'), path = require('path'), { promisify } = require('util');
const { DatabaseSync } = require('node:sqlite');
const names = require('./names.js');
const scrypt = promisify(crypto.scrypt);

const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const REMOTE = process.env.DATABASE_URL;
if (process.env.RENDER && !REMOTE && !process.env.DATA_DIR) { console.error('Stopped so no accounts are lost: set DATABASE_URL to your Neon connection string under Environment in Render.'); process.exit(1); }
let file = REMOTE ? ':memory:' : process.env.DB_FILE;
if (!file) { fs.mkdirSync(DIR, { recursive: true }); file = path.join(DIR, 'rookwrath.db'); }
const db = new DatabaseSync(file);
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, pass TEXT NOT NULL, recover TEXT NOT NULL, rating INTEGER NOT NULL DEFAULT 1200, rated INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0, draws INTEGER NOT NULL DEFAULT 0, admin INTEGER NOT NULL DEFAULT 0, banUntil INTEGER NOT NULL DEFAULT 0, banWhy TEXT NOT NULL DEFAULT '', muteUntil INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, uid INTEGER NOT NULL, ends INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS blocks(uid INTEGER NOT NULL, other INTEGER NOT NULL, PRIMARY KEY(uid, other));
CREATE TABLE IF NOT EXISTS games(id INTEGER PRIMARY KEY AUTOINCREMENT, w INTEGER, b INTEGER, wname TEXT, bname TEXT, moves TEXT, times TEXT, away TEXT, winner TEXT, why TEXT, rated INTEGER, tc TEXT, ended INTEGER, checked INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS gw ON games(w); CREATE INDEX IF NOT EXISTS gb ON games(b);
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, by INTEGER, about INTEGER, game INTEGER, reason TEXT, note TEXT, at INTEGER, open INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS checks(game INTEGER, uid INTEGER, n INTEGER, best REAL, loss REAL, steady REAL, away REAL, points INTEGER, at INTEGER, PRIMARY KEY(game, uid));
CREATE TABLE IF NOT EXISTS flags(id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER, why TEXT, at INTEGER, open INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, admin TEXT, act TEXT, about TEXT, note TEXT, at INTEGER);
`);
const store = REMOTE ? require('./store.js').create(db, require('./store.js').connect(REMOTE)) : null;
const cache = new Map(), q = s => { let p = cache.get(s); if (!p) cache.set(s, p = db.prepare(s)); return p; };
const get = (s, ...a) => q(s).get(...a), all = (s, ...a) => q(s).all(...a), run = (s, ...a) => { const r = q(s).run(...a); if (store) store.touch(); return r; };
const FOREVER = 8640000000000000, DAY = 864e5, SESSION = 60 * DAY;

/* ---------- Secrets ---------- */
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
async function hash(p) { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + (await scrypt(p, salt, 32)).toString('hex'); }
async function same(p, h) { const [s, k] = h.split(':'); return crypto.timingSafeEqual(await scrypt(p, Buffer.from(s, 'hex'), 32), Buffer.from(k, 'hex')); }
const DUMMY = crypto.randomBytes(16).toString('hex') + ':' + crypto.randomBytes(32).toString('hex');
const newCode = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; return Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => a[crypto.randomInt(a.length)]).join('')).join('-'); };
const plainCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// The person running the site types this code on the account page to become an admin. Set ADMIN_CODE, or read it from the log.
const adminCode = process.env.ADMIN_CODE || newCode();
const hasAdmin = () => !!get('SELECT 1 x FROM users WHERE admin=1');

/* ---------- Limits: so many tries per time window, kept in memory only ---------- */
const hits = new Map();
function limit(key, max, ms) {
  const now = Date.now(), h = (hits.get(key) || []).filter(t => t > now - ms);
  if (h.length >= max) { hits.set(key, h); return false; }
  h.push(now); hits.set(key, h); return true;
}
setInterval(() => { const old = Date.now() - DAY; for (const [k, h] of hits) if (h[h.length - 1] < old) hits.delete(k); run('DELETE FROM sessions WHERE ends<?', Date.now()); }, 3600e3).unref();

/* ---------- Lookups ---------- */
const byId = id => get('SELECT * FROM users WHERE id=?', id);
const byName = n => typeof n === 'string' ? get('SELECT * FROM users WHERE key=?', n.trim().toLowerCase()) : undefined;
const banned = u => u.banUntil > Date.now(), muted = u => u.muteUntil > Date.now();
const blocked = (a, b) => !!get('SELECT 1 x FROM blocks WHERE (uid=? AND other=?) OR (uid=? AND other=?)', a, b, b, a);
const token = req => { const m = /(?:^|;\s*)rw=([\w-]{20,})/.exec(req.headers.cookie || ''); return m && m[1]; };
function user(req) {
  const t = token(req); if (!t) return null;
  const s = get('SELECT * FROM sessions WHERE hash=? AND ends>?', sha(t), Date.now()); if (!s) return null;
  const u = byId(s.uid); return u && !banned(u) ? u : null;
}
const pub = u => ({ name: u.name, rating: u.rating, rated: u.rated, wins: u.wins, losses: u.losses, draws: u.draws, admin: !!u.admin, muted: muted(u) });
const until = t => t >= FOREVER ? 'permanently' : 'until ' + new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/* ---------- Finished games and ratings ---------- */
function saveGame(g) {
  // g: {w, b (user ids or null), names, moves, times, away, winner, why, rated, tc}
  const id = Number(run('INSERT INTO games(w,b,wname,bname,moves,times,away,winner,why,rated,tc,ended) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', g.w, g.b, g.names.w, g.names.b, g.moves.join(' '), JSON.stringify(g.times), JSON.stringify(g.away), g.winner, g.why, g.rated ? 1 : 0, g.tc, Date.now()).lastInsertRowid);
  let change = null;
  if (g.rated && g.w && g.b) {
    const W = byId(g.w), B = byId(g.b);
    if (W && B) {
      const s = g.winner === 'w' ? 1 : g.winner === 'b' ? 0 : 0.5, e = 1 / (1 + 10 ** ((B.rating - W.rating) / 400)), k = u => u.rated < 30 ? 32 : 16;
      const set = (u, sc, ex) => { const r = Math.max(100, Math.round(u.rating + k(u) * (sc - ex))); run(`UPDATE users SET rating=?, rated=rated+1, ${sc === 1 ? 'wins=wins+1' : sc === 0 ? 'losses=losses+1' : 'draws=draws+1'} WHERE id=?`, r, u.id); return { now: r, diff: r - u.rating }; };
      change = { w: set(W, s, e), b: set(B, 1 - s, 1 - e) };
    }
  }
  return { id, change };
}
const gameRow = g => ({ id: g.id, w: g.wname, b: g.bname, moves: g.moves ? g.moves.split(' ') : [], winner: g.winner, why: g.why, rated: !!g.rated, tc: g.tc, ended: g.ended });

/* ---------- The web API ---------- */
const hooks = { kick() {}, renamed() {} }; // set by server.js
class Bad extends Error { constructor(m, code = 400) { super(m); this.code = code; } }
const need = u => { if (!u) throw new Bad('Sign in first.', 401); return u; };
const goodPass = (p, name) => {
  if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw new Bad('Use a password of at least 8 characters.');
  if (p.toLowerCase().includes(String(name).toLowerCase()) || /^(.)\1+$/.test(p) || /^(password|qwerty|12345678|iloveyou)/i.test(p)) throw new Bad('That password is too easy to guess. Pick another.');
};
function signIn(req, res, uid) {
  const t = crypto.randomBytes(32).toString('base64url');
  run('INSERT INTO sessions(hash,uid,ends) VALUES(?,?,?)', sha(t), uid, Date.now() + SESSION);
  cookie(req, res, t, SESSION / 1000);
}
const cookie = (req, res, v, age) => res.setHeader('Set-Cookie', `rw=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}` + (process.env.TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''));
const signOutAll = uid => run('DELETE FROM sessions WHERE uid=?', uid);
const REASONS = { cheating: 'Cheating', name: 'Offensive name', stalling: 'Stalling or quitting', harassment: 'Unwanted challenges', other: 'Something else' };

const routes = {
  'GET /api/me': (c) => ({ me: c.u ? pub(c.u) : null, canClaim: !!c.u && !hasAdmin() }),
  async 'POST /api/signup'(c) {
    const { name, pass } = c.body, bad = names.problem(name); if (bad) throw new Bad(bad); goodPass(pass, name);
    if (byName(name)) throw new Bad('That username is taken.');
    if (!limit('up:' + c.ip, 5, 3600e3) || !limit('up', 120, 60e3)) throw new Bad('Too many new accounts from here. Try again in an hour.', 429);
    const code = newCode(), p = await hash(pass), r = await hash(plainCode(code)); let id;
    try { id = Number(run('INSERT INTO users(name,key,pass,recover,made) VALUES(?,?,?,?,?)', name, name.toLowerCase(), p, r, Date.now()).lastInsertRowid); } catch { throw new Bad('That username is taken.'); }
    signIn(c.req, c.res, id); return { me: pub(byId(id)), recovery: code };
  },
  async 'POST /api/login'(c) {
    const name = String(c.body.name || '').trim().toLowerCase().slice(0, 40), pass = String(c.body.pass || '').slice(0, 200);
    if (!limit('in:' + c.ip, 20, 900e3) || !limit('in:' + name, 15, 900e3)) throw new Bad('Too many tries. Wait 15 minutes.', 429);
    const u = byName(name), ok = await same(pass, u ? u.pass : DUMMY);
    if (!u || !ok) throw new Bad('Wrong username or password.', 401);
    if (banned(u)) throw new Bad(`This account is suspended ${until(u.banUntil)}.${u.banWhy ? ' Reason: ' + u.banWhy : ''}`, 403);
    signIn(c.req, c.res, u.id); return { me: pub(u) };
  },
  async 'POST /api/recover'(c) {
    const u = byName(c.body.name); if (!limit('rec:' + c.ip, 8, 3600e3) || !limit('rec:' + (u ? u.id : ''), 20, 3600e3)) throw new Bad('Too many tries. Wait an hour.', 429);
    const ok = await same(plainCode(c.body.code), u ? u.recover : DUMMY); if (!u || !ok) throw new Bad('That username and recovery code don\'t match.', 401);
    if (banned(u)) throw new Bad('This account is suspended ' + until(u.banUntil) + '.', 403);
    goodPass(c.body.pass, u.name); const code = newCode();
    run('UPDATE users SET pass=?, recover=? WHERE id=?', await hash(c.body.pass), await hash(plainCode(code)), u.id);
    signOutAll(u.id); signIn(c.req, c.res, u.id); return { me: pub(u), recovery: code };
  },
  'POST /api/logout'(c) { const t = token(c.req); if (t) run('DELETE FROM sessions WHERE hash=?', sha(t)); cookie(c.req, c.res, '', 0); return {}; },
  async 'POST /api/delete'(c) {
    const u = need(c.u); if (!limit('del:' + u.id, 8, 3600e3) || !await same(String(c.body.pass || ''), u.pass)) throw new Bad('Wrong password.', 401);
    signOutAll(u.id); hooks.kick(u.id, 'This account was deleted.');
    run("UPDATE games SET wname='Deleted player', w=NULL WHERE w=?", u.id); run("UPDATE games SET bname='Deleted player', b=NULL WHERE b=?", u.id);
    run('DELETE FROM blocks WHERE uid=? OR other=?', u.id, u.id); run('DELETE FROM reports WHERE by=? OR about=?', u.id, u.id); run('DELETE FROM checks WHERE uid=?', u.id); run('DELETE FROM flags WHERE uid=?', u.id); run('DELETE FROM users WHERE id=?', u.id);
    cookie(c.req, c.res, '', 0); return {};
  },
  'GET /api/mine'(c) {
    const u = need(c.u);
    return { me: pub(u), games: all('SELECT * FROM games WHERE w=? OR b=? ORDER BY id DESC LIMIT 20', u.id, u.id).map(gameRow), blocks: all('SELECT users.name FROM blocks JOIN users ON users.id=blocks.other WHERE blocks.uid=? ORDER BY users.key', u.id).map(r => r.name) };
  },
  'POST /api/block'(c) {
    const u = need(c.u), o = byName(c.body.name); if (!o || o.id === u.id) throw new Bad('No player has that username.');
    if (c.body.on) run('INSERT OR IGNORE INTO blocks(uid,other) VALUES(?,?)', u.id, o.id); else run('DELETE FROM blocks WHERE uid=? AND other=?', u.id, o.id);
    return {};
  },
  'POST /api/report'(c) {
    const u = need(c.u), o = byName(c.body.name), r = c.body.reason; if (!o || o.id === u.id) throw new Bad('No player has that username.');
    if (!Object.hasOwn(REASONS, r)) throw new Bad('Pick a reason.');
    if (!limit('rep:' + u.id, 10, DAY)) throw new Bad('You\'ve sent a lot of reports today. Try again tomorrow.', 429);
    const g = get('SELECT id FROM games WHERE id=? AND ((w=? AND b=?) OR (w=? AND b=?))', Number(c.body.game) || 0, u.id, o.id, o.id, u.id);
    if (get('SELECT 1 x FROM reports WHERE by=? AND about=? AND reason=? AND open=1 AND at>?', u.id, o.id, r, Date.now() - DAY)) return {}; // already have it
    run('INSERT INTO reports(by,about,game,reason,note,at) VALUES(?,?,?,?,?,?)', u.id, o.id, g ? g.id : null, r, String(c.body.note || '').slice(0, 500), Date.now());
    return {};
  },
  'POST /api/claim'(c) {
    const u = need(c.u); if (hasAdmin()) throw new Bad('This site already has an admin.', 403);
    if (!limit('claim', 10, 3600e3)) throw new Bad('Too many tries. Wait an hour.', 429);
    const a = Buffer.from(sha(plainCode(c.body.code))), b = Buffer.from(sha(plainCode(adminCode))); if (!crypto.timingSafeEqual(a, b)) throw new Bad('That isn\'t the admin code.', 403);
    run('UPDATE users SET admin=1 WHERE id=?', u.id); log(u, 'became admin', u.name, ''); return { me: pub(byId(u.id)) };
  },
  'GET /api/admin'(c) {
    admin(c); const now = Date.now(), who = c.url.searchParams.get('q');
    const card = u => u && ({ ...pub(u), made: u.made, ban: banned(u) ? until(u.banUntil) : '', banWhy: u.banWhy, mute: muted(u) ? until(u.muteUntil) : '',
      reports: get('SELECT COUNT(*) n FROM reports WHERE about=?', u.id).n, checks: all('SELECT * FROM checks WHERE uid=? ORDER BY at DESC LIMIT 10', u.id), games: all('SELECT * FROM games WHERE w=? OR b=? ORDER BY id DESC LIMIT 5', u.id, u.id).map(gameRow) });
    const nm = id => { const u = byId(id); return u ? u.name : 'Deleted player'; };
    const game = id => { const g = id && get('SELECT * FROM games WHERE id=?', id); return g ? gameRow(g) : null; };
    return {
      flags: all('SELECT * FROM flags WHERE open=1 ORDER BY id DESC LIMIT 50').map(f => ({ id: f.id, why: f.why, at: f.at, user: card(byId(f.uid)) })).filter(f => f.user),
      reports: all('SELECT * FROM reports WHERE open=1 ORDER BY id DESC LIMIT 100').map(r => ({ id: r.id, by: nm(r.by), reason: REASONS[r.reason], note: r.note, at: r.at, game: game(r.game), user: card(byId(r.about)) })).filter(r => r.user),
      found: who ? card(byName(who)) || null : undefined,
      held: all('SELECT * FROM users WHERE banUntil>? OR muteUntil>? ORDER BY key LIMIT 100', now, now).map(card),
      log: all('SELECT * FROM audit ORDER BY id DESC LIMIT 40'), users: get('SELECT COUNT(*) n FROM users').n, games: get('SELECT COUNT(*) n FROM games').n,
    };
  },
  async 'POST /api/admin'(c) {
    const a = admin(c), { act, id } = c.body, note = String(c.body.note || '').slice(0, 200), days = Math.max(0, Math.min(3650, Number(c.body.days) || 0)), end = days ? Date.now() + days * DAY : FOREVER;
    if (act === 'closeReport') { const r = get('SELECT about FROM reports WHERE id=?', Number(id) || 0), u = r && byId(r.about); run('UPDATE reports SET open=0 WHERE id=?', Number(id) || 0); log(a, 'closed a report', u ? u.name : '', note); return {}; }
    if (act === 'closeFlag') { const r = get('SELECT uid FROM flags WHERE id=?', Number(id) || 0), u = r && byId(r.uid); run('UPDATE flags SET open=0 WHERE id=?', Number(id) || 0); log(a, 'cleared a fair-play flag', u ? u.name : '', note); return {}; }
    const u = byName(c.body.name); if (!u) throw new Bad('No player has that username.');
    if (u.admin) throw new Bad('Admins can\'t be moderated.');
    let out = {};
    if (act === 'ban') { run('UPDATE users SET banUntil=?, banWhy=? WHERE id=?', end, note, u.id); signOutAll(u.id); run('UPDATE reports SET open=0 WHERE about=?', u.id); run('UPDATE flags SET open=0 WHERE uid=?', u.id); hooks.kick(u.id, `Your account is suspended ${until(end)}.${note ? ' Reason: ' + note : ''}`); }
    else if (act === 'unban') run("UPDATE users SET banUntil=0, banWhy='' WHERE id=?", u.id);
    else if (act === 'mute') run('UPDATE users SET muteUntil=? WHERE id=?', end, u.id);
    else if (act === 'unmute') run('UPDATE users SET muteUntil=0 WHERE id=?', u.id);
    else if (act === 'rename') { let n; do n = 'Player' + crypto.randomInt(100000, 999999); while (byName(n)); run('UPDATE users SET name=?, key=? WHERE id=?', n, n.toLowerCase(), u.id); run('UPDATE games SET wname=? WHERE w=?', n, u.id); run('UPDATE games SET bname=? WHERE b=?', n, u.id); hooks.renamed(u.id, n); out.name = n; }
    else if (act === 'recovery') { const code = newCode(); run('UPDATE users SET recover=? WHERE id=?', await hash(plainCode(code)), u.id); out.recovery = code; }
    else throw new Bad('Unknown action.');
    log(a, { ban: 'suspended ' + until(end), unban: 'lifted the suspension', mute: 'stopped challenges ' + until(end), unmute: 'allowed challenges again', rename: 'renamed to ' + out.name, recovery: 'issued a new recovery code' }[act], u.name, note);
    return out;
  },
};
const admin = c => { if (!need(c.u).admin) throw new Bad('Admins only.', 403); return c.u; };
const log = (a, act, about, note) => run('INSERT INTO audit(admin,act,about,note,at) VALUES(?,?,?,?,?)', a.name, act, about, note, Date.now());

// Browsers always say which site a request came from. Refuse other sites acting in a signed-in player's name.
const sameSite = req => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };
const ipOf = req => (process.env.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';
function read(req) {
  return new Promise((ok, no) => {
    let s = '', big = false; req.setEncoding('utf8');
    req.on('data', d => { if (big) return; s += d; if (s.length > 4096) { big = true; no(new Bad('Too much data.', 413)); } });
    req.on('end', () => { if (big) return; try { const v = JSON.parse(s || '{}'); if (!v || typeof v !== 'object') throw 0; ok(v); } catch { no(new Bad('Unreadable request.')); } });
    req.on('error', no);
  });
}
async function handle(req, res, url, head) {
  const f = routes[req.method + ' ' + url.pathname], end = (code, o) => { res.writeHead(code, { ...head, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  if (!f) return end(404, { error: 'Not found' });
  try {
    const c = { req, res, url, ip: ipOf(req), body: {} };
    if (req.method === 'POST') { if (!sameSite(req) || !/^application\/json/.test(req.headers['content-type'] || '')) throw new Bad('Refused.', 403); c.body = await read(req); }
    c.u = user(req); const out = await f(c) || {}; if (store && req.method === 'POST') await store.saved(); end(200, out);
  } catch (e) { if (!(e instanceof Bad)) console.error(e); end(e.code >= 400 && e.code < 500 ? e.code : 500, { error: e instanceof Bad ? e.message : 'Something went wrong. Try again.' }); }
}
module.exports = { store, ready: () => store ? store.load() : Promise.resolve(), db, get, all, run, byId, byName, user, banned, muted, blocked, limit, saveGame, handle, hooks, sameSite, hasAdmin, adminCode };
