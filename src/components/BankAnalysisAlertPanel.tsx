import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RotateCcw,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  getCategoriesForTipo,
  getSubcategoriesFor,
  type Lancamento,
  type TipoLancamento,
} from '../types/finance';
import { buildBankDisputeMessage, formatBRL, formatDateBR, roundCents } from '../utils/finance';

interface BankAnalysisAlertPanelProps {
  lancamentos: Lancamento[];
  onUpdateLancamento: (id: string, patch: Partial<Omit<Lancamento, 'id'>>) => Promise<void>;
}

interface QuickConfirmDraft {
  estabelecimento: string;
  categoria: string;
  subcategoria: string;
}

export const BankAnalysisAlertPanel: React.FC<BankAnalysisAlertPanelProps> = ({
  lancamentos,
  onUpdateLancamento,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [confirmDraft, setConfirmDraft] = useState<QuickConfirmDraft | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const pendingAnalysisItems = useMemo(
    () =>
      lancamentos
        .filter((l) => l.conciliado === 'em_analise')
        .sort((a, b) => {
          if (b.dataCompra !== a.dataCompra) return b.dataCompra.localeCompare(a.dataCompra);
          return b.criadoEm.localeCompare(a.criadoEm);
        }),
    [lancamentos]
  );

  const totalUnderAnalysis = useMemo(
    () => roundCents(pendingAnalysisItems.reduce((sum, item) => sum + item.valor, 0)),
    [pendingAnalysisItems]
  );

  if (pendingAnalysisItems.length === 0) return null;

  const getNoteValue = (item: Lancamento) =>
    noteDrafts[item.id] !== undefined ? noteDrafts[item.id] : item.observacao || '';

  const handleSaveNote = async (item: Lancamento) => {
    const nextNote = getNoteValue(item).trim();
    setBusyId(item.id);
    try {
      await onUpdateLancamento(item.id, {
        observacao: nextNote || '',
      });
      setNoteDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleStartConfirmMine = (item: Lancamento) => {
    if (confirmingId === item.id) {
      setConfirmingId(null);
      setConfirmDraft(null);
      return;
    }
    const tipo: TipoLancamento = item.tipo === 'receita' ? 'receita' : 'despesa';
    const validCats = getCategoriesForTipo(tipo);
    const defaultCat = validCats.includes(item.categoria) ? item.categoria : validCats[0];
    const defaultSub =
      item.subcategoria || getSubcategoriesFor(tipo, defaultCat)[0] || 'Diversos';

    setConfirmingId(item.id);
    setConfirmDraft({
      estabelecimento: item.estabelecimento || item.descricaoExtrato || '',
      categoria: defaultCat,
      subcategoria: defaultSub,
    });
  };

  const handleConfirmMine = async (item: Lancamento) => {
    if (!confirmDraft) return;
    const nextNote = getNoteValue(item).trim();
    setBusyId(item.id);
    try {
      await onUpdateLancamento(item.id, {
        estabelecimento: confirmDraft.estabelecimento.trim() || item.descricaoExtrato || item.estabelecimento,
        categoria: confirmDraft.categoria,
        subcategoria: confirmDraft.subcategoria.trim() || 'Diversos',
        conciliado: 'conciliado',
        observacao: nextNote || '',
      });
      setConfirmingId(null);
      setConfirmDraft(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkRefunded = async (item: Lancamento) => {
    const nextNote = getNoteValue(item).trim();
    setBusyId(item.id);
    try {
      await onUpdateLancamento(item.id, {
        conciliado: 'estornado',
        observacao: nextNote || '',
      });
      if (confirmingId === item.id) {
        setConfirmingId(null);
        setConfirmDraft(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyDispute = async (item: Lancamento) => {
    const message = buildBankDisputeMessage({
      ...item,
      observacao: getNoteValue(item).trim() || item.observacao,
    });
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(message);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = message;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === item.id ? null : curr));
      }, 2200);
    }
  };

  return (
    <section
      data-testid="bank-analysis-alert-card"
      className="rounded-2xl border border-amber-300/90 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/35 overflow-hidden"
    >
      <button
        type="button"
        data-testid="bank-analysis-alert-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 sm:px-5 text-left hover:bg-amber-100/60 dark:hover:bg-amber-900/25 transition-colors min-h-[52px]"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-amber-950 dark:text-amber-100 tabular-nums">
              {pendingAnalysisItems.length}{' '}
              {pendingAnalysisItems.length === 1 ? 'item aguardando' : 'itens aguardando'} análise
              com o banco ·{' '}
              <span className="font-mono font-bold">{formatBRL(totalUnderAnalysis)}</span>
            </p>
            <p className="text-[11px] sm:text-xs text-amber-800/80 dark:text-amber-300/80 truncate">
              Toque para acompanhar protocolos e marcar como reconhecido ou estornado
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 dark:text-amber-300 shrink-0">
          <span className="hidden sm:inline">{expanded ? 'Ocultar' : 'Ver itens'}</span>
          {expanded ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded && (
        <div
          data-testid="bank-analysis-items-list"
          className="border-t border-amber-200/90 dark:border-amber-800/70 bg-white/95 dark:bg-slate-900/95 divide-y divide-slate-100 dark:divide-slate-800"
        >
          {pendingAnalysisItems.map((item) => {
            const isBusy = busyId === item.id;
            const noteVal = getNoteValue(item);
            const noteDirty = noteVal.trim() !== (item.observacao || '').trim();
            const isConfirming = confirmingId === item.id && confirmDraft !== null;
            const tipo: TipoLancamento = item.tipo === 'receita' ? 'receita' : 'despesa';
            const catOptions = getCategoriesForTipo(tipo);
            const subOptions = confirmDraft
              ? getSubcategoriesFor(tipo, confirmDraft.categoria)
              : [];

            return (
              <div
                key={item.id}
                data-testid={`bank-analysis-item-${item.id}`}
                className="p-4 sm:px-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-white break-words">
                      {item.descricaoExtrato || item.estabelecimento}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatDateBR(item.dataCompra)} · {item.formaPagamento}
                      {item.cartaoNome ? ` · ${item.cartaoNome}` : ''}
                      {!item.cartaoNome && item.accountNome ? ` · ${item.accountNome}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-semibold text-amber-800 dark:text-amber-300 tabular-nums shrink-0">
                    {formatBRL(item.valor)}
                  </span>
                </div>

                {/* Editable Observação / Protocolo */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <label htmlFor={`obs-${item.id}`} className="sr-only">
                    Observação ou protocolo para {item.descricaoExtrato || item.estabelecimento}
                  </label>
                  <input
                    id={`obs-${item.id}`}
                    data-testid={`bank-analysis-note-${item.id}`}
                    type="text"
                    value={noteVal}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && noteDirty && !isBusy) {
                        e.preventDefault();
                        handleSaveNote(item);
                      }
                    }}
                    placeholder="Observação / Protocolo (ex.: Protocolo #1234 — ligar no banco)"
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-amber-500 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[38px]"
                  />
                  {noteDirty && (
                    <button
                      type="button"
                      disabled={isBusy}
                      data-testid={`save-note-${item.id}`}
                      onClick={() => handleSaveNote(item)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-3 py-2 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors min-h-[38px] whitespace-nowrap shrink-0"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Salvar nota</span>
                    </button>
                  )}
                </div>

                {/* Two Resolution Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    data-testid={`resolve-mine-${item.id}`}
                    onClick={() => handleStartConfirmMine(item)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors min-h-[38px] whitespace-nowrap ${
                      isConfirming
                        ? 'bg-teal-700 text-white'
                        : 'border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Era meu mesmo</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    data-testid={`resolve-refunded-${item.id}`}
                    onClick={() => handleMarkRefunded(item)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors min-h-[38px] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Estornado / Fraudado</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`copy-dispute-${item.id}`}
                    onClick={() => void handleCopyDispute(item)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[38px] whitespace-nowrap"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                        <span>Texto copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copiar contestação</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Inline Quick Classification for "Era meu mesmo" */}
                {isConfirming && confirmDraft && (
                  <div
                    data-testid={`resolve-mine-form-${item.id}`}
                    className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2.5"
                  >
                    <p className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                      Classifique para converter em Conciliado:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        aria-label="Descrição amigável"
                        value={confirmDraft.estabelecimento}
                        onChange={(e) =>
                          setConfirmDraft({ ...confirmDraft, estabelecimento: e.target.value })
                        }
                        placeholder="Descrição amigável"
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                      />
                      <select
                        aria-label="Categoria"
                        value={confirmDraft.categoria}
                        onChange={(e) => {
                          const cat = e.target.value;
                          const defSub = getSubcategoriesFor(tipo, cat)[0] || 'Diversos';
                          setConfirmDraft({
                            ...confirmDraft,
                            categoria: cat,
                            subcategoria: defSub,
                          });
                        }}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                      >
                        {catOptions.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Subcategoria"
                        value={
                          subOptions.includes(confirmDraft.subcategoria)
                            ? confirmDraft.subcategoria
                            : subOptions[0] || 'Diversos'
                        }
                        onChange={(e) =>
                          setConfirmDraft({ ...confirmDraft, subcategoria: e.target.value })
                        }
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                      >
                        {subOptions.map((sub) => (
                          <option key={sub} value={sub}>
                            {sub}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingId(null);
                          setConfirmDraft(null);
                        }}
                        className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        data-testid={`confirm-mine-submit-${item.id}`}
                        onClick={() => handleConfirmMine(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[36px]"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Confirmar como Conciliado</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
