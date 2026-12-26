// The spoken lines that live in app.js: lessons, legends and openings, worded the way the coaches say them.
const fs = require('fs'), path = require('path');
module.exports = () => {
  const a = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n'), part = (s, e) => { const i = a.indexOf(s); return a.slice(i, a.indexOf(e, i) + e.length); };
  const [G, O, L] = new Function(part("const S1 = '", ';\n') + part('const LEGENDS = [', '\n];') + part('const OPEN = [', '\n];') + part('const LESSONS = [', '\n];') + 'return [LEGENDS, OPEN, LESSONS];')();
  return [...L.map(l => l.x), ...G.map(g => g.n + ' ' + g.k + '. ' + g.d), ...O.map(o => 'The ' + o[0] + '. ' + o[2])];
};
// Run on its own, it lists every line for record.py: which coach, how it's spelled for the voice, and the mood.
if (require.main === module) {
  const C = require('../public/coach.js'), app = module.exports(), num = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight' };
  const say = s => s.replace(/\bXP\b/g, 'X P').replace(/\b([a-h])([1-8])\b/g, (m, f, r) => f.toUpperCase() + ' ' + num[r]);
  console.log(JSON.stringify(Object.fromEntries(C.COACHES.map(c => [c.id, C.lines(c.id, app).map(s => ({ key: C.key(s), text: s, say: say(s), mood: c.yes.includes(s) ? 'yes' : c.no.includes(s) ? 'no' : [c.hello, C.L.hi, C.L.bye, C.L.welcome, C.L.sound, C.L.ask, ...c.open].includes(s) ? 'hello' : 'teach' }))]))));
}
