/* Endless puzzles: the computer plays quick lopsided games against itself and keeps positions with exactly one
   first move that forces mate. Every puzzle is proven by checking all replies, not just by the engine's opinion. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./core.js'), require('./engine.js'));
  else root.Gen = make(root.Core, root.Engine);
})(typeof self !== 'undefined' ? self : this, function (Core, Engine) {
  const { Game, uci } = Core;

  // The defender is to move. Does every reply lose within n more attacking moves?
  function holds(g, n) {
    if (n === 0 && !g.check()) return false;
    const r = g.moves();
    if (!r.length) return g.check();
    if (n === 0) return false;
    for (const m of r) { g.make(m); const lost = winners(g, n, 1).length > 0; g.unmake(); if (!lost) return false; }
    return true;
  }
  // Moves that force mate within n, stopping once max have been found.
  function winners(g, n, max) {
    const o = [];
    for (const m of g.moves()) { g.make(m); const ok = holds(g, n - 1); g.unmake(); if (ok) { o.push(m); if (o.length >= max) break; } }
    return o;
  }
  // Quickest mating move for the attacker, and the longest defence for the other side.
  function attack(g, n) { for (let k = 1; k <= n; k++) { const w = winners(g, k, 1); if (w.length) return uci(w[0]); } return null; }
  function defend(g, n) {
    let best = null, most = -1;
    for (const m of g.moves()) {
      g.make(m); let k = 1; while (k < n && !winners(g, k, 1).length) k++; g.unmake();
      if (k > most) { most = k; best = m; }
    }
    return best === null ? null : uci(best);
  }

  // Returns [position, solution] if this is a sound mate in exactly n with one first move, otherwise null.
  function prove(fen, n) {
    const g = new Game(fen);
    if (n > 1 && winners(g, n - 1, 1).length) return null;
    const w = winners(g, n, 2);
    if (w.length !== 1) return null;
    const line = [uci(w[0])]; g.move(w[0]);
    for (let left = n - 1; left > 0; left--) {
      const d = defend(g, left); line.push(d); g.move(d);
      const a = attack(g, left); line.push(a); g.move(a);
      if (g.over()) break;
    }
    const o = g.over();
    return line.length === 2 * n - 1 && o && o.why === 'checkmate' ? [fen, line.join(' ')] : null;
  }

  function create(n, rnd) {
    rnd = rnd || Math.random;
    for (;;) {
      const g = new Game(), strong = rnd() < 0.5 ? 1 : -1;
      for (let ply = 0; ply < 140 && !g.over(); ply++) {
        if (ply > 13 && g.t === strong && Engine.evaluate(g) > 150) {
          const s = n === 1 ? 0 : Engine.think(g, { depth: 2 * n - 1, full: true }).score;
          if (n === 1 || s === Engine.MATE - (2 * n - 1)) { const p = prove(g.fen(), n); if (p) return p; }
        }
        g.move(Engine.choose(g, g.t === strong ? 3 : ply < 10 ? 1 : 0, rnd).m);
      }
    }
  }
  return { holds, winners, attack, defend, prove, create };
});

if (typeof importScripts === 'function' && typeof document === 'undefined') {
  const other = self.onmessage;
  self.onmessage = e => { if (e.data.cmd === 'puzzle') self.postMessage({ id: e.data.id, puzzle: Gen.create(e.data.n) }); else other(e); };
}
