import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Landmark,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  FORMAS_PAGAMENTO,
  getCategoriesForTipo,
  getSubcategoriesFor,
  type AccountTransferRecord,
  type BankAccountConfig,
  type BankStatementLine,
  type CreditCardConfig,
  type FormaPagamento,
  type InvoiceCardSummary,
  type InvoicePaymentRecord,
  type Lancamento,
  type ReconciliationMatch,
  type ReconciliationResult,
  type ReconciliationUpdateItem,
  type StatementOnlyItem,
  type TipoLancamento,
} from '../types/finance';
import {
  addMonthsToCompetencia,
  computeCardInvoiceSummary,
  computePendingReconciliationSummary,
  computeStatementBalance,
  detectCardPaymentSuggestion,
  detectInternalTransferSuggestion,
  detectStatementFileKind,
  filterPendingForReconciliation,
  findCrossAccountMatchesForOnlyInStatement,
  formatBRL,
  formatCompetenciaLabel,
  formatCompetenciaShort,
  formatCompetenciaSlash,
  formatDateBR,
  formatSignedBRL,
  getDefaultBankAccount,
  getDefaultCreditCard,
  getReconciliationInvoiceCompetencia,
  hasCentsRoundingDifference,
  parseBankStatementText,
  parseOfxStatement,
  roundCents,
  suggestInvoiceCompetenciaFromDate,
  type CrossAccountCandidate,
  type ReconciliationDocType,
} from '../utils/finance';
import {
  buildSampleAccountStatementCSV,
  buildSampleCardInvoiceCSV,
} from '../utils/seedData';
import { extractStatementWithAI, reconcileStatementWithAI } from '../lib/aiClient';
import { BankAnalysisAlertPanel } from './BankAnalysisAlertPanel';
import {
  InvoiceStatusBadge,
  InvoiceStatusDetailModal,
  QuitarFaturaSheet,
} from './InvoicePaymentModal';
import { AccountTransferModal } from './AccountTransferModal';

interface UploadedFileMeta {
  name: string;
  label: string;
  kind: 'csv' | 'ofx' | 'pdf' | 'image';
  source: 'local' | 'ai';
  previewUrl?: string;
}

const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB

function readFileAsTextSmart(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.onload = () => {
      const utf8Text = String(reader.result || '');
      if (utf8Text.includes('\uFFFD')) {
        const latinReader = new FileReader();
        latinReader.onerror = () => resolve(utf8Text);
        latinReader.onload = () => resolve(String(latinReader.result || utf8Text));
        latinReader.readAsText(file, 'iso-8859-1');
        return;
      }
      resolve(utf8Text);
    };
    reader.readAsText(file, 'utf-8');
  });
}

function readFileAsDataUrl(file: File): Promise<{ dataUrl: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      resolve({ dataUrl, base64 });
    };
    reader.readAsDataURL(file);
  });
}

const CENTS_ADJUSTMENT_TOOLTIP =
  'Diferença de arredondamento de parcela ajustada conforme o extrato';

type StatementOnlyDecision = 'reconheco' | 'em_analise' | 'ignorar';

interface EditableStatementOnlyItem extends StatementOnlyItem {
  decision: StatementOnlyDecision;
  observacao: string;
  cartaoId?: string;
  cartaoNome?: string;
  accountId?: string;
  accountNome?: string;
}

interface ReconciliationViewProps {
  lancamentos: Lancamento[];
  competencia: string;
  userApiKey: string;
  creditCards?: CreditCardConfig[];
  bankAccounts?: BankAccountConfig[];
  invoicePayments?: InvoicePaymentRecord[];
  accountTransfers?: AccountTransferRecord[];
  userDisplayName?: string;
  onChangeCompetencia: (comp: string) => void;
  onApplyReconciliation: (
    updates: ReconciliationUpdateItem[],
    newEntries: Omit<Lancamento, 'id'>[],
    meta?: { ignoredCount?: number; emAnaliseCount?: number }
  ) => Promise<void>;
  onRecordInvoicePayment: (params: {
    card: Pick<CreditCardConfig, 'id' | 'nome'>;
    competencia: string;
    valor: number;
    dataPagamento: string;
    descricaoExtrato: string;
  }) => Promise<void>;
  onUndoInvoicePayment: (paymentId: string, entryId?: string) => Promise<void>;
  onRecordAccountTransfer?: (transfer: Omit<AccountTransferRecord, 'id'>) => Promise<void>;
  onUndoAccountTransfer?: (transferId: string) => Promise<void>;
  onUpdateLancamento: (id: string, patch: Partial<Omit<Lancamento, 'id'>>) => Promise<void>;
  onNavigateSettings: () => void;
}

interface SettledInvoiceNotice {
  statementLineId: string;
  cardNome: string;
  competencia: string;
  valor: number;
  descricaoExtrato: string;
}

interface RecordedTransferNotice {
  statementLineId: string;
  tipoMovimento: 'saida' | 'entrada';
  origemNome: string;
  destinoNome?: string;
  valor: number;
  data: string;
  descricaoExtrato: string;
}

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  lancamentos,
  competencia,
  userApiKey,
  creditCards = [],
  bankAccounts = [],
  invoicePayments = [],
  accountTransfers = [],
  userDisplayName,
  onChangeCompetencia,
  onApplyReconciliation,
  onRecordInvoicePayment,
  onUndoInvoicePayment,
  onRecordAccountTransfer,
  onUndoAccountTransfer,
  onUpdateLancamento,
  onNavigateSettings,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [uploadedMeta, setUploadedMeta] = useState<UploadedFileMeta | null>(null);
  const [extractedLines, setExtractedLines] = useState<BankStatementLine[] | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractingLabel, setExtractingLabel] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [tipoOverrides, setTipoOverrides] = useState<Record<string, TipoLancamento>>({});
  const [showLinePreview, setShowLinePreview] = useState(true);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openTooltipId, setOpenTooltipId] = useState<string | null>(null);

  const [result, setResult] = useState<ReconciliationResult | null>(null);
  const [selectedMatchIds, setSelectedMatchIds] = useState<Record<string, boolean>>({});
  const [editableOnlyItems, setEditableOnlyItems] = useState<EditableStatementOnlyItem[]>([]);
  const [settledInvoices, setSettledInvoices] = useState<SettledInvoiceNotice[]>([]);
  const [recordedTransfers, setRecordedTransfers] = useState<RecordedTransferNotice[]>([]);
  const [undoingTransferId, setUndoingTransferId] = useState<string | null>(null);
  const [quitarTarget, setQuitarTarget] = useState<{
    item: EditableStatementOnlyItem;
    suggestedCardId: string;
    suggestedCompetencia: string;
  } | null>(null);
  const [transferTarget, setTransferTarget] = useState<{
    item: EditableStatementOnlyItem;
    suggestedCounterpartId: string;
  } | null>(null);
  const [inspectInvoiceTarget, setInspectInvoiceTarget] = useState<{
    cardId: string;
    competencia: string;
  } | null>(null);
  const defaultCard = useMemo(() => getDefaultCreditCard(creditCards), [creditCards]);
  const defaultAccount = useMemo(() => getDefaultBankAccount(bankAccounts), [bankAccounts]);

  const [docType, setDocType] = useState<ReconciliationDocType>('conta');
  const [selectedCardId, setSelectedCardId] = useState<string>(
    () => defaultCard?.id || creditCards[0]?.id || ''
  );
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    () => defaultAccount?.id || bankAccounts[0]?.id || ''
  );

  useEffect(() => {
    if (creditCards.length === 0) {
      if (selectedCardId) setSelectedCardId('');
      return;
    }
    if (!selectedCardId || !creditCards.some((c) => c.id === selectedCardId)) {
      setSelectedCardId(defaultCard?.id || creditCards[0].id);
    }
  }, [creditCards, defaultCard, selectedCardId]);

  useEffect(() => {
    if (bankAccounts.length === 0) {
      if (selectedAccountId) setSelectedAccountId('');
      return;
    }
    if (!selectedAccountId || !bankAccounts.some((a) => a.id === selectedAccountId)) {
      setSelectedAccountId(defaultAccount?.id || bankAccounts[0].id);
    }
  }, [bankAccounts, defaultAccount, selectedAccountId]);

  const selectedCard = useMemo(
    () => creditCards.find((c) => c.id === selectedCardId) || defaultCard || null,
    [creditCards, selectedCardId, defaultCard]
  );

  const selectedAccount = useMemo(
    () => bankAccounts.find((a) => a.id === selectedAccountId) || defaultAccount || null,
    [bankAccounts, selectedAccountId, defaultAccount]
  );

  const originSummary = useMemo(
    () =>
      computePendingReconciliationSummary(
        lancamentos,
        competencia,
        creditCards,
        bankAccounts
      ),
    [lancamentos, competencia, creditCards, bankAccounts]
  );

  const monthTransfers = useMemo(
    () => accountTransfers.filter((t) => t.competencia === competencia),
    [accountTransfers, competencia]
  );

  const invoiceSummaryByCardId = useMemo(() => {
    const map = new Map<string, InvoiceCardSummary>();
    for (const entry of originSummary.cards) {
      map.set(
        entry.card.id,
        computeCardInvoiceSummary({
          lancamentos,
          card: entry.card,
          allCards: creditCards,
          competencia: entry.competenciaFatura,
          invoicePayments,
        })
      );
    }
    return map;
  }, [originSummary.cards, lancamentos, creditCards, invoicePayments]);

  const inspectedInvoiceSummary = useMemo(() => {
    if (!inspectInvoiceTarget) return null;
    const card = creditCards.find((c) => c.id === inspectInvoiceTarget.cardId);
    if (!card) return null;
    return computeCardInvoiceSummary({
      lancamentos,
      card,
      allCards: creditCards,
      competencia: inspectInvoiceTarget.competencia,
      invoicePayments,
    });
  }, [inspectInvoiceTarget, creditCards, lancamentos, invoicePayments]);

  const pendingForTarget = useMemo(
    () =>
      filterPendingForReconciliation(lancamentos, competencia, {
        docType,
        cardId: selectedCard?.id,
        creditCards,
        accountId: selectedAccount?.id,
        bankAccounts,
      }),
    [lancamentos, competencia, docType, selectedCard, creditCards, selectedAccount, bankAccounts]
  );

  const activeInvoiceMapping = useMemo(
    () =>
      docType === 'cartao'
        ? getReconciliationInvoiceCompetencia(competencia, selectedCard)
        : { competenciaFatura: competencia, shiftsToNextMonth: false },
    [docType, competencia, selectedCard]
  );

  const activeTargetCompetencia = activeInvoiceMapping.competenciaFatura;

  const activeOriginLabel =
    docType === 'conta'
      ? selectedAccount
        ? `Conta ${selectedAccount.nome}`
        : 'Conta'
      : selectedCard
      ? activeInvoiceMapping.shiftsToNextMonth
        ? `Fatura ${selectedCard.nome} (${formatCompetenciaShort(activeTargetCompetencia)})`
        : `Fatura ${selectedCard.nome}`
      : 'Fatura de Cartão';

  const handleSelectOrigin = (
    nextDocType: ReconciliationDocType,
    nextCardId?: string,
    nextAccountId?: string
  ) => {
    setDocType(nextDocType);
    if (nextDocType === 'conta') {
      if (nextAccountId) {
        setSelectedAccountId(nextAccountId);
      } else if (!selectedAccountId && (defaultAccount || bankAccounts[0])) {
        setSelectedAccountId(defaultAccount?.id || bankAccounts[0].id);
      }
    } else if (nextDocType === 'cartao' && nextCardId) {
      setSelectedCardId(nextCardId);
    } else if (nextDocType === 'cartao' && !selectedCardId && (defaultCard || creditCards[0])) {
      setSelectedCardId(defaultCard?.id || creditCards[0].id);
    }
    setResult(null);
    setSettledInvoices([]);
    setRecordedTransfers([]);
    setError(null);
  };

  const localParsedLines = useMemo(() => {
    const year = Number(competencia.split('-')[0]) || new Date().getFullYear();
    return parseBankStatementText(rawText, year);
  }, [rawText, competencia]);

  const parsedLines = useMemo(() => {
    const base = extractedLines !== null ? extractedLines : localParsedLines;
    return base.map((line) => ({
      ...line,
      tipo: tipoOverrides[line.id] ?? line.tipo,
    }));
  }, [extractedLines, localParsedLines, tipoOverrides]);

  const hasUnparsedFreeText =
    extractedLines === null && rawText.trim().length > 0 && localParsedLines.length === 0;

  const statementBalance = useMemo(
    () => computeStatementBalance(parsedLines),
    [parsedLines]
  );

  const handleClearUploadedFile = () => {
    setUploadedMeta(null);
    setExtractedLines(null);
    setTipoOverrides({});
    setResult(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const processSelectedFile = async (file: File) => {
    const detected = detectStatementFileKind(file);
    if (detected.kind === 'unsupported') {
      setError(
        `Formato não suportado (${detected.label}). Envie arquivos PDF, CSV, OFX ou imagem (PNG, JPG, WEBP).`
      );
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setError('O arquivo ultrapassa o limite de 12 MB. Envie um PDF menor ou prints por parte.');
      return;
    }

    setError(null);
    setResult(null);
    setTipoOverrides({});

    const year = Number(competencia.split('-')[0]) || new Date().getFullYear();

    if (detected.kind === 'csv') {
      try {
        const text = await readFileAsTextSmart(file);
        setExtractedLines(null);
        setRawText(text);
        setUploadedMeta({
          name: file.name,
          label: detected.label,
          kind: 'csv',
          source: 'local',
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao ler o arquivo CSV.');
      }
      return;
    }

    if (detected.kind === 'ofx') {
      try {
        const text = await readFileAsTextSmart(file);
        const ofxLines = parseOfxStatement(text, year);
        if (ofxLines.length === 0) {
          setError(
            'Não encontramos transações válidas neste arquivo OFX. Verifique o arquivo ou cole as linhas manualmente.'
          );
          return;
        }
        setRawText('');
        setExtractedLines(ofxLines);
        setUploadedMeta({
          name: file.name,
          label: 'OFX',
          kind: 'ofx',
          source: 'local',
        });
        setShowLinePreview(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao interpretar o arquivo OFX.');
      }
      return;
    }

    // PDF or Image -> read as base64 and send to Gemini with structured JSON schema
    setExtracting(true);
    setExtractingLabel(
      detected.kind === 'pdf'
        ? `Lendo PDF "${file.name}" com Gemini...`
        : `Lendo print "${file.name}" com Gemini...`
    );
    try {
      const { dataUrl, base64 } = await readFileAsDataUrl(file);
      const previewUrl = detected.kind === 'image' ? dataUrl : undefined;
      setUploadedMeta({
        name: file.name,
        label: detected.label,
        kind: detected.kind,
        source: 'ai',
        previewUrl,
      });

      const lines = await extractStatementWithAI({
        competencia,
        ...(docType === 'cartao' ? { invoiceCompetencia: activeTargetCompetencia } : {}),
        fileBase64: base64,
        mimeType: detected.mimeType,
        fileName: file.name,
        apiKey: userApiKey,
      });

      setRawText('');
      setExtractedLines(lines);
      setShowLinePreview(true);
    } catch (err) {
      setExtractedLines(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível extrair as transações deste arquivo com o Gemini.'
      );
    } finally {
      setExtracting(false);
      setExtractingLabel('');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void processSelectedFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (extracting || loading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  };

  const handleExtractFreeTextWithAI = async (): Promise<BankStatementLine[] | null> => {
    const cleanText = rawText.trim();
    if (!cleanText) return null;

    setExtracting(true);
    setExtractingLabel('Lendo texto colado com Gemini...');
    setError(null);
    setResult(null);
    setTipoOverrides({});

    try {
      const lines = await extractStatementWithAI({
        competencia,
        ...(docType === 'cartao' ? { invoiceCompetencia: activeTargetCompetencia } : {}),
        rawText: cleanText,
        apiKey: userApiKey,
      });
      setExtractedLines(lines);
      setUploadedMeta(null);
      setShowLinePreview(true);
      return lines;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível extrair as linhas deste texto com o Gemini.'
      );
      return null;
    } finally {
      setExtracting(false);
      setExtractingLabel('');
    }
  };

  const handleLoadSample = () => {
    const sampleSlug =
      docType === 'conta'
        ? `extrato_conta_${competencia}.csv`
        : `fatura_${(selectedCard?.nome || 'cartao')
            .toLowerCase()
            .replace(/\s+/g, '_')}_${activeTargetCompetencia}.csv`;
    const sampleCsv =
      docType === 'conta'
        ? buildSampleAccountStatementCSV(competencia)
        : buildSampleCardInvoiceCSV(
            competencia,
            selectedCard?.nome,
            activeInvoiceMapping.shiftsToNextMonth
          );

    setUploadedMeta({
      name: sampleSlug,
      label: 'CSV',
      kind: 'csv',
      source: 'local',
    });
    setExtractedLines(null);
    setTipoOverrides({});
    setRawText(sampleCsv);
    setResult(null);
    setError(null);
  };

  const toggleLineTipo = (lineId: string, currentTipo: TipoLancamento) => {
    setTipoOverrides((prev) => ({
      ...prev,
      [lineId]: currentTipo === 'receita' ? 'despesa' : 'receita',
    }));
  };

  const handleRunAIReconciliation = async () => {
    let linesToReconcile = parsedLines;

    // If user pasted unstructured free text and clicked "Cruzar extrato com IA" directly,
    // extract it with Gemini first and then reconcile seamlessly.
    if (linesToReconcile.length === 0 && rawText.trim().length > 0) {
      const aiLines = await handleExtractFreeTextWithAI();
      if (!aiLines || aiLines.length === 0) return;
      linesToReconcile = aiLines;
    }

    if (linesToReconcile.length === 0) {
      setError(
        'Envie um arquivo (PDF, CSV, OFX ou print) ou cole o texto do extrato para conciliar.'
      );
      return;
    }

    setLoading(true);
    setError(null);
    setOpenTooltipId(null);

    try {
      const aiResult = await reconcileStatementWithAI({
        competencia: activeTargetCompetencia,
        referenceCompetencia: competencia,
        pendingLancamentos: pendingForTarget,
        statementLines: linesToReconcile,
        apiKey: userApiKey,
      });

      setResult(aiResult);
      setSettledInvoices([]);
      setRecordedTransfers([]);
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

          let forma: FormaPagamento;
          if (docType === 'cartao') {
            forma = tipo === 'receita' ? 'Pix' : 'Crédito';
          } else {
            const suggested = item.formaPagamento;
            forma =
              suggested && suggested !== 'Crédito'
                ? suggested
                : 'Pix';
          }

          const attachCard =
            tipo !== 'receita' && forma === 'Crédito' ? selectedCard || defaultCard : null;
          const attachAccount =
            tipo === 'receita' || forma !== 'Crédito'
              ? (docType === 'conta' ? selectedAccount : defaultAccount) || defaultAccount
              : null;

          return {
            ...item,
            tipo,
            categoria,
            formaPagamento: forma,
            competencia:
              docType === 'cartao'
                ? activeTargetCompetencia
                : item.competencia || competencia,
            decision: 'reconheco',
            observacao: '',
            cartaoId: attachCard?.id,
            cartaoNome: attachCard?.nome,
            accountId: attachAccount?.id,
            accountNome: attachAccount?.nome,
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

    const updates: ReconciliationUpdateItem[] = result.matched
      .filter((m) => selectedMatchIds[m.lancamentoId])
      .map((m) => {
        const pending = pendingById.get(m.lancamentoId);
        const valorBase = pending ? pending.valor : m.valorAnterior;
        const needsCentsAdjustment =
          valorBase !== undefined && hasCentsRoundingDifference(valorBase, m.valorExtrato);
        return {
          id: m.lancamentoId,
          descricaoExtrato: m.descricaoExtrato,
          ...(needsCentsAdjustment ? { valorAjustado: roundCents(m.valorExtrato) } : {}),
          ...(m.crossAccountCorrected && m.targetAccountId
            ? { accountId: m.targetAccountId }
            : {}),
          ...(m.crossAccountCorrected && m.targetAccountNome
            ? { accountNome: m.targetAccountNome }
            : {}),
        };
      });

    const nowIso = new Date().toISOString();
    const ignoredCount = editableOnlyItems.filter((item) => item.decision === 'ignorar').length;
    const emAnaliseCount = editableOnlyItems.filter((item) => item.decision === 'em_analise').length;

    const newEntries: Omit<Lancamento, 'id'>[] = editableOnlyItems
      .filter((item) => item.decision !== 'ignorar')
      .map((item) => {
        const isAnalysis = item.decision === 'em_analise';
        const tipo: TipoLancamento = item.tipo === 'receita' ? 'receita' : 'despesa';
        const forma: FormaPagamento = item.formaPagamento || (tipo === 'receita' ? 'Pix' : 'Crédito');
        const isCreditExpense = tipo !== 'receita' && forma === 'Crédito';
        const cleanObs = item.observacao.trim();
        const fallbackAcc = docType === 'conta' ? selectedAccount || defaultAccount : defaultAccount;
        const resolvedAccId = !isCreditExpense ? item.accountId || fallbackAcc?.id : undefined;
        const resolvedAccNome = !isCreditExpense
          ? item.accountNome || fallbackAcc?.nome
          : undefined;

        return {
          tipo,
          dataCompra: item.dataCompra,
          competencia: item.competencia || competencia,
          estabelecimento: isAnalysis
            ? item.descricaoExtrato
            : item.estabelecimento.trim() || item.descricaoExtrato,
          detalhe: isAnalysis
            ? 'Contestação em análise com o banco'
            : item.detalhe.trim(),
          categoria: isAnalysis
            ? tipo === 'receita'
              ? 'Outras Entradas'
              : 'Outros'
            : item.categoria || (tipo === 'receita' ? 'Outras Entradas' : 'Outros'),
          subcategoria: isAnalysis ? 'Em análise' : item.subcategoria || 'Diversos',
          formaPagamento: forma,
          ...(isCreditExpense && item.cartaoId ? { cartaoId: item.cartaoId } : {}),
          ...(isCreditExpense && item.cartaoNome ? { cartaoNome: item.cartaoNome } : {}),
          ...(!isCreditExpense && resolvedAccId ? { accountId: resolvedAccId } : {}),
          ...(!isCreditExpense && resolvedAccNome ? { accountNome: resolvedAccNome } : {}),
          parcelaAtual: 1,
          totalParcelas: 1,
          valor: Math.abs(Number(item.valor) || 0),
          recorrente: isAnalysis ? false : Boolean(item.recorrente),
          conciliado: isAnalysis ? 'em_analise' : 'conciliado',
          descricaoExtrato: item.descricaoExtrato,
          ...(cleanObs ? { observacao: cleanObs } : {}),
          criadoEm: nowIso,
        };
      });

    if (updates.length === 0 && newEntries.length === 0 && ignoredCount === 0) {
      if (settledInvoices.length > 0 || recordedTransfers.length > 0) {
        setResult(null);
        setEditableOnlyItems([]);
        setSettledInvoices([]);
        setRecordedTransfers([]);
        setOpenTooltipId(null);
        return;
      }
      setError('Selecione ao menos um item conciliado ou defina a ação para os itens do extrato.');
      return;
    }

    setApplying(true);
    setError(null);
    try {
      await onApplyReconciliation(updates, newEntries, { ignoredCount, emAnaliseCount });
      setResult(null);
      setEditableOnlyItems([]);
      setSettledInvoices([]);
      setRecordedTransfers([]);
      setOpenTooltipId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gravar conciliação.');
    } finally {
      setApplying(false);
    }
  };

  const handleConfirmQuitarFatura = async (params: {
    statementLineId: string;
    card: CreditCardConfig;
    competencia: string;
    valor: number;
    dataPagamento: string;
    descricaoExtrato: string;
  }) => {
    await onRecordInvoicePayment({
      card: { id: params.card.id, nome: params.card.nome },
      competencia: params.competencia,
      valor: params.valor,
      dataPagamento: params.dataPagamento,
      descricaoExtrato: params.descricaoExtrato,
    });
    setEditableOnlyItems((prev) =>
      prev.filter((item) => item.statementLineId !== params.statementLineId)
    );
    setSettledInvoices((prev) => [
      ...prev,
      {
        statementLineId: params.statementLineId,
        cardNome: params.card.nome,
        competencia: params.competencia,
        valor: params.valor,
        descricaoExtrato: params.descricaoExtrato,
      },
    ]);
  };

  const handleConfirmAccountTransfer = async (params: {
    statementLineId: string;
    data: string;
    valor: number;
    tipoMovimento: 'saida' | 'entrada';
    origemAccount: BankAccountConfig;
    destinoAccount: BankAccountConfig | null;
    descricaoExtrato: string;
  }) => {
    if (!onRecordAccountTransfer) return;
    await onRecordAccountTransfer({
      competencia: params.data.slice(0, 7) || competencia,
      data: params.data,
      valor: roundCents(params.valor),
      tipoMovimento: params.tipoMovimento,
      origemAccountId: params.origemAccount.id,
      origemAccountNome: params.origemAccount.nome,
      ...(params.destinoAccount
        ? {
            destinoAccountId: params.destinoAccount.id,
            destinoAccountNome: params.destinoAccount.nome,
          }
        : { destinoAccountNome: 'Outra conta própria' }),
      descricaoExtrato: params.descricaoExtrato,
      criadoEm: new Date().toISOString(),
    });
    setEditableOnlyItems((prev) =>
      prev.filter((item) => item.statementLineId !== params.statementLineId)
    );
    setRecordedTransfers((prev) => [
      ...prev,
      {
        statementLineId: params.statementLineId,
        tipoMovimento: params.tipoMovimento,
        origemNome: params.origemAccount.nome,
        destinoNome: params.destinoAccount?.nome || 'Outra conta própria',
        valor: params.valor,
        data: params.data,
        descricaoExtrato: params.descricaoExtrato,
      },
    ]);
  };

  const handleCrossAccountMove = (
    item: EditableStatementOnlyItem,
    candidate: CrossAccountCandidate
  ) => {
    if (!selectedAccount) return;
    const movedMatch: ReconciliationMatch = {
      statementLineId: item.statementLineId,
      lancamentoId: candidate.lancamento.id,
      tipo: item.tipo,
      descricaoExtrato: item.descricaoExtrato,
      dataExtrato: item.dataCompra,
      valorExtrato: candidate.valorExtrato,
      valorAnterior: candidate.valorAnterior,
      ajusteCentavos: candidate.ajusteCentavos,
      diferencaCentavos: candidate.diferencaCentavos,
      confianca: candidate.confianca,
      motivo: candidate.motivo,
      crossAccountCorrected: true,
      previousAccountId: candidate.previousAccount?.id,
      previousAccountNome: candidate.previousAccount?.nome,
      targetAccountId: selectedAccount.id,
      targetAccountNome: selectedAccount.nome,
    };

    setResult((prev) =>
      prev
        ? {
            ...prev,
            matched: [...prev.matched, movedMatch],
            onlyInStatement: prev.onlyInStatement.filter(
              (o) => o.statementLineId !== item.statementLineId
            ),
          }
        : prev
    );
    setEditableOnlyItems((prev) =>
      prev.filter((o) => o.statementLineId !== item.statementLineId)
    );
    setSelectedMatchIds((prev) => ({
      ...prev,
      [candidate.lancamento.id]: true,
    }));
  };

  const pendingById = useMemo(() => {
    const map = new Map<string, Lancamento>();
    for (const l of lancamentos) map.set(l.id, l);
    return map;
  }, [lancamentos]);

  const excludeMatchedIds = useMemo(
    () => new Set((result?.matched || []).map((m) => m.lancamentoId)),
    [result]
  );

  const crossAccountCandidates = useMemo(() => {
    if (!result || docType !== 'conta' || !selectedAccount) return {};
    return findCrossAccountMatchesForOnlyInStatement(
      editableOnlyItems,
      lancamentos,
      selectedAccount,
      bankAccounts,
      excludeMatchedIds
    );
  }, [
    result,
    docType,
    selectedAccount,
    editableOnlyItems,
    lancamentos,
    bankAccounts,
    excludeMatchedIds,
  ]);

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
      if (item.decision === 'reconheco') {
        selectedItems.push({ tipo: item.tipo, valor: item.valor });
      }
    }
    return computeStatementBalance(selectedItems);
  }, [result, selectedMatchIds, editableOnlyItems, pendingById]);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Conciliação de Extrato
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              {originSummary.totalPending}{' '}
              {originSummary.totalPending === 1 ? 'lançamento pendente' : 'lançamentos pendentes'}{' '}
              em {formatCompetenciaLabel(competencia)} · selecione a conta ou o cartão para cruzar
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

        {/* Pending Summary Chips by Origin (Each Bank Account + each Registered Credit Card) */}
        <div
          data-testid="pending-origin-chips"
          role="group"
          aria-label="Pendências do mês por origem"
          className="flex flex-wrap items-center gap-2"
        >
          {originSummary.accounts.length > 0 ? (
            originSummary.accounts.map(({ account, count }) => {
              const isSelected = docType === 'conta' && selectedAccount?.id === account.id;
              return (
                <button
                  key={account.id}
                  type="button"
                  data-testid={`origin-chip-account-${account.id}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectOrigin('conta', undefined, account.id)}
                  className={`inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] ${
                    isSelected
                      ? 'border-teal-600 dark:border-teal-500 bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-xs shrink-0"
                    style={{ backgroundColor: account.cor }}
                    aria-hidden="true"
                  />
                  <span>{account.nome}</span>
                  <span className="text-slate-400 dark:text-slate-500">·</span>
                  <span
                    className={`font-mono tabular-nums ${
                      count > 0
                        ? isSelected
                          ? 'text-teal-800 dark:text-teal-300 font-semibold'
                          : 'text-slate-900 dark:text-white font-semibold'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {count === 0
                      ? 'Zerado'
                      : `${count} ${count === 1 ? 'pendente' : 'pendentes'}`}
                  </span>
                </button>
              );
            })
          ) : (
            <button
              type="button"
              data-testid="origin-chip-conta"
              aria-pressed={docType === 'conta'}
              onClick={() => handleSelectOrigin('conta')}
              className={`inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] ${
                docType === 'conta'
                  ? 'border-teal-600 dark:border-teal-500 bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 font-semibold'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <Landmark className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
              <span>Conta (Pix/Débito/Receitas)</span>
              <span className="text-slate-400 dark:text-slate-500">·</span>
              <span
                className={`font-mono tabular-nums ${
                  originSummary.contaCount > 0
                    ? docType === 'conta'
                      ? 'text-teal-800 dark:text-teal-300 font-semibold'
                      : 'text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {originSummary.contaCount}{' '}
                {originSummary.contaCount === 1 ? 'pendente' : 'pendentes'}
              </span>
            </button>
          )}

          {originSummary.cards.map(({ card, count, competenciaFatura, shiftsToNextMonth }) => {
            const isSelected = docType === 'cartao' && selectedCard?.id === card.id;
            const invoiceSummary = invoiceSummaryByCardId.get(card.id);
            return (
              <div
                key={card.id}
                className={`inline-flex max-w-full items-stretch rounded-xl border transition-colors overflow-hidden min-h-[36px] ${
                  isSelected
                    ? 'border-teal-600 dark:border-teal-500 bg-teal-50 dark:bg-teal-950/60'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  data-testid={`origin-chip-card-${card.id}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectOrigin('cartao', card.id)}
                  className={`inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-3 py-1.5 text-xs font-medium ${
                    isSelected
                      ? 'text-teal-900 dark:text-teal-200 font-semibold'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                  <span>{card.nome}</span>
                  {shiftsToNextMonth && (
                    <>
                      <span className="text-slate-400 dark:text-slate-500">·</span>
                      <span
                        className={
                          isSelected
                            ? 'text-teal-700 dark:text-teal-300'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        Fatura {formatCompetenciaShort(competenciaFatura)}
                      </span>
                    </>
                  )}
                  <span className="text-slate-400 dark:text-slate-500">·</span>
                  <span
                    className={`font-mono tabular-nums ${
                      count > 0
                        ? isSelected
                          ? 'text-teal-800 dark:text-teal-300 font-semibold'
                          : 'text-slate-900 dark:text-white font-semibold'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {count} {count === 1 ? 'pendente' : 'pendentes'}
                  </span>
                </button>

                {invoiceSummary && (
                  <button
                    type="button"
                    data-testid={`origin-chip-invoice-status-${card.id}`}
                    aria-label={`Ver status da fatura ${card.nome} (${formatCompetenciaShort(competenciaFatura)})`}
                    onClick={() =>
                      setInspectInvoiceTarget({
                        cardId: card.id,
                        competencia: competenciaFatura,
                      })
                    }
                    className={`inline-flex items-center px-2 py-1 border-l transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80 ${
                      isSelected
                        ? 'border-teal-200 dark:border-teal-800/70'
                        : 'border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <InvoiceStatusBadge status={invoiceSummary.status} compact />
                  </button>
                )}
              </div>
            );
          })}

          {originSummary.cards.length === 0 && originSummary.unassignedCreditCount > 0 && (
            <button
              type="button"
              data-testid="origin-chip-card-unassigned"
              aria-pressed={docType === 'cartao'}
              onClick={() => handleSelectOrigin('cartao')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] ${
                docType === 'cartao'
                  ? 'border-teal-600 dark:border-teal-500 bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 font-semibold'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
              <span>Crédito</span>
              <span className="text-slate-400 dark:text-slate-500">·</span>
              <span className="font-mono font-semibold tabular-nums">
                {originSummary.unassignedCreditCount}{' '}
                {originSummary.unassignedCreditCount === 1 ? 'pendente' : 'pendentes'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Pending Bank Analysis Alert Card & Expandable Resolution Panel */}
      <BankAnalysisAlertPanel
        lancamentos={lancamentos}
        onUpdateLancamento={onUpdateLancamento}
      />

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
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Importar extrato bancário ou fatura
            </h2>
            <p
              data-testid="import-target-subtitle"
              className="mt-0.5 text-xs text-slate-500 dark:text-slate-400"
            >
              {docType === 'conta'
                ? selectedAccount
                  ? `Cruza entradas e saídas à vista da conta ${selectedAccount.nome} em ${formatCompetenciaSlash(
                      competencia
                    )}`
                  : 'Cruza entradas (salário, Pix recebido) e saídas à vista (Pix, débito, boletos) do mês'
                : selectedCard
                ? `Envie a fatura com vencimento em ${formatCompetenciaSlash(
                    activeTargetCompetencia
                  )} do cartão ${selectedCard.nome} (gastos referentes a ${formatCompetenciaSlash(
                    competencia
                  )})`
                : `Cadastre um cartão em Configurações para conciliar a fatura referente a ${formatCompetenciaSlash(
                    competencia
                  )}`}
            </p>
          </div>

          <button
            type="button"
            onClick={handleLoadSample}
            disabled={extracting || loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 min-h-[40px] whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Carregar exemplo</span>
          </button>
        </div>

        {/* Document Type Segmented Selector + Account / Credit Card Selector */}
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div
              role="group"
              aria-label="Tipo de documento para conciliação"
              className="inline-grid grid-cols-2 sm:inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 p-1 w-full sm:w-auto"
            >
              <button
                type="button"
                data-testid="doc-type-conta"
                aria-pressed={docType === 'conta'}
                onClick={() => handleSelectOrigin('conta', undefined, selectedAccount?.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                  docType === 'conta'
                    ? 'bg-white dark:bg-slate-800 text-teal-800 dark:text-teal-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Landmark className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Extrato da Conta</span>
              </button>
              <button
                type="button"
                data-testid="doc-type-cartao"
                aria-pressed={docType === 'cartao'}
                onClick={() => handleSelectOrigin('cartao', selectedCard?.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                  docType === 'cartao'
                    ? 'bg-white dark:bg-slate-800 text-teal-800 dark:text-teal-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <CreditCard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Fatura de Cartão</span>
              </button>
            </div>

            {docType === 'conta' && bankAccounts.length > 0 && (
              <div className="flex items-center gap-2 w-full min-w-0 sm:w-auto">
                <label
                  htmlFor="reconcile-account-select"
                  className="text-xs font-medium text-slate-600 dark:text-slate-400 shrink-0"
                >
                  Conta:
                </label>
                <select
                  id="reconcile-account-select"
                  data-testid="reconciliation-account-select"
                  value={selectedAccount?.id || ''}
                  onChange={(e) => {
                    setSelectedAccountId(e.target.value);
                    setResult(null);
                    setSettledInvoices([]);
                    setRecordedTransfers([]);
                    setError(null);
                  }}
                  className="min-w-0 flex-1 max-w-full sm:flex-none sm:min-w-[200px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[40px]"
                >
                  {originSummary.accounts.map(({ account, count }) => (
                    <option key={account.id} value={account.id}>
                      {account.nome} (
                      {count === 0
                        ? 'zerado'
                        : `${count} ${count === 1 ? 'pendente' : 'pendentes'}`}
                      )
                    </option>
                  ))}
                </select>
              </div>
            )}

            {docType === 'cartao' && (
              <div className="flex items-center gap-2 w-full min-w-0 sm:w-auto">
                {creditCards.length > 0 ? (
                  <>
                    <label
                      htmlFor="reconcile-card-select"
                      className="text-xs font-medium text-slate-600 dark:text-slate-400 shrink-0"
                    >
                      Cartão:
                    </label>
                    <select
                      id="reconcile-card-select"
                      data-testid="reconcile-card-select"
                      value={selectedCard?.id || ''}
                      onChange={(e) => {
                        setSelectedCardId(e.target.value);
                        setResult(null);
                        setError(null);
                      }}
                      className="min-w-0 flex-1 max-w-full sm:flex-none sm:min-w-[200px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[40px]"
                    >
                      {originSummary.cards.map(
                        ({ card, count, competenciaFatura, shiftsToNextMonth }) => (
                          <option key={card.id} value={card.id}>
                            {card.nome}
                            {shiftsToNextMonth
                              ? ` · Fatura ${formatCompetenciaShort(competenciaFatura)}`
                              : ''}{' '}
                            ({count} {count === 1 ? 'pendente' : 'pendentes'})
                          </option>
                        )
                      )}
                    </select>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onNavigateSettings}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 min-h-[40px]"
                  >
                    <span>Nenhum cartão cadastrado · Cadastrar em Configurações</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {docType === 'cartao' && (
            <p
              data-testid="card-caixa-note"
              className="flex items-start gap-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400"
            >
              <Info className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Faturas sempre cruzam pelo mês de vencimento (Caixa). Ao conciliar, o status é atualizado em todo o app.
              </span>
            </p>
          )}
        </div>

        {/* Multi-format Drag & Drop Upload Zone */}
        <input
          ref={fileInputRef}
          id="statement-file-input"
          type="file"
          accept=".csv,.ofx,.pdf,.png,.jpg,.jpeg,.webp,.txt,application/pdf,text/csv,image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />

        <div
          data-testid="statement-upload-dropzone"
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed transition-colors ${
            isDragging
              ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/40'
              : 'border-slate-200 dark:border-slate-700/90 bg-slate-50/70 dark:bg-slate-950/50 hover:border-teal-500/70 dark:hover:border-teal-600/70'
          }`}
        >
          <button
            type="button"
            disabled={extracting || loading}
            onClick={() => fileInputRef.current?.click()}
            className="w-full px-4 py-5 flex flex-col items-center justify-center gap-2 text-center disabled:opacity-60 cursor-pointer"
          >
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-400">
              {extracting ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Arraste ou selecione PDF, CSV, OFX ou print do extrato
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                CSV e OFX são processados na hora · PDF e imagens (PNG, JPG, WEBP) são lidos pelo Gemini
              </p>
            </div>
          </button>
        </div>

        {/* Active Gemini Document Reading Indicator */}
        {extracting && (
          <div
            role="status"
            data-testid="statement-extracting-banner"
            className="rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/80 dark:bg-teal-950/40 px-4 py-3 flex items-center gap-3 text-xs text-teal-900 dark:text-teal-200"
          >
            <Loader2 className="h-4 w-4 animate-spin text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold truncate">{extractingLabel || 'Lendo documento com Gemini...'}</p>
              <p className="text-[11px] text-teal-700/90 dark:text-teal-300/80">
                Extraindo transações, datas, parcelas e valores (ignorando cabeçalhos, totais e pagamento anterior)
              </p>
            </div>
          </div>
        )}

        {/* Uploaded File Status Bar */}
        {uploadedMeta && !extracting && (
          <div
            data-testid="uploaded-file-banner"
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {uploadedMeta.previewUrl ? (
                <img
                  src={uploadedMeta.previewUrl}
                  alt={`Prévia de ${uploadedMeta.name}`}
                  className="h-9 w-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
              ) : uploadedMeta.kind === 'pdf' ? (
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 shrink-0">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </span>
              ) : uploadedMeta.kind === 'image' ? (
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                  <ImageIcon className="h-4 w-4" aria-hidden="true" />
                </span>
              ) : (
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 shrink-0">
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {uploadedMeta.name}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {uploadedMeta.label} ·{' '}
                  {uploadedMeta.source === 'ai'
                    ? 'Extraído via Gemini'
                    : 'Lido localmente no navegador'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClearUploadedFile}
              aria-label="Remover arquivo selecionado"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-white shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="space-y-2">
          <label
            htmlFor="statement-textarea"
            className="block text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            Ou cole linhas copiadas do internet banking / app (CSV, OFX ou texto livre)
          </label>
          <textarea
            id="statement-textarea"
            rows={5}
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              if (extractedLines !== null) {
                setExtractedLines(null);
              }
              if (uploadedMeta && uploadedMeta.kind !== 'csv') {
                setUploadedMeta(null);
              }
              setTipoOverrides({});
              setError(null);
            }}
            placeholder={'Data;Descricao;Valor\n05/12/2026;CREDITO SALARIO EMPRESA;+6800,00\n09/12/2026;SABOR PAULISTA REST;-38,50\n\nOu cole texto livre direto do app do banco/fatura...'}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3.5 font-mono text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
          />

          {hasUnparsedFreeText && !extracting && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 px-3.5 py-2.5 text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                Texto livre detectado — o Gemini pode ler e estruturar as transações automaticamente.
              </span>
              <button
                type="button"
                data-testid="extract-free-text-btn"
                onClick={() => void handleExtractFreeTextWithAI()}
                disabled={extracting || loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 min-h-[34px] whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ler texto com Gemini</span>
              </button>
            </div>
          )}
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
                <div className="max-h-52 overflow-y-auto overflow-x-hidden divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                  {parsedLines.map((line) => {
                    const isRec = line.tipo === 'receita';
                    return (
                      <div
                        key={line.id}
                        className="flex items-center justify-between gap-2 sm:gap-3 py-2 text-xs min-w-0"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-mono text-slate-400 shrink-0 tabular-nums">
                            {formatDateBR(line.data)}
                          </span>
                          <span className="font-mono text-slate-800 dark:text-slate-200 truncate">
                            {line.descricaoExtrato}
                          </span>
                          {line.parcela && (
                            <span
                              data-testid={`stmt-parcela-${line.id}`}
                              className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-700 dark:text-teal-400 shrink-0 tabular-nums"
                            >
                              {line.parcela}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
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
                            className={`font-mono font-semibold w-20 sm:w-24 text-right tabular-nums ${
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
          <p
            data-testid="target-pending-footer"
            className="text-xs text-slate-500 dark:text-slate-400 tabular-nums"
          >
            {parsedLines.length > 0
              ? `${parsedLines.length} ${
                  parsedLines.length === 1 ? 'linha identificada' : 'linhas identificadas'
                } (${statementBalance.entradasCount} entradas · ${statementBalance.saidasCount} saídas) · ${
                  pendingForTarget.length
                } ${
                  pendingForTarget.length === 1 ? 'pendente' : 'pendentes'
                } em ${activeOriginLabel}`
              : hasUnparsedFreeText
              ? `Texto livre pronto para leitura com Gemini · ${pendingForTarget.length} ${
                  pendingForTarget.length === 1 ? 'pendente' : 'pendentes'
                } em ${activeOriginLabel}`
              : `${pendingForTarget.length} ${
                  pendingForTarget.length === 1 ? 'pendente' : 'pendentes'
                } em ${activeOriginLabel} · envie um arquivo ou cole linhas para começar`}
          </p>

          <button
            type="button"
            data-testid="run-reconciliation-btn"
            disabled={loading || extracting || (parsedLines.length === 0 && !hasUnparsedFreeText)}
            onClick={handleRunAIReconciliation}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors min-h-[44px] whitespace-nowrap"
          >
            {loading || extracting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {extracting
                ? 'Lendo com Gemini...'
                : loading
                ? 'Cruzando com Gemini...'
                : docType === 'cartao'
                ? 'Cruzar fatura com IA'
                : 'Cruzar extrato com IA'}
            </span>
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
                Nenhuma correspondência automática encontrada com os pendentes de {activeOriginLabel} neste mês.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {result.matched.map((m) => {
                  const pending = pendingById.get(m.lancamentoId);
                  const checked = Boolean(selectedMatchIds[m.lancamentoId]);
                  const isRec = pending?.tipo === 'receita' || m.tipo === 'receita';
                  const valorOriginal = pending ? pending.valor : m.valorAnterior;
                  const centsAdjusted =
                    valorOriginal !== undefined &&
                    hasCentsRoundingDifference(valorOriginal, m.valorExtrato);
                  const rowKey = `${m.lancamentoId}-${m.statementLineId}`;
                  const tooltipOpen = openTooltipId === rowKey;
                  const prefix = isRec ? '+' : '';

                  return (
                    <label
                      key={rowKey}
                      data-testid={`reconcile-match-${m.lancamentoId}`}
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
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              {pending ? pending.estabelecimento : m.lancamentoId}
                              <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                                · {isRec ? 'Entrada' : 'Custo'}
                              </span>
                            </p>
                            {m.crossAccountCorrected && (
                              <span
                                data-testid={`cross-account-badge-${m.lancamentoId}`}
                                className="inline-flex items-center gap-1 rounded-md border border-teal-200/90 dark:border-teal-800/80 bg-teal-50 dark:bg-teal-950/60 px-1.5 py-0.5 text-[11px] font-medium text-teal-800 dark:text-teal-300"
                              >
                                <ArrowLeftRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  Conta ajustada: {m.previousAccountNome || 'Outra conta'} →{' '}
                                  {m.targetAccountNome || selectedAccount?.nome}
                                </span>
                              </span>
                            )}
                            {centsAdjusted && (
                              <span className="relative inline-flex items-center group">
                                <button
                                  type="button"
                                  title={CENTS_ADJUSTMENT_TOOLTIP}
                                  aria-label={`Ajuste de centavos: ${CENTS_ADJUSTMENT_TOOLTIP}`}
                                  aria-expanded={tooltipOpen}
                                  data-testid={`cents-badge-${m.lancamentoId}`}
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setOpenTooltipId((curr) => (curr === rowKey ? null : rowKey));
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-200/90 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-900/50 transition-colors"
                                >
                                  <Info className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>Ajuste de centavos</span>
                                </button>
                                <span
                                  role="tooltip"
                                  className={`pointer-events-none absolute left-0 bottom-full mb-1.5 z-30 w-56 rounded-lg bg-slate-900 dark:bg-slate-100 px-2.5 py-1.5 text-[11px] leading-snug text-white dark:text-slate-900 shadow-lg transition-opacity ${
                                    tooltipOpen
                                      ? 'opacity-100'
                                      : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                                  }`}
                                >
                                  {CENTS_ADJUSTMENT_TOOLTIP}
                                </span>
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {pending ? (
                              <>
                                {formatDateBR(pending.dataCompra)} · {pending.categoria}
                                {pending.totalParcelas > 1
                                  ? ` · ${pending.parcelaAtual}/${pending.totalParcelas}`
                                  : ''}{' '}
                                ·{' '}
                                {centsAdjusted && valorOriginal !== undefined ? (
                                  <span
                                    data-testid={`cents-diff-${m.lancamentoId}`}
                                    className="inline-flex items-center gap-1 font-mono"
                                  >
                                    <span className="line-through text-slate-400 dark:text-slate-500">
                                      {prefix}
                                      {formatBRL(valorOriginal)}
                                    </span>
                                    <span aria-hidden="true" className="text-slate-400">
                                      →
                                    </span>
                                    <span className="font-semibold text-teal-700 dark:text-teal-400">
                                      {prefix}
                                      {formatBRL(m.valorExtrato)}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="font-mono">
                                    {prefix}
                                    {formatBRL(pending.valor)}
                                  </span>
                                )}
                              </>
                            ) : (
                              ''
                            )}
                          </p>
                        </div>
                        <div className="md:text-right">
                          <p className="font-mono text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            {m.descricaoExtrato}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatDateBR(m.dataExtrato)} ·{' '}
                            {centsAdjusted && valorOriginal !== undefined ? (
                              <span className="inline-flex items-center gap-1 font-mono">
                                <span className="line-through text-slate-400 dark:text-slate-500">
                                  {prefix}
                                  {formatBRL(valorOriginal)}
                                </span>
                                <span aria-hidden="true">→</span>
                                <span className="font-semibold text-slate-800 dark:text-slate-100">
                                  {prefix}
                                  {formatBRL(m.valorExtrato)}
                                </span>
                              </span>
                            ) : (
                              <span className="font-mono">
                                {prefix}
                                {formatBRL(m.valorExtrato)}
                              </span>
                            )}{' '}
                            · {m.motivo}
                          </p>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* Statement-only items — 3-action decision workflow */}
          <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Itens somente no extrato ({editableOnlyItems.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Escolha o destino de cada item: lançar como conciliado, enviar para análise com o banco ou ignorar
                </p>
              </div>
            </div>

            {settledInvoices.length > 0 && (
              <div
                data-testid="settled-invoices-banner"
                className="rounded-xl border border-emerald-200/90 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2.5 space-y-1"
              >
                {settledInvoices.map((settled) => (
                  <p
                    key={settled.statementLineId}
                    className="flex flex-wrap items-center gap-1.5 text-xs text-emerald-900 dark:text-emerald-200"
                  >
                    <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>
                      Fatura <strong>{settled.cardNome}</strong> (
                      {formatCompetenciaShort(settled.competencia)}) quitada com{' '}
                      <strong className="font-mono tabular-nums">{formatBRL(settled.valor)}</strong>{' '}
                      ({settled.descricaoExtrato}) · nenhuma despesa duplicada
                    </span>
                  </p>
                ))}
              </div>
            )}

            {recordedTransfers.length > 0 && (
              <div
                data-testid="recorded-transfers-banner"
                className="rounded-xl border border-teal-200/90 dark:border-teal-900/70 bg-teal-50/70 dark:bg-teal-950/30 px-3.5 py-2.5 space-y-1"
              >
                {recordedTransfers.map((tr) => (
                  <p
                    key={tr.statementLineId}
                    className="flex flex-wrap items-center gap-1.5 text-xs text-teal-900 dark:text-teal-200"
                  >
                    <ArrowLeftRight
                      className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      Transferência interna registrada (
                      {tr.tipoMovimento === 'entrada'
                        ? `${tr.destinoNome || 'Outra conta'} → ${tr.origemNome}`
                        : `${tr.origemNome} → ${tr.destinoNome || 'Outra conta'}`}
                      ) · <strong className="font-mono tabular-nums">{formatBRL(tr.valor)}</strong>{' '}
                      · sem impacto no balanço
                    </span>
                  </p>
                ))}
              </div>
            )}

            {editableOnlyItems.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {settledInvoices.length > 0 || recordedTransfers.length > 0
                  ? 'Todas as linhas do extrato foram resolvidas ou vinculadas sem duplicar despesas.'
                  : 'Todos os itens do extrato foram vinculados aos seus lançamentos existentes.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {editableOnlyItems.map((item, idx) => {
                  const isRec = item.tipo === 'receita';
                  const catOptions = getCategoriesForTipo(isRec ? 'receita' : 'despesa');
                  const isIgnored = item.decision === 'ignorar';
                  const isAnalysis = item.decision === 'em_analise';
                  const isRecognized = item.decision === 'reconheco';
                  const canSettleInvoice = docType === 'conta' && !isRec;
                  const canMarkTransfer = docType === 'conta' && Boolean(selectedAccount) && Boolean(onRecordAccountTransfer);
                  const cardSuggestion = canSettleInvoice
                    ? detectCardPaymentSuggestion(item.descricaoExtrato, creditCards)
                    : { isSuggested: false, suggestedCardId: null };
                  const transferSuggestion = canMarkTransfer
                    ? detectInternalTransferSuggestion(
                        item.descricaoExtrato,
                        bankAccounts,
                        selectedAccount?.id,
                        userDisplayName
                      )
                    : { isSuggested: false, suggestedCounterpartAccountId: null };
                  const crossAccountMatch =
                    docType === 'conta' ? crossAccountCandidates[item.statementLineId] : undefined;

                  const updateItem = (patch: Partial<EditableStatementOnlyItem>) => {
                    const next = [...editableOnlyItems];
                    next[idx] = { ...next[idx], ...patch };
                    setEditableOnlyItems(next);
                  };

                  return (
                    <div
                      key={item.statementLineId}
                      data-testid={`only-stmt-item-${item.statementLineId}`}
                      className={`py-4 space-y-3 transition-opacity ${
                        isIgnored ? 'opacity-65' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p
                            className={`font-mono text-xs font-medium break-words ${
                              isIgnored
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : isAnalysis
                                ? 'text-amber-800 dark:text-amber-300'
                                : isRec
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {item.descricaoExtrato}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatDateBR(item.dataCompra)} ·{' '}
                            {isRec ? 'Entrada (Recebimento)' : 'Saída (Custo)'}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                            isIgnored
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : isAnalysis
                              ? 'text-amber-700 dark:text-amber-300'
                              : isRec
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {isRec ? `+${formatBRL(item.valor)}` : `-${formatBRL(item.valor)}`}
                        </span>
                      </div>

                      {/* 1-Click Cross-Account Correction Callout */}
                      {crossAccountMatch && selectedAccount && (
                        <div
                          data-testid={`cross-account-callout-${item.statementLineId}`}
                          className="rounded-xl border border-teal-200 dark:border-teal-800/80 bg-teal-50/70 dark:bg-teal-950/35 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 text-xs text-teal-950 dark:text-teal-100">
                            <p className="font-semibold">
                              Encontrado em {crossAccountMatch.previousAccount?.nome || 'outra conta'}:{' '}
                              {crossAccountMatch.lancamento.estabelecimento}
                            </p>
                            <p className="text-[11px] text-teal-800/85 dark:text-teal-300/85 tabular-nums">
                              {formatDateBR(crossAccountMatch.lancamento.dataCompra)} ·{' '}
                              {formatBRL(crossAccountMatch.lancamento.valor)} · registrado em outra conta
                            </p>
                          </div>
                          <button
                            type="button"
                            data-testid={`cross-account-fix-${item.statementLineId}`}
                            onClick={() => handleCrossAccountMove(item, crossAccountMatch)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors min-h-[38px] whitespace-nowrap shrink-0"
                          >
                            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Conciliar e mover para {selectedAccount.nome}</span>
                          </button>
                        </div>
                      )}

                      {/* Compact Decision Action Buttons */}
                      <div
                        role="group"
                        aria-label={`Ação para ${item.descricaoExtrato}`}
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        {canSettleInvoice && (
                          <button
                            type="button"
                            data-testid={`action-quitar-${item.statementLineId}`}
                            onClick={() =>
                              setQuitarTarget({
                                item,
                                suggestedCardId:
                                  cardSuggestion.suggestedCardId ||
                                  defaultCard?.id ||
                                  creditCards[0]?.id ||
                                  '',
                                suggestedCompetencia: suggestInvoiceCompetenciaFromDate(
                                  item.dataCompra,
                                  competencia
                                ),
                              })
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                              cardSuggestion.isSuggested
                                ? 'border-teal-600/80 dark:border-teal-500/80 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 hover:bg-teal-100/80 dark:hover:bg-teal-900/60 ring-1 ring-teal-500/20'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-teal-500/60 hover:text-teal-800 dark:hover:text-teal-300'
                            }`}
                          >
                            <CreditCard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Quitar fatura</span>
                            {cardSuggestion.isSuggested && (
                              <span
                                data-testid={`quitar-suggested-${item.statementLineId}`}
                                className="text-[10px] font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300"
                              >
                                · Sugerido
                              </span>
                            )}
                          </button>
                        )}

                        {canMarkTransfer && (
                          <button
                            type="button"
                            data-testid={`transfer-between-accounts-btn-${item.statementLineId}`}
                            onClick={() =>
                              setTransferTarget({
                                item,
                                suggestedCounterpartId:
                                  transferSuggestion.suggestedCounterpartAccountId || '',
                              })
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                              transferSuggestion.isSuggested && !cardSuggestion.isSuggested
                                ? 'border-teal-600/80 dark:border-teal-500/80 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 hover:bg-teal-100/80 dark:hover:bg-teal-900/60 ring-1 ring-teal-500/20'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-teal-500/60 hover:text-teal-800 dark:hover:text-teal-300'
                            }`}
                          >
                            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Transferência entre contas</span>
                            {transferSuggestion.isSuggested && !cardSuggestion.isSuggested && (
                              <span
                                data-testid={`transfer-suggested-${item.statementLineId}`}
                                className="text-[10px] font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300"
                              >
                                · Sugerido
                              </span>
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          aria-pressed={isRecognized}
                          data-testid={`action-reconheco-${item.statementLineId}`}
                          onClick={() => updateItem({ decision: 'reconheco' })}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                            isRecognized
                              ? 'border-emerald-500/80 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Reconheço (Lançar)</span>
                        </button>

                        <button
                          type="button"
                          aria-pressed={isAnalysis}
                          data-testid={`action-analise-${item.statementLineId}`}
                          onClick={() => updateItem({ decision: 'em_analise' })}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                            isAnalysis
                              ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Não reconheço (Analisar c/ banco)</span>
                        </button>

                        <button
                          type="button"
                          aria-pressed={isIgnored}
                          data-testid={`action-ignorar-${item.statementLineId}`}
                          onClick={() => updateItem({ decision: 'ignorar' })}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] whitespace-nowrap ${
                            isIgnored
                              ? 'border-slate-400 dark:border-slate-600 bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Ignorar</span>
                        </button>
                      </div>

                      {/* Option 1: Reconheço (Lançar como Conciliado) */}
                      {isRecognized && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                          <select
                            aria-label={`Tipo para ${item.descricaoExtrato}`}
                            value={item.tipo}
                            onChange={(e) => {
                              const nextTipo = e.target.value as TipoLancamento;
                              const nextCats = getCategoriesForTipo(nextTipo);
                              const defCat = nextTipo === 'receita' ? 'Pix Recebido' : nextCats[0];
                              const defSub = getSubcategoriesFor(nextTipo, defCat)[0] || 'Diversos';
                              updateItem({
                                tipo: nextTipo,
                                categoria: defCat,
                                subcategoria: defSub,
                                formaPagamento: nextTipo === 'receita' ? 'Pix' : item.formaPagamento,
                                ...(nextTipo === 'receita'
                                  ? { cartaoId: undefined, cartaoNome: undefined }
                                  : {}),
                              });
                            }}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                          >
                            <option value="despesa">Custo (Saída)</option>
                            <option value="receita">Recebimento (Entrada)</option>
                          </select>
                          <input
                            type="text"
                            aria-label={`Descrição amigável para ${item.descricaoExtrato}`}
                            value={item.estabelecimento}
                            onChange={(e) => updateItem({ estabelecimento: e.target.value })}
                            placeholder={isRec ? 'Origem / Pagador' : 'Descrição amigável'}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                          />
                          <select
                            aria-label={`Categoria para ${item.descricaoExtrato}`}
                            value={item.categoria}
                            onChange={(e) => {
                              const cat = e.target.value;
                              const defSub =
                                getSubcategoriesFor(isRec ? 'receita' : 'despesa', cat)[0] ||
                                'Diversos';
                              updateItem({ categoria: cat, subcategoria: defSub });
                            }}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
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
                            onChange={(e) => updateItem({ subcategoria: e.target.value })}
                            placeholder="Subcategoria"
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                          />
                          <select
                            aria-label={`Forma de pagamento para ${item.descricaoExtrato}`}
                            value={item.formaPagamento}
                            onChange={(e) => {
                              const nextForma = e.target.value as FormaPagamento;
                              const card =
                                !isRec && nextForma === 'Crédito'
                                  ? selectedCard || defaultCard
                                  : null;
                              updateItem({
                                formaPagamento: nextForma,
                                cartaoId: card?.id,
                                cartaoNome: card?.nome,
                              });
                            }}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                          >
                            {FORMAS_PAGAMENTO.map((fp) => (
                              <option key={fp} value={fp}>
                                {fp}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Option 2: Não reconheço (Analisar c/ banco) */}
                      {isAnalysis && (
                        <div className="rounded-xl border border-amber-200/90 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-2.5">
                          <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200">
                            Será salvo como <strong>Em análise</strong> mantendo a descrição original do extrato ({item.descricaoExtrato}).
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                            <select
                              aria-label={`Forma ou conta para análise de ${item.descricaoExtrato}`}
                              value={item.formaPagamento}
                              onChange={(e) => {
                                const nextForma = e.target.value as FormaPagamento;
                                const card =
                                  nextForma === 'Crédito'
                                    ? selectedCard || defaultCard
                                    : null;
                                updateItem({
                                  formaPagamento: nextForma,
                                  cartaoId: card?.id,
                                  cartaoNome: card?.nome,
                                });
                              }}
                              className="sm:col-span-3 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                            >
                              {FORMAS_PAGAMENTO.map((fp) => (
                                <option key={fp} value={fp}>
                                  {fp}
                                </option>
                              ))}
                            </select>

                            {item.formaPagamento === 'Crédito' && creditCards.length > 0 && (
                              <select
                                aria-label={`Cartão para análise de ${item.descricaoExtrato}`}
                                value={item.cartaoId || ''}
                                onChange={(e) => {
                                  const card =
                                    creditCards.find((c) => c.id === e.target.value) || null;
                                  updateItem({
                                    cartaoId: card?.id,
                                    cartaoNome: card?.nome,
                                  });
                                }}
                                className="sm:col-span-3 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                              >
                                <option value="">Sem cartão</option>
                                {creditCards.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.nome}
                                  </option>
                                ))}
                              </select>
                            )}

                            <input
                              type="text"
                              data-testid={`obs-input-${item.statementLineId}`}
                              aria-label={`Observação ou protocolo para ${item.descricaoExtrato}`}
                              value={item.observacao}
                              onChange={(e) => updateItem({ observacao: e.target.value })}
                              placeholder="Observação / Protocolo (ex.: Protocolo #1234 — ligar no banco)"
                              className={`${
                                item.formaPagamento === 'Crédito' && creditCards.length > 0
                                  ? 'sm:col-span-6'
                                  : 'sm:col-span-9'
                              } rounded-xl border border-amber-200 dark:border-amber-800/80 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 min-h-[38px]`}
                            />
                          </div>
                        </div>
                      )}

                      {/* Option 3: Ignorar */}
                      {isIgnored && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Descartado desta conciliação sem gravar como despesa (ideal para pagamento da própria fatura ou transferências entre contas).
                        </p>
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
              <span>
                {result.matched.length === 0 &&
                editableOnlyItems.length === 0 &&
                (settledInvoices.length > 0 || recordedTransfers.length > 0)
                  ? 'Concluir conciliação'
                  : 'Aplicar conciliação'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Month Internal Account Transfers History (Zero Impact on Monthly Totals) */}
      {monthTransfers.length > 0 && (
        <section
          data-testid="month-transfers-panel"
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowLeftRight
                className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0"
                aria-hidden="true"
              />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Transferências entre contas em {formatCompetenciaLabel(competencia)} (
                {monthTransfers.length})
              </h2>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Sem impacto em Recebido ou Custos
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {monthTransfers.map((tr) => {
              const flowLabel =
                tr.tipoMovimento === 'entrada'
                  ? `${tr.destinoAccountNome || 'Outra conta própria'} → ${tr.origemAccountNome}`
                  : `${tr.origemAccountNome} → ${tr.destinoAccountNome || 'Outra conta própria'}`;
              return (
                <div
                  key={tr.id}
                  data-testid={`month-transfer-row-${tr.id}`}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {flowLabel}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                      {formatDateBR(tr.data)} · {tr.descricaoExtrato}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      {formatBRL(tr.valor)}
                    </span>
                    {onUndoAccountTransfer && (
                      <button
                        type="button"
                        disabled={undoingTransferId === tr.id}
                        data-testid={`undo-transfer-btn-${tr.id}`}
                        onClick={async () => {
                          setUndoingTransferId(tr.id);
                          try {
                            await onUndoAccountTransfer(tr.id);
                          } finally {
                            setUndoingTransferId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 hover:border-rose-200 dark:hover:border-rose-900 min-h-[30px]"
                      >
                        {undoingTransferId === tr.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>Desfazer</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Quick Selector Modal / Bottom Sheet for "Quitar fatura" */}
      <QuitarFaturaSheet
        open={Boolean(quitarTarget)}
        statementLine={quitarTarget?.item || null}
        initialCardId={quitarTarget?.suggestedCardId || ''}
        initialCompetencia={quitarTarget?.suggestedCompetencia || competencia}
        creditCards={creditCards}
        lancamentos={lancamentos}
        invoicePayments={invoicePayments}
        onClose={() => setQuitarTarget(null)}
        onConfirm={handleConfirmQuitarFatura}
        onNavigateSettings={onNavigateSettings}
      />

      {/* Internal Transfer Between Accounts Modal / Bottom Sheet */}
      <AccountTransferModal
        open={Boolean(transferTarget)}
        statementLine={transferTarget?.item || null}
        selectedAccount={selectedAccount}
        bankAccounts={bankAccounts}
        initialCounterpartId={transferTarget?.suggestedCounterpartId || ''}
        onClose={() => setTransferTarget(null)}
        onConfirm={handleConfirmAccountTransfer}
        onNavigateSettings={onNavigateSettings}
      />

      {/* Invoice Payment Detail & Undo Modal */}
      <InvoiceStatusDetailModal
        summary={inspectedInvoiceSummary}
        onClose={() => setInspectInvoiceTarget(null)}
        onUndoInvoicePayment={onUndoInvoicePayment}
      />
    </div>
  );
};
