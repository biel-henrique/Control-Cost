import {
  CATEGORIAS_LIST,
  CATEGORIAS_RECEITA_LIST,
  FORMAS_PAGAMENTO,
  type BankStatementLine,
  type FormaPagamento,
  type ParsedExpenseDraft,
  type ReconciliationResult,
  type TipoLancamento,
} from '../types/finance';
import { extractInstallmentTag, parseBrazilianCurrency, roundCents } from './finance';

const WRAPPER_KEYS = [
  'draft',
  'lancamento',
  'lançamento',
  'transacao',
  'transação',
  'gasto',
  'despesa',
  'receita',
  'item',
  'data',
  'result',
  'lancamentos',
  'lançamentos',
  'transacoes',
  'transações',
  'items',
] as const;

const INVALID_AI_RESPONSE_MESSAGE =
  'Não foi possível interpretar a resposta da IA. Tente novamente ou reformule o lançamento.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Removes surrounding Markdown code fences (e.g. ```json ... ```) from model text output.
 */
export function stripMarkdownCodeFences(rawText: string): string {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) return '';

  // Match a fenced block anywhere if the response contains ``` ... ```
  const fencedMatch = /```(?:json|JSON)?\s*([\s\S]*?)```/.exec(trimmed);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }

  return trimmed
    .replace(/^```(?:json|JSON)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

/**
 * Safely parses raw Gemini text output into a JSON value.
 * Strips markdown fences and falls back to extracting a JSON object/array if surrounded by prose.
 */
export function parseGeminiJsonPayload(rawText: unknown): unknown {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    console.error('[FinFluxo AI] Resposta vazia do Gemini:', rawText);
    throw new Error(INVALID_AI_RESPONSE_MESSAGE);
  }

  const cleaned = stripMarkdownCodeFences(rawText);
  if (!cleaned) {
    console.error('[FinFluxo AI] Resposta vazia após limpeza de Markdown:', rawText);
    throw new Error(INVALID_AI_RESPONSE_MESSAGE);
  }

  // Reject obvious HTML documents (e.g., SPA fallback page returned on misconfigured /api route)
  if (/^\s*<(?:!doctype|html)\b/i.test(cleaned)) {
    console.error('[FinFluxo AI] Resposta HTML inesperada em vez de JSON:', rawText.slice(0, 300));
    throw new Error(INVALID_AI_RESPONSE_MESSAGE);
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    // Try extracting the outermost JSON object or array if there was stray text around it
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');

    const candidates: string[] = [];
    if (firstArr !== -1 && lastArr > firstArr && (firstObj === -1 || firstArr < firstObj)) {
      candidates.push(cleaned.slice(firstArr, lastArr + 1));
    }
    if (firstObj !== -1 && lastObj > firstObj) {
      candidates.push(cleaned.slice(firstObj, lastObj + 1));
    }
    if (firstArr !== -1 && lastArr > firstArr) {
      candidates.push(cleaned.slice(firstArr, lastArr + 1));
    }

    for (const candidate of candidates) {
      try {
        return JSON.parse(candidate);
      } catch {
        // try next candidate
      }
    }

    console.error('[FinFluxo AI] Falha ao fazer JSON.parse da resposta bruta do Gemini:', rawText);
    throw new Error(INVALID_AI_RESPONSE_MESSAGE);
  }
}

/**
 * Unwraps arrays (e.g. [ { ... } ]) and wrapper objects (e.g. { lancamento: { ... } }, { transacao: { ... } })
 * to obtain the inner transaction record(s).
 */
export function unwrapGeminiDraftRecords(payload: unknown, depth = 0): Record<string, unknown>[] {
  if (payload == null || depth > 4) return [];

  if (Array.isArray(payload)) {
    const out: Record<string, unknown>[] = [];
    for (const item of payload) {
      if (isRecord(item)) {
        const unwrapped = unwrapGeminiDraftRecords(item, depth + 1);
        out.push(...unwrapped);
      }
    }
    return out;
  }

  if (!isRecord(payload)) return [];

  // Check if this object directly has transaction-like fields
  const hasDirectFields =
    'tipo' in payload ||
    'valor' in payload ||
    'valorTotal' in payload ||
    'estabelecimento' in payload ||
    'descricao' in payload ||
    'detalhe' in payload ||
    'categoria' in payload ||
    'formaPagamento' in payload ||
    'dataCompra' in payload ||
    'data' in payload;

  if (hasDirectFields) {
    return [payload];
  }

  for (const key of WRAPPER_KEYS) {
    if (key in payload && payload[key] != null) {
      const inner = unwrapGeminiDraftRecords(payload[key], depth + 1);
      if (inner.length > 0) return inner;
    }
  }

  return [];
}

function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function normalizeTipo(raw: unknown): TipoLancamento {
  const token = normalizeToken(String(raw ?? ''));
  if (
    token === 'receita' ||
    token === 'entrada' ||
    token === 'recebimento' ||
    token === 'estorno' ||
    token === 'estorno/receita' ||
    token === 'credito' ||
    token === 'credit' ||
    token === 'reembolso' ||
    token === 'income' ||
    token === 'credito em conta'
  ) {
    return 'receita';
  }
  return 'despesa';
}

function normalizeFormaPagamento(raw: unknown, tipo: TipoLancamento): FormaPagamento {
  const str = String(raw ?? '').trim();
  if ((FORMAS_PAGAMENTO as readonly string[]).includes(str)) {
    return str as FormaPagamento;
  }
  const token = normalizeToken(str);
  if (token.includes('credit')) return 'Crédito';
  if (token.includes('debit')) return 'Débito';
  if (token.includes('pix')) return 'Pix';
  if (token.includes('dinheir') || token.includes('especie') || token.includes('cash')) {
    return 'Dinheiro';
  }
  if (token.includes('bolet')) return 'Boleto';
  if (token.includes('transf') || token.includes('ted') || token.includes('doc')) {
    return 'Transferência';
  }
  return tipo === 'receita' ? 'Pix' : 'Crédito';
}

function normalizeCategoria(raw: unknown, tipo: TipoLancamento): string {
  const validList: readonly string[] =
    tipo === 'receita' ? CATEGORIAS_RECEITA_LIST : CATEGORIAS_LIST;
  const fallback = tipo === 'receita' ? 'Outras Entradas' : 'Outros';

  const str = String(raw ?? '').trim();
  if (!str) return fallback;
  if (validList.includes(str)) return str;

  const norm = normalizeToken(str);
  const matched = validList.find((c) => normalizeToken(c) === norm);
  return matched || fallback;
}

function normalizeNumericValor(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.abs(raw) : 0;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = parseBrazilianCurrency(raw);
    return Number.isFinite(parsed) ? Math.abs(parsed) : 0;
  }
  return 0;
}

function normalizeIsoDate(raw: unknown, fallbackDate: string): string {
  const str = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const brMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(fallbackDate)
    ? fallbackDate
    : new Date().toISOString().slice(0, 10);
}

/**
 * Defensively normalizes an unknown JSON payload (object, array, or wrapped object)
 * into a safe ParsedExpenseDraft with guaranteed defaults.
 */
export function normalizeParsedDraft(
  payload: unknown,
  options: { fallbackDate: string; fallbackCompetencia: string }
): ParsedExpenseDraft {
  const records = unwrapGeminiDraftRecords(payload);
  if (records.length === 0) {
    console.error('[FinFluxo AI] Nenhum objeto de lançamento válido encontrado na resposta:', payload);
    throw new Error(INVALID_AI_RESPONSE_MESSAGE);
  }

  const rec = records[0];
  const tipo = normalizeTipo(rec.tipo);
  const dataCompra = normalizeIsoDate(rec.dataCompra ?? rec.data, options.fallbackDate);

  const rawComp = String(rec.competencia ?? '').trim();
  const competencia = /^\d{4}-\d{2}$/.test(rawComp)
    ? rawComp
    : /^\d{4}-\d{2}$/.test(options.fallbackCompetencia)
    ? options.fallbackCompetencia
    : dataCompra.slice(0, 7);

  const rawEstab = String(rec.estabelecimento ?? rec.local ?? '').trim();
  const rawDesc = String(rec.detalhe ?? rec.descricao ?? rec.description ?? '').trim();
  const estabelecimento = rawEstab || rawDesc || (tipo === 'receita' ? 'Recebimento' : 'Lançamento');
  const detalhe = rawDesc || rawEstab;

  const categoria = normalizeCategoria(rec.categoria, tipo);
  const subcategoria = String(rec.subcategoria ?? '').trim() || 'Diversos';
  const formaPagamento = normalizeFormaPagamento(rec.formaPagamento ?? rec.pagamento, tipo);

  const rawCard = String(rec.cartaoNome ?? rec.cartao ?? '').trim();
  const cartaoNome = rawCard || undefined;

  const rawAccount = String(
    rec.accountNome ?? rec.contaNome ?? rec.contaBancaria ?? rec.conta ?? rec.banco ?? ''
  ).trim();
  const accountNome = rawAccount || undefined;

  const rawTotalParcelas = Number(rec.totalParcelas ?? rec.parcelas ?? 1);
  const totalParcelas =
    Number.isFinite(rawTotalParcelas) && rawTotalParcelas >= 1
      ? Math.min(48, Math.floor(rawTotalParcelas))
      : 1;

  const rawParcelaAtual = Number(rec.parcelaAtual ?? 1);
  const parcelaAtual =
    Number.isFinite(rawParcelaAtual) && rawParcelaAtual >= 1
      ? Math.min(totalParcelas, Math.floor(rawParcelaAtual))
      : 1;

  const valor = normalizeNumericValor(rec.valor ?? rec.valorTotal ?? rec.amount ?? rec.value);
  const valorEhTotal = typeof rec.valorEhTotal === 'boolean' ? rec.valorEhTotal : true;
  const recorrente = Boolean(rec.recorrente);

  return {
    tipo,
    dataCompra,
    competencia,
    estabelecimento,
    detalhe,
    categoria,
    subcategoria,
    formaPagamento,
    cartaoNome,
    accountNome,
    parcelaAtual,
    totalParcelas,
    valor,
    valorEhTotal,
    recorrente,
    conciliado: 'pendente',
  };
}

/**
 * Defensively normalizes a voice Gemini response containing transcription + draft fields.
 */
export function normalizeVoiceParsedResponse(
  payload: unknown,
  options: { fallbackDate: string; fallbackCompetencia: string }
): { transcription: string; draft: ParsedExpenseDraft } {
  let root: unknown = payload;
  if (Array.isArray(root) && root.length > 0) {
    root = root[0];
  }

  let transcription = '';
  if (isRecord(root)) {
    transcription = String(root.transcricao ?? root.transcription ?? '').trim();
  }

  const draft = normalizeParsedDraft(root, options);
  return { transcription, draft };
}

/**
 * Defensively normalizes a bank statement reconciliation response.
 */
export function normalizeReconciliationPayload(payload: unknown): ReconciliationResult {
  let root: unknown = payload;
  if (Array.isArray(root) && root.length > 0) {
    root = root[0];
  }
  if (isRecord(root) && isRecord(root.result)) {
    root = root.result;
  }

  if (!isRecord(root)) {
    console.error('[FinFluxo AI] Resposta inválida na conciliação:', payload);
    throw new Error('A IA retornou um formato inválido na conciliação. Tente novamente.');
  }

  const rawMatched = Array.isArray(root.matched) ? root.matched : [];
  const rawOnly = Array.isArray(root.onlyInStatement) ? root.onlyInStatement : [];

  const matched = rawMatched
    .filter(isRecord)
    .map((m) => ({
      statementLineId: String(m.statementLineId ?? ''),
      lancamentoId: String(m.lancamentoId ?? ''),
      tipo: normalizeTipo(m.tipo),
      descricaoExtrato: String(m.descricaoExtrato ?? ''),
      dataExtrato: String(m.dataExtrato ?? ''),
      valorExtrato: normalizeNumericValor(m.valorExtrato),
      confianca: (m.confianca === 'media' ? 'media' : 'alta') as 'alta' | 'media',
      motivo: String(m.motivo ?? ''),
    }))
    .filter((m) => Boolean(m.statementLineId && m.lancamentoId));

  const today = new Date().toISOString().slice(0, 10);
  const onlyInStatement = rawOnly
    .filter(isRecord)
    .map((o) => {
      const tipo = normalizeTipo(o.tipo);
      const dataCompra = normalizeIsoDate(o.dataCompra ?? o.data, today);
      const rawComp = String(o.competencia ?? '').trim();
      const competencia = /^\d{4}-\d{2}$/.test(rawComp) ? rawComp : dataCompra.slice(0, 7);
      return {
        statementLineId: String(o.statementLineId ?? ''),
        tipo,
        dataCompra,
        competencia,
        descricaoExtrato: String(o.descricaoExtrato ?? ''),
        estabelecimento: String(o.estabelecimento ?? o.descricaoExtrato ?? 'Lançamento').trim(),
        detalhe: String(o.detalhe ?? o.descricaoExtrato ?? '').trim(),
        categoria: normalizeCategoria(o.categoria, tipo),
        subcategoria: String(o.subcategoria ?? '').trim() || 'Diversos',
        formaPagamento: normalizeFormaPagamento(o.formaPagamento, tipo),
        valor: normalizeNumericValor(o.valor),
        recorrente: Boolean(o.recorrente),
      };
    })
    .filter((o) => Boolean(o.statementLineId));

  return { matched, onlyInStatement };
}

function normalizeStatementDate(raw: unknown, fallbackDate: string, fallbackYear: number): string {
  const str = String(raw ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  const brFull = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(str);
  if (brFull) {
    const year = brFull[3].length === 2 ? `20${brFull[3]}` : brFull[3];
    return `${year}-${brFull[2].padStart(2, '0')}-${brFull[1].padStart(2, '0')}`;
  }

  const brShort = /^(\d{1,2})[/-](\d{1,2})$/.exec(str);
  if (brShort) {
    return `${fallbackYear}-${brShort[2].padStart(2, '0')}-${brShort[1].padStart(2, '0')}`;
  }

  return normalizeIsoDate(str, fallbackDate);
}

/**
 * Defensively normalizes Gemini multimodal/free-text statement extraction payloads
 * into clean BankStatementLine[] ready for preview and reconciliation.
 */
export function normalizeExtractedStatementLines(
  payload: unknown,
  options: { fallbackCompetencia: string }
): BankStatementLine[] {
  const compMatch = /^(\d{4})-(\d{2})$/.exec(options.fallbackCompetencia || '');
  const fallbackYear = compMatch ? Number(compMatch[1]) : new Date().getFullYear();
  const fallbackDate = compMatch
    ? `${compMatch[1]}-${compMatch[2]}-01`
    : new Date().toISOString().slice(0, 10);

  let rawList: unknown[] = [];
  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (isRecord(payload)) {
    const candidateKeys = [
      'transacoes',
      'transações',
      'linhas',
      'lancamentos',
      'lançamentos',
      'items',
      'statementLines',
      'data',
      'result',
    ];
    for (const key of candidateKeys) {
      const val = payload[key];
      if (Array.isArray(val)) {
        rawList = val;
        break;
      }
      if (isRecord(val)) {
        for (const innerKey of candidateKeys) {
          if (Array.isArray(val[innerKey])) {
            rawList = val[innerKey] as unknown[];
            break;
          }
        }
        if (rawList.length > 0) break;
      }
    }
  }

  if (!Array.isArray(rawList)) {
    return [];
  }

  const lines: BankStatementLine[] = [];
  for (const item of rawList) {
    if (!isRecord(item)) continue;

    const descricao = String(
      item.descricaoExtrato ?? item.descricao ?? item.description ?? item.estabelecimento ?? ''
    ).trim();
    const valor = roundCents(normalizeNumericValor(item.valor ?? item.amount ?? item.value));
    if (!descricao || !Number.isFinite(valor) || valor <= 0) {
      continue;
    }

    const data = normalizeStatementDate(item.data ?? item.dataCompra ?? item.date, fallbackDate, fallbackYear);
    const tipo = normalizeTipo(item.tipo);
    const rawParcela = String(item.parcela ?? item.parcelas ?? '').trim();
    const cleanParcela =
      rawParcela && /^\d{1,2}\s*\/\s*\d{1,2}$/.test(rawParcela)
        ? rawParcela.replace(/\s+/g, '')
        : extractInstallmentTag(rawParcela) || extractInstallmentTag(descricao);

    const sign = tipo === 'receita' ? '+' : '-';
    const formattedVal = valor.toFixed(2).replace('.', ',');

    lines.push({
      id: `stmt_ai_${lines.length + 1}`,
      tipo,
      data,
      descricaoExtrato: descricao,
      valor,
      ...(cleanParcela ? { parcela: cleanParcela } : {}),
      rawLine: `${data};${descricao};${sign}${formattedVal}`,
    });
  }

  return lines;
}

