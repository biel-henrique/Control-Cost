import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Info, Loader2, X } from 'lucide-react';
import type { BankAccountConfig, TipoLancamento } from '../types/finance';
import { formatBRL, formatDateBR } from '../utils/finance';

interface AccountTransferModalProps {
  open: boolean;
  statementLine: {
    statementLineId: string;
    descricaoExtrato: string;
    dataCompra: string;
    valor: number;
    tipo: TipoLancamento;
  } | null;
  selectedAccount: BankAccountConfig | null;
  bankAccounts: BankAccountConfig[];
  initialCounterpartId: string;
  onClose: () => void;
  onConfirm: (params: {
    statementLineId: string;
    data: string;
    valor: number;
    tipoMovimento: 'saida' | 'entrada';
    origemAccount: BankAccountConfig;
    destinoAccount: BankAccountConfig | null;
    descricaoExtrato: string;
  }) => Promise<void>;
  onNavigateSettings: () => void;
}

const EXTERNAL_OWN_ACCOUNT_VALUE = '__outra_propria__';

export const AccountTransferModal: React.FC<AccountTransferModalProps> = ({
  open,
  statementLine,
  selectedAccount,
  bankAccounts,
  initialCounterpartId,
  onClose,
  onConfirm,
  onNavigateSettings,
}) => {
  const otherAccounts = useMemo(
    () => bankAccounts.filter((a) => a.id !== selectedAccount?.id),
    [bankAccounts, selectedAccount]
  );

  const [counterpartId, setCounterpartId] = useState<string>(
    initialCounterpartId || otherAccounts[0]?.id || EXTERNAL_OWN_ACCOUNT_VALUE
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const validInitial =
      initialCounterpartId && otherAccounts.some((a) => a.id === initialCounterpartId)
        ? initialCounterpartId
        : otherAccounts[0]?.id || EXTERNAL_OWN_ACCOUNT_VALUE;
    setCounterpartId(validInitial);
    setError(null);
  }, [open, initialCounterpartId, otherAccounts]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, saving, onClose]);

  if (!open || !statementLine || !selectedAccount) return null;

  const isReceita = statementLine.tipo === 'receita';
  const tipoMovimento: 'saida' | 'entrada' = isReceita ? 'entrada' : 'saida';
  const counterpartAccount =
    counterpartId === EXTERNAL_OWN_ACCOUNT_VALUE
      ? null
      : otherAccounts.find((a) => a.id === counterpartId) || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onConfirm({
        statementLineId: statementLine.statementLineId,
        data: statementLine.dataCompra,
        valor: statementLine.valor,
        tipoMovimento,
        origemAccount: selectedAccount,
        destinoAccount: counterpartAccount,
        descricaoExtrato: statementLine.descricaoExtrato,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao registrar transferência entre contas.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-transfer-title"
      data-testid="account-transfer-modal"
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
              <ArrowLeftRight
                className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0"
                aria-hidden="true"
              />
              <h3
                id="account-transfer-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white"
              >
                Transferência entre contas
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Registre a movimentação interna sem alterar receitas ou custos do mês
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Fechar transferência entre contas"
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
                {formatDateBR(statementLine.dataCompra)} ·{' '}
                {tipoMovimento === 'entrada'
                  ? `Entrada em ${selectedAccount.nome}`
                  : `Saída de ${selectedAccount.nome}`}
              </p>
            </div>
            <span
              className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                tipoMovimento === 'entrada'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {tipoMovimento === 'entrada' ? '+' : '-'}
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

          {/* Origin & Counterpart Account */}
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                {tipoMovimento === 'entrada' ? 'Conta que recebeu:' : 'Conta de origem:'}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                <span
                  className="h-2.5 w-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: selectedAccount.cor }}
                  aria-hidden="true"
                />
                <span>{selectedAccount.nome}</span>
              </span>
            </div>

            <div>
              <label
                htmlFor="transfer-counterpart-select"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {tipoMovimento === 'entrada'
                  ? 'Veio de qual conta sua?'
                  : 'Foi para qual conta sua?'}
              </label>
              <select
                id="transfer-counterpart-select"
                data-testid="transfer-counterpart-select"
                value={counterpartId}
                onChange={(e) => setCounterpartId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[42px]"
              >
                {otherAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.nome}
                  </option>
                ))}
                <option value={EXTERNAL_OWN_ACCOUNT_VALUE}>
                  Outra conta própria / Aplicação (não cadastrada)
                </option>
              </select>
              {otherAccounts.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateSettings();
                  }}
                  className="mt-1.5 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Cadastrar outras contas em Configurações
                </button>
              )}
            </div>
          </div>

          {/* Neutral balance guarantee */}
          <div className="rounded-xl border border-teal-200/80 dark:border-teal-900/70 bg-teal-50/50 dark:bg-teal-950/30 p-3 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
            <Info
              className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Transferências entre contas próprias não entram em{' '}
              <strong>Recebido no mês</strong> nem em <strong>Custos no mês</strong> — seu balanço mensal permanece exato.
            </p>
          </div>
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
          <button
            type="submit"
            disabled={saving}
            data-testid="transfer-confirm-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[44px]"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Confirmar transferência</span>
          </button>
        </div>
      </form>
    </div>
  );
};
