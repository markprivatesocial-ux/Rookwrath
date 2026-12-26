// Plays an engine user against a casual player and judges both the way the site does. Run by the fairplay-*.test.js files.
const test = require('node:test'), assert = require('node:assert');
const { Game } = require('../public/core.js'), Engine = require('../public/engine.js'), FP = require('../fairplay.js');
module.exports = seed => {
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  function game(engineSide, casual) {
    const g = new Game(), times = [];
    while (!g.over() && g.log.length < 90) { const e = g.turn() === engineSide; g.move(e && g.log.length > 5 ? Engine.think(g, { ms: 60, min: 5 }).uci : Engine.choose(g, casual, rnd).uci); times.push(e ? 3000 + rnd() * 1200 : 500 + rnd() * rnd() * 20000); }
    return { moves: g.log.map(d => d.uci), times };
  }
  const evals = (moves, ms = 40) => { const g = new Game(), o = []; for (let i = 0; i <= moves.length; i++) { if (i >= FP.SKIP) o[i] = FP.look(Engine, g, ms); if (i < moves.length) g.move(moves[i]); } return o; };
  test('fair play ' + seed + ' tells engine play from ordinary play', t => {
    const cheat = [], honest = [];
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 'b' : 'w', o = side === 'w' ? 'b' : 'w', g = game(side, 3), ev = evals(g.moves, i < 2 ? 40 : 1); // the last two games are checked as if by a very slow server
      cheat.push(FP.judge(ev, g.moves, g.times, [], side)); honest.push(FP.judge(ev, g.moves, g.times, [], o));
    }
    const show = r => `${r.n}m best ${Math.round(r.best * 100)}% loss ${Math.round(r.loss)} pts ${r.points}`;
    t.diagnostic('engine: ' + cheat.map(show).join(' | ')); t.diagnostic('ordinary: ' + honest.map(show).join(' | '));
    // A quiet drawn game can slip through. Accounts are judged on several games, so one miss in a batch is fine; accusing anyone honest is not.
    const long = cheat.filter(r => r.n >= FP.MIN_MOVES); assert.ok(long.filter(r => r.points < FP.SUSPECT).length <= 1);
    // One honest game in about forty looks odd by chance, so what matters is that the account is never flagged for it.
    assert.ok(!FP.habit(honest.filter(r => r.points >= FP.SUSPECT).length, honest.length));
  });
};
