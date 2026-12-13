import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsToCompetencia,
  computeDashboardMetrics,
  computeStatementBalance,
  expandInstallments,
  filterLancamentos,
  formatCompetenciaLabel,
  parseBankStatementText,
  parseBrazilianCurrency,
  validateExpenseDraft,
} from './finance';
import { buildDemoSeedLancamentos, buildSampleBankStatementCSV } from './seedData';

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
  assert.equal(summary.totalEntradas, 770); // 650 + 120
  assert.equal(summary.totalSaidas, 399.4); // 27.9 + 94.5 + 100 + 38.5 + 64.2 + 47.8 + 26.5
  assert.equal(summary.balanco, 370.6); // 770 - 399.4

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

  assert.equal(overall.totalReceitas, 7450); // 6800 + 650
  assert.equal(overall.totalDespesas, 1323.5);
  assert.equal(overall.balancoMes, 6126.5); // 7450 - 1323.5
  assert.ok(overall.receitasByCategory.some((c) => c.categoria === 'Salário'));
  // Expense categories should not contain income categories
  assert.equal(overall.byCategory.some((c) => c.categoria === 'Salário'), false);
  assert.equal(overall.upcomingInstallments[1].total, 340);

  const streaming = computeDashboardMetrics(seed, '2026-12', 'Streaming');
  assert.deepEqual(
    streaming.merchantRanking.map((m) => m.estabelecimento),
    ['Netflix', 'Spotify', 'Amazon Prime']
  );
});

test('filterLancamentos filters by tipo (receita vs despesa) and validates input', () => {
  const seed = buildDemoSeedLancamentos(new Date('2026-12-13T12:00:00Z'));
  const receitas = filterLancamentos(seed, { competencia: '2026-12', tipo: 'receita' });
  assert.equal(receitas.length, 2);

  const despesas = filterLancamentos(seed, { competencia: '2026-12', tipo: 'despesa' });
  assert.equal(despesas.length, 11);

  const errors = validateExpenseDraft({ tipo: 'receita', estabelecimento: '', valor: 0, dataCompra: 'invalid' });
  assert.ok(errors.length >= 3);
});
