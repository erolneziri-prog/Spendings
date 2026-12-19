// Merchant normalisation + fuzzy matching. Pure functions, shared by worker and tests.
const LEGAL = new Set(['ag', 'gmbh', 'sa', 'sarl', 'sàrl', 'ltd', 'inc', 'llc', 'kg', 'co', 'cie', 'genossenschaft', 'gen', 'sagl', 'se', 'plc', 'bv']);
const STOP = new Set(['the', 'la', 'le', 'les', 'de', 'du', 'des', 'der', 'die', 'das', 'und', 'and', 'et', 'bei', 'chez', 'im', 'am', 'zum', 'zur', 'filiale', 'store', 'shop', 'ch', 'www', 'com', 'pos', 'twint', 'sumup', 'sq', 'zettle']);

export function tokens(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(t => t && !/\d/.test(t) && !LEGAL.has(t) && !STOP.has(t) && t.length > 1);
}
// Default rule key learned from a raw merchant: the brand = first meaningful token.
export function suggestKey(raw) {
  const t = tokens(raw);
  return t.find(x => x.length >= 3) || t[0] || '';
}
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
  {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // transposition
  }
  return d[a.length][b.length];
}
function tokEq(a, b) {
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5) return lev(a, b) <= 1 || (a.length >= 7 && lev(a, b) <= 2);
  return false;
}
// rules: [{key, category, ...}]. Returns best rule or null.
export function match(raw, rules) {
  const mt = tokens(raw);
  const compact = mt.join('');
  let best = null, bestScore = 0;
  for (const r of rules) {
    const rt = tokens(r.key);
    if (!rt.length) continue;
    const rc = rt.join('');
    let ok = rt.every(t => mt.some(m => tokEq(t, m)));
    if (!ok && rc.length >= 4) ok = compact.includes(rc);           // "MIGROSZUERICH"
    if (!ok && rc.length >= 4) ok = mt.some(m => m.startsWith(rc)); // "migrosmarkt"
    if (ok) { const s = rc.length * 10 + rt.length; if (s > bestScore) { best = r; bestScore = s; } }
  }
  return best;
}
