import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CircleDashed,
  Clock,
  CreditCard,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CreditCardConfig,
  InvoiceCardSummary,
  InvoicePaymentRecord,
  InvoiceStatus,
  Lancamento,
} from '../types/finance';
import {
  addMonthsToCompetencia,
  computeCardInvoiceSummary,
  formatBRL,
  formatCompetenciaLabel,
  formatCompetenciaShort,
  formatDateBR,
  roundCents,
} from '../utils/finance';

export const InvoiceStatusBadge: React.FC<{
  status: InvoiceStatus;
  compact?: boolean;
}> = ({ status, compact = false }) => {
  if (status === 'paga') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/60 font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
      >
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Paga</span>
      </span>
    );
  }

  if (status === 'parcial') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-amber-200 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/60 font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
      >
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Parcial</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <CircleDashed className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Em aberto</span>
    </span>
  );
};

interface InvoiceStatusDetailModalProps {
  summary: InvoiceCardSummary | null;
  onClose: () => void;
  onUndoInvoicePayment: (paymentId: string, entryId?: string) => Promise<void>;
  onNavigateReconcile?: () => void;
}

export const InvoiceStatusDetailModal: React.FC<InvoiceStatusDetailModalProps> = ({
  summary,
  onClose,
  onUndoInvoicePayment,
  onNavigateReconcile,
}) => {
  const [confirmingUndoAll, setConfirmingUndoAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmingUndoAll(false);
    setError(null);
  }, [summary?.card.id, summary?.competencia]);

  useEffect(() => {
    if (!summary) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [summary, busy, onClose]);

  if (!summary) return null;

  const { card, competencia, totalFatura, valorPago, restante, status, lancamentosCount, paymentRecord } =
    summary;
  const pagamentos = paymentRecord?.pagamentos || [];

  const handleUndoAll = async () => {
    if (!paymentRecord) return;
    setBusy(true);
    setError(null);
    try {
      await onUndoInvoicePayment(paymentRecord.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível desfazer a quitação.');
    } finally {
      setBusy(false);
    }
  };

  const handleUndoSingleEntry = async (entryId: string) => {
    if (!paymentRecord) return;
    setBusy(true);
    setError(null);
    try {
      await onUndoInvoicePayment(paymentRecord.id, entryId);
      if (pagamentos.length <= 1) {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover o pagamento.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-detail-title"
      data-testid="invoice-detail-modal"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="flex items-start justify-between gap-3 px-5 pt-4 sm:pt-5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CreditCard className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h3
                id="invoice-detail-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white truncate"
              >
                {card.nome} · Fatura {formatCompetenciaShort(competencia)}
              </h3>
              <InvoiceStatusBadge status={status} />
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Vencimento dia {String(card.diaVencimento).padStart(2, '0')} · {lancamentosCount}{' '}
              {lancamentosCount === 1 ? 'lançamento no mês' : 'lançamentos no mês'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Fechar detalhes da fatura"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-800 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {/* Totals Grid */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-3 py-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Total da fatura</p>
              <p
                data-testid="invoice-detail-total"
                className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums"
              >
                {formatBRL(totalFatura)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-3 py-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Total pago</p>
              <p
                data-testid="invoice-detail-paid"
                className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                  valorPago > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {formatBRL(valorPago)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-3 py-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Restante</p>
              <p
                data-testid="invoice-detail-remaining"
                className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                  status === 'parcial'
                    ? 'text-amber-700 dark:text-amber-300'
                    : status === 'paga'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {formatBRL(restante)}
              </p>
            </div>
          </div>

          {status === 'parcial' && (
            <div className="rounded-xl border border-amber-200/90 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 tabular-nums">
              Pago <strong>{formatBRL(valorPago)}</strong> de{' '}
              <strong>{formatBRL(totalFatura)}</strong> · Restam{' '}
              <strong>{formatBRL(restante)}</strong>
            </div>
          )}

          {/* Linked Payments History */}
          {paymentRecord ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Pagamentos vinculados do extrato ({pagamentos.length || 1})
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                {(pagamentos.length > 0
                  ? pagamentos
                  : [
                      {
                        id: 'single',
                        valor: paymentRecord.valorPago,
                        dataPagamento: paymentRecord.dataPagamento,
                        descricaoExtrato: paymentRecord.descricaoExtrato,
                        registradoEm: paymentRecord.updatedAt,
                      },
                    ]
                ).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-slate-900/80"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {entry.descricaoExtrato || 'Pagamento de fatura'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatDateBR(entry.dataPagamento)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatBRL(entry.valor)}
                      </span>
                      {pagamentos.length > 1 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUndoSingleEntry(entry.id)}
                          aria-label={`Remover pagamento ${entry.descricaoExtrato}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Vinculado apenas para controle de quitação da fatura — nenhuma despesa duplicada foi lançada.
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-4 py-4 text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p>
                Nenhum pagamento do extrato vinculado a esta fatura em {formatCompetenciaLabel(competencia)}.
              </p>
              <p>
                Ao importar o <strong>Extrato da Conta</strong> na aba Conciliação, use a ação{' '}
                <strong>Quitar fatura</strong> na linha correspondente ao pagamento do cartão.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
          {paymentRecord ? (
            confirmingUndoAll ? (
              <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-start">
                <button
                  type="button"
                  disabled={busy}
                  data-testid="confirm-undo-invoice-btn"
                  onClick={() => void handleUndoAll()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-60 min-h-[40px]"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Confirmar desfazimento</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmingUndoAll(false)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 min-h-[40px]"
                >
                  Manter
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                data-testid="undo-invoice-payment-btn"
                onClick={() => setConfirmingUndoAll(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 min-h-[40px]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Desfazer quitação</span>
              </button>
            )
          ) : onNavigateReconcile ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateReconcile();
              }}
              className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 min-h-[40px]"
            >
              Ir para Conciliação
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] ml-auto"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};

interface QuitarFaturaSheetProps {
  open: boolean;
  statementLine: {
    statementLineId: string;
    descricaoExtrato: string;
    dataCompra: string;
    valor: number;
  } | null;
  initialCardId: string;
  initialCompetencia: string;
  creditCards: CreditCardConfig[];
  lancamentos: Lancamento[];
  invoicePayments: InvoicePaymentRecord[];
  onClose: () => void;
  onConfirm: (params: {
    statementLineId: string;
    card: CreditCardConfig;
    competencia: string;
    valor: number;
    dataPagamento: string;
    descricaoExtrato: string;
  }) => Promise<void>;
  onNavigateSettings: () => void;
}

export const QuitarFaturaSheet: React.FC<QuitarFaturaSheetProps> = ({
  open,
  statementLine,
  initialCardId,
  initialCompetencia,
  creditCards,
  lancamentos,
  invoicePayments,
  onClose,
  onConfirm,
  onNavigateSettings,
}) => {
  const [cardId, setCardId] = useState(initialCardId);
  const [targetCompetencia, setTargetCompetencia] = useState(initialCompetencia);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCardId(initialCardId || creditCards[0]?.id || '');
    setTargetCompetencia(initialCompetencia);
    setError(null);
  }, [open, initialCardId, initialCompetencia, creditCards]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, saving, onClose]);

  const monthOptions = useMemo(() => {
    const base = /^\d{4}-\d{2}$/.test(initialCompetencia)
      ? initialCompetencia
      : addMonthsToCompetencia(new Date().toISOString().slice(0, 7), 0);
    return [-3, -2, -1, 0, 1, 2, 3].map((offset) => {
      const comp = addMonthsToCompetencia(base, offset);
      return {
        value: comp,
        label: `Fatura ${formatCompetenciaLabel(comp)}`,
      };
    });
  }, [initialCompetencia]);

  const selectedCard = useMemo(
    () => creditCards.find((c) => c.id === cardId) || creditCards[0] || null,
    [creditCards, cardId]
  );

  const currentSummary = useMemo(() => {
    if (!selectedCard) return null;
    return computeCardInvoiceSummary({
      lancamentos,
      card: selectedCard,
      allCards: creditCards,
      competencia: targetCompetencia,
      invoicePayments,
    });
  }, [selectedCard, creditCards, lancamentos, targetCompetencia, invoicePayments]);

  const projectedAfter = useMemo(() => {
    if (!currentSummary || !statementLine) return null;
    const nextPaid = roundCents(currentSummary.valorPago + statementLine.valor);
    const total = currentSummary.totalFatura;
    const isPaidFull = total <= 0 || nextPaid >= total - 0.05;
    const nextRemaining = isPaidFull ? 0 : Math.max(0, roundCents(total - nextPaid));
    return {
      nextPaid,
      nextStatus: isPaidFull ? ('paga' as const) : ('parcial' as const),
      nextRemaining,
    };
  }, [currentSummary, statementLine]);

  if (!open || !statementLine) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCard) {
      setError('Selecione um cartão cadastrado para vincular a quitação.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onConfirm({
        statementLineId: statementLine.statementLineId,
        card: selectedCard,
        competencia: targetCompetencia,
        valor: statementLine.valor,
        dataPagamento: statementLine.dataCompra,
        descricaoExtrato: statementLine.descricaoExtrato,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar quitação da fatura.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quitar-fatura-title"
      data-testid="quitar-fatura-sheet"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden flex justify-center pt-2.5 pb-1" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        <div className="flex items-start justify-between gap-3 px-5 pt-4 sm:pt-5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h3
                id="quitar-fatura-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white"
              >
                Quitar fatura de cartão
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Vincule este pagamento do extrato à fatura correspondente sem duplicar despesas
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Fechar seletor de quitação"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-white shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Statement line summary */}
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
                {statementLine.descricaoExtrato}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                Pago em {formatDateBR(statementLine.dataCompra)}
              </p>
            </div>
            <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
              {formatBRL(statementLine.valor)}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-800 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {creditCards.length === 0 ? (
            <div className="rounded-xl border border-dashed border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-2.5">
              <p>
                Você ainda não tem cartões cadastrados. Cadastre seu cartão em Configurações para vincular o pagamento da fatura.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateSettings();
                }}
                className="rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 min-h-[38px]"
              >
                Cadastrar cartão em Configurações
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="quitar-card-select"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Cartão cadastrado
                  </label>
                  <select
                    id="quitar-card-select"
                    data-testid="quitar-fatura-card-select"
                    value={selectedCard?.id || ''}
                    onChange={(e) => setCardId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[42px]"
                  >
                    {creditCards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome} (vence dia {String(c.diaVencimento).padStart(2, '0')})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="quitar-month-select"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Mês de vencimento da fatura
                  </label>
                  <select
                    id="quitar-month-select"
                    data-testid="quitar-fatura-month-select"
                    value={targetCompetencia}
                    onChange={(e) => setTargetCompetencia(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[42px]"
                  >
                    {monthOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Live Preview of Invoice Status */}
              {currentSummary && projectedAfter && (
                <div
                  data-testid="quitar-fatura-preview"
                  className="rounded-xl border border-teal-200/80 dark:border-teal-900/70 bg-teal-50/50 dark:bg-teal-950/30 p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Total da fatura ({formatCompetenciaShort(targetCompetencia)}):
                    </span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatBRL(currentSummary.totalFatura)}
                    </span>
                  </div>
                  {currentSummary.valorPago > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">Já registrado:</span>
                      <span className="font-mono font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        {formatBRL(currentSummary.valorPago)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-teal-200/70 dark:border-teal-900/60">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Status após confirmar:
                    </span>
                    <div className="flex items-center gap-2">
                      <InvoiceStatusBadge status={projectedAfter.nextStatus} />
                    </div>
                  </div>
                  {projectedAfter.nextStatus === 'parcial' && currentSummary.totalFatura > 0 && (
                    <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300 tabular-nums">
                      Pago {formatBRL(projectedAfter.nextPaid)} de{' '}
                      {formatBRL(currentSummary.totalFatura)} · Restam{' '}
                      {formatBRL(projectedAfter.nextRemaining)}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Nenhuma despesa duplicada será criada — as compras individuais do cartão permanecem intactas.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px]"
          >
            Cancelar
          </button>
          {creditCards.length > 0 && (
            <button
              type="submit"
              disabled={saving || !selectedCard}
              data-testid="quitar-fatura-confirm-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[44px]"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Confirmar quitação</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
