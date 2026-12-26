// tests/unit/surface.test.js — garde-fous de surface d'attaque (régressions des failles corrigées)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, INDEX_HTML, extractFunction } = require('./helpers');

const API_DIR = path.join(ROOT, 'api');

test('les endpoints ouverts supprimés ne reviennent pas (db, save, notion)', () => {
  for (const f of ['db.js', 'save.js', 'notion.js']) {
    assert.ok(!fs.existsSync(path.join(API_DIR, f)), 'api/' + f + ' ne doit pas exister');
  }
});

test('aucun endpoint api/ ne relaie vers Supabase ou Notion', () => {
  for (const f of fs.readdirSync(API_DIR).filter(f => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(API_DIR, f), 'utf8');
    assert.doesNotMatch(src, /\/rest\/v1\/\s*['"`]?\s*\+\s*(table|req\.)/, f + ' : proxy Supabase générique');
    assert.doesNotMatch(src, /api\.notion\.com/, f + ' : proxy Notion');
  }
});

test('le front n\'appelle plus /api/db ni /api/save ni /api/notion', () => {
  // code exécutable uniquement : on retire les commentaires HTML (changelog) et JS (//…)
  const code = INDEX_HTML.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /\/api\/db\b/);
  assert.doesNotMatch(code, /heydoc-medecin\.vercel\.app\/api\/(save|notion)/);
  assert.doesNotMatch(code, /\b(dbGet|dbPatch|dbInsert)\s*\(/);
  assert.doesNotMatch(code, /\bDB_URL\b/);
});

test('les données patient passent par fetchAPI (JWT) et non par la clé partagée', () => {
  const src = extractFunction('medecinAPI');
  assert.match(src, /fetchAPI\(/);
  assert.doesNotMatch(src, /DOKITA_KEY|x-dokita-key/);
});

test('dashboard : consultation_id (d.id) est échappé', () => {
  const src = extractFunction('renderDossiers');
  assert.doesNotMatch(src, /'\+d\.id\+'/);
  assert.match(src, /escHtml\(d\.id\)/);
});

test('handlers inline : chaque valeur interpolée dans onclick passe par escJs ou est un nombre/booléen', () => {
  const sensibles = [
    /voirFichierExamenPro\(\\''\+escHtml\(escJs\(ex\.id\)\)\+'\\',\\''\+escHtml\(escJs\(patId\)\)/,
    /voirDocPro\(\\''\+escHtml\(escJs\(doc\.id\)\)\+'\\',\\''\+escHtml\(escJs\(doc\.mime_type/,
    /selectionnerExam\(\\''\+escHtml\(escJs\(e\)\)/,
    /var exNom=escHtml\(escJs\(ex\.type_examen\)\)/,
  ];
  for (const re of sensibles) assert.match(INDEX_HTML, re);
});
