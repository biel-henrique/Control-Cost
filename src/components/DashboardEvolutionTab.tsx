import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeftRight,
  BarChart3,
  CalendarRange,
  Minus,
  Plus,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { CreditCardConfig, Lancamento, ViewMode } from '../types/finance';
import {
  addMonthsToCompetencia,
  computeCategoryVariation,
  computeMonthlyEvolution,
  formatBRL,
  formatCompetenciaLabel,
  formatCompetenciaShort,
  formatSignedBRL,
  getAvailableCompetencias,
  roundCents,
  type MonthlyEvolutionPoint,
} from '../utils/finance';

interface DashboardEvolutionTabProps {
  lancamentos: Lancamento[];
  activeCompetencia: string;
  viewMode: ViewMode;
  creditCards?: CreditCardConfig[];
  isDark: boolean;
  chartTickColor: string;
  onNavigateQuickAdd: () => void;
}

type PresetRange = '3m' | '6m' | 'all' | 'custom';

function computePresetMonths(
  available: string[],
  anchorComp: string,
  count: number | 'all'
): string[] {
  if (available.length === 0) return [];
  if (count === 'all') return [...available];
  const upToAnchor = available.filter((c) => c <= anchorComp);
  const pool = upToAnchor.length > 0 ? upToAnchor : available;
  return pool.slice(-count);
}

interface EvolutionTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyEvolutionPoint }>;
}

const MonthlyEvolutionTooltip: React.FC<EvolutionTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || !payload[0]?.payload) return null;
  const pt = payload[0].payload;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-md text-xs space-y-1.5 min-w-[210px]">
      <p className="font-display font-semibold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1">
        {pt.fullLabel}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500 shrink-0" aria-hidden="true" />
          <span>Recebido ({pt.receitasCount})</span>
        </span>
        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
          {formatBRL(pt.recebido)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="h-2.5 w-2.5 rounded-xs bg-rose-500 shrink-0" aria-hidden="true" />
          <span>Custos ({pt.despesasCount})</span>
        </span>
        <span className="font-mono font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
          {formatBRL(pt.custo)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
          <span className="h-0.5 w-3 rounded-full bg-sky-600 dark:bg-sky-400 shrink-0" aria-hidden="true" />
          <span>Saldo líquido</span>
        </span>
        <span
          className={`font-mono font-semibold tabular-nums ${
            pt.saldo >= 0
              ? 'text-teal-700 dark:text-teal-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {formatSignedBRL(pt.saldo)}
        </span>
      </div>
    </div>
  );
};

export const DashboardEvolutionTab: React.FC<DashboardEvolutionTabProps> = ({
  lancamentos,
  activeCompetencia,
  viewMode,
  creditCards = [],
  isDark,
  chartTickColor,
  onNavigateQuickAdd,
}) => {
  const availableMonths = useMemo(
    () => getAvailableCompetencias(lancamentos, viewMode, creditCards),
    [lancamentos, viewMode, creditCards]
  );

  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    setRevealed(false);
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setRevealed(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, []);

  const revealClass = (delayMs: number) => ({
    className: `transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${
      revealed ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
    }`,
    style: { transitionDelay: `${delayMs}ms` } as React.CSSProperties,
  });

  // Default to historical/current months up to activeCompetencia (last 6 months) so future-only installment months don't crowd initial view, while remaining selectable!
  const [selectedMonths, setSelectedMonths] = useState<string[]>(() => {
    const initial = computePresetMonths(availableMonths, activeCompetencia, 6);
    return initial.length > 0 ? initial : availableMonths.slice(-6);
  });

  // Sync selection if availableMonths changes (e.g., Firestore finished loading) and current selection is empty or stale
  useEffect(() => {
    setSelectedMonths((prev) => {
      const valid = prev.filter((m) => availableMonths.includes(m));
      if (valid.length > 0) return valid;
      const fallback = computePresetMonths(availableMonths, activeCompetencia, 6);
      return fallback.length > 0 ? fallback : availableMonths;
    });
  }, [availableMonths, activeCompetencia]);

  // Custom override pair for Category Variation (resets automatically whenever selectedMonths changes)
  const [customPair, setCustomPair] = useState<{ current: string; reference: string } | null>(null);

  useEffect(() => {
    setCustomPair(null);
  }, [selectedMonths]);

  const sortedSelected = useMemo(
    () => [...selectedMonths].sort((a, b) => a.localeCompare(b)),
    [selectedMonths]
  );

  const activePreset: PresetRange = useMemo(() => {
    if (availableMonths.length === 0) return 'custom';
    const pAll = computePresetMonths(availableMonths, activeCompetencia, 'all');
    const p6 = computePresetMonths(availableMonths, activeCompetencia, 6);
    const p3 = computePresetMonths(availableMonths, activeCompetencia, 3);
    const key = sortedSelected.join(',');
    if (key === p3.join(',') && p3.length !== p6.length) return '3m';
    if (key === p6.join(',') && p6.length !== pAll.length) return '6m';
    if (key === pAll.join(',')) return 'all';
    if (key === p3.join(',')) return '3m';
    return 'custom';
  }, [availableMonths, activeCompetencia, sortedSelected]);

  const handleApplyPreset = (preset: '3m' | '6m' | 'all') => {
    const next = computePresetMonths(
      availableMonths,
      activeCompetencia,
      preset === '3m' ? 3 : preset === '6m' ? 6 : 'all'
    );
    setSelectedMonths(next);
  };

  const handleToggleMonth = (comp: string) => {
    setSelectedMonths((prev) => {
      if (prev.includes(comp)) {
        if (prev.length <= 1) return prev; // Keep at least 1 month selected
        return prev.filter((m) => m !== comp);
      }
      return [...prev, comp].sort((a, b) => a.localeCompare(b));
    });
  };

  const evolutionPoints = useMemo(
    () => computeMonthlyEvolution(lancamentos, sortedSelected, viewMode, creditCards),
    [lancamentos, sortedSelected, viewMode, creditCards]
  );

  const periodTotals = useMemo(() => {
    const recebido = roundCents(evolutionPoints.reduce((s, p) => s + p.recebido, 0));
    const custo = roundCents(evolutionPoints.reduce((s, p) => s + p.custo, 0));
    return {
      recebido,
      custo,
      saldo: roundCents(recebido - custo),
    };
  }, [evolutionPoints]);

  const hasNegativeBalance = evolutionPoints.some((p) => p.saldo < 0);

  // Determine default comparison pair from selected months:
  // - If 2+ months selected: latest selected vs second-to-last selected (e.g. Out & Dez -> Dez vs Out)
  // - If 1 month selected: that month vs its calendar previous month
  const defaultComparisonPair = useMemo(() => {
    if (sortedSelected.length >= 2) {
      return {
        current: sortedSelected[sortedSelected.length - 1],
        reference: sortedSelected[sortedSelected.length - 2],
      };
    }
    const single = sortedSelected[0] || activeCompetencia;
    return {
      current: single,
      reference: addMonthsToCompetencia(single, -1),
    };
  }, [sortedSelected, activeCompetencia]);

  const comparisonCurrent = customPair?.current || defaultComparisonPair.current;
  const comparisonReference = customPair?.reference || defaultComparisonPair.reference;

  const categoryVariations = useMemo(
    () =>
      computeCategoryVariation(
        lancamentos,
        comparisonCurrent,
        comparisonReference,
        viewMode,
        creditCards
      ),
    [lancamentos, comparisonCurrent, comparisonReference, viewMode, creditCards]
  );

  const variationTotals = useMemo(() => {
    const atual = roundCents(categoryVariations.reduce((s, c) => s + c.valorAtual, 0));
    const ref = roundCents(categoryVariations.reduce((s, c) => s + c.valorReferencia, 0));
    const diff = roundCents(atual - ref);
    const pct = ref > 0 ? roundCents((diff / ref) * 100) : null;
    return { atual, ref, diff, pct };
  }, [categoryVariations]);

  // Options for the comparison month pickers include all available months plus default reference
  const pickerMonths = useMemo(() => {
    const set = new Set<string>([...availableMonths, comparisonCurrent, comparisonReference]);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [availableMonths, comparisonCurrent, comparisonReference]);

  if (availableMonths.length === 0) {
    return (
      <section
        style={revealClass(0).style}
        className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-12 text-center ${revealClass(0).className}`}
      >
        <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Ainda não há meses para comparar
        </p>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Adicione gastos e recebimentos para acompanhar sua evolução mensal e variação por categoria.
        </p>
        <button
          type="button"
          onClick={onNavigateQuickAdd}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors min-h-[44px]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Registrar lançamento</span>
        </button>
      </section>
    );
  }

  const chartKey = `evo-${viewMode}-${sortedSelected.join('_')}`;

  return (
    <div className="space-y-6">
      {/* Multi-month Selector Card */}
      <section
        data-testid="evolution-month-selector"
        style={revealClass(0).style}
        className={`rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 ${revealClass(0).className}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CalendarRange className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Seleção de Meses para Comparar
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Escolha livremente quais meses exibir lado a lado — inclusive meses não consecutivos
            </p>
          </div>

          {/* Quick Presets */}
          <div
            role="group"
            aria-label="Atalhos de período"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { id: '3m', label: 'Últimos 3 meses' },
                { id: '6m', label: 'Últimos 6 meses' },
                { id: 'all', label: 'Todos' },
              ] as const
            ).map((preset) => {
              const isSelected = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset.id)}
                  aria-pressed={isSelected}
                  data-testid={`preset-${preset.id}`}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] whitespace-nowrap ${
                    isSelected
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clickable Month Toggle Buttons */}
        <div
          role="group"
          aria-label="Meses disponíveis"
          className="flex flex-wrap items-center gap-2"
        >
          {availableMonths.map((comp) => {
            const isSelected = sortedSelected.includes(comp);
            return (
              <button
                key={comp}
                type="button"
                onClick={() => handleToggleMonth(comp)}
                aria-pressed={isSelected}
                data-testid={`month-chip-${comp}`}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors min-h-[38px] whitespace-nowrap ${
                  isSelected
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {formatCompetenciaShort(comp)}
              </button>
            );
          })}
        </div>

        {/* Period Totals Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between sm:block">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recebido ({sortedSelected.length} {sortedSelected.length === 1 ? 'mês' : 'meses'})
            </p>
            <p className="font-mono text-base sm:text-lg font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums sm:mt-0.5">
              {formatBRL(periodTotals.recebido)}
            </p>
          </div>
          <div className="flex items-center justify-between sm:block">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Custos no período
            </p>
            <p className="font-mono text-base sm:text-lg font-semibold text-slate-900 dark:text-white tabular-nums sm:mt-0.5">
              {formatBRL(periodTotals.custo)}
            </p>
          </div>
          <div className="flex items-center justify-between sm:block">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Saldo acumulado
            </p>
            <p
              className={`font-mono text-base sm:text-lg font-semibold tabular-nums sm:mt-0.5 ${
                periodTotals.saldo >= 0
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {formatSignedBRL(periodTotals.saldo)}
            </p>
          </div>
        </div>
      </section>

      {/* Comparativo Mensal: Grouped Bars (Recebido vs Custo) + Line (Saldo Líquido) */}
      <section
        data-testid="card-monthly-evolution"
        style={revealClass(110).style}
        className={`rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 ${revealClass(110).className}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Comparativo Mensal (Recebido vs. Custo + Saldo)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Barras agrupadas de entradas e custos com linha sobreposta do saldo líquido
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300 shrink-0">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" aria-hidden="true" />
              <span>Recebido</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" aria-hidden="true" />
              <span>Custos</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full bg-sky-600 dark:bg-sky-400" aria-hidden="true" />
              <span>Saldo líquido</span>
            </span>
          </div>
        </div>

        <div className="mt-5 h-[290px] w-full min-w-0">
          <ResponsiveContainer width="100%" height={290} minWidth={220}>
            <ComposedChart
              key={chartKey}
              data={evolutionPoints}
              margin={{ top: 12, right: 12, left: 0, bottom: 4 }}
              barGap={6}
            >
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: chartTickColor }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v) =>
                  Math.abs(Number(v)) >= 1000
                    ? `R$${(Number(v) / 1000).toFixed(1)}k`
                    : `R$${v}`
                }
                tick={{ fontSize: 11, fill: chartTickColor }}
                axisLine={false}
                tickLine={false}
                width={64}
              />
              {hasNegativeBalance && (
                <ReferenceLine
                  y={0}
                  stroke={isDark ? '#475569' : '#cbd5e1'}
                  strokeDasharray="3 3"
                />
              )}
              <Tooltip content={<MonthlyEvolutionTooltip />} />
              <Bar
                dataKey="recebido"
                name="Recebido"
                fill="#10B981"
                radius={[6, 6, 0, 0]}
                maxBarSize={36}
                isAnimationActive={true}
                animationBegin={80}
                animationDuration={800}
                animationEasing="ease-out"
              />
              <Bar
                dataKey="custo"
                name="Custos"
                fill="#F43F5E"
                radius={[6, 6, 0, 0]}
                maxBarSize={36}
                isAnimationActive={true}
                animationBegin={180}
                animationDuration={800}
                animationEasing="ease-out"
              />
              <Line
                type="monotone"
                dataKey="saldo"
                name="Saldo líquido"
                stroke={isDark ? '#38BDF8' : '#0284C7'}
                strokeWidth={2.5}
                dot={{
                  r: 4.5,
                  fill: isDark ? '#38BDF8' : '#0284C7',
                  stroke: isDark ? '#0f172a' : '#ffffff',
                  strokeWidth: 2,
                }}
                activeDot={{
                  r: 6,
                  fill: isDark ? '#38BDF8' : '#0284C7',
                  stroke: isDark ? '#0f172a' : '#ffffff',
                  strokeWidth: 2,
                }}
                isAnimationActive={true}
                animationBegin={320}
                animationDuration={950}
                animationEasing="ease-out"
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Variação por Categoria */}
      <section
        data-testid="card-category-variation"
        style={revealClass(200).style}
        className={`rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 ${revealClass(200).className}`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Variação por Categoria
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Comparando{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {formatCompetenciaLabel(comparisonCurrent)}
              </strong>{' '}
              contra{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {formatCompetenciaLabel(comparisonReference)}
              </strong>
            </p>
          </div>

          {/* Inline pair selectors */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span>Atual:</span>
              <select
                aria-label="Mês atual da variação"
                value={comparisonCurrent}
                onChange={(e) =>
                  setCustomPair({
                    current: e.target.value,
                    reference: comparisonReference,
                  })
                }
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[36px]"
              >
                {pickerMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatCompetenciaShort(m)}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-slate-400" aria-hidden="true">
              vs
            </span>
            <label className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span>Referência:</span>
              <select
                aria-label="Mês de referência da variação"
                value={comparisonReference}
                onChange={(e) =>
                  setCustomPair({
                    current: comparisonCurrent,
                    reference: e.target.value,
                  })
                }
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[36px]"
              >
                {pickerMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatCompetenciaShort(m)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {categoryVariations.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhum gasto encontrado nos dois meses comparados.
          </p>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto mt-2">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <th className="py-3 pr-4">Categoria</th>
                    <th className="py-3 px-4 text-right">
                      {formatCompetenciaShort(comparisonReference)} (Ref.)
                    </th>
                    <th className="py-3 px-4 text-right">
                      {formatCompetenciaShort(comparisonCurrent)} (Atual)
                    </th>
                    <th className="py-3 px-4 text-right">Variação (R$)</th>
                    <th className="py-3 pl-4 text-right">Variação (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {categoryVariations.map((item) => {
                    const isReduction = item.status === 'reducao';
                    const isIncrease = item.status === 'aumento' || item.status === 'novo';
                    const toneClass = isReduction
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : isIncrease
                      ? 'text-rose-700 dark:text-orange-400'
                      : 'text-slate-500 dark:text-slate-400';

                    return (
                      <tr
                        key={item.categoria}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-2.5 w-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: item.color }}
                              aria-hidden="true"
                            />
                            <span className="font-medium text-slate-900 dark:text-white">
                              {item.categoria}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBRL(item.valorReferencia)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                          {formatBRL(item.valorAtual)}
                        </td>
                        <td className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${toneClass}`}>
                          {formatSignedBRL(item.variacaoReais)}
                        </td>
                        <td className={`py-3 pl-4 text-right font-mono font-semibold tabular-nums ${toneClass}`}>
                          <span className="inline-flex items-center justify-end gap-1">
                            {isReduction ? (
                              <TrendingDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : isIncrease ? (
                              <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <Minus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>
                              {item.status === 'novo'
                                ? 'Novo'
                                : `${item.variacaoPct! > 0 ? '+' : ''}${item.variacaoPct!.toFixed(1)}%`}
                            </span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 dark:border-slate-700 text-sm font-semibold">
                    <td className="pt-3.5 pr-4 text-slate-900 dark:text-white">Total de Custos</td>
                    <td className="pt-3.5 px-4 text-right font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {formatBRL(variationTotals.ref)}
                    </td>
                    <td className="pt-3.5 px-4 text-right font-mono text-slate-900 dark:text-white tabular-nums">
                      {formatBRL(variationTotals.atual)}
                    </td>
                    <td
                      className={`pt-3.5 px-4 text-right font-mono tabular-nums ${
                        variationTotals.diff < 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : variationTotals.diff > 0
                          ? 'text-rose-700 dark:text-orange-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {formatSignedBRL(variationTotals.diff)}
                    </td>
                    <td
                      className={`pt-3.5 pl-4 text-right font-mono tabular-nums ${
                        variationTotals.diff < 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : variationTotals.diff > 0
                          ? 'text-rose-700 dark:text-orange-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {variationTotals.pct !== null
                        ? `${variationTotals.pct > 0 ? '+' : ''}${variationTotals.pct.toFixed(1)}%`
                        : '—'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile Clean List Rows */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800 mt-1">
              {categoryVariations.map((item) => {
                const isReduction = item.status === 'reducao';
                const isIncrease = item.status === 'aumento' || item.status === 'novo';
                const toneClass = isReduction
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : isIncrease
                  ? 'text-rose-700 dark:text-orange-400'
                  : 'text-slate-500 dark:text-slate-400';

                return (
                  <div key={item.categoria} className="py-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: item.color }}
                          aria-hidden="true"
                        />
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {item.categoria}
                        </span>
                      </div>
                      <span className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums shrink-0 ${toneClass}`}>
                        {isReduction ? (
                          <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : isIncrease ? (
                          <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {formatSignedBRL(item.variacaoReais)} (
                          {item.status === 'novo'
                            ? 'Novo'
                            : `${item.variacaoPct! > 0 ? '+' : ''}${item.variacaoPct!.toFixed(1)}%`}
                          )
                        </span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums pl-4.5">
                      <span>
                        {formatCompetenciaShort(comparisonReference)}:{' '}
                        <strong className="font-mono font-medium text-slate-700 dark:text-slate-300">
                          {formatBRL(item.valorReferencia)}
                        </strong>
                      </span>
                      <span>
                        {formatCompetenciaShort(comparisonCurrent)}:{' '}
                        <strong className="font-mono font-semibold text-slate-900 dark:text-white">
                          {formatBRL(item.valorAtual)}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Mobile Total Footer */}
              <div className="pt-3.5 flex items-center justify-between text-sm font-semibold">
                <span className="text-slate-900 dark:text-white">Total de Custos</span>
                <div className="text-right tabular-nums">
                  <p className="font-mono text-slate-900 dark:text-white">
                    {formatBRL(variationTotals.atual)}
                  </p>
                  <p
                    className={`font-mono text-xs ${
                      variationTotals.diff < 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : variationTotals.diff > 0
                        ? 'text-rose-700 dark:text-orange-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {formatSignedBRL(variationTotals.diff)}
                    {variationTotals.pct !== null
                      ? ` (${variationTotals.pct > 0 ? '+' : ''}${variationTotals.pct.toFixed(1)}%)`
                      : ''}
                  </p>
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
