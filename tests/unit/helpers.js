// tests/unit/helpers.js
// Outils communs aux tests unitaires (node:test) — aucune dépendance externe.
// L'app est un index.html monofichier : on extrait les fonctions nommées du <script>
// inline et on les évalue dans un bac à sable vm, avec les globales que le test fournit.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// Renvoie le source complet de `function name(...) { ... }` (async inclus), en
// équilibrant les accolades et en ignorant celles des chaînes / regex / commentaires.
function extractFunction(name, src = INDEX_HTML) {
  const re = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) throw new Error('Fonction introuvable dans index.html : ' + name);
  let i = src.indexOf('{', m.index + m[0].length - 1);
  // sauter la liste de paramètres
  let depth = 0;
  const start = m.index;
  let inStr = null, prev = '';
  for (; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === '\\') { i++; continue; }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '/' && /[=(,:;!&|?{}\[]/.test(prev)) {
      // littéral regex : avancer jusqu'au / fermant (hors classe [...])
      let inClass = false;
      for (i++; i < src.length; i++) {
        const r = src[i];
        if (r === '\\') { i++; continue; }
        if (r === '[') inClass = true;
        else if (r === ']') inClass = false;
        else if (r === '/' && !inClass) break;
      }
      prev = '/';
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('Accolades non équilibrées pour ' + name);
}

// Charge les fonctions demandées dans un contexte vm et renvoie ce contexte.
function loadFunctions(names, globals = {}) {
  const ctx = vm.createContext(Object.assign({ console, Promise, JSON, Array, Object, String, Error }, globals));
  vm.runInContext(names.map(n => extractFunction(n)).join('\n'), ctx);
  return ctx;
}

// Décode les entités HTML comme le fait le navigateur pour une valeur d'attribut.
function decodeHtmlAttr(s) {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

module.exports = { ROOT, INDEX_HTML, extractFunction, loadFunctions, decodeHtmlAttr };
