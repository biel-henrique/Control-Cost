import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Plus,
  Repeat,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { Lancamento } from '../types/finance';
import {
  addMonthsToCompetencia,
  computeDashboardMetrics,
  formatBRL,
  formatCompetenciaLabel,
  formatSignedBRL,
  getCurrentCompetencia,
} from '../utils/finance';

interface DashboardViewProps {
  lancamentos: Lancamento[];
  competencia: string;
  onChangeCompetencia: (comp: string) => void;
  onNavigateQuickAdd: () => void;
  onNavigateReconcile: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  lancamentos,
  competencia,
  onChangeCompetencia,
  onNavigateQuickAdd,
  onNavigateReconcile,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [chartType, setChartType] = useState<'pizza' | 'barras'>('pizza');

  const metrics = useMemo(
    () => computeDashboardMetrics(lancamentos, competencia, selectedCategory),
    [lancamentos, competencia, selectedCategory]
  );

  const currentMonth = getCurrentCompetencia();
  const isCurrentMonth = competencia === currentMonth;

  const handleSelectCategory = (cat: string) => {
    setSelectedCategory((prev) => (prev === cat ? null : cat));
  };

  const maxMerchantTotal = metrics.merchantRanking[0]?.total || 1;
  const maxSubTotal = metrics.bySubcategory[0]?.total || 1;

  return (
    <div className="space-y-6">
      {/* Month filter & primary action toolbar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Visão Geral
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Resumo mensal, categorias e parcelas comprometidas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(null);
                onChangeCompetencia(addMonthsToCompetencia(competencia, -1));
              }}
              aria-label="Mês anterior"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span
              data-testid="active-competencia-label"
              className="min-w-[136px] px-2 text-center text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap"
            >
              {formatCompetenciaLabel(competencia)}
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(null);
                onChangeCompetencia(addMonthsToCompetencia(competencia, 1));
              }}
              aria-label="Próximo mês"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {!isCurrentMonth && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory(null);
                onChangeCompetencia(currentMonth);
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[40px] whitespace-nowrap shrink-0"
            >
              Mês atual
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip — Recebido, Custos, Balanço (Recebido - Custo) & Conciliação */}
      <section aria-label="Indicadores do mês" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Recebido no mês
            </p>
            <ArrowDownLeft className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="kpi-total-recebido"
            className="mt-2 font-mono text-xl sm:text-2xl font-semibold tracking-tight text-emerald-700 dark:text-emerald-400 tabular-nums"
          >
            {formatBRL(metrics.totalReceitas)}
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
            {metrics.quantidadeReceitas}{' '}
            {metrics.quantidadeReceitas === 1 ? 'entrada' : 'entradas'}
            {metrics.receitasByCategory[0]
              ? ` · ${metrics.receitasByCategory[0].categoria}`
              : ''}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Custos no mês
            </p>
            <ArrowUpRight className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="kpi-total-mes"
            className="mt-2 font-mono text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums"
          >
            {formatBRL(metrics.totalDespesas)}
          </p>
          <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            {metrics.variacaoPercentual !== null ? (
              <>
                {metrics.variacaoPercentual > 0 ? (
                  <TrendingUp className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                )}
                <span
                  className={
                    metrics.variacaoPercentual > 0
                      ? 'font-medium text-rose-700 dark:text-rose-400 tabular-nums'
                      : 'font-medium text-emerald-700 dark:text-emerald-400 tabular-nums'
                  }
                >
                  {metrics.variacaoPercentual > 0 ? '+' : ''}
                  {metrics.variacaoPercentual.toFixed(1)}%
                </span>
                <span className="hidden sm:inline">vs mês anterior</span>
                <span className="sm:hidden">vs ant.</span>
              </>
            ) : (
              <span>{metrics.quantidadeDespesas} custos</span>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Balanço (Recebido − Custo)
          </p>
          <p
            data-testid="kpi-balanco-mes"
            className={`mt-2 font-mono text-xl sm:text-2xl font-semibold tracking-tight tabular-nums ${
              metrics.balancoMes >= 0
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {formatSignedBRL(metrics.balancoMes)}
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.taxaEconomia !== null
              ? `${metrics.balancoMes >= 0 ? 'Saldo positivo' : 'Saldo negativo'} · ${metrics.taxaEconomia.toFixed(0)}%`
              : metrics.balancoMes >= 0
              ? 'Saldo positivo'
              : 'Saldo negativo'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Parcelas &amp; Conciliação
          </p>
          <p className="mt-2 font-mono text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
            {formatBRL(metrics.totalParceladoNoMes)}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {metrics.pendentesConciliacao} pendentes · {metrics.conciliadosCount} ok
            </span>
            {metrics.pendentesConciliacao > 0 && (
              <button
                type="button"
                onClick={onNavigateReconcile}
                className="font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
              >
                Conciliar
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Income Sources Inline Strip when Recebimentos exist */}
      {metrics.receitasByCategory.length > 0 && (
        <section
          aria-label="Resumo de recebimentos do mês"
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            <span className="font-display font-semibold text-slate-900 dark:text-white">
              Fontes de recebimento:
            </span>
            {metrics.receitasByCategory.map((rec, i) => (
              <span key={rec.categoria} className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                {i > 0 && (
                  <span className="text-slate-300 dark:text-slate-700 mr-1" aria-hidden="true">
                    ·
                  </span>
                )}
                <span>{rec.categoria}</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  +{formatBRL(rec.total)}
                </span>
              </span>
            ))}
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            Custos consomem{' '}
            <strong className="font-mono text-slate-800 dark:text-slate-200">
              {metrics.totalReceitas > 0
                ? `${Math.min(999, Math.round((metrics.totalDespesas / metrics.totalReceitas) * 100))}%`
                : '—'}
            </strong>{' '}
            do recebido
          </span>
        </section>
      )}

      {metrics.quantidadeLancamentos === 0 ? (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-12 text-center">
          <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Nenhum gasto registrado em {formatCompetenciaLabel(competencia)}
          </p>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Use o Chat com IA para lançar despesas rapidamente em linguagem natural ou navegue para outro mês.
          </p>
          <button
            type="button"
            onClick={onNavigateQuickAdd}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors min-h-[44px]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Registrar primeiro gasto</span>
          </button>
        </section>
      ) : (
        <>
          {/* Primary Interactive Analytics Split: Category Chart + Drill-down / Ranking */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Category Chart Card */}
            <section className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Gastos por Categoria
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Clique em uma categoria para abrir subcategorias e ranking de serviços
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Tipo de gráfico"
                  className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-1"
                >
                  <button
                    type="button"
                    onClick={() => setChartType('pizza')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      chartType === 'pizza'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Pizza
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartType('barras')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      chartType === 'barras'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Barras
                  </button>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center flex-1">
                <div className="sm:col-span-6 h-[240px] w-full min-w-0 relative">
                  <ResponsiveContainer width="100%" height={240} minWidth={200}>
                    {chartType === 'pizza' ? (
                      <PieChart>
                        <Pie
                          data={metrics.byCategory}
                          dataKey="total"
                          nameKey="categoria"
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={94}
                          paddingAngle={2}
                          isAnimationActive={false}
                          onClick={(_entry, index) => {
                            const cat = metrics.byCategory[index]?.categoria;
                            if (cat) handleSelectCategory(cat);
                          }}
                          style={{ cursor: 'pointer' }}
                        >
                          {metrics.byCategory.map((item) => (
                            <Cell
                              key={item.categoria}
                              fill={item.color}
                              opacity={
                                !selectedCategory || selectedCategory === item.categoria ? 1 : 0.3
                              }
                              strokeWidth={selectedCategory === item.categoria ? 2 : 0}
                              stroke="#0f172a"
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: unknown) => formatBRL(Number(value || 0))}
                          contentStyle={{
                            borderRadius: '12px',
                            border: '1px solid #e2e8f0',
                            fontSize: '12px',
                          }}
                        />
                      </PieChart>
                    ) : (
                      <BarChart
                        data={metrics.byCategory}
                        layout="vertical"
                        margin={{ top: 4, right: 12, left: 0, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} horizontal={false} />
                        <XAxis
                          type="number"
                          tickFormatter={(v) => `R$${v}`}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <YAxis
                          type="category"
                          dataKey="categoria"
                          width={86}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                        />
                        <Tooltip
                          formatter={(value: unknown) => formatBRL(Number(value || 0))}
                          contentStyle={{
                            borderRadius: '12px',
                            border: '1px solid #e2e8f0',
                            fontSize: '12px',
                          }}
                        />
                        <Bar
                          dataKey="total"
                          radius={[0, 6, 6, 0]}
                          isAnimationActive={false}
                          onClick={(_entry, index) => {
                            const cat = metrics.byCategory[index]?.categoria;
                            if (cat) handleSelectCategory(cat);
                          }}
                          style={{ cursor: 'pointer' }}
                        >
                          {metrics.byCategory.map((item) => (
                            <Cell
                              key={item.categoria}
                              fill={item.color}
                              opacity={
                                !selectedCategory || selectedCategory === item.categoria ? 1 : 0.35
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>

                {/* Clickable Category Breakdown Legend */}
                <div className="sm:col-span-6 space-y-1">
                  {metrics.byCategory.map((cat) => {
                    const isSelected = selectedCategory === cat.categoria;
                    return (
                      <button
                        key={cat.categoria}
                        type="button"
                        onClick={() => handleSelectCategory(cat.categoria)}
                        aria-pressed={isSelected}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-left transition-colors min-h-[38px] ${
                          isSelected
                            ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-950 dark:text-teal-100 ring-1 ring-teal-600/40'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="h-2.5 w-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: cat.color }}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-medium truncate">{cat.categoria}</span>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <span className="font-mono text-sm font-medium text-slate-900 dark:text-white">
                            {formatBRL(cat.total)}
                          </span>
                          <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                            {cat.percentage.toFixed(0)}%
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Right Panel: Subcategory Drill-down & Merchant/Service Ranking */}
            <section className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {selectedCategory
                      ? `Detalhamento: ${selectedCategory}`
                      : 'Ranking de Estabelecimentos e Serviços'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {selectedCategory
                      ? 'Subcategorias e maiores gastos dentro da categoria'
                      : 'Onde você mais concentrou gastos neste mês'}
                  </p>
                </div>

                {selectedCategory && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory(null)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Todas</span>
                  </button>
                )}
              </div>

              {/* Subcategories when drilled down */}
              {selectedCategory && (
                <div className="mt-4 pb-4 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Subcategorias
                  </p>
                  {metrics.bySubcategory.map((sub) => (
                    <div key={`${sub.categoria}-${sub.subcategoria}`} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {sub.subcategoria} · {sub.count}{' '}
                          {sub.count === 1 ? 'item' : 'itens'}
                        </span>
                        <span className="font-mono font-medium text-slate-900 dark:text-white tabular-nums">
                          {formatBRL(sub.total)} ({sub.percentage.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-teal-600 transition-all duration-200"
                          style={{ width: `${Math.max(6, (sub.total / maxSubTotal) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Merchant / Service Ranking */}
              <div className="mt-4 space-y-3 flex-1">
                {selectedCategory && (
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Ranking em {selectedCategory}
                  </p>
                )}
                {metrics.merchantRanking.map((m, idx) => (
                  <div key={m.estabelecimento} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-xs font-mono text-slate-400 mr-2">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {m.estabelecimento}
                        </span>
                        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                          {m.subcategoria} · {m.count}x
                        </span>
                      </div>
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                        {formatBRL(m.total)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-800 dark:bg-teal-500 transition-all duration-200"
                        style={{
                          width: `${Math.max(5, (m.total / maxMerchantTotal) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Bottom Row: Recurring vs One-Off + Upcoming Committed Installments */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Recurring vs One-off */}
            <section className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <Repeat className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Recorrente vs. Pontual
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Proporção entre assinaturas/contas fixas e gastos avulsos
                </p>

                {/* Stacked bar visual */}
                <div className="mt-6">
                  <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="bg-teal-600 transition-all duration-300"
                      style={{ width: `${metrics.recurringComparison.recorrentePct}%` }}
                      title={`Recorrente: ${formatBRL(metrics.recurringComparison.recorrenteTotal)}`}
                    />
                    <div
                      className="bg-slate-400 dark:bg-slate-500 transition-all duration-300"
                      style={{ width: `${metrics.recurringComparison.pontualPct}%` }}
                      title={`Pontual: ${formatBRL(metrics.recurringComparison.pontualTotal)}`}
                    />
                  </div>
                </div>

                <div className="mt-6 divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="flex items-center justify-between py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-teal-600 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          Recorrentes
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {metrics.recurringComparison.recorrenteCount} lançamentos fixos
                        </p>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                        {formatBRL(metrics.recurringComparison.recorrenteTotal)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {metrics.recurringComparison.recorrentePct.toFixed(1)}%
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-slate-400 dark:bg-slate-500 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          Pontuais
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {metrics.recurringComparison.pontualCount} compras avulsas
                        </p>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                        {formatBRL(metrics.recurringComparison.pontualTotal)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {metrics.recurringComparison.pontualPct.toFixed(1)}%
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Committed Future Installments Chart */}
            <section className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Parcelas Comprometidas nos Próximos Meses
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Projeção dos próximos 6 meses com base nas compras parceladas ativas
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total comprometido</p>
                  <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                    {formatBRL(
                      metrics.upcomingInstallments.reduce((acc, m) => acc + m.total, 0)
                    )}
                  </p>
                </div>
              </div>

              <div className="mt-5 h-[220px] w-full min-w-0">
                <ResponsiveContainer width="100%" height={220} minWidth={200}>
                  <BarChart
                    data={metrics.upcomingInstallments}
                    margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `R$${v}`}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                    />
                    <Tooltip
                      formatter={(value: unknown, _name: unknown, item: { payload?: { count?: number } }) => [
                        `${formatBRL(Number(value || 0))} (${item.payload?.count || 0} parcelas)`,
                        'Comprometido',
                      ]}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="total"
                      radius={[8, 8, 0, 0]}
                      isAnimationActive={false}
                      onClick={(_entry, index) => {
                        const comp = metrics.upcomingInstallments[index]?.competencia;
                        if (comp) {
                          setSelectedCategory(null);
                          onChangeCompetencia(comp);
                        }
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      {metrics.upcomingInstallments.map((item, idx) => (
                        <Cell
                          key={item.competencia}
                          fill={idx === 0 ? '#0F766E' : '#14B8A6'}
                          fillOpacity={idx === 0 ? 1 : 0.75}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
