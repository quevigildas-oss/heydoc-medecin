// tests/e2e/security.spec.js — E2E : accès données via JWT + absence d'XSS stockée
// Le backend heydoc-mu est simulé : on injecte des charges XSS dans les données
// "patient" (consultation_id, patient_id, type_examen, mime_type…) comme le ferait un attaquant.
const { test, expect } = require('@playwright/test');

const API = 'https://heydoc-mu.vercel.app/api';
const TOKEN = 'jwt.medecin.test';
const MED_ID = '11111111-1111-1111-1111-111111111111';
const CONSULT_ID = '22222222-2222-2222-2222-222222222222';

// Charges : balise HTML (contexte innerHTML) et rupture de chaîne JS (contexte onclick)
const XSS_HTML = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
const XSS_JS = "'); window.__xss=(window.__xss||0)+1; ('";
const XSS_JS2 = "\\'); window.__xss=(window.__xss||0)+1; //";

function consultation(over = {}) {
  return Object.assign({
    id: CONSULT_ID,
    consultation_id: `DOS-${XSS_HTML}-20261226-1000-1234`,
    patient_id: XSS_JS,
    patient_nom: 'Awa Koné',
    patient_age: 34,
    patient_ville: 'Abidjan',
    symptomes: 'fièvre ' + XSS_HTML,
    statut: 'en_attente',
    medecin_id: MED_ID,
    created_at: '2026-12-26T10:00:00Z',
  }, over);
}

async function mockBackend(page, { consultations = [consultation()], examens = [] } = {}) {
  const requests = [];
  page.on('request', r => requests.push({ url: r.url(), method: r.method(), headers: r.headers() }));

  // Tout ce qui n'est pas local ou heydoc-mu est coupé (polices, CDN…) : test hermétique
  await page.route(url => !/^http:\/\/127\.0\.0\.1/.test(url.href) && !url.href.startsWith(API),
    route => route.abort());

  await page.route(API + '/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200 });
    if (url.pathname === '/api/auth') {
      return json({ token: TOKEN, medecin: { supabaseId: MED_ID, nom: 'Dr Test', spec: 'Généraliste', ordre: 'CI-1' } });
    }
    if (url.pathname === '/api/medecin') {
      const action = url.searchParams.get('action');
      if (action === 'consultations') return json(consultations);
      if (action === 'examens') return json(examens);
      if (action === 'patient_by_pid') return json([]);
      if (req.method() !== 'GET') return json({ ok: true, id: 'new-id' });
    }
    return json([]);
  });
  return requests;
}

async function login(page) {
  await page.goto('/');
  await page.fill('#liOrdre', 'CI-1');
  await page.fill('#liCode', 'secret');
  await page.click('.btn-login');
  await expect(page.locator('#dashScreen')).toBeVisible();
  await expect(page.locator('.dcard').first()).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', d => { throw new Error('Dialogue inattendu (XSS ?) : ' + d.message()); });
});

test('dashboard : consultation_id et symptômes malveillants affichés comme du texte', async ({ page }) => {
  await mockBackend(page);
  await login(page);

  const card = page.locator('.dcard').first();
  await expect(card.locator('.dcard-id')).toHaveText(`DOS-${XSS_HTML}-20261226-1000-1234`);
  await expect(card.locator('img')).toHaveCount(0);
  await page.waitForTimeout(300); // laisser un éventuel onerror se déclencher
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('les données passent par /api/medecin avec le JWT, jamais par /api/db ni la clé partagée', async ({ page }) => {
  const requests = await mockBackend(page);
  await login(page);

  expect(requests.some(r => /\/api\/db\b/.test(r.url))).toBe(false);
  expect(requests.some(r => /heydoc-medecin\.vercel\.app\/api\/(db|save|notion)/.test(r.url))).toBe(false);

  const medecin = requests.filter(r => r.url.startsWith(API + '/medecin'));
  expect(medecin.length).toBeGreaterThan(0);
  for (const r of medecin) {
    expect(r.headers['authorization']).toBe('Bearer ' + TOKEN);
    expect(r.headers['x-dokita-key']).toBeUndefined();
  }
});

test('dossier : handlers inline des examens — argument intact, aucune exécution', async ({ page }) => {
  await mockBackend(page, {
    examens: [{
      id: 'ex-1', consultation_id: CONSULT_ID, patient_id: XSS_JS, type_examen: XSS_JS2,
      obligatoire: true, statut: 'resultat_recu', resultat: 'Hb 12',
    }],
  });
  await login(page);

  // capter les appels des handlers inline
  await page.evaluate(() => {
    window.__calls = [];
    window.editExam = (...a) => window.__calls.push(['editExam', ...a]);
    window.voirFichierExamenPro = (...a) => window.__calls.push(['voirFichierExamenPro', ...a]);
  });

  await page.locator('.dcard').first().click();
  const editBtn = page.locator('button[onclick^="editExam("]').first();
  await editBtn.waitFor({ state: 'attached' });
  await editBtn.evaluate(b => b.click());
  const voirBtn = page.locator('button[onclick^="voirFichierExamenPro("]').first();
  await voirBtn.waitFor({ state: 'attached' });
  await voirBtn.evaluate(b => b.click());

  const calls = await page.evaluate(() => window.__calls);
  expect(calls[0]).toEqual(['editExam', 'ex-1', XSS_JS2, true]);
  expect(calls[1]).toEqual(['voirFichierExamenPro', 'ex-1', XSS_JS]);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('recherche avancée : limitée aux consultations du médecin, résultats échappés', async ({ page }) => {
  const requests = await mockBackend(page, {
    consultations: [consultation({ patient_nom: 'Koné ' + XSS_HTML })],
  });
  await login(page);

  await page.evaluate(() => ouvrirRechercheAvancee());
  await page.fill('#sNom', 'koné');
  await page.evaluate(() => lancerRechercheAvancee());

  const item = page.locator('#searchResults .search-result-item');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('Koné ' + XSS_HTML);
  await expect(item.locator('img')).toHaveCount(0);
  // aucune requête sur la table patients complète
  expect(requests.some(r => /table=patients/.test(r.url))).toBe(false);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('recherche avancée : un nom absent des consultations du médecin ne renvoie rien', async ({ page }) => {
  await mockBackend(page);
  await login(page);
  await page.evaluate(() => ouvrirRechercheAvancee());
  await page.fill('#sNom', 'Inconnu');
  await page.evaluate(() => lancerRechercheAvancee());
  await expect(page.locator('#searchResults')).toContainText('Aucun patient trouvé');
});
