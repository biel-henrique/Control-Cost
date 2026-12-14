import test from 'node:test';
import assert from 'node:assert/strict';
import type { BankAccountConfig, Lancamento } from '../types/finance';
import {
  addMonthsToCompetencia,
  applyCardBillingToDraft,
  buildBankDisputeMessage,
  calculateCompetenciaForLancamento,
  calculateCreditCardCompetencia,
  computeCardInvoiceSummary,
  computeCategoryVariation,
  computeDailySpendingPace,
  computeDashboardMetrics,
  computeMonthInvoicesSummary,
  computeMonthlyEvolution,
  computePaymentMethodBreakdown,
  computePendingReconciliationSummary,
  computeStatementBalance,
  detectCardPaymentSuggestion,
  detectInternalTransferSuggestion,
  detectStatementFileKind,
  expandInstallments,
  extractInstallmentTag,
  filterLancamentos,
  filterLancamentosByOrigin,
  filterPendingForReconciliation,
  findCrossAccountMatchesForOnlyInStatement,
  formatCompetenciaLabel,
  formatCompetenciaSlash,
  getAvailableCompetencias,
  getEffectiveBankAccountForLancamento,
  getEffectiveCreditCardInvoiceCompetencia,
  getLancamentoPeriodMonth,
  getReconciliationInvoiceCompetencia,
  hasCentsRoundingDifference,
  isLancamentoIncludedInTotals,
  isWithinCentsTolerance,
  mergeInvoicePaymentRecord,
  normalizeBankAccounts,
  normalizeCreditCards,
  parseBankStatementText,
  parseBrazilianCurrency,
  parseOfxStatement,
  recalculatePendingCreditLancamentosForCards,
  reconcileWithCentsTolerance,
  removeInvoicePaymentEntry,
  resolveBankAccount,
  resolveCreditCard,
  splitInstallmentAmounts,
  suggestInvoiceCompetenciaFromDate,
  validateBankAccount,
  validateCreditCard,
  validateExpenseDraft,
} from './finance';
import {
  buildDemoSeedBankAccounts,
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
  const cards = buildDemoSeedCreditCards();
  const overall = computeDashboardMetrics(seed, '2026-12', null, 'consumo', cards);

  assert.equal(overall.totalReceitas, 7450);
  assert.equal(overall.totalDespesas, 1853.9);
  assert.equal(overall.balancoMes, 5596.1);
  assert.ok(overall.receitasByCategory.some((c) => c.categoria === 'Salário'));
  assert.equal(overall.byCategory.some((c) => c.categoria === 'Salário'), false);
  assert.equal(overall.upcomingInstallments[1].total, 340);

  const streaming = computeDashboardMetrics(seed, '2026-12', 'Streaming', 'consumo', cards);
  assert.deepEqual(
    streaming.merchantRanking.map((m) => m.estabelecimento),
    ['Netflix', 'Spotify', 'Amazon Prime']
  );
});

test('computePaymentMethodBreakdown aggregates expenses across all payment methods accurately', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const cards = buildDemoSeedCreditCards();
  const breakdown = computePaymentMethodBreakdown(seed, '2026-12', 'consumo', cards);

  assert.equal(breakdown.length, 5);
  const byForma = new Map(breakdown.map((b) => [b.forma, b]));
  assert.equal(byForma.get('Crédito')?.total, 787.1);
  assert.equal(byForma.get('Débito')?.total, 524.8);
  assert.equal(byForma.get('Pix')?.total, 327.1);
  assert.equal(byForma.get('Boleto/Transferência')?.total, 129.9);
  assert.equal(byForma.get('Dinheiro')?.total, 85);

  const sumTotals = breakdown.reduce((acc, item) => acc + item.total, 0);
  assert.equal(Math.round(sumTotals * 100) / 100, 1853.9);
});

test('computeDailySpendingPace builds monotonic day 1..31 cumulative totals matching month totals', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const cards = buildDemoSeedCreditCards();
  const pace = computeDailySpendingPace(seed, '2026-12', 'consumo', cards);

  assert.equal(pace.points.length, 31);
  assert.equal(pace.competenciaAnterior, '2026-11');
  assert.equal(pace.totalAtual, 1853.9);
  assert.equal(pace.totalAnterior, 1579.1);
  assert.equal(pace.points[30].atualAcumulado, 1853.9);
  assert.equal(pace.points[30].anteriorAcumulado, 1579.1);

  for (let i = 1; i < pace.points.length; i++) {
    assert.ok(pace.points[i].atualAcumulado >= pace.points[i - 1].atualAcumulado);
    assert.ok(pace.points[i].anteriorAcumulado >= pace.points[i - 1].anteriorAcumulado);
  }
});

test('computeMonthlyEvolution supports arbitrary non-consecutive months and computeCategoryVariation highlights reductions and increases', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const cards = buildDemoSeedCreditCards();
  const available = getAvailableCompetencias(seed, 'consumo', cards);
  assert.ok(available.includes('2026-09'));
  assert.ok(available.includes('2026-10'));
  assert.ok(available.includes('2026-11'));
  assert.ok(available.includes('2026-12'));

  // Non-consecutive comparison: Out/26 vs Dez/26
  const evolution = computeMonthlyEvolution(seed, ['2026-12', '2026-10'], 'consumo', cards);
  assert.deepEqual(
    evolution.map((e) => e.competencia),
    ['2026-10', '2026-12']
  );
  assert.equal(evolution[0].recebido, 8000);
  assert.equal(evolution[0].custo, 1757.7);
  assert.equal(evolution[0].saldo, 6242.3);
  assert.equal(evolution[1].recebido, 7450);
  assert.equal(evolution[1].custo, 1853.9);
  assert.equal(evolution[1].saldo, 5596.1);

  const variation = computeCategoryVariation(seed, '2026-12', '2026-11', 'consumo', cards);
  const alim = variation.find((v) => v.categoria === 'Alimentação');
  const compras = variation.find((v) => v.categoria === 'Compras');
  assert.equal(alim?.status, 'reducao'); // 630.8 vs 690
  assert.equal(compras?.status, 'aumento'); // 340 vs 240
});

test('filterLancamentos filters by tipo (receita vs despesa) and validates input', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const cards = buildDemoSeedCreditCards();
  const receitas = filterLancamentos(seed, {
    competencia: '2026-12',
    viewMode: 'consumo',
    creditCards: cards,
    tipo: 'receita',
  });
  assert.equal(receitas.length, 2);

  const despesas = filterLancamentos(seed, {
    competencia: '2026-12',
    viewMode: 'consumo',
    creditCards: cards,
    tipo: 'despesa',
  });
  assert.equal(despesas.length, 15);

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

test('Consumo vs Caixa view modes group credit by invoice closing month and account items by transaction date', () => {
  const cards = [
    { id: 'c_nubank', nome: 'Nubank', diaFechamento: 29, diaVencimento: 5, padrao: true }, // closes 29, due 5 -> Consumo = competencia - 1
    { id: 'c_itau', nome: 'Itaú', diaFechamento: 5, diaVencimento: 12, padrao: false }, // closes 5, due 12 -> Consumo = competencia
  ];

  const sample = [
    // Salary in 2026-12 (non-credit -> always transaction date 2026-12)
    {
      id: 'rec_1',
      tipo: 'receita' as const,
      dataCompra: '2026-12-05',
      competencia: '2026-12',
      estabelecimento: 'Empresa Tech',
      detalhe: 'Salário',
      categoria: 'Salário',
      subcategoria: 'Salário Mensal',
      formaPagamento: 'Transferência' as const,
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 5000,
      recorrente: true,
      conciliado: 'conciliado' as const,
      criadoEm: '2026-12-05T08:00:00.000Z',
    },
    // Pix expense in 2026-12 (non-credit -> transaction date 2026-12)
    {
      id: 'pix_1',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-10',
      competencia: '2026-12',
      estabelecimento: 'Mercado Bairro',
      detalhe: 'Compras Pix',
      categoria: 'Alimentação',
      subcategoria: 'Supermercado',
      formaPagamento: 'Pix' as const,
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 200,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-10T10:00:00.000Z',
    },
    // Credit 1x on Nubank (closes 29, due 5) bought on 30/11/2026 -> invoice due Jan/2027 (2027-01):
    // In Consumo: 2027-01 - 1 = 2026-12 (December closing!), while keeping dataCompra 2026-11-30
    // In Caixa: 2027-01
    {
      id: 'cc_nov30',
      tipo: 'despesa' as const,
      dataCompra: '2026-11-30',
      competencia: calculateCreditCardCompetencia('2026-11-30', cards[0]), // '2027-01'
      estabelecimento: 'Restaurante Ciclo Dez',
      detalhe: 'Jantar 30/11',
      categoria: 'Alimentação',
      subcategoria: 'Restaurantes',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_nubank',
      cartaoNome: 'Nubank',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 150,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-11-30T20:00:00.000Z',
    },
    // Credit 1x on Nubank bought on 30/12/2026 (after Dec 29 closing -> invoice due Feb/2027):
    // In Consumo: 2027-02 - 1 = 2027-01 (January closing!)
    // In Caixa: 2027-02
    {
      id: 'cc_dec30',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-30',
      competencia: calculateCreditCardCompetencia('2026-12-30', cards[0]), // '2027-02'
      estabelecimento: 'Farmácia Virada',
      detalhe: 'Compra após fechamento',
      categoria: 'Saúde',
      subcategoria: 'Farmácia',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_nubank',
      cartaoNome: 'Nubank',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 90,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-30T20:00:00.000Z',
    },
    // Same-month card Itaú (closes 5, due 12) bought on 08/12/2026 (after closing -> due Jan/2027):
    // In Consumo: same as competencia = 2027-01!
    {
      id: 'cc_itau_after',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-08',
      competencia: calculateCreditCardCompetencia('2026-12-08', cards[1]), // '2027-01'
      estabelecimento: 'Café Paulista',
      detalhe: 'Após corte dia 5',
      categoria: 'Alimentação',
      subcategoria: 'Restaurantes',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_itau',
      cartaoNome: 'Itaú',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 40,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-08T12:00:00.000Z',
    },
    // 3x credit installment on Nubank bought on 2026-12-13 -> invoices due Jan/Feb/Mar 2027:
    // Consumo = Dez/2026 (1/3), Jan/2027 (2/3), Fev/2027 (3/3)
    // Caixa   = Jan/2027 (1/3), Fev/2027 (2/3), Mar/2027 (3/3)
    {
      id: 'cc_inst_1',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-13',
      competencia: '2027-01',
      estabelecimento: 'Centauro',
      detalhe: 'Tênis',
      categoria: 'Compras',
      subcategoria: 'Vestuário & Calçados',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_nubank',
      cartaoNome: 'Nubank',
      parcelaAtual: 1,
      totalParcelas: 3,
      valor: 100,
      recorrente: false,
      conciliado: 'pendente' as const,
      grupoParcelamentoId: 'grp_centauro_3x',
      criadoEm: '2026-12-13T12:00:00.000Z',
    },
    {
      id: 'cc_inst_2',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-13',
      competencia: '2027-02',
      estabelecimento: 'Centauro',
      detalhe: 'Tênis',
      categoria: 'Compras',
      subcategoria: 'Vestuário & Calçados',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_nubank',
      cartaoNome: 'Nubank',
      parcelaAtual: 2,
      totalParcelas: 3,
      valor: 100,
      recorrente: false,
      conciliado: 'pendente' as const,
      grupoParcelamentoId: 'grp_centauro_3x',
      criadoEm: '2026-12-13T12:00:00.000Z',
    },
    {
      id: 'cc_inst_3',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-13',
      competencia: '2027-03',
      estabelecimento: 'Centauro',
      detalhe: 'Tênis',
      categoria: 'Compras',
      subcategoria: 'Vestuário & Calçados',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_nubank',
      cartaoNome: 'Nubank',
      parcelaAtual: 3,
      totalParcelas: 3,
      valor: 100,
      recorrente: false,
      conciliado: 'pendente' as const,
      grupoParcelamentoId: 'grp_centauro_3x',
      criadoEm: '2026-12-13T12:00:00.000Z',
    },
  ];

  assert.equal(sample[2].competencia, '2027-01');
  assert.equal(sample[3].competencia, '2027-02');
  assert.equal(sample[4].competencia, '2027-01');

  // Non-credit items follow transaction date
  assert.equal(getLancamentoPeriodMonth(sample[0], 'consumo', cards), '2026-12');
  assert.equal(getLancamentoPeriodMonth(sample[1], 'consumo', cards), '2026-12');

  // Nubank Nov 30 (due Jan/27) -> Consumo = Dec/26, Caixa = Jan/27
  assert.equal(getLancamentoPeriodMonth(sample[2], 'consumo', cards), '2026-12');
  assert.equal(getLancamentoPeriodMonth(sample[2], 'caixa', cards), '2027-01');

  // Nubank Dec 30 (due Feb/27) -> Consumo = Jan/27, Caixa = Feb/27
  assert.equal(getLancamentoPeriodMonth(sample[3], 'consumo', cards), '2027-01');
  assert.equal(getLancamentoPeriodMonth(sample[3], 'caixa', cards), '2027-02');

  // Itaú Dec 08 (due Jan/27, same-month card) -> Consumo = Jan/27, Caixa = Jan/27
  assert.equal(getLancamentoPeriodMonth(sample[4], 'consumo', cards), '2027-01');
  assert.equal(getLancamentoPeriodMonth(sample[4], 'caixa', cards), '2027-01');

  // 3x installment on Nubank:
  // Consumo = Dez/2026 (1/3), Jan/2027 (2/3), Fev/2027 (3/3)
  // Caixa   = Jan/2027 (1/3), Fev/2027 (2/3), Mar/2027 (3/3)
  assert.equal(getLancamentoPeriodMonth(sample[5], 'consumo', cards), '2026-12');
  assert.equal(getLancamentoPeriodMonth(sample[6], 'consumo', cards), '2027-01');
  assert.equal(getLancamentoPeriodMonth(sample[7], 'consumo', cards), '2027-02');
  assert.equal(getLancamentoPeriodMonth(sample[5], 'caixa', cards), '2027-01');
  assert.equal(getLancamentoPeriodMonth(sample[6], 'caixa', cards), '2027-02');
  assert.equal(getLancamentoPeriodMonth(sample[7], 'caixa', cards), '2027-03');

  // Dashboard Metrics in 2026-12:
  // Consumo includes Pix (200) + Nubank Nov 30 closing in Dec (150) + Centauro 1/3 (100) = 450
  // (Excludes Dec 30 Nubank closing in Jan and Dec 08 Itaú closing in Jan!)
  const consumoDec = computeDashboardMetrics(sample, '2026-12', null, 'consumo', cards);
  assert.equal(consumoDec.totalReceitas, 5000);
  assert.equal(consumoDec.totalDespesas, 450);
  assert.equal(consumoDec.balancoMes, 4550);
  assert.deepEqual(
    consumoDec.upcomingInstallments.slice(0, 4).map((m) => ({ comp: m.competencia, total: m.total })),
    [
      { comp: '2026-12', total: 100 },
      { comp: '2027-01', total: 100 },
      { comp: '2027-02', total: 100 },
      { comp: '2027-03', total: 0 },
    ]
  );

  // Check exact match between Nubank Consumo total in Dez/2026 and Nubank Conciliação Fatura Jan/27 in Dez/2026!
  const nubankReconcileDec = filterPendingForReconciliation(sample, '2026-12', {
    docType: 'cartao',
    cardId: 'c_nubank',
    creditCards: cards,
  });
  const nubankConsumoDec = filterLancamentos(sample, {
    competencia: '2026-12',
    viewMode: 'consumo',
    creditCards: cards,
    formaPagamento: 'Crédito',
  }).filter((i) => i.cartaoId === 'c_nubank');
  assert.deepEqual(
    nubankConsumoDec.map((i) => i.id).sort(),
    nubankReconcileDec.map((i) => i.id).sort()
  );

  // Caixa in 2026-12 includes ONLY Pix (200)
  const caixaDec = computeDashboardMetrics(sample, '2026-12', null, 'caixa', cards);
  assert.equal(caixaDec.totalReceitas, 5000);
  assert.equal(caixaDec.totalDespesas, 200);
  assert.equal(caixaDec.balancoMes, 4800);
  assert.deepEqual(
    caixaDec.upcomingInstallments.slice(0, 4).map((m) => ({ comp: m.competencia, total: m.total })),
    [
      { comp: '2026-12', total: 0 },
      { comp: '2027-01', total: 100 },
      { comp: '2027-02', total: 100 },
      { comp: '2027-03', total: 100 },
    ]
  );

  // Payment breakdown & daily pace update with viewMode
  const payConsumo = computePaymentMethodBreakdown(sample, '2026-12', 'consumo', cards);
  assert.equal(payConsumo.find((p) => p.forma === 'Crédito')?.total, 250); // 150 + 100
  const payCaixa = computePaymentMethodBreakdown(sample, '2026-12', 'caixa', cards);
  assert.equal(payCaixa.find((p) => p.forma === 'Crédito'), undefined);

  const paceConsumo = computeDailySpendingPace(sample, '2026-12', 'consumo', cards);
  const paceCaixa = computeDailySpendingPace(sample, '2026-12', 'caixa', cards);
  assert.equal(paceConsumo.totalAtual, 450);
  assert.equal(paceCaixa.totalAtual, 200);

  // Evolution & available months reflect active mode
  assert.deepEqual(getAvailableCompetencias(sample, 'consumo', cards), [
    '2026-12',
    '2027-01',
    '2027-02',
  ]);
  assert.deepEqual(getAvailableCompetencias(sample, 'caixa', cards), [
    '2026-12',
    '2027-01',
    '2027-02',
    '2027-03',
  ]);

  const evoConsumo = computeMonthlyEvolution(
    sample,
    ['2026-12', '2027-01', '2027-02'],
    'consumo',
    cards
  );
  assert.deepEqual(
    evoConsumo.map((p) => p.custo),
    [450, 230, 100] // 2027-01 Consumo: 90 (Nubank Dec 30) + 40 (Itaú Dec 08) + 100 (Centauro 2/3) = 230
  );

  const evoCaixa = computeMonthlyEvolution(
    sample,
    ['2026-12', '2027-01', '2027-02', '2027-03'],
    'caixa',
    cards
  );
  assert.deepEqual(
    evoCaixa.map((p) => p.custo),
    [200, 290, 190, 100] // Jan: 150+40+100=290, Feb: 90+100=190, Mar: 100
  );

  // List filtering in Consumo places Nov 30 + Centauro 1/3 in Dec, Dec 30 + Itaú Dec 08 + Centauro 2/3 in Jan, Centauro 3/3 in Feb
  assert.equal(
    filterLancamentos(sample, { competencia: '2026-12', viewMode: 'consumo', creditCards: cards }).some(
      (i) => i.id === 'cc_nov30' && i.dataCompra === '2026-11-30'
    ),
    true
  );
  assert.deepEqual(
    filterLancamentos(sample, { competencia: '2026-12', viewMode: 'consumo', creditCards: cards })
      .filter((i) => i.estabelecimento === 'Centauro')
      .map((i) => i.parcelaAtual),
    [1]
  );
  assert.deepEqual(
    filterLancamentos(sample, { competencia: '2027-01', viewMode: 'consumo', creditCards: cards })
      .filter((i) => i.estabelecimento === 'Centauro')
      .map((i) => i.parcelaAtual),
    [2]
  );
  assert.deepEqual(
    filterLancamentos(sample, { competencia: '2027-02', viewMode: 'consumo', creditCards: cards }).map(
      (i) => `${i.estabelecimento} ${i.parcelaAtual}/${i.totalParcelas}`
    ),
    ['Centauro 3/3']
  );

  // parcelaInicial > 1 (e.g., remaining 3/5, 4/5, 5/5 on Nubank due Jan/Feb/Mar 2027)
  // Consumo positions them directly in Dec/2026, Jan/2027, Feb/2027 from their invoice competence
  const generatedFrom3 = expandInstallments({
    tipo: 'despesa',
    dataCompra: '2026-12-13',
    competencia: '2027-01',
    estabelecimento: 'Notebook Store',
    detalhe: 'Parcela restante',
    categoria: 'Compras',
    subcategoria: 'Eletrônicos',
    formaPagamento: 'Crédito',
    cartaoId: 'c_nubank',
    cartaoNome: 'Nubank',
    parcelaAtual: 3,
    totalParcelas: 5,
    valor: 300,
    valorEhTotal: false,
    recorrente: false,
    conciliado: 'pendente',
  }).map((entry, idx) => ({ ...entry, id: `gen_${idx}` }));

  assert.equal(generatedFrom3.length, 3);
  assert.deepEqual(
    generatedFrom3.map((i) => getLancamentoPeriodMonth(i, 'consumo', cards)),
    ['2026-12', '2027-01', '2027-02']
  );
  assert.deepEqual(
    generatedFrom3.map((i) => getLancamentoPeriodMonth(i, 'caixa', cards)),
    ['2027-01', '2027-02', '2027-03']
  );
});

test('splitInstallmentAmounts and expandInstallments assign remainder cents to first installment with exact sum', () => {
  // R$ 100,00 in 3x -> 33.34 + 33.33 + 33.33 = 100.00
  assert.deepEqual(splitInstallmentAmounts(100, 3), [33.34, 33.33, 33.33]);

  // R$ 100,00 in 7x -> 14.32 + 6 * 14.28 = 100.00
  const split7 = splitInstallmentAmounts(100, 7);
  assert.deepEqual(split7, [14.32, 14.28, 14.28, 14.28, 14.28, 14.28, 14.28]);
  assert.equal(
    split7.reduce((acc, v) => acc + Math.round(v * 100), 0),
    10000
  );

  // Floating-point tricky IEEE-754 totals: 19.99 in 3x -> 6.67, 6.66, 6.66 (sum 19.99)
  const split1999 = splitInstallmentAmounts(19.99, 3);
  assert.deepEqual(split1999, [6.67, 6.66, 6.66]);
  assert.equal(
    split1999.reduce((acc, v) => acc + Math.round(v * 100), 0),
    1999
  );

  // R$ 250,00 in 6x -> base 4166 cents, resto 4 cents -> 41.70 + 5 * 41.66 = 250.00
  const split250 = splitInstallmentAmounts(250, 6);
  assert.deepEqual(split250, [41.7, 41.66, 41.66, 41.66, 41.66, 41.66]);
  assert.equal(
    split250.reduce((acc, v) => acc + Math.round(v * 100), 0),
    25000
  );

  // Verify expandInstallments produces the exact same cents distribution
  const expanded = expandInstallments({
    tipo: 'despesa',
    dataCompra: '2026-12-13',
    competencia: '2027-01',
    estabelecimento: 'Centauro',
    detalhe: 'Tênis',
    categoria: 'Compras',
    subcategoria: 'Vestuário & Calçados',
    formaPagamento: 'Crédito',
    parcelaAtual: 1,
    totalParcelas: 3,
    valor: 100,
    valorEhTotal: true,
    recorrente: false,
    conciliado: 'pendente',
  });
  assert.deepEqual(
    expanded.map((e) => e.valor),
    [33.34, 33.33, 33.33]
  );
  assert.equal(
    expanded.reduce((acc, e) => acc + Math.round(e.valor * 100), 0),
    10000
  );
});

test('reconcileWithCentsTolerance matches up to R$ 0.05 differences and rejects > R$ 0.05', () => {
  // Boundary checks (exact integer-cent math avoids float inaccuracy)
  assert.equal(isWithinCentsTolerance(33.33, 33.33), true);
  assert.equal(hasCentsRoundingDifference(33.33, 33.33), false);
  assert.equal(isWithinCentsTolerance(33.33, 33.34), true);
  assert.equal(hasCentsRoundingDifference(33.33, 33.34), true);
  assert.equal(isWithinCentsTolerance(33.29, 33.34), true); // exactly 0.05
  assert.equal(hasCentsRoundingDifference(33.29, 33.34), true);
  assert.equal(isWithinCentsTolerance(33.29, 33.35), false); // 0.06 rejected
  assert.equal(hasCentsRoundingDifference(33.29, 33.35), false);

  const pending = [
    {
      id: 'p_centauro',
      tipo: 'despesa' as const,
      dataCompra: '2026-11-10',
      competencia: '2026-12',
      estabelecimento: 'Centauro',
      detalhe: 'Tênis 2/3',
      categoria: 'Compras',
      subcategoria: 'Vestuário & Calçados',
      formaPagamento: 'Crédito' as const,
      parcelaAtual: 2,
      totalParcelas: 3,
      valor: 33.33,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-11-10T10:00:00.000Z',
    },
    {
      id: 'p_amazon',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-08',
      competencia: '2026-12',
      estabelecimento: 'Amazon',
      detalhe: 'Livro 1/3',
      categoria: 'Compras',
      subcategoria: 'Marketplace',
      formaPagamento: 'Crédito' as const,
      parcelaAtual: 1,
      totalParcelas: 3,
      valor: 41.66,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-08T10:00:00.000Z',
    },
    {
      id: 'p_farmacia',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-09',
      competencia: '2026-12',
      estabelecimento: 'Drogasil',
      detalhe: 'Remédio',
      categoria: 'Saúde',
      subcategoria: 'Farmácia',
      formaPagamento: 'Crédito' as const,
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 50.0,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-09T10:00:00.000Z',
    },
  ];

  const statementLines = [
    {
      id: 'stmt_1',
      tipo: 'despesa' as const,
      data: '2026-12-05',
      descricaoExtrato: 'CENTAURO LOJA 048 PARC 02/03',
      valor: 33.34, // +0.01 diff (missed by AI, should be promoted!)
      rawLine: '05/12/2026;CENTAURO LOJA 048 PARC 02/03;-33,34',
    },
    {
      id: 'stmt_2',
      tipo: 'despesa' as const,
      data: '2026-12-08',
      descricaoExtrato: 'AMAZON MARKETPLACE BR',
      valor: 41.7, // +0.04 diff (matched by AI, should get ajusteCentavos metadata)
      rawLine: '08/12/2026;AMAZON MARKETPLACE BR;-41,70',
    },
    {
      id: 'stmt_3',
      tipo: 'despesa' as const,
      data: '2026-12-09',
      descricaoExtrato: 'DROGASIL LOJA 221 SP',
      valor: 50.06, // +0.06 diff (exceeds R$ 0.05 tolerance -> must stay onlyInStatement!)
      rawLine: '09/12/2026;DROGASIL LOJA 221 SP;-50,06',
    },
  ];

  // Simulate AI matching Amazon (+0.04) but missing Centauro (+0.01) and Drogasil (+0.06)
  const aiRawResult = {
    matched: [
      {
        statementLineId: 'stmt_2',
        lancamentoId: 'p_amazon',
        tipo: 'despesa' as const,
        descricaoExtrato: 'AMAZON MARKETPLACE BR',
        dataExtrato: '2026-12-08',
        valorExtrato: 41.7,
        confianca: 'alta' as const,
        motivo: 'Descrição compatível com arredondamento de parcela',
      },
    ],
    onlyInStatement: [
      {
        statementLineId: 'stmt_1',
        tipo: 'despesa' as const,
        dataCompra: '2026-12-05',
        competencia: '2026-12',
        descricaoExtrato: 'CENTAURO LOJA 048 PARC 02/03',
        estabelecimento: 'Centauro',
        detalhe: 'Parcela 2/3',
        categoria: 'Compras',
        subcategoria: 'Vestuário & Calçados',
        formaPagamento: 'Crédito' as const,
        valor: 33.34,
        recorrente: false,
      },
      {
        statementLineId: 'stmt_3',
        tipo: 'despesa' as const,
        dataCompra: '2026-12-09',
        competencia: '2026-12',
        descricaoExtrato: 'DROGASIL LOJA 221 SP',
        estabelecimento: 'Drogasil',
        detalhe: 'Farmácia',
        categoria: 'Saúde',
        subcategoria: 'Farmácia',
        formaPagamento: 'Crédito' as const,
        valor: 50.06,
        recorrente: false,
      },
    ],
  };

  const processed = reconcileWithCentsTolerance(aiRawResult, pending, statementLines, '2026-12');

  assert.equal(processed.matched.length, 2);
  const amazonMatch = processed.matched.find((m) => m.lancamentoId === 'p_amazon');
  const centauroMatch = processed.matched.find((m) => m.lancamentoId === 'p_centauro');

  assert.ok(amazonMatch);
  assert.equal(amazonMatch.ajusteCentavos, true);
  assert.equal(amazonMatch.valorAnterior, 41.66);
  assert.equal(amazonMatch.valorExtrato, 41.7);
  assert.equal(amazonMatch.diferencaCentavos, 4);

  assert.ok(centauroMatch);
  assert.equal(centauroMatch.ajusteCentavos, true);
  assert.equal(centauroMatch.valorAnterior, 33.33);
  assert.equal(centauroMatch.valorExtrato, 33.34);
  assert.equal(centauroMatch.diferencaCentavos, 1);

  // Drogasil (+R$ 0.06) must remain unmatched in onlyInStatement
  assert.equal(processed.onlyInStatement.length, 1);
  assert.equal(processed.onlyInStatement[0].statementLineId, 'stmt_3');
});

test('em_analise and estornado impact rules across Consumo vs Caixa metrics, charts, and list filters', () => {
  const entries = [
    {
      id: 'rec_sal',
      tipo: 'receita' as const,
      dataCompra: '2026-12-05',
      competencia: '2026-12',
      estabelecimento: 'Empresa Tech',
      detalhe: 'Salário',
      categoria: 'Salário',
      subcategoria: 'Salário Mensal',
      formaPagamento: 'Transferência' as const,
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 3000,
      recorrente: true,
      conciliado: 'conciliado' as const,
      criadoEm: '2026-12-05T08:00:00.000Z',
    },
    {
      id: 'desp_normal',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-08',
      competencia: '2026-12',
      estabelecimento: 'Mercado',
      detalhe: 'Supermercado',
      categoria: 'Alimentação',
      subcategoria: 'Supermercado',
      formaPagamento: 'Crédito' as const,
      cartaoNome: 'Nubank',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 200,
      recorrente: false,
      conciliado: 'conciliado' as const,
      criadoEm: '2026-12-08T10:00:00.000Z',
    },
    {
      id: 'desp_em_analise',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-10',
      competencia: '2026-12',
      estabelecimento: 'COBRANCA DESCONHECIDA *XYZ',
      detalhe: 'Em análise com o banco',
      descricaoExtrato: 'COBRANCA DESCONHECIDA *XYZ',
      observacao: 'Protocolo #1234 — ligar no banco',
      categoria: 'Outros',
      subcategoria: 'Diversos',
      formaPagamento: 'Crédito' as const,
      cartaoNome: 'Nubank',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 189.9,
      recorrente: false,
      conciliado: 'em_analise' as const,
      criadoEm: '2026-12-10T12:00:00.000Z',
    },
    {
      id: 'desp_estornado',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-11',
      competencia: '2026-12',
      estabelecimento: 'FRAUDE LOJA FICTICIA',
      detalhe: 'Estornado pelo banco',
      descricaoExtrato: 'FRAUDE LOJA FICTICIA',
      observacao: 'Estornado protocolo #9988',
      categoria: 'Outros',
      subcategoria: 'Diversos',
      formaPagamento: 'Crédito' as const,
      cartaoNome: 'Nubank',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 450,
      recorrente: false,
      conciliado: 'estornado' as const,
      criadoEm: '2026-12-11T14:00:00.000Z',
    },
  ];

  // Pure helper checks
  assert.equal(isLancamentoIncludedInTotals(entries[1], 'consumo'), true);
  assert.equal(isLancamentoIncludedInTotals(entries[1], 'caixa'), true);
  assert.equal(isLancamentoIncludedInTotals(entries[2], 'consumo'), false);
  assert.equal(isLancamentoIncludedInTotals(entries[2], 'caixa'), true);
  assert.equal(isLancamentoIncludedInTotals(entries[3], 'consumo'), false);
  assert.equal(isLancamentoIncludedInTotals(entries[3], 'caixa'), false);

  // Consumo mode: excludes both em_analise (189.9) and estornado (450)
  const consumo = computeDashboardMetrics(entries, '2026-12', null, 'consumo');
  assert.equal(consumo.totalDespesas, 200);
  assert.equal(consumo.balancoMes, 2800);
  assert.equal(consumo.byCategory.length, 1);
  assert.equal(consumo.byCategory[0].categoria, 'Alimentação');
  assert.equal(consumo.emAnaliseCount, 1);
  assert.equal(consumo.emAnaliseTotal, 189.9);
  assert.equal(consumo.estornadoCount, 1);

  // Caixa mode: includes em_analise (200 + 189.9 = 389.9) and excludes estornado (450)
  const caixa = computeDashboardMetrics(entries, '2026-12', null, 'caixa');
  assert.equal(caixa.totalDespesas, 389.9);
  assert.equal(caixa.balancoMes, 2610.1);
  assert.equal(caixa.emAnaliseCount, 1);
  assert.equal(caixa.emAnaliseTotal, 189.9);
  assert.equal(caixa.estornadoCount, 1);
  assert.equal(caixa.byCategory.some((c) => c.categoria === 'Outros'), true);

  // Payment breakdown, daily pace, monthly evolution & category variation respect the same rule
  const payConsumo = computePaymentMethodBreakdown(entries, '2026-12', 'consumo');
  const payCaixa = computePaymentMethodBreakdown(entries, '2026-12', 'caixa');
  assert.equal(payConsumo.find((p) => p.forma === 'Crédito')?.total, 200);
  assert.equal(payCaixa.find((p) => p.forma === 'Crédito')?.total, 389.9);

  assert.equal(computeDailySpendingPace(entries, '2026-12', 'consumo').totalAtual, 200);
  assert.equal(computeDailySpendingPace(entries, '2026-12', 'caixa').totalAtual, 389.9);

  assert.equal(computeMonthlyEvolution(entries, ['2026-12'], 'consumo')[0].custo, 200);
  assert.equal(computeMonthlyEvolution(entries, ['2026-12'], 'caixa')[0].custo, 389.9);

  const varConsumo = computeCategoryVariation(entries, '2026-12', '2026-11', 'consumo');
  const varCaixa = computeCategoryVariation(entries, '2026-12', '2026-11', 'caixa');
  assert.equal(varConsumo.find((c) => c.categoria === 'Outros'), undefined);
  assert.equal(varCaixa.find((c) => c.categoria === 'Outros')?.valorAtual, 189.9);

  // Status filter & observacao text search
  const onlyAnalise = filterLancamentos(entries, { competencia: '2026-12', status: 'em_analise' });
  assert.equal(onlyAnalise.length, 1);
  assert.equal(onlyAnalise[0].id, 'desp_em_analise');

  const onlyEstornado = filterLancamentos(entries, { competencia: '2026-12', status: 'estornado' });
  assert.equal(onlyEstornado.length, 1);
  assert.equal(onlyEstornado[0].id, 'desp_estornado');

  const byProtocol = filterLancamentos(entries, { competencia: 'todos', search: 'Protocolo #1234' });
  assert.equal(byProtocol.length, 1);
  assert.equal(byProtocol[0].id, 'desp_em_analise');
});

test('parseOfxStatement handles SGML 1.x and XML 2.x OFX statements with BRL amounts and installments', () => {
  const ofxSgml = `
OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261210120000[-3:BRT]
<TRNAMT>-125,50
<MEMO>CENTAURO LOJA 48 PARC 02/03
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261205090000[-3:BRT]
<TRNAMT>6800.00
<NAME>EMPRESA TECH
<MEMO>CREDITO SALARIO
</STMTTRN>
</BANKTRANLIST>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

  const sgmlLines = parseOfxStatement(ofxSgml, 2026);
  assert.equal(sgmlLines.length, 2);
  assert.equal(sgmlLines[0].data, '2026-12-10');
  assert.equal(sgmlLines[0].tipo, 'despesa');
  assert.equal(sgmlLines[0].valor, 125.5);
  assert.equal(sgmlLines[0].parcela, '2/3');
  assert.equal(sgmlLines[1].data, '2026-12-05');
  assert.equal(sgmlLines[1].tipo, 'receita');
  assert.equal(sgmlLines[1].valor, 6800);
  assert.equal(sgmlLines[1].descricaoExtrato, 'EMPRESA TECH - CREDITO SALARIO');

  // XML OFX 2.x auto-detected by parseBankStatementText as well
  const ofxXml = `<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261212</DTPOSTED><TRNAMT>-39.90</TRNAMT><MEMO>SPOTIFY &amp; MUSIC</MEMO></STMTTRN></BANKTRANLIST></OFX>`;
  const xmlLines = parseBankStatementText(ofxXml, 2026);
  assert.equal(xmlLines.length, 1);
  assert.equal(xmlLines[0].descricaoExtrato, 'SPOTIFY & MUSIC');
  assert.equal(xmlLines[0].valor, 39.9);
  assert.equal(xmlLines[0].tipo, 'despesa');
});

test('detectStatementFileKind and extractInstallmentTag classify all supported formats accurately', () => {
  assert.equal(detectStatementFileKind({ name: 'extrato.csv' }).kind, 'csv');
  assert.equal(detectStatementFileKind({ name: 'banco_itau.OFX' }).kind, 'ofx');
  assert.equal(detectStatementFileKind({ name: 'fatura_dez.pdf' }).kind, 'pdf');
  assert.equal(detectStatementFileKind({ name: 'print_nubank.png' }).kind, 'image');
  assert.equal(detectStatementFileKind({ name: 'print.JPEG' }).mimeType, 'image/jpeg');
  assert.equal(detectStatementFileKind({ name: 'fatura.webp' }).mimeType, 'image/webp');
  assert.equal(detectStatementFileKind({ name: 'planilha.xlsx' }).kind, 'unsupported');

  assert.equal(extractInstallmentTag('CENTAURO PARC 02/03'), '2/3');
  assert.equal(extractInstallmentTag('AMAZON BR 3/10'), '3/10');
  assert.equal(extractInstallmentTag('12/12 MERCADO'), undefined);
});

test('getReconciliationInvoiceCompetencia maps next-month, same-month, and fallback card rules accurately', () => {
  // diaVencimento < diaFechamento -> next month (e.g., closes 29, due 5 -> Dec 2026 maps to Jan 2027)
  assert.deepEqual(
    getReconciliationInvoiceCompetencia('2026-12', { diaFechamento: 29, diaVencimento: 5 }),
    { competenciaFatura: '2027-01', shiftsToNextMonth: true }
  );

  // diaVencimento >= diaFechamento -> same month (e.g., closes 5, due 12 -> Dec 2026 stays Dec 2026)
  assert.deepEqual(
    getReconciliationInvoiceCompetencia('2026-12', { diaFechamento: 5, diaVencimento: 12 }),
    { competenciaFatura: '2026-12', shiftsToNextMonth: false }
  );
  assert.deepEqual(
    getReconciliationInvoiceCompetencia('2026-12', { diaFechamento: 15, diaVencimento: 15 }),
    { competenciaFatura: '2026-12', shiftsToNextMonth: false }
  );

  // Fallback when diaVencimento is missing: diaFechamento >= 20 -> next month, < 20 -> same month
  assert.deepEqual(
    getReconciliationInvoiceCompetencia('2026-12', { diaFechamento: 20 }),
    { competenciaFatura: '2027-01', shiftsToNextMonth: true }
  );
  assert.deepEqual(
    getReconciliationInvoiceCompetencia('2026-12', { diaFechamento: 19 }),
    { competenciaFatura: '2026-12', shiftsToNextMonth: false }
  );

  assert.equal(formatCompetenciaSlash('2027-01'), 'Janeiro/2027');
  assert.equal(formatCompetenciaSlash('2026-12'), 'Dezembro/2026');
});

test('filterPendingForReconciliation and computePendingReconciliationSummary close reference month across Conta + shifted/same-month card invoices', () => {
  const cards = [
    { id: 'c_c6', nome: 'C6 Black', diaFechamento: 25, diaVencimento: 5, padrao: true }, // shifts 2026-12 -> 2027-01
    { id: 'c_xp', nome: 'XP', diaFechamento: 15, diaVencimento: 22, padrao: false }, // stays 2026-12 -> 2026-12
  ];

  const items = [
    // Account income (Pix) in 2026-12
    {
      id: 'acc_rec',
      tipo: 'receita' as const,
      dataCompra: '2026-12-09',
      competencia: '2026-12',
      estabelecimento: 'Cliente Pix',
      detalhe: 'Freela',
      categoria: 'Pix Recebido',
      subcategoria: 'Freelance',
      formaPagamento: 'Pix' as const,
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 650,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-09T10:00:00.000Z',
    },
    // Account expense (Débito) in 2026-12
    {
      id: 'acc_deb',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-10',
      competencia: '2026-12',
      estabelecimento: 'Padaria Central',
      detalhe: 'Café',
      categoria: 'Alimentação',
      subcategoria: 'Padaria',
      formaPagamento: 'Débito' as const,
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 32,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-10T08:00:00.000Z',
    },
    // C6 Black purchase bought in Nov/2026 due in Dec/2026 (belongs to Nov closing, NOT Dec closing!)
    {
      id: 'cc_c6_due_dec',
      tipo: 'despesa' as const,
      dataCompra: '2026-11-18',
      competencia: '2026-12',
      estabelecimento: 'Loja Novembro',
      detalhe: 'Compra antiga',
      categoria: 'Compras',
      subcategoria: 'Marketplace',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_c6',
      cartaoNome: 'C6 Black',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 150,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-11-18T14:00:00.000Z',
    },
    // C6 Black purchase bought in Dec/2026 due in Jan/2027 (MUST appear in Dec closing under C6 Black Fatura Jan/27!)
    {
      id: 'cc_c6_dec_due_jan',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-12',
      competencia: '2027-01',
      estabelecimento: 'Mercado Livre',
      detalhe: 'Teclado',
      categoria: 'Compras',
      subcategoria: 'Eletrônicos',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_c6',
      cartaoNome: 'C6 Black',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 240,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-12T18:00:00.000Z',
    },
    // Legacy credit installment bought in Oct/2026 (3/6) due in Jan/2027 -> falls back to default card (C6 Black)
    {
      id: 'cc_legacy_inst_jan',
      tipo: 'despesa' as const,
      dataCompra: '2026-10-18',
      competencia: '2027-01',
      estabelecimento: 'Centauro',
      detalhe: 'Tênis 3/6',
      categoria: 'Compras',
      subcategoria: 'Vestuário & Calçados',
      formaPagamento: 'Crédito' as const,
      parcelaAtual: 3,
      totalParcelas: 6,
      valor: 99.99,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-10-18T09:00:00.000Z',
    },
    // XP purchase due in Dec/2026 (same-month card -> MUST appear in Dec closing!)
    {
      id: 'cc_xp_1',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-04',
      competencia: '2026-12',
      estabelecimento: 'Restaurante XP',
      detalhe: 'Almoço',
      categoria: 'Alimentação',
      subcategoria: 'Restaurantes',
      formaPagamento: 'Crédito' as const,
      cartaoNome: 'xp',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 89.9,
      recorrente: false,
      conciliado: 'pendente' as const,
      criadoEm: '2026-12-04T12:30:00.000Z',
    },
    // Already reconciled item in Jan/2027 (must NOT count as pending)
    {
      id: 'cc_c6_done_jan',
      tipo: 'despesa' as const,
      dataCompra: '2026-12-03',
      competencia: '2027-01',
      estabelecimento: 'Netflix',
      detalhe: 'Plano',
      categoria: 'Streaming',
      subcategoria: 'Vídeo',
      formaPagamento: 'Crédito' as const,
      cartaoId: 'c_c6',
      cartaoNome: 'C6 Black',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 55.9,
      recorrente: true,
      conciliado: 'conciliado' as const,
      criadoEm: '2026-12-03T09:00:00.000Z',
    },
  ];

  const summary = computePendingReconciliationSummary(items, '2026-12', cards);
  assert.equal(summary.totalPending, 5);
  assert.equal(summary.contaCount, 2);
  assert.deepEqual(
    summary.cards.map((c) => ({
      nome: c.card.nome,
      count: c.count,
      comp: c.competenciaFatura,
      shifts: c.shiftsToNextMonth,
    })),
    [
      { nome: 'C6 Black', count: 2, comp: '2027-01', shifts: true },
      { nome: 'XP', count: 1, comp: '2026-12', shifts: false },
    ]
  );

  // Conta filter returns ONLY 2026-12 non-credit items
  const contaPending = filterPendingForReconciliation(items, '2026-12', {
    docType: 'conta',
    creditCards: cards,
  });
  assert.deepEqual(
    contaPending.map((i) => i.id),
    ['acc_rec', 'acc_deb']
  );

  // C6 Black filter in 2026-12 automatically pulls 2027-01 invoice items (Dec purchase + Oct installment)
  const c6Pending = filterPendingForReconciliation(items, '2026-12', {
    docType: 'cartao',
    cardId: 'c_c6',
    creditCards: cards,
  });
  assert.deepEqual(
    c6Pending.map((i) => i.id),
    ['cc_c6_dec_due_jan', 'cc_legacy_inst_jan']
  );

  // XP filter in 2026-12 pulls 2026-12 invoice items
  const xpPending = filterPendingForReconciliation(items, '2026-12', {
    docType: 'cartao',
    cardId: 'c_xp',
    creditCards: cards,
  });
  assert.deepEqual(
    xpPending.map((i) => i.id),
    ['cc_xp_1']
  );

  // Cross-month invoice matching: Jan/2027 invoice with Dec/2026 purchase (even >7d drift) & Oct/2026 installment + R$0.01 rounding
  const invoiceLines = [
    {
      id: 'inv_1',
      tipo: 'despesa' as const,
      data: '2026-12-22', // 10 days after 2026-12-12, still in 2026-12 (prevTargetComp of 2027-01)
      descricaoExtrato: 'MERCADO LIVRE *TECLADO',
      valor: 240.0,
      rawLine: '22/12/2026;MERCADO LIVRE *TECLADO;-240,00',
    },
    {
      id: 'inv_2',
      tipo: 'despesa' as const,
      data: '2026-10-18', // installment bought 3 months earlier
      descricaoExtrato: 'CENTAURO PARC 03/06',
      valor: 100.0, // +0.01 rounding diff vs 99.99
      parcela: '3/6',
      rawLine: '18/10/2026;CENTAURO PARC 03/06;-100,00',
    },
  ];
  const promoted = reconcileWithCentsTolerance(
    {
      matched: [],
      onlyInStatement: invoiceLines.map((line) => ({
        statementLineId: line.id,
        tipo: line.tipo,
        dataCompra: line.data,
        competencia: '2027-01',
        descricaoExtrato: line.descricaoExtrato,
        estabelecimento: line.descricaoExtrato,
        detalhe: '',
        categoria: 'Compras',
        subcategoria: 'Diversos',
        formaPagamento: 'Crédito' as const,
        valor: line.valor,
        recorrente: false,
      })),
    },
    c6Pending,
    invoiceLines,
    '2027-01'
  );
  assert.equal(promoted.matched.length, 2);
  assert.equal(promoted.onlyInStatement.length, 0);
  assert.equal(
    promoted.matched.find((m) => m.lancamentoId === 'cc_legacy_inst_jan')?.ajusteCentavos,
    true
  );

  // Demo seed summary sanity check for 2026-12 reference month:
  // Nubank (closes 25, due 2) maps to Fatura Jan/27 (2 pending: Centauro 2/3 & Mercado Livre 3/6)
  // Itaú (closes 5, due 12) stays in Dez/26 (1 pending: Sabor Paulista)
  const demoCards = buildDemoSeedCreditCards();
  const demoItems = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const demoSummary = computePendingReconciliationSummary(demoItems, '2026-12', demoCards);
  assert.equal(demoSummary.contaCount, 4);
  assert.deepEqual(
    demoSummary.cards.map((c) => ({
      nome: c.card.nome,
      count: c.count,
      comp: c.competenciaFatura,
      shifts: c.shiftsToNextMonth,
    })),
    [
      { nome: 'Nubank', count: 2, comp: '2027-01', shifts: true },
      { nome: 'Itaú', count: 1, comp: '2026-12', shifts: false },
    ]
  );

  // Bank dispute message formatting
  const disputeMsg = buildBankDisputeMessage({
    dataCompra: '2026-12-10',
    valor: 189.9,
    descricaoExtrato: 'COBRANCA DESCONHECIDA *XYZ',
    estabelecimento: 'COBRANCA DESCONHECIDA *XYZ',
    formaPagamento: 'Crédito',
    cartaoNome: 'C6 Black',
    observacao: 'Protocolo #1234',
  });
  assert.ok(disputeMsg.includes('COBRANCA DESCONHECIDA *XYZ'));
  assert.ok(disputeMsg.includes('10/12/2026'));
  assert.ok(disputeMsg.includes('cartão C6 Black'));
  assert.ok(disputeMsg.includes('Protocolo #1234'));
});

test('detectCardPaymentSuggestion recognizes card-payment terms and registered card names accurately', () => {
  const cards = normalizeCreditCards([
    { id: 'c_nubank', nome: 'Nubank', diaFechamento: 25, diaVencimento: 2, padrao: true },
    { id: 'c_c6', nome: 'C6 Black', diaFechamento: 29, diaVencimento: 5, padrao: false },
    { id: 'c_xp', nome: 'XP', diaFechamento: 28, diaVencimento: 5, padrao: false },
    { id: 'c_itau', nome: 'Itaú', diaFechamento: 5, diaVencimento: 12, padrao: false },
  ]);

  const nubankHit = detectCardPaymentSuggestion('PAGAMENTO FATURA NUBANK', cards);
  assert.equal(nubankHit.isSuggested, true);
  assert.equal(nubankHit.suggestedCardId, 'c_nubank');

  const c6Hit = detectCardPaymentSuggestion('PGTO CARTAO C6 BANK', cards);
  assert.equal(c6Hit.isSuggested, true);
  assert.equal(c6Hit.suggestedCardId, 'c_c6');

  const xpHit = detectCardPaymentSuggestion('DEB AUT XP INVESTIMENTOS', cards);
  assert.equal(xpHit.isSuggested, true);
  assert.equal(xpHit.suggestedCardId, 'c_xp');

  const genericHit = detectCardPaymentSuggestion('PGTO CARTAO DE CREDITO', cards);
  assert.equal(genericHit.isSuggested, true);
  assert.equal(genericHit.suggestedCardId, 'c_nubank'); // falls back to default card

  // Should NOT false-match "experiencia" as "XP" or "ifood" as card payment
  const nonCard = detectCardPaymentSuggestion('EXPERIENCIA GASTRONOMICA LTDA', cards);
  assert.equal(nonCard.isSuggested, false);

  const supermercado = detectCardPaymentSuggestion('PIX ENVIADO SUPERMERCADO DIA', cards);
  assert.equal(supermercado.isSuggested, false);
});

test('suggestInvoiceCompetenciaFromDate maps statement payment date to its invoice month', () => {
  assert.equal(suggestInvoiceCompetenciaFromDate('2027-01-02', '2026-12'), '2027-01');
  assert.equal(suggestInvoiceCompetenciaFromDate('2026-12-12', '2026-11'), '2026-12');
  assert.equal(suggestInvoiceCompetenciaFromDate('', '2026-12'), '2026-12');
});

test('cumulative partial payments, undo, and invoice status computation work without duplicating expenses', () => {
  const cards = normalizeCreditCards([
    { id: 'c_c6', nome: 'C6 Black', diaFechamento: 29, diaVencimento: 5, padrao: true },
    { id: 'c_xp', nome: 'XP', diaFechamento: 10, diaVencimento: 15, padrao: false },
  ]);

  const lancamentos: Lancamento[] = [
    {
      id: 'l_1',
      tipo: 'despesa',
      dataCompra: '2026-12-10',
      competencia: '2027-01',
      estabelecimento: 'Mercado',
      detalhe: '',
      categoria: 'Alimentação',
      subcategoria: 'Supermercado',
      formaPagamento: 'Crédito',
      cartaoId: 'c_c6',
      cartaoNome: 'C6 Black',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 1500,
      recorrente: false,
      conciliado: 'conciliado',
      criadoEm: '2026-12-10T10:00:00Z',
    },
    {
      id: 'l_2',
      tipo: 'despesa',
      dataCompra: '2026-12-18',
      competencia: '2027-01',
      estabelecimento: 'Eletrônicos',
      detalhe: '',
      categoria: 'Compras',
      subcategoria: 'Eletrônicos',
      formaPagamento: 'Crédito',
      cartaoId: 'c_c6',
      cartaoNome: 'C6 Black',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 1000,
      recorrente: false,
      conciliado: 'pendente',
      criadoEm: '2026-12-18T10:00:00Z',
    },
    {
      id: 'l_estornado',
      tipo: 'despesa',
      dataCompra: '2026-12-19',
      competencia: '2027-01',
      estabelecimento: 'Compra Estornada',
      detalhe: '',
      categoria: 'Outros',
      subcategoria: 'Diversos',
      formaPagamento: 'Crédito',
      cartaoId: 'c_c6',
      cartaoNome: 'C6 Black',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 500,
      recorrente: false,
      conciliado: 'estornado',
      criadoEm: '2026-12-19T10:00:00Z',
    },
  ];

  // 1) Initial: Em aberto (R$ 2.500,00 total, ignoring estornado)
  const openSummary = computeCardInvoiceSummary({
    lancamentos,
    card: cards[0],
    allCards: cards,
    competencia: '2027-01',
    invoicePayments: [],
  });
  assert.equal(openSummary.totalFatura, 2500);
  assert.equal(openSummary.valorPago, 0);
  assert.equal(openSummary.restante, 2500);
  assert.equal(openSummary.status, 'em_aberto');

  // 2) First partial payment: R$ 1.500,00 -> Parcial, Restam R$ 1.000,00
  const firstPayment = mergeInvoicePaymentRecord(null, {
    card: cards[0],
    competencia: '2027-01',
    valor: 1500,
    dataPagamento: '2026-12-28',
    descricaoExtrato: 'PGTO PARCIAL FATURA C6',
    paymentId: 'p1',
  });
  assert.equal(firstPayment.id, 'c_c6_2027-01');
  assert.equal(firstPayment.valorPago, 1500);
  assert.equal(firstPayment.pagamentos.length, 1);

  const partialSummary = computeCardInvoiceSummary({
    lancamentos,
    card: cards[0],
    allCards: cards,
    competencia: '2027-01',
    invoicePayments: [firstPayment],
  });
  assert.equal(partialSummary.status, 'parcial');
  assert.equal(partialSummary.valorPago, 1500);
  assert.equal(partialSummary.restante, 1000);

  // 3) Second payment: R$ 999,96 (within R$ 0.05 tolerance -> Paga!)
  const secondPayment = mergeInvoicePaymentRecord(firstPayment, {
    card: cards[0],
    competencia: '2027-01',
    valor: 999.96,
    dataPagamento: '2027-01-05',
    descricaoExtrato: 'PAGAMENTO FATURA C6 BLACK',
    paymentId: 'p2',
  });
  assert.equal(secondPayment.valorPago, 2499.96);
  assert.equal(secondPayment.pagamentos.length, 2);

  const monthSummaries = computeMonthInvoicesSummary(lancamentos, cards, '2027-01', [
    secondPayment,
  ]);
  assert.equal(monthSummaries[0].status, 'paga');
  assert.equal(monthSummaries[0].restante, 0);
  assert.equal(monthSummaries[1].status, 'em_aberto');

  // 4) Remove one partial entry and confirm reversion to parcial, then remove remaining -> null
  const afterUndoP2 = removeInvoicePaymentEntry(secondPayment, 'p2');
  assert.ok(afterUndoP2);
  assert.equal(afterUndoP2.valorPago, 1500);
  assert.equal(afterUndoP2.pagamentos.length, 1);

  const afterUndoAll = removeInvoicePaymentEntry(afterUndoP2, 'p1');
  assert.equal(afterUndoAll, null);
});

test('December credit card purchases never leak into November and stale records self-heal dynamically', () => {
  const cards = buildDemoSeedCreditCards(); // Nubank: fecha 25, vence 2; Itaú: fecha 5, vence 12

  // 1) Demo seed: zero December 2026 purchases appear when viewing November 2026 in Consumo or Caixa
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const novConsumo = filterLancamentos(seed, {
    competencia: '2026-11',
    viewMode: 'consumo',
    creditCards: cards,
  });
  const novCaixa = filterLancamentos(seed, {
    competencia: '2026-11',
    viewMode: 'caixa',
    creditCards: cards,
  });
  assert.equal(novConsumo.filter((i) => i.dataCompra.startsWith('2026-12')).length, 0);
  assert.equal(novCaixa.filter((i) => i.dataCompra.startsWith('2026-12')).length, 0);

  // 2) Nubank Dec 02-09 purchases -> due Jan/27 (2027-01), Consumo closing Dez/26 (2026-12)
  const decNubankStale: Lancamento = {
    id: 'stale_dec_nubank',
    tipo: 'despesa',
    dataCompra: '2026-12-05',
    competencia: '2026-12', // stale competence saved by old seed/code
    estabelecimento: 'Spotify',
    detalhe: '',
    categoria: 'Streaming',
    subcategoria: 'Música',
    formaPagamento: 'Crédito',
    cartaoId: 'card_demo_nubank',
    cartaoNome: 'Nubank',
    parcelaAtual: 1,
    totalParcelas: 1,
    valor: 27.9,
    recorrente: true,
    conciliado: 'pendente',
    criadoEm: '2026-12-05T10:00:00Z',
  };
  assert.equal(getEffectiveCreditCardInvoiceCompetencia(decNubankStale, cards), '2027-01');
  assert.equal(getLancamentoPeriodMonth(decNubankStale, 'consumo', cards), '2026-12');
  assert.equal(getLancamentoPeriodMonth(decNubankStale, 'caixa', cards), '2027-01');

  // 3) Itaú Dec 09 (>= closing day 5) -> due Jan/27 (2027-01), Consumo closing Jan/27 (2027-01)
  const decItauAfterClose: Lancamento = {
    ...decNubankStale,
    id: 'itau_dec_09',
    dataCompra: '2026-12-09',
    competencia: '2026-12',
    cartaoId: 'card_demo_itau',
    cartaoNome: 'Itaú',
  };
  assert.equal(getEffectiveCreditCardInvoiceCompetencia(decItauAfterClose, cards), '2027-01');
  assert.equal(getLancamentoPeriodMonth(decItauAfterClose, 'consumo', cards), '2027-01');

  // 4) Safety lock: single credit purchase (1x) can NEVER display earlier than its purchase month
  const corruptedSingle: Lancamento = {
    id: 'corrupted_1x',
    tipo: 'despesa',
    dataCompra: '2026-12-05',
    competencia: '2026-11',
    estabelecimento: 'Loja Teste',
    detalhe: '',
    categoria: 'Compras',
    subcategoria: 'Diversos',
    formaPagamento: 'Crédito',
    parcelaAtual: 1,
    totalParcelas: 1,
    valor: 50,
    recorrente: false,
    conciliado: 'pendente',
    criadoEm: '2026-12-05T10:00:00Z',
  };
  assert.equal(getLancamentoPeriodMonth(corruptedSingle, 'consumo', []), '2026-12');
});

test('recalculatePendingCreditLancamentosForCards updates pending entries on card rule edits and preserves non-pending ones', () => {
  const prevCards = normalizeCreditCards([
    { id: 'c_itau', nome: 'Itaú', diaFechamento: 5, diaVencimento: 12, padrao: true },
  ]);
  const nextCards = normalizeCreditCards([
    { id: 'c_itau', nome: 'Itaú Personnalité', diaFechamento: 15, diaVencimento: 22, padrao: true },
  ]);

  const items: Lancamento[] = [
    {
      id: 'p_pending_1x',
      tipo: 'despesa',
      dataCompra: '2026-12-10',
      competencia: '2027-01', // was >= day 5; now < day 15 -> 2026-12
      estabelecimento: 'Restaurante',
      detalhe: '',
      categoria: 'Alimentação',
      subcategoria: 'Restaurantes',
      formaPagamento: 'Crédito',
      cartaoId: 'c_itau',
      cartaoNome: 'Itaú',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 80,
      recorrente: false,
      conciliado: 'pendente',
      criadoEm: '2026-12-10T12:00:00Z',
    },
    {
      id: 'p_pending_inst2',
      tipo: 'despesa',
      dataCompra: '2026-12-10',
      competencia: '2027-02', // was 2027-01 + 1; now 2026-12 + 1 -> 2027-01
      estabelecimento: 'Loja',
      detalhe: '',
      categoria: 'Compras',
      subcategoria: 'Diversos',
      formaPagamento: 'Crédito',
      cartaoId: 'c_itau',
      cartaoNome: 'Itaú',
      parcelaAtual: 2,
      parcelaInicial: 1,
      totalParcelas: 2,
      valor: 150,
      recorrente: false,
      conciliado: 'pendente',
      criadoEm: '2026-12-10T12:00:00Z',
    },
    {
      id: 'p_conciliado',
      tipo: 'despesa',
      dataCompra: '2026-12-10',
      competencia: '2027-01',
      estabelecimento: 'Já Conciliado',
      detalhe: '',
      categoria: 'Outros',
      subcategoria: 'Diversos',
      formaPagamento: 'Crédito',
      cartaoId: 'c_itau',
      cartaoNome: 'Itaú',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 50,
      recorrente: false,
      conciliado: 'conciliado',
      criadoEm: '2026-12-10T12:00:00Z',
    },
  ];

  const updates = recalculatePendingCreditLancamentosForCards(items, prevCards, nextCards);
  assert.deepEqual(updates, [
    { id: 'p_pending_1x', competencia: '2026-12', cartaoNome: 'Itaú Personnalité' },
    { id: 'p_pending_inst2', competencia: '2027-01', cartaoNome: 'Itaú Personnalité' },
  ]);
});

test('bank accounts normalization, validation, resolution, and legacy fallback work cleanly', () => {
  const seedAccounts = buildDemoSeedBankAccounts();
  assert.equal(seedAccounts.length, 3);
  assert.equal(seedAccounts.filter((a) => a.padrao).length, 1);

  const normalized = normalizeBankAccounts(seedAccounts, 'acc_demo_c6');
  assert.equal(normalized.filter((a) => a.padrao).length, 1);
  assert.equal(normalized.find((a) => a.padrao)?.id, 'acc_demo_c6');

  assert.equal(validateBankAccount({ nome: '' }, normalized).length, 1);
  assert.equal(validateBankAccount({ nome: 'c6 bank' }, normalized).length, 1);
  assert.equal(validateBankAccount({ nome: 'C6 Bank' }, normalized, 'acc_demo_c6').length, 0);

  assert.equal(
    resolveBankAccount(normalized, { rawText: 'pix do itau 50' })?.id,
    'acc_demo_itau'
  );
  assert.equal(
    resolveBankAccount(normalized, { accountNome: 'Nubank' })?.id,
    'acc_demo_nubank'
  );
  assert.equal(resolveBankAccount(normalized, { rawText: 'mercado 80 pix' })?.id, 'acc_demo_c6');

  // Legacy sight entry without accountId/accountNome resolves to default account
  const legacyPix: Lancamento = {
    id: 'leg_pix',
    tipo: 'despesa',
    dataCompra: '2026-12-10',
    competencia: '2026-12',
    estabelecimento: 'Padaria',
    detalhe: '',
    categoria: 'Alimentação',
    subcategoria: 'Padaria',
    formaPagamento: 'Pix',
    parcelaAtual: 1,
    totalParcelas: 1,
    valor: 25,
    recorrente: false,
    conciliado: 'pendente',
    criadoEm: '2026-12-10T10:00:00Z',
  };
  assert.equal(getEffectiveBankAccountForLancamento(legacyPix, normalized)?.id, 'acc_demo_c6');

  // Credit card entry has no bank account
  const creditItem: Lancamento = {
    ...legacyPix,
    id: 'cc_item',
    formaPagamento: 'Crédito',
    cartaoId: 'card_demo_nubank',
    cartaoNome: 'Nubank',
  };
  assert.equal(getEffectiveBankAccountForLancamento(creditItem, normalized), null);
});

test('applyCardBillingToDraft disambiguates card vs bank account when same bank exists in both', () => {
  const cards = normalizeCreditCards([
    { id: 'card_c6', nome: 'C6 Black', diaFechamento: 25, diaVencimento: 5, padrao: true },
    { id: 'card_itau', nome: 'Itaú', diaFechamento: 5, diaVencimento: 12, padrao: false },
  ]);
  const accounts: BankAccountConfig[] = normalizeBankAccounts([
    { id: 'acc_itau', nome: 'Itaú', cor: '#EA580C', padrao: true },
    { id: 'acc_c6', nome: 'C6 Bank', cor: '#334155', padrao: false },
  ]);

  // "pix do C6" -> must link C6 Bank account and clear card fields
  const pixC6 = applyCardBillingToDraft(
    {
      tipo: 'despesa',
      dataCompra: '2026-12-12',
      competencia: '2026-12',
      estabelecimento: 'Padaria',
      detalhe: 'Café',
      categoria: 'Alimentação',
      subcategoria: 'Padaria',
      formaPagamento: 'Pix',
      cartaoId: 'card_c6',
      cartaoNome: 'C6 Black',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 45,
      recorrente: false,
      conciliado: 'pendente',
    },
    cards,
    '45 padaria no pix do C6',
    accounts
  );
  assert.equal(pixC6.formaPagamento, 'Pix');
  assert.equal(pixC6.accountId, 'acc_c6');
  assert.equal(pixC6.accountNome, 'C6 Bank');
  assert.equal(pixC6.cartaoId, undefined);
  assert.equal(pixC6.cartaoNome, undefined);

  // "crédito C6" -> must link C6 Black card and clear account fields
  const creditC6 = applyCardBillingToDraft(
    {
      tipo: 'despesa',
      dataCompra: '2026-12-12',
      competencia: '2026-12',
      estabelecimento: 'Restaurante',
      detalhe: 'Almoço',
      categoria: 'Alimentação',
      subcategoria: 'Restaurantes',
      formaPagamento: 'Crédito',
      accountId: 'acc_c6',
      accountNome: 'C6 Bank',
      parcelaAtual: 1,
      totalParcelas: 2,
      valor: 200,
      valorEhTotal: true,
      recorrente: false,
      conciliado: 'pendente',
    },
    cards,
    '200 restaurante no crédito C6 em 2x',
    accounts
  );
  assert.equal(creditC6.formaPagamento, 'Crédito');
  assert.equal(creditC6.cartaoId, 'card_c6');
  assert.equal(creditC6.cartaoNome, 'C6 Black');
  assert.equal(creditC6.accountId, undefined);
  assert.equal(creditC6.accountNome, undefined);

  const expandedCredit = expandInstallments(creditC6);
  assert.equal(expandedCredit.length, 2);
  assert.equal(expandedCredit[0].accountId, undefined);
  assert.equal(expandedCredit[0].cartaoId, 'card_c6');

  const expandedPix = expandInstallments(pixC6);
  assert.equal(expandedPix[0].accountId, 'acc_c6');
  assert.equal(expandedPix[0].accountNome, 'C6 Bank');
});

test('reconciliation scopes per bank account, detects cross-account moves, detects internal transfers, and filters origins', () => {
  const accounts = normalizeBankAccounts([
    { id: 'acc_itau', nome: 'Itaú', cor: '#EA580C', padrao: true },
    { id: 'acc_c6', nome: 'C6 Bank', cor: '#334155', padrao: false },
  ]);
  const cards = normalizeCreditCards([
    { id: 'card_nubank', nome: 'Nubank', diaFechamento: 25, diaVencimento: 2, padrao: true },
  ]);

  const items: Lancamento[] = [
    {
      id: 'l_itau_pix',
      tipo: 'despesa',
      dataCompra: '2026-12-10',
      competencia: '2026-12',
      estabelecimento: 'Padaria Real',
      detalhe: '',
      categoria: 'Alimentação',
      subcategoria: 'Padaria',
      formaPagamento: 'Pix',
      accountId: 'acc_itau',
      accountNome: 'Itaú',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 30,
      recorrente: false,
      conciliado: 'pendente',
      criadoEm: '2026-12-10T08:00:00Z',
    },
    {
      id: 'l_c6_cinemark',
      tipo: 'despesa',
      dataCompra: '2026-12-11',
      competencia: '2026-12',
      estabelecimento: 'Cinemark',
      detalhe: 'Ingressos',
      categoria: 'Lazer',
      subcategoria: 'Cinema',
      formaPagamento: 'Débito',
      accountId: 'acc_c6',
      accountNome: 'C6 Bank',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 64.9,
      recorrente: false,
      conciliado: 'pendente',
      criadoEm: '2026-12-11T19:00:00Z',
    },
    {
      id: 'l_legacy_no_account',
      tipo: 'receita',
      dataCompra: '2026-12-05',
      competencia: '2026-12',
      estabelecimento: 'Salário',
      detalhe: '',
      categoria: 'Salário',
      subcategoria: 'Salário Mensal',
      formaPagamento: 'Transferência',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 5000,
      recorrente: true,
      conciliado: 'pendente',
      criadoEm: '2026-12-05T08:00:00Z',
    },
    {
      id: 'l_card_nubank',
      tipo: 'despesa',
      dataCompra: '2026-12-08',
      competencia: '2027-01',
      estabelecimento: 'Netflix',
      detalhe: '',
      categoria: 'Streaming',
      subcategoria: 'Vídeo',
      formaPagamento: 'Crédito',
      cartaoId: 'card_nubank',
      cartaoNome: 'Nubank',
      parcelaAtual: 1,
      totalParcelas: 1,
      valor: 55.9,
      recorrente: true,
      conciliado: 'pendente',
      criadoEm: '2026-12-08T10:00:00Z',
    },
  ];

  // Per-account reconciliation summary
  const summary = computePendingReconciliationSummary(items, '2026-12', cards, accounts);
  assert.equal(summary.contaCount, 3);
  assert.deepEqual(
    summary.accounts.map((a) => ({ id: a.account.id, count: a.count })),
    [
      { id: 'acc_itau', count: 2 }, // l_itau_pix + l_legacy_no_account
      { id: 'acc_c6', count: 1 }, // l_c6_cinemark
    ]
  );

  const itauPending = filterPendingForReconciliation(items, '2026-12', {
    docType: 'conta',
    creditCards: cards,
    accountId: 'acc_itau',
    bankAccounts: accounts,
  });
  assert.deepEqual(
    itauPending.map((i) => i.id),
    ['l_itau_pix', 'l_legacy_no_account']
  );

  // Cross-account detection when Cinemark appears in Itaú statement (including +R$0.01 rounding)
  const crossMatches = findCrossAccountMatchesForOnlyInStatement(
    [
      {
        statementLineId: 'stmt_cinemark',
        tipo: 'despesa',
        dataCompra: '2026-12-11',
        competencia: '2026-12',
        descricaoExtrato: 'COMPRA CARTAO DEB CINEMARK SP',
        estabelecimento: 'Cinemark',
        detalhe: '',
        categoria: 'Lazer',
        subcategoria: 'Cinema',
        formaPagamento: 'Débito',
        valor: 64.91,
        recorrente: false,
      },
    ],
    items,
    accounts[0], // Itaú selected
    accounts
  );
  assert.ok(crossMatches.stmt_cinemark);
  assert.equal(crossMatches.stmt_cinemark.lancamento.id, 'l_c6_cinemark');
  assert.equal(crossMatches.stmt_cinemark.previousAccount?.id, 'acc_c6');
  assert.equal(crossMatches.stmt_cinemark.ajusteCentavos, true);

  // Internal transfer detection
  const sameOwnerHit = detectInternalTransferSuggestion(
    'PIX ENVIADO MESMA TITULARIDADE C6',
    accounts,
    'acc_itau',
    'Conta Demonstração'
  );
  assert.equal(sameOwnerHit.isSuggested, true);
  assert.equal(sameOwnerHit.suggestedCounterpartAccountId, 'acc_c6');

  const cdbHit = detectInternalTransferSuggestion('APLICACAO CDB DI', accounts, 'acc_itau');
  assert.equal(cdbHit.isSuggested, true);

  const ownNameHit = detectInternalTransferSuggestion(
    'PIX ENVIADO JOAO SILVA',
    accounts,
    'acc_itau',
    'João Silva'
  );
  assert.equal(ownNameHit.isSuggested, true);

  const cardInvoiceShouldYield = detectInternalTransferSuggestion(
    'PAGAMENTO FATURA NUBANK',
    accounts,
    'acc_itau'
  );
  assert.equal(cardInvoiceShouldYield.isSuggested, false);

  // Origin filter checks (All, Conta specific, Cartão specific)
  assert.equal(filterLancamentosByOrigin(items, 'todas', cards, accounts).length, 4);
  assert.deepEqual(
    filterLancamentosByOrigin(items, 'account:acc_itau', cards, accounts).map((i) => i.id),
    ['l_itau_pix', 'l_legacy_no_account']
  );
  assert.deepEqual(
    filterLancamentosByOrigin(items, 'card:card_nubank', cards, accounts).map((i) => i.id),
    ['l_card_nubank']
  );
  assert.deepEqual(
    filterLancamentos(items, {
      competencia: '2026-12',
      viewMode: 'consumo',
      creditCards: cards,
      bankAccounts: accounts,
      originFilter: 'account:acc_c6',
    }).map((i) => i.id),
    ['l_c6_cinemark']
  );
});









