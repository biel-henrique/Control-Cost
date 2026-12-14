import {
  CATEGORIAS_LIST,
  CATEGORIAS_RECEITA_LIST,
  FORMAS_PAGAMENTO,
  type BankStatementLine,
  type Lancamento,
  type ParsedExpenseDraft,
  type ReconciliationResult,
} from '../types/finance';
import {
  normalizeExtractedStatementLines,
  normalizeParsedDraft,
  normalizeReconciliationPayload,
  normalizeVoiceParsedResponse,
  parseGeminiJsonPayload,
} from '../utils/aiParser';
import { reconcileWithCentsTolerance } from '../utils/finance';

const DIRECT_BYOK_MODELS = ['gemini-4-hydrogen', 'gemini-2.5-flash'] as const;

const SHARED_EXTRACTION_RULES = [
  'Você é um assistente brasileiro especialista em controle financeiro pessoal.',
  'Extraia um único lançamento estruturado em JSON (objeto único, NÃO array) a partir do relato em Português do Brasil.',
  'Identifique primeiro se é uma DESPESA/CUSTO (`tipo: "despesa"`) ou um RECEBIMENTO/ENTRADA (`tipo: "receita"`, ex.: salário, Pix recebido, reembolso, freelance, dividendos, venda, comissão, depósito).',
  `Categorias permitidas para despesa: ${CATEGORIAS_LIST.join(', ')}.`,
  `Categorias permitidas para receita: ${CATEGORIAS_RECEITA_LIST.join(', ')}.`,
  `Formas de pagamento permitidas: ${FORMAS_PAGAMENTO.join(', ')}.`,
  'Regras:',
  '- Para recebimentos como "recebi 650 no pix de freelance", "salário 6800 caiu hoje", "reembolso 120 pix do João", defina tipo = "receita", escolha a categoria de receita adequada e preencha estabelecimento com a origem/pagador.',
  '- Para salário mensal, marque recorrente = true e formaPagamento = "Transferência" (ou a forma informada).',
  '- Se o usuário não mencionar data, use a data de referência (hoje). Se mencionar "ontem", subtraia 1 dia.',
  '- Se o usuário mencionar parcelamento (ex.: "em 3x", "3 parcelas", "parcela 2/6"), preencha totalParcelas e parcelaAtual (padrão 1).',
  '- Para compras/recebimentos parcelados como "300 tênis na Centauro em 3x", defina valor = 300 e valorEhTotal = true. Se disser "3x de 100", defina valor = 100 e valorEhTotal = false.',
  '- Identifique serviços de streaming (Netflix, Amazon Prime, Spotify, Disney+, Max, Globoplay, YouTube Premium) na categoria "Streaming" e recorrente = true.',
  '- Se o usuário mencionar o nome de um cartão de crédito cadastrado (ou um banco/cartão como Nubank, Itaú, Inter, Santander, C6, C6 Black, XP, Bradesco, BTG) para compra no crédito/parcelada, preencha cartaoNome com o nome do cartão mencionado, defina formaPagamento = "Crédito" e retorne accountNome = "".',
  '- Se for uma RECEITA ou uma DESPESA à vista (Pix, Débito, Dinheiro, Boleto ou Transferência) e o usuário mencionar um banco ou conta cadastrada (ex.: "pix do C6", "débito Itaú", "recebi no Nubank"), preencha accountNome com o nome da conta mencionada e retorne cartaoNome = "". Caso nenhuma conta seja mencionada, retorne accountNome = "".',
  '- Atenção para bancos que existem tanto como cartão quanto como conta: se houver indicação explícita de Pix, Débito, Dinheiro, Boleto, Transferência, Conta ou Recebimento (ex.: "pix do C6"), trate como conta bancária (accountNome) e NÃO como crédito.',
  '- Sempre retorne conciliado = "pendente".',
];

const REST_DRAFT_SCHEMA_PROPERTIES = {
  tipo: { type: 'STRING', description: 'despesa ou receita' },
  dataCompra: { type: 'STRING', description: 'Data no formato YYYY-MM-DD' },
  competencia: { type: 'STRING', description: 'Mês de competência YYYY-MM' },
  estabelecimento: {
    type: 'STRING',
    description: 'Nome do estabelecimento/serviço (despesa) ou origem/pagador (receita)',
  },
  detalhe: { type: 'STRING', description: 'Descrição curta do lançamento' },
  categoria: { type: 'STRING', description: 'Uma das categorias permitidas conforme o tipo' },
  subcategoria: { type: 'STRING', description: 'Subcategoria específica' },
  formaPagamento: {
    type: 'STRING',
    description: 'Crédito, Débito, Pix, Dinheiro, Boleto ou Transferência',
  },
  cartaoNome: {
    type: 'STRING',
    description: 'Nome do cartão de crédito mencionado pelo usuário (ou string vazia se não mencionado)',
  },
  accountNome: {
    type: 'STRING',
    description: 'Nome da conta bancária mencionada pelo usuário para receitas ou gastos à vista (ou string vazia)',
  },
  parcelaAtual: { type: 'INTEGER', description: 'Número da parcela inicial (padrão 1)' },
  totalParcelas: { type: 'INTEGER', description: 'Total de parcelas (padrão 1)' },
  valor: { type: 'NUMBER', description: 'Valor numérico em reais (positivo)' },
  valorEhTotal: {
    type: 'BOOLEAN',
    description: 'True se o valor informado representa o total parcelado; false se for o valor de cada parcela',
  },
  recorrente: {
    type: 'BOOLEAN',
    description: 'True para assinaturas, salário ou contas fixas mensais',
  },
  conciliado: { type: 'STRING', description: 'Sempre pendente' },
};

const REST_DRAFT_REQUIRED = [
  'tipo',
  'dataCompra',
  'competencia',
  'estabelecimento',
  'detalhe',
  'categoria',
  'subcategoria',
  'formaPagamento',
  'cartaoNome',
  'accountNome',
  'parcelaAtual',
  'totalParcelas',
  'valor',
  'valorEhTotal',
  'recorrente',
  'conciliado',
];

function isJsonResponse(res: Response): boolean {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  return contentType.includes('application/json') || contentType.includes('+json');
}

function mapDirectGeminiError(status: number, rawMessage: string): string {
  const msg = rawMessage || '';
  if (msg.includes('API_KEY_INVALID') || status === 401 || status === 403) {
    return 'Chave Gemini API inválida ou sem permissão. Verifique sua chave na aba Configurações.';
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return 'Limite de requisições da Gemini API atingido temporariamente. Aguarde alguns instantes e tente novamente.';
  }
  return msg || 'Não foi possível consultar a IA Gemini. Tente novamente.';
}

/**
 * Fallback used strictly on static-only deployments (e.g. Firebase Hosting) where
 * /api/ai/* routes are not served by an Express backend, using ONLY the user's
 * personal BYOK Gemini API key stored in Firestore Settings.
 */
async function callDirectByokGeminiRest(params: {
  apiKey: string;
  systemInstruction: string;
  parts: Array<Record<string, unknown>>;
  responseSchema: Record<string, unknown>;
}): Promise<string> {
  const cleanKey = params.apiKey.trim();
  if (!cleanKey) {
    throw new Error(
      'Nenhuma Gemini API Key configurada. Acesse a aba Configurações e salve sua chave do Google AI Studio.'
    );
  }

  let lastError: Error | null = null;

  for (const model of DIRECT_BYOK_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      cleanKey
    )}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: params.systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: params.parts,
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
        },
      }),
    });

    const bodyText = await res.text();
    let bodyJson: Record<string, unknown> | null = null;
    try {
      bodyJson = JSON.parse(bodyText) as Record<string, unknown>;
    } catch {
      bodyJson = null;
    }

    if (!res.ok) {
      const apiErr = (bodyJson?.error as { message?: string } | undefined)?.message || bodyText;
      if (res.status === 404) {
        lastError = new Error(apiErr || `Modelo ${model} indisponível.`);
        continue;
      }
      console.error('[FinFluxo AI Direct REST] Erro da API Gemini:', res.status, bodyText);
      throw new Error(mapDirectGeminiError(res.status, apiErr));
    }

    const candidates = Array.isArray(bodyJson?.candidates) ? bodyJson.candidates : [];
    const firstCandidate = candidates[0] as
      | { content?: { parts?: Array<{ text?: string }> } }
      | undefined;
    const textPart = firstCandidate?.content?.parts?.find((p) => typeof p?.text === 'string')?.text;

    if (!textPart || !textPart.trim()) {
      console.error('[FinFluxo AI Direct REST] Resposta sem texto útil:', bodyText);
      throw new Error(
        'A IA retornou uma resposta vazia. Tente novamente ou reformule o lançamento.'
      );
    }

    return textPart;
  }

  throw (
    lastError ||
    new Error('Não foi possível conectar à API Gemini. Verifique sua chave na aba Configurações.')
  );
}

async function fetchBackendJson(
  endpoint: string,
  payload: Record<string, unknown>,
  apiKey?: string
): Promise<{ available: true; data: Record<string, unknown> } | { available: false }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey && apiKey.trim()) {
    headers['X-Gemini-Api-Key'] = apiKey.trim();
  }

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    return { available: false };
  }

  // Static hosting (e.g. Firebase Hosting SPA rewrite) returns 200 text/html or 404/405 for /api/*
  if (!isJsonResponse(res)) {
    return { available: false };
  }

  const rawBody = await res.text();
  let data: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    data = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    console.error(`[FinFluxo AI] Resposta JSON inválida de ${endpoint}:`, rawBody);
    throw new Error('Não foi possível interpretar a resposta do servidor de IA. Tente novamente.');
  }

  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : 'Não foi possível processar o pedido com a IA.'
    );
  }

  return { available: true, data };
}

export async function parseExpenseWithAI(params: {
  text: string;
  referenceDate: string;
  defaultCompetencia: string;
  cardNames?: string[];
  accountNames?: string[];
  apiKey?: string;
}): Promise<ParsedExpenseDraft> {
  const cleanCards = (params.cardNames || []).map((n) => String(n || '').trim()).filter(Boolean);
  const cleanAccounts = (params.accountNames || []).map((n) => String(n || '').trim()).filter(Boolean);
  const backend = await fetchBackendJson(
    '/api/ai/parse-expense',
    {
      text: params.text,
      referenceDate: params.referenceDate,
      defaultCompetencia: params.defaultCompetencia,
      cardNames: cleanCards,
      accountNames: cleanAccounts,
    },
    params.apiKey
  );

  if (backend.available) {
    const payload = 'draft' in backend.data ? backend.data.draft : backend.data;
    if (!payload) {
      console.error('[FinFluxo AI] Campo draft ausente na resposta:', backend.data);
      throw new Error(
        'Não foi possível interpretar a resposta da IA. Tente novamente ou reformule o lançamento.'
      );
    }
    return normalizeParsedDraft(payload, {
      fallbackDate: params.referenceDate,
      fallbackCompetencia: params.defaultCompetencia,
    });
  }

  // Static hosting fallback using user's BYOK key from Configurações
  const cardsContext =
    cleanCards.length > 0
      ? `\nCartões de crédito cadastrados do usuário: ${cleanCards.join(', ')}.`
      : '';
  const accountsContext =
    cleanAccounts.length > 0
      ? `\nContas bancárias cadastradas do usuário: ${cleanAccounts.join(', ')}.`
      : '';
  const rawText = await callDirectByokGeminiRest({
    apiKey: params.apiKey || '',
    systemInstruction: SHARED_EXTRACTION_RULES.join('\n'),
    parts: [
      {
        text: `Data de referência (hoje): ${params.referenceDate}. Competência padrão: ${params.defaultCompetencia}.${cardsContext}${accountsContext}\nMensagem do usuário: "${params.text.trim()}"`,
      },
    ],
    responseSchema: {
      type: 'OBJECT',
      properties: REST_DRAFT_SCHEMA_PROPERTIES,
      required: REST_DRAFT_REQUIRED,
    },
  });

  const parsed = parseGeminiJsonPayload(rawText);
  return normalizeParsedDraft(parsed, {
    fallbackDate: params.referenceDate,
    fallbackCompetencia: params.defaultCompetencia,
  });
}

export async function parseVoiceExpenseWithAI(params: {
  audioBase64: string;
  mimeType: string;
  referenceDate: string;
  defaultCompetencia: string;
  cardNames?: string[];
  accountNames?: string[];
  apiKey?: string;
}): Promise<{ transcription: string; draft: ParsedExpenseDraft }> {
  const cleanCards = (params.cardNames || []).map((n) => String(n || '').trim()).filter(Boolean);
  const cleanAccounts = (params.accountNames || []).map((n) => String(n || '').trim()).filter(Boolean);
  const backend = await fetchBackendJson(
    '/api/ai/parse-voice',
    {
      audioBase64: params.audioBase64,
      mimeType: params.mimeType,
      referenceDate: params.referenceDate,
      defaultCompetencia: params.defaultCompetencia,
      cardNames: cleanCards,
      accountNames: cleanAccounts,
    },
    params.apiKey
  );

  if (backend.available) {
    const draftPayload = 'draft' in backend.data ? backend.data.draft : backend.data;
    if (!draftPayload) {
      console.error('[FinFluxo AI] Campo draft ausente na resposta de voz:', backend.data);
      throw new Error(
        'Não foi possível interpretar o áudio com a IA. Tente falar novamente.'
      );
    }
    const draft = normalizeParsedDraft(draftPayload, {
      fallbackDate: params.referenceDate,
      fallbackCompetencia: params.defaultCompetencia,
    });
    return {
      transcription: String(backend.data.transcription || '').trim(),
      draft,
    };
  }

  // Static hosting fallback using user's BYOK key from Configurações
  const cleanMime = String(params.mimeType || 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const normalizedMime =
    cleanMime === 'audio/x-m4a' || cleanMime === 'audio/m4a'
      ? 'audio/mp4'
      : cleanMime.startsWith('audio/')
      ? cleanMime
      : 'audio/webm';
  const cardsContext =
    cleanCards.length > 0
      ? `\nCartões de crédito cadastrados do usuário: ${cleanCards.join(', ')}.`
      : '';
  const accountsContext =
    cleanAccounts.length > 0
      ? `\nContas bancárias cadastradas do usuário: ${cleanAccounts.join(', ')}.`
      : '';

  const rawText = await callDirectByokGeminiRest({
    apiKey: params.apiKey || '',
    systemInstruction: [
      ...SHARED_EXTRACTION_RULES,
      '- Primeiro transcreva exatamente o que o usuário falou em Português do Brasil no campo "transcricao".',
      '- Se o áudio estiver silencioso, inaudível ou sem nenhum gasto/recebimento identificável, retorne transcricao vazia e valor = 0.',
    ].join('\n'),
    parts: [
      {
        inlineData: {
          mimeType: normalizedMime,
          data: params.audioBase64.trim(),
        },
      },
      {
        text: `Data de referência (hoje): ${params.referenceDate}. Competência padrão: ${params.defaultCompetencia}.${cardsContext}${accountsContext}\nTranscreva fielmente a fala em Português do Brasil no campo "transcricao" e extraia os dados estruturados do gasto ou recebimento falado no áudio.`,
      },
    ],
    responseSchema: {
      type: 'OBJECT',
      properties: {
        transcricao: {
          type: 'STRING',
          description: 'Transcrição fiel da fala do usuário em Português do Brasil',
        },
        ...REST_DRAFT_SCHEMA_PROPERTIES,
      },
      required: ['transcricao', ...REST_DRAFT_REQUIRED],
    },
  });

  const parsed = parseGeminiJsonPayload(rawText);
  const result = normalizeVoiceParsedResponse(parsed, {
    fallbackDate: params.referenceDate,
    fallbackCompetencia: params.defaultCompetencia,
  });

  if (!result.transcription && (!result.draft.valor || result.draft.valor === 0)) {
    throw new Error(
      'Não consegui entender a fala no áudio gravado. Tente falar mais perto do microfone.'
    );
  }

  return result;
}

export async function reconcileStatementWithAI(params: {
  competencia: string;
  referenceCompetencia?: string;
  pendingLancamentos: Lancamento[];
  statementLines: BankStatementLine[];
  apiKey?: string;
}): Promise<ReconciliationResult> {
  const mappedPending = params.pendingLancamentos.map((l) => ({
    id: l.id,
    tipo: l.tipo || 'despesa',
    dataCompra: l.dataCompra,
    competencia: l.competencia,
    estabelecimento: l.estabelecimento,
    detalhe: l.detalhe,
    valor: l.valor,
    categoria: l.categoria,
    parcelaAtual: l.parcelaAtual,
    totalParcelas: l.totalParcelas,
  }));
  const mappedStatement = params.statementLines.map((s) => ({
    id: s.id,
    tipo: s.tipo || 'despesa',
    data: s.data,
    descricaoExtrato: s.descricaoExtrato,
    valor: s.valor,
    ...(s.parcela ? { parcela: s.parcela } : {}),
  }));

  const backend = await fetchBackendJson(
    '/api/ai/reconcile',
    {
      competencia: params.competencia,
      ...(params.referenceCompetencia
        ? { referenceCompetencia: params.referenceCompetencia }
        : {}),
      pendingLancamentos: mappedPending,
      statementLines: mappedStatement,
    },
    params.apiKey
  );

  if (backend.available) {
    const payload = 'result' in backend.data ? backend.data.result : backend.data;
    const normalized = normalizeReconciliationPayload(payload);
    return reconcileWithCentsTolerance(
      normalized,
      params.pendingLancamentos,
      params.statementLines,
      params.competencia
    );
  }

  const rawText = await callDirectByokGeminiRest({
    apiKey: params.apiKey || '',
    systemInstruction: [
      'Você é um auditor financeiro brasileiro especialista em conciliação bancária e de fatura de cartão.',
      'Cruze as linhas do extrato (`linhasExtrato`) com os lançamentos pendentes do mês (`lancamentosPendentes`), respeitando ENTRADAS (`receita`) e SAÍDAS (`despesa`).',
      '1. Um item corresponde a um lançamento pendente quando ambos têm o mesmo `tipo`, valor igual OU diferença de arredondamento de até R$ 0,05 (Math.abs(valorExtrato - valorLancamento) <= 0.05, muito comum em parcelas), e data/competência e descrição/estabelecimento compatíveis.',
      '2. Em faturas de cartão de crédito, é totalmente normal que a data da compra na fatura seja do mês anterior ao mês de vencimento (`competencia`, ex.: compra em Dezembro na fatura de Janeiro) ou de meses anteriores em compras parceladas (ex.: parcela 2/6). Concilie normalmente pela descrição, valor e parcela.',
      '3. Relação 1:1 entre linhas do extrato e lançamentos pendentes.',
      '4. Toda linha sem correspondência vai em `onlyInStatement` com sugestões limpas e `competencia` igual à competência informada.',
      `Categorias permitidas para despesa: ${CATEGORIAS_LIST.join(', ')}.`,
      `Categorias permitidas para receita: ${CATEGORIAS_RECEITA_LIST.join(', ')}.`,
      `Formas de pagamento permitidas: ${FORMAS_PAGAMENTO.join(', ')}.`,
    ].join('\n'),
    parts: [
      {
        text: JSON.stringify({
          competencia: params.competencia,
          ...(params.referenceCompetencia
            ? { mesReferenciaGastos: params.referenceCompetencia }
            : {}),
          lancamentosPendentes: mappedPending,
          linhasExtrato: mappedStatement,
        }),
      },
    ],
    responseSchema: {
      type: 'OBJECT',
      properties: {
        matched: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              statementLineId: { type: 'STRING' },
              lancamentoId: { type: 'STRING' },
              tipo: { type: 'STRING' },
              descricaoExtrato: { type: 'STRING' },
              dataExtrato: { type: 'STRING' },
              valorExtrato: { type: 'NUMBER' },
              confianca: { type: 'STRING' },
              motivo: { type: 'STRING' },
            },
            required: [
              'statementLineId',
              'lancamentoId',
              'tipo',
              'descricaoExtrato',
              'dataExtrato',
              'valorExtrato',
              'confianca',
              'motivo',
            ],
          },
        },
        onlyInStatement: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              statementLineId: { type: 'STRING' },
              tipo: { type: 'STRING' },
              dataCompra: { type: 'STRING' },
              competencia: { type: 'STRING' },
              descricaoExtrato: { type: 'STRING' },
              estabelecimento: { type: 'STRING' },
              detalhe: { type: 'STRING' },
              categoria: { type: 'STRING' },
              subcategoria: { type: 'STRING' },
              formaPagamento: { type: 'STRING' },
              valor: { type: 'NUMBER' },
              recorrente: { type: 'BOOLEAN' },
            },
            required: [
              'statementLineId',
              'tipo',
              'dataCompra',
              'competencia',
              'descricaoExtrato',
              'estabelecimento',
              'detalhe',
              'categoria',
              'subcategoria',
              'formaPagamento',
              'valor',
              'recorrente',
            ],
          },
        },
      },
      required: ['matched', 'onlyInStatement'],
    },
  });

  const parsed = parseGeminiJsonPayload(rawText);
  const normalized = normalizeReconciliationPayload(parsed);
  return reconcileWithCentsTolerance(
    normalized,
    params.pendingLancamentos,
    params.statementLines,
    params.competencia
  );
}

const STATEMENT_EXTRACTION_RULES = [
  'Você é um especialista brasileiro em leitura e extração de dados de faturas de cartão de crédito e extratos bancários.',
  'Extraia TODAS as linhas de transações reais presentes no documento (PDF, imagem/print ou texto livre) em JSON estruturado.',
  'Para cada transação extraída, preencha:',
  '- data: data da compra/lançamento no formato YYYY-MM-DD (converta DD/MM ou DD/MM/AAAA usando o ano da fatura ou a competência informada).',
  '- descricaoExtrato: descrição exata como aparece no extrato/fatura.',
  '- valor: valor numérico positivo em reais (ex.: 125.90).',
  '- tipo: "despesa" para compras/saídas ou "receita" para estornos, créditos na fatura, cashback, Pix recebido, salários ou entradas.',
  '- parcela: se houver parcela (ex.: "2/3"), informe no formato "atual/total"; caso contrário, retorne "".',
  'IGNORE cabeçalhos, rodapés, totais, subtotais, saldo anterior/final, limite e pagamento da fatura anterior.',
].join('\n');

export async function extractStatementWithAI(params: {
  competencia: string;
  invoiceCompetencia?: string;
  fileBase64?: string;
  mimeType?: string;
  fileName?: string;
  rawText?: string;
  apiKey?: string;
}): Promise<BankStatementLine[]> {
  const hasFile = Boolean(params.fileBase64 && params.fileBase64.trim().length > 0);
  const hasText = Boolean(params.rawText && params.rawText.trim().length > 0);
  if (!hasFile && !hasText) {
    throw new Error('Envie um arquivo (PDF ou imagem) ou cole o texto do extrato para leitura.');
  }

  const backend = await fetchBackendJson(
    '/api/ai/extract-statement',
    {
      competencia: params.competencia,
      ...(params.invoiceCompetencia ? { invoiceCompetencia: params.invoiceCompetencia } : {}),
      ...(hasFile
        ? {
            fileBase64: params.fileBase64,
            mimeType: params.mimeType,
            fileName: params.fileName,
          }
        : { rawText: params.rawText }),
    },
    params.apiKey
  );

  if (backend.available) {
    const payload =
      'statementLines' in backend.data
        ? backend.data.statementLines
        : 'transacoes' in backend.data
        ? backend.data.transacoes
        : backend.data;
    const lines = normalizeExtractedStatementLines(payload, {
      fallbackCompetencia: params.competencia,
    });
    if (lines.length === 0) {
      throw new Error(
        'Nenhuma transação foi encontrada neste documento. Verifique se o arquivo está legível ou cole as linhas manualmente.'
      );
    }
    return lines;
  }

  // Static hosting fallback using user's BYOK key from Configurações
  const invoiceNote =
    params.invoiceCompetencia && params.invoiceCompetencia !== params.competencia
      ? ` Fatura com vencimento em ${params.invoiceCompetencia} (gastos referentes a ${params.competencia} e parcelas de meses anteriores; mantenha a data original de compra em cada linha).`
      : '';
  const parts: Array<Record<string, unknown>> = [];
  if (hasFile) {
    const cleanMime = String(params.mimeType || 'application/pdf')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const normalizedMime = cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime;
    parts.push({
      inlineData: {
        mimeType: normalizedMime,
        data: params.fileBase64!.trim(),
      },
    });
    parts.push({
      text: `Competência de referência dos gastos: ${params.competencia}.${invoiceNote} Arquivo: ${params.fileName || 'extrato'}. Extraia todas as transações reais ignorando cabeçalhos, totais, saldo anterior e pagamento da fatura anterior.`,
    });
  } else {
    parts.push({
      text: `Competência de referência dos gastos: ${params.competencia}.${invoiceNote}\nTexto do extrato:\n"""\n${params.rawText!.trim().slice(0, 40000)}\n"""\nExtraia todas as transações reais ignorando cabeçalhos, totais, saldo anterior e pagamento da fatura anterior.`,
    });
  }

  const rawResponse = await callDirectByokGeminiRest({
    apiKey: params.apiKey || '',
    systemInstruction: STATEMENT_EXTRACTION_RULES,
    parts,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        transacoes: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              data: { type: 'STRING' },
              descricaoExtrato: { type: 'STRING' },
              valor: { type: 'NUMBER' },
              tipo: { type: 'STRING' },
              parcela: { type: 'STRING' },
            },
            required: ['data', 'descricaoExtrato', 'valor', 'tipo', 'parcela'],
          },
        },
      },
      required: ['transacoes'],
    },
  });

  const parsed = parseGeminiJsonPayload(rawResponse);
  const lines = normalizeExtractedStatementLines(parsed, {
    fallbackCompetencia: params.competencia,
  });

  if (lines.length === 0) {
    throw new Error(
      'Nenhuma transação foi encontrada neste documento. Verifique se o arquivo está legível ou cole as linhas manualmente.'
    );
  }

  return lines;
}

export async function checkServerAIHealth(): Promise<{ ok: boolean; serverKeyConfigured: boolean }> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok || !isJsonResponse(res)) return { ok: false, serverKeyConfigured: false };
    return (await res.json()) as { ok: boolean; serverKeyConfigured: boolean };
  } catch {
    return { ok: false, serverKeyConfigured: false };
  }
}
