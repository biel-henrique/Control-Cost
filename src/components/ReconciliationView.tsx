import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  FORMAS_PAGAMENTO,
  getCategoriesForTipo,
  getSubcategoriesFor,
  type FormaPagamento,
  type Lancamento,
  type ReconciliationResult,
  type StatementOnlyItem,
  type TipoLancamento,
} from '../types/finance';
import {
  addMonthsToCompetencia,
  computeStatementBalance,
  formatBRL,
  formatCompetenciaLabel,
  formatDateBR,
  formatSignedBRL,
  parseBankStatementText,
} from '../utils/finance';
import { buildSampleBankStatementCSV } from '../utils/seedData';
import { reconcileStatementWithAI } from '../lib/aiClient';

interface ReconciliationViewProps {
  lancamentos: Lancamento[];
  competencia: string;
  userApiKey: string;
  onChangeCompetencia: (comp: string) => void;
  onApplyReconciliation: (
    updates: Array<{ id: string; descricaoExtrato: string }>,
    newEntries: Omit<Lancamento, 'id'>[]
  ) => Promise<void>;
  onNavigateSettings: () => void;
}

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  lancamentos,
  competencia,
  userApiKey,
  onChangeCompetencia,
  onApplyReconciliation,
  onNavigateSettings,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [tipoOverrides, setTipoOverrides] = useState<Record<string, TipoLancamento>>({});
  const [showLinePreview, setShowLinePreview] = useState(true);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [result, setResult] = useState<ReconciliationResult | null>(null);
  const [selectedMatchIds, setSelectedMatchIds] = useState<Record<string, boolean>>({});
  const [editableOnlyItems, setEditableOnlyItems] = useState<
    Array<StatementOnlyItem & { selected: boolean }>
  >([]);

  const pendingForMonth = useMemo(
    () =>
      lancamentos.filter(
        (l) => l.competencia === competencia && l.conciliado === 'pendente'
      ),
    [lancamentos, competencia]
  );

  const parsedLines = useMemo(() => {
    const year = Number(competencia.split('-')[0]) || new Date().getFullYear();
    return parseBankStatementText(rawText, year).map((line) => ({
      ...line,
      tipo: tipoOverrides[line.id] ?? line.tipo,
    }));
  }, [rawText, competencia, tipoOverrides]);

  const statementBalance = useMemo(
    () => computeStatementBalance(parsedLines),
    [parsedLines]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setTipoOverrides({});
    setError(null);
    setSuccessMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleLoadSample = () => {
    setFileName(`extrato_${competencia}.csv`);
    setTipoOverrides({});
    setRawText(buildSampleBankStatementCSV(competencia));
    setResult(null);
    setError(null);
    setSuccessMsg(null);
  };

  const toggleLineTipo = (lineId: string, currentTipo: TipoLancamento) => {
    setTipoOverrides((prev) => ({
      ...prev,
      [lineId]: currentTipo === 'receita' ? 'despesa' : 'receita',
    }));
  };

  const handleRunAIReconciliation = async () => {
    if (parsedLines.length === 0) {
      setError('Cole linhas válidas do extrato ou suba um arquivo CSV com data, descrição e valor.');
      return;
    }

    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const aiResult = await reconcileStatementWithAI({
        competencia,
        pendingLancamentos: pendingForMonth,
        statementLines: parsedLines,
        apiKey: userApiKey,
      });

      setResult(aiResult);
      const matchMap: Record<string, boolean> = {};
      for (const m of aiResult.matched) {
        matchMap[m.lancamentoId] = true;
      }
      setSelectedMatchIds(matchMap);
      setEditableOnlyItems(
        aiResult.onlyInStatement.map((item) => {
          const tipo: TipoLancamento = item.tipo === 'receita' ? 'receita' : 'despesa';
          const validCats = getCategoriesForTipo(tipo);
          const categoria = validCats.includes(item.categoria)
            ? item.categoria
            : tipo === 'receita'
            ? 'Pix Recebido'
            : 'Outros';
          return {
            ...item,
            tipo,
            categoria,
            competencia: item.competencia || competencia,
            selected: true,
          };
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao conciliar com a IA.');
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    if (!result) return;

    const updates = result.matched
      .filter((m) => selectedMatchIds[m.lancamentoId])
      .map((m) => ({
        id: m.lancamentoId,
        descricaoExtrato: m.descricaoExtrato,
      }));

    const nowIso = new Date().toISOString();
    const newEntries: Omit<Lancamento, 'id'>[] = editableOnlyItems
      .filter((item) => item.selected)
      .map((item) => ({
        tipo: item.tipo === 'receita' ? 'receita' : 'despesa',
        dataCompra: item.dataCompra,
        competencia: item.competencia || competencia,
        estabelecimento: item.estabelecimento.trim() || item.descricaoExtrato,
        detalhe: item.detalhe.trim(),
        categoria: item.categoria || (item.tipo === 'receita' ? 'Outras Entradas' : 'Outros'),
        subcategoria: item.subcategoria || 'Diversos',
        formaPagamento: item.formaPagamento || (item.tipo === 'receita' ? 'Pix' : 'Crédito'),
        parcelaAtual: 1,
        totalParcelas: 1,
        valor: Math.abs(Number(item.valor) || 0),
        recorrente: Boolean(item.recorrente),
        conciliado: 'so_extrato',
        descricaoExtrato: item.descricaoExtrato,
        criadoEm: nowIso,
      }));

    if (updates.length === 0 && newEntries.length === 0) {
      setError('Selecione ao menos um item conciliado ou somente do extrato para aplicar.');
      return;
    }

    setApplying(true);
    setError(null);
    try {
      await onApplyReconciliation(updates, newEntries);
      setSuccessMsg(
        `Conciliação aplicada: ${updates.length} ${
          updates.length === 1 ? 'lançamento conciliado' : 'lançamentos conciliados'
        } e ${newEntries.length} ${
          newEntries.length === 1 ? 'novo item categorizado' : 'novos itens categorizados'
        }.`
      );
      setResult(null);
      setEditableOnlyItems([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gravar conciliação.');
    } finally {
      setApplying(false);
    }
  };

  const pendingById = useMemo(() => {
    const map = new Map<string, Lancamento>();
    for (const l of pendingForMonth) map.set(l.id, l);
    return map;
  }, [pendingForMonth]);

  const resultBalance = useMemo(() => {
    if (!result) return null;
    const selectedItems: Array<{ tipo: TipoLancamento; valor: number }> = [];
    for (const m of result.matched) {
      if (selectedMatchIds[m.lancamentoId]) {
        const p = pendingById.get(m.lancamentoId);
        const tipo: TipoLancamento =
          p?.tipo === 'receita' || m.tipo === 'receita' ? 'receita' : 'despesa';
        selectedItems.push({ tipo, valor: m.valorExtrato });
      }
    }
    for (const item of editableOnlyItems) {
      if (item.selected) {
        selectedItems.push({ tipo: item.tipo, valor: item.valor });
      }
    }
    return computeStatementBalance(selectedItems);
  }, [result, selectedMatchIds, editableOnlyItems, pendingById]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Conciliação de Extrato
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Suba CSV ou cole o extrato para cruzar entradas e custos com {pendingForMonth.length}{' '}
            {pendingForMonth.length === 1 ? 'pendente' : 'pendentes'} em{' '}
            {formatCompetenciaLabel(competencia)}
          </p>
        </div>

        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 self-start">
          <button
            type="button"
            onClick={() => {
              onChangeCompetencia(addMonthsToCompetencia(competencia, -1));
              setResult(null);
            }}
            aria-label="Mês anterior"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[136px] px-2 text-center text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {formatCompetenciaLabel(competencia)}
          </span>
          <button
            type="button"
            onClick={() => {
              onChangeCompetencia(addMonthsToCompetencia(competencia, 1));
              setResult(null);
            }}
            aria-label="Próximo mês"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {successMsg && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <p>{error}</p>
          {error.includes('Configurações') && (
            <button
              type="button"
              onClick={onNavigateSettings}
              className="mt-1.5 text-xs font-semibold underline"
            >
              Ir para Configurações
            </button>
          )}
        </div>
      )}

      {/* Statement Input Section */}
      <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Importar extrato bancário ou fatura
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identifica automaticamente entradas (+, Pix recebido, salário) e saídas (−, compras) para calcular o balanço
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px] whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Subir CSV</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Carregar exemplo</span>
            </button>
          </div>
        </div>

        {fileName && (
          <p className="text-xs text-teal-700 dark:text-teal-400 font-medium">
            Arquivo carregado: {fileName}
          </p>
        )}

        <div>
          <label htmlFor="statement-textarea" className="sr-only">
            Texto ou CSV do extrato bancário
          </label>
          <textarea
            id="statement-textarea"
            rows={6}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setTipoOverrides({});
              setError(null);
            }}
            placeholder={'Data;Descricao;Valor\n05/12/2026;CREDITO SALARIO EMPRESA;+6800,00\n09/12/2026;PIX RECEBIDO CLIENTE;+650,00\n09/12/2026;SABOR PAULISTA REST;-38,50'}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
          />
        </div>

        {/* Live Statement Balance Summary (Recebido - Custo) */}
        {parsedLines.length > 0 && (
          <div
            data-testid="statement-balance-summary"
            className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Recebido no extrato</span>
                  <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                </div>
                <p
                  data-testid="stmt-total-entradas"
                  className="mt-1 font-mono text-lg font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums"
                >
                  +{formatBRL(statementBalance.totalEntradas)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {statementBalance.entradasCount}{' '}
                  {statementBalance.entradasCount === 1 ? 'entrada' : 'entradas'}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Custos no extrato</span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                </div>
                <p
                  data-testid="stmt-total-saidas"
                  className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums"
                >
                  -{formatBRL(statementBalance.totalSaidas)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {statementBalance.saidasCount}{' '}
                  {statementBalance.saidasCount === 1 ? 'saída' : 'saídas'}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 px-4 py-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Balanço (Recebido − Custo)
                </p>
                <p
                  data-testid="stmt-balanco"
                  className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                    statementBalance.balanco >= 0
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {formatSignedBRL(statementBalance.balanco)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {statementBalance.balanco >= 0 ? 'Saldo positivo no extrato' : 'Saldo negativo no extrato'}
                </p>
              </div>
            </div>

            {/* Interactive parsed lines preview with Entrance/Exit flip */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Prévia das linhas lidas (clique em Entrada/Saída para ajustar caso o banco não envie sinal)
                </p>
                <button
                  type="button"
                  onClick={() => setShowLinePreview((v) => !v)}
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                >
                  {showLinePreview ? 'Ocultar linhas' : 'Ver linhas'}
                </button>
              </div>

              {showLinePreview && (
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                  {parsedLines.map((line) => {
                    const isRec = line.tipo === 'receita';
                    return (
                      <div
                        key={line.id}
                        className="flex items-center justify-between gap-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono text-slate-400 shrink-0 tabular-nums">
                            {formatDateBR(line.data)}
                          </span>
                          <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                            {line.descricaoExtrato}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleLineTipo(line.id, line.tipo)}
                            aria-label={`Alternar tipo de '${line.descricaoExtrato}'`}
                            className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                              isRec
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            {isRec ? 'Entrada' : 'Saída'}
                          </button>
                          <span
                            className={`font-mono font-semibold w-24 text-right tabular-nums ${
                              isRec
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {isRec ? `+${formatBRL(line.valor)}` : `-${formatBRL(line.valor)}`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {parsedLines.length > 0
              ? `${parsedLines.length} ${
                  parsedLines.length === 1 ? 'linha identificada' : 'linhas identificadas'
                } (${statementBalance.entradasCount} entradas · ${statementBalance.saidasCount} saídas) · ${pendingForMonth.length} pendentes no mês`
              : 'Nenhuma linha válida detectada ainda'}
          </p>

          <button
            type="button"
            disabled={loading || parsedLines.length === 0}
            onClick={handleRunAIReconciliation}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors min-h-[44px] whitespace-nowrap"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{loading ? 'Cruzando com Gemini...' : 'Cruzar extrato com IA'}</span>
          </button>
        </div>
      </section>

      {/* AI Reconciliation Results */}
      {result && (
        <div className="space-y-5">
          {resultBalance && (
            <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Balanço dos itens selecionados para conciliação
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recebido − Custo considerando os vínculos e novos itens marcados abaixo
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 font-mono text-sm tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  +{formatBRL(resultBalance.totalEntradas)}
                </span>
                <span className="text-slate-400">−</span>
                <span className="text-slate-900 dark:text-white font-semibold">
                  {formatBRL(resultBalance.totalSaidas)}
                </span>
                <span className="text-slate-400">=</span>
                <span
                  className={`text-base font-bold ${
                    resultBalance.balanco >= 0
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {formatSignedBRL(resultBalance.balanco)}
                </span>
              </div>
            </section>
          )}

          {/* Matched Items */}
          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Correspondências encontradas ({result.matched.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Estes lançamentos pendentes serão marcados como conciliados com a descrição do extrato vinculada
              </p>
            </div>

            {result.matched.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nenhuma correspondência automática encontrada com os pendentes deste mês.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {result.matched.map((m) => {
                  const pending = pendingById.get(m.lancamentoId);
                  const checked = Boolean(selectedMatchIds[m.lancamentoId]);
                  const isRec = pending?.tipo === 'receita' || m.tipo === 'receita';
                  return (
                    <label
                      key={`${m.lancamentoId}-${m.statementLineId}`}
                      className="flex items-start gap-3.5 py-3.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedMatchIds((prev) => ({
                            ...prev,
                            [m.lancamentoId]: e.target.checked,
                          }))
                        }
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      <div className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-2 gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">
                            {pending ? pending.estabelecimento : m.lancamentoId}
                            <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                              · {isRec ? 'Entrada' : 'Custo'}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {pending
                              ? `${formatDateBR(pending.dataCompra)} · ${pending.categoria} · ${
                                  isRec ? `+${formatBRL(pending.valor)}` : formatBRL(pending.valor)
                                }`
                              : ''}
                          </p>
                        </div>
                        <div className="md:text-right">
                          <p className="font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            {m.descricaoExtrato}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatDateBR(m.dataExtrato)} ·{' '}
                            {isRec ? `+${formatBRL(m.valorExtrato)}` : formatBRL(m.valorExtrato)} ·{' '}
                            {m.motivo}
                          </p>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* Statement-only items (so_extrato) */}
          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Itens somente no extrato ({editableOnlyItems.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Revise se é Entrada ou Custo e a categoria sugerida pela IA para importar como{' '}
                  <code className="font-mono">so_extrato</code>
                </p>
              </div>
            </div>

            {editableOnlyItems.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Todos os itens do extrato foram vinculados aos seus lançamentos existentes.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {editableOnlyItems.map((item, idx) => {
                  const isRec = item.tipo === 'receita';
                  const catOptions = getCategoriesForTipo(isRec ? 'receita' : 'despesa');
                  return (
                    <div key={item.statementLineId} className="py-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex items-start gap-3 cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) => {
                              const next = [...editableOnlyItems];
                              next[idx] = { ...next[idx], selected: e.target.checked };
                              setEditableOnlyItems(next);
                            }}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                          />
                          <div className="min-w-0">
                            <p
                              className={`font-mono text-xs font-medium ${
                                isRec
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {item.descricaoExtrato}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {formatDateBR(item.dataCompra)} · {isRec ? 'Entrada (Recebimento)' : 'Saída (Custo)'}
                            </p>
                          </div>
                        </label>
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                            isRec
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {isRec ? `+${formatBRL(item.valor)}` : `-${formatBRL(item.valor)}`}
                        </span>
                      </div>

                      {item.selected && (
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 pl-7">
                          <select
                            aria-label={`Tipo para ${item.descricaoExtrato}`}
                            value={item.tipo}
                            onChange={(e) => {
                              const nextTipo = e.target.value as TipoLancamento;
                              const nextCats = getCategoriesForTipo(nextTipo);
                              const defCat = nextTipo === 'receita' ? 'Pix Recebido' : nextCats[0];
                              const defSub = getSubcategoriesFor(nextTipo, defCat)[0] || 'Diversos';
                              const next = [...editableOnlyItems];
                              next[idx] = {
                                ...next[idx],
                                tipo: nextTipo,
                                categoria: defCat,
                                subcategoria: defSub,
                                formaPagamento: nextTipo === 'receita' ? 'Pix' : item.formaPagamento,
                              };
                              setEditableOnlyItems(next);
                            }}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                          >
                            <option value="despesa">Custo (Saída)</option>
                            <option value="receita">Recebimento (Entrada)</option>
                          </select>
                          <input
                            type="text"
                            aria-label={`Estabelecimento para ${item.descricaoExtrato}`}
                            value={item.estabelecimento}
                            onChange={(e) => {
                              const next = [...editableOnlyItems];
                              next[idx] = { ...next[idx], estabelecimento: e.target.value };
                              setEditableOnlyItems(next);
                            }}
                            placeholder={isRec ? 'Origem / Pagador' : 'Estabelecimento'}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                          />
                          <select
                            aria-label={`Categoria para ${item.descricaoExtrato}`}
                            value={item.categoria}
                            onChange={(e) => {
                              const cat = e.target.value;
                              const defSub =
                                getSubcategoriesFor(isRec ? 'receita' : 'despesa', cat)[0] ||
                                'Diversos';
                              const next = [...editableOnlyItems];
                              next[idx] = { ...next[idx], categoria: cat, subcategoria: defSub };
                              setEditableOnlyItems(next);
                            }}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                          >
                            {catOptions.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            aria-label={`Subcategoria para ${item.descricaoExtrato}`}
                            value={item.subcategoria}
                            onChange={(e) => {
                              const next = [...editableOnlyItems];
                              next[idx] = { ...next[idx], subcategoria: e.target.value };
                              setEditableOnlyItems(next);
                            }}
                            placeholder="Subcategoria"
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                          />
                          <select
                            aria-label={`Forma de pagamento para ${item.descricaoExtrato}`}
                            value={item.formaPagamento}
                            onChange={(e) => {
                              const next = [...editableOnlyItems];
                              next[idx] = {
                                ...next[idx],
                                formaPagamento: e.target.value as FormaPagamento,
                              };
                              setEditableOnlyItems(next);
                            }}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                          >
                            {FORMAS_PAGAMENTO.map((fp) => (
                              <option key={fp} value={fp}>
                                {fp}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setResult(null)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 min-h-[44px]"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={handleApply}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 min-h-[44px]"
            >
              {applying ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Aplicar conciliação</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
