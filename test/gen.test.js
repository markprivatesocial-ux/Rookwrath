// Checks that endless puzzles are sound: exactly one first move, and mate in exactly the stated number.
const test = require('node:test'), assert = require('node:assert');
const { Game } = require('../public/core.js'), Gen = require('../public/gen.js');
let s = 7; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
for (const [n, count] of [[1, 12], [2, 10], [3, 6]]) test(`endless mate in ${n}`, t => {
  const seen = new Set(), t0 = Date.now(); let slow = 0;
  for (let i = 0; i < count; i++) {
    const t1 = Date.now(), [fen, line] = Gen.create(n, rnd), g = new Game(fen), ms = line.split(' ');
    slow = Math.max(slow, Date.now() - t1); seen.add(fen);
    assert.equal(ms.length, 2 * n - 1);
    assert.equal(Gen.winners(g, n, 9).length, 1);
    if (n > 1) assert.equal(Gen.winners(g, n - 1, 9).length, 0);
    for (const m of ms) assert.ok(g.move(m), m);
    assert.equal(g.over().why, 'checkmate');
  }
  assert.equal(seen.size, count);
  t.diagnostic(`average ${Math.round((Date.now() - t0) / count)} ms, slowest ${slow} ms`);
});
