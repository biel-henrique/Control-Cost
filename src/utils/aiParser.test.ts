import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeExtractedStatementLines,
  normalizeParsedDraft,
  normalizeReconciliationPayload,
  normalizeVoiceParsedResponse,
  parseGeminiJsonPayload,
  stripMarkdownCodeFences,
} from './aiParser';

test('stripMarkdownCodeFences removes json markdown wrappers and surrounding whitespace', () => {
  const fenced = '```json\n{"tipo":"despesa","valor":200}\n```';
  assert.equal(stripMarkdownCodeFences(fenced), '{"tipo":"despesa","valor":200}');

  const withIntro = 'Aqui está o JSON:\n```\n[{"tipo":"despesa","valor":50}]\n```';
  assert.equal(stripMarkdownCodeFences(withIntro), '[{"tipo":"despesa","valor":50}]');
});

test('normalizeParsedDraft unwraps arrays, wrapped objects, and alias keys with safe defaults', () => {
  // 1. Array response from Gemini
  const fromArray = normalizeParsedDraft(
    [
      {
        tipo: 'despesa',
        valor: '200,00',
        descricao: 'Mercado mensal',
        categoria: 'Alimentação',
        subcategoria: 'Supermercado',
        formaPagamento: 'credito',
        cartao: 'C6 Black',
        parcelas: 1,
        data: '2026-12-13',
      },
    ],
    { fallbackDate: '2026-12-13', fallbackCompetencia: '2026-12' }
  );

  assert.equal(fromArray.tipo, 'despesa');
  assert.equal(fromArray.valor, 200);
  assert.equal(fromArray.estabelecimento, 'Mercado mensal');
  assert.equal(fromArray.formaPagamento, 'Crédito');
  assert.equal(fromArray.cartaoNome, 'C6 Black');
  assert.equal(fromArray.totalParcelas, 1);

  // 2. Wrapped object { lancamento: { ... } }
  const fromWrapped = normalizeParsedDraft(
    {
      lancamento: {
        estabelecimento: 'Centauro',
        valor: 300,
        parcelas: 3,
        formaPagamento: 'Crédito',
      },
    },
    { fallbackDate: '2026-12-13', fallbackCompetencia: '2026-12' }
  );

  assert.equal(fromWrapped.tipo, 'despesa'); // safe default
  assert.equal(fromWrapped.estabelecimento, 'Centauro');
  assert.equal(fromWrapped.totalParcelas, 3);
  assert.equal(fromWrapped.categoria, 'Outros');
  assert.equal(fromWrapped.dataCompra, '2026-12-13');

  // 3. Wrapped object { transacao: { ... } }
  const fromTransacao = normalizeParsedDraft(
    {
      transacao: {
        tipo: 'receita',
        estabelecimento: 'Cliente Pix',
        valor: 650,
        formaPagamento: 'pix',
      },
    },
    { fallbackDate: '2026-12-13', fallbackCompetencia: '2026-12' }
  );

  assert.equal(fromTransacao.tipo, 'receita');
  assert.equal(fromTransacao.formaPagamento, 'Pix');
  assert.equal(fromTransacao.categoria, 'Outras Entradas');
});

test('parseGeminiJsonPayload and normalizeParsedDraft throw friendly error on empty, HTML, or invalid payloads', () => {
  assert.throws(() => parseGeminiJsonPayload(''), /Não foi possível interpretar/);
  assert.throws(
    () => parseGeminiJsonPayload('<!doctype html><html><body>SPA</body></html>'),
    /Não foi possível interpretar/
  );
  assert.throws(() => parseGeminiJsonPayload('not json at all'), /Não foi possível interpretar/);
  assert.throws(
    () =>
      normalizeParsedDraft(undefined, {
        fallbackDate: '2026-12-13',
        fallbackCompetencia: '2026-12',
      }),
    /Não foi possível interpretar/
  );
  assert.throws(
    () =>
      normalizeParsedDraft([], {
        fallbackDate: '2026-12-13',
        fallbackCompetencia: '2026-12',
      }),
    /Não foi possível interpretar/
  );
});

test('normalizeVoiceParsedResponse and normalizeReconciliationPayload handle wrapped and markdown responses', () => {
  const voiceRaw = parseGeminiJsonPayload(
    '```json\n{"transcricao":"200 mercado no crédito C6 Black","tipo":"despesa","valor":200,"estabelecimento":"Mercado","cartaoNome":"C6 Black","formaPagamento":"Crédito"}\n```'
  );
  const voice = normalizeVoiceParsedResponse(voiceRaw, {
    fallbackDate: '2026-12-13',
    fallbackCompetencia: '2026-12',
  });
  assert.equal(voice.transcription, '200 mercado no crédito C6 Black');
  assert.equal(voice.draft.cartaoNome, 'C6 Black');
  assert.equal(voice.draft.valor, 200);

  const rec = normalizeReconciliationPayload({
    matched: [
      {
        statementLineId: 's1',
        lancamentoId: 'l1',
        tipo: 'despesa',
        descricaoExtrato: 'MERCADO',
        dataExtrato: '2026-12-13',
        valorExtrato: 200,
        confianca: 'alta',
        motivo: 'Valor e data compatíveis',
      },
    ],
    onlyInStatement: [],
  });
  assert.equal(rec.matched.length, 1);
  assert.equal(rec.matched[0].valorExtrato, 200);
});

test('normalizeExtractedStatementLines normalizes structured Gemini extractions including estornos, parcelas, and BRL strings', () => {
  const raw = parseGeminiJsonPayload(
    '```json\n{"transacoes":[{"data":"10/12/2026","descricaoExtrato":"CENTAURO LOJA 48","valor":"100,00","tipo":"despesa","parcela":"2/3"},{"data":"11/12","descricaoExtrato":"ESTORNO COMPRA DUPLICADA","valor":49.9,"tipo":"estorno","parcela":""},{"data":"2026-12-12","descricaoExtrato":"LINHA INVALIDA ZERO","valor":0,"tipo":"despesa","parcela":""}]}\n```'
  );
  const lines = normalizeExtractedStatementLines(raw, { fallbackCompetencia: '2026-12' });

  assert.equal(lines.length, 2);
  assert.equal(lines[0].data, '2026-12-10');
  assert.equal(lines[0].descricaoExtrato, 'CENTAURO LOJA 48');
  assert.equal(lines[0].valor, 100);
  assert.equal(lines[0].tipo, 'despesa');
  assert.equal(lines[0].parcela, '2/3');

  assert.equal(lines[1].data, '2026-12-11');
  assert.equal(lines[1].descricaoExtrato, 'ESTORNO COMPRA DUPLICADA');
  assert.equal(lines[1].valor, 49.9);
  assert.equal(lines[1].tipo, 'receita');
  assert.equal(lines[1].parcela, undefined);
});

test('normalizeParsedDraft extracts accountNome from AI aliases for sight expenses and income', () => {
  const fromPix = normalizeParsedDraft(
    {
      tipo: 'despesa',
      valor: 85,
      estabelecimento: 'Farmácia',
      formaPagamento: 'pix',
      contaBancaria: 'C6 Bank',
    },
    { fallbackDate: '2026-12-13', fallbackCompetencia: '2026-12' }
  );
  assert.equal(fromPix.formaPagamento, 'Pix');
  assert.equal(fromPix.accountNome, 'C6 Bank');
  assert.equal(fromPix.cartaoNome, undefined);

  const fromIncome = normalizeParsedDraft(
    {
      tipo: 'receita',
      valor: 6800,
      estabelecimento: 'Empresa Tech',
      formaPagamento: 'Transferência',
      banco: 'Itaú',
    },
    { fallbackDate: '2026-12-05', fallbackCompetencia: '2026-12' }
  );
  assert.equal(fromIncome.tipo, 'receita');
  assert.equal(fromIncome.accountNome, 'Itaú');
});


