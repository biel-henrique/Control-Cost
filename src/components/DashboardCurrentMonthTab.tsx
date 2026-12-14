import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CreditCard,
  Plus,
  Repeat,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  CreditCardConfig,
  InvoicePaymentRecord,
  Lancamento,
  ViewMode,
} from '../types/finance';
import {
  computeDailySpendingPace,
  computeDashboardMetrics,
  computeMonthInvoicesSummary,
  computePaymentMethodBreakdown,
  formatBRL,
  formatCompetenciaLabel,
  formatCompetenciaShort,
  formatSignedBRL,
  type DailySpendingPacePoint,
} from '../utils/finance';
import { InvoiceStatusBadge, InvoiceStatusDetailModal } from './InvoicePaymentModal';

interface DashboardCurrentMonthTabProps {
  lancamentos: Lancamento[];
  competencia: string;
  viewMode: ViewMode;
  creditCards?: CreditCardConfig[];
  invoicePayments?: InvoicePaymentRecord[];
  isDark: boolean;
  chartTooltipStyle: React.CSSProperties;
  chartTickColor: string;
  onChangeCompetencia: (comp: string) => void;
  onUndoInvoicePayment: (paymentId: string, entryId?: string) => Promise<void>;
  onNavigateQuickAdd: () => void;
  onNavigateReconcile: () => void;
}

interface PaceTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: DailySpendingPacePoint }>;
  currentLabel: string;
  prevLabel: string;
}

const DailyPaceTooltip: React.FC<PaceTooltipProps> = ({
  active,
  payload,
  currentLabel,
  prevLabel,
}) => {
  if (!active || !payload || !payload[0]?.payload) return null;
  const pt = payload[0].payload;
  const diff = pt.atualAcumulado - pt.anteriorAcumulado;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-md text-xs space-y-1.5 min-w-[205px]">
      <p className="font-display font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
        Dia {pt.label}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="h-2 w-2 rounded-full bg-teal-600 shrink-0" aria-hidden="true" />
          <span>{currentLabel}</span>
        </span>
        <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
          {formatBRL(pt.atualAcumulado)}
        </span>
      </div>
      {pt.atualDia > 0 && (
        <p className="text-[11px] text-teal-700 dark:text-teal-400 pl-3.5 tabular-nums">
          +{formatBRL(pt.atualDia)} neste dia
        </p>
      )}
      <div className="flex items-center justify-between gap-4 pt-0.5">
        <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
          <span className="h-0.5 w-2.5 border-t-2 border-dashed border-slate-400 shrink-0" aria-hidden="true" />
          <span>{prevLabel}</span>
        </span>
        <span className="font-mono font-medium text-slate-600 dark:text-slate-300 tabular-nums">
          {formatBRL(pt.anteriorAcumulado)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
        <span className="text-slate-500 dark:text-slate-400">Diferença</span>
        <span
          className={`font-mono font-semibold tabular-nums ${
            diff > 0
              ? 'text-rose-700 dark:text-rose-400'
              : diff < 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          {formatSignedBRL(diff)}
        </span>
      </div>
    </div>
  );
};

export const DashboardCurrentMonthTab: React.FC<DashboardCurrentMonthTabProps> = ({
  lancamentos,
  competencia,
  viewMode,
  creditCards = [],
  invoicePayments = [],
  isDark,
  chartTooltipStyle,
  chartTickColor,
  onChangeCompetencia,
  onUndoInvoicePayment,
  onNavigateQuickAdd,
  onNavigateReconcile,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [chartType, setChartType] = useState<'pizza' | 'barras'>('pizza');
  const [barsReady, setBarsReady] = useState(false);
  const [inspectCardId, setInspectCardId] = useState<string | null>(null);

  // Reset drill-down and replay progressive bar fill whenever the selected month or viewMode changes
  useEffect(() => {
    setSelectedCategory(null);
    setBarsReady(false);
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setBarsReady(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [competencia, viewMode]);

  const metrics = useMemo(
    () =>
      computeDashboardMetrics(
        lancamentos,
        competencia,
        selectedCategory,
        viewMode,
        creditCards
      ),
    [lancamentos, competencia, selectedCategory, viewMode, creditCards]
  );

  const paymentBreakdown = useMemo(
    () => computePaymentMethodBreakdown(lancamentos, competencia, viewMode, creditCards),
    [lancamentos, competencia, viewMode, creditCards]
  );

  const dailyPace = useMemo(
    () => computeDailySpendingPace(lancamentos, competencia, viewMode, creditCards),
    [lancamentos, competencia, viewMode, creditCards]
  );

  const invoiceSummaries = useMemo(
    () =>
      viewMode === 'caixa' && creditCards.length > 0
        ? computeMonthInvoicesSummary(lancamentos, creditCards, competencia, invoicePayments)
        : [],
    [viewMode, lancamentos, creditCards, competencia, invoicePayments]
  );

  const inspectedInvoiceSummary = useMemo(
    () => invoiceSummaries.find((s) => s.card.id === inspectCardId) || null,
    [invoiceSummaries, inspectCardId]
  );

  const handleSelectCategory = (cat: string) => {
    setSelectedCategory((prev) => (prev === cat ? null : cat));
  };

  const maxMerchantTotal = metrics.merchantRanking[0]?.total || 1;
  const maxSubTotal = metrics.bySubcategory[0]?.total || 1;
  const currentShortLabel = formatCompetenciaShort(competencia);
  const prevShortLabel = formatCompetenciaShort(dailyPace.competenciaAnterior);

  const revealClass = (delayMs: number) => ({
    className: `transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${
      barsReady ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
    }`,
    style: { transitionDelay: `${delayMs}ms` } as React.CSSProperties,
  });

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip — Recebido, Custos, Balanço & Conciliação */}
      <section
        aria-label="Indicadores do mês"
        style={revealClass(0).style}
        className={`grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 ${revealClass(0).className}`}
      >
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Recebido no mês
            </p>
            <ArrowDownLeft
              className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0"
              aria-hidden="true"
            />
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
            <ArrowUpRight
              className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0"
              aria-hidden="true"
            />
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
                  <TrendingUp
                    className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <TrendingDown
                    className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                    aria-hidden="true"
                  />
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
          {viewMode === 'caixa' && metrics.emAnaliseTotal > 0 && (
            <p
              data-testid="caixa-em-analise-note"
              className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 tabular-nums"
            >
              Inclui {formatBRL(metrics.emAnaliseTotal)} em análise
            </p>
          )}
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
          style={revealClass(50).style}
          className={`rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${revealClass(50).className}`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
            <span className="font-display font-semibold text-slate-900 dark:text-white">
              Fontes de recebimento:
            </span>
            {metrics.receitasByCategory.map((rec, i) => (
              <span
                key={rec.categoria}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300"
              >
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

      {/* Caixa View: Credit Card Invoices & Payment Status Strip */}
      {viewMode === 'caixa' && invoiceSummaries.length > 0 && (
        <section
          aria-label="Faturas de cartão do mês"
          data-testid="dashboard-invoices-section"
          style={revealClass(65).style}
          className={`rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 ${revealClass(65).className}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Faturas de Cartão · Caixa ({formatCompetenciaShort(competencia)})
              </h2>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Toque em uma fatura para ver pagamentos ou desfazer quitação
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {invoiceSummaries.map((inv) => (
              <button
                key={inv.card.id}
                type="button"
                data-testid={`dashboard-invoice-card-${inv.card.id}`}
                onClick={() => setInspectCardId(inv.card.id)}
                className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 hover:border-teal-500/60 dark:hover:border-teal-600/60 px-3.5 py-3 text-left transition-colors min-h-[76px]"
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {inv.card.nome}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Vence dia {String(inv.card.diaVencimento).padStart(2, '0')}
                    </p>
                  </div>
                  <InvoiceStatusBadge status={inv.status} />
                </div>

                <div className="flex items-baseline justify-between gap-2 w-full pt-1 border-t border-slate-200/60 dark:border-slate-800/80">
                  <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                    {formatBRL(inv.totalFatura)}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {inv.status === 'parcial'
                      ? `Pago ${formatBRL(inv.valorPago)} · Restam ${formatBRL(inv.restante)}`
                      : inv.status === 'paga'
                      ? `Pago ${formatBRL(inv.valorPago)}`
                      : inv.lancamentosCount > 0
                      ? `${inv.lancamentosCount} ${
                          inv.lancamentosCount === 1 ? 'lançamento' : 'lançamentos'
                        }`
                      : 'Sem gastos na fatura'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {metrics.quantidadeLancamentos === 0 ? (
        <section
          style={revealClass(80).style}
          className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-12 text-center ${revealClass(80).className}`}
        >
          <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Nenhum lançamento registrado em {formatCompetenciaLabel(competencia)}
          </p>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Use o Chat com IA para lançar despesas e recebimentos rapidamente ou navegue para outro mês.
          </p>
          <button
            type="button"
            onClick={onNavigateQuickAdd}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors min-h-[44px]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Registrar primeiro lançamento</span>
          </button>
        </section>
      ) : (
        <>
          {/* Row 1: Category Chart + Drill-down / Merchant Ranking */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Category Chart Card */}
            <section
              style={revealClass(80).style}
              className={`lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col ${revealClass(80).className}`}
            >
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
                      <PieChart key={`pie-${competencia}-${viewMode}`}>
                        <Pie
                          data={metrics.byCategory}
                          dataKey="total"
                          nameKey="categoria"
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={94}
                          paddingAngle={2}
                          isAnimationActive={true}
                          animationBegin={80}
                          animationDuration={850}
                          animationEasing="ease-out"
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
                              stroke={isDark ? '#f8fafc' : '#0f172a'}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: unknown) => formatBRL(Number(value || 0))}
                          contentStyle={chartTooltipStyle}
                          itemStyle={{ color: isDark ? '#f1f5f9' : '#0f172a' }}
                          labelStyle={{ color: isDark ? '#94a3b8' : '#475569' }}
                        />
                      </PieChart>
                    ) : (
                      <BarChart
                        key={`catbar-${competencia}-${viewMode}`}
                        data={metrics.byCategory}
                        layout="vertical"
                        margin={{ top: 4, right: 12, left: 0, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} horizontal={false} />
                        <XAxis
                          type="number"
                          tickFormatter={(v) => `R$${v}`}
                          tick={{ fontSize: 11, fill: chartTickColor }}
                        />
                        <YAxis
                          type="category"
                          dataKey="categoria"
                          width={86}
                          tick={{ fontSize: 11, fill: chartTickColor }}
                        />
                        <Tooltip
                          formatter={(value: unknown) => formatBRL(Number(value || 0))}
                          contentStyle={chartTooltipStyle}
                          itemStyle={{ color: isDark ? '#f1f5f9' : '#0f172a' }}
                          labelStyle={{ color: isDark ? '#94a3b8' : '#475569' }}
                        />
                        <Bar
                          dataKey="total"
                          radius={[0, 6, 6, 0]}
                          isAnimationActive={true}
                          animationBegin={80}
                          animationDuration={800}
                          animationEasing="ease-out"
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
            <section
              style={revealClass(140).style}
              className={`lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col ${revealClass(140).className}`}
            >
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

              {selectedCategory && (
                <div className="mt-4 pb-4 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Subcategorias
                  </p>
                  {metrics.bySubcategory.map((sub, idx) => (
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
                          className="h-full rounded-full bg-teal-600 transition-[width] duration-700 ease-out"
                          style={{
                            width: barsReady
                              ? `${Math.max(6, (sub.total / maxSubTotal) * 100)}%`
                              : '0%',
                            transitionDelay: `${idx * 45}ms`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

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
                        className="h-full rounded-full bg-slate-800 dark:bg-teal-500 transition-[width] duration-700 ease-out"
                        style={{
                          width: barsReady
                            ? `${Math.max(5, (m.total / maxMerchantTotal) * 100)}%`
                            : '0%',
                          transitionDelay: `${80 + idx * 55}ms`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Row 2 (NEW): Ritmo de Gastos no Mês (Acumulado Diário) + Distribuição por Forma de Pagamento */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Ritmo de Gastos no Mês — Acumulado Diário */}
            <section
              data-testid="card-daily-pace"
              style={revealClass(200).style}
              className={`lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col ${revealClass(200).className}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
                    <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Ritmo de Gastos no Mês
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Acumulado diário de {currentShortLabel} comparado ao ritmo de {prevShortLabel}
                  </p>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    vs {prevShortLabel}
                  </p>
                  <p
                    className={`font-mono text-sm font-semibold tabular-nums ${
                      dailyPace.diferenca > 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : dailyPace.diferenca < 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {formatSignedBRL(dailyPace.diferenca)}
                  </p>
                </div>
              </div>

              {/* Clean inline series legend */}
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-2">
                  <span className="h-0.5 w-4 rounded-full bg-teal-600" aria-hidden="true" />
                  <span>{currentShortLabel} (atual)</span>
                </span>
                <span className="inline-flex items-center gap-2 text-slate-500 dark:text-slate-400">
                  <span
                    className="h-0 w-4 border-t-2 border-dashed border-slate-400 dark:border-slate-500"
                    aria-hidden="true"
                  />
                  <span>{prevShortLabel} (mês anterior)</span>
                </span>
              </div>

              <div className="mt-4 h-[240px] w-full min-w-0">
                <ResponsiveContainer width="100%" height={240} minWidth={200}>
                  <LineChart
                    key={`pace-${competencia}-${viewMode}`}
                    data={dailyPace.points}
                    margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: chartTickColor }}
                      axisLine={false}
                      tickLine={false}
                      interval="preserveStartEnd"
                      minTickGap={20}
                    />
                    <YAxis
                      tickFormatter={(v) =>
                        v >= 1000 ? `R$${(Number(v) / 1000).toFixed(1)}k` : `R$${v}`
                      }
                      tick={{ fontSize: 11, fill: chartTickColor }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                    />
                    <Tooltip
                      content={
                        <DailyPaceTooltip
                          currentLabel={currentShortLabel}
                          prevLabel={prevShortLabel}
                        />
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="anteriorAcumulado"
                      name={prevShortLabel}
                      stroke={isDark ? '#64748b' : '#94a3b8'}
                      strokeWidth={2}
                      strokeDasharray="5 5"
                      dot={false}
                      activeDot={{ r: 4, strokeWidth: 0, fill: isDark ? '#94a3b8' : '#64748b' }}
                      isAnimationActive={true}
                      animationBegin={140}
                      animationDuration={900}
                      animationEasing="ease-out"
                    />
                    <Line
                      type="monotone"
                      dataKey="atualAcumulado"
                      name={currentShortLabel}
                      stroke={isDark ? '#2dd4bf' : '#0f766e'}
                      strokeWidth={2.5}
                      dot={false}
                      activeDot={{ r: 5, strokeWidth: 2, stroke: isDark ? '#0f172a' : '#ffffff', fill: isDark ? '#2dd4bf' : '#0f766e' }}
                      isAnimationActive={true}
                      animationBegin={260}
                      animationDuration={1050}
                      animationEasing="ease-out"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Distribuição por Forma de Pagamento */}
            <section
              data-testid="card-payment-methods"
              style={revealClass(250).style}
              className={`lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col justify-between ${revealClass(250).className}`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Distribuição por Forma de Pagamento
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Participação de cada meio de pagamento nos custos do mês
                </p>

                {paymentBreakdown.length === 0 ? (
                  <p className="mt-8 text-xs text-slate-500 dark:text-slate-400">
                    Nenhum custo registrado neste mês.
                  </p>
                ) : (
                  <>
                    {/* Minimalist segmented horizontal stacked bar */}
                    <div className="mt-5">
                      <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        {paymentBreakdown.map((item, idx) => (
                          <div
                            key={item.forma}
                            className="h-full transition-[width] duration-700 ease-out"
                            style={{
                              width: barsReady ? `${item.percentage}%` : '0%',
                              backgroundColor: item.color,
                              transitionDelay: `${120 + idx * 70}ms`,
                            }}
                            title={`${item.forma}: ${formatBRL(item.total)} (${item.percentage.toFixed(1)}%)`}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="mt-5 divide-y divide-slate-100 dark:divide-slate-800">
                      {paymentBreakdown.map((item) => (
                        <div key={item.forma} className="flex items-center justify-between py-2.5 gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="h-2.5 w-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: item.color }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                                {item.forma}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                {item.count} {item.count === 1 ? 'lançamento' : 'lançamentos'}
                              </p>
                            </div>
                          </div>
                          <div className="text-right tabular-nums shrink-0">
                            <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                              {formatBRL(item.total)}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {item.percentage.toFixed(1)}%
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </section>
          </div>

          {/* Row 3: Recurring vs One-Off + Upcoming Committed Installments */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Recurring vs One-off */}
            <section
              style={revealClass(300).style}
              className={`lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 flex flex-col justify-between ${revealClass(300).className}`}
            >
              <div>
                <div className="flex items-center gap-2">
                  <Repeat className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Recorrente vs. Pontual
                  </h2>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Proporção entre assinaturas/contas fixas e gastos avulsos
                </p>

                <div className="mt-6">
                  <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="bg-teal-600 transition-[width] duration-700 ease-out"
                      style={{
                        width: barsReady ? `${metrics.recurringComparison.recorrentePct}%` : '0%',
                        transitionDelay: '160ms',
                      }}
                      title={`Recorrente: ${formatBRL(metrics.recurringComparison.recorrenteTotal)}`}
                    />
                    <div
                      className="bg-slate-400 dark:bg-slate-500 transition-[width] duration-700 ease-out"
                      style={{
                        width: barsReady ? `${metrics.recurringComparison.pontualPct}%` : '0%',
                        transitionDelay: '240ms',
                      }}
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
            <section
              style={revealClass(340).style}
              className={`lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 ${revealClass(340).className}`}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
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
                    key={`inst-${competencia}-${viewMode}`}
                    data={metrics.upcomingInstallments}
                    margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: chartTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `R$${v}`}
                      tick={{ fontSize: 11, fill: chartTickColor }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                    />
                    <Tooltip
                      formatter={(value: unknown, _name: unknown, item: { payload?: { count?: number } }) => [
                        `${formatBRL(Number(value || 0))} (${item.payload?.count || 0} parcelas)`,
                        'Comprometido',
                      ]}
                      contentStyle={chartTooltipStyle}
                      itemStyle={{ color: isDark ? '#f1f5f9' : '#0f172a' }}
                      labelStyle={{ color: isDark ? '#94a3b8' : '#475569' }}
                    />
                    <Bar
                      dataKey="total"
                      radius={[8, 8, 0, 0]}
                      isAnimationActive={true}
                      animationBegin={220}
                      animationDuration={850}
                      animationEasing="ease-out"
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

      <InvoiceStatusDetailModal
        summary={inspectedInvoiceSummary}
        onClose={() => setInspectCardId(null)}
        onUndoInvoicePayment={onUndoInvoicePayment}
        onNavigateReconcile={onNavigateReconcile}
      />
    </div>
  );
};
