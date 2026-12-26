/* The admin panel. It only draws what the server sends: every request is checked there, so this file holds nothing secret. */
const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const G = new Map(); // games shown on the page, so they can be opened
let me = null, page = '', timer = 0, seq = 0;

async function api(method, path, body) {
  let r; try { r = await fetch('/api/' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }); } catch { throw new Error('The server isn\'t answering. Try again in a minute.'); }
  let j = {}; try { j = await r.json(); } catch { /* no details */ }
  if (r.status === 401 && me) { me = null; gate(); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  return j;
}
const when = t => t ? new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
const span = ms => { const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m}m`; };
const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const who = n => `<button type="button" class="link" data-player="${esc(n)}">${esc(n)}</button>`;
const act = (a, t, name, c = '', id = '') => `<button type="button" class="btn ${c}" data-act="${a}" data-name="${esc(name)}" data-id="${esc(id)}">${t}</button>`;
const table = (head, rows, none) => rows.length ? `<div class="scroll"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table></div>` : `<p class="dim">${none}</p>`;
const gameRow = g => { G.set(String(g.id), g); return `<tr><td class="n">${when(g.ended)}</td><td>${esc(g.w)} v ${esc(g.b)}</td><td>${g.winner ? (g.winner === 'w' ? 'White' : 'Black') + ' won, ' : 'Draw, '}${esc(g.why)}</td><td class="n">${g.comp ? 'Competitive' : g.rated ? 'Rated' : 'Friendly'} ${esc(g.tc)}</td><td class="n">${many(Math.ceil(g.moves.length / 2), 'move')}</td><td><button type="button" class="btn" data-game="${g.id}">Watch</button></td></tr>`; };
const GAMES = ['Ended', 'White v Black', 'Result', 'Type', 'Length', ''];
const badges = u => (u.admin ? ' <span class="dim">Admin</span>' : '') + (u.ban ? ` <mark>Suspended ${esc(u.ban)}</mark>` : '') + (u.mute ? ` <mark>No challenges ${esc(u.mute)}</mark>` : '');

/* ---------- Pages ---------- */
const PAGES = {
  async overview() {
    const d = await api('GET', 'admin'), h = d.health, bad = [];
    if (h.saveFails) bad.push(`Changes aren't reaching the database (${many(h.saveFails, 'try', 'tries')} so far). Check your Neon project is running.`);
    if (h.unchecked > 20) bad.push(`${h.unchecked} games are waiting for a cheating check.`);
    if (h.errors) bad.push(`${many(h.errors, 'error')} in the last 24 hours. <a href="#logs/error">Read them</a>`);
    count(d.flags.length + d.reports.length);
    const F = [['Running for', span(h.up)], ['People connected', h.online], ['Games being played', h.games.length], ['Searching for a game', h.searching], ['Accounts', d.users], ['New accounts, 24 hours', h.newUsers], ['Games saved', d.games], ['Games, 24 hours', h.newGames], ['Games to check for cheating', h.unchecked], ['Memory used', Math.round(h.memory / 1048576) + ' MB'], ['Accounts are kept in', h.database]];
    return `<h1>Overview</h1><div class="state ${bad.length ? 'bad' : ''}" role="status">${bad.length ? `<b>Needs a look</b><ul>${bad.map(b => `<li>${b}</li>`).join('')}</ul>` : 'Everything is working.'}</div><dl class="facts">${F.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>
      <h2>Being played now</h2>${table(['White v Black', 'Type', 'Moves so far', ''], h.games.map(g => `<tr><td>${esc(g.w)} v ${esc(g.b)}</td><td>${g.comp ? 'Competitive' : g.rated ? 'Rated' : 'Friendly'} ${esc(g.tc)}</td><td>${g.moves}</td><td>${act('endGame', 'Stop game', '', '', g.id)}</td></tr>`), 'No games right now.')}
      <h2>Waiting for you</h2><p>${d.flags.length + d.reports.length ? `<a class="btn go" href="#cases">Open ${many(d.flags.length + d.reports.length, 'case')}</a>` : '<span class="dim">No cheating flags or reports.</span>'}</p>`;
  },
  async cases() {
    const d = await api('GET', 'admin'); count(d.flags.length + d.reports.length);
    const box = (u, top, close, id, label) => `<div class="case"><p>${who(u.name)}${badges(u)} <span class="dim">Reported ${many(u.reports, 'time')} in total</span></p>${top}${u.checks.length ? checks(u.checks) : ''}<div class="row">${punish(u)}${act(close, label, u.name, '', id)}</div></div>`;
    return `<h1>Cases</h1><p class="dim">A flag is a reason to look, not proof. Watch a few of their games before you ban anyone.</p><h2>Possible cheating (${d.flags.length})</h2>${d.flags.map(f => box(f.user, `<p>${esc(f.why)}</p>`, 'closeFlag', f.id, 'Looks fair, clear it')).join('') || '<p class="dim">Nobody is flagged.</p>'}
      <h2>Player reports (${d.reports.length})</h2>${d.reports.map(r => { if (r.game) G.set(String(r.game.id), r.game); return box(r.user, `<p><b>${esc(r.reason)}</b>, reported by ${esc(r.by)}, ${when(r.at)}.${r.note ? ` "${esc(r.note)}"` : ''}</p>${r.game ? `<p><button type="button" class="btn" data-game="${r.game.id}">Watch the game</button></p>` : ''}`, 'closeReport', r.id, 'Nothing wrong, close it'); }).join('') || '<p class="dim">No open reports.</p>'}`;
  },
  async players(arg) {
    const [show = 'new', off = '0', q = ''] = arg.map(decodeURIComponent), d = await api('GET', `admin/players?show=${encodeURIComponent(show)}&from=${+off || 0}&q=${encodeURIComponent(q)}`), link = (s, o) => `#players/${s}/${o}/${encodeURIComponent(q)}`;
    return `<h1>Players</h1><form id="find" class="row"><input class="field" id="q" placeholder="Part of a username" aria-label="Part of a username" value="${esc(q)}"><select class="field" id="show" aria-label="Show">${[['new', 'Newest first'], ['held', 'Suspended or restricted'], ['level', 'Highest level'], ['rank', 'Highest rank']].map(([v, t]) => `<option value="${v}" ${v === show ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="btn go">Search</button></form>` +
      table(['Player', 'Joined', 'Level', 'Rank', 'Journey', 'Won / lost / drawn', ''], d.rows.map(u => `<tr><td>${who(u.name)}</td><td class="n">${when(u.made)}</td><td>${Ranks.level(u.xp)}</td><td>${u.comp.games ? Ranks.RANKS[Ranks.rank(u.comp.points)].n + ' ' + u.comp.points : 'Unranked'}</td><td>${u.journey.n}</td><td>${u.wins + u.comp.wins} / ${u.losses + u.comp.losses} / ${u.draws + u.comp.draws}</td><td>${badges(u)}</td></tr>`), 'No players match.') + pager(d, o => link(show, o));
  },
  async player(arg) {
    const d = await api('GET', 'admin/player?name=' + encodeURIComponent(decodeURIComponent(arg[0] || ''))), u = d.user;
    const F = [['Joined', when(u.made)], ['Level', `${Ranks.level(u.xp)} (${u.xp} XP)`], ['Rank', u.comp.games ? `${Ranks.RANKS[Ranks.rank(u.comp.points)].n}, ${u.comp.points} points` : 'Unranked'], ['Competitive', `${u.comp.wins} won, ${u.comp.losses} lost, ${u.comp.draws} drawn`], ['Casual rating', u.rating], ['Casual', `${u.wins} won, ${u.losses} lost, ${u.draws} drawn`], ['Journey level', u.journey.n], ['Signed in on', many(d.devices, 'device')], ['Times reported', u.reports]];
    return `<h1>${esc(u.name)}</h1><p>${badges(u)}${u.banWhy ? ` Reason given: ${esc(u.banWhy)}` : ''}</p>${u.admin ? '<p class="dim">Admins can\'t be moderated.</p>' : `<div class="row">${punish(u)}</div><div class="row">${act('rename', 'Replace username', u.name)}${act('signout', 'Sign out everywhere', u.name)}${act('recovery', 'New recovery code', u.name)}${act('reset', 'Reset levels and rank', u.name)}</div>`}
      <dl class="facts">${F.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl><h2>Cheating checks</h2>${u.checks.length ? checks(u.checks) : '<p class="dim">None of their games has been long enough to judge yet.</p>'}
      <h2>Reports about them</h2>${table(['Sent', 'Reason', 'By', 'Note', ''], d.reports.map(r => `<tr><td class="n">${when(r.at)}</td><td>${esc(r.reason)}</td><td>${esc(r.by)}</td><td>${esc(r.note)}</td><td>${r.open ? 'Open' : 'Closed'}</td></tr>`), 'None.')}
      <h2>Latest games</h2>${table(GAMES, u.games.map(gameRow), 'No games against people yet.')}<h2>History</h2>${table(['When', 'What'], d.history.map(l => `<tr><td class="n">${when(l.at)}</td><td>${esc(l.text)}</td></tr>`), 'Nothing yet.')}`;
  },
  async games(arg) {
    const d = await api('GET', 'admin/games?from=' + (+arg[0] || 0));
    return `<h1>Games</h1><p class="dim">Finished games between people. Games against bots aren't sent to the server.</p>${table(GAMES, d.rows.map(gameRow), 'No games yet.')}${pager(d, o => '#games/' + o)}`;
  },
  async logs(arg) {
    const [kind = 'all', off = '0'] = arg, d = await api('GET', `admin/logs?kind=${encodeURIComponent(kind)}&from=${+off || 0}`), names = { all: 'Everything', error: 'Errors', server: 'Server', account: 'Accounts', admin: 'Admin actions' };
    return `<h1>Logs</h1><div class="row">${Object.entries(names).map(([k, t]) => `<a class="btn ${k === kind ? 'go' : ''}" href="#logs/${k}" ${k === kind ? 'aria-current="true"' : ''}>${t}</a>`).join('')}</div>${table(['When', 'Kind', 'What happened'], d.rows.map(l => `<tr><td class="n">${when(l.at)}</td><td>${l.kind === 'error' ? '<mark>Error</mark>' : esc(names[l.kind] || l.kind)}</td><td>${l.name ? who(l.name) + ' ' : ''}${esc(l.text)}</td></tr>`), 'Nothing here.')}${pager(d, o => `#logs/${kind}/${o}`)}`;
  },
  async mylevel() {
    const u = (await api('GET', 'me')).me; if (!u) { gate(); throw new Error('Sign in first.'); } const l = Ranks.level(u.xp);
    return `<h1>My level</h1><p class="dim">For testing. This only changes your own account, ${esc(u.name)}.</p><div class="state" role="status">You're level ${l} now, with ${u.xp} XP. ${opens(l)}</div>
      <label for="lv">Change it to <output id="lvo" for="lv">level ${l}</output></label><input type="range" id="lv" min="1" max="50" value="${l}" data-now="${l}"><p class="dim" id="lvt">${opens(l)}</p>
      <div class="row"><button type="button" class="btn go" data-act="level" id="lvb" disabled>Set my level</button></div><p class="dim">Your XP moves to the start of the level you pick. The <a href="#logs/admin">log</a> keeps what you had before. If the game is open, click your name in it to see the change.</p>`;
  },
};
const opens = l => l >= Ranks.UNLOCK ? 'Competitive is unlocked.' : `Competitive is locked until level ${Ranks.UNLOCK}.`;
const checks = L => `<div class="scroll"><table><tr><th>Checked</th><th>Moves judged</th><th>Engine's first choice</th><th>Pawns lost a move</th><th>Timing spread</th><th>Left the page</th><th>Looks</th></tr>${L.map(c => `<tr><td class="n">${when(c.at)}</td><td>${c.n}</td><td>${Math.round(c.best * 100)}%</td><td>${(c.loss / 100).toFixed(2)}</td><td>${Math.round(c.steady * 100)}%</td><td>${Math.round(c.away * 100)}%</td><td>${c.points >= 3 ? '<mark>Suspicious</mark>' : 'Normal'}</td></tr>`).join('')}</table></div>`;
const punish = u => u.admin ? '' : (u.ban ? act('unban', 'Lift suspension', u.name, 'go') : act('ban', 'Suspend or ban', u.name, 'bad')) + (u.mute ? act('unmute', 'Allow challenges', u.name) : act('mute', 'Stop challenges 7 days', u.name));
const pager = (d, to) => d.from || d.more ? `<div class="row">${d.from ? `<a class="btn" href="${to(Math.max(0, d.from - 50))}">Newer</a>` : ''}${d.more ? `<a class="btn" href="${to(d.from + 50)}">Older</a>` : ''}</div>` : '';
const count = n => { $('open').hidden = !n; $('open').textContent = n; };

async function show(quiet) {
  clearTimeout(timer); if (!me) return;
  const [p, ...arg] = location.hash.slice(1).split('/'), name = Object.hasOwn(PAGES, p) ? p : 'overview', my = ++seq; page = name;
  for (const a of document.querySelectorAll('aside a')) a.hash === '#' + (name === 'player' ? 'players' : name) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  let h; try { h = await PAGES[name](arg); } catch (x) { h = `<h1>Can't show this</h1><p class="err" role="alert">${esc(x.message)}</p><button type="button" class="btn" data-again>Try again</button>`; }
  if (my !== seq || !me) return; $('main').innerHTML = h; if (!quiet) scrollTo(0, 0);
  if (name === 'overview') timer = setTimeout(() => document.hidden ? timer = setTimeout(show, 15000, true) : show(true), 15000);
}

/* ---------- Actions ---------- */
const dlg = $('dlg');
function ask(title, text, body, label, bad) { // resolves to the form, or null if cancelled
  dlg.className = 'small'; dlg.innerHTML = `<form method="dialog"><h2 style="margin-top:0">${esc(title)}</h2><p>${esc(text)}</p>${body}<div class="row"><button class="btn ${bad ? 'bad' : 'go'}" value="yes">${label}</button><button class="btn" value="no" formnovalidate>${label === 'Done' ? 'Close' : 'Cancel'}</button></div></form>`;
  dlg.returnValue = ''; dlg.showModal(); return new Promise(ok => dlg.addEventListener('close', () => ok(dlg.returnValue === 'yes' ? dlg.querySelector('form') : null), { once: true }));
}
const SURE = {
  mute: n => [`Stop ${n} sending challenges?`, 'For 7 days. They can still play.', 'Stop challenges'], rename: n => [`Replace the username ${n}?`, 'They get a random one such as Player123456.', 'Replace it'],
  signout: n => [`Sign ${n} out everywhere?`, 'They can sign in again with their password.', 'Sign out'], recovery: n => [`Make a new recovery code for ${n}?`, 'Their old code stops working. Only do this if you\'re sure who is asking, because the code lets its holder set a new password.', 'Make code'],
  reset: n => [`Reset ${n}'s levels and rank?`, 'Sets XP, rank, casual rating and Journey back to the start. This can\'t be undone.', 'Reset'], endGame: () => ['Stop this game?', 'It ends with no winner and doesn\'t count for either player.', 'Stop game'],
};
async function doAct(b) {
  const a = b.dataset.act, name = b.dataset.name, body = { act: a, name, id: b.dataset.id };
  if (a === 'ban') {
    const f = await ask(`Suspend ${name}?`, 'They are signed out at once, lose any game in progress and disappear from the leaderboard.', '<label for="days">For how long</label><select class="field" id="days"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="0" selected>For good</option></select><label for="note">Reason, shown to them</label><input class="field" id="note" maxlength="200" value="Cheating">', 'Suspend', true);
    if (!f) return; body.days = +f.querySelector('#days').value; body.note = f.querySelector('#note').value;
  } else if (SURE[a]) { const [t, x, l] = SURE[a](name); if (!await ask(t, x, '', l, a === 'reset')) return; if (a === 'mute') body.days = 7; }
  if (a === 'level') body.level = +$('lv').value;
  b.disabled = true;
  try {
    const r = await api('POST', 'admin', body);
    if (r.recovery) await ask(`New recovery code for ${name}`, 'Give it only to them. It won\'t be shown again.', `<input class="field" readonly aria-label="Recovery code" value="${esc(r.recovery)}">`, 'Done');
    if (r.name && page === 'player') { location.hash = '#player/' + encodeURIComponent(r.name); return; }
    show(true);
  } catch (x) { b.disabled = false; await ask('That didn\'t work', x.message, '', 'Done'); }
}

/* ---------- Watching a game ---------- */
let V = null;
async function watch(g) {
  if (!$('art').firstChild) try { const d = new DOMParser().parseFromString(await (await fetch('/index.html')).text(), 'text/html'), s = d.querySelector('symbol#p1'); $('art').append(document.adoptNode(s.closest('svg'))); $('art').hidden = false; } catch { /* pieces won't show */ }
  const c = new Core.Game(), pos = [c.b.slice()], san = []; for (const u of g.moves) { const m = c.move(u); if (!m) break; san.push(m); pos.push(c.b.slice()); }
  V = { g, pos, san, at: 0 }; const t = i => g.times && g.times[i] ? (g.times[i] / 1000).toFixed(1) + 's' : '', left = i => g.away && ((g.away.w || []).includes(i) || (g.away.b || []).includes(i)) ? 'Left page' : '';
  dlg.className = ''; dlg.innerHTML = `<h2 style="margin:0 0 12px">${esc(g.w)} v ${esc(g.b)}</h2><div class="view"><div><div id="bd"></div><div class="row"><button type="button" class="btn" data-step="-1">Back</button><button type="button" class="btn go" data-step="1">Next move</button></div><p class="dim">${esc(g.w)} is White, at the bottom.</p></div><div id="mv"><table><tr><th>#</th><th>Move</th><th>Took</th><th></th></tr>${san.map((m, i) => `<tr data-ply="${i + 1}"><td>${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'}</td><td>${esc(m.san)}</td><td>${t(i)}</td><td>${left(i)}</td></tr>`).join('')}</table></div></div><div class="row"><button type="button" class="btn" data-shut>Close</button></div>`;
  board(); dlg.showModal();
}
function board() {
  const b = V.pos[V.at], l = V.san[V.at - 1]; let h = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { const s = (7 - r) * 16 + f, p = b[s], n = 'abcdefgh'[f] + (8 - r); h += `<div class="${(r + f) % 2 ? '' : 'l'} ${l && (l.from === n || l.to === n) ? 'on' : ''}">${p ? `<svg class="${p > 0 ? 'w' : 'b'}"><use href="#p${Math.abs(p)}"/></svg>` : ''}</div>`; }
  $('bd').innerHTML = h; for (const t of document.querySelectorAll('#mv [data-ply]')) { const on = +t.dataset.ply === V.at; t.classList.toggle('on', on); if (on) t.scrollIntoView({ block: 'nearest' }); }
}
const step = n => { V.at = Math.max(0, Math.min(V.pos.length - 1, n)); board(); };

/* ---------- Signing in ---------- */
async function gate(note = '') {
  let r; try { r = await api('GET', 'me'); } catch (x) { r = { me: null }; note = x.message; }
  if (r.me && r.me.admin) { me = r.me; $('gate').hidden = true; $('app').hidden = false; $('who').textContent = 'Signed in as ' + me.name; return show(); }
  me = null; $('app').hidden = true; $('gate').hidden = false;
  const f = (id, t, type, auto) => `<label for="${id}">${t}</label><input class="field" id="${id}" type="${type}" autocomplete="${auto}" required>`;
  $('gate').innerHTML = '<h1>Rookwrath admin</h1>' + (!r.me ? `<p class="dim">Sign in with your player account.</p><form data-form="in">${f('un', 'Username', 'text', 'username')}${f('pw', 'Password', 'password', 'current-password')}<button class="btn go">Sign in</button></form>`
    : r.canClaim ? `<p>Hello ${esc(r.me.name)}. Nobody is the admin yet. Enter the admin code from your server.</p><form data-form="claim">${f('ac', 'Admin code', 'text', 'off')}<button class="btn go">Become admin</button></form>`
      : `<p>${esc(r.me.name)} isn't an admin.</p><form data-form="out"><button class="btn go">Use another account</button></form>`) + `<p class="err" role="alert">${esc(note)}</p>`;
}
$('gate').addEventListener('submit', async e => {
  e.preventDefault(); const k = e.target.dataset.form, b = e.target.querySelector('button'); b.disabled = true;
  try { if (k === 'in') await api('POST', 'login', { name: $('un').value.trim(), pass: $('pw').value }); if (k === 'claim') await api('POST', 'claim', { code: $('ac').value }); if (k === 'out') await api('POST', 'logout', {}); await gate(); } catch (x) { b.disabled = false; $('gate').querySelector('.err').textContent = x.message; }
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act],[data-player],[data-game],[data-step],[data-ply],[data-shut],[data-again]'); if (!b) return; const d = b.dataset;
  if (d.act) doAct(b); else if (d.player) location.hash = '#player/' + encodeURIComponent(d.player); else if (d.game) watch(G.get(d.game)); else if (d.step) step(V.at + +d.step); else if (d.ply) step(+d.ply); else if ('shut' in d) dlg.close(); else show();
});
document.addEventListener('input', e => { if (e.target.id !== 'lv') return; const l = +e.target.value; $('lvo').textContent = 'level ' + l; $('lvt').textContent = opens(l); $('lvb').disabled = l === +e.target.dataset.now; });
document.addEventListener('submit', e => { if (e.target.id !== 'find') return; e.preventDefault(); const h = `#players/${$('show').value}/0/${encodeURIComponent($('q').value.trim())}`; if (location.hash === h) show(); else location.hash = h; });
document.addEventListener('keydown', e => { if (!dlg.open || !$('bd')) return; if (e.key === 'ArrowRight') step(V.at + 1); if (e.key === 'ArrowLeft') step(V.at - 1); });
addEventListener('hashchange', () => show());
gate();
