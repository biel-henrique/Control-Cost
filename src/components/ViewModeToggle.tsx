import React from 'react';
import type { ViewMode } from '../types/finance';

interface ViewModeToggleProps {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
  showToggle?: boolean;
  align?: 'start' | 'end';
  className?: string;
}

export const VIEW_MODE_SUBTITLES: Record<ViewMode, string> = {
  consumo: 'Entradas e débitos do mês · Crédito pelo fechamento da fatura',
  caixa: 'Crédito agrupado pelo mês de vencimento da fatura',
};

export const ViewModeToggle: React.FC<ViewModeToggleProps> = ({
  viewMode,
  onChange,
  showToggle = true,
  align = 'start',
  className = '',
}) => {
  const alignClasses = align === 'end' ? 'items-start sm:items-end' : 'items-start';

  return (
    <div className={`flex flex-col gap-1 max-w-full ${alignClasses} ${className}`}>
      {showToggle && (
        <div
          role="group"
          aria-label="Modo de visualização financeira"
          data-testid="view-mode-toggle"
          className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700/80 bg-slate-100/90 dark:bg-slate-800/90 p-0.5 max-w-full"
        >
          <button
            type="button"
            onClick={() => onChange('consumo')}
            aria-pressed={viewMode === 'consumo'}
            data-testid="view-mode-consumo"
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all min-h-[34px] whitespace-nowrap ${
              viewMode === 'consumo'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Consumo
          </button>
          <button
            type="button"
            onClick={() => onChange('caixa')}
            aria-pressed={viewMode === 'caixa'}
            data-testid="view-mode-caixa"
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all min-h-[34px] whitespace-nowrap ${
              viewMode === 'caixa'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Caixa
          </button>
        </div>
      )}
      <p
        data-testid="view-mode-subtitle"
        className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug"
      >
        {VIEW_MODE_SUBTITLES[viewMode]}
      </p>
    </div>
  );
};
