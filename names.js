/* Username rules and the bad-word filter. Words are stored in ROT13 so this file is not unpleasant to open.
   Add your own to either list: ANY is matched anywhere in a name, WHOLE only as a separate word. */
const rot = s => s.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97));
const ANY = rot('shpx phag avttre avttn snttbg ergneq ovgpu juber fyhg cbea uvgyre chffl nffubyr qvpxurnq jnaxre anmv genaal cravf intvan zbyrfg fuvg pbpxfhpx ohyyfuvg').split(' ');
const WHOLE = rot('nff snt puvax fcvp xvxr qlxr phz gvgf nany encr encvfg crqb frk qvpx pbpx gjng jbt cnxv xxx xvyylbhefrys xlf').split(' ');
const RESERVED = ['admin', 'moderator', 'rookwrath', 'official', 'support', 'staff', 'system', 'guest', 'deleted'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i' };
const leet = s => s.toLowerCase().normalize('NFKD').replace(/[013457 8@$!]/g, c => LEET[c] || '').replace(/[^a-z]/g, '');
const forms = s => [s, s.replace(/(.)\1{2,}/g, '$1'), s.replace(/(.)\1{2,}/g, '$1$1')];

function rude(name) {
  const s = String(name);
  if (forms(leet(s)).some(v => ANY.some(w => v.includes(w)))) return true;
  const parts = s.split(/[\s_.\-]+|(?<=[a-z])(?=[A-Z])/);
  return [...parts, ...parts.map(p => p.replace(/^x+|x+$/gi, '')), s].some(p => [...forms(leet(p)), ...forms(p.toLowerCase().replace(/[^a-z]/g, ''))].some(v => WHOLE.includes(v)));
}
// Returns what is wrong with a new username, or null if it is fine.
function problem(name) {
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{2,19}$/.test(name)) return 'Use 3 to 20 letters, numbers, - or _, starting with a letter.';
  if (RESERVED.some(w => leet(name).includes(w))) return 'That name is reserved. Pick another.';
  if (rude(name)) return 'That name isn\'t allowed. Pick another.';
  return null;
}
const guest = s => { const n = String(s || '').replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20); return !n || rude(n) || RESERVED.some(w => leet(n).includes(w)) ? 'Guest' : n; };
module.exports = { problem, rude, guest };
