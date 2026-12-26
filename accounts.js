/* Accounts, reports and moderation. Kept in the Postgres database at DATABASE_URL if there is one (see store.js),
   otherwise in one SQLite file in DATA_DIR.
   Passwords, recovery codes and sign-in tokens are only ever stored as hashes. */
const crypto = require('crypto'), fs = require('fs'), path = require('path'), { promisify } = require('util');
const { DatabaseSync } = require('node:sqlite');
const names = require('./names.js'), Ranks = require('./public/ranks.js'), { Game } = require('./public/core.js'), JOURNEY = require('./public/journey.js');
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
CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kind TEXT, uid INTEGER, text TEXT);
`);
// Columns added after the first version. Older databases get them here.
for (const [t, c] of [...['xp', 'cgames', 'cwins', 'closses', 'cdraws', 'botDay', 'botXp', 'jlevel', 'jstars'].map(n => ['users', n + ' INTEGER NOT NULL DEFAULT 0']), ['users', 'crate INTEGER NOT NULL DEFAULT ' + Ranks.START], ['users', "jmap TEXT NOT NULL DEFAULT ''"], ['games', 'comp INTEGER NOT NULL DEFAULT 0']])
  if (!db.prepare(`SELECT 1 x FROM pragma_table_info('${t}') WHERE name=?`).get(c.split(' ')[0])) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`);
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

/* ---------- The log shown in the admin panel. Never holds passwords, codes or anything typed into a sign-in form. ---------- */
const LOGS = 3000;
function note(kind, text, uid) {
  text = String(text).replace(/postgres(ql)?:\/\/\S+/gi, '[database address]').slice(0, 600);
  if (kind === 'error' && !limit('err:' + text.slice(0, 80), 1, 60e3)) return; // the same error over and over is logged once a minute
  // Goes to the database with the next save. Asking for one here would loop when saving is what failed.
  q('INSERT INTO logs(at,kind,uid,text) VALUES(?,?,?,?)').run(Date.now(), kind, uid || null, text);
  if (Math.random() < 0.02) q('DELETE FROM logs WHERE id<=(SELECT id FROM logs ORDER BY id DESC LIMIT 1 OFFSET ?)').run(LOGS);
}
const fmtErr = a => a.map(x => x instanceof Error ? x.stack || x.message : String(x)).join(' ');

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
const pub = u => ({ name: u.name, rating: u.rating, rated: u.rated, wins: u.wins, losses: u.losses, draws: u.draws, xp: u.xp, comp: { points: u.crate, games: u.cgames, wins: u.cwins, losses: u.closses, draws: u.cdraws }, journey: { n: u.jlevel, stars: u.jmap }, admin: !!u.admin, muted: muted(u) });
const until = t => t >= FOREVER ? 'permanently' : 'until ' + new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/* ---------- Finished games and ratings ---------- */
function addXp(u, gain) { run('UPDATE users SET xp=xp+? WHERE id=?', gain, u.id); return { gain, was: Ranks.level(u.xp), now: u.xp + gain }; }
function saveGame(g) {
  // g: {w, b (user ids or null), names, moves, times, away, winner, why, rated, comp, tc}
  const id = Number(run('INSERT INTO games(w,b,wname,bname,moves,times,away,winner,why,rated,tc,ended,comp) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', g.w, g.b, g.names.w, g.names.b, g.moves.join(' '), JSON.stringify(g.times), JSON.stringify(g.away), g.winner, g.why, g.rated ? 1 : 0, g.tc, Date.now(), g.comp ? 1 : 0).lastInsertRowid);
  let change = null;
  const W = g.w && byId(g.w), B = g.b && byId(g.b), xp = { w: null, b: null };
  if (g.rated && W && B) {
    if (g.comp) {
      const s = g.winner === 'w' ? 1 : g.winner === 'b' ? 0 : 0.5; // the formula is in public/ranks.js
      const set = (u, o, sc) => { const r = u.crate + Ranks.points(u.crate, o.crate, sc, u.cgames, o.cgames); run(`UPDATE users SET crate=?, cgames=cgames+1, ${sc === 1 ? 'cwins=cwins+1' : sc === 0 ? 'closses=closses+1' : 'cdraws=cdraws+1'} WHERE id=?`, r, u.id); return { now: r, diff: r - u.crate }; };
      change = { w: set(W, B, s), b: set(B, W, 1 - s) };
    } else {
      const s = g.winner === 'w' ? 1 : g.winner === 'b' ? 0 : 0.5;
      const set = (u, o, sc) => { const r = u.rating + Ranks.points(u.rating, o.rating, sc, u.rated, o.rated); run(`UPDATE users SET rating=?, rated=rated+1, ${sc === 1 ? 'wins=wins+1' : sc === 0 ? 'losses=losses+1' : 'draws=draws+1'} WHERE id=?`, r, u.id); return { now: r, diff: r - u.rating }; };
      change = { w: set(W, B, s), b: set(B, W, 1 - s) };
    }
  }
  // XP for a win against another account. Instant resignations and endless games with one friend don't count, so levels can't be farmed.
  if (g.winner && W && B && (g.why === 'checkmate' || g.moves.length >= 10) && get('SELECT COUNT(*) n FROM games WHERE ended>? AND ((w=? AND b=?) OR (w=? AND b=?))', Date.now() - DAY, W.id, B.id, B.id, W.id).n <= Ranks.PAIR_DAY)
    xp[g.winner] = addXp(g.winner === 'w' ? W : B, g.comp ? Ranks.WIN.comp : Ranks.WIN.online);
  return { id, change, xp };
}
const gameRow = g => ({ id: g.id, w: g.wname, b: g.bname, moves: g.moves ? g.moves.split(' ') : [], winner: g.winner, why: g.why, rated: !!g.rated, comp: !!g.comp, tc: g.tc, ended: g.ended });

/* ---------- The web API ---------- */
const hooks = { kick() {}, renamed() {}, endGame() {}, health: () => ({ up: 0, online: 0, searching: 0, memory: 0, games: [] }) }; // set by server.js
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
    note('account', 'signed up', id);
    signIn(c.req, c.res, id); return { me: pub(byId(id)), recovery: code };
  },
  async 'POST /api/login'(c) {
    const name = String(c.body.name || '').trim().toLowerCase().slice(0, 40), pass = String(c.body.pass || '').slice(0, 200);
    if (!limit('in:' + c.ip, 20, 900e3) || !limit('in:' + name, 15, 900e3)) { const t = byName(name); if (t && limit('inlog:' + t.id, 1, 900e3)) note('account', 'was locked for 15 minutes after too many sign-in tries', t.id); throw new Bad('Too many tries. Wait 15 minutes.', 429); }
    const u = byName(name), ok = await same(pass, u ? u.pass : DUMMY);
    if (u && !ok) note('account', 'had a wrong password entered', u.id);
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
    note('account', 'set a new password with their recovery code', u.id); signOutAll(u.id); signIn(c.req, c.res, u.id); return { me: pub(u), recovery: code };
  },
  'POST /api/logout'(c) { const t = token(c.req); if (t) run('DELETE FROM sessions WHERE hash=?', sha(t)); cookie(c.req, c.res, '', 0); return {}; },
  async 'POST /api/delete'(c) {
    const u = need(c.u); if (!limit('del:' + u.id, 8, 3600e3) || !await same(String(c.body.pass || ''), u.pass)) throw new Bad('Wrong password.', 401);
    signOutAll(u.id); hooks.kick(u.id, 'This account was deleted.');
    run("UPDATE games SET wname='Deleted player', w=NULL WHERE w=?", u.id); run("UPDATE games SET bname='Deleted player', b=NULL WHERE b=?", u.id);
    run('DELETE FROM blocks WHERE uid=? OR other=?', u.id, u.id); run('DELETE FROM reports WHERE by=? OR about=?', u.id, u.id); run('DELETE FROM checks WHERE uid=?', u.id); run('DELETE FROM flags WHERE uid=?', u.id); run('UPDATE logs SET uid=NULL WHERE uid=?', u.id); run('DELETE FROM users WHERE id=?', u.id); note('account', 'An account was deleted by its owner');
    cookie(c.req, c.res, '', 0); return {};
  },
  'GET /api/mine'(c) {
    const u = need(c.u);
    return { me: pub(u), games: all('SELECT * FROM games WHERE w=? OR b=? ORDER BY id DESC LIMIT 20', u.id, u.id).map(gameRow), blocks: all('SELECT users.name FROM blocks JOIN users ON users.id=blocks.other WHERE blocks.uid=? ORDER BY users.key', u.id).map(r => r.name) };
  },
  // A win against a bot. The moves are replayed here, and there's a daily limit because a bot game can't be fully proven.
  'POST /api/win'(c) {
    const u = need(c.u), L = c.body.level, you = c.body.you, ms = String(c.body.moves || '').split(' ');
    if (!limit('win:' + u.id, 60, 3600e3)) throw new Bad('Too many games at once. Try again later.', 429);
    if (!Number.isInteger(L) || !Ranks.WIN.bot[L] || (you !== 'w' && you !== 'b')) throw new Bad('That game can\'t be counted.');
    const g = new Game(); for (const m of ms) if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m) || !g.move(m)) throw new Bad('That game can\'t be counted.');
    const o = g.over(); if (!o || o.why !== 'checkmate' || o.winner !== you) throw new Bad('That game can\'t be counted.');
    const day = Math.floor(Date.now() / DAY), had = u.botDay === day ? u.botXp : 0, gain = Math.min(Ranks.WIN.bot[L], Ranks.BOT_DAY - had);
    if (gain <= 0) return { full: true, me: pub(u) };
    run('UPDATE users SET botDay=?, botXp=? WHERE id=?', day, had + gain, u.id); const xp = addXp(u, gain); return { xp, me: pub(byId(u.id)) };
  },
  // A Journey level. The moves are replayed and must give checkmate in time. Beating a level again can only add stars.
  'POST /api/level'(c) {
    const u = need(c.u), l = c.body.level, fen = String(c.body.fen || ''), ms = String(c.body.moves || '').split(' '), stars = Math.max(1, Math.min(3, Math.floor(Number(c.body.stars)) || 1)), no = () => new Bad('That level can\'t be counted.');
    if (!limit('lv:' + u.id, 90, 60e3) || !limit('lvd:' + u.id, 2000, DAY)) throw new Bad('That\'s very fast. Try again in a minute.', 429);
    if (!Number.isInteger(l) || l < 1 || l > u.jlevel + 1) throw no();
    const k = Ranks.kind(l), pack = JOURNEY[l - 1];
    if (pack ? pack[0] !== fen : !/^[1-8pnbrqkPNBRQK]{1,8}(\/[1-8pnbrqkPNBRQK]{1,8}){7} [wb] (-|[KQkq]{1,4}) (-|[a-h][36]) \d{1,3} \d{1,4}$/.test(fen) || fen.split(' ')[0].replace(/[^k]/g, '').length !== 1 || fen.split(' ')[0].replace(/[^K]/g, '').length !== 1) throw no();
    if (ms.length > 2 * k - 1) throw no();
    let g; try { g = new Game(fen); } catch { throw no(); }
    const side = g.turn(); for (const m of ms) if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m) || !g.move(m)) throw no();
    const o = g.over(); if (!o || o.why !== 'checkmate' || o.winner !== side) throw no();
    const fresh = l === u.jlevel + 1, had = fresh ? 0 : +u.jmap[l - 1], now = Math.max(had, stars), map = u.jmap.slice(0, l - 1) + now + u.jmap.slice(l);
    run('UPDATE users SET jlevel=?, jmap=?, jstars=jstars+? WHERE id=?', Math.max(l, u.jlevel), map, now - had, u.id);
    const xp = fresh ? addXp(u, Ranks.TREK[k]) : null; return { xp, me: pub(byId(u.id)) };
  },
  // Every player, best first. Anyone can look.
  'GET /api/leaders'(c) {
    const by = { journey: 'jlevel DESC, jstars DESC, xp DESC', xp: 'xp DESC, jlevel DESC', comp: 'cgames>0 DESC, crate DESC, cgames DESC' }[c.url.searchParams.get('by')] || 'jlevel DESC, jstars DESC, xp DESC', now = Date.now();
    if (!limit('lead:' + c.ip, 60, 60e3)) throw new Bad('Try again in a minute.', 429);
    const row = r => ({ at: r.place, name: r.name, journey: r.jlevel, stars: r.jstars, xp: r.xp, comp: r.cgames ? r.crate : null });
    const sql = `SELECT * FROM (SELECT id,name,jlevel,jstars,xp,crate,cgames, ROW_NUMBER() OVER (ORDER BY ${by}, id) place FROM users WHERE banUntil<=?)`;
    const mine = c.u && get(sql + ' WHERE id=?', now, c.u.id);
    return { rows: all(sql + ' ORDER BY place LIMIT 100', now).map(row), mine: mine ? row(mine) : null, total: get('SELECT COUNT(*) n FROM users WHERE banUntil<=?', now).n };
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
    admin(c); const now = Date.now(), n = (s, ...a) => get('SELECT COUNT(*) n FROM ' + s, ...a).n;
    const nm = id => { const u = byId(id); return u ? u.name : 'Deleted player'; }, game = id => { const g = id && get('SELECT * FROM games WHERE id=?', id); return g ? fullGame(g) : null; };
    return {
      flags: all('SELECT * FROM flags WHERE open=1 ORDER BY id DESC LIMIT 50').map(f => ({ id: f.id, why: f.why, at: f.at, user: card(byId(f.uid)) })).filter(f => f.user),
      reports: all('SELECT * FROM reports WHERE open=1 ORDER BY id DESC LIMIT 100').map(r => ({ id: r.id, by: nm(r.by), reason: REASONS[r.reason], note: r.note, at: r.at, game: game(r.game), user: card(byId(r.about)) })).filter(r => r.user),
      users: n('users'), games: n('games'),
      health: { ...hooks.health(), newUsers: n('users WHERE made>?', now - DAY), newGames: n('games WHERE ended>?', now - DAY), unchecked: n('games WHERE checked=0'), errors: n("logs WHERE kind='error' AND at>?", now - DAY), saveFails: store ? store.fails() : 0, database: REMOTE ? 'Neon (Postgres)' : file === ':memory:' ? 'Memory only, for testing' : 'A file on this computer' },
    };
  },
  'GET /api/admin/players'(c) {
    admin(c); const p = c.url.searchParams, from = page(p), now = Date.now(), like = '%' + String(p.get('q') || '').trim().toLowerCase().slice(0, 40).replace(/[\\%_]/g, '\\$&') + '%', held = p.get('show') === 'held';
    const by = { level: 'xp DESC', rank: 'cgames>0 DESC, crate DESC' }[p.get('show')] || 'id DESC';
    const L = all(`SELECT * FROM users WHERE key LIKE ? ESCAPE '\\' ${held ? 'AND (banUntil>? OR muteUntil>?)' : 'AND ?=?'} ORDER BY ${by}, id DESC LIMIT 51 OFFSET ?`, like, now, now, from);
    return { from, more: L.length > 50, rows: L.slice(0, 50).map(u => ({ ...pub(u), made: u.made, ...held_(u) })) };
  },
  'GET /api/admin/player'(c) {
    admin(c); const u = byName(c.url.searchParams.get('name')); if (!u) throw new Bad('No player has that username.', 404);
    const nm = id => { const u = byId(id); return u ? u.name : 'Deleted player'; };
    return { user: card(u, 20), devices: get('SELECT COUNT(*) n FROM sessions WHERE uid=? AND ends>?', u.id, Date.now()).n, reports: all('SELECT * FROM reports WHERE about=? ORDER BY id DESC LIMIT 50', u.id).map(r => ({ at: r.at, reason: REASONS[r.reason], by: nm(r.by), note: r.note, open: !!r.open })),
      history: [...all('SELECT at,text FROM logs WHERE uid=? ORDER BY id DESC LIMIT 50', u.id), ...all('SELECT * FROM audit WHERE about=? ORDER BY id DESC LIMIT 50', u.name).map(auditRow)].sort((a, b) => b.at - a.at).slice(0, 50).map(l => ({ at: l.at, text: l.text })) };
  },
  'GET /api/admin/games'(c) { admin(c); const from = page(c.url.searchParams), L = all('SELECT * FROM games ORDER BY id DESC LIMIT 51 OFFSET ?', from); return { from, more: L.length > 50, rows: L.slice(0, 50).map(fullGame) }; },
  'GET /api/admin/logs'(c) {
    admin(c); const p = c.url.searchParams, from = page(p), k = p.get('kind') || 'all', top = from + 51, any = k === 'all';
    const L = [...(k === 'admin' ? [] : all('SELECT logs.at,logs.kind,logs.text,users.name FROM logs LEFT JOIN users ON users.id=logs.uid WHERE ?=1 OR kind=? ORDER BY logs.id DESC LIMIT ?', any ? 1 : 0, k, top)), ...(any || k === 'admin' ? all('SELECT * FROM audit ORDER BY id DESC LIMIT ?', top).map(auditRow) : [])].sort((a, b) => b.at - a.at);
    return { from, more: L.length > from + 50, rows: L.slice(from, from + 50) };
  },
  async 'POST /api/admin'(c) {
    const a = admin(c), { act, id } = c.body, note = String(c.body.note || '').slice(0, 200), days = Math.max(0, Math.min(3650, Number(c.body.days) || 0)), end = days ? Date.now() + days * DAY : FOREVER;
    if (act === 'closeReport') { const r = get('SELECT about FROM reports WHERE id=?', Number(id) || 0), u = r && byId(r.about); run('UPDATE reports SET open=0 WHERE id=?', Number(id) || 0); log(a, 'closed a report', u ? u.name : '', note); return {}; }
    if (act === 'closeFlag') { const r = get('SELECT uid FROM flags WHERE id=?', Number(id) || 0), u = r && byId(r.uid); run('UPDATE flags SET open=0 WHERE id=?', Number(id) || 0); log(a, 'cleared a fair-play flag', u ? u.name : '', note); return {}; }
    if (act === 'endGame') { const n = hooks.endGame(String(id || '')); if (!n) throw new Bad('That game has already ended.'); log(a, 'stopped a game', n, note); return {}; }
    // For testing: an admin sets their own level. It never looks at a name, so nobody else's level can be changed.
    if (act === 'level') {
      const n = c.body.level, was = Ranks.level(a.xp); if (!Number.isInteger(n) || n < 1 || n > 50) throw new Bad('Pick a level from 1 to 50.');
      if (n !== was) { run('UPDATE users SET xp=? WHERE id=?', Ranks.total(n), a.id); log(a, `set their own level to ${n} (it was ${was}, with ${a.xp} XP)`, a.name, ''); }
      return { me: pub(byId(a.id)) };
    }
    const u = byName(c.body.name); if (!u) throw new Bad('No player has that username.');
    if (u.admin) throw new Bad('Admins can\'t be moderated.');
    let out = {};
    if (act === 'ban') { run('UPDATE users SET banUntil=?, banWhy=? WHERE id=?', end, note, u.id); signOutAll(u.id); run('UPDATE reports SET open=0 WHERE about=?', u.id); run('UPDATE flags SET open=0 WHERE uid=?', u.id); hooks.kick(u.id, `Your account is suspended ${until(end)}.${note ? ' Reason: ' + note : ''}`); }
    else if (act === 'unban') run("UPDATE users SET banUntil=0, banWhy='' WHERE id=?", u.id);
    else if (act === 'mute') run('UPDATE users SET muteUntil=? WHERE id=?', end, u.id);
    else if (act === 'unmute') run('UPDATE users SET muteUntil=0 WHERE id=?', u.id);
    else if (act === 'rename') { let n; do n = 'Player' + crypto.randomInt(100000, 999999); while (byName(n)); run('UPDATE users SET name=?, key=? WHERE id=?', n, n.toLowerCase(), u.id); run('UPDATE games SET wname=? WHERE w=?', n, u.id); run('UPDATE games SET bname=? WHERE b=?', n, u.id); hooks.renamed(u.id, n); out.name = n; }
    else if (act === 'recovery') { const code = newCode(); run('UPDATE users SET recover=? WHERE id=?', await hash(plainCode(code)), u.id); out.recovery = code; }
    else if (act === 'signout') { signOutAll(u.id); hooks.kick(u.id, 'You were signed out. Sign in again to carry on.'); }
    else if (act === 'reset') run("UPDATE users SET xp=0, rating=1200, rated=0, wins=0, losses=0, draws=0, crate=?, cgames=0, cwins=0, closses=0, cdraws=0, jlevel=0, jstars=0, jmap='' WHERE id=?", Ranks.START, u.id);
    else throw new Bad('Unknown action.');
    log(a, { ban: 'suspended ' + until(end), unban: 'lifted the suspension', mute: 'stopped challenges ' + until(end), unmute: 'allowed challenges again', rename: 'renamed to ' + out.name, recovery: 'issued a new recovery code', signout: 'signed out everywhere', reset: 'reset levels and rank' }[act], u.name, note);
    return out;
  },
};
const page = p => Math.max(0, Math.min(1e6, Math.floor(+p.get('from')) || 0));
const held_ = u => ({ ban: banned(u) ? until(u.banUntil) : '', mute: muted(u) ? until(u.muteUntil) : '' });
const fullGame = g => ({ ...gameRow(g), times: JSON.parse(g.times || '[]'), away: JSON.parse(g.away || '{}') });
const card = (u, n = 5) => u && ({ ...pub(u), made: u.made, banWhy: u.banWhy, ...held_(u), reports: get('SELECT COUNT(*) n FROM reports WHERE about=?', u.id).n, checks: all('SELECT * FROM checks WHERE uid=? ORDER BY at DESC LIMIT 10', u.id), games: all('SELECT * FROM games WHERE w=? OR b=? ORDER BY id DESC LIMIT ?', u.id, u.id, n).map(fullGame) });
const auditRow = l => ({ at: l.at, kind: 'admin', name: null, text: `${l.admin} ${l.act}${l.about && l.about !== l.admin ? ': ' + l.about : ''}${l.note ? '. Reason: ' + l.note : ''}` });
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
module.exports = { note, fmtErr, store, ready: () => store ? store.load() : Promise.resolve(), db, get, all, run, byId, byName, user, banned, muted, blocked, limit, saveGame, handle, hooks, sameSite, hasAdmin, adminCode };
