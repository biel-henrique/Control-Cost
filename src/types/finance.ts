export type TipoLancamento = 'despesa' | 'receita';

export type FormaPagamento =
  | 'Crédito'
  | 'Débito'
  | 'Pix'
  | 'Dinheiro'
  | 'Boleto'
  | 'Transferência';

export type ConciliacaoStatus =
  | 'pendente'
  | 'conciliado'
  | 'so_extrato'
  | 'em_analise'
  | 'estornado';

export type ViewMode = 'consumo' | 'caixa';

export interface Lancamento {
  id: string;
  tipo: TipoLancamento;
  dataCompra: string; // YYYY-MM-DD
  competencia: string; // YYYY-MM
  estabelecimento: string; // Estabelecimento ou Origem/Pagador (para recebimentos)
  detalhe: string;
  categoria: string;
  subcategoria: string;
  formaPagamento: FormaPagamento;
  cartaoId?: string;
  cartaoNome?: string;
  accountId?: string;
  accountNome?: string;
  parcelaAtual: number;
  parcelaInicial?: number;
  totalParcelas: number;
  valor: number; // valor absoluto positivo em R$
  recorrente: boolean;
  conciliado: ConciliacaoStatus;
  descricaoExtrato?: string;
  observacao?: string;
  grupoParcelamentoId?: string;
  criadoEm: string;
}

export interface ParsedExpenseDraft {
  tipo: TipoLancamento;
  dataCompra: string;
  competencia: string;
  estabelecimento: string;
  detalhe: string;
  categoria: string;
  subcategoria: string;
  formaPagamento: FormaPagamento;
  cartaoId?: string;
  cartaoNome?: string;
  accountId?: string;
  accountNome?: string;
  parcelaAtual: number;
  totalParcelas: number;
  valor: number;
  recorrente: boolean;
  conciliado: ConciliacaoStatus;
  valorEhTotal?: boolean;
}

export interface CreditCardConfig {
  id: string;
  nome: string;
  diaFechamento: number; // 1..31
  diaVencimento: number; // 1..31
  padrao: boolean;
}

export interface UserCardsConfig {
  cards: CreditCardConfig[];
  updatedAt: string;
}

export interface BankAccountConfig {
  id: string;
  nome: string;
  cor: string;
  padrao: boolean;
}

export interface AccountTransferRecord {
  id: string;
  competencia: string; // YYYY-MM
  data: string; // YYYY-MM-DD
  valor: number;
  tipoMovimento: 'saida' | 'entrada';
  origemAccountId: string;
  origemAccountNome: string;
  destinoAccountId?: string;
  destinoAccountNome?: string;
  descricaoExtrato: string;
  criadoEm: string;
}

export type OriginFilterValue = 'todas' | `account:${string}` | `card:${string}`;

export const BANK_ACCOUNT_COLORS = [
  { label: 'Verde Petróleo', hex: '#0F766E' },
  { label: 'Laranja', hex: '#EA580C' },
  { label: 'Roxo', hex: '#7C3AED' },
  { label: 'Grafite', hex: '#334155' },
  { label: 'Azul', hex: '#0284C7' },
  { label: 'Esmeralda', hex: '#059669' },
  { label: 'Carmim', hex: '#E11D48' },
  { label: 'Âmbar', hex: '#D97706' },
] as const;

export interface BankStatementLine {
  id: string;
  tipo: TipoLancamento;
  data: string; // YYYY-MM-DD
  descricaoExtrato: string;
  valor: number; // valor positivo em R$
  parcela?: string; // ex.: "2/3"
  rawLine: string;
}

export interface ReconciliationMatch {
  statementLineId: string;
  lancamentoId: string;
  tipo: TipoLancamento;
  descricaoExtrato: string;
  dataExtrato: string;
  valorExtrato: number;
  valorAnterior?: number;
  ajusteCentavos?: boolean;
  diferencaCentavos?: number;
  confianca: 'alta' | 'media';
  motivo: string;
  crossAccountCorrected?: boolean;
  previousAccountId?: string;
  previousAccountNome?: string;
  targetAccountId?: string;
  targetAccountNome?: string;
}

export interface ReconciliationUpdateItem {
  id: string;
  descricaoExtrato: string;
  valorAjustado?: number;
  accountId?: string;
  accountNome?: string;
}

export interface StatementOnlyItem {
  statementLineId: string;
  tipo: TipoLancamento;
  dataCompra: string;
  competencia: string;
  descricaoExtrato: string;
  estabelecimento: string;
  detalhe: string;
  categoria: string;
  subcategoria: string;
  formaPagamento: FormaPagamento;
  valor: number;
  recorrente: boolean;
}

export interface ReconciliationResult {
  matched: ReconciliationMatch[];
  onlyInStatement: StatementOnlyItem[];
}

export interface UserApiConfig {
  geminiApiKey: string;
  updatedAt: string;
}

export interface UserDisplayPreferences {
  showCaixaMode: boolean;
  updatedAt: string;
}

export type InvoiceStatus = 'paga' | 'parcial' | 'em_aberto';

export interface InvoicePaymentEntry {
  id: string;
  valor: number;
  dataPagamento: string; // YYYY-MM-DD
  descricaoExtrato: string;
  registradoEm: string; // ISO
}

export interface InvoicePaymentRecord {
  id: string; // `${cardId}_${competencia}`
  cardId: string;
  cardNome: string;
  competencia: string; // YYYY-MM (vencimento da fatura)
  valorPago: number;
  dataPagamento: string;
  descricaoExtrato: string;
  pagamentos: InvoicePaymentEntry[];
  updatedAt: string;
}

export interface InvoiceCardSummary {
  card: CreditCardConfig;
  competencia: string;
  totalFatura: number;
  valorPago: number;
  restante: number;
  status: InvoiceStatus;
  lancamentosCount: number;
  paymentRecord: InvoicePaymentRecord | null;
}

export const FORMAS_PAGAMENTO: FormaPagamento[] = [
  'Crédito',
  'Débito',
  'Pix',
  'Dinheiro',
  'Boleto',
  'Transferência',
];

export const CATEGORIAS_TAXONOMY: Record<string, string[]> = {
  Alimentação: ['Restaurantes', 'Supermercado', 'Delivery', 'Café & Padaria', 'Mercado'],
  Streaming: ['Vídeo', 'Música', 'Jogos', 'Nuvem & Apps'],
  Compras: ['Vestuário & Calçados', 'Eletrônicos', 'Casa & Decoração', 'Presentes', 'Marketplace'],
  Transporte: ['App de Mobilidade', 'Combustível', 'Transporte Público', 'Estacionamento', 'Manutenção'],
  Moradia: ['Aluguel & Condomínio', 'Energia & Água', 'Internet & Telefone', 'Manutenção Residencial'],
  Saúde: ['Farmácia', 'Consultas & Exames', 'Plano de Saúde', 'Academia & Bem-estar'],
  Lazer: ['Cinema & Eventos', 'Viagens', 'Bares & Cafés', 'Hobbies'],
  Educação: ['Cursos', 'Livros', 'Mensalidade', 'Ferramentas'],
  Serviços: ['Assinaturas', 'Bancários', 'Cuidados Pessoais', 'Pet'],
  Outros: ['Diversos', 'Imprevistos'],
};

export const CATEGORIAS_RECEITA_TAXONOMY: Record<string, string[]> = {
  Salário: ['Salário Mensal', 'Adiantamento', '13º Salário', 'Bônus & PLR', 'Férias'],
  'Pix Recebido': ['Transferência Pessoal', 'Reembolso', 'Rateio', 'Serviço Avulso'],
  'Freelance & Serviços': ['Consultoria', 'Projeto', 'Comissão', 'Vendas'],
  Investimentos: ['Dividendos', 'Rendimentos', 'Juros', 'Resgate'],
  'Outras Entradas': ['Cashback', 'Estorno', 'Presente', 'Diversos'],
};

export const CATEGORIAS_LIST = Object.keys(CATEGORIAS_TAXONOMY);
export const CATEGORIAS_RECEITA_LIST = Object.keys(CATEGORIAS_RECEITA_TAXONOMY);
export const ALL_CATEGORIAS_LIST = [...CATEGORIAS_LIST, ...CATEGORIAS_RECEITA_LIST];

export function getCategoriesForTipo(tipo: TipoLancamento): string[] {
  return tipo === 'receita' ? CATEGORIAS_RECEITA_LIST : CATEGORIAS_LIST;
}

export function getSubcategoriesFor(tipo: TipoLancamento, categoria: string): string[] {
  const map = tipo === 'receita' ? CATEGORIAS_RECEITA_TAXONOMY : CATEGORIAS_TAXONOMY;
  return map[categoria] || ['Diversos'];
}

export const CATEGORY_COLORS: Record<string, string> = {
  Alimentação: '#0F766E',
  Streaming: '#2563EB',
  Compras: '#D97706',
  Transporte: '#0891B2',
  Moradia: '#4F46E5',
  Saúde: '#059669',
  Lazer: '#E11D48',
  Educação: '#7C3AED',
  Serviços: '#475569',
  Outros: '#64748B',
  Salário: '#059669',
  'Pix Recebido': '#0D9488',
  'Freelance & Serviços': '#0284C7',
  Investimentos: '#4F46E5',
  'Outras Entradas': '#10B981',
};

export function getCategoryColor(categoria: string, index = 0): string {
  if (CATEGORY_COLORS[categoria]) return CATEGORY_COLORS[categoria];
  const fallback = ['#0F766E', '#2563EB', '#D97706', '#059669', '#E11D48', '#4F46E5', '#0891B2'];
  return fallback[index % fallback.length];
}
