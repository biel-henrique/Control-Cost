import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  normalizeExtractedStatementLines,
  normalizeParsedDraft,
  normalizeReconciliationPayload,
  normalizeVoiceParsedResponse,
  parseGeminiJsonPayload,
} from './src/utils/aiParser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';

const CATEGORIAS_DESPESA_VALIDAS = [
  'Alimentação',
  'Streaming',
  'Compras',
  'Transporte',
  'Moradia',
  'Saúde',
  'Lazer',
  'Educação',
  'Serviços',
  'Outros',
];

const CATEGORIAS_RECEITA_VALIDAS = [
  'Salário',
  'Pix Recebido',
  'Freelance & Serviços',
  'Investimentos',
  'Outras Entradas',
];

const FORMAS_VALIDAS = [
  'Crédito',
  'Débito',
  'Pix',
  'Dinheiro',
  'Boleto',
  'Transferência',
];

function getGeminiClient(req: express.Request): GoogleGenAI {
  const headerKey = String(req.header('x-gemini-api-key') || '').trim();
  const apiKey = headerKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    const err = new Error(
      'Nenhuma Gemini API Key configurada. Acesse a aba Configurações e salve sua chave do Google AI Studio.'
    );
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiError(error: unknown): { status: number; message: string } {
  const err = error as Error & { status?: number; statusCode?: number };
  const status = err.statusCode || err.status || 500;
  const raw = err.message || 'Erro inesperado ao consultar a IA Gemini.';

  if (status === 400 && raw.includes('Nenhuma Gemini API Key')) {
    return { status: 400, message: raw };
  }
  if (raw.includes('API_KEY_INVALID') || status === 401 || status === 403) {
    return {
      status: 401,
      message:
        'Chave Gemini API inválida ou sem permissão. Verifique sua chave na aba Configurações.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      message:
        'Limite de requisições da Gemini API atingido temporariamente. Aguarde alguns instantes e tente novamente.',
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: raw };
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      serverKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  const SHARED_EXTRACTION_RULES = [
    'Você é um assistente brasileiro especialista em controle financeiro pessoal.',
    'Extraia um único lançamento estruturado em JSON a partir do relato em Português do Brasil.',
    'Identifique primeiro se é uma DESPESA/CUSTO (`tipo: "despesa"`) ou um RECEBIMENTO/ENTRADA (`tipo: "receita"`, ex.: salário, Pix recebido, reembolso, freelance, dividendos, venda, comissão, depósito).',
    `Categorias permitidas para despesa: ${CATEGORIAS_DESPESA_VALIDAS.join(', ')}.`,
    `Categorias permitidas para receita: ${CATEGORIAS_RECEITA_VALIDAS.join(', ')}.`,
    `Formas de pagamento permitidas: ${FORMAS_VALIDAS.join(', ')}.`,
    'Regras:',
    '- Para recebimentos como "recebi 650 no pix de freelance", "salário 6800 caiu hoje", "reembolso 120 pix do João", defina tipo = "receita", escolha a categoria de receita adequada ("Salário", "Pix Recebido", "Freelance & Serviços", "Investimentos", "Outras Entradas") e preencha estabelecimento com a origem/pagador (ex.: "Empresa", "João", "Cliente Freelance").',
    '- Para salário mensal, marque recorrente = true e formaPagamento = "Transferência" (ou a forma informada).',
    '- Se o usuário não mencionar data, use a data de referência (hoje). Se mencionar "ontem", subtraia 1 dia.',
    '- Se o usuário mencionar parcelamento (ex.: "em 3x", "3 parcelas", "parcela 2/6", "em três vezes"), preencha totalParcelas e parcelaAtual (padrão 1).',
    '- Para compras/recebimentos parcelados como "300 tênis na Centauro em 3x", defina valor = 300 e valorEhTotal = true. Se disser "3x de 100", defina valor = 100 e valorEhTotal = false.',
    '- Identifique serviços de streaming (Netflix, Amazon Prime, Spotify, Disney+, Max, Globoplay, YouTube Premium) na categoria "Streaming" com subcategoria adequada ("Vídeo", "Música", "Jogos", "Nuvem & Apps") e recorrente = true.',
    '- Se o usuário mencionar o nome de um cartão de crédito cadastrado (ou um banco/cartão como Nubank, Itaú, Inter, Santander, C6, XP, Bradesco, BTG) para compra no crédito/parcelada, preencha cartaoNome com o nome do cartão mencionado, defina formaPagamento = "Crédito" e retorne accountNome = "".',
    '- Se for uma RECEITA ou uma DESPESA à vista (Pix, Débito, Dinheiro, Boleto ou Transferência) e o usuário mencionar um banco ou conta cadastrada (ex.: "pix do C6", "débito Itaú", "recebi no Nubank", "boleto pelo Inter"), preencha accountNome com o nome da conta mencionada e retorne cartaoNome = "". Caso nenhuma conta seja mencionada, retorne accountNome = "".',
    '- Atenção para bancos que existem tanto como cartão quanto como conta: se houver indicação explícita de Pix, Débito, Dinheiro, Boleto, Transferência, Conta ou Recebimento (ex.: "pix do C6"), trate como conta bancária (accountNome) e NÃO como crédito.',
    '- Sempre retorne conciliado = "pendente".',
  ];

  const DRAFT_SCHEMA_PROPERTIES = {
    tipo: { type: Type.STRING, description: 'despesa ou receita' },
    dataCompra: { type: Type.STRING, description: 'Data no formato YYYY-MM-DD' },
    competencia: { type: Type.STRING, description: 'Mês de competência YYYY-MM' },
    estabelecimento: {
      type: Type.STRING,
      description: 'Nome do estabelecimento/serviço (despesa) ou origem/pagador (receita)',
    },
    detalhe: { type: Type.STRING, description: 'Descrição curta do lançamento' },
    categoria: { type: Type.STRING, description: 'Uma das categorias permitidas conforme o tipo' },
    subcategoria: { type: Type.STRING, description: 'Subcategoria específica' },
    formaPagamento: {
      type: Type.STRING,
      description: 'Crédito, Débito, Pix, Dinheiro, Boleto ou Transferência',
    },
    cartaoNome: {
      type: Type.STRING,
      description: 'Nome do cartão de crédito mencionado pelo usuário (ou string vazia se não mencionado ou se for pagamento à vista/receita)',
    },
    accountNome: {
      type: Type.STRING,
      description: 'Nome da conta bancária mencionada pelo usuário para receitas ou gastos à vista (ou string vazia se não mencionado ou se for Crédito)',
    },
    parcelaAtual: { type: Type.INTEGER, description: 'Número da parcela inicial (padrão 1)' },
    totalParcelas: { type: Type.INTEGER, description: 'Total de parcelas (padrão 1)' },
    valor: { type: Type.NUMBER, description: 'Valor numérico em reais (positivo)' },
    valorEhTotal: {
      type: Type.BOOLEAN,
      description:
        'True se o valor informado representa o total parcelado; false se já for o valor de cada parcela',
    },
    recorrente: {
      type: Type.BOOLEAN,
      description: 'True para assinaturas, salário ou contas fixas mensais',
    },
    conciliado: { type: Type.STRING, description: 'Sempre pendente' },
  };

  const DRAFT_REQUIRED_FIELDS = [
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

  app.post('/api/ai/parse-expense', async (req, res) => {
    try {
      const { text, referenceDate, defaultCompetencia, cardNames, accountNames } = req.body as {
        text?: string;
        referenceDate?: string;
        defaultCompetencia?: string;
        cardNames?: string[];
        accountNames?: string[];
      };

      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Digite uma descrição do gasto ou recebimento para analisar.' });
        return;
      }

      const ai = getGeminiClient(req);
      const today =
        referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
          ? referenceDate
          : new Date().toISOString().slice(0, 10);
      const comp =
        defaultCompetencia && /^\d{4}-\d{2}$/.test(defaultCompetencia)
          ? defaultCompetencia
          : today.slice(0, 7);
      const cleanCards = Array.isArray(cardNames)
        ? cardNames.map((n) => String(n || '').trim()).filter(Boolean)
        : [];
      const cleanAccounts = Array.isArray(accountNames)
        ? accountNames.map((n) => String(n || '').trim()).filter(Boolean)
        : [];
      const cardsContext =
        cleanCards.length > 0
          ? `\nCartões de crédito cadastrados do usuário: ${cleanCards.join(', ')}.`
          : '';
      const accountsContext =
        cleanAccounts.length > 0
          ? `\nContas bancárias cadastradas do usuário: ${cleanAccounts.join(', ')}.`
          : '';

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Data de referência (hoje): ${today}. Competência padrão: ${comp}.${cardsContext}${accountsContext}\nMensagem do usuário: "${text.trim()}"`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: SHARED_EXTRACTION_RULES.join('\n'),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: DRAFT_SCHEMA_PROPERTIES,
            required: DRAFT_REQUIRED_FIELDS,
          },
        },
      });

      const rawText = response.text;
      let draft;
      try {
        const parsed = parseGeminiJsonPayload(rawText);
        draft = normalizeParsedDraft(parsed, {
          fallbackDate: today,
          fallbackCompetencia: comp,
        });
      } catch (parseErr) {
        console.error('[FinFluxo /api/ai/parse-expense] Resposta bruta inválida:', rawText);
        res.status(422).json({
          error:
            parseErr instanceof Error
              ? parseErr.message
              : 'Não foi possível interpretar a resposta da IA. Tente novamente.',
        });
        return;
      }

      res.json({ draft });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/parse-voice', async (req, res) => {
    try {
      const { audioBase64, mimeType, referenceDate, defaultCompetencia, cardNames, accountNames } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        referenceDate?: string;
        defaultCompetencia?: string;
        cardNames?: string[];
        accountNames?: string[];
      };

      if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.trim().length < 20) {
        res.status(400).json({ error: 'Áudio vazio ou muito curto. Tente falar novamente.' });
        return;
      }

      if (audioBase64.length > 9_000_000) {
        res.status(413).json({
          error: 'O áudio gravado excedeu o limite permitido. Grave uma mensagem mais curta.',
        });
        return;
      }

      const cleanMime = String(mimeType || 'audio/webm')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const normalizedMime =
        cleanMime === 'audio/x-m4a' || cleanMime === 'audio/m4a'
          ? 'audio/mp4'
          : cleanMime.startsWith('audio/')
          ? cleanMime
          : 'audio/webm';

      const ai = getGeminiClient(req);
      const today =
        referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
          ? referenceDate
          : new Date().toISOString().slice(0, 10);
      const comp =
        defaultCompetencia && /^\d{4}-\d{2}$/.test(defaultCompetencia)
          ? defaultCompetencia
          : today.slice(0, 7);
      const cleanCards = Array.isArray(cardNames)
        ? cardNames.map((n) => String(n || '').trim()).filter(Boolean)
        : [];
      const cleanAccounts = Array.isArray(accountNames)
        ? accountNames.map((n) => String(n || '').trim()).filter(Boolean)
        : [];
      const cardsContext =
        cleanCards.length > 0
          ? `\nCartões de crédito cadastrados do usuário: ${cleanCards.join(', ')}.`
          : '';
      const accountsContext =
        cleanAccounts.length > 0
          ? `\nContas bancárias cadastradas do usuário: ${cleanAccounts.join(', ')}.`
          : '';

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: audioBase64.trim(),
              },
            },
            {
              text: `Data de referência (hoje): ${today}. Competência padrão: ${comp}.${cardsContext}${accountsContext}\nTranscreva fielmente a fala em Português do Brasil no campo "transcricao" e extraia os dados estruturados do gasto ou recebimento falado no áudio.`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: [
            ...SHARED_EXTRACTION_RULES,
            '- Primeiro transcreva exatamente o que o usuário falou em Português do Brasil no campo "transcricao".',
            '- Se o áudio estiver silencioso, inaudível ou sem nenhum gasto/recebimento identificável, retorne transcricao explicando brevemente ou vazia e valor = 0.',
          ].join('\n'),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcricao: {
                type: Type.STRING,
                description: 'Transcrição fiel da fala do usuário em Português do Brasil',
              },
              ...DRAFT_SCHEMA_PROPERTIES,
            },
            required: ['transcricao', ...DRAFT_REQUIRED_FIELDS],
          },
        },
      });

      const rawText = response.text;
      let transcription = '';
      let draft;
      try {
        const parsed = parseGeminiJsonPayload(rawText);
        const normalized = normalizeVoiceParsedResponse(parsed, {
          fallbackDate: today,
          fallbackCompetencia: comp,
        });
        transcription = normalized.transcription;
        draft = normalized.draft;
      } catch (parseErr) {
        console.error('[FinFluxo /api/ai/parse-voice] Resposta bruta inválida:', rawText);
        res.status(422).json({
          error:
            parseErr instanceof Error
              ? parseErr.message
              : 'Não foi possível interpretar o áudio com a IA. Tente novamente.',
        });
        return;
      }

      if (!transcription && (!draft.valor || Number(draft.valor) === 0)) {
        res.status(422).json({
          error:
            'Não consegui entender a fala no áudio gravado. Tente falar mais perto do microfone.',
        });
        return;
      }

      res.json({
        transcription,
        draft,
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/reconcile', async (req, res) => {
    try {
      const { competencia, referenceCompetencia, pendingLancamentos, statementLines } = req.body as {
        competencia?: string;
        referenceCompetencia?: string;
        pendingLancamentos?: Array<{
          id: string;
          tipo?: string;
          dataCompra: string;
          competencia?: string;
          estabelecimento: string;
          detalhe: string;
          valor: number;
          categoria: string;
          parcelaAtual: number;
          totalParcelas: number;
        }>;
        statementLines?: Array<{
          id: string;
          tipo?: string;
          data: string;
          descricaoExtrato: string;
          valor: number;
        }>;
      };

      if (!statementLines || statementLines.length === 0) {
        res.status(400).json({ error: 'Envie pelo menos uma linha válida do extrato bancário.' });
        return;
      }

      const ai = getGeminiClient(req);

      const promptPayload = JSON.stringify({
        competencia: competencia || new Date().toISOString().slice(0, 7),
        ...(referenceCompetencia ? { mesReferenciaGastos: referenceCompetencia } : {}),
        lancamentosPendentes: pendingLancamentos || [],
        linhasExtrato: statementLines,
      });

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: promptPayload,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: [
            'Você é um auditor financeiro brasileiro especialista em conciliação bancária e de fatura de cartão.',
            'Cruze as linhas do extrato (`linhasExtrato`) com os lançamentos pendentes do mês (`lancamentosPendentes`), respeitando ENTRADAS (`receita`, como Pix recebido, salário, TED recebida, estorno) e SAÍDAS (`despesa`, compras e pagamentos).',
            'Regras de conciliação:',
            '1. Um item do extrato corresponde a um lançamento pendente quando ambos têm o mesmo `tipo` (receita com receita, despesa com despesa), valor igual OU diferença de arredondamento de até R$ 0,05 (Math.abs(valorExtrato - valorLancamento) <= 0.05, comum em parcelas) e data/competência e descrição/estabelecimento compatíveis (ex.: "PIX RECEBIDO STUDIO CRIATIVO" -> "Studio Criativo", "IFD*IFOOD" -> "iFood", "CENTAURO PARC 02/03" -> "Centauro").',
            '2. Em faturas de cartão de crédito, é totalmente normal que a data da compra na fatura seja do mês anterior ao mês de vencimento (`competencia`, ex.: compra em Dezembro na fatura de Janeiro) ou de meses anteriores em compras parceladas (ex.: parcela 2/6). Concilie normalmente pela descrição/estabelecimento, valor e parcela.',
            '3. Cada lançamento pendente e cada linha do extrato só podem ser vinculados UMA única vez (relação 1:1).',
            '4. Para toda linha do extrato que NÃO teve correspondência em `lancamentosPendentes`, inclua em `onlyInStatement` identificando corretamente `tipo` ("receita" para entradas/Pix recebido/salário/crédito em conta ou "despesa" para custos/pagamentos), mantendo `competencia` igual à competência informada e sugestões limpas de estabelecimento/origem, detalhe, categoria, subcategoria, formaPagamento e recorrente.',
            `Categorias permitidas para despesa: ${CATEGORIAS_DESPESA_VALIDAS.join(', ')}.`,
            `Categorias permitidas para receita: ${CATEGORIAS_RECEITA_VALIDAS.join(', ')}.`,
            `Formas de pagamento permitidas: ${FORMAS_VALIDAS.join(', ')}.`,
          ].join('\n'),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              matched: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    statementLineId: { type: Type.STRING },
                    lancamentoId: { type: Type.STRING },
                    tipo: { type: Type.STRING, description: 'despesa ou receita' },
                    descricaoExtrato: { type: Type.STRING },
                    dataExtrato: { type: Type.STRING },
                    valorExtrato: { type: Type.NUMBER },
                    confianca: { type: Type.STRING, description: 'alta ou media' },
                    motivo: { type: Type.STRING, description: 'Explicação curta do vínculo em português' },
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
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    statementLineId: { type: Type.STRING },
                    tipo: { type: Type.STRING, description: 'despesa ou receita' },
                    dataCompra: { type: Type.STRING, description: 'YYYY-MM-DD' },
                    competencia: { type: Type.STRING, description: 'YYYY-MM' },
                    descricaoExtrato: { type: Type.STRING },
                    estabelecimento: { type: Type.STRING },
                    detalhe: { type: Type.STRING },
                    categoria: { type: Type.STRING },
                    subcategoria: { type: Type.STRING },
                    formaPagamento: { type: Type.STRING },
                    valor: { type: Type.NUMBER },
                    recorrente: { type: Type.BOOLEAN },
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
        },
      });

      const rawText = response.text;
      let result;
      try {
        const parsed = parseGeminiJsonPayload(rawText);
        result = normalizeReconciliationPayload(parsed);
      } catch (parseErr) {
        console.error('[FinFluxo /api/ai/reconcile] Resposta bruta inválida:', rawText);
        res.status(422).json({
          error:
            parseErr instanceof Error
              ? parseErr.message
              : 'Não foi possível interpretar a conciliação da IA. Tente novamente.',
        });
        return;
      }
      res.json({ result });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const ALLOWED_STATEMENT_MIME_TYPES = new Set([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
  ]);

  const STATEMENT_EXTRACTION_SYSTEM_INSTRUCTION = [
    'Você é um especialista brasileiro em leitura e extração de dados de faturas de cartão de crédito e extratos bancários.',
    'Extraia TODAS as linhas de transações reais presentes no documento (PDF, imagem/print ou texto livre) em JSON estruturado.',
    'Para cada transação extraída, preencha:',
    '- data: data da compra/lançamento no formato YYYY-MM-DD (converta datas DD/MM ou DD/MM/AAAA usando o ano da fatura ou a competência de referência informada).',
    '- descricaoExtrato: descrição exata como aparece no extrato ou fatura (ex.: "IFOOD *RESTAURANTE", "CENTAURO PARC 02/03", "PIX RECEBIDO JOAO").',
    '- valor: valor numérico positivo em reais (ex.: 125.90, sem sinal negativo e sem "R$").',
    '- tipo: "despesa" para compras, pagamentos, saques, tarifas, IOF ou saídas; "receita" para estornos, créditos na fatura, cashback, reembolsos, Pix recebido, salários ou entradas.',
    '- parcela: se houver indicação de parcela (ex.: "2/3", "03/10", "PARC 1/6"), informe no formato "atual/total" (ex.: "2/3"); caso contrário, retorne string vazia "".',
    'IGNORE COMPLETAMENTE e NÃO inclua na lista:',
    '- Cabeçalhos, rodapés, nomes de colunas, endereços, número de cartão/conta e informações de limite.',
    '- Linhas de totais, subtotais, resumo da fatura, total a pagar, pagamento mínimo ou parcelamento da fatura.',
    '- Saldo anterior, saldo final, saldo disponível, saldo bloqueado ou rendimento automático de saldo.',
    '- Pagamento da fatura anterior (ex.: "Pagamento recebido", "Pagamento efetuado", "Pagamento de fatura", "Crédito pagamento fatura", "Pagto fatura anterior").',
    'Se não encontrar nenhuma transação válida no documento, retorne transacoes como array vazio [].',
  ].join('\n');

  app.post('/api/ai/extract-statement', async (req, res) => {
    try {
      const { fileBase64, mimeType, fileName, rawText, competencia, invoiceCompetencia } = req.body as {
        fileBase64?: string;
        mimeType?: string;
        fileName?: string;
        rawText?: string;
        competencia?: string;
        invoiceCompetencia?: string;
      };

      const hasFile = typeof fileBase64 === 'string' && fileBase64.trim().length > 0;
      const hasText = typeof rawText === 'string' && rawText.trim().length > 0;

      if (!hasFile && !hasText) {
        res.status(400).json({
          error: 'Envie um arquivo (PDF ou imagem) ou cole o texto do extrato para leitura.',
        });
        return;
      }

      if (hasFile && fileBase64!.length > 18_000_000) {
        res.status(413).json({
          error: 'O arquivo enviado é muito grande (limite aproximado de 12 MB). Tente um PDF menor ou prints por parte.',
        });
        return;
      }

      const comp =
        competencia && /^\d{4}-\d{2}$/.test(competencia)
          ? competencia
          : new Date().toISOString().slice(0, 7);
      const invComp =
        invoiceCompetencia && /^\d{4}-\d{2}$/.test(invoiceCompetencia)
          ? invoiceCompetencia
          : '';
      const invoiceNote =
        invComp && invComp !== comp
          ? ` Fatura com vencimento em ${invComp} (gastos referentes a ${comp} e parcelas de meses anteriores; preserve a data original de compra em cada linha).`
          : '';

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (hasFile) {
        const cleanMime = String(mimeType || '')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const normalizedMime = cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime;
        if (!ALLOWED_STATEMENT_MIME_TYPES.has(normalizedMime)) {
          res.status(400).json({
            error: 'Formato de arquivo não suportado pela leitura com IA. Use PDF, PNG, JPG ou WEBP.',
          });
          return;
        }
        parts.push({
          inlineData: {
            mimeType: normalizedMime,
            data: fileBase64!.trim(),
          },
        });
        parts.push({
          text: `Competência de referência dos gastos: ${comp}.${invoiceNote} Arquivo: ${String(fileName || 'extrato').slice(0, 120)}. Extraia todas as transações reais deste extrato/fatura ignorando cabeçalhos, totais, saldo anterior e pagamento da fatura anterior.`,
        });
      } else {
        parts.push({
          text: `Competência de referência dos gastos: ${comp}.${invoiceNote}\nTexto copiado do extrato ou fatura:\n"""\n${rawText!.trim().slice(0, 40000)}\n"""\nExtraia todas as transações reais deste texto ignorando cabeçalhos, totais, saldo anterior e pagamento da fatura anterior.`,
        });
      }

      const ai = getGeminiClient(req);
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: STATEMENT_EXTRACTION_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transacoes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    data: {
                      type: Type.STRING,
                      description: 'Data no formato YYYY-MM-DD',
                    },
                    descricaoExtrato: {
                      type: Type.STRING,
                      description: 'Descrição original da transação no extrato/fatura',
                    },
                    valor: {
                      type: Type.NUMBER,
                      description: 'Valor absoluto positivo em reais',
                    },
                    tipo: {
                      type: Type.STRING,
                      description: 'despesa ou receita (estorno/entrada)',
                    },
                    parcela: {
                      type: Type.STRING,
                      description: 'Parcela no formato atual/total (ex.: 2/3) ou vazio',
                    },
                  },
                  required: ['data', 'descricaoExtrato', 'valor', 'tipo', 'parcela'],
                },
              },
            },
            required: ['transacoes'],
          },
        },
      });

      const responseText = response.text;
      let statementLines;
      try {
        const parsed = parseGeminiJsonPayload(responseText);
        statementLines = normalizeExtractedStatementLines(parsed, {
          fallbackCompetencia: comp,
        });
      } catch (parseErr) {
        console.error('[FinFluxo /api/ai/extract-statement] Resposta bruta inválida:', responseText);
        res.status(422).json({
          error:
            parseErr instanceof Error
              ? parseErr.message
              : 'Não foi possível ler as transações deste documento com a IA. Tente novamente.',
        });
        return;
      }

      if (statementLines.length === 0) {
        res.status(422).json({
          error:
            'Nenhuma transação foi encontrada neste documento. Verifique se a imagem/PDF está legível ou tente colar as linhas diretamente.',
        });
        return;
      }

      res.json({ statementLines });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: { server: httpServer },
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`FinFluxo server running on http://0.0.0.0:${PORT}`);
  });
}

createApp();
