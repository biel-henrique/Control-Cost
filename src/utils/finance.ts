import {
  BANK_ACCOUNT_COLORS,
  BankAccountConfig,
  BankStatementLine,
  ConciliacaoStatus,
  CreditCardConfig,
  FormaPagamento,
  getCategoryColor,
  InvoiceCardSummary,
  InvoicePaymentEntry,
  InvoicePaymentRecord,
  InvoiceStatus,
  Lancamento,
  OriginFilterValue,
  ParsedExpenseDraft,
  ReconciliationMatch,
  ReconciliationResult,
  StatementOnlyItem,
  TipoLancamento,
  ViewMode,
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

export function formatCompetenciaSlash(competencia: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return competencia;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const monthName = MESES_PT[monthIdx] ?? match[2];
  return `${monthName}/${year}`;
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

/**
 * Splits a total purchase amount across `numeroParcelas` using exact integer-cent math,
 * assigning any remainder cents to the first installment so the sum matches `valorTotal` exactly.
 */
export function splitInstallmentAmounts(valorTotal: number, numeroParcelas: number): number[] {
  const count = Math.max(1, Math.floor(Number(numeroParcelas) || 1));
  const totalCentavos = Math.round(Math.abs(Number(valorTotal) || 0) * 100);
  const valorBase = Math.floor(totalCentavos / count);
  const resto = totalCentavos - valorBase * count;

  const amounts: number[] = [];
  for (let i = 0; i < count; i++) {
    amounts.push((i === 0 ? valorBase + resto : valorBase) / 100);
  }
  return amounts;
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
  const splitAmounts = treatAsTotal
    ? splitInstallmentAmounts(rawValor, remainingCount)
    : Array.from({ length: remainingCount }, () => roundCents(rawValor));

  const grupoId =
    totalParcelas > 1
      ? options?.grupoId || `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      : undefined;

  const createdAt = options?.nowIso || new Date().toISOString();
  const entries: Omit<Lancamento, 'id'>[] = [];

  for (let i = 0; i < remainingCount; i++) {
    const parcelaNum = startParcela + i;
    const parcelaValor = splitAmounts[i];
    const comp = addMonthsToCompetencia(baseCompetencia, i);

    const isCreditExpense = tipo !== 'receita' && (draft.formaPagamento || 'Crédito') === 'Crédito';

    entries.push({
      tipo,
      dataCompra: draft.dataCompra,
      competencia: comp,
      estabelecimento: draft.estabelecimento.trim(),
      detalhe: draft.detalhe.trim(),
      categoria: draft.categoria.trim() || (tipo === 'receita' ? 'Outras Entradas' : 'Outros'),
      subcategoria: draft.subcategoria.trim() || 'Diversos',
      formaPagamento: draft.formaPagamento || (tipo === 'receita' ? 'Pix' : 'Crédito'),
      ...(isCreditExpense && draft.cartaoId ? { cartaoId: draft.cartaoId } : {}),
      ...(isCreditExpense && draft.cartaoNome ? { cartaoNome: draft.cartaoNome.trim() } : {}),
      ...(!isCreditExpense && draft.accountId ? { accountId: draft.accountId } : {}),
      ...(!isCreditExpense && draft.accountNome ? { accountNome: draft.accountNome.trim() } : {}),
      parcelaAtual: parcelaNum,
      ...(totalParcelas > 1 ? { parcelaInicial: startParcela } : {}),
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

function normalizeSearchToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizeCreditCards(
  cards: CreditCardConfig[],
  preferredDefaultId?: string
): CreditCardConfig[] {
  const cleaned = cards
    .filter((c) => c && c.nome && c.nome.trim())
    .map((c) => ({
      id: c.id,
      nome: c.nome.trim(),
      diaFechamento: Math.max(1, Math.min(31, Math.round(Number(c.diaFechamento) || 1))),
      diaVencimento: Math.max(1, Math.min(31, Math.round(Number(c.diaVencimento) || 1))),
      padrao: Boolean(c.padrao),
    }));

  if (cleaned.length === 0) return [];

  let defaultId = preferredDefaultId && cleaned.some((c) => c.id === preferredDefaultId)
    ? preferredDefaultId
    : cleaned.find((c) => c.padrao)?.id || cleaned[0].id;

  return cleaned.map((c) => ({
    ...c,
    padrao: c.id === defaultId,
  }));
}

export function validateCreditCard(
  input: { nome?: string; diaFechamento?: number; diaVencimento?: number },
  existingCards: CreditCardConfig[] = [],
  editingId?: string
): string[] {
  const errors: string[] = [];
  const nome = (input.nome || '').trim();
  if (!nome) {
    errors.push('Informe o nome do cartão (ex.: Nubank, Itaú).');
  } else {
    const normName = normalizeSearchToken(nome);
    const duplicate = existingCards.some(
      (c) => c.id !== editingId && normalizeSearchToken(c.nome) === normName
    );
    if (duplicate) {
      errors.push(`Já existe um cartão cadastrado com o nome "${nome}".`);
    }
  }

  const fech = Number(input.diaFechamento);
  if (!Number.isInteger(fech) || fech < 1 || fech > 31) {
    errors.push('Dia de fechamento deve ser um número inteiro entre 1 e 31.');
  }

  const venc = Number(input.diaVencimento);
  if (!Number.isInteger(venc) || venc < 1 || venc > 31) {
    errors.push('Dia de vencimento deve ser um número inteiro entre 1 e 31.');
  }

  return errors;
}

export function getDefaultCreditCard(cards: CreditCardConfig[]): CreditCardConfig | null {
  if (!cards || cards.length === 0) return null;
  return cards.find((c) => c.padrao) || cards[0];
}

function textMentionsCardName(haystackNorm: string, cardNameNorm: string): boolean {
  if (!haystackNorm || !cardNameNorm) return false;
  if (haystackNorm === cardNameNorm) return true;
  const escaped = cardNameNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundaryRegex = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i');
  return boundaryRegex.test(haystackNorm);
}

export function resolveCreditCard(
  cards: CreditCardConfig[],
  options?: { cartaoId?: string; cartaoNome?: string; rawText?: string }
): CreditCardConfig | null {
  if (!cards || cards.length === 0) return null;

  if (options?.cartaoId) {
    const byId = cards.find((c) => c.id === options.cartaoId);
    if (byId) return byId;
  }

  const sortedByLength = [...cards].sort((a, b) => b.nome.length - a.nome.length);

  if (options?.cartaoNome && options.cartaoNome.trim()) {
    const normMention = normalizeSearchToken(options.cartaoNome);
    const exact = sortedByLength.find((c) => normalizeSearchToken(c.nome) === normMention);
    if (exact) return exact;

    const partial = sortedByLength.find((c) => {
      const cn = normalizeSearchToken(c.nome);
      return (
        textMentionsCardName(normMention, cn) ||
        textMentionsCardName(cn, normMention)
      );
    });
    if (partial) return partial;
  }

  if (options?.rawText && options.rawText.trim()) {
    const normText = normalizeSearchToken(options.rawText);
    const matched = sortedByLength.find((c) =>
      textMentionsCardName(normText, normalizeSearchToken(c.nome))
    );
    if (matched) return matched;
  }

  return getDefaultCreditCard(cards);
}

const GENERIC_BANK_ACCOUNT_TOKENS = new Set([
  'banco',
  'bank',
  'conta',
  'corrente',
  'poupanca',
  'digital',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'sa',
]);

function getBankAccountBrandTokens(accountName: string): string[] {
  const all = normalizeSearchToken(accountName)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const specific = all.filter((t) => !GENERIC_BANK_ACCOUNT_TOKENS.has(t));
  return specific.length > 0 ? specific : all;
}

function textMentionsBankAccount(haystackNorm: string, accountName: string): boolean {
  const fullNorm = normalizeSearchToken(accountName);
  if (!haystackNorm || !fullNorm) return false;
  if (textMentionsCardName(haystackNorm, fullNorm)) return true;
  const brandTokens = getBankAccountBrandTokens(accountName);
  if (brandTokens.length === 0) return false;
  return brandTokens.every(
    (tok) => tok.length >= 2 && textMentionsCardName(haystackNorm, tok)
  );
}

export function normalizeBankAccounts(
  accounts: BankAccountConfig[],
  preferredDefaultId?: string
): BankAccountConfig[] {
  const cleaned = accounts
    .filter((a) => a && a.nome && a.nome.trim())
    .map((a, idx) => ({
      id: a.id,
      nome: a.nome.trim(),
      cor:
        typeof a.cor === 'string' && a.cor.trim()
          ? a.cor.trim()
          : BANK_ACCOUNT_COLORS[idx % BANK_ACCOUNT_COLORS.length].hex,
      padrao: Boolean(a.padrao),
    }));

  if (cleaned.length === 0) return [];

  const defaultId =
    preferredDefaultId && cleaned.some((a) => a.id === preferredDefaultId)
      ? preferredDefaultId
      : cleaned.find((a) => a.padrao)?.id || cleaned[0].id;

  return cleaned.map((a) => ({
    ...a,
    padrao: a.id === defaultId,
  }));
}

export function validateBankAccount(
  input: { nome?: string; cor?: string },
  existingAccounts: BankAccountConfig[] = [],
  editingId?: string
): string[] {
  const errors: string[] = [];
  const nome = (input.nome || '').trim();
  if (!nome) {
    errors.push('Informe o nome do banco ou conta (ex.: Itaú, C6 Bank, Nubank).');
  } else {
    const normName = normalizeSearchToken(nome);
    const duplicate = existingAccounts.some(
      (a) => a.id !== editingId && normalizeSearchToken(a.nome) === normName
    );
    if (duplicate) {
      errors.push(`Já existe uma conta cadastrada com o nome "${nome}".`);
    }
  }
  return errors;
}

export function getDefaultBankAccount(
  accounts: BankAccountConfig[]
): BankAccountConfig | null {
  if (!accounts || accounts.length === 0) return null;
  return accounts.find((a) => a.padrao) || accounts[0];
}

export function resolveBankAccount(
  accounts: BankAccountConfig[],
  options?: { accountId?: string; accountNome?: string; rawText?: string }
): BankAccountConfig | null {
  if (!accounts || accounts.length === 0) return null;

  if (options?.accountId) {
    const byId = accounts.find((a) => a.id === options.accountId);
    if (byId) return byId;
  }

  const sortedByLength = [...accounts].sort((a, b) => b.nome.length - a.nome.length);

  if (options?.accountNome && options.accountNome.trim()) {
    const normMention = normalizeSearchToken(options.accountNome);
    const exact = sortedByLength.find((a) => normalizeSearchToken(a.nome) === normMention);
    if (exact) return exact;

    const byBrand = sortedByLength.find(
      (a) =>
        textMentionsBankAccount(normMention, a.nome) ||
        textMentionsCardName(normalizeSearchToken(a.nome), normMention)
    );
    if (byBrand) return byBrand;
  }

  if (options?.rawText && options.rawText.trim()) {
    const normText = normalizeSearchToken(options.rawText);
    const exactFull = sortedByLength.find((a) =>
      textMentionsCardName(normText, normalizeSearchToken(a.nome))
    );
    if (exactFull) return exactFull;

    const byBrand = sortedByLength.find((a) => textMentionsBankAccount(normText, a.nome));
    if (byBrand) return byBrand;
  }

  return getDefaultBankAccount(accounts);
}

/**
 * Resolves the effective bank account for a non-credit lancamento.
 * Legacy sight/income entries without `accountId`/`accountNome` (or pointing to
 * a removed account) fall back cleanly to the user's primary (`padrao`) account.
 */
export function getEffectiveBankAccountForLancamento(
  item: Pick<Lancamento, 'tipo' | 'formaPagamento' | 'accountId' | 'accountNome'>,
  bankAccounts: BankAccountConfig[] = []
): BankAccountConfig | null {
  if (item.tipo !== 'receita' && item.formaPagamento === 'Crédito') {
    return null;
  }
  if (!bankAccounts || bankAccounts.length === 0) return null;

  if (item.accountId) {
    const byId = bankAccounts.find((a) => a.id === item.accountId);
    if (byId) return byId;
  }

  if (item.accountNome && item.accountNome.trim()) {
    const itemNorm = normalizeSearchToken(item.accountNome);
    const byName = bankAccounts.find((a) => normalizeSearchToken(a.nome) === itemNorm);
    if (byName) return byName;
  }

  return getDefaultBankAccount(bankAccounts);
}

/**
 * Matches a sight/income lancamento to a specific registered BankAccountConfig.
 */
export function isBankAccountReconciliationItem(
  item: Pick<Lancamento, 'tipo' | 'formaPagamento' | 'accountId' | 'accountNome'>,
  account: BankAccountConfig,
  allAccounts: BankAccountConfig[] = []
): boolean {
  if (!isAccountReconciliationItem(item)) return false;
  if (!allAccounts || allAccounts.length === 0) return true;
  const effective = getEffectiveBankAccountForLancamento(item, allAccounts);
  return Boolean(effective && effective.id === account.id);
}

/**
 * Regra de cálculo de competência da fatura de cartão de crédito:
 * - Se diaCompra >= diaFechamento -> entra no próximo ciclo (+1 mês)
 * - Se diaVencimento < diaFechamento -> fatura fecha no fim de um mês e vence no início do seguinte (+1 mês para cair no mês de pagamento)
 */
export function calculateCreditCardCompetencia(
  dataCompra: string,
  card: Pick<CreditCardConfig, 'diaFechamento' | 'diaVencimento'> | null | undefined
): string {
  const match = /^(\d{4}-\d{2})-(\d{2})$/.exec(dataCompra || '');
  if (!match) return getCurrentCompetencia();

  const baseComp = match[1];
  const diaCompra = Number(match[2]);
  if (!card) return baseComp;

  const cycleOffset = diaCompra >= card.diaFechamento ? 1 : 0;
  const dueMonthOffset = card.diaVencimento < card.diaFechamento ? 1 : 0;
  return addMonthsToCompetencia(baseComp, cycleOffset + dueMonthOffset);
}

export function calculateCompetenciaForLancamento(params: {
  dataCompra: string;
  formaPagamento: FormaPagamento;
  tipo?: TipoLancamento;
  card?: Pick<CreditCardConfig, 'diaFechamento' | 'diaVencimento'> | null;
}): string {
  const match = /^(\d{4}-\d{2})-\d{2}$/.exec(params.dataCompra || '');
  const baseComp = match ? match[1] : getCurrentCompetencia();

  if (params.tipo === 'receita' || params.formaPagamento !== 'Crédito') {
    return baseComp;
  }
  return calculateCreditCardCompetencia(params.dataCompra, params.card);
}

const SIGHT_PAYMENT_TEXT_REGEX =
  /\b(debito|débito|pix|dinheiro|boleto|transferencia|transferência|ted|doc|conta)\b/i;

export function applyCardBillingToDraft(
  draft: ParsedExpenseDraft,
  cards: CreditCardConfig[],
  rawText?: string,
  bankAccounts: BankAccountConfig[] = []
): ParsedExpenseDraft {
  if (!draft || typeof draft !== 'object') {
    throw new Error(
      'Não foi possível interpretar o lançamento retornado pela IA. Tente novamente.'
    );
  }
  const safeCards = Array.isArray(cards) ? cards : [];
  const safeAccounts = Array.isArray(bankAccounts) ? bankAccounts : [];
  const isReceita = draft.tipo === 'receita';

  if (isReceita) {
    const resolvedAcc = resolveBankAccount(safeAccounts, {
      accountId: draft.accountId,
      accountNome: draft.accountNome,
      rawText,
    });
    return {
      ...draft,
      cartaoId: undefined,
      cartaoNome: undefined,
      accountId: resolvedAcc?.id,
      accountNome: resolvedAcc?.nome,
      competencia: calculateCompetenciaForLancamento({
        dataCompra: draft.dataCompra,
        formaPagamento: draft.formaPagamento,
        tipo: 'receita',
      }),
    };
  }

  const explicitSightInText = Boolean(rawText && SIGHT_PAYMENT_TEXT_REGEX.test(rawText));

  // If user mentioned a registered card name in text/voice, ensure Crédito is selected unless they explicitly said débito/pix/etc.
  const matchedExplicitCard =
    draft.cartaoNome || rawText
      ? safeCards
          .slice()
          .sort((a, b) => b.nome.length - a.nome.length)
          .find((c) => {
            const cn = normalizeSearchToken(c.nome);
            return (
              (draft.cartaoNome &&
                (normalizeSearchToken(draft.cartaoNome) === cn ||
                  textMentionsCardName(normalizeSearchToken(draft.cartaoNome), cn))) ||
              (rawText && textMentionsCardName(normalizeSearchToken(rawText), cn))
            );
          }) || null
      : null;

  const effectiveForma: FormaPagamento =
    draft.formaPagamento === 'Crédito'
      ? 'Crédito'
      : matchedExplicitCard && rawText && !explicitSightInText
      ? 'Crédito'
      : draft.formaPagamento;

  if (effectiveForma !== 'Crédito') {
    const resolvedAcc = resolveBankAccount(safeAccounts, {
      accountId: draft.accountId,
      accountNome: draft.accountNome,
      rawText,
    });
    return {
      ...draft,
      formaPagamento: effectiveForma,
      cartaoId: undefined,
      cartaoNome: undefined,
      accountId: resolvedAcc?.id,
      accountNome: resolvedAcc?.nome,
      competencia: calculateCompetenciaForLancamento({
        dataCompra: draft.dataCompra,
        formaPagamento: effectiveForma,
        tipo: 'despesa',
      }),
    };
  }

  const card =
    matchedExplicitCard ||
    resolveCreditCard(safeCards, {
      cartaoId: draft.cartaoId,
      cartaoNome: draft.cartaoNome,
      rawText,
    });

  return {
    ...draft,
    formaPagamento: 'Crédito',
    cartaoId: card?.id,
    cartaoNome: card?.nome,
    accountId: undefined,
    accountNome: undefined,
    competencia: calculateCompetenciaForLancamento({
      dataCompra: draft.dataCompra,
      formaPagamento: 'Crédito',
      tipo: 'despesa',
      card,
    }),
  };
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

export type StatementFileKind = 'csv' | 'ofx' | 'pdf' | 'image' | 'unsupported';

export interface DetectedStatementFile {
  kind: StatementFileKind;
  mimeType: string;
  label: string;
}

const IMAGE_EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export function detectStatementFileKind(file: {
  name: string;
  type?: string;
}): DetectedStatementFile {
  const name = String(file.name || '').trim().toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop() || '' : '';
  const mime = String(file.type || '').trim().toLowerCase();

  if (ext === 'ofx' || mime.includes('ofx')) {
    return { kind: 'ofx', mimeType: 'application/x-ofx', label: 'OFX' };
  }
  if (ext === 'csv' || ext === 'txt' || mime === 'text/csv' || mime === 'text/plain') {
    return { kind: 'csv', mimeType: 'text/csv', label: ext === 'txt' ? 'TXT' : 'CSV' };
  }
  if (ext === 'pdf' || mime === 'application/pdf') {
    return { kind: 'pdf', mimeType: 'application/pdf', label: 'PDF' };
  }
  if (ext in IMAGE_EXT_TO_MIME) {
    return { kind: 'image', mimeType: IMAGE_EXT_TO_MIME[ext], label: ext.toUpperCase() };
  }
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp') {
    const label = mime === 'image/png' ? 'PNG' : mime === 'image/webp' ? 'WEBP' : 'JPG';
    return { kind: 'image', mimeType: mime, label };
  }

  return { kind: 'unsupported', mimeType: mime || 'application/octet-stream', label: ext.toUpperCase() || 'ARQUIVO' };
}

/**
 * Extracts a clean installment marker such as "2/3" from a statement description
 * (e.g. "CENTAURO PARC 02/03", "AMAZON 3/10"), avoiding dates like "10/12/2026".
 */
export function extractInstallmentTag(text: string): string | undefined {
  const str = String(text || '');
  if (!str) return undefined;

  const explicit = /(?:parc(?:ela)?\.?\s*|p\.?\s*)(\d{1,2})\s*\/\s*(\d{1,2})/i.exec(str);
  if (explicit) {
    const cur = Number(explicit[1]);
    const tot = Number(explicit[2]);
    if (cur >= 1 && tot >= 2 && tot <= 48 && cur <= tot) {
      return `${cur}/${tot}`;
    }
  }

  const standalone = /(?:^|[\s(-])(\d{1,2})\/(\d{1,2})(?=$|[\s)])/g;
  let match: RegExpExecArray | null;
  while ((match = standalone.exec(str)) !== null) {
    const cur = Number(match[1]);
    const tot = Number(match[2]);
    if (cur >= 1 && tot >= 2 && tot <= 48 && cur <= tot) {
      // Avoid confusing a leading date token with an installment when it's at index 0
      if (match.index === 0) continue;
      return `${cur}/${tot}`;
    }
  }
  return undefined;
}

function extractOfxTag(block: string, tag: string): string {
  // Supports both XML (<TAG>value</TAG>) and SGML 1.x (<TAG>value\n)
  const xmlRegex = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'i');
  const xmlMatch = xmlRegex.exec(block);
  if (xmlMatch && xmlMatch[1] !== undefined) {
    return xmlMatch[1].trim();
  }
  const sgmlRegex = new RegExp(`<${tag}[^>]*>([^<\\r\\n]+)`, 'i');
  const sgmlMatch = sgmlRegex.exec(block);
  return sgmlMatch && sgmlMatch[1] ? sgmlMatch[1].trim() : '';
}

function decodeBasicXmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .trim();
}

function parseOfxDate(raw: string, fallbackYear: number): string | null {
  const clean = String(raw || '').trim();
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(clean);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${m[1]}-${m[2]}-${m[3]}`;
    }
  }
  return normalizeDateString(clean, fallbackYear);
}

/**
 * Local fast parser for OFX 1.x (SGML) and OFX 2.x (XML) bank & credit card statements.
 */
export function parseOfxStatement(
  rawText: string,
  fallbackYear = new Date().getFullYear()
): BankStatementLine[] {
  const content = String(rawText || '');
  if (!/<STMTTRN\b/i.test(content)) return [];

  const blocks = content.split(/<STMTTRN\b[^>]*>/i).slice(1);
  const results: BankStatementLine[] = [];

  for (const rawBlock of blocks) {
    const endIdx = rawBlock.search(/<\/STMTTRN>/i);
    const block = endIdx >= 0 ? rawBlock.slice(0, endIdx) : rawBlock;

    const dtRaw = extractOfxTag(block, 'DTPOSTED') || extractOfxTag(block, 'DTUSER');
    const amtRaw = extractOfxTag(block, 'TRNAMT');
    const trnType = extractOfxTag(block, 'TRNTYPE').toUpperCase();
    const name = decodeBasicXmlEntities(extractOfxTag(block, 'NAME'));
    const memo = decodeBasicXmlEntities(extractOfxTag(block, 'MEMO'));

    const date = parseOfxDate(dtRaw, fallbackYear);
    const signedAmount = parseBrazilianCurrency(amtRaw);
    if (!date || !Number.isFinite(signedAmount) || signedAmount === 0) {
      continue;
    }

    let descricao = '';
    if (name && memo) {
      const nameNorm = normalizeSearchToken(name);
      const memoNorm = normalizeSearchToken(memo);
      if (memoNorm.includes(nameNorm)) {
        descricao = memo;
      } else if (nameNorm.includes(memoNorm)) {
        descricao = name;
      } else {
        descricao = `${name} - ${memo}`;
      }
    } else {
      descricao = memo || name || 'Lançamento OFX';
    }

    const explicitOfxType: TipoLancamento | null =
      trnType === 'CREDIT' || trnType === 'DEP' || trnType === 'INT' || trnType === 'DIV'
        ? 'receita'
        : trnType === 'DEBIT' ||
          trnType === 'PAYMENT' ||
          trnType === 'POS' ||
          trnType === 'FEE' ||
          trnType === 'ATM' ||
          trnType === 'CHECK' ||
          trnType === 'XFER'
        ? signedAmount > 0
          ? 'receita'
          : 'despesa'
        : null;

    const tipo = inferStatementLineTipo({
      rawAmountToken: amtRaw,
      parsedSignedAmount: signedAmount,
      description: descricao,
      explicitTypeCol: explicitOfxType,
    });

    const parcela = extractInstallmentTag(descricao);

    results.push({
      id: `stmt_${results.length + 1}`,
      tipo,
      data: date,
      descricaoExtrato: descricao,
      valor: Math.abs(roundCents(signedAmount)),
      ...(parcela ? { parcela } : {}),
      rawLine: `${date};${descricao};${amtRaw}`,
    });
  }

  return results;
}

export function parseBankStatementText(
  rawText: string,
  fallbackYear = new Date().getFullYear()
): BankStatementLine[] {
  if (/<STMTTRN\b/i.test(rawText || '')) {
    return parseOfxStatement(rawText, fallbackYear);
  }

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
          const parcela = extractInstallmentTag(descricao);
          results.push({
            id: `stmt_${results.length + 1}`,
            tipo,
            data: foundDate,
            descricaoExtrato: descricao,
            valor: Math.abs(foundSignedAmount),
            ...(parcela ? { parcela } : {}),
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
        const parcela = extractInstallmentTag(descricao);
        results.push({
          id: `stmt_${results.length + 1}`,
          tipo,
          data: normDate,
          descricaoExtrato: descricao,
          valor: Math.abs(roundCents(signedAmount)),
          ...(parcela ? { parcela } : {}),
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

export const RECONCILIATION_CENTS_TOLERANCE = 0.05;

export function getCentsDifference(valorLancamento: number, valorExtrato: number): number {
  const lancCents = Math.round(Math.abs(Number(valorLancamento) || 0) * 100);
  const stmtCents = Math.round(Math.abs(Number(valorExtrato) || 0) * 100);
  return stmtCents - lancCents;
}

export function isWithinCentsTolerance(
  valorLancamento: number,
  valorExtrato: number,
  maxTolerance = RECONCILIATION_CENTS_TOLERANCE
): boolean {
  const maxCents = Math.round(Math.abs(maxTolerance) * 100);
  return Math.abs(getCentsDifference(valorLancamento, valorExtrato)) <= maxCents;
}

export function hasCentsRoundingDifference(
  valorLancamento: number,
  valorExtrato: number,
  maxTolerance = RECONCILIATION_CENTS_TOLERANCE
): boolean {
  const diffCents = Math.abs(getCentsDifference(valorLancamento, valorExtrato));
  const maxCents = Math.round(Math.abs(maxTolerance) * 100);
  return diffCents > 0 && diffCents <= maxCents;
}

const STATEMENT_STOP_TOKENS = new Set([
  'pix',
  'ted',
  'doc',
  'ebn',
  'ifd',
  'pag',
  'mp',
  'parc',
  'parcela',
  'compra',
  'loja',
  'ltda',
  'sa',
  'br',
  'brasil',
  'sp',
  'rj',
  'mg',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'com',
  'para',
  'recebido',
  'enviado',
  'credito',
  'debito',
  'fatura',
  'pagamento',
]);

function extractMatchTokens(raw: string): string[] {
  const normalized = normalizeSearchToken(raw || '').replace(/[^a-z0-9]+/g, ' ');
  return normalized
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !/^\d+$/.test(token) && !STATEMENT_STOP_TOKENS.has(token));
}

function descriptionsAreCompatible(
  estabelecimento: string,
  detalhe: string,
  descricaoExtrato: string
): boolean {
  const normEstab = normalizeSearchToken(estabelecimento).replace(/[^a-z0-9]+/g, '');
  const normStmt = normalizeSearchToken(descricaoExtrato).replace(/[^a-z0-9]+/g, '');

  if (normEstab.length >= 4 && (normStmt.includes(normEstab) || normEstab.includes(normStmt))) {
    return true;
  }

  const lancTokens = new Set([
    ...extractMatchTokens(estabelecimento),
    ...extractMatchTokens(detalhe),
  ]);
  const stmtTokens = extractMatchTokens(descricaoExtrato);

  if (lancTokens.size === 0 || stmtTokens.length === 0) return false;

  for (const st of stmtTokens) {
    for (const lt of lancTokens) {
      if (st === lt) return true;
      if (st.length >= 4 && lt.length >= 4 && (st.includes(lt) || lt.includes(st))) {
        return true;
      }
    }
  }
  return false;
}

function isoDateDistanceDays(dateA: string, dateB: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateA) || !/^\d{4}-\d{2}-\d{2}$/.test(dateB)) return null;
  const tA = Date.parse(`${dateA}T12:00:00Z`);
  const tB = Date.parse(`${dateB}T12:00:00Z`);
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return null;
  return Math.round(Math.abs(tA - tB) / 86_400_000);
}

function dateOrCompetenciaCompatible(
  pending: Pick<Lancamento, 'dataCompra' | 'competencia' | 'totalParcelas'>,
  statementDate: string,
  targetCompetencia: string
): boolean {
  const dist = isoDateDistanceDays(pending.dataCompra, statementDate);
  if (dist !== null && dist <= 7) return true;

  const stmtComp = /^\d{4}-\d{2}-\d{2}$/.test(statementDate) ? statementDate.slice(0, 7) : '';
  if (stmtComp && pending.competencia === stmtComp) return true;

  const prevTargetComp = /^\d{4}-\d{2}$/.test(targetCompetencia)
    ? addMonthsToCompetencia(targetCompetencia, -1)
    : '';

  if (
    pending.competencia === targetCompetencia &&
    (!stmtComp || stmtComp === targetCompetencia || (prevTargetComp && stmtComp === prevTargetComp))
  ) {
    return true;
  }
  // Installments from earlier purchase dates appear on subsequent invoice months
  if ((pending.totalParcelas || 1) > 1 && pending.competencia === targetCompetencia) {
    return true;
  }
  return false;
}

/**
 * Post-processes AI reconciliation output to:
 * 1. Enrich every matched pair with exact cents-rounding metadata (<= R$ 0.05).
 * 2. Promote any compatible pending↔statement pair missed by the AI when values
 *    differ by up to R$ 0.05 (e.g., installment rounding) and date/competence +
 *    description/establishment match.
 */
export function reconcileWithCentsTolerance(
  result: ReconciliationResult,
  pendingLancamentos: Lancamento[],
  statementLines: BankStatementLine[],
  competencia: string,
  maxTolerance = RECONCILIATION_CENTS_TOLERANCE
): ReconciliationResult {
  const pendingById = new Map(pendingLancamentos.map((l) => [l.id, l]));
  const stmtById = new Map(statementLines.map((s) => [s.id, s]));

  const usedPendingIds = new Set<string>();
  const usedStatementIds = new Set<string>();
  const enrichedMatched: ReconciliationMatch[] = [];

  for (const m of result.matched) {
    const pending = pendingById.get(m.lancamentoId);
    if (!pending) continue;
    if (usedPendingIds.has(m.lancamentoId) || usedStatementIds.has(m.statementLineId)) continue;

    const stmtLine = stmtById.get(m.statementLineId);
    const valorExtrato = roundCents(stmtLine ? stmtLine.valor : m.valorExtrato);
    const diffCents = getCentsDifference(pending.valor, valorExtrato);
    const ajusteCentavos = hasCentsRoundingDifference(pending.valor, valorExtrato, maxTolerance);

    usedPendingIds.add(m.lancamentoId);
    usedStatementIds.add(m.statementLineId);

    enrichedMatched.push({
      ...m,
      tipo: pending.tipo === 'receita' ? 'receita' : 'despesa',
      descricaoExtrato: stmtLine?.descricaoExtrato || m.descricaoExtrato,
      dataExtrato: stmtLine?.data || m.dataExtrato,
      valorExtrato,
      valorAnterior: roundCents(pending.valor),
      ajusteCentavos,
      diferencaCentavos: diffCents,
    });
  }

  const remainingOnly = [];

  for (const onlyItem of result.onlyInStatement) {
    if (usedStatementIds.has(onlyItem.statementLineId)) continue;
    const stmtLine = stmtById.get(onlyItem.statementLineId);
    const stmtTipo: TipoLancamento =
      (stmtLine?.tipo ?? onlyItem.tipo) === 'receita' ? 'receita' : 'despesa';
    const stmtVal = roundCents(stmtLine ? stmtLine.valor : onlyItem.valor);
    const stmtDate = stmtLine?.data || onlyItem.dataCompra;
    const stmtDesc = stmtLine?.descricaoExtrato || onlyItem.descricaoExtrato;

    let bestCandidate: { pending: Lancamento; absDiffCents: number; dateDist: number } | null = null;

    for (const pending of pendingLancamentos) {
      if (usedPendingIds.has(pending.id)) continue;
      const pendingTipo: TipoLancamento = pending.tipo === 'receita' ? 'receita' : 'despesa';
      if (pendingTipo !== stmtTipo) continue;
      if (!isWithinCentsTolerance(pending.valor, stmtVal, maxTolerance)) continue;
      if (!dateOrCompetenciaCompatible(pending, stmtDate, competencia)) continue;
      if (!descriptionsAreCompatible(pending.estabelecimento, pending.detalhe, stmtDesc)) continue;

      const absDiffCents = Math.abs(getCentsDifference(pending.valor, stmtVal));
      const dateDist = isoDateDistanceDays(pending.dataCompra, stmtDate) ?? 30;

      if (
        !bestCandidate ||
        absDiffCents < bestCandidate.absDiffCents ||
        (absDiffCents === bestCandidate.absDiffCents && dateDist < bestCandidate.dateDist)
      ) {
        bestCandidate = { pending, absDiffCents, dateDist };
      }
    }

    if (bestCandidate) {
      const { pending } = bestCandidate;
      const diffCents = getCentsDifference(pending.valor, stmtVal);
      const ajusteCentavos = hasCentsRoundingDifference(pending.valor, stmtVal, maxTolerance);
      usedPendingIds.add(pending.id);
      usedStatementIds.add(onlyItem.statementLineId);

      enrichedMatched.push({
        statementLineId: onlyItem.statementLineId,
        lancamentoId: pending.id,
        tipo: stmtTipo,
        descricaoExtrato: stmtDesc,
        dataExtrato: stmtDate,
        valorExtrato: stmtVal,
        valorAnterior: roundCents(pending.valor),
        ajusteCentavos,
        diferencaCentavos: diffCents,
        confianca: ajusteCentavos ? 'media' : 'alta',
        motivo: ajusteCentavos
          ? `Diferença de ${formatBRL(Math.abs(diffCents) / 100)} com descrição e período compatíveis`
          : 'Descrição, valor e período compatíveis',
      });
    } else {
      remainingOnly.push(onlyItem);
    }
  }

  return {
    matched: enrichedMatched,
    onlyInStatement: remainingOnly,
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
  emAnaliseCount: number;
  emAnaliseTotal: number;
  estornadoCount: number;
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

/**
 * Determines whether an entry counts toward expense/income totals and charts:
 * - 'estornado': ALWAYS excluded from calculations (kept in history only).
 * - 'em_analise': excluded in 'consumo' mode (keeps real budget clean),
 *   INCLUDED in 'caixa' mode (bill remains payable until bank refunds).
 */
export function isLancamentoIncludedInTotals(
  item: Pick<Lancamento, 'conciliado'>,
  viewMode: ViewMode
): boolean {
  if (item.conciliado === 'estornado') return false;
  if (item.conciliado === 'em_analise' && viewMode === 'consumo') return false;
  return true;
}

/**
 * Infers the starting installment number (parcelaInicial) per installment group
 * so legacy Firestore records without an explicit `parcelaInicial` field still
 * start their Consumo schedule on the purchase month.
 */
export function buildInstallmentStartMap(
  lancamentos: ReadonlyArray<
    Pick<Lancamento, 'grupoParcelamentoId' | 'parcelaAtual' | 'parcelaInicial' | 'totalParcelas'>
  >
): Map<string, number> {
  const startMap = new Map<string, number>();

  for (const item of lancamentos) {
    if (!item.grupoParcelamentoId) continue;
    const total = Number(item.totalParcelas) || 1;
    if (total <= 1) continue;

    if (
      typeof item.parcelaInicial === 'number' &&
      Number.isFinite(item.parcelaInicial) &&
      item.parcelaInicial >= 1
    ) {
      startMap.set(item.grupoParcelamentoId, Math.floor(item.parcelaInicial));
      continue;
    }

    const current = Math.max(1, Math.floor(Number(item.parcelaAtual) || 1));
    const existing = startMap.get(item.grupoParcelamentoId);
    if (existing === undefined || current < existing) {
      startMap.set(item.grupoParcelamentoId, current);
    }
  }

  return startMap;
}

/**
 * Computes the effective invoice due month (competência / Caixa) for an entry.
 * For credit card expenses, whenever a matching card is configured and `dataCompra`
 * is a valid YYYY-MM-DD date, dynamically recalculates from `dataCompra` + card billing
 * rules + installment offset (`parcelaAtual - (parcelaInicial ?? 1)`) so out-of-sync
 * legacy records self-heal automatically.
 */
export function getEffectiveCreditCardInvoiceCompetencia(
  item: Pick<Lancamento, 'dataCompra' | 'competencia'> &
    Partial<
      Pick<
        Lancamento,
        | 'tipo'
        | 'formaPagamento'
        | 'cartaoId'
        | 'cartaoNome'
        | 'parcelaAtual'
        | 'parcelaInicial'
        | 'totalParcelas'
      >
    >,
  creditCards: CreditCardConfig[] = []
): string {
  const purchaseMonth = /^\d{4}-\d{2}-\d{2}$/.test(item.dataCompra || '')
    ? item.dataCompra.slice(0, 7)
    : '';
  const billingMonth = /^\d{4}-\d{2}$/.test(item.competencia || '')
    ? item.competencia
    : '';

  const isCreditExpense = item.tipo !== 'receita' && item.formaPagamento === 'Crédito';
  if (!isCreditExpense) {
    return billingMonth || purchaseMonth;
  }

  const card = resolveCreditCard(creditCards, {
    cartaoId: item.cartaoId,
    cartaoNome: item.cartaoNome,
  });

  if (card && /^\d{4}-\d{2}-\d{2}$/.test(item.dataCompra || '')) {
    const baseDue = calculateCreditCardCompetencia(item.dataCompra, card);
    const totalParcelas = Math.max(1, Number(item.totalParcelas) || 1);
    const parcelaAtual = Math.max(1, Number(item.parcelaAtual) || 1);
    const startParcela =
      typeof item.parcelaInicial === 'number' &&
      Number.isFinite(item.parcelaInicial) &&
      item.parcelaInicial >= 1
        ? Math.floor(item.parcelaInicial)
        : 1;
    const installmentOffset =
      totalParcelas > 1 ? Math.max(0, parcelaAtual - startParcela) : 0;
    return addMonthsToCompetencia(baseDue, installmentOffset);
  }

  return billingMonth || purchaseMonth;
}

/**
 * Returns the effective YYYY-MM grouping period for an entry based on the active view mode:
 * - 'caixa': credit card entries appear in their invoice due month.
 * - 'consumo' (default monthly panorama):
 *   - Non-credit entries (Pix, Débito, Dinheiro, Boleto/Transferência, Receitas): transaction month (`dataCompra`).
 *   - Credit card expenses (1x and installments): invoice closing month derived dynamically from
 *     the effective invoice due competence (`dueMonth - 1` when `diaVencimento < diaFechamento`,
 *     else `dueMonth`), with a safety lock ensuring single credit purchases (1x) never appear
 *     earlier than the purchase month.
 */
export function getLancamentoPeriodMonth(
  item: Pick<Lancamento, 'dataCompra' | 'competencia'> &
    Partial<
      Pick<
        Lancamento,
        | 'tipo'
        | 'formaPagamento'
        | 'cartaoId'
        | 'cartaoNome'
        | 'parcelaAtual'
        | 'parcelaInicial'
        | 'totalParcelas'
      >
    >,
  viewMode: ViewMode = 'caixa',
  creditCards: CreditCardConfig[] = []
): string {
  const purchaseMonth = /^\d{4}-\d{2}-\d{2}$/.test(item.dataCompra || '')
    ? item.dataCompra.slice(0, 7)
    : '';
  const billingMonth = /^\d{4}-\d{2}$/.test(item.competencia || '')
    ? item.competencia
    : '';

  const isCreditExpense = item.tipo !== 'receita' && item.formaPagamento === 'Crédito';

  if (viewMode === 'caixa') {
    if (isCreditExpense) {
      return getEffectiveCreditCardInvoiceCompetencia(item, creditCards) || purchaseMonth;
    }
    return billingMonth || purchaseMonth;
  }

  if (!isCreditExpense) {
    return purchaseMonth || billingMonth;
  }

  const effectiveDueMonth = getEffectiveCreditCardInvoiceCompetencia(item, creditCards);
  if (!effectiveDueMonth) {
    return purchaseMonth;
  }

  const card = resolveCreditCard(creditCards, {
    cartaoId: item.cartaoId,
    cartaoNome: item.cartaoNome,
  });
  const { shiftsToNextMonth } = getReconciliationInvoiceCompetencia(effectiveDueMonth, card);

  let closingMonth = shiftsToNextMonth
    ? addMonthsToCompetencia(effectiveDueMonth, -1)
    : effectiveDueMonth;

  // Safety lock: a single credit purchase (1x) must NEVER display earlier than its purchase month
  if ((Number(item.totalParcelas) || 1) <= 1 && purchaseMonth && closingMonth < purchaseMonth) {
    closingMonth = purchaseMonth;
  }

  return closingMonth;
}

export interface PendingCreditCardCompetenciaUpdate {
  id: string;
  competencia: string;
  cartaoNome?: string;
}

/**
 * Recalculates invoice due competence (`competencia`) for all pending (`conciliado === 'pendente'`)
 * credit card entries after credit cards are added, edited, or reconfigured in Settings.
 */
export function recalculatePendingCreditLancamentosForCards(
  lancamentos: ReadonlyArray<Lancamento>,
  prevCards: CreditCardConfig[],
  nextCards: CreditCardConfig[]
): PendingCreditCardCompetenciaUpdate[] {
  if (!nextCards || nextCards.length === 0) return [];
  const updates: PendingCreditCardCompetenciaUpdate[] = [];

  for (const item of lancamentos) {
    if (item.tipo === 'receita' || item.formaPagamento !== 'Crédito') continue;
    if (item.conciliado !== 'pendente') continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.dataCompra || '')) continue;

    // Resolve card in updated config: first by ID, then by previous/next name, then default fallback
    let targetCard: CreditCardConfig | null = null;
    if (item.cartaoId) {
      targetCard = nextCards.find((c) => c.id === item.cartaoId) || null;
    }
    if (!targetCard && item.cartaoNome) {
      const prevMatch = prevCards.find(
        (c) => normalizeSearchToken(c.nome) === normalizeSearchToken(item.cartaoNome || '')
      );
      if (prevMatch) {
        targetCard = nextCards.find((c) => c.id === prevMatch.id) || null;
      }
      if (!targetCard) {
        targetCard = resolveCreditCard(nextCards, { cartaoNome: item.cartaoNome });
      }
    }
    if (!targetCard) {
      targetCard = getDefaultCreditCard(nextCards);
    }
    if (!targetCard) continue;

    const baseDue = calculateCreditCardCompetencia(item.dataCompra, targetCard);
    const totalParcelas = Math.max(1, Number(item.totalParcelas) || 1);
    const parcelaAtual = Math.max(1, Number(item.parcelaAtual) || 1);
    const startParcela =
      typeof item.parcelaInicial === 'number' &&
      Number.isFinite(item.parcelaInicial) &&
      item.parcelaInicial >= 1
        ? Math.floor(item.parcelaInicial)
        : 1;
    const installmentOffset =
      totalParcelas > 1 ? Math.max(0, parcelaAtual - startParcela) : 0;
    const nextCompetencia = addMonthsToCompetencia(baseDue, installmentOffset);

    const renamed =
      item.cartaoId === targetCard.id &&
      item.cartaoNome !== targetCard.nome &&
      Boolean(targetCard.nome);

    if (nextCompetencia !== item.competencia || renamed) {
      updates.push({
        id: item.id,
        competencia: nextCompetencia,
        ...(renamed ? { cartaoNome: targetCard.nome } : {}),
      });
    }
  }

  return updates;
}

export function computeDashboardMetrics(
  lancamentos: Lancamento[],
  competencia: string,
  selectedCategory: string | null = null,
  viewMode: ViewMode = 'caixa',
  creditCards: CreditCardConfig[] = []
): DashboardMetrics {
  const rawMonthItems = lancamentos.filter(
    (l) => getLancamentoPeriodMonth(l, viewMode, creditCards) === competencia
  );
  const monthItems = rawMonthItems.filter((l) => isLancamentoIncludedInTotals(l, viewMode));
  const prevComp = addMonthsToCompetencia(competencia, -1);
  const prevItems = lancamentos.filter(
    (l) =>
      getLancamentoPeriodMonth(l, viewMode, creditCards) === prevComp &&
      isLancamentoIncludedInTotals(l, viewMode)
  );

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
  const monthEmAnaliseDespesas = rawMonthItems.filter(
    (l) => l.conciliado === 'em_analise' && l.tipo !== 'receita'
  );
  const emAnaliseCount = rawMonthItems.filter((l) => l.conciliado === 'em_analise').length;
  const emAnaliseTotal = roundCents(
    monthEmAnaliseDespesas.reduce((sum, item) => sum + item.valor, 0)
  );
  const estornadoCount = rawMonthItems.filter((l) => l.conciliado === 'estornado').length;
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
      (l) =>
        getLancamentoPeriodMonth(l, viewMode, creditCards) === targetComp &&
        isLancamentoIncludedInTotals(l, viewMode) &&
        l.tipo !== 'receita' &&
        l.totalParcelas > 1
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
    emAnaliseCount,
    emAnaliseTotal,
    estornadoCount,
    totalParceladoNoMes,
    byCategory,
    receitasByCategory,
    bySubcategory,
    merchantRanking,
    recurringComparison,
    upcomingInstallments,
  };
}

export function getDaysInCompetencia(competencia: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!match) return 30;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Date(year, month, 0).getDate();
}

export type PaymentMethodBucket =
  | 'Crédito'
  | 'Pix'
  | 'Débito'
  | 'Dinheiro'
  | 'Boleto/Transferência';

export interface PaymentMethodSummary {
  forma: PaymentMethodBucket;
  total: number;
  count: number;
  percentage: number;
  color: string;
}

const PAYMENT_METHOD_COLORS: Record<PaymentMethodBucket, string> = {
  Crédito: '#0F766E',
  Pix: '#0284C7',
  Débito: '#D97706',
  Dinheiro: '#059669',
  'Boleto/Transferência': '#6366F1',
};

function normalizePaymentBucket(forma: FormaPagamento | string): PaymentMethodBucket {
  if (forma === 'Crédito') return 'Crédito';
  if (forma === 'Pix') return 'Pix';
  if (forma === 'Débito') return 'Débito';
  if (forma === 'Dinheiro') return 'Dinheiro';
  return 'Boleto/Transferência';
}

export function computePaymentMethodBreakdown(
  lancamentos: Lancamento[],
  competencia: string,
  viewMode: ViewMode = 'caixa',
  creditCards: CreditCardConfig[] = []
): PaymentMethodSummary[] {
  const monthDespesas = lancamentos.filter(
    (l) =>
      getLancamentoPeriodMonth(l, viewMode, creditCards) === competencia &&
      isLancamentoIncludedInTotals(l, viewMode) &&
      l.tipo !== 'receita'
  );
  const totalDespesas = roundCents(monthDespesas.reduce((sum, item) => sum + item.valor, 0));

  const map = new Map<PaymentMethodBucket, { total: number; count: number }>();
  for (const item of monthDespesas) {
    const bucket = normalizePaymentBucket(item.formaPagamento);
    const curr = map.get(bucket) || { total: 0, count: 0 };
    curr.total = roundCents(curr.total + item.valor);
    curr.count += 1;
    map.set(bucket, curr);
  }

  return Array.from(map.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .map(([forma, stats]) => ({
      forma,
      total: stats.total,
      count: stats.count,
      percentage: totalDespesas > 0 ? roundCents((stats.total / totalDespesas) * 100) : 0,
      color: PAYMENT_METHOD_COLORS[forma],
    }));
}

export interface DailySpendingPacePoint {
  dia: number;
  label: string;
  atualAcumulado: number;
  anteriorAcumulado: number;
  atualDia: number;
  anteriorDia: number;
}

export interface DailySpendingPaceResult {
  points: DailySpendingPacePoint[];
  totalAtual: number;
  totalAnterior: number;
  competenciaAnterior: string;
  diferenca: number;
}

function extractClampedDay(isoDate: string, maxDay: number): number {
  const match = /^\d{4}-\d{2}-(\d{2})$/.exec(isoDate || '');
  const day = match ? Number(match[1]) : 1;
  return Math.max(1, Math.min(maxDay, Number.isFinite(day) ? day : 1));
}

export function computeDailySpendingPace(
  lancamentos: Lancamento[],
  competencia: string,
  viewMode: ViewMode = 'caixa',
  creditCards: CreditCardConfig[] = []
): DailySpendingPaceResult {
  const prevComp = addMonthsToCompetencia(competencia, -1);
  const daysInCurrent = getDaysInCompetencia(competencia);
  const daysInPrev = getDaysInCompetencia(prevComp);

  const currentDaily = new Array<number>(daysInCurrent + 1).fill(0);
  const prevDaily = new Array<number>(daysInCurrent + 1).fill(0);

  for (const item of lancamentos) {
    if (item.tipo === 'receita') continue;
    if (!isLancamentoIncludedInTotals(item, viewMode)) continue;
    const periodMonth = getLancamentoPeriodMonth(item, viewMode, creditCards);
    if (periodMonth === competencia) {
      const day = extractClampedDay(item.dataCompra, daysInCurrent);
      currentDaily[day] = roundCents(currentDaily[day] + item.valor);
    } else if (periodMonth === prevComp) {
      const rawDay = extractClampedDay(item.dataCompra, daysInPrev);
      const mappedDay = Math.min(rawDay, daysInCurrent);
      prevDaily[mappedDay] = roundCents(prevDaily[mappedDay] + item.valor);
    }
  }

  const points: DailySpendingPacePoint[] = [];
  let runningCurrent = 0;
  let runningPrev = 0;

  for (let dia = 1; dia <= daysInCurrent; dia++) {
    runningCurrent = roundCents(runningCurrent + currentDaily[dia]);
    runningPrev = roundCents(runningPrev + prevDaily[dia]);
    points.push({
      dia,
      label: String(dia).padStart(2, '0'),
      atualAcumulado: runningCurrent,
      anteriorAcumulado: runningPrev,
      atualDia: currentDaily[dia],
      anteriorDia: prevDaily[dia],
    });
  }

  return {
    points,
    totalAtual: runningCurrent,
    totalAnterior: runningPrev,
    competenciaAnterior: prevComp,
    diferenca: roundCents(runningCurrent - runningPrev),
  };
}

export function getAvailableCompetencias(
  lancamentos: Lancamento[],
  viewMode: ViewMode = 'caixa',
  creditCards: CreditCardConfig[] = []
): string[] {
  const set = new Set<string>();
  for (const item of lancamentos) {
    const period = getLancamentoPeriodMonth(item, viewMode, creditCards);
    if (/^\d{4}-\d{2}$/.test(period)) {
      set.add(period);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export interface MonthlyEvolutionPoint {
  competencia: string;
  label: string;
  fullLabel: string;
  recebido: number;
  custo: number;
  saldo: number;
  receitasCount: number;
  despesasCount: number;
}

export function computeMonthlyEvolution(
  lancamentos: Lancamento[],
  selectedCompetencias: string[],
  viewMode: ViewMode = 'caixa',
  creditCards: CreditCardConfig[] = []
): MonthlyEvolutionPoint[] {
  const uniqueSorted = Array.from(
    new Set(selectedCompetencias.filter((c) => /^\d{4}-\d{2}$/.test(c)))
  ).sort((a, b) => a.localeCompare(b));

  return uniqueSorted.map((comp) => {
    let recebido = 0;
    let custo = 0;
    let receitasCount = 0;
    let despesasCount = 0;

    for (const item of lancamentos) {
      if (!isLancamentoIncludedInTotals(item, viewMode)) continue;
      if (getLancamentoPeriodMonth(item, viewMode, creditCards) !== comp) continue;
      if (item.tipo === 'receita') {
        recebido = roundCents(recebido + item.valor);
        receitasCount += 1;
      } else {
        custo = roundCents(custo + item.valor);
        despesasCount += 1;
      }
    }

    return {
      competencia: comp,
      label: formatCompetenciaShort(comp),
      fullLabel: formatCompetenciaLabel(comp),
      recebido,
      custo,
      saldo: roundCents(recebido - custo),
      receitasCount,
      despesasCount,
    };
  });
}

export interface CategoryVariationItem {
  categoria: string;
  color: string;
  valorAtual: number;
  valorReferencia: number;
  variacaoReais: number;
  variacaoPct: number | null; // null quando referencia === 0 e atual > 0
  status: 'reducao' | 'aumento' | 'estavel' | 'novo';
}

export function computeCategoryVariation(
  lancamentos: Lancamento[],
  currentComp: string,
  referenceComp: string,
  viewMode: ViewMode = 'caixa',
  creditCards: CreditCardConfig[] = []
): CategoryVariationItem[] {
  const currentMap = new Map<string, number>();
  const refMap = new Map<string, number>();

  for (const item of lancamentos) {
    if (item.tipo === 'receita') continue;
    if (!isLancamentoIncludedInTotals(item, viewMode)) continue;
    const cat = item.categoria || 'Outros';
    const period = getLancamentoPeriodMonth(item, viewMode, creditCards);
    if (period === currentComp) {
      currentMap.set(cat, roundCents((currentMap.get(cat) || 0) + item.valor));
    } else if (period === referenceComp) {
      refMap.set(cat, roundCents((refMap.get(cat) || 0) + item.valor));
    }
  }

  const allCategories = Array.from(new Set([...currentMap.keys(), ...refMap.keys()]));

  return allCategories
    .map((categoria, idx) => {
      const valorAtual = currentMap.get(categoria) || 0;
      const valorReferencia = refMap.get(categoria) || 0;
      const variacaoReais = roundCents(valorAtual - valorReferencia);

      let variacaoPct: number | null = 0;
      let status: CategoryVariationItem['status'] = 'estavel';

      if (valorReferencia === 0 && valorAtual > 0) {
        variacaoPct = null;
        status = 'novo';
      } else if (valorReferencia > 0) {
        variacaoPct = roundCents((variacaoReais / valorReferencia) * 100);
        if (variacaoReais < -0.01) {
          status = 'reducao';
        } else if (variacaoReais > 0.01) {
          status = 'aumento';
        } else {
          status = 'estavel';
        }
      }

      return {
        categoria,
        color: getCategoryColor(categoria, idx),
        valorAtual,
        valorReferencia,
        variacaoReais,
        variacaoPct,
        status,
      };
    })
    .sort((a, b) => Math.max(b.valorAtual, b.valorReferencia) - Math.max(a.valorAtual, a.valorReferencia));
}

export function filterLancamentosByOrigin(
  lancamentos: Lancamento[],
  originFilter: OriginFilterValue | undefined,
  creditCards: CreditCardConfig[] = [],
  bankAccounts: BankAccountConfig[] = []
): Lancamento[] {
  if (!originFilter || originFilter === 'todas') {
    return lancamentos;
  }

  if (originFilter.startsWith('account:')) {
    const accountId = originFilter.slice('account:'.length);
    const targetAccount = bankAccounts.find((a) => a.id === accountId);
    if (!targetAccount) return [];
    return lancamentos.filter((item) =>
      isBankAccountReconciliationItem(item, targetAccount, bankAccounts)
    );
  }

  if (originFilter.startsWith('card:')) {
    const cardId = originFilter.slice('card:'.length);
    const targetCard = creditCards.find((c) => c.id === cardId);
    if (!targetCard) return [];
    return lancamentos.filter((item) =>
      isCreditCardReconciliationItem(item, targetCard, creditCards)
    );
  }

  return lancamentos;
}

export interface LancamentoFilterOptions {
  competencia?: string | 'todos';
  viewMode?: ViewMode;
  creditCards?: CreditCardConfig[];
  bankAccounts?: BankAccountConfig[];
  originFilter?: OriginFilterValue;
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
  const mode: ViewMode = filters.viewMode ?? 'caixa';
  const cards = filters.creditCards ?? [];
  const accounts = filters.bankAccounts ?? [];

  const originScoped =
    filters.originFilter && filters.originFilter !== 'todas'
      ? filterLancamentosByOrigin(lancamentos, filters.originFilter, cards, accounts)
      : lancamentos;

  return originScoped
    .filter((item) => {
      if (
        filters.competencia &&
        filters.competencia !== 'todos' &&
        getLancamentoPeriodMonth(item, mode, cards) !== filters.competencia
      ) {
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
          item.cartaoNome || '',
          item.accountNome || '',
          item.descricaoExtrato || '',
          item.observacao || '',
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

export type ReconciliationDocType = 'conta' | 'cartao';

export interface ReconciliationInvoiceMapping {
  competenciaFatura: string;
  shiftsToNextMonth: boolean;
}

export interface PendingAccountOriginSummary {
  account: BankAccountConfig;
  count: number;
}

export interface PendingCardOriginSummary {
  card: CreditCardConfig;
  count: number;
  competenciaFatura: string;
  shiftsToNextMonth: boolean;
}

export interface PendingReconciliationOriginSummary {
  contaCount: number;
  accounts: PendingAccountOriginSummary[];
  cards: PendingCardOriginSummary[];
  unassignedCreditCount: number;
  totalPending: number;
}

/**
 * Determines which credit card invoice due month (competência / Caixa) corresponds
 * to a given reference spending month on the Reconciliation screen:
 * - If diaVencimento < diaFechamento -> invoice closes at the end of reference month and is due next month (+1).
 * - If diaVencimento >= diaFechamento -> invoice closes and is due within the same month (+0).
 * - Fallback when diaVencimento is missing: shifts to next month if diaFechamento >= 20, else same month.
 */
export function getReconciliationInvoiceCompetencia(
  referenceCompetencia: string,
  card: Partial<Pick<CreditCardConfig, 'diaFechamento' | 'diaVencimento'>> | null | undefined
): ReconciliationInvoiceMapping {
  if (!card) {
    return { competenciaFatura: referenceCompetencia, shiftsToNextMonth: false };
  }

  const due = Number(card.diaVencimento);
  const close = Number(card.diaFechamento);
  const hasDue = Number.isFinite(due) && due >= 1 && due <= 31;
  const hasClose = Number.isFinite(close) && close >= 1 && close <= 31;

  let shiftsToNextMonth = false;
  if (hasDue && hasClose) {
    shiftsToNextMonth = due < close;
  } else if (hasClose) {
    shiftsToNextMonth = close >= 20;
  }

  return {
    competenciaFatura: shiftsToNextMonth
      ? addMonthsToCompetencia(referenceCompetencia, 1)
      : referenceCompetencia,
    shiftsToNextMonth,
  };
}

/**
 * Returns true if the lancamento belongs to the checking account statement
 * (Pix, Débito, Dinheiro, Boleto, Transferência, or any Receita — excluding Crédito expenses).
 */
export function isAccountReconciliationItem(
  item: Pick<Lancamento, 'tipo' | 'formaPagamento'>
): boolean {
  if (item.tipo === 'receita') return true;
  return item.formaPagamento !== 'Crédito';
}

/**
 * Matches a credit card expense to a specific registered CreditCardConfig.
 * Supports matching by cartaoId, normalized cartaoNome, or falling back to the
 * default card for legacy credit entries without card metadata.
 */
export function isCreditCardReconciliationItem(
  item: Pick<Lancamento, 'tipo' | 'formaPagamento' | 'cartaoId' | 'cartaoNome'>,
  card: CreditCardConfig,
  allCards: CreditCardConfig[] = []
): boolean {
  if (item.tipo === 'receita' || item.formaPagamento !== 'Crédito') {
    return false;
  }

  if (item.cartaoId) {
    if (item.cartaoId === card.id) return true;
    if (allCards.some((c) => c.id === item.cartaoId)) return false;
  }

  if (item.cartaoNome && item.cartaoNome.trim()) {
    const itemCardNorm = normalizeSearchToken(item.cartaoNome);
    const targetNorm = normalizeSearchToken(card.nome);
    if (itemCardNorm === targetNorm) return true;
    if (allCards.some((c) => normalizeSearchToken(c.nome) === itemCardNorm)) {
      return false;
    }
  }

  // Legacy credit purchase without a matching registered card falls back to the default card
  const defaultCard = getDefaultCreditCard(allCards);
  return Boolean(defaultCard && defaultCard.id === card.id);
}

/**
 * Filters pending lancamentos for reconciliation scoped strictly to the selected target:
 * - 'conta': non-credit expenses + all receitas in `referenceCompetencia` (scoped to `accountId` when `bankAccounts` is provided).
 * - 'cartao': credit expenses of the selected card whose Caixa invoice competence matches
 *   the card's automatically mapped invoice month for `referenceCompetencia`.
 */
export function filterPendingForReconciliation(
  lancamentos: Lancamento[],
  referenceCompetencia: string,
  options: {
    docType: ReconciliationDocType;
    cardId?: string;
    creditCards: CreditCardConfig[];
    accountId?: string;
    bankAccounts?: BankAccountConfig[];
  }
): Lancamento[] {
  if (options.docType === 'conta') {
    const accountItems = lancamentos.filter(
      (l) =>
        l.competencia === referenceCompetencia &&
        l.conciliado === 'pendente' &&
        isAccountReconciliationItem(l)
    );

    const accounts = options.bankAccounts ?? [];
    if (accounts.length === 0) {
      return accountItems;
    }

    const targetAccount =
      (options.accountId && accounts.find((a) => a.id === options.accountId)) ||
      getDefaultBankAccount(accounts);
    if (!targetAccount) return accountItems;

    return accountItems.filter((l) =>
      isBankAccountReconciliationItem(l, targetAccount, accounts)
    );
  }

  const targetCard =
    (options.cardId && options.creditCards.find((c) => c.id === options.cardId)) ||
    getDefaultCreditCard(options.creditCards);

  if (!targetCard) {
    return lancamentos.filter(
      (l) =>
        l.competencia === referenceCompetencia &&
        l.conciliado === 'pendente' &&
        l.tipo !== 'receita' &&
        l.formaPagamento === 'Crédito'
    );
  }

  const { competenciaFatura } = getReconciliationInvoiceCompetencia(
    referenceCompetencia,
    targetCard
  );

  return lancamentos.filter(
    (l) =>
      getEffectiveCreditCardInvoiceCompetencia(l, options.creditCards) === competenciaFatura &&
      l.conciliado === 'pendente' &&
      isCreditCardReconciliationItem(l, targetCard, options.creditCards)
  );
}

/**
 * Computes pending counts for closing `referenceCompetencia` separated by origin:
 * - Each registered Bank Account (and aggregate `contaCount`).
 * - Each registered Credit Card: pending credit items in that card's automatically mapped
 *   invoice competence (same month or next month when diaVencimento < diaFechamento).
 */
export function computePendingReconciliationSummary(
  lancamentos: Lancamento[],
  referenceCompetencia: string,
  creditCards: CreditCardConfig[],
  bankAccounts: BankAccountConfig[] = []
): PendingReconciliationOriginSummary {
  const pendingAccountItems = lancamentos.filter(
    (l) =>
      l.competencia === referenceCompetencia &&
      l.conciliado === 'pendente' &&
      isAccountReconciliationItem(l)
  );
  const contaCount = pendingAccountItems.length;

  const accounts: PendingAccountOriginSummary[] = bankAccounts.map((account) => ({
    account,
    count: pendingAccountItems.filter((l) =>
      isBankAccountReconciliationItem(l, account, bankAccounts)
    ).length,
  }));

  const cards: PendingCardOriginSummary[] = creditCards.map((card) => {
    const { competenciaFatura, shiftsToNextMonth } = getReconciliationInvoiceCompetencia(
      referenceCompetencia,
      card
    );
    const count = lancamentos.filter(
      (l) =>
        getEffectiveCreditCardInvoiceCompetencia(l, creditCards) === competenciaFatura &&
        l.conciliado === 'pendente' &&
        isCreditCardReconciliationItem(l, card, creditCards)
    ).length;

    return {
      card,
      count,
      competenciaFatura,
      shiftsToNextMonth,
    };
  });

  const unassignedCreditCount =
    creditCards.length === 0
      ? lancamentos.filter(
          (l) =>
            l.competencia === referenceCompetencia &&
            l.conciliado === 'pendente' &&
            l.tipo !== 'receita' &&
            l.formaPagamento === 'Crédito'
        ).length
      : 0;

  const totalPending =
    contaCount +
    cards.reduce((sum, entry) => sum + entry.count, 0) +
    unassignedCreditCount;

  return {
    contaCount,
    accounts,
    cards,
    unassignedCreditCount,
    totalPending,
  };
}

export interface CrossAccountCandidate {
  statementLineId: string;
  lancamento: Lancamento;
  previousAccount: BankAccountConfig | null;
  valorAnterior: number;
  valorExtrato: number;
  ajusteCentavos: boolean;
  diferencaCentavos: number;
  confianca: 'alta' | 'media';
  motivo: string;
}

/**
 * Scans pending sight/income entries in OTHER registered bank accounts when a
 * statement line could not be matched in the currently selected account,
 * enabling a 1-click "Conciliar e mover para {selectedAccount}" correction.
 */
export function findCrossAccountMatchesForOnlyInStatement(
  onlyInStatement: StatementOnlyItem[],
  allLancamentos: Lancamento[],
  selectedAccount: BankAccountConfig | null | undefined,
  bankAccounts: BankAccountConfig[],
  excludeLancamentoIds: Set<string> = new Set()
): Record<string, CrossAccountCandidate> {
  if (!selectedAccount || !bankAccounts || bankAccounts.length <= 1) {
    return {};
  }

  const otherAccountPending = allLancamentos.filter((l) => {
    if (l.conciliado !== 'pendente') return false;
    if (excludeLancamentoIds.has(l.id)) return false;
    if (!isAccountReconciliationItem(l)) return false;
    const effective = getEffectiveBankAccountForLancamento(l, bankAccounts);
    return Boolean(effective && effective.id !== selectedAccount.id);
  });

  if (otherAccountPending.length === 0) return {};

  const matches: Record<string, CrossAccountCandidate> = {};
  const usedLancIds = new Set<string>();

  for (const onlyItem of onlyInStatement) {
    const stmtTipo: TipoLancamento = onlyItem.tipo === 'receita' ? 'receita' : 'despesa';
    const stmtVal = roundCents(onlyItem.valor);

    let best: {
      pending: Lancamento;
      score: number;
      absDiffCents: number;
      descCompatible: boolean;
    } | null = null;

    for (const pending of otherAccountPending) {
      if (usedLancIds.has(pending.id)) continue;
      const pendingTipo: TipoLancamento = pending.tipo === 'receita' ? 'receita' : 'despesa';
      if (pendingTipo !== stmtTipo) continue;
      if (!isWithinCentsTolerance(pending.valor, stmtVal, RECONCILIATION_CENTS_TOLERANCE)) {
        continue;
      }
      if (!dateOrCompetenciaCompatible(pending, onlyItem.dataCompra, onlyItem.competencia)) {
        continue;
      }

      const descCompatible = descriptionsAreCompatible(
        pending.estabelecimento,
        pending.detalhe,
        onlyItem.descricaoExtrato
      );
      const absDiffCents = Math.abs(getCentsDifference(pending.valor, stmtVal));
      const dateDist = isoDateDistanceDays(pending.dataCompra, onlyItem.dataCompra) ?? 15;

      if (!descCompatible && !(absDiffCents === 0 && dateDist <= 2)) {
        continue;
      }

      const score = (descCompatible ? 1000 : 200) - absDiffCents * 10 - dateDist;
      if (!best || score > best.score) {
        best = { pending, score, absDiffCents, descCompatible };
      }
    }

    if (best) {
      usedLancIds.add(best.pending.id);
      const diffCents = getCentsDifference(best.pending.valor, stmtVal);
      const ajusteCentavos = hasCentsRoundingDifference(
        best.pending.valor,
        stmtVal,
        RECONCILIATION_CENTS_TOLERANCE
      );
      const previousAccount = getEffectiveBankAccountForLancamento(best.pending, bankAccounts);
      const prevLabel = previousAccount?.nome || 'outra conta';
      matches[onlyItem.statementLineId] = {
        statementLineId: onlyItem.statementLineId,
        lancamento: best.pending,
        previousAccount,
        valorAnterior: roundCents(best.pending.valor),
        valorExtrato: stmtVal,
        ajusteCentavos,
        diferencaCentavos: diffCents,
        confianca: best.descCompatible && !ajusteCentavos ? 'alta' : 'media',
        motivo: `Encontrado na conta ${prevLabel} com valor e data compatíveis`,
      };
    }
  }

  return matches;
}

/**
 * Builds a clean, ready-to-paste bank dispute message in pt-BR for items under analysis.
 */
export function buildBankDisputeMessage(
  item: Pick<
    Lancamento,
    | 'dataCompra'
    | 'valor'
    | 'descricaoExtrato'
    | 'estabelecimento'
    | 'formaPagamento'
    | 'cartaoNome'
    | 'accountNome'
    | 'observacao'
  >
): string {
  const origem =
    item.formaPagamento === 'Crédito' && item.cartaoNome
      ? `cartão ${item.cartaoNome}`
      : item.accountNome
      ? `${item.formaPagamento} · ${item.accountNome}`
      : item.formaPagamento;
  const descricao = item.descricaoExtrato || item.estabelecimento;
  const parts = [
    `Olá, não reconheço o lançamento "${descricao}" no valor de ${formatBRL(item.valor)}, registrado em ${formatDateBR(item.dataCompra)} (${origem}).`,
    'Solicito a contestação e análise para estorno.',
  ];
  if (item.observacao && item.observacao.trim()) {
    parts.push(`Referência: ${item.observacao.trim()}.`);
  }
  return parts.join(' ');
}

export function getInvoicePaymentDocId(cardId: string, competencia: string): string {
  return `${cardId}_${competencia}`;
}

export function suggestInvoiceCompetenciaFromDate(
  isoDate: string,
  fallbackCompetencia = getCurrentCompetencia()
): string {
  if (typeof isoDate === 'string' && /^\d{4}-\d{2}/.test(isoDate)) {
    return isoDate.slice(0, 7);
  }
  return fallbackCompetencia;
}

const GENERIC_CARD_TIER_TOKENS = new Set([
  'cartao',
  'credito',
  'black',
  'platinum',
  'gold',
  'infinite',
  'signature',
  'ultravioleta',
  'nanquim',
  'visa',
  'mastercard',
  'master',
  'elo',
  'amex',
  'de',
  'do',
  'da',
]);

const CARD_PAYMENT_PHRASE_REGEX =
  /\b(fatura|pgto\s*cartao|pagamento\s*cartao|pagto\s*cartao|pag\s*cartao|pgto\s*fatura|pagamento\s*fatura|pagto\s*fatura|cartao\s*credito|cartao\s*de\s*credito|boleto\s*cartao|deb\s*aut\s*cartao)\b/i;

export interface CardPaymentSuggestion {
  isSuggested: boolean;
  suggestedCardId: string | null;
}

/**
 * Detects whether a bank checking-account statement description looks like a
 * credit card invoice payment (e.g., FATURA, PGTO CARTAO, PAGAMENTO CARTAO,
 * or contains a registered card name such as C6, XP, Nubank, Itaú).
 */
export function detectCardPaymentSuggestion(
  descricaoExtrato: string,
  creditCards: CreditCardConfig[] = []
): CardPaymentSuggestion {
  const normalized = normalizeSearchToken(descricaoExtrato || '');
  const descTokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  const descTokenSet = new Set(descTokens);
  const compactDesc = descTokens.join('');

  const hasPhraseKeyword = CARD_PAYMENT_PHRASE_REGEX.test(normalized);
  const hasCartaoAndPayment =
    descTokenSet.has('cartao') &&
    (descTokenSet.has('pgto') ||
      descTokenSet.has('pag') ||
      descTokenSet.has('pagto') ||
      descTokenSet.has('pagamento') ||
      descTokenSet.has('deb') ||
      descTokenSet.has('debito') ||
      descTokenSet.has('liq') ||
      descTokenSet.has('quitacao'));

  let bestCard: { card: CreditCardConfig; score: number } | null = null;

  for (const card of creditCards) {
    const cardNorm = normalizeSearchToken(card.nome);
    const allCardTokens = cardNorm.split(/[^a-z0-9]+/).filter(Boolean);
    const brandTokens = allCardTokens.filter((t) => !GENERIC_CARD_TIER_TOKENS.has(t));
    const tokensToCheck = brandTokens.length > 0 ? brandTokens : allCardTokens;
    const compactCard = allCardTokens.join('');

    let score = 0;
    if (compactCard.length >= 4 && compactDesc.includes(compactCard)) {
      score = 100 + compactCard.length;
    } else {
      let matchedCount = 0;
      for (const tok of tokensToCheck) {
        if (tok.length >= 2 && descTokenSet.has(tok)) {
          matchedCount += 1;
        }
      }
      if (matchedCount > 0) {
        score = matchedCount * 20 + compactCard.length;
      }
    }

    if (score > 0 && (!bestCard || score > bestCard.score)) {
      bestCard = { card, score };
    }
  }

  const isSuggested = hasPhraseKeyword || hasCartaoAndPayment || bestCard !== null;
  const fallbackCard = getDefaultCreditCard(creditCards) || creditCards[0] || null;
  const suggestedCardId = bestCard ? bestCard.card.id : fallbackCard?.id || null;

  return {
    isSuggested,
    suggestedCardId,
  };
}

/**
 * Merges a new invoice payment onto an existing InvoicePaymentRecord (supporting
 * cumulative partial payments on the same card + invoice due month without
 * duplicating any expense lancamentos).
 */
export function mergeInvoicePaymentRecord(
  existing: InvoicePaymentRecord | null | undefined,
  params: {
    card: Pick<CreditCardConfig, 'id' | 'nome'>;
    competencia: string;
    valor: number;
    dataPagamento: string;
    descricaoExtrato: string;
    paymentId?: string;
    registradoEm?: string;
  }
): InvoicePaymentRecord {
  const nowIso = params.registradoEm || new Date().toISOString();
  const cleanValor = Math.abs(roundCents(Number(params.valor) || 0));
  const newEntry: InvoicePaymentEntry = {
    id:
      params.paymentId ||
      `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    valor: cleanValor,
    dataPagamento: params.dataPagamento,
    descricaoExtrato: params.descricaoExtrato.trim(),
    registradoEm: nowIso,
  };

  let prevEntries: InvoicePaymentEntry[] = [];
  if (existing) {
    if (Array.isArray(existing.pagamentos) && existing.pagamentos.length > 0) {
      prevEntries = existing.pagamentos;
    } else if (existing.valorPago > 0) {
      prevEntries = [
        {
          id: 'pay_legacy_1',
          valor: roundCents(existing.valorPago),
          dataPagamento: existing.dataPagamento || params.dataPagamento,
          descricaoExtrato: existing.descricaoExtrato || 'Pagamento registrado',
          registradoEm: existing.updatedAt || nowIso,
        },
      ];
    }
  }

  const pagamentos = [...prevEntries, newEntry];
  const valorPago = roundCents(pagamentos.reduce((sum, p) => sum + p.valor, 0));

  const latestDate =
    existing?.dataPagamento && existing.dataPagamento > params.dataPagamento
      ? existing.dataPagamento
      : params.dataPagamento;

  return {
    id: getInvoicePaymentDocId(params.card.id, params.competencia),
    cardId: params.card.id,
    cardNome: params.card.nome,
    competencia: params.competencia,
    valorPago,
    dataPagamento: latestDate,
    descricaoExtrato: params.descricaoExtrato.trim(),
    pagamentos,
    updatedAt: nowIso,
  };
}

/**
 * Removes a single partial payment entry from an InvoicePaymentRecord.
 * Returns null when no payments remain so the record can be deleted cleanly.
 */
export function removeInvoicePaymentEntry(
  existing: InvoicePaymentRecord,
  entryId: string
): InvoicePaymentRecord | null {
  const remaining = (existing.pagamentos || []).filter((p) => p.id !== entryId);
  if (remaining.length === 0) return null;
  const valorPago = roundCents(remaining.reduce((sum, p) => sum + p.valor, 0));
  if (valorPago <= 0) return null;
  const latest = remaining.reduce((acc, cur) =>
    cur.dataPagamento >= acc.dataPagamento ? cur : acc
  );
  return {
    ...existing,
    valorPago,
    dataPagamento: latest.dataPagamento,
    descricaoExtrato: latest.descricaoExtrato,
    pagamentos: remaining,
    updatedAt: new Date().toISOString(),
  };
}

export function computeCardInvoiceSummary(params: {
  lancamentos: Lancamento[];
  card: CreditCardConfig;
  allCards: CreditCardConfig[];
  competencia: string;
  invoicePayments: InvoicePaymentRecord[];
}): InvoiceCardSummary {
  const { lancamentos, card, allCards, competencia, invoicePayments } = params;

  let totalFatura = 0;
  let lancamentosCount = 0;

  for (const item of lancamentos) {
    if (getEffectiveCreditCardInvoiceCompetencia(item, allCards) !== competencia) continue;
    if (!isLancamentoIncludedInTotals(item, 'caixa')) continue;
    if (!isCreditCardReconciliationItem(item, card, allCards)) continue;
    totalFatura = roundCents(totalFatura + item.valor);
    lancamentosCount += 1;
  }

  const docId = getInvoicePaymentDocId(card.id, competencia);
  const paymentRecord =
    invoicePayments.find(
      (p) => p.id === docId || (p.cardId === card.id && p.competencia === competencia)
    ) || null;

  const valorPago = roundCents(paymentRecord?.valorPago || 0);

  let status: InvoiceStatus = 'em_aberto';
  let restante = totalFatura;

  if (valorPago > 0) {
    if (totalFatura <= 0 || valorPago >= totalFatura - RECONCILIATION_CENTS_TOLERANCE) {
      status = 'paga';
      restante = 0;
    } else {
      status = 'parcial';
      restante = Math.max(0, roundCents(totalFatura - valorPago));
    }
  }

  return {
    card,
    competencia,
    totalFatura,
    valorPago,
    restante,
    status,
    lancamentosCount,
    paymentRecord,
  };
}

export function computeMonthInvoicesSummary(
  lancamentos: Lancamento[],
  creditCards: CreditCardConfig[],
  competencia: string,
  invoicePayments: InvoicePaymentRecord[]
): InvoiceCardSummary[] {
  return creditCards.map((card) =>
    computeCardInvoiceSummary({
      lancamentos,
      card,
      allCards: creditCards,
      competencia,
      invoicePayments,
    })
  );
}

const INTERNAL_TRANSFER_PHRASE_REGEX =
  /\b(mesma\s*titularidade|transf(?:erencia)?\s*entre\s*contas|entre\s*contas|conta\s*propria|aplicacao|resgate|cdb|rdb|poupanca|pix\s*mesmo\s*cpf|ted\s*mesma\s*tit|doc\s*mesma\s*tit)\b/i;

const TRANSFER_MOVEMENT_KEYWORD_REGEX =
  /\b(pix|ted|doc|transf|transferencia|enviado|enviada|recebido|recebida|deposito|resgate|aplicacao|conta)\b/i;

export interface InternalTransferSuggestion {
  isSuggested: boolean;
  suggestedCounterpartAccountId: string | null;
}

/**
 * Detects whether a checking-account statement line looks like an internal transfer
 * between own bank accounts (e.g., MESMA TITULARIDADE, TRANSF ENTRE CONTAS, APLICACAO,
 * RESGATE, CDB, POUPANCA, another registered bank account name, or user's own name).
 */
export function detectInternalTransferSuggestion(
  descricaoExtrato: string,
  bankAccounts: BankAccountConfig[] = [],
  selectedAccountId?: string | null,
  userDisplayName?: string | null
): InternalTransferSuggestion {
  const normalized = normalizeSearchToken(descricaoExtrato || '');
  const descTokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  const descTokenSet = new Set(descTokens);

  const hasExplicitPhrase = INTERNAL_TRANSFER_PHRASE_REGEX.test(normalized);

  // Never override explicit card invoice payment phrases unless explicit internal-transfer phrase exists
  if (CARD_PAYMENT_PHRASE_REGEX.test(normalized) && !hasExplicitPhrase) {
    return {
      isSuggested: false,
      suggestedCounterpartAccountId: null,
    };
  }

  const otherAccounts = bankAccounts.filter((a) => a.id !== selectedAccountId);
  const hasTransferKeyword = TRANSFER_MOVEMENT_KEYWORD_REGEX.test(normalized);

  let matchedCounterpart: BankAccountConfig | null = null;
  for (const acc of otherAccounts) {
    if (textMentionsBankAccount(normalized, acc.nome)) {
      matchedCounterpart = acc;
      break;
    }
  }

  let matchesUserName = false;
  if (userDisplayName && userDisplayName.trim()) {
    const userTokens = normalizeSearchToken(userDisplayName)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !GENERIC_BANK_ACCOUNT_TOKENS.has(t));
    const hits = userTokens.filter((t) => descTokenSet.has(t));
    if (
      (userTokens.length >= 2 && hits.length >= 2) ||
      (userTokens.length === 1 && hits.length === 1 && hasTransferKeyword)
    ) {
      matchesUserName = true;
    }
  }

  const isSuggested =
    hasExplicitPhrase ||
    matchesUserName ||
    Boolean(matchedCounterpart && (hasTransferKeyword || hasExplicitPhrase));

  const fallbackCounterpart = otherAccounts[0] || null;
  return {
    isSuggested,
    suggestedCounterpartAccountId:
      matchedCounterpart?.id || (isSuggested ? fallbackCounterpart?.id || null : null),
  };
}



