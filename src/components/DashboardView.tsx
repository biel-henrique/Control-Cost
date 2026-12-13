import React, { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, TrendingUp } from 'lucide-react';
import type { Lancamento, ViewMode } from '../types/finance';
import {
  addMonthsToCompetencia,
  formatCompetenciaLabel,
  getCurrentCompetencia,
} from '../utils/finance';
import { DashboardCurrentMonthTab } from './DashboardCurrentMonthTab';
import { DashboardEvolutionTab } from './DashboardEvolutionTab';
import { ViewModeToggle } from './ViewModeToggle';

type DashboardSubTab = 'mes_atual' | 'evolucao';

interface DashboardViewProps {
  lancamentos: Lancamento[];
  competencia: string;
  viewMode: ViewMode;
  theme?: 'light' | 'dark';
  onChangeViewMode: (mode: ViewMode) => void;
  onChangeCompetencia: (comp: string) => void;
  onNavigateQuickAdd: () => void;
  onNavigateReconcile: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  lancamentos,
  competencia,
  viewMode,
  theme = 'light',
  onChangeViewMode,
  onChangeCompetencia,
  onNavigateQuickAdd,
  onNavigateReconcile,
}) => {
  const [subTab, setSubTab] = useState<DashboardSubTab>('mes_atual');
  const isDark = theme === 'dark';

  const chartTooltipStyle: React.CSSProperties = isDark
    ? {
        borderRadius: '12px',
        border: '1px solid #334155',
        backgroundColor: '#0f172a',
        color: '#f8fafc',
        fontSize: '12px',
      }
    : {
        borderRadius: '12px',
        border: '1px solid #e2e8f0',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        fontSize: '12px',
      };
  const chartTickColor = isDark ? '#94a3b8' : '#64748b';

  const currentMonth = getCurrentCompetencia();
  const isCurrentMonth = competencia === currentMonth;

  return (
    <div className="space-y-6">
      {/* Top Header, Sub-tabs (Mês Atual | Evolução), Month Navigator & Consumo/Caixa Toggle */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Visão Geral
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              {subTab === 'mes_atual'
                ? 'Resumo mensal, categorias, ritmo diário e formas de pagamento'
                : 'Comparativo multi-meses de entradas, custos, saldo e variação por categoria'}
            </p>
          </div>

          {/* Sub-aba Switcher */}
          <div
            role="tablist"
            aria-label="Visualização do Dashboard"
            className="inline-grid grid-cols-2 sm:inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 w-full sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'mes_atual'}
              data-testid="dashboard-subtab-mes-atual"
              onClick={() => setSubTab('mes_atual')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors min-h-[40px] whitespace-nowrap ${
                subTab === 'mes_atual'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Mês Atual</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'evolucao'}
              data-testid="dashboard-subtab-evolucao"
              onClick={() => setSubTab('evolucao')}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors min-h-[40px] whitespace-nowrap ${
                subTab === 'evolucao'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Evolução</span>
            </button>
          </div>
        </div>

        {/* Month Selector & Consumo/Caixa Segmented Control */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          {subTab === 'mes_atual' && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => onChangeCompetencia(addMonthsToCompetencia(competencia, -1))}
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
                  onClick={() => onChangeCompetencia(addMonthsToCompetencia(competencia, 1))}
                  aria-label="Próximo mês"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={() => onChangeCompetencia(currentMonth)}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[40px] whitespace-nowrap shrink-0"
                >
                  Mês atual
                </button>
              )}
            </div>
          )}

          <ViewModeToggle
            viewMode={viewMode}
            onChange={onChangeViewMode}
            align={subTab === 'mes_atual' ? 'end' : 'start'}
          />
        </div>
      </div>

      {/* Active Sub-tab Panel */}
      {subTab === 'mes_atual' ? (
        <DashboardCurrentMonthTab
          lancamentos={lancamentos}
          competencia={competencia}
          viewMode={viewMode}
          isDark={isDark}
          chartTooltipStyle={chartTooltipStyle}
          chartTickColor={chartTickColor}
          onChangeCompetencia={onChangeCompetencia}
          onNavigateQuickAdd={onNavigateQuickAdd}
          onNavigateReconcile={onNavigateReconcile}
        />
      ) : (
        <DashboardEvolutionTab
          lancamentos={lancamentos}
          activeCompetencia={competencia}
          viewMode={viewMode}
          isDark={isDark}
          chartTickColor={chartTickColor}
          onNavigateQuickAdd={onNavigateQuickAdd}
        />
      )}
    </div>
  );
};
