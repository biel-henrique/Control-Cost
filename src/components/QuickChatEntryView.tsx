import React, { useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  FORMAS_PAGAMENTO,
  getCategoriesForTipo,
  getSubcategoriesFor,
  type FormaPagamento,
  type Lancamento,
  type ParsedExpenseDraft,
  type TipoLancamento,
} from '../types/finance';
import {
  expandInstallments,
  formatBRL,
  formatCompetenciaShort,
  getCurrentCompetencia,
  getTodayISO,
  parseBrazilianCurrency,
  validateExpenseDraft,
} from '../utils/finance';
import { parseExpenseWithAI } from '../lib/aiClient';

interface QuickChatEntryViewProps {
  competencia: string;
  userApiKey: string;
  onSaveEntries: (entries: Omit<Lancamento, 'id'>[]) => Promise<void>;
  onNavigateList: () => void;
  onNavigateSettings: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
}

const EXAMPLE_PROMPTS = [
  '38,50 almoço no crédito',
  '300 tênis na Centauro em 3x no crédito',
  'Salário 6800 caiu hoje na transferência',
  'Recebi 650 no Pix de freelance',
];

function createEmptyDraft(
  defaultCompetencia: string,
  tipo: TipoLancamento = 'despesa'
): ParsedExpenseDraft {
  return {
    tipo,
    dataCompra: getTodayISO(),
    competencia: defaultCompetencia || getCurrentCompetencia(),
    estabelecimento: '',
    detalhe: '',
    categoria: tipo === 'receita' ? 'Pix Recebido' : 'Alimentação',
    subcategoria: tipo === 'receita' ? 'Transferência Pessoal' : 'Restaurantes',
    formaPagamento: tipo === 'receita' ? 'Pix' : 'Crédito',
    parcelaAtual: 1,
    totalParcelas: 1,
    valor: 0,
    valorEhTotal: true,
    recorrente: false,
    conciliado: 'pendente',
  };
}

export const QuickChatEntryView: React.FC<QuickChatEntryViewProps> = ({
  competencia,
  userApiKey,
  onSaveEntries,
  onNavigateList,
  onNavigateSettings,
}) => {
  const [mode, setMode] = useState<'chat' | 'manual'>('chat');
  const [promptInput, setPromptInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Descreva um gasto ou recebimento em linguagem natural (ex.: "300 tênis na Centauro em 3x", "Salário 6800" ou "Recebi 650 no Pix") e eu preparo o lançamento estruturado para sua confirmação.',
    },
  ]);

  const [draft, setDraft] = useState<ParsedExpenseDraft | null>(null);
  const [manualDraft, setManualDraft] = useState<ParsedExpenseDraft>(() =>
    createEmptyDraft(competencia)
  );
  const [manualValorText, setManualValorText] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const activeDraft = mode === 'chat' ? draft : manualDraft;

  const previewInstallments = useMemo(() => {
    if (!activeDraft) return [];
    if (!activeDraft.valor || activeDraft.valor <= 0) return [];
    return expandInstallments(activeDraft, {
      treatValorAsTotal: activeDraft.valorEhTotal ?? activeDraft.totalParcelas > 1,
    });
  }, [activeDraft]);

  const handleAnalyze = async (customText?: string) => {
    const textToSend = (customText ?? promptInput).trim();
    if (!textToSend || analyzing) return;

    setFormErrors([]);
    setPromptInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', text: textToSend },
    ]);
    setAnalyzing(true);

    try {
      const extracted = await parseExpenseWithAI({
        text: textToSend,
        referenceDate: getTodayISO(),
        defaultCompetencia: competencia,
        apiKey: userApiKey,
      });
      setDraft(extracted);
      const tipoLabel = extracted.tipo === 'receita' ? 'recebimento' : 'despesa';
      const parcelasInfo =
        extracted.totalParcelas > 1
          ? ` em ${extracted.totalParcelas}x`
          : '';
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: `Extraí ${tipoLabel} "${extracted.estabelecimento}" (${extracted.categoria} / ${extracted.subcategoria}) no valor de ${formatBRL(extracted.valor)}${parcelasInfo}. Revise a prévia abaixo e confirme para salvar.`,
        },
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao analisar com Gemini.';
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'error', text: msg },
      ]);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleConfirmSave = async () => {
    const target = mode === 'chat' ? draft : manualDraft;
    if (!target) return;

    const errors = validateExpenseDraft(target);
    if (errors.length > 0) {
      setFormErrors(errors);
      return;
    }

    setFormErrors([]);
    setSaving(true);
    try {
      const entries = expandInstallments(target, {
        treatValorAsTotal: target.valorEhTotal ?? target.totalParcelas > 1,
      });
      await onSaveEntries(entries);

      if (mode === 'chat') {
        setDraft(null);
        setMessages((prev) => [
          ...prev,
          {
            id: `saved_${Date.now()}`,
            role: 'assistant',
            text:
              entries.length > 1
                ? `${entries.length} parcelas de "${target.estabelecimento}" salvas com sucesso para os próximos meses.`
                : `Lançamento "${target.estabelecimento}" (${formatBRL(entries[0].valor)}) salvo com sucesso.`,
          },
        ]);
      } else {
        setManualDraft(createEmptyDraft(competencia));
        setManualValorText('');
        setMessages((prev) => [
          ...prev,
          {
            id: `saved_m_${Date.now()}`,
            role: 'assistant',
            text:
              entries.length > 1
                ? `${entries.length} parcelas de "${target.estabelecimento}" salvas com sucesso.`
                : `Lançamento "${target.estabelecimento}" salvo com sucesso.`,
          },
        ]);
        setMode('chat');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar lançamento.';
      setFormErrors([msg]);
    } finally {
      setSaving(false);
    }
  };

  const updateActiveDraft = (patch: Partial<ParsedExpenseDraft>) => {
    setFormErrors([]);
    if (mode === 'chat') {
      setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    } else {
      setManualDraft((prev) => ({ ...prev, ...patch }));
    }
  };

  const activeTipo: TipoLancamento = activeDraft?.tipo === 'receita' ? 'receita' : 'despesa';
  const subcategoriesForCurrent = getSubcategoriesFor(
    activeTipo,
    activeDraft?.categoria || (activeTipo === 'receita' ? 'Pix Recebido' : 'Alimentação')
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Lançamento Rápido
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Digite como você fala ou preencha manualmente com parcelamento automático
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Modo de lançamento"
          className="inline-flex items-center rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1 self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'chat'}
            onClick={() => {
              setMode('chat');
              setFormErrors([]);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap min-h-[38px] ${
              mode === 'chat'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Chat IA (Gemini)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual'}
            onClick={() => {
              setMode('manual');
              setFormErrors([]);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap min-h-[38px] ${
              mode === 'manual'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Manual</span>
          </button>
        </div>
      </div>

      {mode === 'chat' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Chat Conversation Column */}
          <section className="lg:col-span-6 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between overflow-hidden">
            <div className="p-4 sm:p-5 space-y-3.5 max-h-[380px] overflow-y-auto">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-teal-700 text-white rounded-br-sm'
                        : m.role === 'error'
                        ? 'border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 rounded-bl-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm'
                    }`}
                  >
                    <p>{m.text}</p>
                    {m.role === 'error' && m.text.includes('Configurações') && (
                      <button
                        type="button"
                        onClick={onNavigateSettings}
                        className="mt-2 text-xs font-semibold underline"
                      >
                        Abrir Configurações
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {analyzing && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700 dark:text-teal-400" />
                  <span>Analisando gasto com Gemini...</span>
                </div>
              )}
            </div>

            {/* Quick example buttons */}
            <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-3 bg-slate-50/70 dark:bg-slate-950/40">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">Exemplos rápidos:</p>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLE_PROMPTS.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    disabled={analyzing}
                    onClick={() => handleAnalyze(ex)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-300 transition-colors text-left"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>

            {/* Chat Input Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAnalyze();
              }}
              className="border-t border-slate-200/80 dark:border-slate-800 p-3 sm:p-4 flex items-center gap-2.5"
            >
              <label htmlFor="chat-expense-input" className="sr-only">
                Descreva o gasto
              </label>
              <input
                id="chat-expense-input"
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder='Ex.: "38,50 almoço" ou "Recebi 650 no Pix"'
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[44px]"
              />
              <button
                type="submit"
                disabled={analyzing || !promptInput.trim()}
                aria-label="Enviar gasto para análise com IA"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Analisar</span>
              </button>
            </form>
          </section>

          {/* Structured Preview Confirmation Column */}
          <section className="lg:col-span-6 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
            {!draft ? (
              <div className="py-10 text-center space-y-2">
                <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Prévia de confirmação
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Assim que a IA extrair seu gasto, você poderá revisar cada campo e conferir todas as parcelas mensais antes de gravar no Firestore.
                </p>
                <div className="pt-3">
                  <button
                    type="button"
                    onClick={onNavigateList}
                    className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    Ver lista completa de lançamentos
                  </button>
                </div>
              </div>
            ) : (
              <DraftConfirmationForm
                draft={draft}
                subcategories={subcategoriesForCurrent}
                previewInstallments={previewInstallments}
                formErrors={formErrors}
                saving={saving}
                onChange={updateActiveDraft}
                onConfirm={handleConfirmSave}
                onCancel={() => {
                  setDraft(null);
                  setFormErrors([]);
                }}
              />
            )}
          </section>
        </div>
      ) : (
        <section className="max-w-2xl rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
          <DraftConfirmationForm
            draft={manualDraft}
            valorTextOverride={manualValorText}
            onValorTextChange={(raw) => {
              setManualValorText(raw);
              const parsed = parseBrazilianCurrency(raw);
              updateActiveDraft({ valor: Number.isFinite(parsed) ? Math.abs(parsed) : 0 });
            }}
            subcategories={subcategoriesForCurrent}
            previewInstallments={previewInstallments}
            formErrors={formErrors}
            saving={saving}
            onChange={updateActiveDraft}
            onConfirm={handleConfirmSave}
            onCancel={() => {
              setManualDraft(createEmptyDraft(competencia));
              setManualValorText('');
              setFormErrors([]);
            }}
            isManual
          />
        </section>
      )}
    </div>
  );
};

interface DraftConfirmationFormProps {
  draft: ParsedExpenseDraft;
  valorTextOverride?: string;
  onValorTextChange?: (raw: string) => void;
  subcategories: string[];
  previewInstallments: Omit<Lancamento, 'id'>[];
  formErrors: string[];
  saving: boolean;
  onChange: (patch: Partial<ParsedExpenseDraft>) => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  isManual?: boolean;
}

const DraftConfirmationForm: React.FC<DraftConfirmationFormProps> = ({
  draft,
  valorTextOverride,
  onValorTextChange,
  subcategories,
  previewInstallments,
  formErrors,
  saving,
  onChange,
  onConfirm,
  onCancel,
  isManual = false,
}) => {
  const isReceita = draft.tipo === 'receita';
  const availableCategories = getCategoriesForTipo(isReceita ? 'receita' : 'despesa');

  const handleSwitchTipo = (nextTipo: TipoLancamento) => {
    if (nextTipo === draft.tipo) return;
    const cats = getCategoriesForTipo(nextTipo);
    const firstCat = nextTipo === 'receita' ? 'Pix Recebido' : cats[0];
    const firstSub = getSubcategoriesFor(nextTipo, firstCat)[0] || 'Diversos';
    onChange({
      tipo: nextTipo,
      categoria: firstCat,
      subcategoria: firstSub,
      formaPagamento: nextTipo === 'receita' ? 'Pix' : 'Crédito',
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {isManual ? 'Novo lançamento manual' : 'Confirmar lançamento extraído'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ajuste qualquer campo antes de salvar
          </p>
        </div>
        {!isManual && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Descartar prévia"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Tipo de lançamento: Despesa vs Recebimento */}
      <div
        role="group"
        aria-label="Tipo de lançamento"
        className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1"
      >
        <button
          type="button"
          onClick={() => handleSwitchTipo('despesa')}
          aria-pressed={!isReceita}
          className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors min-h-[38px] whitespace-nowrap ${
            !isReceita
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Despesa (Custo)
        </button>
        <button
          type="button"
          onClick={() => handleSwitchTipo('receita')}
          aria-pressed={isReceita}
          className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors min-h-[38px] whitespace-nowrap ${
            isReceita
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Recebimento (Entrada)
        </button>
      </div>

      {formErrors.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-1"
        >
          {formErrors.map((err) => (
            <p key={err}>{err}</p>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <label htmlFor="draft-estabelecimento" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            {isReceita ? 'Origem / Pagador' : 'Estabelecimento / Serviço'}
          </label>
          <input
            id="draft-estabelecimento"
            type="text"
            value={draft.estabelecimento}
            onChange={(e) => onChange({ estabelecimento: e.target.value })}
            placeholder={isReceita ? 'Ex.: Empresa, Cliente Pix' : 'Ex.: Centauro, Netflix'}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          />
        </div>

        <div>
          <label htmlFor="draft-valor" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Valor (R$)
          </label>
          {onValorTextChange ? (
            <input
              id="draft-valor"
              type="text"
              inputMode="decimal"
              value={valorTextOverride}
              onChange={(e) => onValorTextChange(e.target.value)}
              placeholder="Ex.: 300,00"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
            />
          ) : (
            <input
              id="draft-valor"
              type="number"
              step="0.01"
              min="0"
              value={draft.valor || ''}
              onChange={(e) => onChange({ valor: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
            />
          )}
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="draft-detalhe" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Detalhe
          </label>
          <input
            id="draft-detalhe"
            type="text"
            value={draft.detalhe}
            onChange={(e) => onChange({ detalhe: e.target.value })}
            placeholder="Descrição curta do item ou serviço"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          />
        </div>

        <div>
          <label htmlFor="draft-categoria" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Categoria
          </label>
          <select
            id="draft-categoria"
            value={draft.categoria}
            onChange={(e) => {
              const cat = e.target.value;
              const defaultSub =
                getSubcategoriesFor(isReceita ? 'receita' : 'despesa', cat)[0] || 'Diversos';
              onChange({ categoria: cat, subcategoria: defaultSub });
            }}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          >
            {availableCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="draft-subcategoria" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Subcategoria
          </label>
          <input
            id="draft-subcategoria"
            type="text"
            list="subcategorias-datalist"
            value={draft.subcategoria}
            onChange={(e) => onChange({ subcategoria: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          />
          <datalist id="subcategorias-datalist">
            {subcategories.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>

        <div>
          <label htmlFor="draft-data" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Data da compra
          </label>
          <input
            id="draft-data"
            type="date"
            value={draft.dataCompra}
            onChange={(e) =>
              onChange({
                dataCompra: e.target.value,
                competencia: e.target.value.slice(0, 7) || draft.competencia,
              })
            }
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          />
        </div>

        <div>
          <label htmlFor="draft-competencia" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Competência inicial
          </label>
          <input
            id="draft-competencia"
            type="month"
            value={draft.competencia}
            onChange={(e) => onChange({ competencia: e.target.value })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          />
        </div>

        <div>
          <label htmlFor="draft-pagamento" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Forma de pagamento
          </label>
          <select
            id="draft-pagamento"
            value={draft.formaPagamento}
            onChange={(e) => onChange({ formaPagamento: e.target.value as FormaPagamento })}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          >
            {FORMAS_PAGAMENTO.map((fp) => (
              <option key={fp} value={fp}>
                {fp}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="draft-parcelas" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Parcelas
          </label>
          <input
            id="draft-parcelas"
            type="number"
            min={1}
            max={48}
            value={draft.totalParcelas}
            onChange={(e) => {
              const total = Math.max(1, Math.min(48, Number(e.target.value) || 1));
              onChange({
                totalParcelas: total,
                parcelaAtual: Math.min(draft.parcelaAtual, total),
              });
            }}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          />
        </div>
      </div>

      {/* Toggles */}
      <div className="flex flex-wrap items-center gap-5 pt-1">
        <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.recorrente}
            onChange={(e) => onChange({ recorrente: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
          />
          <span>{isReceita ? 'Recebimento recorrente mensal (ex.: salário)' : 'Gasto recorrente mensal'}</span>
        </label>

        {draft.totalParcelas > 1 && (
          <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.valorEhTotal ?? true}
              onChange={(e) => onChange({ valorEhTotal: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Dividir valor total entre as parcelas</span>
          </label>
        )}
      </div>

      {/* Automatic Installments Schedule Preview */}
      {previewInstallments.length > 1 && (
        <div
          data-testid="installments-preview"
          className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2"
        >
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Serão gerados automaticamente {previewInstallments.length} lançamentos mensais:
          </p>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto text-xs">
            {previewInstallments.map((item) => (
              <li
                key={`${item.competencia}-${item.parcelaAtual}`}
                className="flex items-center justify-between py-1.5 text-slate-600 dark:text-slate-300"
              >
                <span>
                  Parcela {item.parcelaAtual}/{item.totalParcelas} ·{' '}
                  {formatCompetenciaShort(item.competencia)}
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatBRL(item.valor)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[44px]"
        >
          Limpar
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onConfirm}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[44px]"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Check className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {previewInstallments.length > 1
              ? `Confirmar e Salvar (${previewInstallments.length}x)`
              : 'Confirmar e Salvar'}
          </span>
        </button>
      </div>
    </div>
  );
};
