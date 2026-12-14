import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CreditCard,
  Landmark,
  Loader2,
  Mic,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  FORMAS_PAGAMENTO,
  getCategoriesForTipo,
  getSubcategoriesFor,
  type BankAccountConfig,
  type CreditCardConfig,
  type FormaPagamento,
  type Lancamento,
  type ParsedExpenseDraft,
  type TipoLancamento,
} from '../types/finance';
import {
  applyCardBillingToDraft,
  calculateCompetenciaForLancamento,
  expandInstallments,
  formatBRL,
  formatCompetenciaLabel,
  formatCompetenciaShort,
  formatDateBR,
  getCurrentCompetencia,
  getDefaultBankAccount,
  getDefaultCreditCard,
  getTodayISO,
  parseBrazilianCurrency,
  validateExpenseDraft,
} from '../utils/finance';
import {
  blobToBase64,
  formatRecordingDuration,
  mapMicrophoneError,
  normalizeAudioMimeType,
  selectSupportedAudioMimeType,
} from '../utils/voice';
import { parseExpenseWithAI, parseVoiceExpenseWithAI } from '../lib/aiClient';

interface QuickChatEntryViewProps {
  competencia: string;
  userApiKey: string;
  creditCards: CreditCardConfig[];
  bankAccounts: BankAccountConfig[];
  onSaveEntries: (entries: Omit<Lancamento, 'id'>[]) => Promise<void>;
  onNavigateList: (targetCompetencia?: string) => void;
  onNavigateSettings: () => void;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  isVoice?: boolean;
  durationLabel?: string;
  savedCompetencia?: string;
  hasPendingDraft?: boolean;
}

const MAX_RECORDING_SECONDS = 120;

function createEmptyDraft(
  defaultCompetencia: string,
  creditCards: CreditCardConfig[],
  bankAccounts: BankAccountConfig[] = [],
  tipo: TipoLancamento = 'despesa'
): ParsedExpenseDraft {
  const today = getTodayISO();
  const defaultCard = tipo === 'receita' ? null : getDefaultCreditCard(creditCards);
  const defaultAccount = getDefaultBankAccount(bankAccounts);
  const formaPagamento: FormaPagamento = tipo === 'receita' ? 'Pix' : 'Crédito';
  const isCredit = tipo === 'despesa' && formaPagamento === 'Crédito';
  const calculatedComp =
    isCredit && defaultCard
      ? calculateCompetenciaForLancamento({
          dataCompra: today,
          formaPagamento,
          tipo,
          card: defaultCard,
        })
      : defaultCompetencia || getCurrentCompetencia();

  return {
    tipo,
    dataCompra: today,
    competencia: calculatedComp,
    estabelecimento: '',
    detalhe: '',
    categoria: tipo === 'receita' ? 'Pix Recebido' : 'Alimentação',
    subcategoria: tipo === 'receita' ? 'Transferência Pessoal' : 'Restaurantes',
    formaPagamento,
    cartaoId: isCredit ? defaultCard?.id : undefined,
    cartaoNome: isCredit ? defaultCard?.nome : undefined,
    accountId: !isCredit ? defaultAccount?.id : undefined,
    accountNome: !isCredit ? defaultAccount?.nome : undefined,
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
  creditCards,
  bankAccounts,
  onSaveEntries,
  onNavigateList,
  onNavigateSettings,
}) => {
  const [mode, setMode] = useState<'chat' | 'manual'>('chat');
  const [promptInput, setPromptInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingSource, setAnalyzingSource] = useState<'text' | 'voice' | null>(null);
  const [saving, setSaving] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const discardRecordingRef = useRef(false);
  const recordingSecondsRef = useRef(0);
  const selectedMimeRef = useRef('');
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const previewSectionRef = useRef<HTMLElement | null>(null);
  const processRecordedAudioRef = useRef<
    (chunks: Blob[], rawMime: string, durationSecs: number) => Promise<void>
  >(async () => {});

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Digite ou grave um áudio descrevendo um gasto ou recebimento (ex.: "200 mercado no crédito Nubank", "45 uber no pix do C6" ou "Recebi 650 no Pix") e eu preparo o lançamento automaticamente.',
    },
  ]);

  const [draft, setDraft] = useState<ParsedExpenseDraft | null>(null);
  const [manualDraft, setManualDraft] = useState<ParsedExpenseDraft>(() =>
    createEmptyDraft(competencia, creditCards, bankAccounts)
  );
  const [manualValorText, setManualValorText] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);

  // If cards/accounts arrive asynchronously after mount, attach default origin to untouched manualDraft
  useEffect(() => {
    const defCard = getDefaultCreditCard(creditCards);
    const defAccount = getDefaultBankAccount(bankAccounts);
    setManualDraft((prev) => {
      const isCredit = prev.tipo !== 'receita' && prev.formaPagamento === 'Crédito';
      if (isCredit && defCard && !prev.cartaoId) {
        return {
          ...prev,
          cartaoId: defCard.id,
          cartaoNome: defCard.nome,
          competencia: calculateCompetenciaForLancamento({
            dataCompra: prev.dataCompra,
            formaPagamento: prev.formaPagamento,
            tipo: prev.tipo,
            card: defCard,
          }),
        };
      }
      if (!isCredit && defAccount && !prev.accountId) {
        return {
          ...prev,
          accountId: defAccount.id,
          accountNome: defAccount.nome,
        };
      }
      return prev;
    });
  }, [creditCards, bankAccounts]);

  const activeDraft = mode === 'chat' ? draft : manualDraft;

  const previewInstallments = useMemo(() => {
    if (!activeDraft) return [];
    if (!activeDraft.valor || activeDraft.valor <= 0) return [];
    return expandInstallments(activeDraft, {
      treatValorAsTotal: activeDraft.valorEhTotal ?? activeDraft.totalParcelas > 1,
    });
  }, [activeDraft]);

  const stopStreamAndTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      discardRecordingRef.current = true;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      stopStreamAndTimer();
    };
  }, []);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, analyzing]);

  const handleAnalyze = async (customText?: string) => {
    const textToSend = (customText ?? promptInput).trim();
    if (!textToSend || analyzing || isRecording) return;

    setFormErrors([]);
    setPromptInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', text: textToSend },
    ]);
    setAnalyzing(true);
    setAnalyzingSource('text');

    try {
      const extracted = await parseExpenseWithAI({
        text: textToSend,
        referenceDate: getTodayISO(),
        defaultCompetencia: competencia,
        cardNames: creditCards.map((c) => c.nome),
        accountNames: bankAccounts.map((a) => a.nome),
        apiKey: userApiKey,
      });
      const billed = applyCardBillingToDraft(extracted, creditCards, textToSend, bankAccounts);
      setDraft(billed);
      const tipoLabel = billed.tipo === 'receita' ? 'recebimento' : 'despesa';
      const parcelasInfo =
        billed.totalParcelas > 1
          ? ` em ${billed.totalParcelas}x`
          : '';
      const originInfo =
        billed.formaPagamento === 'Crédito' && billed.cartaoNome
          ? ` no cartão ${billed.cartaoNome} (fatura de ${formatCompetenciaLabel(billed.competencia)})`
          : billed.accountNome
          ? ` (${billed.formaPagamento} · conta ${billed.accountNome})`
          : '';
      setMessages((prev) => [
        ...prev.map((m) => (m.hasPendingDraft ? { ...m, hasPendingDraft: false } : m)),
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: `Extraí ${tipoLabel} "${billed.estabelecimento}" (${billed.categoria} / ${billed.subcategoria}) no valor de ${formatBRL(billed.valor)}${parcelasInfo}${originInfo}. Confirme abaixo para salvar na lista.`,
          hasPendingDraft: true,
        },
      ]);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setTimeout(() => {
          previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao analisar com Gemini.';
      setMessages((prev) => [
        ...prev,
        { id: `e_${Date.now()}`, role: 'error', text: msg },
      ]);
    } finally {
      setAnalyzing(false);
      setAnalyzingSource(null);
    }
  };

  const processRecordedAudio = async (
    chunks: Blob[],
    rawMime: string,
    durationSecs: number
  ) => {
    const normalizedMime = normalizeAudioMimeType(rawMime);
    const audioBlob = new Blob(chunks, { type: rawMime || normalizedMime });

    if (audioBlob.size === 0) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_empty_${Date.now()}`,
          role: 'error',
          text: 'Nenhum áudio foi captado. Verifique o microfone e tente gravar novamente.',
        },
      ]);
      return;
    }

    setAnalyzing(true);
    setAnalyzingSource('voice');
    setFormErrors([]);

    try {
      const audioBase64 = await blobToBase64(audioBlob);
      const { transcription, draft: extracted } = await parseVoiceExpenseWithAI({
        audioBase64,
        mimeType: normalizedMime,
        referenceDate: getTodayISO(),
        defaultCompetencia: competencia,
        cardNames: creditCards.map((c) => c.nome),
        accountNames: bankAccounts.map((a) => a.nome),
        apiKey: userApiKey,
      });

      const billed = applyCardBillingToDraft(extracted, creditCards, transcription, bankAccounts);
      setDraft(billed);
      const tipoLabel = billed.tipo === 'receita' ? 'recebimento' : 'despesa';
      const parcelasInfo =
        billed.totalParcelas > 1 ? ` em ${billed.totalParcelas}x` : '';
      const originInfo =
        billed.formaPagamento === 'Crédito' && billed.cartaoNome
          ? ` no cartão ${billed.cartaoNome} (fatura de ${formatCompetenciaLabel(billed.competencia)})`
          : billed.accountNome
          ? ` (${billed.formaPagamento} · conta ${billed.accountNome})`
          : '';
      const durationLabel = formatRecordingDuration(Math.max(1, durationSecs));
      const spokenText = transcription || 'Áudio transcrito com sucesso';

      setMessages((prev) => [
        ...prev.map((m) => (m.hasPendingDraft ? { ...m, hasPendingDraft: false } : m)),
        {
          id: `u_voice_${Date.now()}`,
          role: 'user',
          text: spokenText,
          isVoice: true,
          durationLabel,
        },
        {
          id: `a_voice_${Date.now()}`,
          role: 'assistant',
          text: `Entendi pela sua fala: "${spokenText}". Extraí ${tipoLabel} "${billed.estabelecimento}" (${billed.categoria} / ${billed.subcategoria}) no valor de ${formatBRL(billed.valor)}${parcelasInfo}${originInfo}. Confirme abaixo para salvar na lista.`,
          hasPendingDraft: true,
        },
      ]);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setTimeout(() => {
          previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro ao transcrever e analisar o áudio com Gemini.';
      setMessages((prev) => [
        ...prev,
        { id: `e_voice_${Date.now()}`, role: 'error', text: msg },
      ]);
    } finally {
      setAnalyzing(false);
      setAnalyzingSource(null);
    }
  };

  processRecordedAudioRef.current = processRecordedAudio;

  const stopRecording = (discard = false) => {
    discardRecordingRef.current = discard;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        stopStreamAndTimer();
        setIsRecording(false);
        setRecordingSeconds(0);
      }
    } else {
      stopStreamAndTimer();
      setIsRecording(false);
      setRecordingSeconds(0);
    }
  };

  const startRecording = async () => {
    if (analyzing || isRecording) return;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_mic_unsupported_${Date.now()}`,
          role: 'error',
          text: mapMicrophoneError({ name: 'NotSupportedError' }),
        },
      ]);
      return;
    }

    setFormErrors([]);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime = selectSupportedAudioMimeType();
      selectedMimeRef.current = preferredMime;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;
      recordingSecondsRef.current = 0;

      let recorder: MediaRecorder;
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        stopStreamAndTimer();
        setIsRecording(false);
        setRecordingSeconds(0);
        setMessages((prev) => [
          ...prev,
          {
            id: `e_rec_${Date.now()}`,
            role: 'error',
            text: 'Ocorreu um erro durante a gravação do áudio. Tente novamente.',
          },
        ]);
      };

      recorder.onstop = () => {
        const chunks = [...audioChunksRef.current];
        const mime = recorder.mimeType || selectedMimeRef.current || chunks[0]?.type || 'audio/webm';
        const duration = recordingSecondsRef.current;
        const shouldDiscard = discardRecordingRef.current;

        audioChunksRef.current = [];
        mediaRecorderRef.current = null;
        stopStreamAndTimer();
        setIsRecording(false);
        setRecordingSeconds(0);
        recordingSecondsRef.current = 0;

        if (!shouldDiscard) {
          void processRecordedAudioRef.current(chunks, mime, duration);
        }
      };

      try {
        recorder.start(250);
      } catch {
        recorder.start();
      }
      setIsRecording(true);
      setRecordingSeconds(0);

      timerRef.current = setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
        if (recordingSecondsRef.current >= MAX_RECORDING_SECONDS) {
          stopRecording(false);
        }
      }, 1000);
    } catch (err) {
      stopStreamAndTimer();
      setIsRecording(false);
      setRecordingSeconds(0);
      setMessages((prev) => [
        ...prev,
        {
          id: `e_mic_${Date.now()}`,
          role: 'error',
          text: mapMicrophoneError(err),
        },
      ]);
    }
  };

  const handleToggleVoiceRecording = () => {
    if (isRecording) {
      stopRecording(false);
    } else {
      void startRecording();
    }
  };

  const handleConfirmSave = async () => {
    const target = mode === 'chat' ? draft : manualDraft;
    if (!target) return;

    const errors = validateExpenseDraft(target);
    if (errors.length > 0) {
      setFormErrors(errors);
      if (mode === 'chat') {
        setMessages((prev) => [
          ...prev,
          {
            id: `e_val_${Date.now()}`,
            role: 'error',
            text: `Ajuste a prévia antes de salvar: ${errors.join(' ')}`,
          },
        ]);
      }
      previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    setFormErrors([]);
    setSaving(true);
    try {
      const entries = expandInstallments(target, {
        treatValorAsTotal: target.valorEhTotal ?? target.totalParcelas > 1,
      });
      await onSaveEntries(entries);
      const savedComp = entries[0]?.competencia || target.competencia;
      const compLabel = formatCompetenciaLabel(savedComp);

      if (mode === 'chat') {
        setDraft(null);
        setMessages((prev) => [
          ...prev.map((m) => (m.hasPendingDraft ? { ...m, hasPendingDraft: false } : m)),
          {
            id: `saved_${Date.now()}`,
            role: 'assistant',
            text:
              entries.length > 1
                ? `${entries.length} parcelas de "${target.estabelecimento}" salvas com sucesso a partir de ${compLabel}.`
                : `Lançamento "${target.estabelecimento}" (${formatBRL(entries[0].valor)}) salvo com sucesso em ${compLabel}.`,
            savedCompetencia: savedComp,
          },
        ]);
      } else {
        setManualDraft(createEmptyDraft(competencia, creditCards, bankAccounts));
        setManualValorText('');
        setMessages((prev) => [
          ...prev,
          {
            id: `saved_m_${Date.now()}`,
            role: 'assistant',
            text:
              entries.length > 1
                ? `${entries.length} parcelas de "${target.estabelecimento}" salvas com sucesso a partir de ${compLabel}.`
                : `Lançamento "${target.estabelecimento}" salvo com sucesso em ${compLabel}.`,
            savedCompetencia: savedComp,
          },
        ]);
        setMode('chat');
      }
    } catch (err) {
      console.error('[FinFluxo] Erro ao salvar lançamento:', err);
      const msg = err instanceof Error ? err.message : 'Erro ao salvar lançamento.';
      setFormErrors([msg]);
      setMessages((prev) => [
        ...prev,
        { id: `e_save_${Date.now()}`, role: 'error', text: msg },
      ]);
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
            Digite, fale por voz ou preencha manualmente com parcelamento automático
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
              if (isRecording) stopRecording(true);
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
          <section className="lg:col-span-6 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
            <div
              ref={messagesContainerRef}
              className="flex-1 min-h-[260px] max-h-[520px] p-4 sm:p-5 space-y-3.5 overflow-y-auto"
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    role={m.role === 'error' ? 'alert' : undefined}
                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-teal-700 text-white rounded-br-sm'
                        : m.role === 'error'
                        ? 'border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 rounded-bl-sm'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm'
                    }`}
                  >
                    {m.isVoice && (
                      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-teal-100">
                        <Mic className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Transcrição de voz</span>
                        {m.durationLabel && (
                          <span className="font-mono opacity-85">· {m.durationLabel}</span>
                        )}
                      </div>
                    )}
                    <p>{m.isVoice ? `“${m.text}”` : m.text}</p>
                    {m.hasPendingDraft && draft && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={handleConfirmSave}
                          data-testid="chat-inline-confirm-btn"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[34px]"
                        >
                          {saving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Confirmar e Salvar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            previewSectionRef.current?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'start',
                            })
                          }
                          className="text-xs font-medium text-teal-700 dark:text-teal-300 hover:underline px-1 py-1"
                        >
                          Editar prévia
                        </button>
                      </div>
                    )}
                    {m.savedCompetencia && (
                      <button
                        type="button"
                        onClick={() => onNavigateList(m.savedCompetencia)}
                        data-testid="chat-view-saved-in-list-btn"
                        className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline"
                      >
                        Ver na Lista ({formatCompetenciaShort(m.savedCompetencia)})
                      </button>
                    )}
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
                  <span>
                    {analyzingSource === 'voice'
                      ? 'Transcrevendo áudio e analisando com Gemini...'
                      : 'Analisando lançamento com Gemini...'}
                  </span>
                </div>
              )}
            </div>

            <div className="shrink-0">
              {/* Chat Input Form + Voice Recorder */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAnalyze();
                }}
                className="border-t border-slate-200/80 dark:border-slate-800 p-3 sm:p-4 flex items-center gap-2"
              >
              {isRecording ? (
                <div
                  role="status"
                  aria-live="polite"
                  data-testid="voice-recording-bar"
                  className="flex flex-1 items-center justify-between gap-2 rounded-xl border border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 min-h-[44px]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="relative flex h-2.5 w-2.5 shrink-0"
                      aria-hidden="true"
                    >
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500 opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-600" />
                    </span>
                    <span className="text-xs font-semibold text-rose-800 dark:text-rose-200 truncate">
                      Gravando áudio
                    </span>
                    <span
                      data-testid="voice-recording-timer"
                      className="font-mono text-xs font-semibold text-rose-700 dark:text-rose-300 tabular-nums shrink-0"
                    >
                      {formatRecordingDuration(recordingSeconds)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => stopRecording(true)}
                      aria-label="Cancelar gravação de voz"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleVoiceRecording}
                      aria-label="Parar gravação e enviar áudio"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors min-h-[36px] whitespace-nowrap"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>Parar e enviar</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <label htmlFor="chat-expense-input" className="sr-only">
                    Descreva o gasto ou recebimento
                  </label>
                  <input
                    id="chat-expense-input"
                    type="text"
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    placeholder='Ex.: "38,50 almoço" ou "Recebi 650 no Pix"'
                    className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[44px]"
                  />
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={handleToggleVoiceRecording}
                    aria-label="Gravar lançamento por voz"
                    title="Toque para gravar por voz"
                    className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:border-teal-500 dark:hover:text-teal-300 disabled:opacity-50 transition-colors shrink-0"
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="submit"
                    disabled={analyzing || !promptInput.trim()}
                    aria-label="Enviar gasto para análise com IA"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-3.5 sm:px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Analisar</span>
                  </button>
                </>
              )}
              </form>
            </div>
          </section>

          {/* Structured Preview Confirmation Column */}
          <section
            ref={previewSectionRef}
            className="lg:col-span-6 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6"
          >
            {!draft ? (
              <div className="py-10 text-center space-y-2">
                <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Prévia de confirmação
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Assim que a IA transcrever sua voz ou analisar o texto, você poderá revisar cada campo e conferir todas as parcelas mensais antes de gravar no Firestore.
                </p>
                <div className="pt-3">
                  <button
                    type="button"
                    onClick={() => onNavigateList()}
                    className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                  >
                    Ver lista completa de lançamentos
                  </button>
                </div>
              </div>
            ) : (
              <DraftConfirmationForm
                draft={draft}
                creditCards={creditCards}
                bankAccounts={bankAccounts}
                subcategories={subcategoriesForCurrent}
                previewInstallments={previewInstallments}
                formErrors={formErrors}
                saving={saving}
                onChange={updateActiveDraft}
                onConfirm={handleConfirmSave}
                onNavigateSettings={onNavigateSettings}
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
            creditCards={creditCards}
            bankAccounts={bankAccounts}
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
            onNavigateSettings={onNavigateSettings}
            onCancel={() => {
              setManualDraft(createEmptyDraft(competencia, creditCards, bankAccounts));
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
  creditCards: CreditCardConfig[];
  bankAccounts: BankAccountConfig[];
  valorTextOverride?: string;
  onValorTextChange?: (raw: string) => void;
  subcategories: string[];
  previewInstallments: Omit<Lancamento, 'id'>[];
  formErrors: string[];
  saving: boolean;
  onChange: (patch: Partial<ParsedExpenseDraft>) => void;
  onConfirm: () => Promise<void>;
  onNavigateSettings: () => void;
  onCancel: () => void;
  isManual?: boolean;
}

const DraftConfirmationForm: React.FC<DraftConfirmationFormProps> = ({
  draft,
  creditCards,
  bankAccounts,
  valorTextOverride,
  onValorTextChange,
  subcategories,
  previewInstallments,
  formErrors,
  saving,
  onChange,
  onConfirm,
  onNavigateSettings,
  onCancel,
  isManual = false,
}) => {
  const isReceita = draft.tipo === 'receita';
  const isCreditExpense = !isReceita && draft.formaPagamento === 'Crédito';
  const availableCategories = getCategoriesForTipo(isReceita ? 'receita' : 'despesa');

  const selectedCard = useMemo(() => {
    if (!isCreditExpense) return null;
    if (draft.cartaoId) {
      return creditCards.find((c) => c.id === draft.cartaoId) || null;
    }
    if (draft.cartaoNome) {
      return (
        creditCards.find(
          (c) => c.nome.toLowerCase() === draft.cartaoNome?.toLowerCase()
        ) || null
      );
    }
    return null;
  }, [isCreditExpense, draft.cartaoId, draft.cartaoNome, creditCards]);

  const selectedAccount = useMemo(() => {
    if (isCreditExpense || bankAccounts.length === 0) return null;
    if (draft.accountId) {
      const byId = bankAccounts.find((a) => a.id === draft.accountId);
      if (byId) return byId;
    }
    if (draft.accountNome) {
      const byName = bankAccounts.find(
        (a) => a.nome.toLowerCase() === draft.accountNome?.toLowerCase()
      );
      if (byName) return byName;
    }
    return getDefaultBankAccount(bankAccounts);
  }, [isCreditExpense, draft.accountId, draft.accountNome, bankAccounts]);

  const autoCalculatedComp = useMemo(
    () =>
      calculateCompetenciaForLancamento({
        dataCompra: draft.dataCompra,
        formaPagamento: draft.formaPagamento,
        tipo: draft.tipo,
        card: selectedCard,
      }),
    [draft.dataCompra, draft.formaPagamento, draft.tipo, selectedCard]
  );

  const isManualCompOverride =
    Boolean(draft.competencia) && draft.competencia !== autoCalculatedComp;

  const handleSwitchTipo = (nextTipo: TipoLancamento) => {
    if (nextTipo === draft.tipo) return;
    const cats = getCategoriesForTipo(nextTipo);
    const firstCat = nextTipo === 'receita' ? 'Pix Recebido' : cats[0];
    const firstSub = getSubcategoriesFor(nextTipo, firstCat)[0] || 'Diversos';
    const nextForma: FormaPagamento = nextTipo === 'receita' ? 'Pix' : 'Crédito';
    const nextCard = nextTipo === 'despesa' ? getDefaultCreditCard(creditCards) : null;
    const nextAccount = nextTipo === 'receita' ? getDefaultBankAccount(bankAccounts) : null;

    onChange({
      tipo: nextTipo,
      categoria: firstCat,
      subcategoria: firstSub,
      formaPagamento: nextForma,
      cartaoId: nextCard?.id,
      cartaoNome: nextCard?.nome,
      accountId: nextAccount?.id,
      accountNome: nextAccount?.nome,
      competencia: calculateCompetenciaForLancamento({
        dataCompra: draft.dataCompra,
        formaPagamento: nextForma,
        tipo: nextTipo,
        card: nextCard,
      }),
    });
  };

  const handleDataCompraChange = (nextDate: string) => {
    onChange({
      dataCompra: nextDate,
      competencia: calculateCompetenciaForLancamento({
        dataCompra: nextDate,
        formaPagamento: draft.formaPagamento,
        tipo: draft.tipo,
        card: selectedCard,
      }),
    });
  };

  const handleFormaPagamentoChange = (nextForma: FormaPagamento) => {
    if (nextForma === 'Crédito' && !isReceita) {
      const card = selectedCard || getDefaultCreditCard(creditCards);
      onChange({
        formaPagamento: nextForma,
        cartaoId: card?.id,
        cartaoNome: card?.nome,
        accountId: undefined,
        accountNome: undefined,
        competencia: calculateCompetenciaForLancamento({
          dataCompra: draft.dataCompra,
          formaPagamento: nextForma,
          tipo: draft.tipo,
          card,
        }),
      });
    } else {
      const account = selectedAccount || getDefaultBankAccount(bankAccounts);
      onChange({
        formaPagamento: nextForma,
        cartaoId: undefined,
        cartaoNome: undefined,
        accountId: account?.id,
        accountNome: account?.nome,
        competencia: calculateCompetenciaForLancamento({
          dataCompra: draft.dataCompra,
          formaPagamento: nextForma,
          tipo: draft.tipo,
          card: null,
        }),
      });
    }
  };

  const handleCardChange = (cardId: string) => {
    const card = creditCards.find((c) => c.id === cardId) || null;
    onChange({
      cartaoId: card?.id,
      cartaoNome: card?.nome,
      competencia: calculateCompetenciaForLancamento({
        dataCompra: draft.dataCompra,
        formaPagamento: 'Crédito',
        tipo: draft.tipo,
        card,
      }),
    });
  };

  const handleAccountChange = (accountId: string) => {
    const acc = bankAccounts.find((a) => a.id === accountId) || null;
    onChange({
      accountId: acc?.id,
      accountNome: acc?.nome,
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

      {/* Clear Purchase Date / Card / Calculated Invoice Competence Preview Strip */}
      <div
        data-testid="billing-preview-summary"
        className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-950/60 px-3.5 py-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs"
      >
        <div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Data da compra
          </p>
          <p
            data-testid="preview-data-compra"
            className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white tabular-nums flex items-center gap-1.5"
          >
            <Calendar className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <span>{formatDateBR(draft.dataCompra)}</span>
          </p>
        </div>

        <div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {isCreditExpense ? 'Cartão' : 'Pagamento / Conta'}
          </p>
          <p
            data-testid="preview-cartao"
            className="mt-0.5 font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5"
          >
            {isCreditExpense ? (
              <CreditCard className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            ) : (
              <Landmark className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {isCreditExpense
                ? selectedCard
                  ? selectedCard.nome
                  : 'Sem cartão'
                : draft.formaPagamento}
            </span>
          </p>
          {isCreditExpense && selectedCard && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Vira {String(selectedCard.diaFechamento).padStart(2, '0')} · Vence{' '}
              {String(selectedCard.diaVencimento).padStart(2, '0')}
            </p>
          )}
          {!isCreditExpense && selectedAccount && (
            <p className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-xs shrink-0"
                style={{ backgroundColor: selectedAccount.cor }}
              />
              <span className="truncate">{selectedAccount.nome}</span>
            </p>
          )}
        </div>

        <div>
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Fatura / Competência
          </p>
          <p
            data-testid="preview-competencia"
            className="mt-0.5 font-semibold text-teal-800 dark:text-teal-300"
          >
            {formatCompetenciaLabel(draft.competencia)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isManualCompOverride
              ? 'Ajustada manualmente'
              : isCreditExpense && selectedCard
              ? 'Calculada pelo fechamento'
              : 'Mês da data da compra'}
          </p>
        </div>
      </div>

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
            onChange={(e) => handleDataCompraChange(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label htmlFor="draft-competencia" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Fatura / Competência
            </label>
            {isManualCompOverride && (
              <button
                type="button"
                onClick={() => onChange({ competencia: autoCalculatedComp })}
                className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                Usar calculada
              </button>
            )}
          </div>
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
            onChange={(e) => handleFormaPagamentoChange(e.target.value as FormaPagamento)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
          >
            {FORMAS_PAGAMENTO.map((fp) => (
              <option key={fp} value={fp}>
                {fp}
              </option>
            ))}
          </select>
        </div>

        {isCreditExpense ? (
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="draft-cartao" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Cartão de crédito
              </label>
              {creditCards.length === 0 && (
                <button
                  type="button"
                  onClick={onNavigateSettings}
                  className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Cadastrar
                </button>
              )}
            </div>
            <select
              id="draft-cartao"
              value={selectedCard?.id || ''}
              onChange={(e) => handleCardChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
            >
              <option value="">Sem cartão (mês da compra)</option>
              {creditCards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                  {c.padrao ? ' (Padrão)' : ''} · Vira {String(c.diaFechamento).padStart(2, '0')} / Vence{' '}
                  {String(c.diaVencimento).padStart(2, '0')}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="draft-conta" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Conta bancária
              </label>
              {bankAccounts.length === 0 && (
                <button
                  type="button"
                  onClick={onNavigateSettings}
                  className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Cadastrar
                </button>
              )}
            </div>
            <select
              id="draft-conta"
              data-testid="draft-conta-select"
              value={selectedAccount?.id || ''}
              onChange={(e) => handleAccountChange(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
            >
              {bankAccounts.length === 0 && <option value="">Conta principal</option>}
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
