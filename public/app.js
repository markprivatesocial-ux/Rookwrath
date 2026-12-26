/* The page: board, games against legends, live games, puzzles, lessons and review. */
{
const { Game, sq, name: sqName, uci, from, to, promo, START } = Core;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const PN = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
const piece = (p, cls = '') => `<svg class="${p > 0 ? 'w' : 'b'} ${cls}" aria-hidden="true"><use href="#p${Math.abs(p)}"/></svg>`;
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Saved in this browser only ---------- */
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('chess.' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('chess.' + k, JSON.stringify(v)); } catch { /* storage is off: carry on without it */ } },
};
const pref = Object.assign({ level: 0, color: 'w', time: '0+0', live: '5+0', name: '', sound: true, foe: 'bot', pn: 1 }, store.get('pref', {}));
const keep = () => store.set('pref', pref);
const beaten = store.get('beaten', {});
const solved = new Set(store.get('solved', []));
const learnt = new Set(store.get('learnt', []));

/* ---------- The seven legends ---------- */
const S1 = '#fff6e0', S2 = '#f2674f', S3 = '#1d2145', S4 = '#4a94dc', S5 = '#a3adcb', S6 = '#f08a3c', S7 = '#4a5278', S8 = '#ffc72e';
// Each face is a list of [path, colour, mirrored?] on a 100 x 110 shield.
const LEGENDS = [
  { n: 'Thistle', k: 'the Hare', bg: '#8fd0f2', d: 'Just learning. Moves on a whim and leaves pieces hanging.', f: [
    ['M42 50C30 38 24 14 33 9c9-1 14 18 15 38z', S1, 1], ['M41 42c-6-9-9-22-6-27 5 3 8 14 9 26z', '#d98a86', 1], ['M50 40c17 0 25 12 25 25 0 16-11 27-25 27S25 81 25 65c0-13 8-25 25-25z', S1], ['M50 70c8 0 13 5 13 11s-6 10-13 10-13-4-13-10 5-11 13-11z', '#fff'], ['M33 60a4 4.600 0 108 0 4 4.600 0 10-8 0', S3, 1], ['M46 71h8l-4 5z', S2], ['M47 81h6v7h-6z', '#fff'], ['M49.600 76h.8v12h-.8z', '#b99']] },
  { n: 'Ember', k: 'the Fox', bg: '#fff3d6', d: 'Quick and greedy. Grabs a piece, then forgets you get a turn.', f: [
    ['M50 34L20 12l2 40c2 10 14 22 28 40z', S6, 1], ['M25 20l14 14-13 8z', S3, 1], ['M22 53c8 0 16 4 21 14l7 25C36 76 25 66 22 53z', '#fff', 1], ['M31 50l12 6-8 4z', S3, 1], ['M50 34l-9 16 9 24z', '#c9562a'], ['M43 84h14l-7 9z', S3]] },
  { n: 'Grudge', k: 'the Boar', bg: '#4a94dc', d: 'Charges straight ahead. Sees your reply but not much past it.', f: [
    ['M34 26L18 20l4 22z', S5, 1], ['M50 18c20 0 30 16 30 36 0 22-12 38-30 38S20 76 20 54c0-20 10-36 30-36z', S7], ['M44 14h12l6 26-12 8-12-8z', S3], ['M29 48l15 6-10 5z', S2, 1], ['M50 58c12 0 17 7 17 15s-6 13-17 13-17-5-17-13 5-15 17-15z', S5], ['M41 71a3 4 0 106 0 3 4 0 10-6 0', S3, 1], ['M35 82c-9-2-12-10-10-20 3 7 7 10 13 12z', S1, 1]] },
  { n: 'Morrow', k: 'the Raven', bg: '#ffc72e', d: 'Patient and careful. Loose pieces do not last long.', f: [
    ['M50 14C28 14 18 32 20 52c1 14 8 26 14 38l6-12 10 14z', S3, 1], ['M50 14l-7-6 1 9-10-3 6 8z', S3, 1], ['M28 46c6-6 14-5 18 1-5 5-13 5-18-1z', S1, 1], ['M35 46a3 3 0 106 0 3 3 0 10-6 0', S2, 1], ['M50 44l10 12-10 34-10-34z', S5], ['M50 44l10 12-10 34z', S7]] },
  { n: 'Harrow', k: 'the Wolf', bg: '#2b5a9e', d: 'Looks a few moves ahead and rarely slips.', f: [
    ['M50 28L24 8l-2 28-10 16 12 4-4 14 14 2 16 22z', S5, 1], ['M27 17l12 14-14 8z', S4, 1], ['M50 28l-8 24-14 4 12 16 10 22z', '#d9cbc7', 1], ['M28 47l15 6-9 5z', S2, 1], ['M50 30l-7 24 7 26 7-26z', S7], ['M42 80h16l-8 10z', S3]] },
  { n: 'Aurel', k: 'the Lion', bg: '#8fd0f2', d: 'Deep tactics and no free gifts.', f: [
    ['M50 4L38 14 24 10l-2 14L8 30l6 13-9 12 11 8-2 14 14 2 5 13 13-3 4 7z', '#a8481d', 1], ['M50 22c18 0 26 13 26 31S66 88 50 88 24 71 24 53s8-31 26-31z', S8], ['M32 50l13 5-9 5z', S3, 1], ['M50 62c10 0 15 6 15 12s-6 12-15 12-15-6-15-12 5-12 15-12z', '#fbe3b5'], ['M43 62h14l-7 9z', S3], ['M49.300 70h1.400v10h-1.400z', S3], ['M44 28l6 14 6-14 2 24H42z', '#d9943a']] },
  { n: 'Vorax', k: 'the Dragon', bg: S3, d: 'Thinks as far ahead as your device can manage. Good luck.', f: [
    ['M36 30C22 26 14 16 16 3c6 10 14 14 26 17z', S1, 1], ['M24 44L6 38l10 14-8 10 18-2z', S4, 1], ['M50 16L32 28 24 48l8 18 6 20 12 10z', S2, 1], ['M50 16l-7 14 7 40 7-40z', '#ff9270'], ['M29 46l16 7-4 6-9-4z', S8, 1], ['M37 49l2.500 7 1.500-6z', S3, 1], ['M42 76l5 3-4 4z', S3, 1], ['M40 88l3 9 4-6z', S1, 1]] },
];
const face = i => {
  const L = LEGENDS[i];
  return `<svg viewBox="0 0 100 112" aria-hidden="true"><path d="M2 2h96v58c0 26-20 42-48 50C22 102 2 86 2 60z" fill="${L.bg}" stroke="${L.bg === S3 ? '#ffc72e' : '#22264d'}" stroke-width="3"/><g transform="translate(9 6) scale(.82)">` +
    L.f.map(([d, c, m]) => `<path d="${d}" fill="${c}"/>` + (m ? `<path d="${d}" fill="${c}" transform="matrix(-1 0 0 1 100 0)"/>` : '')).join('') + '</g></svg>';
};
const plain = c => `<svg viewBox="0 0 45 45" class="${c}" style="background:${c === 'w' ? '#4a94dc' : '#fff0cc'};border-radius:6px" aria-hidden="true"><use href="#p1"/></svg>`;

/* ---------- Levels and ranks ---------- */
// Without an account, XP is kept on this device. Wins wait in a list and are added to the account once someone signs in.
const xpNow = () => me ? me.xp : store.get('xp', 0);
const badge = i => {
  const R = Ranks.RANKS[i], art = i < 6 ? `<svg x="22" y="18" width="56" height="56" viewBox="0 0 45 45" class="w"><use href="#p${i + 1}"/></svg>` : i === 6 ? '<path fill="#ffc72e" d="M58 14L30 58h17l-8 36 32-48H53l12-32z"/>'
    : '<path fill="#22264d" d="M24 20h14v10h7V20h10v10h7V20h14v24l-8 8h-2l4 32h6v10H24V84h6l4-32h-2l-8-8z"/><path fill="#ffc72e" d="M56 36L41 62h9l-5 20 17-28h-9l9-18z"/>';
  return `<svg viewBox="0 0 100 112" aria-hidden="true"><path d="M2 2h96v58c0 26-20 42-48 50C22 102 2 86 2 60z" fill="${R.bg}" stroke="${i === 6 ? '#ffc72e' : '#22264d'}" stroke-width="4"/>${art}</svg>`;
};
const levelBar = () => { const x = xpNow(), l = Ranks.level(x), a = Ranks.total(l), b = Ranks.total(l + 1); return `<p class="lvl">Level ${l}<small>${x - a} of ${b - a} XP</small><i style="--p:${(x - a) / (b - a)}"></i></p>`; };
const rankCard = () => { const c = me.comp, i = Ranks.rank(c.points), n = Ranks.RANKS[i + 1]; return `<div class="rank">${badge(i)}<div><b>${Ranks.RANKS[i].n}</b><span>${c.points} points${n ? `, ${n.at - c.points} to ${n.n}` : '. The top rank'}</span></div></div>`; };
const rankList = () => { const at = me && Ranks.level(me.xp) >= Ranks.UNLOCK ? Ranks.rank(me.comp.points) : -1; return `<details><summary>All 8 ranks</summary><ul class="ranks">${Ranks.RANKS.map((r, i) => `<li ${i === at ? 'aria-current="true"' : ''}>${badge(i)}${r.n}<small>${i ? r.at + '+' : 'Start'}</small></li>`).join('')}</ul></details>`; };
const xpLine = x => { const l = Ranks.level(x.now); return `<div class="stat good">+${x.gain} XP. ${l > x.was ? `You reached level ${l}!${x.was < Ranks.UNLOCK && l >= Ranks.UNLOCK ? ' Competitive is unlocked.' : ''}` : `Level ${l}, ${Ranks.total(l + 1) - x.now} XP to the next.`}</div>`; };
const guestXp = gain => { const x = store.get('xp', 0); store.set('xp', x + gain); return { gain, was: Ranks.level(x), now: x + gain }; };
function botWin(s) {
  store.set('wins', [...store.get('wins', []), { level: s.level, you: s.you, moves: s.game.log.map(d => d.uci).join(' ') }].slice(-30));
  if (me) sendWins(s); else s.xp = guestXp(Ranks.WIN.bot[s.level]);
}
let sending = false;
async function sendWins(s) {
  if (sending || !me) return; sending = true;
  try {
    for (let L; me && (L = store.get('wins', [])).length;) {
      const w = L[0], drop = () => store.set('wins', store.get('wins', []).slice(1));
      const r = await fetch('api/win', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(w) });
      if (r.status === 400 || r.status === 413) { drop(); continue; }
      if (!r.ok) break;
      const j = await r.json(); if (me) me = j.me;
      if (j.full) { if (s) s.note = 'You\'ve earned all of today\'s XP from bots. This win will count tomorrow, or play people for more now.'; break; }
      drop(); if (s && L.length === 1) s.xp = j.xp;
    }
  } catch { /* offline: they stay in the list */ }
  sending = false; if (S && S === s && inGame()) panel(); else if (route === 'account') drawAccount(); else if (route === 'online' || route === 'play') refreshPanel();
}
const refreshPanel = () => { const a = document.activeElement; if (!inGame() && !(a && (a.id === 'nick' || a.id === 'friend'))) panel(); };

/* ---------- Openings, named as you play ---------- */
const OPEN = [
  ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4', 'Both bishops and knights come out fast. White aims at f7, the weakest square near Black\'s king.', 'Bc5 c3 Nf6 d3'],
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5', 'White leans on the knight that guards e5, then castles and builds up slowly.', 'a6 Ba4 Nf6 O-O'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4', 'White opens the centre at once and gets easy piece play.', 'exd4 Nxd4 Nf6 Nc3'],
  ['Sicilian Defence', 'e4 c5', 'Black fights for d4 from the side. Lopsided and sharp.', 'Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  ['French Defence', 'e4 e6', 'Black builds a solid chain and strikes back with d5.', 'd4 d5 Nc3 Nf6 Bg5 Be7'],
  ['Caro-Kann Defence', 'e4 c6', 'Like the French, but the light-squared bishop gets out first.', 'd4 d5 Nc3 dxe4 Nxe4 Bf5'],
  ['Queen\'s Gambit', 'd4 d5 c4', 'White offers a wing pawn to pull Black away from the centre.', 'e6 Nc3 Nf6 Bg5 Be7'],
  ['London System', 'd4 d5 Bf4', 'An easy setup to remember: the same solid moves against almost anything.', 'Nf6 e3 e6 Nf3 c5 c3'],
];
const NAMES = OPEN.map(o => [o[1], o[0]]).concat([
  ['e4', 'King\'s Pawn'], ['e4 e5', 'Open Game'], ['e4 e5 f4', 'King\'s Gambit'], ['e4 e5 Nf3 Nf6', 'Petrov Defence'], ['e4 e5 Nc3', 'Vienna Game'], ['e4 e5 Nf3 d6', 'Philidor Defence'], ['e4 e5 Nf3 Nc6 Bc4 Nf6', 'Two Knights Defence'],
  ['e4 d5', 'Scandinavian Defence'], ['e4 d6', 'Pirc Defence'], ['e4 g6', 'Modern Defence'], ['e4 Nf6', 'Alekhine Defence'], ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'Four Knights Game'],
  ['d4', 'Queen\'s Pawn'], ['d4 d5 c4 c6', 'Slav Defence'], ['d4 d5 c4 dxc4', 'Queen\'s Gambit Accepted'], ['d4 d5 c4 e6', 'Queen\'s Gambit Declined'], ['d4 Nf6 c4 g6', 'King\'s Indian setup'], ['d4 Nf6 c4 e6 Nc3 Bb4', 'Nimzo-Indian Defence'], ['d4 f5', 'Dutch Defence'], ['d4 Nf6 Bf4', 'London System'],
  ['c4', 'English Opening'], ['Nf3', 'Réti Opening'], ['f4', 'Bird\'s Opening'], ['b3', 'Larsen\'s Opening'],
]).sort((a, b) => b[0].length - a[0].length);
const opening = g => { const s = g.log.slice(0, 12).map(d => d.san.replace(/[+#]/g, '')).join(' ') + ' '; const o = NAMES.find(n => s.startsWith(n[0] + ' ')); return o ? o[1] : ''; };

/* ---------- Lessons ---------- */
const LESSONS = [
  { p: 4, t: 'The rook', x: 'Rooks slide any distance along ranks and files. Take all the black pawns.', f: '7k/8/8/p2p4/8/8/3p3p/R4K2', goal: 'take', n: 4 },
  { p: 3, t: 'The bishop', x: 'Bishops slide diagonally, so each one stays on its own colour for the whole game. Take all the pawns.', f: '6k1/2p5/8/p3p3/8/8/8/B5K1', goal: 'take', n: 3 },
  { p: 5, t: 'The queen', x: 'The queen moves like a rook and a bishop combined. Take all the pawns.', f: '7k/3p4/8/8/p4p2/8/8/3Q2K1', goal: 'take', n: 3 },
  { p: 2, t: 'The knight', x: 'Knights jump in an L: two squares one way, one square to the side. Nothing can block them. Take all the pawns.', f: '7k/8/4p3/2p5/8/1p6/8/N5K1', goal: 'take', n: 3 },
  { p: 1, t: 'The pawn', x: 'Pawns step forward one square, or two from their starting row, but they capture diagonally. Take all the pawns.', f: '7k/8/8/3p4/4p3/3p4/4P3/6K1', goal: 'take', n: 3 },
  { p: 6, t: 'The king', x: 'The king moves one square in any direction. He may never step onto an attacked square. Take both pawns.', f: '7k/8/8/8/3p4/2p5/8/3K4', goal: 'take', n: 4 },
  { p: 4, t: 'Castling', x: 'Once per game the king can move two squares towards a rook, and the rook hops over him. Neither may have moved, nothing can stand between them, and the king can\'t cross an attacked square. Castle on either side.', f: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', goal: d => d.castle },
  { p: 1, t: 'En passant', x: 'Black\'s pawn has just jumped two squares and landed beside yours. For this one move you may take it as if it had moved only one.', f: '7k/8/8/3pP3/8/8/8/6K1 w - d6 0 1', goal: d => d.piece === 1 && d.to === 'd6' },
  { p: 5, t: 'Promotion', x: 'A pawn that reaches the far end turns into any piece you like, usually a queen. Promote this one.', f: '7k/1P6/8/8/8/8/6K1/8 w - - 0 1', goal: d => d.promo },
  { p: 6, t: 'Getting out of check', x: 'Your king is attacked. You must move him, block the attack or take the attacker. Here a block works best: find it.', f: '4r2k/8/8/8/8/8/3P1PPP/3QKB2 w - - 0 1', goal: d => Math.abs(d.piece) !== 6 },
  { p: 5, t: 'Checkmate', x: 'Checkmate is a check with no way out, and it wins the game. Give mate in one.', f: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', goal: 'mate' },
];

/* ---------- Sound ---------- */
let ac;
function click(cap) {
  if (!pref.sound) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(cap ? 210 : 320, t); o.frequency.exponentialRampToValueAtTime(cap ? 90 : 170, t + 0.07);
    g.gain.setValueAtTime(cap ? 0.3 : 0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.1);
  } catch { /* no sound available */ }
}

/* ---------- Board ---------- */
const arrow = (a, z, flip, col = '#22264d') => {
  const xy = s => { const f = s & 7, r = s >> 4; return flip ? [7.5 - f, r + 0.5] : [f + 0.5, 7.5 - r]; };
  const [x1, y1] = xy(a), [x2, y2] = xy(z), l = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / l, uy = (y2 - y1) / l, bx = x2 - ux * 0.42, by = y2 - uy * 0.42;
  return `<svg class="arrow" viewBox="0 0 8 8" aria-hidden="true"><path d="M${x1} ${y1}L${bx} ${by}" stroke="${col}" stroke-width=".17" stroke-linecap="round" opacity=".85"/><path d="M${x2 - ux * 0.05} ${y2 - uy * 0.05}L${bx - uy * 0.24} ${by + ux * 0.24}L${bx + uy * 0.24} ${by - ux * 0.24}z" fill="${col}" opacity=".85"/></svg>`;
};
function squares(g, o) {
  let h = '';
  for (let i = 0; i < 64; i++) {
    const r = o.flip ? i >> 3 : 7 - (i >> 3), f = o.flip ? 7 - (i & 7) : i & 7, s = r * 16 + f, p = g.b[s];
    const c = ['sq', (r + f) & 1 ? '' : 'd', o.last && o.last.includes(s) ? 'last' : '', o.chk === s ? 'chk' : ''].join(' ');
    const lab = (i & 7 ? '' : `<i>${r + 1}</i>`) + (i >> 3 === 7 ? `<i class="f">${'abcdefgh'[f]}</i>` : '');
    const inner = lab + (p ? piece(p) : '');
    h += o.mini ? `<div class="${c}">${inner}</div>` : `<button type="button" class="${c}" data-s="${s}" tabindex="${i === (o.focus ?? 0) ? 0 : -1}" aria-label="${sqName(s)}${p ? ', ' + (p > 0 ? 'white ' : 'black ') + PN[Math.abs(p)] : ''}">${inner}</button>`;
  }
  return h + (o.arrow ? arrow(o.arrow[0], o.arrow[1], o.flip) : '');
}
const mini = (el, fen, flip) => { el.innerHTML = `<div class="board">${squares(new Game(fen), { flip, mini: true })}</div>`; };

const el = $('board');
const B = { o: { legal: [] }, sel: null, drag: null };
function draw(o) {
  const had = document.activeElement && document.activeElement.dataset && el.contains(document.activeElement) ? document.activeElement.dataset.s : null;
  dropGhost();
  B.o = o; B.sel = null;
  el.innerHTML = squares(o.g, o);
  for (const m of o.legal) cell(from(m)).classList.add('mine');
  if (had !== null) { const c = cell(had); if (c) { roving(c); c.focus({ preventScroll: true }); } }
  if (o.anim && !calm.matches) {
    const a = cell(o.anim[0]), z = cell(o.anim[1]), s = z && z.querySelector('svg');
    if (s && s.animate) {
      const A = a.getBoundingClientRect(), Z = z.getBoundingClientRect();
      z.style.zIndex = 4;
      s.animate([{ transform: `translate(${A.left - Z.left}px,${A.top - Z.top}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' }).onfinish = () => { z.style.zIndex = ''; };
    }
  }
}
const cell = s => el.querySelector(`[data-s="${s}"]`);
function roving(c) { const o = el.querySelector('[tabindex="0"]'); if (o) o.tabIndex = -1; c.tabIndex = 0; }
function paint() {
  for (const c of el.querySelectorAll('.sel,.can')) c.classList.remove('sel', 'can', 'cap');
  if (B.sel === null) return;
  cell(B.sel).classList.add('sel');
  for (const m of B.o.legal) if (from(m) === B.sel) { const c = cell(to(m)); c.classList.add('can'); if (B.o.g.b[to(m)] || Core.flag(m) === 2) c.classList.add('cap'); }
}
const can = (a, z) => B.o.legal.filter(m => from(m) === a && to(m) === z);
function tryMove(a, z, dragged) {
  const ms = can(a, z); if (!ms.length) return false;
  B.sel = null; paint();
  if (ms.length === 1) { B.o.onMove(uci(ms[0]), dragged); return true; }
  const box = document.createElement('div'); box.className = 'pick';
  const t = B.o.g.t;
  box.innerHTML = [5, 2, 4, 3].map(p => `<button type="button" data-p="${p}" aria-label="Promote to ${PN[p]}">${piece(p * t)}</button>`).join('');
  box.onpointerdown = e => e.stopPropagation();
  box.onclick = e => { e.stopPropagation(); const b = e.target.closest('button'); const fn = B.o.onMove; box.remove(); if (b) fn(uci(ms.find(m => promo(m) === +b.dataset.p)), true); };
  el.append(box); box.querySelector('button').focus();
  return true;
}
function press(s) { // returns true if this square was already picked up
  const mine = B.o.legal.some(m => from(m) === s);
  if (B.sel !== null && B.sel !== s && tryMove(B.sel, s)) return null;
  const again = B.sel === s; B.sel = mine ? s : null; paint(); return again;
}
function dropGhost() { if (B.drag && B.drag.ghost) { B.drag.ghost.remove(); const c = cell(B.drag.s); const v = c && c.querySelector('svg'); if (v) v.style.opacity = ''; } B.drag = null; }
el.addEventListener('pointerdown', e => {
  const c = e.target.closest('.sq'); if (!c || e.button) return;
  const s = +c.dataset.s, again = press(s);
  roving(c);
  if (B.sel === s) { B.drag = { s, x: e.clientX, y: e.clientY, again, id: e.pointerId }; try { el.setPointerCapture(e.pointerId); } catch { /* fine */ } }
});
el.addEventListener('pointermove', e => {
  const d = B.drag; if (!d || e.pointerId !== d.id) return;
  if (!d.ghost) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    const src = cell(d.s).querySelector('svg'), r = src.getBoundingClientRect(), k = e.pointerType === 'touch' ? 1.5 : 1.08;
    d.ghost = src.cloneNode(true); d.ghost.classList.add('ghost'); d.ghost.style.width = d.ghost.style.height = r.width * k + 'px';
    document.body.append(d.ghost); src.style.opacity = 0.25;
  }
  d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px';
});
el.addEventListener('pointerup', e => {
  const d = B.drag; if (!d) return;
  const dragged = !!d.ghost; dropGhost();
  if (!dragged) { if (d.again) { B.sel = null; paint(); } return; }
  const t = document.elementFromPoint(e.clientX, e.clientY), c = t && t.closest('.sq');
  if (c && el.contains(c) && +c.dataset.s !== d.s) tryMove(d.s, +c.dataset.s, true);
});
el.addEventListener('pointercancel', dropGhost);
el.addEventListener('click', e => { if (e.detail === 0) { const c = e.target.closest('.sq'); if (c) press(+c.dataset.s); } });
el.addEventListener('keydown', e => {
  const d = { ArrowUp: 16, ArrowDown: -16, ArrowLeft: -1, ArrowRight: 1 }[e.key], c = e.target.closest('.sq'); if (!d || !c) return;
  e.preventDefault(); e.stopPropagation();
  const n = +c.dataset.s + (B.o.flip ? -d : d); if (!(n & 136)) { const x = cell(n); roving(x); x.focus(); }
});

/* ---------- Computer player, in a background worker ---------- */
let worker = null, jobs = new Map(), jid = 0;
const booting = (async () => {
  try {
    const code = await Promise.all(['core.js', 'engine.js'].map(f => fetch(f).then(r => { if (!r.ok) throw 0; return r.text(); })));
    const w = new Worker(URL.createObjectURL(new Blob([code.join('\n')], { type: 'text/javascript' })));
    await new Promise((ok, no) => { w.onmessage = ok; w.onerror = no; setTimeout(no, 4000); w.postMessage({ id: 0, cmd: 'think', fen: START, depth: 1 }); });
    w.onmessage = e => { const f = jobs.get(e.data.id); jobs.delete(e.data.id); if (f) f(e.data); };
    worker = w;
  } catch { worker = null; } // falls back to thinking on the page itself
})();
async function ask(q) {
  await booting;
  if (worker) return new Promise(r => { const id = ++jid; jobs.set(id, r); worker.postMessage({ ...q, id }); });
  await wait(20);
  const g = new Game(q.fen); for (const m of q.moves || []) g.move(m);
  const r = q.cmd === 'play' ? Engine.choose(g, q.level) : Engine.think(g, { ms: q.ms, depth: q.depth, full: true });
  return r || {};
}

/* ---------- State ---------- */
let route = 'home', S = null; // S is the current game: against a legend, on one device, or live
const idle = () => ({ g: new Game(), legal: [], flip: false });
const fmt = ms => { const s = Math.max(0, ms) / 1000; if (s < 10) return '0:0' + s.toFixed(1); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
const TIMES = [['3+0', '3m'], ['5+0', '5m'], ['10+0', '10m'], ['30+0', '30m'], ['60+0', '1h'], ['120+0', '2h']];
const timeName = t => (t.min >= 60 && t.min % 60 === 0 ? t.min / 60 + (t.min === 60 ? ' hour' : ' hours') : t.min + ' minutes') + (t.inc ? ' + ' + t.inc + ' seconds' : '');
if (!TIMES.some(t => t[0] === pref.live)) pref.live = '10+0'; if (pref.time !== '0+0' && !TIMES.some(t => t[0] === pref.time)) pref.time = '10+0'; // choices from an older version
const parseTime = t => { const [a, b] = t.split('+').map(Number); return { min: a, inc: b }; };
const other = c => c === 'w' ? 'b' : 'w', full = c => c === 'w' ? 'White' : 'Black';
const say = t => { $('said').textContent = t; };
const inGame = () => S && ((route === 'play' && S.mode !== 'live') || (route === 'online' && S.mode === 'live'));

function plies() { return S.at ?? S.game.log.length; }
function position() {
  const n = plies(), L = S.game.log;
  return { g: n === L.length ? S.game : new Game(n ? L[n - 1].fen : S.game.startFen), last: n ? [sq(L[n - 1].from), sq(L[n - 1].to)] : null, live: n === L.length };
}
function drawGame(anim) {
  const p = position(), t = S.game.turn();
  const mine = !S.result && p.live && (S.mode === 'local' || S.you === t) && !S.pending;
  let ar = null;
  if (S.review && S.review.done) { const r = S.review.rows[plies() - 1]; if (r && r.tag && r.best) ar = [sq(r.best.slice(0, 2)), sq(r.best.slice(2, 4))]; }
  if (S.hint && p.live) ar = [sq(S.hint.slice(0, 2)), sq(S.hint.slice(2, 4))];
  // While reviewing a mistake, show the board before it, with the better move.
  let g = p.g, last = p.last;
  if (ar && !S.hint) { const n = plies() - 1; g = new Game(n ? S.game.log[n - 1].fen : S.game.startFen); last = [sq(S.game.log[n].from), sq(S.game.log[n].to)]; }
  draw({ g, flip: S.flip, last, chk: g.check() ? (g.t > 0 ? g.wk : g.bk) : -1, legal: mine ? S.game.moves() : [], arrow: ar, anim: ar ? null : anim, onMove: play });
}

/* ---------- Clocks ---------- */
function clockNow(c) {
  let v = S.clocks[c];
  if (S.running && !S.result && S.game.turn() === c) v -= performance.now() - S.since;
  return Math.max(0, v);
}
setInterval(() => {
  if (!S || !S.clocks || S.result) return;
  if (S.mode !== 'live' && S.running && clockNow(S.game.turn()) <= 0) {
    const c = S.game.turn(), o = other(c); S.clocks[c] = 0;
    return end(S.game.canWin(o === 'w' ? 1 : -1) ? { winner: o, why: 'time ran out' } : { winner: null, why: 'time ran out, but no mate was possible' });
  }
  if (inGame()) paintClocks();
}, 100);
function paintClocks() {
  for (const c of 'wb') { const e = $('ck' + c); if (!e) continue; const v = clockNow(c); e.textContent = fmt(v); const on = !S.result && S.game.turn() === c; e.className = 'clock' + (v < 20000 && !S.result && S.running ? ' low' : on ? ' on' : ''); }
}

/* ---------- Player bars ---------- */
function taken(g, c) { // what this side has captured, and by how much it leads
  const V = [0, 1, 3, 3, 5, 9], n = {}, start = [0, 8, 2, 2, 2, 1]; let lead = 0;
  for (let s = 0; s < 120; s++) { if (s & 136) { s += 7; continue; } const p = g.b[s]; if (p) { n[p] = (n[p] || 0) + 1; if (Math.abs(p) < 6) lead += V[Math.abs(p)] * Math.sign(p); } }
  const k = c === 'w' ? -1 : 1; let h = '';
  for (let p = 5; p > 0; p--) for (let i = n[p * k] || 0; i < start[p]; i++) h += piece(p * k);
  lead *= c === 'w' ? 1 : -1;
  return `<div class="took">${h}${lead > 0 ? `<span>+${lead}</span>` : ''}</div>`;
}
function bars() {
  if (!inGame()) { $('top').innerHTML = $('bot').innerHTML = ''; return; }
  const g = position().g, row = c => {
    const bot = S.mode === 'bot' && c !== S.you, away = S.mode === 'live' && !S.result && S.here && !S.here[c];
    return `<span class="face">${bot ? face(S.level) : plain(c)}</span><div><b>${esc(S.names[c])}${S.ratings && S.ratings[c] != null ? ` <small>${S.comp ? Ranks.RANKS[Ranks.rank(S.ratings[c])].n + ' ' : ''}${S.ratings[c]}</small>` : ''}${away ? ' (reconnecting)' : ''}</b>${taken(g, c)}</div>` + (S.clocks ? `<span class="clock" id="ck${c}" role="timer"></span>` : '');
  };
  const low = S.flip ? 'b' : 'w'; $('bot').innerHTML = row(low); $('top').innerHTML = row(other(low));
  if (S.clocks) paintClocks();
}

/* ---------- Games on this device ---------- */
const save = () => { if (S && S.mode !== 'live' && !S.viewed) store.set('game', { mode: S.mode, you: S.you, level: S.level, moves: S.game.log.map(d => d.uci), clocks: S.clocks ? { w: clockNow('w'), b: clockNow('b') } : null, inc: S.inc, result: S.result, flip: S.flip, help: S.help }); };
function begin(mode, o = {}) {
  const t = parseTime(o.time || '0+0');
  const you = mode === 'bot' ? (o.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : o.color) : null;
  const L = LEGENDS[o.level];
  S = { mode, level: o.level, you, game: new Game(), at: null, flip: you === 'b', result: null, key: Math.random(), inc: t.inc * 1000,
    names: mode === 'bot' ? { [you]: pref.name || 'You', [other(you)]: L.n + ' ' + L.k } : { w: 'White', b: 'Black' },
    clocks: t.min ? { w: t.min * 60000, b: t.min * 60000 } : null, running: false, since: 0 };
  save(); render(); botTurn();
}
async function botTurn() {
  if (!S || S.mode !== 'bot' || S.result || S.game.turn() === S.you) return;
  const me = S, n = S.game.log.length, t0 = performance.now();
  const r = await ask({ cmd: 'play', fen: S.game.startFen, moves: S.game.log.map(d => d.uci), level: S.level });
  await wait(Math.max(0, 450 - (performance.now() - t0)));
  if (S !== me || S.result || S.game.log.length !== n || !r.uci) return;
  if (S.takeDraw) S.takeDraw = false;
  S.lastEval = r.score;
  push(r.uci);
}
function push(u, dragged) {
  const c = S.game.turn(), d = S.game.move(u); if (!d) return;
  if (S.clocks && S.mode !== 'live') {
    if (S.running) S.clocks[c] = Math.max(0, S.clocks[c] - (performance.now() - S.since)) + S.inc;
    S.running = S.game.log.length >= 2; S.since = performance.now();
  }
  S.hint = null; S.note = ''; S.at = null; click(d.capture);
  say(full(c) + ' played ' + d.san);
  if (S.mode === 'local' && S.turnBoard) S.flip = S.game.turn() === 'b';
  const o = S.mode !== 'live' && S.game.over();
  if (o) end(o, d); else { save(); if (inGame()) { drawGame(dragged ? null : [sq(d.from), sq(d.to)]); bars(); panel(); } }
}
function play(u, dragged) {
  if (S.mode === 'live') {
    if (!link.ready) { S.note = 'Reconnecting. Try again in a moment.'; return panel(); }
    const ply = S.game.log.length; S.sent = ply; push(u, dragged); link.send({ t: 'move', id: S.id, ply, uci: u });
  } else { push(u, dragged); botTurn(); }
}
function end(r) {
  if (S.clocks) S.clocks = { w: clockNow('w'), b: clockNow('b') };
  S.result = r; S.running = false; S.hint = null;
  if (S.mode === 'bot' && r.winner === S.you) { beaten[S.level] = (beaten[S.level] || 0) + 1; store.set('beaten', beaten); if (r.why === 'checkmate') botWin(S); }
  gameDone();
  say(headline() + '. ' + r.why);
  save(); if (inGame()) { const L = S.game.log, d = L[L.length - 1]; drawGame(d && r.why === 'checkmate' ? [sq(d.from), sq(d.to)] : null); bars(); panel(); }
  nav(); finale(S);
}
const headline = () => { const r = S.result; if (r.off) return 'Game cancelled'; if (!r.winner) return 'Draw'; if (S.mode === 'local') return full(r.winner) + ' wins'; return r.winner === S.you ? 'You win' : (S.names[r.winner] + ' wins'); };

/* ---------- The ending ---------- */
const because = r => ('By ' + r.why + '.').replace('By cancelled, ', '').replace('By cancelled.', 'It ended before both players had moved.').replace('By time ran', 'Time ran').replace('By opponent left', 'Your opponent left').replace('By not enough', 'Not enough');
function tune(kind) {
  if (!pref.sound) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)(); const t = ac.currentTime + 0.02;
    const N = { win: [[523, 0, 0.16], [659, 0.13, 0.16], [784, 0.26, 0.16], [1047, 0.39, 0.7], [784, 0.39, 0.7], [1319, 0.52, 0.7]], loss: [[392, 0, 0.22], [349, 0.2, 0.22], [311, 0.4, 0.22], [262, 0.6, 0.7]], draw: [[440, 0, 0.2], [440, 0.22, 0.5]] }[kind];
    for (const [f, at, len] of N) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.16, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len); o.connect(g).connect(ac.destination); o.start(t + at); o.stop(t + at + len + 0.02); }
  } catch { /* no sound available */ }
}
function confetti(s) {
  if (calm.matches) return;
  const c = $('confetti'), x = c.getContext('2d'), k = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight, R = $('stage').getBoundingClientRect(), t0 = performance.now(), D = Math.random, A = [];
  c.width = W * k; c.height = H * k; c.hidden = false; const my = c.run = {};
  for (let i = 0; i < 170; i++) { const l = i & 1; A.push({ x: l ? R.left : R.right, y: R.top + R.height * 0.75, vx: (l ? 1 : -1) * (120 + D() * 620), vy: -(420 + D() * 780), w: 7 + D() * 9, h: 5 + D() * 6, a: D() * 6, va: (D() - 0.5) * 14, t: D() * 0.35, c: ['#ffc72e', '#e2503c', '#fffdf4', '#4a94dc', '#5cb863'][i % 5] }); }
  let last = t0;
  (function step(now) {
    if (c.run !== my) return; const e = (now - t0) / 1000, dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (e > 4 || S !== s || !inGame()) { c.hidden = true; return; }
    x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, W, H); x.globalAlpha = Math.min(1, (4 - e) / 0.8);
    for (const p of A) { if (e < p.t) continue; p.vy += 1150 * dt; p.vx *= 1 - 1.1 * dt; if (p.vy > 330) p.vy = 330; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.scale(1, Math.cos(p.a * 1.7)); x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); x.restore(); }
    requestAnimationFrame(step);
  })(t0);
}
// The beaten king tips over first, then the banner lands. s.finale is 'on' while the banner is up.
function finale(s) {
  const w = s.result.winner; if (s.result.off) return;
  if (w && inGame() && !calm.matches) { const c = cell(w === 'w' ? s.game.bk : s.game.wk), v = c && c.querySelector('svg'); if (v && v.animate) { c.style.zIndex = 4; v.style.transformOrigin = '50% 85%'; v.animate([{ transform: 'none' }, { transform: 'rotate(-13deg)', offset: 0.25 }, { transform: 'rotate(9deg)', offset: 0.5 }, { transform: 'rotate(88deg)' }], { duration: 720, delay: 200, fill: 'forwards', easing: 'ease-in' }); } }
  setTimeout(() => { if (S === s && s.result && s.at === null && !s.review) { s.finale = 'on'; drawFinale(); } }, calm.matches ? 0 : w ? 1050 : 450);
}
let shown = null;
// A number that counts up to what you won or lost.
function tally(box, v, unit) {
  const e = document.createElement('em'), put = n => { e.innerHTML = (n < 0 ? '\u2212' : '+') + Math.abs(n) + `<small>${unit}</small>`; }; if (v < 0) e.className = 'minus'; box.prepend(e);
  if (calm.matches || !v) return put(v); put(0); const t0 = performance.now() + 900;
  const go = () => { const k = Math.min(1, Math.max(0, (performance.now() - t0) / 700)); put(Math.round(v * (1 - (1 - k) ** 3))); if (k < 1 && e.isConnected) setTimeout(go, 33); }; go();
}
function drawFinale() {
  const e = $('ending'), s = S, on = !!s && s.finale === 'on' && inGame(); if (!on) { e.hidden = true; if (!s || s.finale !== 'on') { shown = null; e.innerHTML = ''; } return; }
  const w = s.result.winner, won = !!w && (s.mode === 'local' || w === s.you), n = s.game.log.length;
  if (shown !== s) {
    shown = s; const t = !w ? 'Draw' : s.mode === 'local' ? full(w) + ' wins!' : won ? 'You win!' : 'You lose', king = c => `<svg viewBox="0 0 45 45" class="${c}" aria-hidden="true"><use href="#p6"/></svg>`;
    const why = !w ? because(s.result) : s.result.why === 'checkmate' ? `Checkmate in ${Math.ceil(n / 2)} ${n > 2 ? 'moves' : 'move'}.` : because(s.result);
    e.className = won ? 'won' : w ? 'lost' : ''; e.hidden = false;
    e.innerHTML = (won ? '<div class="rays"></div>' : '') + `<div class="in2"><div class="crest ${!w ? 'two' : won ? '' : 'fell'}">${!w ? king('w') + king('b') : king(won ? w : s.you)}</div><h2 class="${t.length > 8 ? 'long' : ''}" aria-label="${t}">${[...t].map((c, i) => `<span style="--i:${i}" aria-hidden="true">${c}</span>`).join('')}</h2><p class="why">${esc(!won && w && s.mode === 'bot' ? s.names[w] + ' wins. ' + why : why)}</p><div class="xp"></div><div class="does"></div></div>`;
    if (!s.cheered) { s.cheered = true; tune(won ? 'win' : w ? 'loss' : 'draw'); if (won) confetti(s); }
  }
  e.hidden = false; const x = e.querySelector('.xp');
  if (!x.firstChild && s.change) { const c = s.change[s.you], a = Ranks.rank(c.now - c.diff), b = Ranks.rank(c.now); x.insertAdjacentHTML('beforeend', s.comp ? `<div class="gain"><div class="rank">${badge(b)}<div><b>${b > a ? 'Rank up! ' : ''}${Ranks.RANKS[b].n}</b><span>${c.now} points now</span></div></div></div>` : `<div class="gain"><p><span>${c.now} rating now</span></p></div>`); tally(x.lastElementChild, c.diff, s.comp ? 'points' : 'rating');
    if (!s.xp && s.comp) { x.insertAdjacentHTML('beforeend', `<div class="gain"><p><span>${!won ? 'Win to earn XP.' : n < 10 && s.result.why !== 'checkmate' ? 'Too short a game for XP.' : 'You\'ve had today\'s XP from this player.'}</span></p></div>`); tally(x.lastElementChild, 0, 'XP'); } }
  if (s.xp && !x.querySelector('.track')) {
    const now = s.xp.now, l0 = s.xp.was, l1 = Ranks.level(now), at = (v, l) => 100 * (v - Ranks.total(l)) / (Ranks.total(l + 1) - Ranks.total(l));
    x.insertAdjacentHTML('beforeend', `<div class="gain"><p><span>Level ${l0}</span></p><div class="track"><i style="width:${at(now - s.xp.gain, l0)}%"></i></div></div>`);
    const g = x.lastElementChild; tally(g, s.xp.gain, 'XP'); const i = g.querySelector('i'), name = g.querySelector('span');
    setTimeout(() => { if (l1 === l0) { i.style.width = at(now, l0) + '%'; return; } i.style.width = '100%'; setTimeout(() => { name.textContent = `Level up! You're level ${l1}`; name.className = 'up'; name.style.display = 'inline-block'; i.style.transition = 'none'; i.style.width = '0'; void i.offsetWidth; i.style.transition = ''; i.style.width = at(now, l1) + '%'; if (l1 >= Ranks.UNLOCK && l0 < Ranks.UNLOCK) g.insertAdjacentHTML('beforeend', '<p style="margin-top:7px">Competitive is unlocked!</p>'); }, calm.matches ? 0 : 850); }, calm.matches ? 0 : 1250);
  }
  const main = s.mode === 'bot' ? btn('again', 'Play again', '') : s.mode === 'local' ? btn('new', 'New game', '') : s.comp ? btn('nextcomp', 'Next opponent', '') : btn('rematch', s.rematch === s.you ? 'Rematch asked' : s.rematch ? 'Accept rematch' : 'Rematch', '', s.rematch === s.you ? 'disabled' : ''), h = main + (n > 1 ? btn('review', 'Review game') : '') + btn('board', 'See the board'), box = e.querySelector('.does');
  if (box.dataset.h !== h) { const f = box.contains(document.activeElement) || !box.dataset.h; box.dataset.h = h; box.innerHTML = h; if (f) { const b = box.querySelector('button:not([disabled])'); b.focus({ preventScroll: true }); } }
}
const closeFinale = () => { if (S) S.finale = ''; drawFinale(); };

/* ---------- Review ---------- */
const chance = cp => 100 / (1 + Math.exp(-0.00368 * Math.max(-1500, Math.min(1500, cp)))); // rough winning chances
async function review() {
  const me = S, L = S.game.log, R = S.review = { rows: [], done: false, n: 0, all: L.length + 1 };
  panel();
  const ev = [], fin = me.game.over(), at = i => new Game(i ? L[i - 1].fen : me.game.startFen), note = t => { R.say = t; const b = $('prog'); if (b) b.textContent = t; };
  // A finished position is worth exactly its result, also when the draw came from repeating moves.
  const look = async (i, ms) => { const g = at(i), o = i === L.length && fin && !fin.winner ? 0 : !g.moves().length ? (g.check() ? -Engine.MATE : 0) : null, r = o !== null ? { score: o } : await ask({ cmd: 'think', fen: g.fen(), ms }); return { w: r.score * g.t, best: r.uci }; };
  const lost = i => { const k = L[i].color === 'w' ? 1 : -1; return L[i].uci === ev[i].best ? 0 : Math.max(0, chance(ev[i].w * k) - chance(ev[i + 1].w * k)); };
  for (let i = 0; i <= L.length; i++) {
    const e = await look(i, 140); if (S !== me || S.review !== R) return;
    ev.push(e); R.n = i + 1; note(`Reviewing move ${Math.min(L.length, i + 1)} of ${L.length}`);
  }
  // The quick look can be wrong in sharp positions, so every moment it would flag gets a longer one. The biggest come first.
  const again = new Set(); for (const i of L.map((d, i) => i).filter(i => lost(i) >= 4).sort((a, b) => lost(b) - lost(a)).slice(0, 14)) again.add(i).add(i + 1);
  let n = 0; for (const i of again) { note(`Double-checking the big moments, ${++n} of ${again.size}`); const e = await look(i, 600); if (S !== me || S.review !== R) return; ev[i] = e; }
  const loss = { w: [], b: [] };
  R.rows = L.map((d, i) => {
    const v = lost(i);
    loss[d.color].push(v);
    const g = at(i), m = ev[i].best && g.move(ev[i].best);
    return { cp: ev[i + 1].w, v, best: ev[i].best, san: m ? m.san : '', tag: v >= 22 ? '??' : v >= 12 ? '?' : v >= 6 ? '?!' : '' };
  });
  R.start = ev[0].w;
  const mean = a => a.length ? Math.round(a.reduce((s, v) => s + 100 * Math.exp(-0.045 * v), 0) / a.length) : null;
  R.acc = { w: mean(loss.w), b: mean(loss.b) }; R.done = true;
  const f = R.rows.findIndex((r, i) => r.tag && (S.mode === 'local' || L[i].color === S.you)); S.at = f >= 0 ? f + 1 : null;
  if (inGame()) { drawGame(); bars(); panel(); }
}
const pawns = cp => Math.abs(cp) > Engine.MATE - 200 ? (cp > 0 ? 'White' : 'Black') + ' has a forced mate' : Math.abs(cp) < 35 ? 'Level' : (cp > 0 ? 'White' : 'Black') + ' is ahead by about ' + (Math.abs(cp) / 100).toFixed(1) + (Math.round(Math.abs(cp) / 10) === 10 ? ' pawn' : ' pawns');
function chart() {
  const c = $('chart'); if (!c) return;
  const w = c.clientWidth || 340, h = 92, R = S.review.rows, pts = [S.review.start, ...R.map(r => r.cp)].map((v, i, a) => [i * w / Math.max(1, a.length - 1), h - chance(v) * h / 100]);
  const at = plies(), x = pts[at] ? pts[at][0] : 0;
  c.setAttribute('viewBox', `0 0 ${w} ${h}`);
  c.innerHTML = `<path d="M0 ${h}${pts.map(p => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('')}L${w} ${h}z" fill="#8fd0f2"/><path d="M0 ${h / 2}H${w}" stroke="#8a90b0" stroke-dasharray="3 4"/>` +
    R.map((r, i) => r.tag.startsWith('?') && r.tag !== '?!' ? `<circle cx="${pts[i + 1][0]}" cy="${pts[i + 1][1]}" r="5" fill="#d4452f" stroke="#22264d" stroke-width="1.5"/>` : '').join('') + `<path d="M${x} 0V${h}" stroke="#d4452f" stroke-width="2"/>`;
  c.onclick = e => { const b = c.getBoundingClientRect(); goto(Math.round((e.clientX - b.left) / b.width * R.length)); };
}

/* ---------- Side panel ---------- */
const seg = (key, val, opts, cls = '') => `<div class="seg ${cls}" role="group">${opts.map(([v, t]) => `<button type="button" data-set="${key}" data-v="${v}" aria-pressed="${String(v) === String(val)}">${t}</button>`).join('')}</div>`;
const ICON = { first: 'M4 4h2.500v12H4zM16 4v12L7.500 10z', prev: 'M14 4v12L5 10z', next: 'M6 4v12l9-6z', last: 'M13.500 4H16v12h-2.500zM4 4v12l8.500-6z' };
function moveList() {
  const L = S.game.log, at = plies(), R = S.review && S.review.done ? S.review.rows : [];
  if (!L.length) return '<div class="moves"><p>Moves appear here.</p></div>';
  let h = '';
  L.forEach((d, i) => { if (!(i & 1)) h += `<span>${(i >> 1) + 1}.</span>`; h += `<button type="button" data-ply="${i + 1}" ${at === i + 1 ? 'aria-current="true"' : ''}>${d.san}${R[i] && R[i].tag ? `<u>${R[i].tag}</u>` : ''}</button>`; });
  return `<div class="moves">${h}</div><div class="step">${[['first', 'First move'], ['prev', 'Previous move'], ['next', 'Next move'], ['last', 'Latest move']].map(([k, t]) => `<button type="button" data-do="${k}" aria-label="${t}"><svg viewBox="0 0 20 20"><path d="${ICON[k]}"/></svg></button>`).join('')}</div>`;
}
const btn = (d, t, c = 'alt', x = '') => `<button type="button" class="btn ${c}" data-do="${d}" ${x}>${t}</button>`;

function gamePanel() {
  const g = S.game, r = S.result, n = g.log.length, R = S.review;
  let h = '', title = r ? headline() : S.mode === 'local' ? full(g.turn()) + ' to move' : g.turn() === S.you ? 'Your move' : S.mode === 'bot' ? LEGENDS[S.level].n + ' is thinking' : 'Their move';
  h += `<h1>${esc(title)}</h1><p class="sub">${r ? esc(because(r)) : g.check() ? 'Check!' : esc(opening(g) || 'New game')}</p>`;
  if (r && S.change) {
    const x = S.change[S.you], d = `(${x.diff > 0 ? '+' : ''}${x.diff})`, a = Ranks.rank(x.now - x.diff), b = Ranks.rank(x.now);
    h += S.comp ? `<div class="rank">${badge(b)}<div><b>${Ranks.RANKS[b].n}</b><span>${b > a ? 'Rank up! ' : b < a ? 'Rank down. ' : ''}${x.now} points ${d}</span></div></div>` : `<div class="stat">Your rating is now ${x.now} ${d}.</div>`;
  }
  if (r && S.xp) h += xpLine(S.xp);
  if (S.note) h += `<div class="stat">${esc(S.note)}</div>`;
  if (S.mode === 'live' && !r) {
    if (S.draw && S.draw !== S.you) h += `<div class="stat good">Your opponent offers a draw.<div class="two">${btn('draw', 'Accept', '')}${btn('nodraw', 'Decline')}</div></div>`;
    else if (S.draw) h += '<div class="stat">Draw offered.</div>';
    if (n < 2) h += `<div class="stat">Each side has a minute to make its first move. The clocks start after that.</div>`;
  }
  if (r && S.mode === 'live' && S.rematch && S.rematch !== S.you) h += '<div class="stat good">Your opponent wants a rematch.</div>';
  if (R && !R.done) h += `<div class="stat" id="prog">${R.say || `Reviewing move 1 of ${n}`}</div>`;
  if (R && R.done) {
    h += `<div class="acc"><div><b>${R.acc.w ?? '–'}%</b>White accuracy</div><div><b>${R.acc.b ?? '–'}%</b>Black accuracy</div></div><svg id="chart" role="img" aria-label="Winning chances through the game. Higher is better for White."></svg>`;
    const i = plies() - 1, x = R.rows[i], d = g.log[i];
    if (x) h += `<div class="stat ${x.tag === '??' ? 'bad' : ''}">${x.tag ? `${esc(d.san)} was ${{ '??': 'a blunder', '?': 'a mistake', '?!': 'a small slip' }[x.tag]}. ${esc(x.san)} was better.` : `${esc(d.san)} ${d.uci === x.best ? 'was the computer\'s pick too.' : x.v < 0.5 ? 'was a good move.' : 'was a sound move.'}`} ${d.san.endsWith('#') ? 'That\'s checkmate' : esc(pawns(x.cp))}.</div>`;
  }
  h += moveList() + '<div class="tools">';
  if (!r) {
    if (S.mode === 'bot') h += btn('hint', 'Hint', 'alt', S.busy ? 'disabled' : '') + btn('back', 'Take back', 'alt', n < (S.you === 'w' ? 1 : 2) ? 'disabled' : '') + btn('flip', 'Flip') + btn('draw', 'Offer draw') + btn('resign', S.sure ? 'Tap to confirm' : 'Resign', S.sure ? '' : 'alt');
    else if (S.mode === 'local') h += btn('back', 'Take back', 'alt', n ? '' : 'disabled') + btn('flip', 'Flip') + btn('turn', S.turnBoard ? 'Auto-flip: on' : 'Auto-flip: off') + btn('draw', 'Agree draw') + btn('quit', S.sure ? 'Tap to confirm' : 'End game', S.sure ? '' : 'alt');
    else h += btn('draw', 'Offer draw', 'alt', n < 2 || S.draw ? 'disabled' : '') + btn('flip', 'Flip') + btn('resign', S.sure ? 'Tap to confirm' : n < 2 ? 'Cancel game' : 'Resign', S.sure ? '' : 'alt');
  } else {
    if (S.comp) h += btn('nextcomp', 'Next opponent', ''); else if (S.mode === 'live' && !r.off) h += btn('rematch', S.rematch === S.you ? 'Rematch asked' : 'Rematch', '', S.rematch === S.you ? 'disabled' : '');
    if (S.mode === 'bot') h += btn('again', 'Play again', '');
    if (n > 1 && !R) h += btn('review', 'Review game', S.mode === 'local' ? '' : 'alt');
    h += btn('new', 'New game') + btn('flip', 'Flip') + (n ? btn('copy', S.copied ? 'Copied' : 'Copy moves') : '') + (rival() ? btn('report', 'Report') + btn('block', S.blocked ? 'Blocked' : 'Block', 'alt', S.blocked ? 'disabled' : '') : '');
  }
  return h + '</div>';
}
const setupPanel = () => {
  const L = LEGENDS[pref.level], bot = pref.foe === 'bot';
  return `<h1>New game</h1>${levelBar()}<div style="height:14px"></div>${seg('foe', pref.foe, [['bot', 'Against a bot'], ['local', 'On one device']])}` +
    (bot ? `<label class="l">Difficulty</label>${seg('level', pref.level, [[0, 'Weak'], [3, 'Average'], [6, 'Pro']])}<h2>${L.n} ${L.k}</h2><p class="sub" style="margin:0 0 12px;min-height:3em">${L.d}${beaten[pref.level] ? ` You've won ${beaten[pref.level]} ${beaten[pref.level] === 1 ? 'game' : 'games'}.` : ''}</p><label class="l">Or pick any of the seven</label><div class="foes">${LEGENDS.map((l, i) => `<button type="button" data-set="level" data-v="${i}" aria-pressed="${i === pref.level}">${face(i)}${l.n}${beaten[i] ? '<em>won</em>' : ''}</button>`).join('')}</div><label class="l">You play</label>${seg('color', pref.color, [['w', 'White'], ['r', 'Random'], ['b', 'Black']])}`
      : '<p class="sub" style="margin-top:14px">Two people, one screen. Take turns, or let the board turn itself round after each move.</p>') +
    `<label class="l">Clock</label>${seg('time', pref.time, [['0+0', 'Off'], ...TIMES], 'tight')}${btn('start', 'Start', 'big')}`;
};
const recent = () => store.get('friends', []);
function onlinePanel() {
  const off = link.state === 'off', w = link.waiting;
  const only = SITE.app ? S0.only : '', head = only ? '' : '<h2>Competitive</h2>'; let h = `<h1>${only === 'comp' ? 'Competitive' : 'Play online'}</h1>`;
  if (off) h += '<div class="stat">Online play isn\'t switched on yet. Everything else works: bots, puzzles, challenges, lessons, and two players on one device.</div>';
  else h += `<p class="sub">${link.state === 'on' ? `${link.online} ${link.online === 1 ? 'person' : 'people'} here now, ${link.playing} ${link.playing === 1 ? 'game' : 'games'} in progress.` : 'Connecting…'}</p>`;
  if (link.note) h += `<div class="stat">${esc(link.note)}</div>`;
  if (w && w.kind === 'find' && w.comp) return h + `${rankCard()}<div class="stat good">Looking for someone close to your rank. The search widens the longer you wait.</div>${btn('stop', 'Stop looking', 'alt big')}`;
  if (w && w.kind === 'find') return h + `<div class="stat good">Looking for a ${timeName(w.time)} game. If nobody turns up, send a friend a link instead.</div>${btn('stop', 'Stop looking', 'alt big')}`;
  if (w && w.kind === 'invite' && w.to) return h + `<div class="stat good">Waiting for ${esc(w.to)} to accept. ${w.here ? 'They\'re online now.' : 'They\'re not on the site right now, so give them a nudge. They\'ll see the challenge when they sign in.'}</div>${btn('stop', 'Cancel challenge', 'alt big')}<p class="sub">Keep this page open. The challenge lasts one hour.</p>`;
  if (w && w.kind === 'invite') return h + `<label class="l" for="invite">Send this link to your friend</label><input class="field" id="invite" readonly value="${esc(w.url)}"><div class="tools">${btn('copylink', S0.copied ? 'Copied' : 'Copy link', '')}${btn('stop', 'Cancel')}</div><p class="sub">The game starts as soon as they open it. The link works for one hour.</p>`;
  const dis = link.state === 'on' ? '' : 'disabled';
  h += levelBar();
  if (off) return h + rankList() + `<div class="tools"><a class="btn alt" href="#play">Play a bot instead</a></div>`;
  if (only === 'casual') { /* the ranked half has its own menu entry */ }
  else if (me && Ranks.level(me.xp) >= Ranks.UNLOCK) h += `${head}${rankCard()}<p class="sub">10 minutes each. You're matched with the closest rank, and beating a stronger player earns more points.</p>${btn('findcomp', 'Find a ranked match', 'big', dis)}${rankList()}`;
  else h += `${head}<p class="sub">Unlocks at level ${Ranks.UNLOCK}${me ? '' : ' with an account'}. Every win earns XP: ${Ranks.WIN.bot[0]} to ${Ranks.WIN.bot[6]} against bots, ${Ranks.WIN.online} against people.</p>${rankList()}`;
  if (only === 'comp') return h + (me ? '' : '<div class="tools"><a class="btn" href="#account">Create account or sign in</a></div>');
  if (!only) h += '<h2>Casual</h2>';
  h += `<label class="l">Time for each player</label>${seg('live', pref.live, TIMES, 'tight')}`;
  if (me) h += `<h2>Challenge a friend</h2><label class="l" for="friend">Their username</label><div class="find"><input class="field" id="friend" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(S0.friend || '')}">${btn('challenge', 'Challenge', '', dis)}</div>` +
    (recent().length ? `<div class="chips">${recent().map(n => `<button type="button" data-friend="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : '') + `<div style="margin-top:8px">${btn('invite', 'Send a link instead', 'alt big', dis + ' style="margin-top:0"')}</div><h2>Play anyone</h2><p class="sub">Rated. You're matched with the next player who picks the same time.</p>${btn('find', 'Find an opponent', 'big', dis)}`;
  else h += `<div class="stat">Create a free account to challenge friends by username and play people you don't know.<div class="tools"><a class="btn" href="#account">Create account or sign in</a></div></div><h2>Play a friend without an account</h2><label class="l" for="nick">Your name</label><input class="field" id="nick" maxlength="20" autocomplete="nickname" placeholder="Guest" value="${esc(pref.name)}">${btn('invite', 'Get a link to send', 'big', dis)}`;
  return h;
}

/* ---------- Puzzles ---------- */
const P = { n: 1, i: 0, cur: null, step: 0, left: 0, game: null, state: '', run: 0, endless: false };
const pid = (n, i) => n + ':' + PUZZLES[n][i][0].split(' ')[0];
const dayNo = () => { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
const daily = () => dayNo() % PUZZLES[2].length;
const isDaily = () => !P.endless && !P.trek && P.n === 2 && P.i === daily();
function setPuzzle(n, cur, again) {
  Object.assign(P, { n, cur, step: 0, left: n, book: true, game: new Game(cur[0]), state: '', arrow: null, missed: false, hinted: null, slips: 0, xp: null, again: !!again });
  P.you = P.game.turn(); if (route === 'puzzles' || route === 'level') render();
}
function openPuzzle(n, i, again) { P.endless = false; P.trek = 0; P.i = i; setPuzzle(n, PUZZLES[n][i], again); }
function nextPuzzle() {
  if (P.endless) return nextEndless(P.n);
  const A = PUZZLES[P.n]; for (let k = 1; k <= A.length; k++) { const j = (P.i + k) % A.length; if (!solved.has(pid(P.n, j))) return openPuzzle(P.n, j); } openPuzzle(P.n, (P.i + 1) % A.length);
}

// Endless puzzles are made on this device by a second background worker, a few ahead of the player.
const pool = { 1: [], 2: [], 3: [] }; let maker = null, making = false;
async function makeOne(n) {
  try {
    if (!maker) {
      const code = await Promise.all(['core.js', 'engine.js', 'gen.js'].map(f => fetch(f).then(r => { if (!r.ok) throw 0; return r.text(); })));
      maker = new Worker(URL.createObjectURL(new Blob([code.join('\n')], { type: 'text/javascript' })));
    }
    return await new Promise((ok, no) => { maker.onmessage = e => ok(e.data.puzzle); maker.onerror = no; maker.postMessage({ id: 1, cmd: 'puzzle', n }); });
  } catch { maker = null; const A = PUZZLES[n]; return A[Math.floor(Math.random() * A.length)]; } // no worker here: draw from the collection
}
async function fill() {
  if (making || !P.endless || pool[P.n].length >= 3) return;
  making = true; const n = P.n, z = await makeOne(n); making = false;
  pool[n].push(z);
  if (P.endless && !P.trek && P.state === 'load' && pool[P.n].length) setPuzzle(P.n, pool[P.n].shift());
  if (route === 'puzzles' || P.state === 'load') fill();
}
function nextEndless(n) {
  P.endless = true; P.trek = 0; P.n = n;
  if (pool[n].length) setPuzzle(n, pool[n].shift());
  else { P.game = null; P.cur = null; P.state = 'load'; if (route === 'puzzles') render(); }
  fill();
}
function drawPuzzle(anim) {
  const g = P.game; if (!g) return draw(idle());
  const l = g.log[g.log.length - 1];
  draw({ g, flip: P.you === 'b', last: l ? [sq(l.from), sq(l.to)] : null, chk: g.check() ? (g.t > 0 ? g.wk : g.bk) : -1, legal: P.state !== 'done' && g.turn() === P.you ? g.moves() : [], arrow: P.arrow, anim, onMove: puzzleMove });
}
async function puzzleMove(u, dragged) {
  const line = P.cur[1].split(' '), g = P.game, d = g.move(u), an = dragged ? null : [sq(d.from), sq(d.to)];
  const o = g.over(), mate = o && o.why === 'checkmate';
  P.arrow = null; click(d.capture);
  // Later on there can be more than one way to finish. Any move that still mates in time is right.
  const book = P.book && u === line[P.step];
  if (!mate && !book && !(P.step > 0 && !o && P.left > 1 && Gen.holds(g, P.left - 1))) {
    P.state = 'no'; P.slips++; P.missed = true; P.run = 0; drawPuzzle(an); panel(); say('Not that one');
    await wait(550); if (P.game !== g) return; g.undo(); drawPuzzle(); return;
  }
  P.book = book; P.step++; P.left--; drawPuzzle(an);
  if (mate) { P.state = 'done'; puzzleSolved(); say('Checkmate. Solved.'); drawPuzzle(); return panel(); }
  P.state = 'yes'; panel(); await wait(480); if (P.game !== g) return;
  const r = g.move(P.book ? line[P.step] : Gen.defend(g, P.left)); P.step++; click(r.capture); drawPuzzle([sq(r.from), sq(r.to)]);
}
function puzzleSolved() {
  if (P.trek) trekDone(); else if (!P.endless) { solved.add(pid(P.n, P.i)); store.set('solved', [...solved]); }
  const t = today();
  if (isDaily()) t.puz = true;
  if (!P.again) {
    if (P.endless) stats.endless++;
    if (!P.missed) { P.run++; t.sprint++; stats.run = Math.max(stats.run, P.run); }
  }
  progress();
}
/* ---------- Journey: one level after another, for ever ---------- */
// Progress is kept on this device and, with an account, on the server too. wait = levels the server hasn't heard about yet.
const trek = Object.assign({ n: 0, stars: '', wait: [], next: null }, store.get('trek', {})), CHAPTER = 20;
const PLACES = ['The Gatehouse', 'Rainfall Road', 'The Broken Bridge', 'Raven Wood', 'The Drowned Keep', 'Thunder Pass', 'The High Wall', 'Eye of the Storm'];
const J = { chapter: null, by: 'journey', data: null, note: '' };
const saveTrek = () => store.set('trek', trek);
const starText = n => '\u2605'.repeat(n) + '\u2606'.repeat(3 - n);
const starSum = () => [...trek.stars].reduce((s, c) => s + +c, 0);
async function openTrek(l) {
  l = Math.max(1, Math.min(trek.n + 1, l)); const k = Ranks.kind(l); let cur = JOURNEY[l - 1] || (trek.next && trek.next.l === l && trek.next.cur);
  P.endless = false; P.trek = l; P.n = k;
  if (!cur) { // past the ready-made levels: make a new one, and remember it so it's the same after a restart
    P.game = null; P.cur = null; P.state = 'load'; if (route === 'level') render();
    while (making) await wait(100); making = true; cur = await makeOne(k); making = false;
    if (l === trek.n + 1) { trek.next = { l, cur }; saveTrek(); }
    if (P.trek !== l) return;
  }
  setPuzzle(k, cur);
}
function trekDone() {
  const l = P.trek, k = Ranks.kind(l), stars = P.slips ? P.slips === 1 ? 2 : 1 : 3, fresh = l === trek.n + 1, had = fresh ? 0 : +trek.stars[l - 1]; P.stars = stars;
  if (fresh) { trek.n = l; trek.next = null; }
  if (stars > had) { trek.stars = trek.stars.slice(0, l - 1) + stars + trek.stars.slice(l); trek.wait.push({ level: l, stars, fen: P.cur[0], moves: P.game.log.map(d => d.uci).join(' ') }); }
  saveTrek();
  if (fresh) { if (me) { P.xp = { gain: Ranks.TREK[k], was: Ranks.level(me.xp), now: me.xp + Ranks.TREK[k] }; me.xp = P.xp.now; } else P.xp = guestXp(Ranks.TREK[k]); }
  if (me) sendTrek(); nav();
}
let sendingTrek = false;
async function sendTrek() {
  if (sendingTrek || !me) return; sendingTrek = true; let clean = true;
  try {
    while (me && trek.wait.length) {
      const w = trek.wait[0], r = await fetch('api/level', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(w) });
      if (r.status !== 400 && !r.ok) { clean = false; break; }
      if (r.ok) { const j = await r.json(); if (me) me = j.me; }
      trek.wait.shift(); saveTrek();
    }
  } catch { clean = false; }
  sendingTrek = false;
  // Everything is sent, so the account now has the true picture, including levels beaten on other devices.
  if (clean && me && (me.journey.n !== trek.n || me.journey.stars !== trek.stars)) { trek.n = me.journey.n; trek.stars = me.journey.stars; saveTrek(); }
  nav(); if (route === 'journey') drawJourney();
}
function trekPanel() {
  const st = P.state, l = P.trek, mates = ['', 'one', 'two', 'three'][P.n];
  if (st === 'load') return `<h1>Level ${l}</h1><div class="stat">Building this level just for you. It takes a few seconds.</div><div class="tools">${btn('trekMap', 'Map')}</div>`;
  if (st === 'done') return `<h1>Level ${l} beaten</h1><p class="stars" role="img" aria-label="${P.stars} of 3 stars">${starText(P.stars)}</p>${P.xp ? xpLine(P.xp) : ''}${btn('trekNext', 'Level ' + (l + 1), 'big')}<div class="tools">${btn('trekMap', 'Map')}${btn('trekAgain', P.stars < 3 ? 'Try for 3 stars' : 'Replay')}</div>`;
  return `<h1>Level ${l}</h1><p class="sub">${full(P.you)} mates in ${mates}.${l % 10 ? '' : ' This is a big one.'}</p><div class="stat ${st === 'no' ? 'bad' : ''}" id="pst">${st === 'no' ? 'Not that one. Try again.' : st === 'yes' ? 'Right. Keep going.' : `Find the move for ${full(P.you)}.`}</div><p class="sub">${P.slips ? 'Beat it to move on.' : 'No misses and no hints earns 3 stars.'}</p><div class="tools">${btn('phint', 'Hint')}${btn('trekMap', 'Map')}</div>`;
}
function drawJourney() {
  const now = trek.n + 1, c = J.chapter ?? Math.floor(trek.n / CHAPTER), first = c * CHAPTER + 1, X = i => { const r = Math.floor(i / 5), k = i % 5; return 100 + (r % 2 ? 4 - k : k) * 150; }, Y = i => 90 + Math.floor(i / 5) * 128 + (i % 2 ? 16 : -8);
  // The road snakes across four rows and carries on into the next chapter.
  const line = n => { let d = `M${X(0) - 120} ${Y(0)}L${X(0)} ${Y(0)}`; for (let i = 1; i < n; i++) d += i % 5 ? `L${X(i)} ${Y(i)}` : `C${X(i) + (X(i) > 400 ? 90 : -90)} ${Y(i - 1)} ${X(i) + (X(i) > 400 ? 90 : -90)} ${Y(i)} ${X(i)} ${Y(i)}`; return d; };
  const done = Math.max(0, Math.min(CHAPTER, trek.n - first + 2)); let h = `<path d="${line(CHAPTER)}L-20 ${Y(19)}" fill="none" stroke="#f1cf83" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (done > 0) h += `<path d="${line(done)}" fill="none" stroke="#d4452f" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;
  for (let i = 0; i < CHAPTER; i++) {
    const l = first + i, x = X(i), y = Y(i), big = l % 10 === 0, r = big ? 39 : 29, beat = l <= trek.n, cur = l === now;
    const node = `<circle class="n" cx="${x}" cy="${y}" r="${r}" fill="${beat ? '#ffc72e' : cur ? '#fffdf6' : '#a6dcf5'}" stroke="${beat || cur ? '#22264d' : '#6fb4d8'}" stroke-width="4"/><text x="${x}" y="${y + 11}" fill="${beat || cur ? '#22264d' : '#33608a'}">${l}</text>${beat ? `<text class="s" x="${x}" y="${y + r + 21}">${starText(+trek.stars[l - 1])}</text>` : ''}`;
    h += (cur ? `<circle class="now" cx="${x}" cy="${y}" r="${r + 8}" fill="none" stroke="#d4452f" stroke-width="5"/>` : '') + (beat || cur ? `<a href="#level" data-lv="${l}" aria-label="Level ${l}${beat ? ', ' + trek.stars[l - 1] + ' of 3 stars' : ', next'}">${node}</a>` : node);
  }
  $('jmain').innerHTML = `<div class="jtop"><div><h1>Journey</h1><p class="lead">${trek.n ? `${trek.n} ${trek.n === 1 ? 'level' : 'levels'} beaten, ${starSum()} stars.` : 'Beat a level to unlock the next. It never runs out.'}</p></div>${btn('trekPlay', 'Play level ' + now, '')}</div><svg id="road" viewBox="0 0 800 570" role="group" aria-label="Map of levels ${first} to ${first + 19}">${h}</svg><div class="jnav">${btn('jprev', 'Back', 'alt', c ? '' : 'disabled')}<b>${PLACES[c % PLACES.length]}, levels ${first} to ${first + 19}</b>${btn('jnext', 'Ahead')}</div>`;
  drawLeaders();
}
function drawLeaders() {
  const val = r => J.by === 'xp' ? 'Level ' + Ranks.level(r.xp) : J.by === 'comp' ? (r.comp === null ? 'Unranked' : Ranks.RANKS[Ranks.rank(r.comp)].n + ' ' + r.comp) : `${r.journey} <small>${r.stars}\u2605</small>`, line = r => `<li class="${me && r.name === me.name ? 'me' : ''}"><span>${r.at}</span><b>${esc(r.name)}</b><span>${val(r)}</span></li>`, D = J.data;
  $('board2').innerHTML = `<h2>Leaderboard</h2>${seg('by', J.by, [['journey', 'Journey'], ['xp', 'Level'], ['comp', 'Ranked']])}` + (link.state === 'off' ? '<p class="lead">The leaderboard opens when online play is switched on. Your progress is saved here until then.</p>'
    : !D ? `<p class="lead">${J.note || 'Loading\u2026'}</p>` : `<ul class="lead2">${D.rows.map(line).join('')}${D.mine && D.mine.at > 100 ? line(D.mine) : ''}</ul><p class="lead small">${D.total} ${D.total === 1 ? 'player' : 'players'}.${me ? '' : ' <a href="#account">Sign in</a> to join.'}</p>`);
}
async function loadLeaders() { if (link.state === 'off') return; const by = J.by; try { const d = await api('GET', 'leaders?by=' + by); if (J.by === by) J.data = d; } catch (x) { J.note = esc(x.message); } if (route === 'journey') drawLeaders(); }
function openJourney() { drawJourney(); loadLeaders(); }
$('journey').addEventListener('click', e => {
  const a = e.target.closest('[data-lv]'); if (a) { e.preventDefault(); return playTrek(+a.dataset.lv); }
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.do) acts[b.dataset.do](); if (b.dataset.set === 'by') { J.by = b.dataset.v; J.data = null; J.note = ''; drawLeaders(); loadLeaders(); }
});
function playTrek(l) { J.chapter = null; P.trek = l; P.game = null; P.state = 'load'; openTrek(l); location.hash = '#level'; }

function puzzlePanel() {
  const A = PUZZLES[P.n], st = P.state, mates = ['', 'one', 'two', 'three'][P.n];
  const won = A.filter((_, i) => solved.has(pid(P.n, i))).length;
  const pickers = `<label class="l">Puzzles</label>${seg('pm', P.endless ? 'endless' : 'set', [['set', 'Collection'], ['endless', 'Endless']])}<label class="l">Level</label>${seg('pn', P.n, [[1, 'Mate in 1'], [2, 'Mate in 2'], [3, 'Mate in 3']])}`;
  if (st === 'load') return `<h1>Endless puzzles</h1><p class="sub">Every one is new and free, for as long as you like.</p><div class="stat">Making a mate in ${mates} for you. The first can take a few seconds.</div>${pickers}`;
  return `<h1>${full(P.you)} mates in ${mates}</h1><p class="sub">${isDaily() ? 'Today\'s puzzle. ' : ''}Only one first move works.</p>` +
    `<div class="stat ${st === 'done' ? 'good' : st === 'no' ? 'bad' : ''}" id="pst">${st === 'done' ? 'Checkmate, solved.' + (P.run > 1 ? ` That's ${P.run} in a row.` : '') : st === 'no' ? 'Not that one. Try again.' : st === 'yes' ? 'Right. Keep going.' : `Find the move for ${full(P.you)}.`}</div>` +
    `<div class="tools">${st === 'done' ? btn('pnext', 'Next puzzle', '') + btn('pagain', 'Replay') : btn('phint', 'Hint') + btn('pnext', 'Skip')}</div>` + pickers +
    (P.endless ? `<p class="sub">${stats.endless} endless ${stats.endless === 1 ? 'puzzle' : 'puzzles'} solved. In a row without a miss: ${P.run} now, ${stats.run} best.</p>`
      : `<p class="sub">${won} of ${A.length} solved</p><div class="dots">${A.map((_, i) => `<button type="button" data-puz="${i}" class="${solved.has(pid(P.n, i)) ? 'ok' : ''}" ${i === P.i ? 'aria-current="true"' : ''} aria-label="Puzzle ${i + 1}${solved.has(pid(P.n, i)) ? ', solved' : ''}">${i + 1}</button>`).join('')}</div>`);
}

/* ---------- Challenges ---------- */
const stats = Object.assign({ endless: 0, run: 0, live: 0, liveWon: 0 }, store.get('stats', {}));
const goals = new Set(store.get('goals', []));
const streak = Object.assign({ last: 0, run: 0, best: 0 }, store.get('streak', {}));
let day = store.get('day', null);
const SPRINT = 5;
function today() { if (!day || day.n !== dayNo()) day = { n: dayNo(), puz: false, sprint: 0, game: false }; return day; }
const streakNow = () => streak.last >= dayNo() - 1 ? streak.run : 0;

// What happened in a finished game, from the player's side.
function facts() {
  const L = S.game.log, mine = L.filter(d => d.color === S.you), z = L[L.length - 1];
  return { won: S.result.winner === S.you, level: S.level, me: S.you, moves: mine.length, clean: !S.help, clock: !!S.clocks, mate: S.result.why === 'checkmate', last: z ? (z.promo || Math.abs(z.piece)) : 0,
    lostQ: L.some(d => d.color !== S.you && Math.abs(d.capture) === 5), castled: mine.some(d => d.castle), promo: mine.some(d => d.promo) };
}
const DAILY = [
  ['as White', f => f.me === 'w'], ['in 30 moves or fewer', f => f.moves <= 30], ['without losing your queen', f => !f.lostQ], ['as Black', f => f.me === 'b'],
  ['after castling', f => f.castled], ['with a clock running', f => f.clock], ['by checkmate', f => f.mate],
];
const dailyGame = () => { const n = dayNo(), g = DAILY[(n + Math.floor(n / 7)) % 7]; return { level: [0, 1, 2, 1, 3, 0, 2][n % 7], t: g[0], ok: g[1] }; };
// Game goals have ok(facts). Counting goals have n and have().
const GOALS = [
  { id: 'first', t: 'First win', d: 'Beat any legend.', ok: () => true },
  { id: 'quick', t: 'Quick work', d: 'Win in 25 moves or fewer.', ok: f => f.moves <= 25 },
  { id: 'flash', t: 'Lightning', d: 'Checkmate in 15 moves or fewer.', ok: f => f.mate && f.moves <= 15 },
  { id: 'queen', t: 'Guard the queen', d: 'Win without losing your queen.', ok: f => !f.lostQ },
  { id: 'castle', t: 'Behind the walls', d: 'Castle, then win.', ok: f => f.castled },
  { id: 'black', t: 'Second to move', d: 'Beat Grudge or stronger as Black.', ok: f => f.me === 'b' && f.level >= 2 },
  { id: 'promo', t: 'Long march', d: 'Promote a pawn and win.', ok: f => f.promo },
  { id: 'knight', t: 'Knightfall', d: 'Give checkmate with a knight.', ok: f => f.mate && f.last === 2 },
  { id: 'pawn', t: 'Smallest sword', d: 'Give checkmate with a pawn.', ok: f => f.mate && f.last === 1 },
  { id: 'clock', t: 'Against the clock', d: 'Win a game with a clock running.', ok: f => f.clock },
  { id: 'giant', t: 'Giant killer', d: 'Beat Aurel or Vorax.', ok: f => f.level >= 5 },
  { id: 'ladder', t: 'All seven', d: 'Beat every legend.', n: 7, have: () => Object.keys(beaten).length },
  { id: 'e10', t: 'Warming up', d: 'Solve 10 endless puzzles.', n: 10, have: () => stats.endless },
  { id: 'e100', t: 'Hundred mates', d: 'Solve 100 endless puzzles.', n: 100, have: () => stats.endless },
  { id: 'e500', t: 'No end in sight', d: 'Solve 500 endless puzzles.', n: 500, have: () => stats.endless },
  { id: 'r5', t: 'Five straight', d: 'Solve 5 puzzles in a row without a miss.', n: 5, have: () => stats.run },
  { id: 'r20', t: 'Cold blood', d: 'Solve 20 puzzles in a row without a miss.', n: 20, have: () => stats.run },
  { id: 'set', t: 'Collector', d: 'Solve every puzzle in the collection.', n: PUZZLES[1].length + PUZZLES[2].length + PUZZLES[3].length, have: () => solved.size },
  { id: 'rules', t: 'Know the rules', d: 'Finish every rules lesson.', n: LESSONS.length, have: () => [...learnt].filter(k => k.startsWith('rule')).length },
  { id: 'opens', t: 'Good beginnings', d: 'Play through every opening.', n: OPEN.length, have: () => [...learnt].filter(k => k.startsWith('open')).length },
  { id: 'live', t: 'Face to face', d: 'Finish a live game.', n: 1, have: () => stats.live },
  { id: 'live5', t: 'Known in the hall', d: 'Win 5 live games.', n: 5, have: () => stats.liveWon },
  { id: 'week', t: 'Seven days', d: 'Finish all three daily challenges 7 days running.', n: 7, have: () => streak.best },
];
let toastT;
function toast(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 5000); }
// Call after anything that could finish a challenge. Pass the facts when a game against a legend has just been won.
function progress(f) {
  const t = today(), news = [];
  for (const g of GOALS) if (!goals.has(g.id) && (g.ok ? f && f.won && f.clean && g.ok(f) : g.have() >= g.n)) { goals.add(g.id); news.push(g.t); }
  const D = dailyGame();
  if (f && f.won && f.clean && f.level >= D.level && D.ok(f) && !t.game) { t.game = true; news.push('today\'s legend'); }
  if (t.puz && t.game && t.sprint >= SPRINT && streak.last !== t.n) {
    streak.run = streak.last === t.n - 1 ? streak.run + 1 : 1; streak.last = t.n; streak.best = Math.max(streak.best, streak.run);
    news.push('all of today\'s challenges');
    const w = GOALS.find(g => g.id === 'week'); if (streak.best >= 7 && !goals.has('week')) { goals.add('week'); news.push(w.t); }
  }
  store.set('day', t); store.set('streak', streak); store.set('stats', stats); store.set('goals', [...goals]);
  if (news.length) toast('Challenge complete: ' + news.join(', '));
}
function gameDone() {
  if (S.mode === 'live' && !S.result.off) { stats.live++; if (S.result.winner === S.you) stats.liveWon++; progress(); }
  if (S.mode === 'bot') progress(facts());
}
function drawChallenges() {
  const t = today(), D = dailyGame(), L = LEGENDS[D.level], n = streakNow(), all = t.puz && t.game && t.sprint >= SPRINT;
  const row = (done, title, text, act, label) => `<li class="${done ? 'ok' : ''}"><h3>${title}</h3><p>${text}</p>${done ? '<b class="tick">Done</b>' : btn(act, label, '')}</li>`;
  $('chtoday').innerHTML = `<h1>Today's challenges</h1><p class="lead">${all ? 'All three done. New ones arrive at midnight.' : 'Three new ones every day, free. They change at midnight.'} ${n ? `You're on a ${n}-day streak.` : 'Finish all three to start a streak.'}</p><ul class="three">` +
    row(t.puz, 'Daily puzzle', 'Mate in two. Only one first move works.', 'goPuzzle', 'Solve it') +
    row(t.sprint >= SPRINT, 'Puzzle sprint', `Solve ${SPRINT} puzzles without a miss or a hint. ${Math.min(SPRINT, t.sprint)} of ${SPRINT} so far.`, 'goSprint', 'Endless puzzles') +
    row(t.game, 'Beat ' + L.n, `Beat ${L.n} ${L.k} ${D.t}. A stronger legend counts too.`, 'goGame', 'Play ' + L.n) + '</ul>';
  $('chall').innerHTML = `<h2>Challenges to keep</h2><p class="lead">${goals.size} of ${GOALS.length} complete. No time limit. Games against legends count only if you use no hints or take-backs.</p><ul class="goals">` +
    GOALS.map(g => { const ok = goals.has(g.id), v = g.n ? Math.min(g.n, g.have()) : 0; return `<li class="${ok ? 'ok' : ''}"><b>${g.t}</b><span>${g.d}</span>${ok ? '<em>Done</em>' : g.n > 1 ? `<em>${v} / ${g.n}</em><i style="--p:${v / g.n}"></i>` : ''}</li>`; }).join('') + '</ul>';
}

/* ---------- Learn ---------- */
const T = { kind: null, i: 0, game: null, state: '', used: 0 };
const lessonFen = L => L.f.includes(' ') ? L.f : L.f + ' w - - 0 1';
function openLesson(kind, i) {
  T.kind = kind; T.i = i; T.state = ''; T.used = 0; T.last = null; T.arrow = null;
  T.game = new Game(kind === 'open' ? START : lessonFen(LESSONS[i]));
  if (kind === 'open') T.line = (OPEN[i][1] + ' ' + OPEN[i][3]).split(' ');
  render();
}
function drawLesson(anim) {
  const g = T.game || new Game();
  let legal = [];
  if (T.kind && T.state !== 'done') { legal = g.moves().filter(m => Math.abs(g.b[to(m)]) !== 6); if (T.kind === 'open') { const u = nextBook(); legal = legal.filter(m => uci(m) === u); } }
  const u = T.kind === 'open' && T.state !== 'done' ? nextBook() : null;
  draw({ g, flip: false, last: T.last, chk: T.kind && g.check() ? (g.t > 0 ? g.wk : g.bk) : -1, legal, arrow: u ? [sq(u.slice(0, 2)), sq(u.slice(2, 4))] : T.arrow, anim, onMove: lessonMove });
}
function nextBook() { const s = T.line[T.game.log.length]; if (!s) return null; const g = T.game, m = g.moves().find(v => g.san(v).replace(/[+#]/g, '') === s); return m ? uci(m) : null; }
async function lessonMove(u, dragged) {
  const g = T.game, d = g.move(u), an = dragged ? null : [sq(d.from), sq(d.to)]; T.last = [sq(d.from), sq(d.to)]; click(d.capture);
  const done = () => { T.state = 'done'; learnt.add(T.kind + T.i); store.set('learnt', [...learnt]); progress(); say('Done'); tourTalk(true); drawLesson(an); panel(); };
  if (T.kind === 'open') { if (g.log.length === T.line.length) return done(); drawLesson(an); return panel(); }
  const L = LESSONS[T.i]; T.used++;
  if (L.goal === 'take') {
    // Only White moves in these lessons, so hand the turn straight back.
    T.game = new Game(d.fen.replace(' b ', ' w ').replace(/ [a-h]6 /, ' - ')); T.state = '';
    if (!T.game.b.some((p, s) => !(s & 136) && p < 0 && p !== -6)) return done();
    drawLesson(an); return panel();
  }
  const ok = L.goal === 'mate' ? (g.over() && g.over().why === 'checkmate') : L.goal(d);
  if (ok) return done();
  T.state = 'no'; tourTalk(false); drawLesson(an); panel(); await wait(650); if (T.game !== g) return; g.undo(); T.last = null; drawLesson();
}
function learnPanel() {
  if (!T.kind) return `<h1>Learn chess</h1><p class="sub">Pick anything. You learn each one by doing it on the board.</p><div class="meet">${folk()}<div><b>New to chess?</b> ${Coach.get(coachId()).n} can walk you through it.<div class="tools">${btn('coachTour', 'Tutorial', '')}${btn('goCoach', 'Ask a question')}</div></div></div><h2>Pieces and rules</h2><ul class="list">${LESSONS.map((l, i) => `<li><button type="button" data-les="${i}">${piece(l.p)}${l.t}${learnt.has('rule' + i) ? '<em>done</em>' : ''}</button></li>`).join('')}</ul><h2>Openings</h2><ul class="list">${OPEN.map((o, i) => `<li><button type="button" data-ope="${i}">${o[0]}${learnt.has('open' + i) ? '<em>done</em>' : ''}</button></li>`).join('')}</ul>`;
  const done = T.state === 'done';
  if (T.kind === 'open') {
    const o = OPEN[T.i], n = T.game.log.length;
    let h = ''; T.line.forEach((s, i) => { if (!(i & 1)) h += `<span>${(i >> 1) + 1}.</span>`; h += `<button type="button" disabled ${i === n ? 'aria-current="true"' : ''} style="${i > n ? 'opacity:.5' : ''}">${s}</button>`; });
    return `<h1>${o[0]}</h1><p class="sub">${o[2]}</p><div class="stat ${done ? 'good' : ''}">${done ? 'That\'s the main line. Try it against a legend.' : `Follow the arrow. ${full(T.game.turn())} plays ${T.line[n]}.`}</div><div class="moves">${h}</div><div class="tools">${done ? btn('lnext', 'Next opening', '') : btn('lagain', 'Start over')}${btn('lall', 'All lessons')}</div>`;
  }
  const L = LESSONS[T.i];
  return `<h1>${L.t}</h1><p class="sub">${L.x}</p><div class="stat ${done ? 'good' : T.state === 'no' ? 'bad' : ''}">${done ? 'Done' + (L.n ? ` in ${T.used} ${T.used === 1 ? 'move' : 'moves'}${T.used > L.n ? `. It can be done in ${L.n}.` : ', the fewest possible.'}` : '. That\'s it.') : T.state === 'no' ? 'Not quite. Try another move.' : L.n ? `Moves used: ${T.used}. It can be done in ${L.n}.` : 'White to move.'}</div><div class="tools">${done ? btn('lnext', 'Next lesson', '') : ''}${btn('lagain', 'Start over')}${btn('lall', 'All lessons')}</div>`;
}

/* ---------- Coach and tutorial ---------- */
const chat = []; let picking = false, note1 = '';
const coachId = () => pref.coach || Coach.COACHES[0].id, folk = (id = coachId(), x = '') => `<div class="person ${x}" data-who="${id}">${Coach.person(id)}</div>`;
// The coaches' lines are recordings, one file per coach. Only the words on screen matter if a file can't be loaded.
const packs = {}; let ears = null, saying = [], sayNo = 0, lips = 0;
const pack = id => packs[id] = packs[id] || fetch(`voices/${id}.bin?v=${Voices.v}`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).catch(e => { delete packs[id]; throw e; });
const mouth = (id, on, open) => document.querySelectorAll('.person').forEach(e => { const me1 = e.dataset.who === id; e.classList.toggle('lively', me1 && on); e.classList.toggle('talk', me1 && open); });
function hush() { sayNo++; clearInterval(lips); for (const s of saying) try { s.stop(); } catch { /* not started */ } saying = []; mouth('', false, false); }
async function speak(say2, id = coachId()) {
  hush(); const my = sayNo, L = [].concat(say2).filter(Boolean), V = Voices[id]; if (pref.mute || !V) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') await Promise.race([ac.resume(), wait(400)]); if (ac.state !== 'running') return; // browsers stay silent until the first click
    if (!ears) { ears = ac.createAnalyser(); ears.fftSize = 512; ears.connect(ac.destination); }
    const all = await pack(id), clips = (await Promise.all(L.map(t => { const p = V[Coach.key(t)]; return p && ac.decodeAudioData(all.slice(p[0], p[0] + p[1])); }))).filter(Boolean);
    if (my !== sayNo || !clips.length) return;
    let t = ac.currentTime + 0.05; for (const b of clips) { const s = ac.createBufferSource(); s.buffer = b; s.connect(ears); s.start(t); saying.push(s); t += b.duration + 0.12; }
    const w = new Uint8Array(ears.fftSize); // the mouth follows the sound
    lips = setInterval(() => { if (ac.currentTime > t) return hush(); ears.getByteTimeDomainData(w); let n = 0; for (const v of w) n += (v - 128) ** 2; mouth(id, true, Math.sqrt(n / w.length) > 6); }, 75);
  } catch { /* no sound here: the words are on screen */ }
}
// Nobody gets coaching in the middle of a game.
const midGame = () => S && !S.result && !S.viewed && (S.mode === 'live' || S.game.log.length > 0);
const newcomer = () => !store.get('toured', false) && !trek.n && !learnt.size && !solved.size && !Object.keys(beaten).length && !xpNow() && !store.get('game', null);
function drawCoach() {
  const e = $('cobox'), c = Coach.get(coachId()), first = !pref.coach;
  if (first || picking) {
    e.innerHTML = `<h1>${first ? 'Pick your coach' : 'Change your coach'}</h1><p class="lead">${first ? 'They\'ll teach you the game, and you can talk to them whenever you\'re not in a match.' : 'Listen to each one, then choose.'}</p><div class="pickc">${Coach.COACHES.map(k => `<div>${folk(k.id)}<h2>${k.n}</h2><p>${k.d}</p><button type="button" class="btn alt" data-hear="${k.id}">Hear ${k.n.split(' ').pop()}</button><button type="button" class="btn" data-choose="${k.id}">Choose</button></div>`).join('')}</div>` +
      (first ? `<div class="tools fit" style="margin-top:18px">${btn('coachSkip', 'I already know chess')}</div>` : ''); return;
  }
  if (midGame()) { hush(); e.innerHTML = `<div class="talkto">${folk()}<div><h1>After your game</h1><p class="lead">You're in the middle of a game, and I don't coach during those. Finish it and come and find me.</p><div class="tools fit"><a class="btn" href="#${S.mode === 'live' ? 'online' : 'play'}">Back to your game</a></div></div></div>`; return; }
  if (!chat.length) chat.push({ t: note1 || `${c.hello} ${Coach.L.ask}` }); note1 = '';
  const at = store.get('tour', 0), old = $('ask') ? $('ask').value : '';
  e.innerHTML = `<div class="talkto"><div>${folk()}<div class="tools">${btn('coachTour', at ? 'Continue tutorial' : 'Tutorial', '')}${btn('coachPick', 'Change coach')}</div>` +
    `<div class="tools">${btn('coachMute', pref.mute ? 'Turn voice on' : 'Turn voice off')}</div>` +
    `</div><div><h1>${c.n}</h1><div id="chat" aria-live="polite" style="margin-top:14px">${chat.map(m => `<div class="${m.you ? 'you' : ''}">${esc(m.t)}${m.go ? `<br><a class="btn" href="#${m.go[1]}">${esc(m.go[0])}</a>` : ''}</div>`).join('')}</div><div class="asks">${asks().map(q => `<button type="button" data-ask="${esc(q)}">${esc(q)}</button>`).join('')}</div><form id="askform"><input class="field" id="ask" maxlength="200" autocomplete="off" placeholder="Ask about chess or this game" aria-label="Your question"><button class="btn">Ask</button></form></div></div>`;
  $('ask').value = old; $('chat').scrollTop = 1e6;
}
// Four suggestions, changing as the talk goes on.
const asks = () => { const said = new Set(chat.filter(m => m.you).map(m => m.t)), n = said.size, pool = [...Coach.START, ...Coach.FAQ.map(f => f.q)].filter(q => !said.has(q)); return n ? [0, 1, 2, 3].map(i => pool[(n * 7 + i * 9) % pool.length]).filter((q, i, a) => a.indexOf(q) === i) : pool.slice(0, 4); };
function askCoach(t) {
  t = t.trim(); if (!t || midGame()) return drawCoach(); const x = xpNow(), l = Ranks.level(x);
  const r = Coach.answer(t, coachId(), { name: me ? me.name : '', level: l, toNext: Ranks.total(l + 1) - x, journey: trek.n, beaten: Object.keys(beaten), solved: solved.size, rank: unlocked() ? Ranks.RANKS[Ranks.rank(me.comp.points)].n : '', legends: LEGENDS.map(L => [L.n, L.n + ' ' + L.k + '. ' + L.d]), openings: OPEN.map(o => [o[0], o[2]]) });
  chat.push({ you: true, t }, { t: r.text, go: r.go }); if (chat.length > 60) chat.splice(0, 2); $('ask').value = ''; drawCoach(); $('ask').focus({ preventScroll: true }); speak(r.say);
}
$('coach').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.hear) { const c = Coach.get(d.hear); pref.mute = false; speak([c.hello, Coach.L.sound], c.id); return; }
  if (d.choose) { const first = !pref.coach; pref.coach = d.choose; keep(); picking = false; chat.length = 0; if (first) return acts.coachTour(); drawCoach(); return speak(Coach.get(d.choose).hello); }
  if (d.ask) return askCoach(d.ask); if (d.do) acts[d.do]();
});
$('coach').addEventListener('submit', e => { e.preventDefault(); askCoach($('ask').value); });

function tourStep(n) {
  n = Math.max(0, Math.min(Coach.TOUR.length - 1, n)); store.set('toured', true); store.set('tour', n && n < Coach.TOUR.length - 1 ? n : 0);
  const s = Coach.TOUR[n]; T.tour = n; T.kind = null; T.game = null; T.last = null; T.state = '';
  if (s.les !== undefined) openLesson('rule', s.les); else render();
  speak([n ? '' : Coach.get(coachId()).hello, s.x || LESSONS[s.les].x]);
}
// The coach reacts to each try during the tutorial.
function tourTalk(ok) { if (route !== 'tutorial') return; const c = Coach.get(coachId()); T.word = Coach.pick(ok ? c.yes : c.no, Math.random); speak(T.word); }
function tutorPanel() {
  const n = T.tour, s = Coach.TOUR[n], L = s.les !== undefined ? LESSONS[s.les] : null, done = T.state === 'done', no = T.state === 'no', say2 = L ? (done || no ? T.word : L.x) : (n ? '' : Coach.get(coachId()).hello + ' ') + s.x;
  return `<div class="tutor">${folk()}<div><h1>${L ? L.t : s.t}</h1><div class="bub">${esc(say2)}</div></div></div>` +
    (L ? `<div class="stat ${done ? 'good' : no ? 'bad' : ''}">${done ? 'Done. On to the next.' : no ? 'Try another move.' : L.goal === 'take' ? `Your turn. ${T.used ? `Moves used: ${T.used}.` : 'Tap a white piece, then where it should go.'}` : 'Your turn, as White.'}</div>` : '') +
    (s.end ? btn('tourBot', 'Play Thistle', 'big') + `<div class="tools">${btn('trekPlay', 'Start the Journey')}${btn('goCoach', 'Talk to me')}</div>` : btn('tourNext', L && !done ? 'Skip this one' : 'Next', 'big' + (L && !done ? ' alt' : ''))) +
    `<div class="steps" role="img" aria-label="Step ${n + 1} of ${Coach.TOUR.length}">${Coach.TOUR.map((_, i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div><div class="tools">${n ? btn('tourBack', 'Back') : ''}${btn('tourSay', 'Say it again')}${s.end ? '' : btn('tourQuit', 'Leave tutorial')}</div>`;
}

/* ---------- Live games ---------- */
const S0 = {};
const link = { state: 'try', ws: null, ready: false, online: 0, playing: 0, waiting: null, note: '', tries: 0,
  send(o) { if (this.ready) this.ws.send(JSON.stringify(o)); } };
async function connect() {
  if (link.ws) return;
  try { const r = await fetch('api/status', { cache: 'no-store' }); const j = await r.json(); if (!j.ok) throw 0; } catch {
    if (link.tries === 0 && !SITE.server) { link.state = 'off'; if (route === 'account') drawAccount(); return refreshOnline(); }
    return setTimeout(connect, Math.min(15000, 1000 * 2 ** link.tries++));
  }
  link.tries++;
  await loadMe(); nav(); if (route === 'account') openAccount();
  if (link.ws) return;
  const ws = link.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/live');
  ws.onopen = () => {
    link.ready = true; link.state = 'on'; link.tries = 1; link.send({ t: 'name', name: pref.name || 'Guest' });
    const seat = store.get('seat', null), j = /^#join-([A-Za-z0-9]{6})$/.exec(location.hash);
    if (j && !(seat && seat.id === j[1].toUpperCase())) { link.send({ t: 'join', id: j[1] }); }
    else if (seat) link.send({ t: 'join', id: seat.id, token: seat.token });
    refreshOnline();
  };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } if (hear[m.t]) hear[m.t](m); };
  ws.onclose = () => { link.ws = null; link.ready = false; calls.clear(); drawCall(); link.state = 'try'; if (link.waiting && link.waiting.kind === 'find') { link.waiting = null; } refreshOnline(); setTimeout(connect, 1000); };
}
const refreshOnline = () => { nav(); if (route === 'online') { if (inGame()) { bars(); panel(); } else { const a = document.activeElement; if (!(a && (a.id === 'nick' || a.id === 'friend'))) panel(); } } };
const mine = m => S && S.mode === 'live' && S.id === m.id;
const hear = {
  status(m) { link.online = m.online; link.playing = m.playing; if (!inGame()) refreshOnline(); },
  waiting(m) { link.waiting = { kind: 'find', time: m.time, comp: m.comp }; link.note = ''; refreshOnline(); },
  idle() { link.waiting = null; refreshOnline(); },
  invite(m) { store.set('seat', { id: m.id, token: m.token }); link.waiting = { kind: 'invite', to: m.to, here: m.here, url: (SITE.server ? SITE.server + '/' : location.origin + location.pathname) + '#join-' + m.id }; link.note = ''; S0.copied = false; if (route !== 'online') go('online'); refreshOnline(); },
  expired(m) { store.set('seat', null); link.waiting = null; link.note = m.msg || 'That invite ran out. Make a new one.'; if (m.msg && route !== 'online') toast(m.msg); refreshOnline(); },
  gone(m) { store.set('seat', null); link.waiting = null; if (S && S.mode === 'live' && !S.result) { S = null; } link.note = m.msg; if (/^#join-/.test(location.hash)) go('online'); render(); },
  challenged(m) { calls.set(m.id, m); drawCall(); click(true); say(m.from + ' challenges you'); },
  uncalled(m) { calls.delete(m.id); drawCall(); },
  kicked(m) { me = null; book = null; store.set('seat', null); if (S && S.mode === 'live') S = null; form = 'in'; acctNote = m.msg; go('account'); render(); },
  error(m) { if (route !== 'online') toast(m.msg); if (inGame()) S.note = m.msg; else link.note = m.msg; refreshOnline(); },
  moved() { link.note = 'You opened this game in another tab.'; S = null; render(); },
  game(m) {
    if (m.result && !(S && S.id === m.id) && route !== 'online') { store.set('seat', null); return link.send({ t: 'leave' }); } // a finished game from earlier: don't drag the player back to it
    store.set('seat', { id: m.id, token: m.token }); link.waiting = null; link.note = '';
    const same = S && S.id === m.id, g = new Game(); for (const u of m.moves) g.move(u);
    S = { mode: 'live', id: m.id, you: m.you, game: g, at: null, flip: same ? S.flip : m.you === 'b', result: m.result, names: m.names, clocks: m.clocks, running: m.running, since: performance.now(), draw: m.draw, here: m.here, inc: 0, review: null, ratings: m.ratings, rated: m.rated, comp: m.comp, saved: m.saved }; calls.delete(m.id); drawCall();
    if (!same) { click(true); say('Game started. You are ' + full(m.you)); }
    hush(); if (route !== 'online' || /^#join-/.test(location.hash)) go('online'); render();
  },
  move(m) {
    if (!mine(m)) return;
    if (m.ply === S.game.log.length + 1) push(m.uci);
    S.clocks = m.clocks; S.running = m.running; S.since = performance.now(); S.draw = m.draw;
    if (inGame()) { bars(); panel(); }
  },
  over(m) { if (!mine(m) || S.result) return; S.clocks = m.clocks; S.running = false; S.draw = null; S.saved = m.saved; S.change = m.change; if (m.change) { S.ratings = { w: m.change.w.now, b: m.change.b.now }; if (me) { if (S.comp) me.comp.points = m.change[S.you].now; else me.rating = m.change[S.you].now; } } if (me && m.xp && m.xp[S.you]) { S.xp = m.xp[S.you]; me.xp = S.xp.now; } else if (!me && m.result.winner === S.you) S.xp = guestXp(Ranks.WIN.online); end(m.result); if (m.result.off) store.set('seat', null); },
  draw(m) { if (mine(m)) { S.draw = m.by; panel(); } },
  left(m) { if (mine(m)) { S.here = { ...S.here, [other(S.you)]: false }; S.note = S.result ? 'Your opponent has left.' : 'Your opponent lost connection. They have a minute to come back.'; bars(); panel(); } },
  back(m) { if (mine(m)) { S.here = { w: true, b: true }; S.note = ''; bars(); panel(); } },
  rematch(m) { if (mine(m)) { S.rematch = m.by; panel(); } },
};

/* ---------- Accounts ---------- */
let me = null, canClaim = false, form = 'up', book = null, code = '', acctNote = '';
async function api(method, path, body) {
  let r; try { r = await fetch('api/' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }); } catch { throw new Error('No connection. Try again.'); }
  let j = {}; try { j = await r.json(); } catch { /* no details */ }
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}
async function loadMe() { try { const r = await api('GET', 'me'); me = r.me; canClaim = r.canClaim; } catch { me = null; } if (me) { sendWins(); sendTrek(); } }
const relink = () => { if (link.ws) link.ws.close(); }; // sign the live connection in or out too
const input = (id, label, type, auto, x = '') => `<label class="l" for="${id}">${label}</label><input class="field" id="${id}" name="${id}" type="${type}" autocomplete="${auto}" required ${x}>`;
const when = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const codeBox = () => code ? `<div class="stat good"><b>Write down your recovery code</b><p>It's the only way back in if you forget your password. It won't be shown again.</p><p class="code">${esc(code)}</p><div class="tools">${btn('codeCopy', 'Copy code')}${btn('codeOk', 'I\'ve saved it', '')}</div>${newcomer() ? `<p>New to chess?</p><div class="tools">${btn('goCoach', 'Meet your coach')}</div>` : ''}</div>` : '';
const gameLine = (g, i, src) => { const mine = me && (g.w === me.name ? 'w' : g.b === me.name ? 'b' : null), r = !g.winner ? 'Draw' : src === 'mine' && mine ? (g.winner === mine ? 'Won' : 'Lost') : full(g.winner) + ' won'; return `<li><span><b>${esc(g.w)}</b> v <b>${esc(g.b)}</b></span><small>${r} by ${esc(g.why)}, ${Math.ceil(g.moves.length / 2)} moves, ${g.comp ? 'competitive' : esc(g.tc)}, ${when(g.ended)}</small><button type="button" class="btn alt" data-view="${src}:${i}">View</button></li>`; };

function drawAccount() {
  const e = $('acctbox'); let h = '';
  if (link.state === 'off') h = '<h1>Accounts</h1><p class="lead">Accounts come with online play, which isn\'t switched on yet. You don\'t need one for bots, puzzles, challenges or lessons.</p>';
  else if (!me) {
    const T = { up: ['Create your account', 'Free. No email needed. Friends can challenge you by your username.'], in: ['Sign in', 'Welcome back.'], rec: ['Forgot your password?', 'Enter the recovery code you were given when you signed up, then choose a new password.'] }[form];
    h = `<h1>${T[0]}</h1><p class="lead">${T[1]}</p><form id="acctform" class="card">${input('uname', 'Username', 'text', 'username', 'maxlength="20" autocapitalize="off" spellcheck="false"')}` +
      (form === 'rec' ? input('ucode', 'Recovery code', 'text', 'off', 'autocapitalize="characters" spellcheck="false"') : '') +
      input('upass', form === 'in' ? 'Password' : 'New password, 8 or more characters', 'password', form === 'in' ? 'current-password' : 'new-password', form === 'in' ? '' : 'minlength="8"') +
      `<p class="err" role="alert">${esc(acctNote)}</p><button class="btn big" type="submit">${{ up: 'Create account', in: 'Sign in', rec: 'Set new password' }[form]}</button></form><div class="links">` +
      [['up', 'Create an account'], ['in', 'I have an account'], ['rec', 'Forgot password']].filter(f => f[0] !== form).map(f => `<button type="button" data-form="${f[0]}">${f[1]}</button>`).join('') +
      '</div><p class="lead small">We keep your username, your games and a scrambled copy of your password. Games between people are checked for computer help, including whether you switch away from the page on your turn.</p>';
  } else {
    h = codeBox() + `<h1>${esc(me.name)}</h1>${levelBar()}${Ranks.level(me.xp) >= Ranks.UNLOCK ? rankCard() + `<p class="lead">${me.comp.wins} won, ${me.comp.losses} lost, ${me.comp.draws} drawn in competitive.</p>` : `<p class="lead">Competitive unlocks at level ${Ranks.UNLOCK}.</p>`}<p class="lead">Casual rating ${me.rating}. ${me.wins} won, ${me.losses} lost, ${me.draws} drawn. Tell friends your username and they can challenge you.</p><div class="tools fit">${btn('goOnline', 'Play online', '')}${installer ? btn('install', 'Install the app') : ''}${me.admin ? `<a class="btn alt" href="${SITE.server || ''}/admin" target="_blank" rel="noopener">Admin panel</a>` : ''}${btn('signout', 'Sign out')}</div><p class="err" role="alert">${esc(acctNote)}</p>`;
    h += '<h2>Your latest games</h2>' + (book && book.games.length ? `<ul class="games">${book.games.map((g, i) => gameLine(g, i, 'mine')).join('')}</ul>` : '<p class="lead">Games you play against people appear here.</p>');
    if (book && book.blocks.length) h += `<h2>Blocked players</h2><ul class="games">${book.blocks.map(n => `<li><span><b>${esc(n)}</b></span><button type="button" class="btn alt" data-unblock="${esc(n)}">Unblock</button></li>`).join('')}</ul>`;
    if (canClaim) h += `<h2>Run this site?</h2><p class="lead">Nobody is the admin yet. Enter the admin code from your server to review reports and suspend players.</p><form id="claimform" class="card">${input('acode', 'Admin code', 'text', 'off', 'spellcheck="false"')}<button class="btn big" type="submit">Become admin</button></form>`;
    h += `<details><summary>Delete my account</summary><form id="delform" class="card"><p>This removes your account, rating and blocks for good. Your past games stay in your opponents' history as "Deleted player".</p>${input('dpass', 'Your password', 'password', 'current-password')}<button class="btn big" type="submit">Delete my account</button></form></details>`;
  }
  e.innerHTML = h;
}
async function openAccount() { drawAccount(); if (me) { try { book = await api('GET', 'mine'); me = book.me; } catch (x) { acctNote = x.message; } if (route === 'account') drawAccount(); nav(); } }
const signedIn = r => { me = r.me; sendWins(); sendTrek(); code = r.recovery || ''; acctNote = ''; book = null; relink(); api('GET', 'me').then(x => { canClaim = x.canClaim; openAccount(); }).catch(() => {}); };
const FORMS = {
  async acctform(f) { const b = { name: f.uname.value.trim(), pass: f.upass.value }; if (form === 'rec') b.code = f.ucode.value; signedIn(await api('POST', { up: 'signup', in: 'login', rec: 'recover' }[form], b)); },
  async claimform(f) { me = (await api('POST', 'claim', { code: f.acode.value })).me; canClaim = false; toast('You\'re the admin of this site'); openAccount(); },
  async delform(f) { await api('POST', 'delete', { pass: f.dpass.value }); me = null; book = null; form = 'up'; acctNote = ''; toast('Your account is deleted'); relink(); drawAccount(); nav(); },
};
$('acctbox').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, b = f.querySelector('[type=submit]'); if (b.disabled) return; b.disabled = true;
  try { await FORMS[f.id](f); } catch (x) { b.disabled = false; acctNote = x.message; const r = f.querySelector('.err') || document.querySelector('#acctbox .err'); if (r) r.textContent = x.message; }
});
async function viewGame(g) {
  if (S && !S.result && S.game.log.length) return toast('Finish the game you have open first.');
  const n = new Game(); for (const u of g.moves) n.move(u);
  S = { mode: 'local', viewed: true, game: n, at: null, flip: !!me && g.b === me.name, result: { winner: g.winner, why: g.why }, names: { w: g.w, b: g.b }, clocks: null, running: false, inc: 0 };
  location.hash = '#play'; render();
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-view],[data-unblock],[data-form]'); if (!b) return; const d = b.dataset;
  if (d.form) { form = d.form; acctNote = ''; drawAccount(); $('uname').focus(); }
  if (d.unblock) { try { await api('POST', 'block', { name: d.unblock, on: false }); } catch (x) { acctNote = x.message; } openAccount(); }
  if (d.view) { viewGame(book.games[d.view.split(':')[1]]); }
});
$('acctbox').addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) acts[b.dataset.do](); });

/* Challenges sent to you by username, shown on every page. */
const calls = new Map();
function drawCall() {
  const m = [...calls.values()].pop(), e = $('call'); e.hidden = !m; if (!m) return;
  e.innerHTML = `<p><b>${esc(m.from)}</b>${m.rating ? ` (${m.rating})` : ''} challenges you. ${timeName(m.time)} each, you play ${full(m.you)}.</p><div>${btn('accept', 'Accept', '', `data-id="${m.id}"`)}${btn('decline', 'Decline', 'alt', `data-id="${m.id}"`)}</div>`;
}
$('call').addEventListener('click', e => {
  const b = e.target.closest('[data-do]'); if (!b) return; const id = b.dataset.id;
  if (b.dataset.do === 'accept' && S && S.mode === 'live' && !S.result) return toast('Finish your current game first.');
  link.send({ t: b.dataset.do === 'accept' ? 'join' : 'decline', id }); calls.delete(id); drawCall();
});

/* Report and block, offered after a live game. */
const rival = () => S && S.mode === 'live' && me && S.ratings && S.ratings[other(S.you)] != null ? S.names[other(S.you)] : null;
function openReport(name, game) {
  const d = $('report'); d.innerHTML = `<form method="dialog"><h2>Report ${esc(name)}</h2><label class="l" for="why">What happened?</label><select class="field" id="why"><option value="cheating">Cheating</option><option value="name">Offensive name</option><option value="stalling">Stalling or quitting</option><option value="harassment">Unwanted challenges</option><option value="other">Something else</option></select><label class="l" for="note">Anything to add? (optional)</label><textarea class="field" id="note" rows="3" maxlength="500"></textarea><p class="err" role="alert"></p><div class="tools"><button class="btn" value="send">Send report</button><button class="btn alt" value="no" formnovalidate>Cancel</button></div></form>`;
  d.querySelector('form').onsubmit = async e => {
    if (e.submitter && e.submitter.value !== 'send') return; e.preventDefault();
    try { await api('POST', 'report', { name, game, reason: $('why').value, note: $('note').value }); d.close(); toast('Report sent. Thank you.'); } catch (x) { d.querySelector('.err').textContent = x.message; }
  };
  d.showModal();
}

/* ---------- Install as an app ---------- */
let installer = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; $('install').hidden = false; if (route === 'account') drawAccount(); });
addEventListener('appinstalled', () => { installer = null; $('install').hidden = true; });
{ const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !navigator.standalone; if (ios) $('install').hidden = false; }
$('install').onclick = () => acts.install();
document.addEventListener('visibilitychange', () => { if (!document.hidden && S && S.mode === 'live' && !S.result && S.game.turn() === S.you) link.send({ t: 'away' }); });

/* ---------- Routing and events ---------- */
function go(r) { if (location.hash !== '#' + r) { history.replaceState(null, '', '#' + r); } route = r; }
function nav() {
  document.querySelectorAll('#nav nav a').forEach(a => a.hash === '#' + ({ level: 'journey', tutorial: 'coach' }[route] || route) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('acct').textContent = me ? me.name : 'Sign in';
  route === 'account' ? $('acct').setAttribute('aria-current', 'page') : $('acct').removeAttribute('aria-current');
  if (SITE.app) hud();
  $('back').hidden = !(S && S.mode === 'live' && !S.result && route !== 'online');
}
// The downloaded game's main menu and game bar.
const unlocked = () => me && Ranks.level(me.xp) >= Ranks.UNLOCK;
function hud() {
  const open = S && !S.result && !S.viewed && (S.mode === 'live' || S.game.log.length), c = document.querySelector('[data-m=cont]');
  document.body.classList.toggle('top', route === 'home');
  c.hidden = !open; if (open) c.hash = S.mode === 'live' ? '#online' : '#play';
  $('card').innerHTML = `<b class="who">${me ? esc(me.name) : 'Guest'}</b>${levelBar()}${unlocked() ? rankCard() : ''}`;
  $('chip').innerHTML = (unlocked() ? badge(Ranks.rank(me.comp.points)) : '') + 'Level ' + Ranks.level(xpNow());
  $('where').textContent = { play: S && inGame() ? '' : 'Play bots', online: S && inGame() ? (S.comp ? 'Competitive' : '') : S0.only === 'comp' ? 'Competitive' : 'Play online', puzzles: 'Puzzles', journey: 'Journey', level: 'Journey', challenges: 'Challenges', learn: 'Learn', coach: 'Coach', tutorial: 'Tutorial', account: me ? 'Your profile' : 'Account' }[route] || '';
}
function startMenu() {
  document.body.classList.add('app'); const L = $('items'), say1 = a => { $('desc').textContent = a ? a.dataset.d : ''; };
  for (const e of ['focusin', 'pointerover']) L.addEventListener(e, v => { const a = v.target.closest('a'); if (a) say1(a); });
  L.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; click(); if (a.dataset.m !== 'cont') S0.only = a.dataset.m || ''; });
  $('mfoot').addEventListener('click', e => { const f = e.target.dataset.f; if (f === 'sound') $('sound').onclick(); if (f === 'full') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); if (f === 'quit') window.close(); });
  addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && route === 'level') { location.hash = '#journey'; return; }
    if (e.key === 'Escape' && route !== 'home' && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { location.hash = '#home'; return; }
    if (route !== 'home' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault(); const A = [...L.querySelectorAll('a:not([hidden])')], i = A.indexOf(document.activeElement), n = i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + A.length) % A.length; A[n].focus();
  });
}
function panel() {
  const p = $('panel'), a = document.activeElement, f = a && p.contains(a) ? (a.id ? '#' + a.id : a.dataset.do ? `[data-do="${a.dataset.do}"]` : a.dataset.set ? `[data-set="${a.dataset.set}"][data-v="${a.dataset.v}"]` : a.dataset.ply ? `[data-ply="${a.dataset.ply}"]` : null) : null;
  p.innerHTML = inGame() ? gamePanel() : { play: setupPanel, online: onlinePanel, puzzles: puzzlePanel, level: trekPanel, learn: learnPanel, tutorial: tutorPanel }[route]();
  if (f) { const e = p.querySelector(f); if (e) e.focus({ preventScroll: true }); }
  const c = p.querySelector('.moves [aria-current]'), box = p.querySelector('.moves');
  if (c && box) box.scrollTop = c.offsetTop - box.offsetTop - box.clientHeight / 2;
  if (inGame() && S.review && S.review.done) chart();
  drawFinale();
}
function render() {
  nav();
  $('home').hidden = route !== 'home'; $('challenges').hidden = route !== 'challenges'; $('account').hidden = route !== 'account'; $('journey').hidden = route !== 'journey'; $('coach').hidden = route !== 'coach'; $('arena').hidden = ['home', 'journey', 'coach', 'challenges', 'account'].includes(route);
  document.title = (route === 'home' ? '' : { play: 'Bots', online: 'Play online', puzzles: 'Puzzles', journey: 'Journey', level: 'Level ' + P.trek, challenges: 'Challenges', learn: 'Learn', coach: 'Coach', tutorial: 'Tutorial', account: 'Account' }[route] + ' · ') + SITE.name;
  if (route === 'home') return;
  if (route === 'challenges') return drawChallenges();
  if (route === 'journey') return openJourney();
  if (route === 'coach') return drawCoach();
  if (route === 'account') return openAccount();
  if (inGame()) drawGame(); else if (route === 'level') { if (!P.trek) return openTrek(trek.n + 1); drawPuzzle(); } else if (route === 'puzzles') { if (P.trek || (!P.game && P.state !== 'load')) return openPuzzle(2, daily()); drawPuzzle(); if (P.endless) fill(); }
  else if (route === 'tutorial') { if (T.tour == null) return tourStep(store.get('tour', 0)); drawLesson(); } else if (route === 'learn') drawLesson(); else draw({ ...idle(), flip: route === 'play' && pref.foe === 'bot' && pref.color === 'b' });
  $('arena').className = !inGame() && (route === 'play' || route === 'online' || (route === 'learn' && !T.kind)) ? 'setup' : '';
  bars(); panel();
}
function onHash() {
  let h = location.hash.slice(1); if (SITE.app && !h && !onHash.met && newcomer()) { h = 'coach'; history.replaceState(null, '', '#coach'); } onHash.met = true;
  const j = /^join-([A-Za-z0-9]{6})$/.exec(h), was = route;
  route = j ? 'online' : ['home', 'play', 'online', 'puzzles', 'journey', 'level', 'challenges', 'learn', 'coach', 'tutorial', 'account'].includes(h) ? h : 'home';
  if (was !== route) { hush(); if (T.tour != null && route !== 'tutorial') { T.tour = null; T.kind = null; T.game = null; T.last = null; } if (route === 'coach') picking = false; }
  if (j && link.ready) link.send({ t: 'join', id: j[1] });
  if (route === 'online' && link.ready) link.send({ t: 'status' });
  render(); if (was !== route) scrollTo(0, 0);
}
function goto(n) { n = Math.max(0, Math.min(S.game.log.length, n)); const w = plies(); S.finale = ''; S.at = n === S.game.log.length && !(S.review && S.review.done) ? null : n; const d = S.game.log[n - 1]; drawGame(n === w + 1 && d ? [sq(d.from), sq(d.to)] : null); bars(); panel(); }
async function copy(t) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }

const acts = {
  start() { begin(pref.foe, { level: pref.level, color: pref.color, time: pref.time }); },
  again() { begin('bot', { level: S.level, color: other(S.you), time: pref.time }); },
  new() { const live = S.mode === 'live'; if (live) { link.send({ t: 'leave' }); store.set('seat', null); } else if (!S.viewed) store.set('game', null); S = null; render(); },
  first() { goto(0); }, prev() { goto(plies() - 1); }, next() { goto(plies() + 1); }, last() { goto(S.game.log.length); },
  flip() { S.flip = !S.flip; save(); drawGame(); bars(); },
  turn() { S.turnBoard = !S.turnBoard; if (S.turnBoard) S.flip = S.game.turn() === 'b'; drawGame(); bars(); panel(); },
  back() { S.hint = null; S.help = true; S.game.undo(); if (S.mode === 'bot' && S.game.turn() !== S.you) S.game.undo(); S.at = null; S.since = performance.now(); S.running = S.running && S.game.log.length >= 2; if (S.turnBoard) S.flip = S.game.turn() === 'b'; save(); drawGame(); bars(); panel(); botTurn(); },
  async hint() { if (S.game.turn() !== S.you) return; const me = S, n = S.game.log.length; S.busy = true; S.help = true; S.note = 'Thinking of a hint'; panel(); const r = await ask({ cmd: 'think', fen: S.game.startFen, moves: S.game.log.map(d => d.uci), ms: 700 }); if (S !== me) return; S.busy = false; S.note = ''; if (S.game.log.length === n) { S.hint = r.uci; S.at = null; drawGame(); } panel(); },
  draw() {
    if (S.mode === 'local') return end({ winner: null, why: 'agreement' });
    if (S.mode === 'live') return link.send({ t: 'draw' });
    const n = S.game.log.length;
    // The computer accepts once the game is long enough and it isn't better.
    if (n >= 30 && (S.lastEval ?? 99) <= -20) return end({ winner: null, why: 'agreement' });
    S.note = LEGENDS[S.level].n + ' declines the draw.'; panel();
  },
  nodraw() { link.send({ t: 'draw', no: true }); },
  resign() { if (!S.sure) return sure(); S.sure = false; if (S.mode === 'live') return link.send({ t: 'resign' }); end({ winner: other(S.you), why: 'resignation' }); },
  quit() { if (!S.sure) return sure(); store.set('game', null); S = null; render(); },
  review, rematch() { link.send({ t: 'rematch' }); },
  async copy() {
    const r = S.result, d = new Date(), t = S.game.pgn({ Site: SITE.name, Date: [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('.'), White: S.names.w, Black: S.names.b, Result: !r || r.off ? '*' : r.winner === 'w' ? '1-0' : r.winner === 'b' ? '0-1' : '1/2-1/2' });
    S.copied = await copy(t); if (!S.copied) S.note = 'Your browser blocked copying.'; panel();
  },
  find() { link.note = ''; link.send({ t: 'name', name: pref.name }); link.send({ t: 'find', time: parseTime(pref.live) }); },
  trekPlay() { playTrek(trek.n + 1); }, trekNext() { openTrek(P.trek + 1); }, trekAgain() { setPuzzle(P.n, P.cur, true); }, trekMap() { J.chapter = null; location.hash = '#journey'; },
  jprev() { J.chapter = (J.chapter ?? Math.floor(trek.n / CHAPTER)) - 1; drawJourney(); }, jnext() { J.chapter = (J.chapter ?? Math.floor(trek.n / CHAPTER)) + 1; drawJourney(); },
  findcomp() { link.note = ''; link.send({ t: 'find', comp: true }); },
  nextcomp() { acts.new(); acts.findcomp(); },
  challenge() {
    const n = (S0.friend || '').trim(); if (!n) { $('friend').focus(); return; }
    link.note = ''; store.set('friends', [n, ...recent().filter(x => x.toLowerCase() !== n.toLowerCase())].slice(0, 6));
    if (document.activeElement && document.activeElement.id === 'friend') document.activeElement.blur();
    link.send({ t: 'challenge', name: n, time: parseTime(pref.live) });
  },
  report() { openReport(rival(), S.saved); },
  async block() { const me0 = S, n = rival(); if (!confirm('Block ' + n + '? You won\'t be matched again and they can\'t challenge you.')) return; try { await api('POST', 'block', { name: n, on: true }); me0.blocked = true; } catch (x) { me0.note = x.message; } if (S === me0) panel(); },
  coachTour() { const n = store.get('tour', 0); if (route === 'tutorial') tourStep(n); else { location.hash = '#tutorial'; } }, coachPick() { hush(); picking = true; drawCoach(); }, coachMute() { pref.mute = !pref.mute; keep(); hush(); drawCoach(); },
  coachSkip() { store.set('toured', true); location.hash = '#home'; }, goCoach() { location.hash = '#coach'; },
  tourNext() { tourStep(T.tour + 1); }, tourBack() { tourStep(T.tour - 1); }, tourQuit() { location.hash = '#coach'; }, tourSay() { const s = Coach.TOUR[T.tour]; speak(s.x || LESSONS[s.les].x); }, tourBot() { hush(); if (midGame()) { location.hash = '#play'; return; } route = 'play'; location.hash = '#play'; begin('bot', { level: 0, color: 'w', time: '0+0' }); },
  goOnline() { location.hash = '#online'; },
  async signout() { try { await api('POST', 'logout', {}); } catch (x) { acctNote = x.message; return drawAccount(); } me = null; book = null; code = ''; form = 'in'; acctNote = ''; relink(); drawAccount(); nav(); },
  async codeCopy() { toast(await copy(code) ? 'Copied' : 'Your browser blocked copying. Write it down.'); }, codeOk() { code = ''; drawAccount(); },
  async install() { if (installer) { installer.prompt(); await installer.userChoice; installer = null; $('install').hidden = true; } else toast('Tap the Share button, then Add to Home Screen.'); },
  invite() { link.note = ''; link.send({ t: 'name', name: pref.name }); link.send({ t: 'invite', time: parseTime(pref.live) }); },
  stop() { store.set('seat', null); link.send({ t: 'cancel' }); },
  async copylink() { S0.copied = await copy(link.waiting.url); if (!S0.copied) $('invite').select(); else panel(); },
  pnext: nextPuzzle, pagain() { setPuzzle(P.n, P.cur, true); },
  goPuzzle() { openPuzzle(2, daily()); location.hash = '#puzzles'; },
  goSprint() { nextEndless(P.n); location.hash = '#puzzles'; },
  goGame() {
    if (S && S.mode !== 'live' && !S.result && S.game.log.length) { toast('You have a game in progress. Finish or resign it first.'); location.hash = '#play'; return; }
    if (S && S.mode === 'live' && !S.result) { toast('Finish your live game first.'); location.hash = '#online'; return; }
    const D = dailyGame(), n = D.t; route = 'play'; location.hash = '#play';
    begin('bot', { level: D.level, color: n === 'as Black' ? 'b' : 'w', time: n === 'with a clock running' ? '10+0' : '0+0' });
  },
  phint() { if (P.game.turn() !== P.you) return; const u = P.book ? P.cur[1].split(' ')[P.step] : Gen.attack(P.game, P.left); P.slips++; P.missed = true; P.run = 0; if (B.sel === sq(u.slice(0, 2)) || P.hinted === P.step) { P.arrow = [sq(u.slice(0, 2)), sq(u.slice(2, 4))]; drawPuzzle(); } else { P.hinted = P.step; B.sel = sq(u.slice(0, 2)); paint(); $('pst').textContent = 'Move this piece. Tap Hint again to see where.'; } },
  lagain() { openLesson(T.kind, T.i); }, lall() { T.kind = null; T.game = null; T.last = null; render(); },
  lnext() { const n = T.kind === 'open' ? OPEN.length : LESSONS.length; if (T.i + 1 < n) openLesson(T.kind, T.i + 1); else if (T.kind === 'rule') openLesson('open', 0); else acts.lall(); },
};
function sure() { const me = S; S.sure = true; panel(); setTimeout(() => { if (S === me && S.sure) { S.sure = false; if (inGame()) panel(); } }, 3500); }

$('panel').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
  if (d.do) return acts[d.do]();
  if (d.friend) { S0.friend = d.friend; panel(); return; }
  if (d.set) {
    if (d.set === 'pn' || d.set === 'pm') { if (d.set === 'pn') P.n = +d.v; else P.endless = d.v === 'endless'; P.i = PUZZLES[P.n].length - 1; return nextPuzzle(); }
    pref[d.set] = d.set === 'level' ? +d.v : d.v; keep(); return d.set === 'color' || d.set === 'foe' ? render() : panel();
  }
  if (d.ply) return goto(+d.ply);
  if (d.puz) return openPuzzle(P.n, +d.puz);
  if (d.les) return openLesson('rule', +d.les);
  if (d.ope) return openLesson('open', +d.ope);
});
$('ending').addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (!b || b.disabled) return; const d = b.dataset.do; if (d === 'board') return closeFinale(); if (d === 'review') closeFinale(); acts[d](); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('ending').hidden && inGame()) { e.stopImmediatePropagation(); e.preventDefault(); closeFinale(); } }, true);
$('challenges').addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) acts[b.dataset.do](); });
$('panel').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'friend' && link.ready) acts.challenge(); });
$('panel').addEventListener('input', e => { if (e.target.id === 'friend') S0.friend = e.target.value; if (e.target.id === 'nick') { pref.name = e.target.value.trim(); keep(); } });
$('panel').addEventListener('focusin', e => { if (e.target.id === 'invite') e.target.select(); });
addEventListener('keydown', e => { if (!inGame() || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === 'ArrowLeft') { e.preventDefault(); acts.prev(); } if (e.key === 'ArrowRight') { e.preventDefault(); acts.next(); } });
$('sound').onclick = () => { pref.sound = !pref.sound; keep(); label(); click(); };
const label = () => { $('sound').textContent = document.querySelector('[data-f=sound]').textContent = 'Sound: ' + (pref.sound ? 'on' : 'off'); }; label();
addEventListener('hashchange', onHash);
addEventListener('pagehide', save);
addEventListener('resize', () => { if (inGame() && S.review && S.review.done) chart(); });

/* ---------- Home page art and start-up ---------- */
{ // Windows gets the installer straight away; other devices see the download page. Hidden inside the downloaded game itself.
  const page = 'https://github.com/' + SITE.repo + '/releases/latest', win = /Windows/.test(navigator.userAgent);
  document.querySelectorAll('[data-dl]').forEach(a => { a.href = win ? page + '/download/Rookwrath-Setup.exe' : page; a.hidden = !!SITE.app; });
}
document.querySelectorAll('[data-name]').forEach(e => { e.textContent = SITE.name; });
$('cast').innerHTML = LEGENDS.map((l, i) => `<a href="#play" data-l="${i}">${face(i)}<b>${l.n}</b><span>${l.k}</span></a>`).join('');
$('cast').onclick = e => { const a = e.target.closest('a'); if (a) { pref.level = +a.dataset.l; pref.foe = 'bot'; keep(); } };
{ const [f] = PUZZLES[2][daily()]; const g = new Game(f); mini($('daily'), f, g.t < 0); $('dailyside').textContent = full(g.turn()); $('daily').onclick = $('dailygo').onclick = () => { openPuzzle(2, daily()); }; }
{ // A chequered floor running towards the horizon.
  let h = ''; const ys = [566, 576, 591, 612, 640], X = (c, y) => 860 + (c - 11) * (y - 520) * 1.55;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 22; c++) if ((r + c) & 1) h += `<path d="M${X(c, ys[r])} ${ys[r]}L${X(c + 1, ys[r])} ${ys[r]}L${X(c + 1, ys[r + 1])} ${ys[r + 1]}L${X(c, ys[r + 1])} ${ys[r + 1]}z"/>`;
  $('floor').innerHTML = `<g fill="#6cc274">${h}</g>`;
}
{ // Pick up an unfinished game from last time.
  const v = store.get('game', null);
  if (v && !v.result && v.moves && v.moves.length) {
    const g = new Game(); for (const u of v.moves) g.move(u);
    const L = LEGENDS[v.level];
    S = { mode: v.mode, you: v.you, level: v.level, help: v.help, game: g, at: null, flip: v.flip, result: null, inc: v.inc || 0, clocks: v.clocks, running: !!v.clocks && g.log.length >= 2, since: performance.now(), names: v.mode === 'bot' ? { [v.you]: pref.name || 'You', [other(v.you)]: L.n + ' ' + L.k } : { w: 'White', b: 'Black' } };
    botTurn();
  }
}
if (SITE.app) startMenu();
onHash();
connect();
if (!SITE.app && 'serviceWorker' in navigator && /^https?:/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {}); // lets the site be installed and opened offline
}
