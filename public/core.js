/* Rookwrath chess rules. No dependencies. Used by the page, the computer player and the server. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.Core = make();
})(typeof self !== 'undefined' ? self : this, function () {
  // 0x88 board: square = rank*16 + file, rank 0 is White's back rank.
  // Pieces: 1 pawn 2 knight 3 bishop 4 rook 5 queen 6 king. White positive, Black negative.
  const L = ' pnbrqk', START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const KN = [-33, -31, -18, -14, 14, 18, 31, 33], KI = [-17, -16, -15, -1, 1, 15, 16, 17];
  const BI = [-17, -15, 15, 17], RO = [-16, -1, 1, 16];
  const DIRS = [null, null, KN, BI, RO, KI, KI];
  // Castling bits: 1 K, 2 Q, 4 k, 8 q. Moving from or to these squares clears rights.
  const CM = new Uint8Array(128).fill(15);
  CM[0] = 13; CM[4] = 12; CM[7] = 14; CM[112] = 7; CM[116] = 3; CM[119] = 11;

  // Position keys (two 32-bit halves) for repetition and the search cache.
  let seed = 20261225;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
  const Z = [new Int32Array(13 * 128), new Int32Array(13 * 128)], ZC = [[], []], ZE = [[], []];
  for (let h = 0; h < 2; h++) {
    for (let i = 0; i < Z[h].length; i++) Z[h][i] = rnd();
    for (let i = 0; i < 16; i++) ZC[h].push(rnd());
    for (let i = 0; i < 8; i++) ZE[h].push(rnd());
  }
  const ZT = [rnd(), rnd()];

  const sq = n => (n.charCodeAt(1) - 49) * 16 + n.charCodeAt(0) - 97;
  const name = s => 'abcdefgh'[s & 7] + ((s >> 4) + 1);

  // A move is one integer: from | to<<7 | promotion<<14 | flag<<17. Flags: 1 double push, 2 en passant, 3 castle.
  const mk = (f, t, p, x) => f | t << 7 | p << 14 | x << 17;
  const from = m => m & 127, to = m => m >> 7 & 127, promo = m => m >> 14 & 7, flag = m => m >> 17 & 3;
  const uci = m => name(from(m)) + name(to(m)) + (promo(m) ? L[promo(m)] : '');

  class Game {
    constructor(fen) { this.load(fen || START); }

    load(fen) {
      const p = String(fen).trim().split(/\s+/);
      const b = new Int8Array(128), rows = (p[0] || '').split('/');
      if (rows.length !== 8) throw new Error('A position needs 8 ranks');
      let wk = -1, bk = -1;
      rows.forEach((row, i) => {
        let f = 0;
        for (const c of row) {
          if (c >= '1' && c <= '8') { f += +c; continue; }
          const k = L.indexOf(c.toLowerCase());
          if (k < 1 || f > 7) throw new Error('Unreadable position');
          const s = (7 - i) * 16 + f++, w = c !== c.toLowerCase();
          b[s] = w ? k : -k;
          if (k === 6) { if ((w ? wk : bk) >= 0) throw new Error('Too many kings'); if (w) wk = s; else bk = s; }
        }
        if (f !== 8) throw new Error('A rank must have 8 squares');
      });
      if (wk < 0 || bk < 0) throw new Error('Both sides need a king');
      this.b = b; this.wk = wk; this.bk = bk;
      this.t = p[1] === 'b' ? -1 : 1;
      this.c = 0;
      for (const c of p[2] || '-') { const i = 'KQkq'.indexOf(c); if (i >= 0) this.c |= 1 << i; }
      if (b[4] !== 6) this.c &= 12; if (b[116] !== -6) this.c &= 3;
      if (b[7] !== 4) this.c &= 14; if (b[0] !== 4) this.c &= 13;
      if (b[119] !== -4) this.c &= 11; if (b[112] !== -4) this.c &= 7;
      this.e = p[3] && /^[a-h][36]$/.test(p[3]) ? sq(p[3]) : -1;
      this.h = +p[4] || 0; this.n = +p[5] || 1;
      this.u = []; this.log = [];
      this.k0 = this.k1 = 0;
      for (let s = 0; s < 128; s++) if (!(s & 136) && b[s]) this.x(b[s], s);
      this.k0 ^= ZC[0][this.c]; this.k1 ^= ZC[1][this.c];
      if (this.e >= 0) { this.k0 ^= ZE[0][this.e & 7]; this.k1 ^= ZE[1][this.e & 7]; }
      if (this.t < 0) { this.k0 ^= ZT[0]; this.k1 ^= ZT[1]; }
      this.startFen = this.fen();
      return this;
    }

    x(p, s) { const i = (p + 6) * 128 + s; this.k0 ^= Z[0][i]; this.k1 ^= Z[1][i]; }

    fen() {
      let o = '';
      for (let r = 7; r >= 0; r--) {
        let e = 0;
        for (let f = 0; f < 8; f++) {
          const p = this.b[r * 16 + f];
          if (!p) { e++; continue; }
          if (e) { o += e; e = 0; }
          o += p > 0 ? L[p].toUpperCase() : L[-p];
        }
        if (e) o += e; if (r) o += '/';
      }
      const c = ['K', 'Q', 'k', 'q'].filter((_, i) => this.c >> i & 1).join('') || '-';
      return `${o} ${this.t > 0 ? 'w' : 'b'} ${c} ${this.e >= 0 ? name(this.e) : '-'} ${this.h} ${this.n}`;
    }

    turn() { return this.t > 0 ? 'w' : 'b'; }
    at(s) { return this.b[typeof s === 'string' ? sq(s) : s]; }

    // Is square s attacked by side by (1 or -1)?
    hit(s, by) {
      const b = this.b;
      let a = s - 16 * by - 1; if (!(a & 136) && b[a] === by) return true;
      a = s - 16 * by + 1; if (!(a & 136) && b[a] === by) return true;
      for (let i = 0; i < 8; i++) {
        a = s + KN[i]; if (!(a & 136) && b[a] === 2 * by) return true;
        const d = KI[i], diag = d !== 1 && d !== -1 && d !== 16 && d !== -16;
        a = s + d;
        if (a & 136) continue;
        if (b[a] === 6 * by) return true;
        while (!(a & 136)) {
          const p = b[a] * by;
          if (p) { if (p === 5 || p === (diag ? 3 : 4)) return true; break; }
          if (b[a]) break;
          a += d;
        }
      }
      return false;
    }
    check() { return this.hit(this.t > 0 ? this.wk : this.bk, -this.t); }

    // Moves that obey piece movement but may leave the king attacked.
    pseudo(caps) {
      const b = this.b, t = this.t, o = [];
      for (let s = 0; s < 120; s++) {
        if (s & 136) { s += 7; continue; }
        const p = b[s] * t;
        if (p <= 0) continue;
        if (p === 1) {
          const last = t > 0 ? 7 : 0, home = t > 0 ? 1 : 6;
          let a = s + 16 * t;
          if (!(a & 136) && !b[a]) {
            if (a >> 4 === last) { o.push(mk(s, a, 5, 0)); if (!caps) for (const q of [4, 3, 2]) o.push(mk(s, a, q, 0)); }
            else if (!caps) {
              o.push(mk(s, a, 0, 0));
              if (s >> 4 === home && !b[a + 16 * t]) o.push(mk(s, a + 16 * t, 0, 1));
            }
          }
          for (const d of [-1, 1]) {
            a = s + 16 * t + d;
            if (a & 136) continue;
            if (b[a] * t < 0) {
              if (a >> 4 === last) for (const q of [5, 4, 3, 2]) o.push(mk(s, a, q, 0));
              else o.push(mk(s, a, 0, 0));
            } else if (a === this.e && b[a - 16 * t] === -t) o.push(mk(s, a, 0, 2));
          }
          continue;
        }
        const D = DIRS[p], slide = p > 2 && p < 6;
        for (let i = 0; i < D.length; i++) {
          let a = s + D[i];
          while (!(a & 136)) {
            const q = b[a] * t;
            if (q > 0) break;
            if (q < 0 || !caps) o.push(mk(s, a, 0, 0));
            if (q < 0 || !slide) break;
            a += D[i];
          }
        }
        if (p === 6 && !caps) {
          const K = t > 0 ? 1 : 4, Q = t > 0 ? 2 : 8;
          if (this.c & (K | Q) && !this.hit(s, -t)) {
            if (this.c & K && !b[s + 1] && !b[s + 2] && !this.hit(s + 1, -t)) o.push(mk(s, s + 2, 0, 3));
            if (this.c & Q && !b[s - 1] && !b[s - 2] && !b[s - 3] && !this.hit(s - 1, -t)) o.push(mk(s, s - 2, 0, 3));
          }
        }
      }
      return o;
    }

    make(m) {
      const b = this.b, t = this.t, f = from(m), a = to(m), g = flag(m), p = b[f];
      let cap = b[a], cs = a;
      if (g === 2) { cs = a - 16 * t; cap = b[cs]; }
      this.u.push([m, p, cap, cs, this.c, this.e, this.h, this.k0, this.k1]);
      if (cap) { this.x(cap, cs); b[cs] = 0; }
      this.x(p, f); b[f] = 0;
      const np = promo(m) ? promo(m) * t : p;
      b[a] = np; this.x(np, a);
      if (p === 6) this.wk = a; else if (p === -6) this.bk = a;
      if (g === 3) {
        const rf = a > f ? a + 1 : a - 2, rt = a > f ? a - 1 : a + 1, r = b[rf];
        b[rf] = 0; b[rt] = r; this.x(r, rf); this.x(r, rt);
      }
      const c = this.c & CM[f] & CM[a];
      if (c !== this.c) { this.k0 ^= ZC[0][this.c] ^ ZC[0][c]; this.k1 ^= ZC[1][this.c] ^ ZC[1][c]; this.c = c; }
      if (this.e >= 0) { this.k0 ^= ZE[0][this.e & 7]; this.k1 ^= ZE[1][this.e & 7]; }
      this.e = -1;
      // Record an en passant square only when an enemy pawn stands ready to use it.
      if (g === 1 && ((!(a - 1 & 136) && b[a - 1] === -t) || (!(a + 1 & 136) && b[a + 1] === -t))) {
        this.e = a - 16 * t; this.k0 ^= ZE[0][this.e & 7]; this.k1 ^= ZE[1][this.e & 7];
      }
      this.h = cap || p === t ? 0 : this.h + 1;
      if (t < 0) this.n++;
      this.t = -t; this.k0 ^= ZT[0]; this.k1 ^= ZT[1];
    }

    unmake() {
      const [m, p, cap, cs, c, e, h, k0, k1] = this.u.pop(), b = this.b, f = from(m), a = to(m);
      this.t = -this.t; if (this.t < 0) this.n--;
      b[a] = 0; b[f] = p; if (cap) b[cs] = cap;
      if (p === 6) this.wk = f; else if (p === -6) this.bk = f;
      if (flag(m) === 3) {
        const rf = a > f ? a + 1 : a - 2, rt = a > f ? a - 1 : a + 1;
        b[rf] = b[rt]; b[rt] = 0;
      }
      this.c = c; this.e = e; this.h = h; this.k0 = k0; this.k1 = k1;
    }

    // True when the side that just moved left its king attacked.
    exposed() { return this.hit(this.t > 0 ? this.bk : this.wk, this.t); }

    moves() {
      return this.pseudo(false).filter(m => { this.make(m); const ok = !this.exposed(); this.unmake(); return ok; });
    }

    san(m) {
      const p = Math.abs(this.b[from(m)]), a = to(m), cap = this.b[a] || flag(m) === 2;
      let o;
      if (flag(m) === 3) o = a > from(m) ? 'O-O' : 'O-O-O';
      else if (p === 1) o = (cap ? name(from(m))[0] + 'x' : '') + name(a) + (promo(m) ? '=' + L[promo(m)].toUpperCase() : '');
      else {
        const same = this.moves().filter(x => x !== m && to(x) === a && Math.abs(this.b[from(x)]) === p);
        let d = '';
        if (same.length) {
          const n = name(from(m));
          if (!same.some(x => (from(x) & 7) === (from(m) & 7))) d = n[0];
          else if (!same.some(x => from(x) >> 4 === from(m) >> 4)) d = n[1];
          else d = n;
        }
        o = L[p].toUpperCase() + d + (cap ? 'x' : '') + name(a);
      }
      this.make(m);
      if (this.check()) o += this.moves().length ? '+' : '#';
      this.unmake();
      return o;
    }

    // Accepts an integer move, "e2e4" / "e7e8q", or "Nf3". Returns details, or null if illegal.
    move(x) {
      const all = this.moves();
      let m;
      if (typeof x === 'number') m = all.find(v => v === x);
      else {
        const s = String(x).trim();
        m = all.find(v => uci(v) === s);
        if (m === undefined && /^[a-h][1-8][a-h][1-8]$/.test(s)) m = all.find(v => uci(v) === s + 'q');
        if (m === undefined) { const c = s.replace(/[+#?!]/g, ''); m = all.find(v => this.san(v).replace(/[+#]/g, '') === c); }
      }
      if (m === undefined) return null;
      const d = { m, uci: uci(m), san: this.san(m), from: name(from(m)), to: name(to(m)), piece: this.b[from(m)],
        capture: flag(m) === 2 ? -this.t : this.b[to(m)], castle: flag(m) === 3, promo: promo(m), color: this.turn() };
      this.make(m); d.fen = this.fen(); d.check = this.check(); this.log.push(d);
      return d;
    }
    undo() { if (!this.log.length) return null; this.unmake(); return this.log.pop(); }

    reps() {
      let n = 1;
      for (let i = this.u.length - 1, k = 0; i >= 0 && k < this.h; i--, k++)
        if (this.u[i][7] === this.k0 && this.u[i][8] === this.k1) n++;
      return n;
    }
    // Neither side can possibly give mate: bare kings, one minor piece, or bishops all on one colour.
    dead() {
      let kn = 0, bi = [0, 0];
      for (let s = 0; s < 120; s++) {
        if (s & 136) { s += 7; continue; }
        const p = Math.abs(this.b[s]);
        if (p === 1 || p === 4 || p === 5) return false;
        if (p === 2) kn++; if (p === 3) bi[(s >> 4) + s & 1]++;
      }
      return kn + bi[0] + bi[1] <= 1 || (!kn && (!bi[0] || !bi[1]));
    }
    // Can this side ever mate? Used when the opponent runs out of time.
    canWin(side) {
      let k = 0;
      for (let s = 0; s < 120; s++) { if (s & 136) { s += 7; continue; } const p = this.b[s] * side; if (p > 0 && p !== 6) k++; }
      return k > 0 && !this.dead();
    }
    // null while the game goes on, otherwise {winner: 'w'|'b'|null, why}
    over() {
      if (!this.moves().length) return this.check() ? { winner: this.t > 0 ? 'b' : 'w', why: 'checkmate' } : { winner: null, why: 'stalemate' };
      if (this.dead()) return { winner: null, why: 'not enough pieces to mate' };
      if (this.h >= 100) return { winner: null, why: 'the fifty-move rule' };
      if (this.reps() >= 3) return { winner: null, why: 'threefold repetition' };
      return null;
    }

    pgn(tags) {
      const T = Object.assign({ Event: 'Casual game', Site: 'Rookwrath', White: 'White', Black: 'Black', Result: '*' }, tags);
      if (this.startFen !== START) { T.SetUp = '1'; T.FEN = this.startFen; }
      let n = +this.startFen.split(' ')[5], o = '';
      this.log.forEach((d, i) => {
        if (d.color === 'w') o += n + '. '; else if (!i) o += n + '... ';
        o += d.san + ' '; if (d.color === 'b') n++;
      });
      return Object.entries(T).map(([k, v]) => `[${k} "${String(v).replace(/["\\]/g, '')}"]`).join('\n') + '\n\n' + o + T.Result;
    }
  }
  // Position keys after passing the turn (used by the computer player's search).
  Game.Keys = class {
    constructor(g) {
      this.k0 = g.k0 ^ ZT[0]; this.k1 = g.k1 ^ ZT[1];
      if (g.e >= 0) { this.k0 ^= ZE[0][g.e & 7]; this.k1 ^= ZE[1][g.e & 7]; }
    }
  };
  return { Game, START, sq, name, uci, from, to, promo, flag, L };
});
