// Checks the lessons, openings and puzzles against the rules.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const Core = require('../public/core.js'), { Game, to, from } = Core;
const src = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const { LESSONS, OPEN, NAMES } = new Function(cut('const OPEN', 'const opening') + cut('const LESSONS', '/* ---------- Sound') + 'return {LESSONS,OPEN,NAMES}')();
global.self = {}; require('../public/puzzles.js');
test('openings are legal', () => { for (const s of [...OPEN.map(o => o[1] + ' ' + o[3]), ...NAMES.map(n => n[0])]) { const g = new Game(); for (const m of s.split(' ')) assert.ok(g.move(m), s + ' @ ' + m); } });
for (const L of LESSONS) test('lesson: ' + L.t, () => {
  const g0 = new Game(L.f.includes(' ') ? L.f : L.f + ' w - - 0 1');
  if (L.goal !== 'take') { const ok = g0.moves().some(m => { const d = g0.move(m), r = L.goal === 'mate' ? g0.over()?.why === 'checkmate' : L.goal(d); g0.undo(); return r; }); return assert.ok(ok); }
  let q = [g0.fen()], seen = new Set(q), n = 0;
  while (q.length) { n++; const nx = [];
    for (const f of q) { const g = new Game(f); for (const m of g.moves()) { if (Math.abs(g.b[to(m)]) === 6) continue; const d = g.move(m); g.undo(); const h = d.fen.replace(' b ', ' w ').replace(/ [a-h]6 /, ' - ').replace(/\d+ \d+$/, '0 1'); if (seen.has(h)) continue; seen.add(h); if (!/[pnbrq]/.test(h.split(' ')[0])) { assert.equal(n, L.n); return; } nx.push(h); } }
    q = nx; assert.ok(n < 9 && seen.size < 60000, 'too long'); }
  assert.fail('cannot be solved');
});
test('puzzles end in mate', () => { for (const n of [1, 2, 3]) for (const [f, l] of self.PUZZLES[n]) { const g = new Game(f), ms = l.split(' '); assert.equal(ms.length, 2 * n - 1); for (const m of ms) assert.ok(g.move(m)); assert.equal(g.over().why, 'checkmate'); } });
