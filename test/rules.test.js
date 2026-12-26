const { Game } = require('../public/core.js'), test = require('node:test'), assert = require('node:assert');
const perft = (g, d) => { if (!d) return 1; let n = 0; for (const m of g.pseudo(false)) { g.make(m); if (!g.exposed()) n += perft(g, d - 1); g.unmake(); } return n; };
// Published move counts for standard test positions.
for (const [fen, d, n] of [
  ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 197281],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674624],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422333],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
]) test('move count ' + fen, () => { const g = new Game(fen); assert.equal(perft(g, d), n); assert.equal(g.fen(), new Game(fen).fen()); });
const play = (s, f) => { const g = new Game(f); for (const m of s.split(' ')) assert.ok(g.move(m), m); return g; };
test('fool\'s mate', () => { const g = play('f3 e5 g4 Qh4'); assert.deepEqual(g.over(), { winner: 'b', why: 'checkmate' }); assert.equal(g.log[3].san, 'Qh4#'); });
test('stalemate', () => assert.equal(play('Qg6', '7k/8/8/6Q1/8/8/8/K7 w - - 0 1').over()?.why ?? new Game('7k/5Q2/8/8/8/8/8/K7 b - - 0 1').over().why, 'stalemate'));
test('threefold', () => { const g = play('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1'); assert.equal(g.over(), null); g.move('Ng8'); assert.equal(g.over().why, 'threefold repetition'); });
test('bare kings', () => assert.equal(new Game('8/8/4k3/8/8/4K3/8/8 w - - 0 1').over().why, 'not enough pieces to mate'));
test('en passant', () => { const g = play('e4 a6 e5 d5 exd6'); assert.equal(g.at('d5'), 0); g.undo(); assert.equal(g.at('d5'), -1); });
test('keys restore', () => { const g = play('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6'); const a = new Game(g.fen()); assert.equal(a.k0, g.k0); assert.equal(a.k1, g.k1); });
test('illegal refused', () => { const g = new Game(); assert.equal(g.move('e2e5'), null); assert.equal(g.move('Ke2'), null); });
test('disambiguation', () => assert.equal(new Game('4k3/8/8/8/8/8/4K3/R6R w - - 0 1').move('a1d1').san, 'Rad1'));
