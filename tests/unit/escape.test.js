// tests/unit/escape.test.js — escHtml / escJs (XSS)
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const { loadFunctions, decodeHtmlAttr } = require('./helpers');

const { escHtml, escJs } = loadFunctions(['escHtml', 'escJs']);

const PAYLOADS = [
  '<img src=x onerror=alert(1)>',
  "'); alert(1); ('",
  '"); alert(1); ("',
  "\\'); alert(1); //",
  '</script><script>alert(1)</script>',
  "a'b\"c\\d\ne\rf g h",
  'PAT-123',
];

test('escHtml échappe & < > " et \'', () => {
  assert.equal(escHtml(`<a href="x" title='y'>&</a>`),
    '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
});

test('escHtml tolère null / undefined / nombres', () => {
  assert.equal(escHtml(null), '');
  assert.equal(escHtml(undefined), '');
  assert.equal(escHtml(0), '0');
  assert.equal(escHtml(42), '42');
});

test('escHtml : aucune balise ni guillemet ne survit', () => {
  for (const p of PAYLOADS) assert.doesNotMatch(escHtml(p), /[<>"']/);
});

test('escJs : la chaîne échappée, évaluée entre quotes, redonne exactement l\'entrée', () => {
  for (const p of PAYLOADS) {
    for (const q of ["'", '"']) {
      const out = vm.runInNewContext(q + escJs(p) + q);
      assert.equal(out, p);
    }
  }
});

test('escJs neutralise </script> (pas de < ou > brut)', () => {
  assert.doesNotMatch(escJs('</script>'), /[<>]/);
});

// Simule exactement ce que fait le navigateur pour onclick="f('…')" :
// décodage des entités de l'attribut, puis exécution du JS.
function runInlineHandler(attrValue) {
  const calls = [];
  const sandbox = { f: (...a) => calls.push(a), alert: () => { throw new Error('XSS exécuté'); } };
  vm.runInNewContext(decodeHtmlAttr(attrValue), sandbox);
  return calls;
}

test('escHtml(escJs(v)) dans un handler inline : un seul appel, argument intact, aucune injection', () => {
  for (const p of PAYLOADS) {
    const attr = "f('" + escHtml(escJs(p)) + "','second')";
    // l'attribut ne peut pas être fermé prématurément
    assert.doesNotMatch(attr, /"/);
    const calls = runInlineHandler(attr);
    assert.deepEqual(calls, [[p, 'second']]);
  }
});

test('régression : escHtml seul dans un handler inline NE suffit PAS (justifie escJs)', () => {
  const attr = "f('" + escHtml("'); alert(1); ('") + "')";
  assert.throws(() => runInlineHandler(attr), /XSS exécuté/);
});
