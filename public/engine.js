/* Rookwrath computer player: alpha-beta search with a hash table. Runs in a Web Worker so the page stays smooth. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(require('./core.js'));
  else root.Engine = make(root.Core);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  const { Game, from, to, promo, flag, uci } = Core;
  const MATE = 30000, VM = [0, 100, 325, 335, 500, 975, 0], VE = [0, 125, 300, 325, 540, 960, 0], PH = [0, 0, 1, 1, 2, 4, 0];

  // Piece-square bonuses, middlegame and endgame, from White's side.
  const PM = [], PE = [];
  for (let p = 0; p < 7; p++) {
    PM.push(new Int16Array(128)); PE.push(new Int16Array(128));
    for (let s = 0; s < 128; s++) {
      if (s & 136) continue;
      const r = s >> 4, f = s & 7, c = Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5));
      let m = 0, e = 0;
      if (p === 1) {
        m = [0, 0, 3, 8, 18, 36, 70, 0][r]; e = [0, 0, 5, 14, 30, 58, 100, 0][r];
        if (f === 3 || f === 4) m += [0, -20, 8, 24, 14, 0, 0, 0][r];
        else if (f === 2 || f === 5) m += [0, 0, 2, 8, 4, 0, 0, 0][r]; else m -= 3;
      } else if (p === 2) { m = 28 - 17 * c - (r === 0 ? 8 : 0) + (r > 3 && r < 6 ? 8 : 0); e = 18 - 13 * c; }
      else if (p === 3) { m = 14 - 7 * c - (r === 0 ? 10 : 0); e = 8 - 5 * c; if (r === 1 && (f === 1 || f === 6)) m += 14; }
      else if (p === 4) { m = (r === 6 ? 22 : 0) + (f === 3 || f === 4 ? 8 : 0) - (r > 0 && r < 6 ? 5 : 0); e = r === 6 ? 14 : 0; }
      else if (p === 5) { m = r === 0 ? 0 : 4 - 3 * c; e = 18 - 10 * c; }
      else if (p === 6) { m = r === 0 ? [18, 28, 14, -14, -6, -14, 34, 22][f] : -22 * r - 8; e = 34 - 20 * c; }
      PM[p][s] = m; PE[p][s] = e;
    }
  }
  const PASS = [0, 5, 10, 22, 45, 80, 130, 0], KN = [-33, -31, -18, -14, 14, 18, 31, 33], BI = [-17, -15, 15, 17], RO = [-16, -1, 1, 16];
  const wp = new Int8Array(10), bp = new Int8Array(10), wmin = new Int8Array(10), bmax = new Int8Array(10);

  // Score in hundredths of a pawn for the side to move.
  function evaluate(g) {
    const b = g.b;
    let mg = 0, eg = 0, ph = 0, wb = 0, bb = 0;
    wp.fill(0); bp.fill(0); wmin.fill(7); bmax.fill(0);
    for (let s = 0; s < 120; s++) {
      if (s & 136) { s += 7; continue; }
      if (b[s] === 1) { const f = (s & 7) + 1; wp[f]++; if (s >> 4 < wmin[f]) wmin[f] = s >> 4; }
      else if (b[s] === -1) { const f = (s & 7) + 1; bp[f]++; if (s >> 4 > bmax[f]) bmax[f] = s >> 4; }
    }
    for (let s = 0; s < 120; s++) {
      if (s & 136) { s += 7; continue; }
      const q = b[s]; if (!q) continue;
      const w = q > 0, p = w ? q : -q, k = w ? 1 : -1, z = w ? s : s ^ 112, f = (s & 7) + 1, r = z >> 4;
      let m = VM[p] + PM[p][z], e = VE[p] + PE[p][z];
      ph += PH[p];
      if (p === 1) {
        const own = w ? wp : bp;
        if (own[f] > 1) { m -= 8; e -= 14; }
        if (!own[f - 1] && !own[f + 1]) { m -= 12; e -= 12; }
        const R = s >> 4;
        const free = w ? !(bp[f - 1] && bmax[f - 1] > R) && !(bp[f] && bmax[f] > R) && !(bp[f + 1] && bmax[f + 1] > R)
          : !(wp[f - 1] && wmin[f - 1] < R) && !(wp[f] && wmin[f] < R) && !(wp[f + 1] && wmin[f + 1] < R);
        if (free) { m += PASS[r] >> 1; e += PASS[r]; }
      } else if (p === 2) { let n = 0; for (let i = 0; i < 8; i++) { const a = s + KN[i]; if (!(a & 136) && b[a] * k <= 0) n++; } m += 4 * (n - 4); e += 3 * (n - 4); }
      else if (p === 3 || p === 4) {
        const D = p === 3 ? BI : RO; let n = 0;
        for (let i = 0; i < 4; i++) { let a = s + D[i]; while (!(a & 136)) { if (b[a] * k > 0) break; n++; if (b[a]) break; a += D[i]; } }
        if (p === 3) { m += 4 * (n - 6); e += 4 * (n - 6); if (w) wb++; else bb++; }
        else { m += 2 * (n - 7); e += 4 * (n - 7); if (!(w ? wp : bp)[f]) m += (w ? bp : wp)[f] ? 10 : 22; }
      } else if (p === 6) {
        const own = w ? wp : bp, opp = w ? bp : wp;
        for (let x = Math.max(1, f - 1); x <= Math.min(8, f + 1); x++) { if (!own[x]) m -= 18; if (!opp[x]) m -= 10; }
        for (let d = 15; d <= 17; d++) { const a = s + d * k; if (!(a & 136) && b[a] === k) m += 9; }
      }
      mg += m * k; eg += e * k;
    }
    if (wb > 1) { mg += 28; eg += 45; } if (bb > 1) { mg -= 28; eg -= 45; }
    if (ph > 24) ph = 24;
    let v = (mg * ph + eg * (24 - ph)) / 24;
    // With few pieces left, push the losing king to the edge and bring ours closer.
    if (ph <= 8 && Math.abs(v) > 350) {
      const win = v > 0 ? g.wk : g.bk, lose = v > 0 ? g.bk : g.wk;
      const c = Math.max(Math.abs((lose & 7) - 3.5), Math.abs((lose >> 4) - 3.5));
      const d = Math.abs((win & 7) - (lose & 7)) + Math.abs((win >> 4) - (lose >> 4));
      v += (v > 0 ? 1 : -1) * (c * 16 + (14 - d) * 6);
    }
    return Math.round(v * g.t) + 8;
  }

  const N = 1 << 19, K1 = new Int32Array(N), K2 = new Int32Array(N), TM = new Int32Array(N), TS = new Int16Array(N), TD = new Int8Array(N), TF = new Uint8Array(N);
  const hist = new Int32Array(13 * 128), kill = Array.from({ length: 128 }, () => [0, 0]);
  let nodes = 0, stopAt = 0, stopped = false;
  const clear = () => { K1.fill(0); K2.fill(0); TF.fill(0); hist.fill(0); };

  function order(g, ms, best, ply) {
    const b = g.b, k = kill[ply] || [0, 0], sc = new Array(ms.length);
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i], v = Math.abs(b[to(m)]), p = Math.abs(b[from(m)]);
      sc[i] = m === best ? 1e9 : v || flag(m) === 2 ? 1e8 + (v || 1) * 100 - p : promo(m) === 5 ? 9e7 : m === k[0] ? 8e7 : m === k[1] ? 7e7 : hist[(b[from(m)] + 6) * 128 + to(m)];
    }
    return sc;
  }
  const pick = (ms, sc, i) => {
    let j = i; for (let x = i + 1; x < ms.length; x++) if (sc[x] > sc[j]) j = x;
    if (j !== i) { const m = ms[i], s = sc[i]; ms[i] = ms[j]; sc[i] = sc[j]; ms[j] = m; sc[j] = s; }
    return ms[i];
  };

  function quiet(g, a, b, ply) {
    nodes++;
    const chk = ply < 90 && g.check();
    let best = -MATE + ply;
    if (!chk) { best = evaluate(g); if (best >= b || ply > 100) return best; if (best > a) a = best; }
    const stand = best, ms = g.pseudo(!chk), sc = order(g, ms, 0, 127);
    for (let i = 0; i < ms.length; i++) {
      const m = pick(ms, sc, i);
      if (!chk && !promo(m) && stand + VE[Math.abs(g.b[to(m)]) || 1] + 200 < a) continue;
      g.make(m);
      if (g.exposed()) { g.unmake(); continue; }
      const v = -quiet(g, -b, -a, ply + 1);
      g.unmake();
      if (v > best) { best = v; if (v > a) a = v; if (a >= b) break; }
    }
    return best;
  }

  function repeated(g) { for (let i = g.u.length - 2, k = 2; i >= 0 && k <= g.h; i -= 2, k += 2) if (g.u[i][7] === g.k0 && g.u[i][8] === g.k1) return true; return false; }

  function search(g, d, a, b, ply, nul) {
    if (ply && (g.h >= 100 || repeated(g))) return 0;
    const chk = g.check(); if (chk) d++;
    if (d <= 0) return quiet(g, a, b, ply);
    if (!(++nodes & 1023) && Date.now() > stopAt) stopped = true;
    if (stopped || ply > 90) return 0;
    const ix = g.k0 & N - 1, hitT = TF[ix] && K1[ix] === g.k0 && K2[ix] === g.k1, tm = hitT ? TM[ix] : 0, a0 = a;
    if (hitT && ply && TD[ix] >= d) {
      let s = TS[ix]; if (s > MATE - 200) s -= ply; else if (s < 200 - MATE) s += ply;
      if (TF[ix] === 1 || (TF[ix] === 2 && s >= b) || (TF[ix] === 3 && s <= a)) return s;
    }
    if (nul && !chk && d >= 3 && ply && b < MATE - 200) {
      let big = false; for (let s = 0; s < 120 && !big; s++) { if (s & 136) { s += 7; continue; } const p = g.b[s] * g.t; big = p > 1 && p < 6; }
      if (big && evaluate(g) >= b) {
        const e = g.e, x0 = g.k0, x1 = g.k1, h = g.h;
        // A pass move: flip the turn by loading matching keys through the public helper.
        g.pass(); const v = -search(g, d - 3, -b, -b + 1, ply + 1, false); g.unpass(e, x0, x1, h);
        if (stopped) return 0; if (v >= b) return b;
      }
    }
    const ms = g.pseudo(false), sc = order(g, ms, tm, ply);
    let best = -MATE, bm = 0, n = 0;
    for (let i = 0; i < ms.length; i++) {
      const m = pick(ms, sc, i), cap = g.b[to(m)] || promo(m) || flag(m) === 2, pc = g.b[from(m)];
      g.make(m);
      if (g.exposed()) { g.unmake(); continue; }
      n++;
      let v;
      if (n === 1) v = -search(g, d - 1, -b, -a, ply + 1, true);
      else {
        const r = d >= 3 && n > 4 && !cap && !chk ? (n > 14 ? 2 : 1) : 0;
        v = -search(g, d - 1 - r, -a - 1, -a, ply + 1, true);
        if (v > a && (r || v < b)) v = -search(g, d - 1, -b, -a, ply + 1, true);
      }
      g.unmake();
      if (stopped) return 0;
      if (v > best) {
        best = v; bm = m;
        if (v > a) a = v;
        if (a >= b) {
          if (!cap) { const k = kill[ply]; if (k[0] !== m) { k[1] = k[0]; k[0] = m; } hist[(pc + 6) * 128 + to(m)] += d * d; }
          break;
        }
      }
    }
    if (!n) return chk ? -MATE + ply : 0;
    let s = best; if (s > MATE - 200) s += ply; else if (s < 200 - MATE) s -= ply;
    K1[ix] = g.k0; K2[ix] = g.k1; TM[ix] = bm; TS[ix] = s; TD[ix] = d; TF[ix] = best >= b ? 2 : best > a0 ? 1 : 3;
    return best;
  }

  Game.prototype.pass = function () {
    // Same key changes that make() applies when the turn passes and en passant lapses.
    const p = new Game.Keys(this); this.k0 = p.k0; this.k1 = p.k1; this.e = -1; this.t = -this.t; this.h = 0; this.u.push([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  };
  Game.prototype.unpass = function (e, a, b, h) { this.u.pop(); this.t = -this.t; this.e = e; this.k0 = a; this.k1 = b; this.h = h; };

  // Best move for the side to move. Score is from that side's view; mates are near +/-30000.
  function think(g, o) {
    const ms = g.moves(); if (!ms.length) return null;
    const end = Date.now() + (o.ms || 1e9); stopAt = o.min ? end + o.ms * 30 : end; stopped = false; nodes = 0;
    for (const k of kill) k[0] = k[1] = 0;
    for (let i = 0; i < hist.length; i++) hist[i] >>= 3;
    let r = { m: ms[0], score: 0, depth: 0 };
    for (let d = 1; d <= (o.depth || 40); d++) {
      if (o.min && d > o.min) { stopAt = end; if (Date.now() >= end) break; } // up to this depth, time is only a safety limit
      const s = search(g, d, -MATE, MATE, 0, false);
      if (stopped) break;
      const ix = g.k0 & N - 1, m = K1[ix] === g.k0 && K2[ix] === g.k1 ? TM[ix] : 0;
      if (ms.includes(m)) r = { m, score: s, depth: d };
      if (Math.abs(s) > MATE - 100 && MATE - Math.abs(s) <= d) break;
      if (ms.length === 1 && !o.full) break;
      if (o.ms && !(d < o.min) && Date.now() > end - o.ms * 0.45) break;
    }
    r.uci = uci(r.m); r.nodes = nodes;
    return r;
  }

  // The seven legends. Weaker ones look less far ahead, misjudge moves and sometimes play on a whim.
  const LEVELS = [
    { depth: 1, noise: 200, whim: 0.35 }, { depth: 1, noise: 110, whim: 0.14 }, { depth: 2, noise: 70, whim: 0.05 },
    { depth: 2, noise: 25, whim: 0 }, { depth: 3, noise: 10, whim: 0 }, { depth: 5, ms: 500 }, { ms: 1800 },
  ];
  function choose(g, level, rnd) {
    const L = LEVELS[level], ms = g.moves(); rnd = rnd || Math.random;
    if (!ms.length) return null;
    if (!L.noise) return think(g, L);
    if (rnd() < L.whim) { const m = ms[Math.floor(rnd() * ms.length)]; return { m, uci: uci(m), score: 0 }; }
    stopAt = Infinity; stopped = false;
    let best = null;
    for (const m of ms) {
      g.make(m);
      let s = -search(g, L.depth - 1, -MATE, MATE, 1, false);
      if (g.reps() > 1) s = Math.min(s, 0);
      g.unmake();
      if (Math.abs(s) < MATE - 200) s += (rnd() + rnd() - 1) * L.noise;
      if (!best || s > best.score) best = { m, uci: uci(m), score: Math.round(s) };
    }
    return best;
  }
  return { think, choose, evaluate, LEVELS, MATE, clear };
});

// Worker side: receives {id, cmd, fen, moves, ...} and answers {id, ...}.
if (typeof importScripts === 'function' && typeof document === 'undefined') {
  self.onmessage = e => {
    const q = e.data, g = new Core.Game(q.fen);
    for (const m of q.moves || []) g.move(m);
    if (q.cmd === 'play') { const r = Engine.choose(g, q.level); self.postMessage({ id: q.id, uci: r && r.uci, score: r && r.score }); }
    else { const r = Engine.think(g, { ms: q.ms, depth: q.depth, full: true }); self.postMessage({ id: q.id, uci: r && r.uci, score: r && r.score, depth: r && r.depth }); }
  };
}
