import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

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
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      serverKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.post('/api/ai/parse-expense', async (req, res) => {
    try {
      const { text, referenceDate, defaultCompetencia } = req.body as {
        text?: string;
        referenceDate?: string;
        defaultCompetencia?: string;
      };

      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Digite uma descrição do gasto para analisar.' });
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

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Data de referência (hoje): ${today}. Competência padrão: ${comp}.\nMensagem do usuário: "${text.trim()}"`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: [
            'Você é um assistente brasileiro especialista em controle financeiro pessoal.',
            'Extraia um único lançamento estruturado em JSON a partir do texto em linguagem natural em Português do Brasil.',
            'Identifique primeiro se é uma DESPESA/CUSTO (`tipo: "despesa"`) ou um RECEBIMENTO/ENTRADA (`tipo: "receita"`, ex.: salário, Pix recebido, reembolso, freelance, dividendos, venda, comissão, depósito).',
            `Categorias permitidas para despesa: ${CATEGORIAS_DESPESA_VALIDAS.join(', ')}.`,
            `Categorias permitidas para receita: ${CATEGORIAS_RECEITA_VALIDAS.join(', ')}.`,
            `Formas de pagamento permitidas: ${FORMAS_VALIDAS.join(', ')}.`,
            'Regras:',
            '- Para recebimentos como "recebi 650 no pix de freelance", "salário 6800 caiu hoje", "reembolso 120 pix do João", defina tipo = "receita", escolha a categoria de receita adequada ("Salário", "Pix Recebido", "Freelance & Serviços", "Investimentos", "Outras Entradas") e preencha estabelecimento com a origem/pagador (ex.: "Empresa", "João", "Cliente Freelance").',
            '- Para salário mensal, marque recorrente = true e formaPagamento = "Transferência" (ou a forma informada).',
            '- Se o usuário não mencionar data, use a data de referência (hoje). Se mencionar "ontem", subtraia 1 dia.',
            '- Se o usuário mencionar parcelamento (ex.: "em 3x", "3 parcelas", "parcela 2/6"), preencha totalParcelas e parcelaAtual (padrão 1).',
            '- Para compras/recebimentos parcelados como "300 tênis na Centauro em 3x", defina valor = 300 e valorEhTotal = true. Se disser "3x de 100", defina valor = 100 e valorEhTotal = false.',
            '- Identifique serviços de streaming (Netflix, Amazon Prime, Spotify, Disney+, Max, Globoplay, YouTube Premium) na categoria "Streaming" com subcategoria adequada ("Vídeo", "Música", "Jogos", "Nuvem & Apps") e recorrente = true.',
            '- Sempre retorne conciliado = "pendente".',
          ].join('\n'),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              tipo: { type: Type.STRING, description: 'despesa ou receita' },
              dataCompra: { type: Type.STRING, description: 'Data no formato YYYY-MM-DD' },
              competencia: { type: Type.STRING, description: 'Mês de competência YYYY-MM' },
              estabelecimento: { type: Type.STRING, description: 'Nome do estabelecimento/serviço (despesa) ou origem/pagador (receita)' },
              detalhe: { type: Type.STRING, description: 'Descrição curta do lançamento' },
              categoria: { type: Type.STRING, description: 'Uma das categorias permitidas conforme o tipo' },
              subcategoria: { type: Type.STRING, description: 'Subcategoria específica' },
              formaPagamento: { type: Type.STRING, description: 'Crédito, Débito, Pix, Dinheiro, Boleto ou Transferência' },
              parcelaAtual: { type: Type.INTEGER, description: 'Número da parcela inicial (padrão 1)' },
              totalParcelas: { type: Type.INTEGER, description: 'Total de parcelas (padrão 1)' },
              valor: { type: Type.NUMBER, description: 'Valor numérico em reais (positivo)' },
              valorEhTotal: { type: Type.BOOLEAN, description: 'True se o valor informado representa o total parcelado; false se já for o valor de cada parcela' },
              recorrente: { type: Type.BOOLEAN, description: 'True para assinaturas, salário ou contas fixas mensais' },
              conciliado: { type: Type.STRING, description: 'Sempre pendente' },
            },
            required: [
              'tipo',
              'dataCompra',
              'competencia',
              'estabelecimento',
              'detalhe',
              'categoria',
              'subcategoria',
              'formaPagamento',
              'parcelaAtual',
              'totalParcelas',
              'valor',
              'valorEhTotal',
              'recorrente',
              'conciliado',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const tipo = parsed.tipo === 'receita' ? 'receita' : 'despesa';
      const validCats = tipo === 'receita' ? CATEGORIAS_RECEITA_VALIDAS : CATEGORIAS_DESPESA_VALIDAS;
      const fallbackCat = tipo === 'receita' ? 'Outras Entradas' : 'Outros';

      res.json({
        draft: {
          ...parsed,
          tipo,
          categoria: validCats.includes(parsed.categoria) ? parsed.categoria : fallbackCat,
          formaPagamento: FORMAS_VALIDAS.includes(parsed.formaPagamento)
            ? parsed.formaPagamento
            : tipo === 'receita'
            ? 'Pix'
            : 'Crédito',
          parcelaAtual: Math.max(1, Number(parsed.parcelaAtual) || 1),
          totalParcelas: Math.max(1, Number(parsed.totalParcelas) || 1),
          valor: Math.abs(Number(parsed.valor) || 0),
          conciliado: 'pendente',
        },
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/ai/reconcile', async (req, res) => {
    try {
      const { competencia, pendingLancamentos, statementLines } = req.body as {
        competencia?: string;
        pendingLancamentos?: Array<{
          id: string;
          tipo?: string;
          dataCompra: string;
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
            '1. Um item do extrato corresponde a um lançamento pendente quando ambos têm o mesmo `tipo` (receita com receita, despesa com despesa), valor igual (ou diferença <= R$ 0,05) e data próxima (até 4 dias) ou descrição compatível (ex.: "PIX RECEBIDO STUDIO CRIATIVO" -> "Studio Criativo", "IFD*IFOOD" -> "iFood").',
            '2. Cada lançamento pendente e cada linha do extrato só podem ser vinculados UMA única vez (relação 1:1).',
            '3. Para toda linha do extrato que NÃO teve correspondência em `lancamentosPendentes`, inclua em `onlyInStatement` identificando corretamente `tipo` ("receita" para entradas/Pix recebido/salário/crédito em conta ou "despesa" para custos/pagamentos), com sugestões limpas de estabelecimento/origem, detalhe, categoria, subcategoria, formaPagamento e recorrente.',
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

      const result = JSON.parse((response.text ?? '{"matched":[],"onlyInStatement":[]}').trim());
      res.json({ result });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinFluxo server running on http://0.0.0.0:${PORT}`);
  });
}

createApp();
