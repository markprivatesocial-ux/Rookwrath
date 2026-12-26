// The coaches: answers, links, drawings and voices.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), C = require('../public/coach.js');
const me = { name: 'Ann', level: 2, toNext: 50, journey: 1, beaten: [], solved: 0, rank: '', legends: [['Vorax', 'Vorax the Dragon. Hard.']], openings: [['Sicilian Defence', 'Sharp.'], ['Queen\'s Gambit', 'A wing pawn.']] }, ask = q => C.answer(q, 'juno', me, () => 0.99).text;
test('coaches answer common questions with the right answer', () => {
  for (const [q, r] of [['how does the horse move?', /L: two squares/], ['What is a knight fork', /two things at once/], ['when can i castle', /two squares towards a rook/], ['whats stalemate??', /isn't in check/], ['how much is a queen worth', /queen nine/], ['why do I keep losing pieces', /what can take it/], ['how do i play my friend', /username/], ['how do i unlock ranked', /level five/],
    ['tell me about the sicilian', /Sicilian Defence\. Sharp/], ['what is the queens gambit', /wing pawn/], ['who is vorax', /Dragon/], ['how am i doing', /level 2.*50 XP/], ['what should i do next', /Thistle/], ['hi', /Hello, Ann/], ['thanks!', /Any time/], ['are you real', /cartoon coach/], ['can my pawn become a queen when it is promoted', /far end/], ['i lost again', /stings/], ['how do i get better', /puzzles every day/]]) assert.match(ask(q), r, q);
  for (const q of ['what is the capital of France', 'asdf qwer', '<img src=x>']) assert.equal(C.answer(q, 'juno', me).lost, true, q);
});
test('every question a coach suggests gets its own answer', () => { for (const f of C.FAQ) assert.ok(C.answer(f.q, 'bram', me, () => 0.99).text.endsWith(f.a), f.q); for (const q of C.START) assert.ok(!C.answer(q, 'rafe', me).lost, q); });
test('buttons lead to real pages, and the tutorial uses real lessons', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), n = (app.split('const LESSONS = [')[1].split('\n];')[0].match(/\{ p: /g) || []).length;
  for (const f of C.FAQ) if (f.go) assert.ok(app.includes("'" + f.go[1] + "'"), f.go[1]); for (const s of C.TOUR) assert.ok(s.x || s.les < n);
  for (const c of C.COACHES) { assert.match(C.person(c.id), /^<svg.*<\/svg>$/); assert.ok(c.yes.length > 1 && c.no.length > 1); }
});
test('every line a coach can say has been recorded', () => {
  const V = require('../public/voices.js'), app = require('../tools/lines.js')(); for (const c of C.COACHES) {
    const b = fs.readFileSync(path.join(__dirname, '../public/voices', c.id + '.bin')); let end = 0;
    for (const s of C.lines(c.id, app)) { const p = V[c.id][C.key(s)]; assert.ok(p, c.id + ' has no recording of: ' + s); assert.equal(b[p[0]], 0xff); assert.ok(p[1] > 1000); end = Math.max(end, p[0] + p[1]); }
    assert.equal(end, b.length);
  }
  for (const q of [...C.FAQ.map(f => f.q), ...C.START, 'hi', 'thanks', 'bye', 'who are you', 'zzz', 'what should i do next', 'vorax', 'sicilian']) for (const m of [me, { ...me, journey: 9, beaten: ['0'] }, { ...me, journey: 30, beaten: [1, 2, 3, 4, 5, 6, 7] }]) for (const s of C.answer(q, 'rafe', { ...m, legends: [], openings: [] }).say) if (s) assert.ok(V.rafe[C.key(s)], s);
});

test('every lesson can be finished, and the piece lessons in the number of moves they promise', t => {
  const { Game, uci, to } = require('../public/core.js'), app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), L = eval('[' + app.split('const LESSONS = [')[1].split('\n];')[0] + ']');
  const left = g => g.b.filter((p, s) => !(s & 136) && p < 0 && p !== -6).length, legal = g => g.moves().filter(m => Math.abs(g.b[to(m)]) !== 6);
  L.forEach((l, i) => {
    const fen = l.f.includes(' ') ? l.f : l.f + ' w - - 0 1', g0 = new Game(fen);
    if (l.goal !== 'take') { const ok = legal(g0).map(uci).filter(u => { const g = new Game(fen), d = g.move(u); return l.goal === 'mate' ? g.over() && g.over().why === 'checkmate' : l.goal(d); }); t.diagnostic(l.t + ': ' + ok.join(' ')); return assert.ok(ok.length, l.t); }
    assert.ok(!g0.check(), l.t + ' starts in check');
    let level = [[fen, []]], n = 0, found = null; const seen = new Set();
    while (!found && n++ < l.n + 1) { const next = []; for (const [f, way] of level) for (const u of legal(new Game(f)).map(uci)) { const g = new Game(f), d = g.move(u), h = d.fen.replace(' b ', ' w ').replace(/ [a-h]6 /, ' - '), k = h.split(' ')[0]; if (seen.has(k)) continue; seen.add(k); if (!left(new Game(h))) { found = [...way, u]; break; } next.push([h, [...way, u]]); } level = next; }
    t.diagnostic(l.t + ': ' + (found || []).join(' ')); assert.equal(found && found.length, l.n, l.t);
  });
});
