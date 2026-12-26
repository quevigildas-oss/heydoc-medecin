// tests/unit/medecin-api.test.js — client d'accès aux données (remplace le proxy /api/db)
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadFunctions } = require('./helpers');

const API_URL = 'https://heydoc-mu.vercel.app/api';
const FNS = ['medecinAPI', 'asRows', 'apiConsultations', 'apiExamens', 'apiOrdonnance',
  'apiPatientByPid', 'apiPatchConsultation', 'apiPatchPatient', 'apiInsertExamen', 'apiInsertOrdonnance'];

// fetchAPI factice : enregistre les appels et répond selon `responder`
function setup(responder = () => ({ status: 200, body: [] })) {
  const calls = [];
  const fetchAPI = async (url, opts) => {
    calls.push({ url, opts });
    const { status, body } = responder(url, opts);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  const ctx = loadFunctions(FNS, { API_URL, fetchAPI, encodeURIComponent });
  return { ctx, calls };
}

test('apiConsultations → GET /medecin?action=consultations via fetchAPI (JWT), sans x-dokita-key', async () => {
  const { ctx, calls } = setup(() => ({ status: 200, body: [{ id: 'c1' }] }));
  const rows = await ctx.apiConsultations();
  assert.equal(rows.length, 1);
  assert.equal(calls[0].url, API_URL + '/medecin?action=consultations');
  assert.equal(calls[0].opts.method, 'GET');
  assert.equal(calls[0].opts.body, undefined);
  assert.ok(!JSON.stringify(calls[0].opts).includes('x-dokita-key'));
});

test('les paramètres sont encodés (pas d\'injection de filtres PostgREST)', async () => {
  const { ctx, calls } = setup();
  await ctx.apiExamens('abc&medecin_id=neq.x');
  assert.equal(calls[0].url,
    API_URL + '/medecin?action=examens&consultation_id=abc%26medecin_id%3Dneq.x');
  await ctx.apiPatientByPid('PAT 1/2');
  assert.equal(calls[1].url, API_URL + '/medecin?action=patient_by_pid&patient_id=PAT%201%2F2');
});

test('apiOrdonnance → GET action=ordonnance&consultation_id', async () => {
  const { ctx, calls } = setup();
  await ctx.apiOrdonnance('c9');
  assert.equal(calls[0].url, API_URL + '/medecin?action=ordonnance&consultation_id=c9');
});

test('PATCH consultation / patient : méthode, id en query, corps JSON', async () => {
  const { ctx, calls } = setup(() => ({ status: 200, body: { ok: true } }));
  await ctx.apiPatchConsultation('c1', { statut: 'en_cours' });
  assert.equal(calls[0].url, API_URL + '/medecin?action=consultation&id=c1');
  assert.equal(calls[0].opts.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { statut: 'en_cours' });
  await ctx.apiPatchPatient('p1', { allergies: 'pénicilline' });
  assert.equal(calls[1].url, API_URL + '/medecin?action=patient&id=p1');
  assert.equal(calls[1].opts.method, 'PATCH');
});

test('POST examen / ordonnance', async () => {
  const { ctx, calls } = setup(() => ({ status: 201, body: { id: 'new' } }));
  const r = await ctx.apiInsertExamen({ consultation_id: 'c1', type_examen: 'NFS' });
  assert.deepEqual(r, { id: 'new' });
  assert.equal(calls[0].url, API_URL + '/medecin?action=examen');
  assert.equal(calls[0].opts.method, 'POST');
  await ctx.apiInsertOrdonnance({ consultation_id: 'c1' });
  assert.equal(calls[1].url, API_URL + '/medecin?action=ordonnance');
});

test('erreur serveur (403 RBAC) → exception avec le message', async () => {
  const { ctx } = setup(() => ({ status: 403, body: { error: 'Consultation non autorisée' } }));
  await assert.rejects(ctx.apiExamens('autre'), /examens 403 — Consultation non autorisée/);
});

test('asRows normalise tableau / {data} / objet / null', () => {
  const { ctx } = setup();
  assert.equal(ctx.asRows([1, 2]).length, 2);
  assert.equal(ctx.asRows({ data: [1] }).length, 1);
  assert.equal(ctx.asRows({ id: 'x' }).length, 1);
  assert.equal(ctx.asRows(null).length, 0);
});
