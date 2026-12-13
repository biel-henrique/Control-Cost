import {
  BankStatementLine,
  ConciliacaoStatus,
  FormaPagamento,
  getCategoryColor,
  Lancamento,
  ParsedExpenseDraft,
  TipoLancamento,
} from '../types/finance';

const MESES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const MESES_CURTOS_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

const INCOME_KEYWORDS_REGEX =
  /\b(salario|salário|holerite|pix\s*receb|recebimento|recebido|ted\s*receb|doc\s*receb|deposito|depósito|credito\s*em\s*conta|crédito\s*em\s*conta|credito\s*salario|crédito\s*salário|rendimento|dividendo|provento|estorno|reembolso|cashback|entrada|receita)\b/i;

const EXPENSE_TYPE_COL_REGEX = /^(saida|saída|debito|débito|despesa|custo|d|out)$/i;
const INCOME_TYPE_COL_REGEX = /^(entrada|credito|crédito|receita|recebimento|c|in)$/i;

export function formatBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(safe);
}

export function formatSignedBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  if (safe > 0) return `+${formatBRL(safe)}`;
  return formatBRL(safe);
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function getCurrentCompetencia(referenceDate = new Date()): string {
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getTodayISO(referenceDate = new Date()): string {
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const d = String(referenceDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addMonthsToCompetencia(competencia: string, offset: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return competencia;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const totalMonths = year * 12 + monthIdx + offset;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = ((totalMonths % 12) + 12) % 12;
  return `${newYear}-${String(newMonth + 1).padStart(2, '0')}`;
}

export function formatCompetenciaLabel(competencia: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return competencia;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const monthName = MESES_PT[monthIdx] ?? match[2];
  return `${monthName} ${year}`;
}

export function formatCompetenciaShort(competencia: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return competencia;
  const yearShort = match[1].slice(2);
  const monthIdx = Number(match[2]) - 1;
  const monthName = MESES_CURTOS_PT[monthIdx] ?? match[2];
  return `${monthName}/${yearShort}`;
}

export function parseBrazilianCurrency(raw: string): number {
  if (!raw) return NaN;
  const cleaned = raw
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/[^\d,.\-+]/g, '');

  if (!cleaned) return NaN;

  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    return Number(normalized);
  }

  const dotCount = (cleaned.match(/\./g) || []).length;
  if (dotCount > 1) {
    return Number(cleaned.replace(/\./g, ''));
  }
  return Number(cleaned);
}

export function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function expandInstallments(
  draft: ParsedExpenseDraft,
  options?: { treatValorAsTotal?: boolean; grupoId?: string; nowIso?: string }
): Omit<Lancamento, 'id'>[] {
  const tipo: TipoLancamento = draft.tipo === 'receita' ? 'receita' : 'despesa';
  const totalParcelas = Math.max(1, Math.min(48, Math.round(draft.totalParcelas || 1)));
  const startParcela = Math.max(1, Math.min(totalParcelas, Math.round(draft.parcelaAtual || 1)));
  const remainingCount = totalParcelas - startParcela + 1;

  const baseCompetencia =
    /^\d{4}-\d{2}$/.test(draft.competencia)
      ? draft.competencia
      : draft.dataCompra.slice(0, 7);

  const treatAsTotal =
    options?.treatValorAsTotal !== undefined
      ? options.treatValorAsTotal
      : draft.valorEhTotal !== undefined
      ? draft.valorEhTotal
      : totalParcelas > 1;

  const rawValor = Math.abs(Number(draft.valor) || 0);
  const perParcelBase = treatAsTotal
    ? Math.floor((rawValor * 100) / remainingCount) / 100
    : roundCents(rawValor);

  const totalAssignedBase = roundCents(perParcelBase * remainingCount);
  const residue = treatAsTotal ? roundCents(rawValor - totalAssignedBase) : 0;

  const grupoId =
    totalParcelas > 1
      ? options?.grupoId || `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      : undefined;

  const createdAt = options?.nowIso || new Date().toISOString();
  const entries: Omit<Lancamento, 'id'>[] = [];

  for (let i = 0; i < remainingCount; i++) {
    const parcelaNum = startParcela + i;
    const parcelaValor = i === 0 ? roundCents(perParcelBase + residue) : perParcelBase;
    const comp = addMonthsToCompetencia(baseCompetencia, i);

    entries.push({
      tipo,
      dataCompra: draft.dataCompra,
      competencia: comp,
      estabelecimento: draft.estabelecimento.trim(),
      detalhe: draft.detalhe.trim(),
      categoria: draft.categoria.trim() || (tipo === 'receita' ? 'Outras Entradas' : 'Outros'),
      subcategoria: draft.subcategoria.trim() || 'Diversos',
      formaPagamento: draft.formaPagamento || (tipo === 'receita' ? 'Pix' : 'Crédito'),
      parcelaAtual: parcelaNum,
      totalParcelas,
      valor: parcelaValor,
      recorrente: Boolean(draft.recorrente),
      conciliado: draft.conciliado || 'pendente',
      ...(grupoId ? { grupoParcelamentoId: grupoId } : {}),
      criadoEm: createdAt,
    });
  }

  return entries;
}

export function validateExpenseDraft(draft: Partial<ParsedExpenseDraft>): string[] {
  const errors: string[] = [];
  if (!draft.estabelecimento || !draft.estabelecimento.trim()) {
    errors.push(
      draft.tipo === 'receita'
        ? 'Informe a origem ou pagador do recebimento.'
        : 'Informe o estabelecimento ou serviço.'
    );
  }
  if (!draft.valor || !Number.isFinite(Number(draft.valor)) || Number(draft.valor) <= 0) {
    errors.push('Informe um valor maior que R$ 0,00.');
  }
  if (!draft.dataCompra || !/^\d{4}-\d{2}-\d{2}$/.test(draft.dataCompra)) {
    errors.push('Informe uma data válida.');
  }
  if (!draft.competencia || !/^\d{4}-\d{2}$/.test(draft.competencia)) {
    errors.push('Informe uma competência válida (AAAA-MM).');
  }
  if (!draft.categoria || !draft.categoria.trim()) {
    errors.push('Selecione uma categoria.');
  }
  const tp = Number(draft.totalParcelas ?? 1);
  const pa = Number(draft.parcelaAtual ?? 1);
  if (!Number.isInteger(tp) || tp < 1 || tp > 48) {
    errors.push('Total de parcelas deve estar entre 1 e 48.');
  }
  if (!Number.isInteger(pa) || pa < 1 || pa > tp) {
    errors.push('Parcela atual não pode ser maior que o total de parcelas.');
  }
  return errors;
}

function splitCsvRow(line: string, delimiter: string): string[] {
  const cols: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

function normalizeDateString(raw: string, fallbackYear: number): string | null {
  const trimmed = raw.trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (m) {
    return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2})$/.exec(trimmed);
  if (m) {
    return `20${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = /^(\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (m) {
    return `${fallbackYear}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

function inferStatementLineTipo(params: {
  rawAmountToken: string;
  parsedSignedAmount: number;
  description: string;
  explicitTypeCol?: TipoLancamento | null;
}): TipoLancamento {
  if (params.explicitTypeCol) return params.explicitTypeCol;
  if (params.parsedSignedAmount < 0 || params.rawAmountToken.trim().startsWith('-')) {
    return 'despesa';
  }
  if (params.rawAmountToken.trim().startsWith('+')) {
    return 'receita';
  }
  if (INCOME_KEYWORDS_REGEX.test(params.description)) {
    return 'receita';
  }
  return 'despesa';
}

export function parseBankStatementText(
  rawText: string,
  fallbackYear = new Date().getFullYear()
): BankStatementLine[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: BankStatementLine[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];

    if (
      idx === 0 &&
      /^(data|date|dt)[;,\t]/i.test(line) &&
      /(valor|amount|descri|title|hist)/i.test(line)
    ) {
      continue;
    }

    const delimiter = line.includes(';') ? ';' : line.includes('\t') ? '\t' : line.includes(',') ? ',' : null;
    if (delimiter) {
      const cols = splitCsvRow(line, delimiter);
      if (cols.length >= 3) {
        let foundDate: string | null = null;
        let foundSignedAmount: number | null = null;
        let foundAmountRaw = '';
        let explicitType: TipoLancamento | null = null;
        const descParts: string[] = [];

        for (const col of cols) {
          if (!foundDate) {
            const maybeDate = normalizeDateString(col, fallbackYear);
            if (maybeDate) {
              foundDate = maybeDate;
              continue;
            }
          }
          if (!explicitType && INCOME_TYPE_COL_REGEX.test(col)) {
            explicitType = 'receita';
            continue;
          }
          if (!explicitType && EXPENSE_TYPE_COL_REGEX.test(col)) {
            explicitType = 'despesa';
            continue;
          }
          if (/^[+-]?\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*(?:,\d{2})?$|^[+-]?\s*(?:R\$\s*)?\d+(?:[.,]\d{1,2})?$/.test(col)) {
            const parsed = parseBrazilianCurrency(col);
            if (Number.isFinite(parsed) && parsed !== 0) {
              foundSignedAmount = roundCents(parsed);
              foundAmountRaw = col;
              continue;
            }
          }
          if (col) descParts.push(col);
        }

        if (foundDate && foundSignedAmount !== null && descParts.length > 0) {
          const descricao = descParts.join(' - ').trim();
          const tipo = inferStatementLineTipo({
            rawAmountToken: foundAmountRaw,
            parsedSignedAmount: foundSignedAmount,
            description: descricao,
            explicitTypeCol: explicitType,
          });
          results.push({
            id: `stmt_${idx + 1}`,
            tipo,
            data: foundDate,
            descricaoExtrato: descricao,
            valor: Math.abs(foundSignedAmount),
            rawLine: line,
          });
          continue;
        }
      }
    }

    const freeRegex =
      /^(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2})\s+(.+?)\s+([+-]?\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}|[+-]?\s*(?:R\$\s*)?\d+\.\d{2})$/;
    const match = freeRegex.exec(line);
    if (match) {
      const normDate = normalizeDateString(match[1], fallbackYear);
      const signedAmount = parseBrazilianCurrency(match[3]);
      if (normDate && Number.isFinite(signedAmount) && signedAmount !== 0) {
        const descricao = match[2].trim();
        const tipo = inferStatementLineTipo({
          rawAmountToken: match[3],
          parsedSignedAmount: signedAmount,
          description: descricao,
        });
        results.push({
          id: `stmt_${idx + 1}`,
          tipo,
          data: normDate,
          descricaoExtrato: descricao,
          valor: Math.abs(roundCents(signedAmount)),
          rawLine: line,
        });
      }
    }
  }

  return results;
}

export interface StatementBalanceSummary {
  totalEntradas: number;
  totalSaidas: number;
  balanco: number; // totalEntradas - totalSaidas
  entradasCount: number;
  saidasCount: number;
}

export function computeStatementBalance(
  lines: Array<{ tipo: TipoLancamento; valor: number }>
): StatementBalanceSummary {
  let totalEntradas = 0;
  let totalSaidas = 0;
  let entradasCount = 0;
  let saidasCount = 0;

  for (const line of lines) {
    const val = Math.abs(Number(line.valor) || 0);
    if (line.tipo === 'receita') {
      totalEntradas = roundCents(totalEntradas + val);
      entradasCount += 1;
    } else {
      totalSaidas = roundCents(totalSaidas + val);
      saidasCount += 1;
    }
  }

  return {
    totalEntradas,
    totalSaidas,
    balanco: roundCents(totalEntradas - totalSaidas),
    entradasCount,
    saidasCount,
  };
}

export interface CategorySummary {
  categoria: string;
  total: number;
  count: number;
  percentage: number;
  color: string;
}

export interface SubcategorySummary {
  subcategoria: string;
  categoria: string;
  total: number;
  count: number;
  percentage: number;
}

export interface MerchantRankingItem {
  estabelecimento: string;
  categoria: string;
  subcategoria: string;
  total: number;
  count: number;
  percentage: number;
}

export interface UpcomingInstallmentMonth {
  competencia: string;
  label: string;
  total: number;
  count: number;
}

export interface DashboardMetrics {
  totalReceitas: number;
  totalReceitasAnterior: number;
  totalDespesas: number;
  totalMes: number; // alias para totalDespesas (custos no mês)
  totalMesAnterior: number;
  balancoMes: number; // totalReceitas - totalDespesas
  balancoMesAnterior: number;
  taxaEconomia: number | null;
  variacaoPercentual: number | null;
  quantidadeLancamentos: number;
  quantidadeReceitas: number;
  quantidadeDespesas: number;
  pendentesConciliacao: number;
  conciliadosCount: number;
  soExtratoCount: number;
  totalParceladoNoMes: number;
  byCategory: CategorySummary[];
  receitasByCategory: CategorySummary[];
  bySubcategory: SubcategorySummary[];
  merchantRanking: MerchantRankingItem[];
  recurringComparison: {
    recorrenteTotal: number;
    pontualTotal: number;
    recorrentePct: number;
    pontualPct: number;
    recorrenteCount: number;
    pontualCount: number;
  };
  upcomingInstallments: UpcomingInstallmentMonth[];
}

export function computeDashboardMetrics(
  lancamentos: Lancamento[],
  competencia: string,
  selectedCategory: string | null = null
): DashboardMetrics {
  const monthItems = lancamentos.filter((l) => l.competencia === competencia);
  const prevComp = addMonthsToCompetencia(competencia, -1);
  const prevItems = lancamentos.filter((l) => l.competencia === prevComp);

  const monthReceitas = monthItems.filter((l) => l.tipo === 'receita');
  const monthDespesas = monthItems.filter((l) => l.tipo !== 'receita');

  const prevReceitas = prevItems.filter((l) => l.tipo === 'receita');
  const prevDespesas = prevItems.filter((l) => l.tipo !== 'receita');

  const totalReceitas = roundCents(monthReceitas.reduce((sum, item) => sum + item.valor, 0));
  const totalReceitasAnterior = roundCents(prevReceitas.reduce((sum, item) => sum + item.valor, 0));

  const totalDespesas = roundCents(monthDespesas.reduce((sum, item) => sum + item.valor, 0));
  const totalMesAnterior = roundCents(prevDespesas.reduce((sum, item) => sum + item.valor, 0));

  const balancoMes = roundCents(totalReceitas - totalDespesas);
  const balancoMesAnterior = roundCents(totalReceitasAnterior - totalMesAnterior);
  const taxaEconomia =
    totalReceitas > 0 ? roundCents((balancoMes / totalReceitas) * 100) : null;

  const variacaoPercentual =
    totalMesAnterior > 0
      ? roundCents(((totalDespesas - totalMesAnterior) / totalMesAnterior) * 100)
      : null;

  const pendentesConciliacao = monthItems.filter((l) => l.conciliado === 'pendente').length;
  const conciliadosCount = monthItems.filter((l) => l.conciliado === 'conciliado').length;
  const soExtratoCount = monthItems.filter((l) => l.conciliado === 'so_extrato').length;
  const totalParceladoNoMes = roundCents(
    monthDespesas.filter((l) => l.totalParcelas > 1).reduce((s, i) => s + i.valor, 0)
  );

  // Expense Category breakdown
  const catMap = new Map<string, { total: number; count: number }>();
  for (const item of monthDespesas) {
    const key = item.categoria || 'Outros';
    const curr = catMap.get(key) || { total: 0, count: 0 };
    curr.total = roundCents(curr.total + item.valor);
    curr.count += 1;
    catMap.set(key, curr);
  }

  const byCategory: CategorySummary[] = Array.from(catMap.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .map(([categoria, stats], index) => ({
      categoria,
      total: stats.total,
      count: stats.count,
      percentage: totalDespesas > 0 ? roundCents((stats.total / totalDespesas) * 100) : 0,
      color: getCategoryColor(categoria, index),
    }));

  // Income Category breakdown
  const recCatMap = new Map<string, { total: number; count: number }>();
  for (const item of monthReceitas) {
    const key = item.categoria || 'Outras Entradas';
    const curr = recCatMap.get(key) || { total: 0, count: 0 };
    curr.total = roundCents(curr.total + item.valor);
    curr.count += 1;
    recCatMap.set(key, curr);
  }

  const receitasByCategory: CategorySummary[] = Array.from(recCatMap.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .map(([categoria, stats], index) => ({
      categoria,
      total: stats.total,
      count: stats.count,
      percentage: totalReceitas > 0 ? roundCents((stats.total / totalReceitas) * 100) : 0,
      color: getCategoryColor(categoria, index),
    }));

  // Subcategory breakdown (scoped to expenses & selectedCategory)
  const scopedItems = selectedCategory
    ? monthDespesas.filter((l) => l.categoria === selectedCategory)
    : monthDespesas;
  const scopedTotal = roundCents(scopedItems.reduce((s, i) => s + i.valor, 0));

  const subMap = new Map<string, { categoria: string; total: number; count: number }>();
  for (const item of scopedItems) {
    const subKey = `${item.categoria}::${item.subcategoria || 'Diversos'}`;
    const curr = subMap.get(subKey) || { categoria: item.categoria, total: 0, count: 0 };
    curr.total = roundCents(curr.total + item.valor);
    curr.count += 1;
    subMap.set(subKey, curr);
  }

  const bySubcategory: SubcategorySummary[] = Array.from(subMap.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .map(([key, stats]) => ({
      subcategoria: key.split('::')[1],
      categoria: stats.categoria,
      total: stats.total,
      count: stats.count,
      percentage: scopedTotal > 0 ? roundCents((stats.total / scopedTotal) * 100) : 0,
    }));

  // Merchant / Service ranking (expenses)
  const merchantMap = new Map<
    string,
    { estabelecimento: string; categoria: string; subcategoria: string; total: number; count: number }
  >();
  for (const item of scopedItems) {
    const normKey = item.estabelecimento.trim().toLowerCase();
    const curr = merchantMap.get(normKey) || {
      estabelecimento: item.estabelecimento.trim(),
      categoria: item.categoria,
      subcategoria: item.subcategoria,
      total: 0,
      count: 0,
    };
    curr.total = roundCents(curr.total + item.valor);
    curr.count += 1;
    merchantMap.set(normKey, curr);
  }

  const merchantRanking: MerchantRankingItem[] = Array.from(merchantMap.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 8)
    .map((m) => ({
      ...m,
      percentage: scopedTotal > 0 ? roundCents((m.total / scopedTotal) * 100) : 0,
    }));

  // Recurring vs One-off (expenses)
  let recorrenteTotal = 0;
  let pontualTotal = 0;
  let recorrenteCount = 0;
  let pontualCount = 0;

  for (const item of monthDespesas) {
    if (item.recorrente) {
      recorrenteTotal = roundCents(recorrenteTotal + item.valor);
      recorrenteCount += 1;
    } else {
      pontualTotal = roundCents(pontualTotal + item.valor);
      pontualCount += 1;
    }
  }

  const recurringComparison = {
    recorrenteTotal,
    pontualTotal,
    recorrentePct: totalDespesas > 0 ? roundCents((recorrenteTotal / totalDespesas) * 100) : 0,
    pontualPct: totalDespesas > 0 ? roundCents((pontualTotal / totalDespesas) * 100) : 0,
    recorrenteCount,
    pontualCount,
  };

  // Upcoming committed installments (expenses)
  const upcomingInstallments: UpcomingInstallmentMonth[] = [];
  for (let offset = 0; offset < 6; offset++) {
    const targetComp = addMonthsToCompetencia(competencia, offset);
    const committed = lancamentos.filter(
      (l) => l.competencia === targetComp && l.tipo !== 'receita' && l.totalParcelas > 1
    );
    upcomingInstallments.push({
      competencia: targetComp,
      label: formatCompetenciaShort(targetComp),
      total: roundCents(committed.reduce((sum, item) => sum + item.valor, 0)),
      count: committed.length,
    });
  }

  return {
    totalReceitas,
    totalReceitasAnterior,
    totalDespesas,
    totalMes: totalDespesas,
    totalMesAnterior,
    balancoMes,
    balancoMesAnterior,
    taxaEconomia,
    variacaoPercentual,
    quantidadeLancamentos: monthItems.length,
    quantidadeReceitas: monthReceitas.length,
    quantidadeDespesas: monthDespesas.length,
    pendentesConciliacao,
    conciliadosCount,
    soExtratoCount,
    totalParceladoNoMes,
    byCategory,
    receitasByCategory,
    bySubcategory,
    merchantRanking,
    recurringComparison,
    upcomingInstallments,
  };
}

export interface LancamentoFilterOptions {
  competencia?: string | 'todos';
  tipo?: TipoLancamento | 'todos';
  search?: string;
  status?: ConciliacaoStatus | 'todos';
  categoria?: string | 'todas';
  recorrencia?: 'todos' | 'recorrente' | 'pontual';
  formaPagamento?: FormaPagamento | 'todas';
}

export function filterLancamentos(
  lancamentos: Lancamento[],
  filters: LancamentoFilterOptions
): Lancamento[] {
  const q = (filters.search || '').trim().toLowerCase();

  return lancamentos
    .filter((item) => {
      if (filters.competencia && filters.competencia !== 'todos' && item.competencia !== filters.competencia) {
        return false;
      }
      if (filters.tipo && filters.tipo !== 'todos') {
        const itemTipo = item.tipo === 'receita' ? 'receita' : 'despesa';
        if (itemTipo !== filters.tipo) return false;
      }
      if (filters.status && filters.status !== 'todos' && item.conciliado !== filters.status) {
        return false;
      }
      if (filters.categoria && filters.categoria !== 'todas' && item.categoria !== filters.categoria) {
        return false;
      }
      if (filters.formaPagamento && filters.formaPagamento !== 'todas' && item.formaPagamento !== filters.formaPagamento) {
        return false;
      }
      if (filters.recorrencia === 'recorrente' && !item.recorrente) return false;
      if (filters.recorrencia === 'pontual' && item.recorrente) return false;

      if (q) {
        const haystack = [
          item.estabelecimento,
          item.detalhe,
          item.categoria,
          item.subcategoria,
          item.formaPagamento,
          item.descricaoExtrato || '',
          item.tipo === 'receita' ? 'recebimento entrada receita' : 'despesa custo saida',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (b.dataCompra !== a.dataCompra) return b.dataCompra.localeCompare(a.dataCompra);
      return b.criadoEm.localeCompare(a.criadoEm);
    });
}
