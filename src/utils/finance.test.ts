import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsToCompetencia,
  applyCardBillingToDraft,
  calculateCompetenciaForLancamento,
  calculateCreditCardCompetencia,
  computeCategoryVariation,
  computeDailySpendingPace,
  computeDashboardMetrics,
  computeMonthlyEvolution,
  computePaymentMethodBreakdown,
  computeStatementBalance,
  expandInstallments,
  filterLancamentos,
  formatCompetenciaLabel,
  getAvailableCompetencias,
  normalizeCreditCards,
  parseBankStatementText,
  parseBrazilianCurrency,
  resolveCreditCard,
  validateCreditCard,
  validateExpenseDraft,
} from './finance';
import {
  buildDemoSeedCreditCards,
  buildDemoSeedLancamentos,
  buildSampleBankStatementCSV,
} from './seedData';

test('parseBrazilianCurrency handles signed and unsigned BRL formats cleanly', () => {
  assert.equal(parseBrazilianCurrency('38,50'), 38.5);
  assert.equal(parseBrazilianCurrency('R$ 1.250,90'), 1250.9);
  assert.equal(parseBrazilianCurrency('-49,90'), -49.9);
  assert.equal(parseBrazilianCurrency('+650,00'), 650);
  assert.equal(parseBrazilianCurrency('300'), 300);
});

test('addMonthsToCompetencia handles year rollovers accurately', () => {
  assert.equal(addMonthsToCompetencia('2026-12', 1), '2027-01');
  assert.equal(addMonthsToCompetencia('2026-12', 3), '2027-03');
  assert.equal(addMonthsToCompetencia('2026-01', -1), '2025-12');
  assert.equal(formatCompetenciaLabel('2026-12'), 'Dezembro 2026');
});

test('expandInstallments splits total across N consecutive months and preserves tipo', () => {
  const entries = expandInstallments(
    {
      tipo: 'despesa',
      dataCompra: '2026-12-10',
      competencia: '2026-12',
      estabelecimento: 'Centauro',
      detalhe: 'Tênis de corrida',
      categoria: 'Compras',
      subcategoria: 'Vestuário & Calçados',
      formaPagamento: 'Crédito',
      parcelaAtual: 1,
      totalParcelas: 3,
      valor: 100,
      recorrente: false,
      conciliado: 'pendente',
    },
    { treatValorAsTotal: true, grupoId: 'grp_test' }
  );

  assert.equal(entries.length, 3);
  assert.deepEqual(
    entries.map((e) => ({ comp: e.competencia, p: e.parcelaAtual, v: e.valor, tipo: e.tipo })),
    [
      { comp: '2026-12', p: 1, v: 33.34, tipo: 'despesa' },
      { comp: '2027-01', p: 2, v: 33.33, tipo: 'despesa' },
      { comp: '2027-02', p: 3, v: 33.33, tipo: 'despesa' },
    ]
  );

  const incomeEntries = expandInstallments({
    tipo: 'receita',
    dataCompra: '2026-12-05',
    competencia: '2026-12',
    estabelecimento: 'Empresa Tech',
    detalhe: 'Salário',
    categoria: 'Salário',
    subcategoria: 'Salário Mensal',
    formaPagamento: 'Transferência',
    parcelaAtual: 1,
    totalParcelas: 1,
    valor: 6800,
    recorrente: true,
    conciliado: 'pendente',
  });
  assert.equal(incomeEntries.length, 1);
  assert.equal(incomeEntries[0].tipo, 'receita');
  assert.equal(incomeEntries[0].valor, 6800);
});

test('parseBankStatementText detects entradas vs saidas and computes statement balance', () => {
  const csv = buildSampleBankStatementCSV('2026-12');
  const parsedCsv = parseBankStatementText(csv, 2026);
  assert.equal(parsedCsv.length, 9);

  const summary = computeStatementBalance(parsedCsv);
  assert.equal(summary.entradasCount, 2);
  assert.equal(summary.saidasCount, 7);
  assert.equal(summary.totalEntradas, 770);
  assert.equal(summary.totalSaidas, 399.4);
  assert.equal(summary.balanco, 370.6);

  const freeText = `
    05/12/2026 CREDITO SALARIO EMPRESA R$ 5.000,00
    12/12/2026 IFOOD *RESTAURANTE -R$ 38,50
    09/12 PIX RECEBIDO CLIENTE 300,00
  `;
  const parsedFree = parseBankStatementText(freeText, 2026);
  assert.equal(parsedFree.length, 3);
  assert.equal(parsedFree[0].tipo, 'receita');
  assert.equal(parsedFree[1].tipo, 'despesa');
  assert.equal(parsedFree[2].tipo, 'receita');
});

test('computeDashboardMetrics calculates totalReceitas, totalDespesas, balancoMes and keeps categories scoped to expenses', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const overall = computeDashboardMetrics(seed, '2026-12', null);

  assert.equal(overall.totalReceitas, 7450);
  assert.equal(overall.totalDespesas, 1688.9);
  assert.equal(overall.balancoMes, 5761.1);
  assert.ok(overall.receitasByCategory.some((c) => c.categoria === 'Salário'));
  assert.equal(overall.byCategory.some((c) => c.categoria === 'Salário'), false);
  assert.equal(overall.upcomingInstallments[1].total, 340);

  const streaming = computeDashboardMetrics(seed, '2026-12', 'Streaming');
  assert.deepEqual(
    streaming.merchantRanking.map((m) => m.estabelecimento),
    ['Netflix', 'Spotify', 'Amazon Prime']
  );
});

test('computePaymentMethodBreakdown aggregates expenses across all payment methods accurately', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const breakdown = computePaymentMethodBreakdown(seed, '2026-12');

  assert.equal(breakdown.length, 5);
  const byForma = new Map(breakdown.map((b) => [b.forma, b]));
  assert.equal(byForma.get('Crédito')?.total, 622.1);
  assert.equal(byForma.get('Débito')?.total, 524.8);
  assert.equal(byForma.get('Pix')?.total, 327.1);
  assert.equal(byForma.get('Boleto/Transferência')?.total, 129.9);
  assert.equal(byForma.get('Dinheiro')?.total, 85);

  const sumTotals = breakdown.reduce((acc, item) => acc + item.total, 0);
  assert.equal(Math.round(sumTotals * 100) / 100, 1688.9);
});

test('computeDailySpendingPace builds monotonic day 1..31 cumulative totals matching month totals', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const pace = computeDailySpendingPace(seed, '2026-12');

  assert.equal(pace.points.length, 31);
  assert.equal(pace.competenciaAnterior, '2026-11');
  assert.equal(pace.totalAtual, 1688.9);
  assert.equal(pace.totalAnterior, 1744.1);
  assert.equal(pace.points[30].atualAcumulado, 1688.9);
  assert.equal(pace.points[30].anteriorAcumulado, 1744.1);

  for (let i = 1; i < pace.points.length; i++) {
    assert.ok(pace.points[i].atualAcumulado >= pace.points[i - 1].atualAcumulado);
    assert.ok(pace.points[i].anteriorAcumulado >= pace.points[i - 1].anteriorAcumulado);
  }
});

test('computeMonthlyEvolution supports arbitrary non-consecutive months and computeCategoryVariation highlights reductions and increases', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const available = getAvailableCompetencias(seed);
  assert.ok(available.includes('2026-09'));
  assert.ok(available.includes('2026-10'));
  assert.ok(available.includes('2026-11'));
  assert.ok(available.includes('2026-12'));

  // Non-consecutive comparison: Out/26 vs Dez/26
  const evolution = computeMonthlyEvolution(seed, ['2026-12', '2026-10']);
  assert.deepEqual(
    evolution.map((e) => e.competencia),
    ['2026-10', '2026-12']
  );
  assert.equal(evolution[0].recebido, 8000);
  assert.equal(evolution[0].custo, 1757.7);
  assert.equal(evolution[0].saldo, 6242.3);
  assert.equal(evolution[1].recebido, 7450);
  assert.equal(evolution[1].custo, 1688.9);
  assert.equal(evolution[1].saldo, 5761.1);

  const variation = computeCategoryVariation(seed, '2026-12', '2026-11');
  const alim = variation.find((v) => v.categoria === 'Alimentação');
  const compras = variation.find((v) => v.categoria === 'Compras');
  assert.equal(alim?.status, 'reducao'); // 630.8 vs 690
  assert.equal(compras?.status, 'aumento'); // 340 vs 240
});

test('filterLancamentos filters by tipo (receita vs despesa) and validates input', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const receitas = filterLancamentos(seed, { competencia: '2026-12', tipo: 'receita' });
  assert.equal(receitas.length, 2);

  const despesas = filterLancamentos(seed, { competencia: '2026-12', tipo: 'despesa' });
  assert.equal(despesas.length, 14);

  const errors = validateExpenseDraft({ tipo: 'receita', estabelecimento: '', valor: 0, dataCompra: 'invalid' });
  assert.ok(errors.length >= 3);
});

test('calculateCreditCardCompetencia handles same-month and cross-month closing/due rules accurately', () => {
  const itau = { diaFechamento: 5, diaVencimento: 12 }; // closes 5, due 12 (same month)
  const nubank = { diaFechamento: 25, diaVencimento: 2 }; // closes 25, due 2 (next month)

  // Itaú: before closing -> same month; on/after closing -> next month
  assert.equal(calculateCreditCardCompetencia('2026-12-04', itau), '2026-12');
  assert.equal(calculateCreditCardCompetencia('2026-12-05', itau), '2027-01');
  assert.equal(calculateCreditCardCompetencia('2026-12-20', itau), '2027-01');

  // Nubank (diaVencimento < diaFechamento): before closing -> +1 month (due month); on/after closing -> +2 months
  assert.equal(calculateCreditCardCompetencia('2026-12-10', nubank), '2027-01');
  assert.equal(calculateCreditCardCompetencia('2026-12-25', nubank), '2027-02');
  assert.equal(calculateCreditCardCompetencia('2026-12-28', nubank), '2027-02');

  // Non-credit payment methods always ignore closing date and keep purchase month
  assert.equal(
    calculateCompetenciaForLancamento({ dataCompra: '2026-12-28', formaPagamento: 'Pix', card: nubank }),
    '2026-12'
  );
  assert.equal(
    calculateCompetenciaForLancamento({ dataCompra: '2026-12-28', formaPagamento: 'Débito', card: nubank }),
    '2026-12'
  );
  assert.equal(
    calculateCompetenciaForLancamento({ dataCompra: '2026-12-28', formaPagamento: 'Dinheiro', card: nubank }),
    '2026-12'
  );
  assert.equal(
    calculateCompetenciaForLancamento({ dataCompra: '2026-12-28', formaPagamento: 'Boleto', card: nubank }),
    '2026-12'
  );
});

test('applyCardBillingToDraft resolves mentioned or default card and expandInstallments advances from calculated competence', () => {
  const cards = buildDemoSeedCreditCards(); // Nubank (default, 25/02) and Itaú (05/12)

  // Mentioned card with accentless spelling ("itau")
  const resolvedItau = resolveCreditCard(cards, { rawText: '200 mercado no credito itau' });
  assert.equal(resolvedItau?.nome, 'Itaú');

  // Unmentioned card falls back to default (Nubank)
  const resolvedDefault = resolveCreditCard(cards, { rawText: '300 tênis na Centauro em 3x no crédito' });
  assert.equal(resolvedDefault?.nome, 'Nubank');

  // Installments on Nubank bought on 2026-12-26 (>= closing 25, due 02 -> Feb 2027, Mar 2027, Apr 2027)
  const billedDraft = applyCardBillingToDraft(
    {
      tipo: 'despesa',
      dataCompra: '2026-12-26',
      competencia: '2026-12',
      estabelecimento: 'Centauro',
      detalhe: 'Tênis',
      categoria: 'Compras',
      subcategoria: 'Vestuário & Calçados',
      formaPagamento: 'Crédito',
      parcelaAtual: 1,
      totalParcelas: 3,
      valor: 300,
      valorEhTotal: true,
      recorrente: false,
      conciliado: 'pendente',
    },
    cards,
    '300 tênis na Centauro em 3x no crédito'
  );

  assert.equal(billedDraft.cartaoNome, 'Nubank');
  assert.equal(billedDraft.competencia, '2027-02');

  const installments = expandInstallments(billedDraft);
  assert.deepEqual(
    installments.map((i) => ({ p: i.parcelaAtual, comp: i.competencia, card: i.cartaoNome })),
    [
      { p: 1, comp: '2027-02', card: 'Nubank' },
      { p: 2, comp: '2027-03', card: 'Nubank' },
      { p: 3, comp: '2027-04', card: 'Nubank' },
    ]
  );

  // Validation and single-default normalization
  const invalid = validateCreditCard({ nome: 'Nubank', diaFechamento: 0, diaVencimento: 32 }, cards);
  assert.equal(invalid.length, 3);
  const normalized = normalizeCreditCards(cards, 'card_demo_itau');
  assert.equal(normalized.filter((c) => c.padrao).length, 1);
  assert.equal(normalized.find((c) => c.padrao)?.nome, 'Itaú');
});

