/* Levels and ranks. Used by both the page and the server, so they always agree. Change the numbers here. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.Ranks = make();
})(typeof self !== 'undefined' ? self : this, function () {
  // Eight ranks. at = the rank points where each one starts. Everyone begins competitive on START points.
  const RANKS = [
    { n: 'Pawn', at: 0, bg: '#5d7a72' }, { n: 'Knight', at: 1040, bg: '#5fa98c' }, { n: 'Bishop', at: 1120, bg: '#3f6f8c' }, { n: 'Rook', at: 1200, bg: '#2b7f86' },
    { n: 'Queen', at: 1300, bg: '#c96f3a' }, { n: 'King', at: 1420, bg: '#d8523a' }, { n: 'Stormlord', at: 1560, bg: '#1c3d52' }, { n: 'Rookwrath', at: 1720, bg: '#f5d547' },
  ];
  const START = 1000, UNLOCK = 5; // level needed for competitive
  const WIN = { online: 100, comp: 150, bot: [20, 30, 40, 50, 60, 70, 80] }; // XP for a win
  const BOT_DAY = 500, PAIR_DAY = 5; // most bot XP an account gets a day, and how many games a day against one person can give XP
  // Level 2 needs 100 XP, then 200 more for level 3, 300 more for level 4 and so on.
  const total = level => 50 * level * (level - 1);
  const level = xp => Math.floor((1 + Math.sqrt(1 + (Math.max(0, xp) * 4) / 50)) / 2);
  const rank = pts => { let i = RANKS.length - 1; while (i > 0 && pts < RANKS[i].at) i--; return i; };
  // Balanced matches: how far apart two players' points may be, given how long the longer-waiting one has waited.
  const gap = (ms, step = 10000) => ms >= step * 6 ? Infinity : 100 + 75 * Math.floor(ms / step);
  // Journey: mate in how many moves on each level, and the XP for beating it the first time. Every tenth level is a big one.
  const kind = l => l % 10 === 0 ? (l >= 20 ? 3 : 2) : l % 5 === 0 || (l > 30 && l % 2 === 0) || (l > 100 && l % 3 === 0) ? 2 : 1;
  const TREK = [0, 10, 20, 40];
  return { kind, TREK, RANKS, START, UNLOCK, WIN, BOT_DAY, PAIR_DAY, total, level, rank, gap };
});
