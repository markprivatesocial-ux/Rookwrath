/* The downloadable game. Everything needed to play is inside it, so no website or connection is required.
   When online play is switched on, it passes live games and accounts through to the server named in server.json. */
const { app, BrowserWindow, Menu, shell, net } = require('electron');
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');

const REPO = 'markprivatesocial-ux/Rookwrath', PORT = 47615; // one fixed port, so saved progress is always found again
const PUB = app.isPackaged ? path.join(process.resourcesPath, 'public') : path.join(__dirname, '../public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const CSP = "default-src 'self'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
let remote = null, home = '', win = null;

// The server's address is read from GitHub, so online play can be switched on without anyone downloading the game again.
async function findServer() {
  const file = path.join(app.getPath('userData'), 'server.txt'); let v = null;
  try { const r = await net.fetch(`https://raw.githubusercontent.com/${REPO}/main/server.json`, { signal: AbortSignal.timeout(4000), cache: 'no-store' }); if (r.ok) { v = String((await r.json()).server || ''); fs.writeFileSync(file, v); } } catch { /* offline */ }
  if (v === null) try { v = fs.readFileSync(file, 'utf8'); } catch { v = ''; }
  try { const u = new URL(v); return u.protocol === 'https:' ? u : null; } catch { return null; }
}
// Only this game's own window may talk to it, never a web page open in a browser.
const mine = req => req.headers.host === new URL(home).host && (!req.headers.origin || req.headers.origin === home);
const pass = req => { const h = { ...req.headers, host: remote.host }; if (h.origin) h.origin = remote.origin; delete h.referer; return { host: remote.hostname, port: remote.port || 443, method: req.method, path: req.url, headers: h }; };

const server = http.createServer((req, res) => {
  if (!mine(req)) { res.writeHead(403); return res.end(); }
  let p; try { p = decodeURIComponent(new URL(req.url, home).pathname); } catch { res.writeHead(400); return res.end(); }
  if (p.startsWith('/api/')) {
    if (!remote) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{}'); }
    const out = https.request(pass(req), r => {
      const h = { ...r.headers }; if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].map(c => c.replace(/;\s*Secure/i, '')); // the window talks to this program, not the internet
      res.writeHead(r.statusCode, h); r.pipe(res);
    });
    out.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' }); res.end('{"error":"No connection. Try again."}'); });
    return req.pipe(out);
  }
  const head = { 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' };
  if (p === '/config.js') { res.writeHead(200, { ...head, 'Content-Type': TYPES['.js'] }); return res.end(`self.SITE = ${JSON.stringify({ name: 'Rookwrath', repo: REPO, app: true, server: remote ? remote.origin : '' })};`); }
  const file = path.join(PUB, p === '/' ? 'index.html' : p);
  if (!file.startsWith(PUB + path.sep) || p.includes('\0')) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { ...head, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); res.end(d); });
});
server.on('upgrade', (req, sock, first) => {
  if (!remote || !mine(req) || req.url !== '/live') return sock.destroy();
  const out = https.request(pass(req));
  out.on('upgrade', (r, far, rest) => {
    let h = 'HTTP/1.1 101 Switching Protocols\r\n'; for (let i = 0; i < r.rawHeaders.length; i += 2) h += r.rawHeaders[i] + ': ' + r.rawHeaders[i + 1] + '\r\n';
    sock.write(h + '\r\n'); if (rest.length) sock.write(rest); if (first.length) far.write(first);
    far.pipe(sock).pipe(far); for (const [a, b] of [[far, sock], [sock, far]]) { a.on('error', () => b.destroy()); a.on('close', () => b.destroy()); }
  });
  out.on('response', () => sock.destroy()); out.on('error', () => sock.destroy()); sock.on('error', () => out.destroy()); out.end();
});

function open() {
  win = new BrowserWindow({ width: 1240, height: 860, minWidth: 380, minHeight: 560, backgroundColor: '#10211f', title: 'Rookwrath', show: false, icon: path.join(PUB, 'icon-512.png'), webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } });
  const outside = u => { try { if (new URL(u).protocol === 'https:') shell.openExternal(u); } catch { /* not a link */ } };
  win.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (new URL(url).origin !== home) { e.preventDefault(); outside(url); } });
  win.webContents.session.setPermissionRequestHandler((w, p, ok) => ok(p === 'clipboard-sanitized-write' || p === 'fullscreen'));
  win.webContents.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  win.once('ready-to-show', () => { win.maximize(); win.show(); }); win.on('closed', () => { win = null; });
  win.loadURL(home + '/');
}
const listen = port => new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => { server.removeListener('error', no); ok(server.address().port); }); });

const CHECK = process.env.ROOKWRATH_SHOT; // set by the build check, which plays with its own empty save folder
if (CHECK) app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'rookwrath-check-')));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    remote = await findServer();
    let port; try { port = await listen(PORT); } catch { port = await listen(0); }
    home = 'http://127.0.0.1:' + port; open();
    if (CHECK) win.webContents.once('did-finish-load', () => setTimeout(async () => { try {
      fs.writeFileSync(process.env.ROOKWRATH_SHOT, (await win.webContents.capturePage()).toPNG());
      await win.webContents.executeJavaScript(`(async()=>{const W=ms=>new Promise(r=>setTimeout(r,ms));location.hash='#play';await W(300);document.querySelector('[data-do=start]').click();await W(300);document.querySelector('#board [data-s="20"]').click();document.querySelector('#board [data-s="52"]').click();for(let i=0;i<80&&document.querySelectorAll('.moves button').length<2;i++)await W(100);const m=document.querySelector('.moves').innerText.replace(/\\n/g,' ');await W(300);window.shot=m;return m})()`);
      fs.writeFileSync(process.env.ROOKWRATH_SHOT + '.game.png', (await win.webContents.capturePage()).toPNG());
      const r2 = await win.webContents.executeJavaScript(`(async()=>{const W=ms=>new Promise(r=>setTimeout(r,ms)),m=window.shot;location.hash='#online';await W(500);const v=await (await fetch('voices/juno.bin')).arrayBuffer(),p=Voices.juno[Coach.key(Coach.COACHES[0].hello)],a=await new OfflineAudioContext(1,1,24000).decodeAudioData(v.slice(p[0],p[0]+p[1]));return JSON.stringify({moves:m,voice:a.duration,online:document.querySelector('#panel .stat').textContent,download:!document.getElementById('dl').hidden,font:document.fonts.check('20px "Big Shoulders Display"')})})()`);
      fs.writeFileSync(process.env.ROOKWRATH_SHOT + '.json', r2); app.quit();
      } catch (e) { fs.writeFileSync(CHECK + '.json', 'failed: ' + e); app.exit(1); }
    }, 1500));
  });
}
