/* Packs the takes made by record.py into public/voices:  node pack.mjs takes   (needs, once: npm install --no-save @breezystack/lamejs) */
import { Mp3Encoder } from '@breezystack/lamejs'; import { createRequire } from 'module'; import { fileURLToPath } from 'url'; import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const here = path.dirname(fileURLToPath(import.meta.url)), need = createRequire(import.meta.url), C = need('../public/coach.js'), app = need('./lines.js')(), OUT = path.join(here, '../public/voices'), V = {}, hash = crypto.createHash('sha256');
const read = f => { const b = fs.readFileSync(f); let p = 12; while (b.toString('ascii', p, p + 4) !== 'data') p += 8 + b.readUInt32LE(p + 4); const n = b.readUInt32LE(p + 4), q = Buffer.from(b.subarray(p + 8, p + 8 + n)); return Float32Array.from(new Int16Array(q.buffer, q.byteOffset, n >> 1), v => v / 32768); };
fs.mkdirSync(OUT, { recursive: true });
for (const { id } of C.COACHES) {
  const parts = []; let at = 0, secs = 0; V[id] = {};
  for (const s of C.lines(id, app)) {
    const x = read(path.join(process.argv[2], id, C.key(s) + '.wav')), rate = 24000; let a = 0, z = x.length - 1, sum = 0, peak = 0;
    while (a < z && Math.abs(x[a]) < 0.012) a++; while (z > a && Math.abs(x[z]) < 0.012) z--; a = Math.max(0, a - 1200); z = Math.min(x.length, z + 3600); // trim the quiet ends
    for (let i = a; i < z; i++) { sum += x[i] ** 2; peak = Math.max(peak, Math.abs(x[i])); }
    const g = Math.min(0.11 / Math.sqrt(sum / (z - a)), 0.97 / peak), fade = i => Math.min(1, (i - a) / 240, (z - i) / 1200), pcm = Int16Array.from({ length: z - a }, (_, i) => Math.round(x[a + i] * g * fade(a + i) * 32767)); // same loudness for everyone
    const e = new Mp3Encoder(1, rate, 64), bits = []; for (let i = 0; i < pcm.length; i += 1152) bits.push(Buffer.from(e.encodeBuffer(pcm.subarray(i, i + 1152)))); bits.push(Buffer.from(e.flush()));
    const b = Buffer.concat(bits); V[id][C.key(s)] = [at, b.length]; at += b.length; parts.push(b); secs += pcm.length / rate;
  }
  const all = Buffer.concat(parts); hash.update(all); fs.writeFileSync(path.join(OUT, id + '.bin'), all); console.log(id, parts.length, 'lines', Math.round(secs) + 's', (at / 1048576).toFixed(1) + ' MB');
}
fs.writeFileSync(path.join(here, '../public/voices.js'), `/* Where each recorded line starts and how long it is, in bytes. Made by tools/pack.mjs. */\n(function (root, v) { if (typeof module === 'object' && module.exports) module.exports = v; else root.Voices = v; })(typeof self !== 'undefined' ? self : this, ${JSON.stringify({ v: hash.digest('hex').slice(0, 10), ...V })});\n`);
