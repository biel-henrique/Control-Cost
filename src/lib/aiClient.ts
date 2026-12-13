import type {
  BankStatementLine,
  Lancamento,
  ParsedExpenseDraft,
  ReconciliationResult,
} from '../types/finance';

export async function parseExpenseWithAI(params: {
  text: string;
  referenceDate: string;
  defaultCompetencia: string;
  cardNames?: string[];
  apiKey?: string;
}): Promise<ParsedExpenseDraft> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey && params.apiKey.trim()) {
    headers['X-Gemini-Api-Key'] = params.apiKey.trim();
  }

  const res = await fetch('/api/ai/parse-expense', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text: params.text,
      referenceDate: params.referenceDate,
      defaultCompetencia: params.defaultCompetencia,
      cardNames: params.cardNames || [],
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível analisar o lançamento com a IA.');
  }
  return data.draft as ParsedExpenseDraft;
}

export async function parseVoiceExpenseWithAI(params: {
  audioBase64: string;
  mimeType: string;
  referenceDate: string;
  defaultCompetencia: string;
  cardNames?: string[];
  apiKey?: string;
}): Promise<{ transcription: string; draft: ParsedExpenseDraft }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey && params.apiKey.trim()) {
    headers['X-Gemini-Api-Key'] = params.apiKey.trim();
  }

  const res = await fetch('/api/ai/parse-voice', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      audioBase64: params.audioBase64,
      mimeType: params.mimeType,
      referenceDate: params.referenceDate,
      defaultCompetencia: params.defaultCompetencia,
      cardNames: params.cardNames || [],
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível transcrever e analisar o áudio com a IA.');
  }
  return {
    transcription: String(data.transcription || '').trim(),
    draft: data.draft as ParsedExpenseDraft,
  };
}

export async function reconcileStatementWithAI(params: {
  competencia: string;
  pendingLancamentos: Lancamento[];
  statementLines: BankStatementLine[];
  apiKey?: string;
}): Promise<ReconciliationResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey && params.apiKey.trim()) {
    headers['X-Gemini-Api-Key'] = params.apiKey.trim();
  }

  const res = await fetch('/api/ai/reconcile', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      competencia: params.competencia,
      pendingLancamentos: params.pendingLancamentos.map((l) => ({
        id: l.id,
        tipo: l.tipo || 'despesa',
        dataCompra: l.dataCompra,
        estabelecimento: l.estabelecimento,
        detalhe: l.detalhe,
        valor: l.valor,
        categoria: l.categoria,
        parcelaAtual: l.parcelaAtual,
        totalParcelas: l.totalParcelas,
      })),
      statementLines: params.statementLines.map((s) => ({
        id: s.id,
        tipo: s.tipo || 'despesa',
        data: s.data,
        descricaoExtrato: s.descricaoExtrato,
        valor: s.valor,
      })),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível conciliar o extrato com a IA.');
  }
  return data.result as ReconciliationResult;
}

export async function checkServerAIHealth(): Promise<{ ok: boolean; serverKeyConfigured: boolean }> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return { ok: false, serverKeyConfigured: false };
    return (await res.json()) as { ok: boolean; serverKeyConfigured: boolean };
  } catch {
    return { ok: false, serverKeyConfigured: false };
  }
}
