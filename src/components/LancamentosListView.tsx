import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_CATEGORIAS_LIST,
  FORMAS_PAGAMENTO,
  getCategoriesForTipo,
  getSubcategoriesFor,
  type BankAccountConfig,
  type ConciliacaoStatus,
  type CreditCardConfig,
  type FormaPagamento,
  type InvoiceCardSummary,
  type InvoicePaymentRecord,
  type Lancamento,
  type OriginFilterValue,
  type TipoLancamento,
  type ViewMode,
} from '../types/finance';
import {
  addMonthsToCompetencia,
  calculateCompetenciaForLancamento,
  computeCardInvoiceSummary,
  computeStatementBalance,
  filterLancamentos,
  formatBRL,
  formatCompetenciaLabel,
  formatCompetenciaShort,
  formatDateBR,
  formatSignedBRL,
  getDefaultBankAccount,
  getEffectiveBankAccountForLancamento,
  getEffectiveCreditCardInvoiceCompetencia,
  getLancamentoPeriodMonth,
  isLancamentoIncludedInTotals,
  resolveCreditCard,
  validateExpenseDraft,
} from '../utils/finance';
import { InvoiceStatusBadge } from './InvoicePaymentModal';
import { ViewModeToggle } from './ViewModeToggle';

interface LancamentosListViewProps {
  lancamentos: Lancamento[];
  competencia: string;
  viewMode: ViewMode;
  showCaixaMode?: boolean;
  onChangeViewMode: (mode: ViewMode) => void;
  creditCards?: CreditCardConfig[];
  bankAccounts?: BankAccountConfig[];
  invoicePayments?: InvoicePaymentRecord[];
  lastSavedNotice?: {
    estabelecimento: string;
    competencia: string;
    dataCompra: string;
    tipo?: Lancamento['tipo'];
    formaPagamento?: Lancamento['formaPagamento'];
    cartaoId?: string;
    cartaoNome?: string;
    accountId?: string;
    accountNome?: string;
    count: number;
  } | null;
  onDismissLastSavedNotice?: () => void;
  onChangeCompetencia: (comp: string) => void;
  onUpdate: (id: string, patch: Partial<Omit<Lancamento, 'id'>>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNavigateQuickAdd: () => void;
}

const STATUS_META: Record<
  ConciliacaoStatus,
  { label: string; colorClass: string; Icon: React.FC<{ className?: string }> }
> = {
  conciliado: {
    label: 'Conciliado',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  pendente: {
    label: 'Pendente',
    colorClass: 'text-amber-700 dark:text-amber-400',
    Icon: Clock,
  },
  so_extrato: {
    label: 'Só extrato',
    colorClass: 'text-rose-700 dark:text-rose-400',
    Icon: AlertCircle,
  },
  em_analise: {
    label: 'Em análise',
    colorClass: 'text-amber-700 dark:text-amber-400',
    Icon: ShieldAlert,
  },
  estornado: {
    label: 'Estornado',
    colorClass: 'text-slate-500 dark:text-slate-400',
    Icon: RotateCcw,
  },
};

export const LancamentosListView: React.FC<LancamentosListViewProps> = ({
  lancamentos,
  competencia,
  viewMode,
  showCaixaMode = false,
  onChangeViewMode,
  creditCards = [],
  bankAccounts = [],
  invoicePayments = [],
  lastSavedNotice = null,
  onDismissLastSavedNotice,
  onChangeCompetencia,
  onUpdate,
  onDelete,
  onNavigateQuickAdd,
}) => {
  const [scope, setScope] = useState<'mes' | 'todos'>('mes');
  const [tipoFilter, setTipoFilter] = useState<TipoLancamento | 'todos'>('todos');
  const [originFilter, setOriginFilter] = useState<OriginFilterValue>('todas');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ConciliacaoStatus | 'todos'>('todos');
  const [categoryFilter, setCategoryFilter] = useState<string>('todas');

  const [editingItem, setEditingItem] = useState<Lancamento | null>(null);
  const [editErrors, setEditErrors] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingItem, setDeletingItem] = useState<Lancamento | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const defaultBankAccount = useMemo(
    () => getDefaultBankAccount(bankAccounts),
    [bankAccounts]
  );

  const filtered = useMemo(
    () =>
      filterLancamentos(lancamentos, {
        competencia: scope === 'mes' ? competencia : 'todos',
        viewMode,
        creditCards,
        bankAccounts,
        originFilter,
        tipo: tipoFilter,
        search,
        status: statusFilter,
        categoria: categoryFilter,
      }),
    [
      lancamentos,
      scope,
      competencia,
      viewMode,
      creditCards,
      bankAccounts,
      originFilter,
      tipoFilter,
      search,
      statusFilter,
      categoryFilter,
    ]
  );

  const noticeTargetMonth = lastSavedNotice
    ? getLancamentoPeriodMonth(lastSavedNotice, viewMode, creditCards)
    : null;

  const filteredBalance = useMemo(
    () =>
      computeStatementBalance(
        filtered
          .filter((item) => isLancamentoIncludedInTotals(item, viewMode))
          .map((item) => ({
            tipo: item.tipo === 'receita' ? 'receita' : 'despesa',
            valor: item.valor,
          }))
      ),
    [filtered, viewMode]
  );

  const filteredEmAnaliseTotal = useMemo(
    () =>
      Math.round(
        filtered
          .filter((item) => item.conciliado === 'em_analise' && item.tipo !== 'receita')
          .reduce((acc, item) => acc + item.valor, 0) * 100
      ) / 100,
    [filtered]
  );

  const creditInvoiceSummaryMap = useMemo(() => {
    const map = new Map<string, InvoiceCardSummary>();
    if (creditCards.length === 0) return map;

    for (const item of filtered) {
      if (item.tipo === 'receita' || item.formaPagamento !== 'Crédito') continue;
      const card = resolveCreditCard(creditCards, {
        cartaoId: item.cartaoId,
        cartaoNome: item.cartaoNome,
      });
      if (!card) continue;
      const effectiveComp = getEffectiveCreditCardInvoiceCompetencia(item, creditCards);
      if (!effectiveComp) continue;
      const key = `${card.id}__${effectiveComp}`;
      if (!map.has(key)) {
        map.set(
          key,
          computeCardInvoiceSummary({
            lancamentos,
            card,
            allCards: creditCards,
            competencia: effectiveComp,
            invoicePayments,
          })
        );
      }
    }
    return map;
  }, [filtered, lancamentos, creditCards, invoicePayments]);

  const filterCategoryOptions =
    tipoFilter === 'todos' ? ALL_CATEGORIAS_LIST : getCategoriesForTipo(tipoFilter);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;

    const errors = validateExpenseDraft(editingItem);
    if (errors.length > 0) {
      setEditErrors(errors);
      return;
    }

    setSavingEdit(true);
    try {
      const { id, ...rest } = editingItem;
      await onUpdate(id, rest);
      setEditingItem(null);
      setEditErrors([]);
    } catch (err) {
      setEditErrors([err instanceof Error ? err.message : 'Erro ao atualizar lançamento.']);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setDeletingBusy(true);
    try {
      await onDelete(deletingItem.id);
      setDeletingItem(null);
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header, Month Scope & Consumo/Caixa Toggle */}
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Lançamentos
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span data-testid="list-count-summary">
                {filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700 dark:text-emerald-400 font-mono font-medium">
                Recebido +{formatBRL(filteredBalance.totalEntradas)}
              </span>
              <span aria-hidden="true">·</span>
              <span
                data-testid="list-custos-summary"
                className="font-mono font-medium text-slate-800 dark:text-slate-200"
              >
                Custos {formatBRL(filteredBalance.totalSaidas)}
              </span>
              {viewMode === 'caixa' && filteredEmAnaliseTotal > 0 && (
                <span
                  data-testid="list-caixa-em-analise-note"
                  className="text-amber-700 dark:text-amber-400 font-medium"
                >
                  (inclui {formatBRL(filteredEmAnaliseTotal)} em análise)
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span
                data-testid="list-balanco-summary"
                className={`font-mono font-semibold ${
                  filteredBalance.balanco >= 0
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                Balanço {formatSignedBRL(filteredBalance.balanco)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Período exibido"
              className="inline-flex items-center rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1"
            >
              <button
                type="button"
                onClick={() => setScope('mes')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  scope === 'mes'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Por mês
              </button>
              <button
                type="button"
                onClick={() => setScope('todos')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  scope === 'todos'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Todos
              </button>
            </div>

            {scope === 'mes' && (
              <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => onChangeCompetencia(addMonthsToCompetencia(competencia, -1))}
                  aria-label="Mês anterior"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[126px] px-2 text-center text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {formatCompetenciaLabel(competencia)}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeCompetencia(addMonthsToCompetencia(competencia, 1))}
                  aria-label="Próximo mês"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>

        <ViewModeToggle
          viewMode={viewMode}
          onChange={onChangeViewMode}
          showToggle={showCaixaMode}
          align="start"
        />
      </div>

      {scope === 'mes' &&
        lastSavedNotice &&
        noticeTargetMonth &&
        noticeTargetMonth !== competencia && (
          <div
            role="status"
            data-testid="list-saved-other-month-banner"
            className="rounded-2xl border border-teal-200 dark:border-teal-900 bg-teal-50/90 dark:bg-teal-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-teal-900 dark:text-teal-200"
          >
            <p className="leading-relaxed">
              Seu último lançamento{' '}
              <strong className="font-semibold">"{lastSavedNotice.estabelecimento}"</strong> foi
              salvo em{' '}
              <strong className="font-semibold">
                {formatCompetenciaLabel(noticeTargetMonth)}
              </strong>
              .
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onChangeCompetencia(noticeTargetMonth);
                  onDismissLastSavedNotice?.();
                }}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap min-h-[34px]"
              >
                Ver {formatCompetenciaLabel(noticeTargetMonth)}
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope('todos');
                  onDismissLastSavedNotice?.();
                }}
                className="rounded-lg border border-teal-300 dark:border-teal-800 px-2.5 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-200 hover:bg-teal-100/70 dark:hover:bg-teal-900/40 transition-colors whitespace-nowrap min-h-[34px]"
              >
                Ver todos
              </button>
              {onDismissLastSavedNotice && (
                <button
                  type="button"
                  onClick={onDismissLastSavedNotice}
                  aria-label="Dispensar aviso"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-teal-700 dark:text-teal-300 hover:bg-teal-100/70 dark:hover:bg-teal-900/40"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

      {/* Filter Bar */}
      <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtrar por tipo de lançamento"
            className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1"
          >
            {(['todos', 'despesa', 'receita'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTipoFilter(t);
                  setCategoryFilter('todas');
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap min-h-[34px] ${
                  tipoFilter === t
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t === 'todos' ? 'Todos' : t === 'despesa' ? 'Despesas' : 'Recebimentos'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="lancamentos-search" className="sr-only">
              Buscar lançamentos
            </label>
            <input
              id="lancamentos-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar estabelecimento, conta, detalhe ou extrato..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[42px]"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="lancamentos-origin-filter" className="sr-only">
              Filtrar por conta ou cartão
            </label>
            <select
              id="lancamentos-origin-filter"
              data-testid="list-origin-filter"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as OriginFilterValue)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
            >
              <option value="todas">Todas as contas e cartões</option>
              {bankAccounts.length > 0 && (
                <optgroup label="Contas bancárias">
                  {bankAccounts.map((acc) => (
                    <option key={acc.id} value={`account:${acc.id}`}>
                      Conta · {acc.nome}
                    </option>
                  ))}
                </optgroup>
              )}
              {creditCards.length > 0 && (
                <optgroup label="Cartões de crédito">
                  {creditCards.map((card) => (
                    <option key={card.id} value={`card:${card.id}`}>
                      Cartão · {card.nome}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="lancamentos-categoria-filter" className="sr-only">
              Filtrar por categoria
            </label>
            <select
              id="lancamentos-categoria-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
            >
              <option value="todas">Todas as categorias</option>
              {filterCategoryOptions.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="lancamentos-status-filter" className="sr-only">
              Filtrar por conciliação
            </label>
            <select
              id="lancamentos-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ConciliacaoStatus | 'todos')}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
            >
              <option value="todos">Todos os status</option>
              <option value="pendente">Pendentes</option>
              <option value="conciliado">Conciliados</option>
              <option value="em_analise">Em análise</option>
              <option value="estornado">Estornados</option>
              <option value="so_extrato">Só no extrato</option>
            </select>
          </div>
        </div>
      </section>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Nenhum lançamento encontrado
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Ajuste os filtros ou registre um novo gasto pelo chat com IA.
          </p>
          <button
            type="button"
            onClick={onNavigateQuickAdd}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors min-h-[44px]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Novo lançamento</span>
          </button>
        </section>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3.5 pl-5 pr-3">Data</th>
                    <th className="py-3.5 px-3">Estabelecimento / Detalhe</th>
                    <th className="py-3.5 px-3">Categoria</th>
                    <th className="py-3.5 px-3">Pagamento</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-3 text-right">Valor</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                  {filtered.map((item) => {
                    const st = STATUS_META[item.conciliado] || STATUS_META.pendente;
                    const StatusIcon = st.Icon;
                    const isReceita = item.tipo === 'receita';
                    const isCreditExpense = !isReceita && item.formaPagamento === 'Crédito';
                    const effectiveInvoiceComp = isCreditExpense
                      ? getEffectiveCreditCardInvoiceCompetencia(item, creditCards) || item.competencia
                      : '';
                    const resolvedCard = isCreditExpense
                      ? resolveCreditCard(creditCards, {
                          cartaoId: item.cartaoId,
                          cartaoNome: item.cartaoNome,
                        })
                      : null;
                    const invoiceSummary =
                      isCreditExpense && resolvedCard && effectiveInvoiceComp
                        ? creditInvoiceSummaryMap.get(`${resolvedCard.id}__${effectiveInvoiceComp}`) || null
                        : null;
                    const effectiveAccount = !isCreditExpense
                      ? getEffectiveBankAccountForLancamento(item, bankAccounts)
                      : null;
                    const isEstornado = item.conciliado === 'estornado';
                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                          isEstornado ? 'opacity-70' : ''
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          <div>{formatDateBR(item.dataCompra)}</div>
                          {isCreditExpense && effectiveInvoiceComp && (
                            <div className="mt-1 flex items-center gap-1.5 font-sans">
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Fatura {formatCompetenciaShort(effectiveInvoiceComp)}
                              </span>
                              <InvoiceStatusBadge
                                status={invoiceSummary?.status || 'em_aberto'}
                                compact
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 max-w-[260px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isReceita && (
                              <ArrowDownLeft
                                className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <p
                              className={`font-medium truncate ${
                                isEstornado
                                  ? 'text-slate-500 dark:text-slate-400 line-through'
                                  : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {item.estabelecimento}
                            </p>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {isReceita ? 'Entrada · ' : ''}
                            {item.detalhe || 'Sem detalhe'}
                            {item.descricaoExtrato ? ` · Extrato: ${item.descricaoExtrato}` : ''}
                          </p>
                          {item.observacao && (
                            <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400 truncate">
                              Obs.: {item.observacao}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {item.categoria}
                          </span>
                          <span className="mx-1 text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span>{item.subcategoria}</span>
                        </td>
                        <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums">
                          <span>{item.formaPagamento}</span>
                          {isCreditExpense && item.cartaoNome && (
                            <>
                              <span className="mx-1 text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {item.cartaoNome}
                              </span>
                            </>
                          )}
                          {!isCreditExpense && effectiveAccount && (
                            <>
                              <span className="mx-1 text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                                <span
                                  className="h-2 w-2 rounded-xs shrink-0"
                                  style={{ backgroundColor: effectiveAccount.cor }}
                                  aria-hidden="true"
                                />
                                <span>{effectiveAccount.nome}</span>
                              </span>
                            </>
                          )}
                          {item.totalParcelas > 1 && (
                            <>
                              <span className="mx-1 text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono">
                                {item.parcelaAtual}/{item.totalParcelas}
                              </span>
                            </>
                          )}
                          {item.recorrente && (
                            <>
                              <span className="mx-1 text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span>Recorrente</span>
                            </>
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${st.colorClass}`}
                          >
                            <StatusIcon className="h-3.5 w-3.5 shrink-0" />
                            <span>{st.label}</span>
                          </span>
                        </td>
                        <td
                          className={`py-3.5 px-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                            isEstornado
                              ? 'text-slate-400 dark:text-slate-500 line-through'
                              : isReceita
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {isReceita ? `+${formatBRL(item.valor)}` : formatBRL(item.valor)}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingItem({ ...item });
                                setEditErrors([]);
                              }}
                              aria-label={`Editar '${item.estabelecimento}'`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingItem(item)}
                              aria-label={`Excluir '${item.estabelecimento}'`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-400 transition-colors"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Touch-First List Rows */}
          <div className="md:hidden rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {filtered.map((item) => {
              const st = STATUS_META[item.conciliado] || STATUS_META.pendente;
              const StatusIcon = st.Icon;
              const isReceita = item.tipo === 'receita';
              const isCreditExpense = !isReceita && item.formaPagamento === 'Crédito';
              const effectiveInvoiceComp = isCreditExpense
                ? getEffectiveCreditCardInvoiceCompetencia(item, creditCards) || item.competencia
                : '';
              const resolvedCard = isCreditExpense
                ? resolveCreditCard(creditCards, {
                    cartaoId: item.cartaoId,
                    cartaoNome: item.cartaoNome,
                  })
                : null;
              const invoiceSummary =
                isCreditExpense && resolvedCard && effectiveInvoiceComp
                  ? creditInvoiceSummaryMap.get(`${resolvedCard.id}__${effectiveInvoiceComp}`) || null
                  : null;
              const effectiveAccount = !isCreditExpense
                ? getEffectiveBankAccountForLancamento(item, bankAccounts)
                : null;
              const isEstornado = item.conciliado === 'estornado';
              return (
                <article
                  key={item.id}
                  className={`p-4 space-y-2 ${isEstornado ? 'opacity-70' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3
                        className={`text-sm font-semibold truncate ${
                          isEstornado
                            ? 'text-slate-500 dark:text-slate-400 line-through'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {item.estabelecimento}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {isReceita ? 'Entrada · ' : ''}
                        {item.detalhe || item.subcategoria}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                        isEstornado
                          ? 'text-slate-400 dark:text-slate-500 line-through'
                          : isReceita
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {isReceita ? `+${formatBRL(item.valor)}` : formatBRL(item.valor)}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0">
                      <span>{formatDateBR(item.dataCompra)}</span>
                      {isCreditExpense && effectiveInvoiceComp && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
                            Fatura {formatCompetenciaShort(effectiveInvoiceComp)}
                          </span>
                          <InvoiceStatusBadge
                            status={invoiceSummary?.status || 'em_aberto'}
                            compact
                          />
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{item.categoria}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.formaPagamento}</span>
                      {isCreditExpense && item.cartaoNome && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {item.cartaoNome}
                          </span>
                        </>
                      )}
                      {!isCreditExpense && effectiveAccount && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                            <span
                              className="h-2 w-2 rounded-xs shrink-0"
                              style={{ backgroundColor: effectiveAccount.cor }}
                              aria-hidden="true"
                            />
                            <span>{effectiveAccount.nome}</span>
                          </span>
                        </>
                      )}
                      {item.totalParcelas > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                            {item.parcelaAtual}/{item.totalParcelas}
                          </span>
                        </>
                      )}
                    </div>

                    <span className={`inline-flex items-center gap-1 shrink-0 font-medium ${st.colorClass}`}>
                      <StatusIcon className="h-3.5 w-3.5" />
                      <span>{st.label}</span>
                    </span>
                  </div>

                  {item.descricaoExtrato && (
                    <p className="text-[11px] font-mono text-slate-400 truncate">
                      Extrato: {item.descricaoExtrato}
                    </p>
                  )}
                  {item.observacao && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 truncate">
                      Obs.: {item.observacao}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingItem({ ...item });
                        setEditErrors([]);
                      }}
                      aria-label={`Editar '${item.estabelecimento}'`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 min-h-[38px]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingItem(item)}
                      aria-label={`Excluir '${item.estabelecimento}'`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 min-h-[38px]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* Edit Modal */}
      {editingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-lancamento-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 id="edit-lancamento-title" className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Editar lançamento
              </h2>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                aria-label="Fechar edição"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editErrors.length > 0 && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-1"
              >
                {editErrors.map((err) => (
                  <p key={err}>{err}</p>
                ))}
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3.5">
              <div
                role="group"
                aria-label="Tipo de lançamento"
                className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (editingItem.tipo === 'despesa') return;
                    const cats = getCategoriesForTipo('despesa');
                    const isCredit = editingItem.formaPagamento === 'Crédito';
                    const acc = !isCredit
                      ? getEffectiveBankAccountForLancamento(
                          { ...editingItem, tipo: 'despesa' },
                          bankAccounts
                        ) || defaultBankAccount
                      : null;
                    setEditingItem({
                      ...editingItem,
                      tipo: 'despesa',
                      categoria: cats[0],
                      subcategoria: getSubcategoriesFor('despesa', cats[0])[0] || 'Diversos',
                      accountId: acc?.id,
                      accountNome: acc?.nome,
                    });
                  }}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors min-h-[38px] ${
                    editingItem.tipo !== 'receita'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Despesa (Custo)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (editingItem.tipo === 'receita') return;
                    const firstCat = 'Pix Recebido';
                    const nextForma =
                      editingItem.formaPagamento === 'Crédito' ? 'Pix' : editingItem.formaPagamento;
                    const acc =
                      getEffectiveBankAccountForLancamento(
                        { ...editingItem, tipo: 'receita', formaPagamento: nextForma },
                        bankAccounts
                      ) || defaultBankAccount;
                    setEditingItem({
                      ...editingItem,
                      tipo: 'receita',
                      formaPagamento: nextForma,
                      categoria: firstCat,
                      subcategoria: getSubcategoriesFor('receita', firstCat)[0] || 'Diversos',
                      cartaoId: undefined,
                      cartaoNome: undefined,
                      accountId: acc?.id,
                      accountNome: acc?.nome,
                    });
                  }}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors min-h-[38px] ${
                    editingItem.tipo === 'receita'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Recebimento (Entrada)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="edit-estabelecimento" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {editingItem.tipo === 'receita' ? 'Origem / Pagador' : 'Estabelecimento'}
                  </label>
                  <input
                    id="edit-estabelecimento"
                    type="text"
                    value={editingItem.estabelecimento}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, estabelecimento: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-valor" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Valor (R$)
                  </label>
                  <input
                    id="edit-valor"
                    type="number"
                    step="0.01"
                    min="0"
                    value={editingItem.valor}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, valor: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm min-h-[42px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="edit-detalhe" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Detalhe
                  </label>
                  <input
                    id="edit-detalhe"
                    type="text"
                    value={editingItem.detalhe}
                    onChange={(e) => setEditingItem({ ...editingItem, detalhe: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-categoria" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Categoria
                  </label>
                  <select
                    id="edit-categoria"
                    value={editingItem.categoria}
                    onChange={(e) => {
                      const cat = e.target.value;
                      const defSub =
                        getSubcategoriesFor(
                          editingItem.tipo === 'receita' ? 'receita' : 'despesa',
                          cat
                        )[0] || 'Diversos';
                      setEditingItem({ ...editingItem, categoria: cat, subcategoria: defSub });
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  >
                    {getCategoriesForTipo(
                      editingItem.tipo === 'receita' ? 'receita' : 'despesa'
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-subcategoria" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Subcategoria
                  </label>
                  <input
                    id="edit-subcategoria"
                    type="text"
                    value={editingItem.subcategoria}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, subcategoria: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-data" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Data da compra
                  </label>
                  <input
                    id="edit-data"
                    type="date"
                    value={editingItem.dataCompra}
                    onChange={(e) => {
                      const nextData = e.target.value;
                      let nextCompetencia = editingItem.competencia;
                      if (/^\d{4}-\d{2}-\d{2}$/.test(nextData)) {
                        const card =
                          editingItem.tipo !== 'receita' && editingItem.formaPagamento === 'Crédito'
                            ? resolveCreditCard(creditCards, {
                                cartaoId: editingItem.cartaoId,
                                cartaoNome: editingItem.cartaoNome,
                              })
                            : null;
                        const baseComp = calculateCompetenciaForLancamento({
                          dataCompra: nextData,
                          formaPagamento: editingItem.formaPagamento,
                          tipo: editingItem.tipo,
                          card,
                        });
                        const totalParcelas = Math.max(1, Number(editingItem.totalParcelas) || 1);
                        const startParcela = Math.max(1, Number(editingItem.parcelaInicial) || 1);
                        const installmentOffset =
                          totalParcelas > 1
                            ? Math.max(0, (Number(editingItem.parcelaAtual) || 1) - startParcela)
                            : 0;
                        nextCompetencia = addMonthsToCompetencia(baseComp, installmentOffset);
                      }
                      setEditingItem({
                        ...editingItem,
                        dataCompra: nextData,
                        competencia: nextCompetencia,
                      });
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-competencia" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Competência
                  </label>
                  <input
                    id="edit-competencia"
                    type="month"
                    value={editingItem.competencia}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, competencia: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
                <div>
                  <label htmlFor="edit-pagamento" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Forma de pagamento
                  </label>
                  <select
                    id="edit-pagamento"
                    value={editingItem.formaPagamento}
                    onChange={(e) => {
                      const nextForma = e.target.value as FormaPagamento;
                      const isCredit = nextForma === 'Crédito' && editingItem.tipo !== 'receita';
                      const card = isCredit
                        ? creditCards.find((c) => c.id === editingItem.cartaoId) ||
                          creditCards.find((c) => c.padrao) ||
                          creditCards[0] ||
                          null
                        : null;
                      const acc = !isCredit
                        ? getEffectiveBankAccountForLancamento(
                            { ...editingItem, formaPagamento: nextForma },
                            bankAccounts
                          ) || defaultBankAccount
                        : null;
                      const baseComp = calculateCompetenciaForLancamento({
                        dataCompra: editingItem.dataCompra,
                        formaPagamento: nextForma,
                        tipo: editingItem.tipo,
                        card,
                      });
                      const totalParcelas = Math.max(1, Number(editingItem.totalParcelas) || 1);
                      const startParcela = Math.max(1, Number(editingItem.parcelaInicial) || 1);
                      const installmentOffset =
                        totalParcelas > 1
                          ? Math.max(0, (Number(editingItem.parcelaAtual) || 1) - startParcela)
                          : 0;
                      setEditingItem({
                        ...editingItem,
                        formaPagamento: nextForma,
                        cartaoId: card?.id,
                        cartaoNome: card?.nome,
                        accountId: acc?.id,
                        accountNome: acc?.nome,
                        competencia: addMonthsToCompetencia(baseComp, installmentOffset),
                      });
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  >
                    {FORMAS_PAGAMENTO.map((fp) => (
                      <option key={fp} value={fp}>
                        {fp}
                      </option>
                    ))}
                  </select>
                </div>
                {editingItem.tipo !== 'receita' &&
                  editingItem.formaPagamento === 'Crédito' &&
                  creditCards.length > 0 && (
                    <div>
                      <label htmlFor="edit-cartao" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Cartão de crédito
                      </label>
                      <select
                        id="edit-cartao"
                        value={editingItem.cartaoId || ''}
                        onChange={(e) => {
                          const card = creditCards.find((c) => c.id === e.target.value) || null;
                          const baseComp = calculateCompetenciaForLancamento({
                            dataCompra: editingItem.dataCompra,
                            formaPagamento: 'Crédito',
                            tipo: editingItem.tipo,
                            card,
                          });
                          const totalParcelas = Math.max(1, Number(editingItem.totalParcelas) || 1);
                          const startParcela = Math.max(1, Number(editingItem.parcelaInicial) || 1);
                          const installmentOffset =
                            totalParcelas > 1
                              ? Math.max(0, (Number(editingItem.parcelaAtual) || 1) - startParcela)
                              : 0;
                          setEditingItem({
                            ...editingItem,
                            cartaoId: card?.id,
                            cartaoNome: card?.nome,
                            accountId: undefined,
                            accountNome: undefined,
                            competencia: addMonthsToCompetencia(baseComp, installmentOffset),
                          });
                        }}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                      >
                        <option value="">Sem cartão</option>
                        {creditCards.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome} (fecha {String(c.diaFechamento).padStart(2, '0')} / vence{' '}
                            {String(c.diaVencimento).padStart(2, '0')})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                {(editingItem.tipo === 'receita' || editingItem.formaPagamento !== 'Crédito') &&
                  bankAccounts.length > 0 && (
                    <div>
                      <label htmlFor="edit-conta" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Conta bancária
                      </label>
                      <select
                        id="edit-conta"
                        data-testid="edit-conta-select"
                        value={
                          getEffectiveBankAccountForLancamento(editingItem, bankAccounts)?.id || ''
                        }
                        onChange={(e) => {
                          const acc = bankAccounts.find((a) => a.id === e.target.value) || null;
                          setEditingItem({
                            ...editingItem,
                            accountId: acc?.id,
                            accountNome: acc?.nome,
                            cartaoId: undefined,
                            cartaoNome: undefined,
                          });
                        }}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                      >
                        {bankAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.nome}
                            {acc.padrao ? ' (Principal)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                <div>
                  <label htmlFor="edit-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Conciliação
                  </label>
                  <select
                    id="edit-status"
                    value={editingItem.conciliado}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        conciliado: e.target.value as ConciliacaoStatus,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  >
                    <option value="pendente">Pendente</option>
                    <option value="conciliado">Conciliado</option>
                    <option value="em_analise">Em análise</option>
                    <option value="estornado">Estornado</option>
                    <option value="so_extrato">Só no extrato</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="edit-extrato" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Descrição do extrato (opcional)
                  </label>
                  <input
                    id="edit-extrato"
                    type="text"
                    value={editingItem.descricaoExtrato || ''}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        descricaoExtrato: e.target.value || undefined,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs min-h-[42px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="edit-observacao" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Observação / Protocolo (opcional)
                  </label>
                  <input
                    id="edit-observacao"
                    type="text"
                    value={editingItem.observacao || ''}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        observacao: e.target.value || undefined,
                      })
                    }
                    placeholder="Ex.: Protocolo #1234 — ligar no banco"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm min-h-[42px]"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingItem.recorrente}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, recorrente: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Gasto recorrente</span>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 min-h-[44px]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[44px]"
                >
                  {savingEdit ? 'Salvando...' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-lancamento-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <h2 id="delete-lancamento-title" className="font-display text-base font-bold text-slate-900 dark:text-white">
              Excluir lançamento?
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Tem certeza que deseja excluir{' '}
              <strong className="text-slate-900 dark:text-white">
                {deletingItem.estabelecimento}
              </strong>{' '}
              ({formatBRL(deletingItem.valor)})? Esta ação não pode ser desfeita.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingItem(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 min-h-[42px]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 min-h-[42px]"
              >
                {deletingBusy ? 'Excluindo...' : 'Excluir registro'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
