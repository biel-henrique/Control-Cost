import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BANK_ACCOUNT_COLORS,
  type AccountTransferRecord,
  type BankAccountConfig,
  type CreditCardConfig,
  type InvoicePaymentEntry,
  type InvoicePaymentRecord,
  type Lancamento,
  type ReconciliationUpdateItem,
  type UserApiConfig,
  type UserCardsConfig,
  type UserDisplayPreferences,
} from '../types/finance';
import {
  getInvoicePaymentDocId,
  mergeInvoicePaymentRecord,
  removeInvoicePaymentEntry,
  type PendingCreditCardCompetenciaUpdate,
} from '../utils/finance';

export const firebaseConfig = {
  apiKey: "AIzaSyAprPNXC7Ne26v9pETNVHD6ShCNzJQJsAM",
  authDomain: "control-cost-74148.firebaseapp.com",
  projectId: "control-cost-74148",
  storageBucket: "control-cost-74148.firebasestorage.app",
  messagingSenderId: "799503151228",
  appId: "1:799503151228:web:f4d8c4d61c7b9916d099f9",
  measurementId: "G-RWKGMKNH2Y",
};

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const db = getFirestore(app);

function sanitizeForFirestore<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean;
}

export function subscribeUserLancamentos(
  uid: string,
  onData: (items: Lancamento[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, 'users', uid, 'lancamentos');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: Lancamento[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          tipo: data.tipo === 'receita' ? 'receita' : 'despesa',
          dataCompra: String(data.dataCompra || ''),
          competencia: String(data.competencia || ''),
          estabelecimento: String(data.estabelecimento || ''),
          detalhe: String(data.detalhe || ''),
          categoria: String(data.categoria || 'Outros'),
          subcategoria: String(data.subcategoria || 'Diversos'),
          formaPagamento: data.formaPagamento || 'Crédito',
          cartaoId: data.cartaoId ? String(data.cartaoId) : undefined,
          cartaoNome: data.cartaoNome ? String(data.cartaoNome) : undefined,
          accountId: data.accountId ? String(data.accountId) : undefined,
          accountNome: data.accountNome ? String(data.accountNome) : undefined,
          parcelaAtual: Number(data.parcelaAtual || 1),
          parcelaInicial:
            data.parcelaInicial !== undefined && Number.isFinite(Number(data.parcelaInicial))
              ? Number(data.parcelaInicial)
              : undefined,
          totalParcelas: Number(data.totalParcelas || 1),
          valor: Number(data.valor || 0),
          recorrente: Boolean(data.recorrente),
          conciliado: data.conciliado || 'pendente',
          descricaoExtrato: data.descricaoExtrato ? String(data.descricaoExtrato) : undefined,
          observacao: data.observacao ? String(data.observacao) : undefined,
          grupoParcelamentoId: data.grupoParcelamentoId ? String(data.grupoParcelamentoId) : undefined,
          criadoEm: String(data.criadoEm || new Date().toISOString()),
        };
      });
      onData(list);
    },
    (error) => {
      onError(error);
    }
  );
}

export async function addLancamentosBatch(
  uid: string,
  items: Omit<Lancamento, 'id'>[]
): Promise<Lancamento[]> {
  const batch = writeBatch(db);
  const colRef = collection(db, 'users', uid, 'lancamentos');
  const created: Lancamento[] = [];

  for (const item of items) {
    const newDocRef = doc(colRef);
    const payload = sanitizeForFirestore(item as unknown as Record<string, unknown>);
    batch.set(newDocRef, payload);
    created.push({ ...item, id: newDocRef.id });
  }

  await batch.commit();
  return created;
}

export async function updateLancamentoDoc(
  uid: string,
  id: string,
  patch: Partial<Omit<Lancamento, 'id'>>
): Promise<void> {
  const ref = doc(db, 'users', uid, 'lancamentos', id);
  await updateDoc(ref, sanitizeForFirestore(patch as unknown as Record<string, unknown>));
}

export async function deleteLancamentoDoc(uid: string, id: string): Promise<void> {
  const ref = doc(db, 'users', uid, 'lancamentos', id);
  await deleteDoc(ref);
}

export async function applyReconciliationBatch(
  uid: string,
  updates: ReconciliationUpdateItem[],
  newEntries: Omit<Lancamento, 'id'>[]
): Promise<void> {
  const batch = writeBatch(db);
  const colRef = collection(db, 'users', uid, 'lancamentos');

  for (const upd of updates) {
    const ref = doc(db, 'users', uid, 'lancamentos', upd.id);
    const patch: Record<string, unknown> = {
      conciliado: 'conciliado',
      descricaoExtrato: upd.descricaoExtrato,
    };
    if (
      typeof upd.valorAjustado === 'number' &&
      Number.isFinite(upd.valorAjustado) &&
      upd.valorAjustado > 0
    ) {
      patch.valor = Math.round((upd.valorAjustado + Number.EPSILON) * 100) / 100;
    }
    if (upd.accountId) {
      patch.accountId = upd.accountId;
    }
    if (upd.accountNome) {
      patch.accountNome = upd.accountNome;
    }
    batch.update(ref, patch);
  }

  for (const entry of newEntries) {
    const newRef = doc(colRef);
    batch.set(newRef, sanitizeForFirestore(entry as unknown as Record<string, unknown>));
  }

  await batch.commit();
}

export async function getUserApiConfig(uid: string): Promise<UserApiConfig | null> {
  const ref = doc(db, 'users', uid, 'config', 'api');
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    geminiApiKey: String(data.geminiApiKey || ''),
    updatedAt: String(data.updatedAt || ''),
  };
}

export async function saveUserApiConfig(uid: string, geminiApiKey: string): Promise<UserApiConfig> {
  const ref = doc(db, 'users', uid, 'config', 'api');
  const payload: UserApiConfig = {
    geminiApiKey: geminiApiKey.trim(),
    updatedAt: new Date().toISOString(),
  };
  await setDoc(ref, payload, { merge: true });
  return payload;
}

export async function clearUserApiConfig(uid: string): Promise<void> {
  const ref = doc(db, 'users', uid, 'config', 'api');
  await setDoc(ref, { geminiApiKey: '', updatedAt: new Date().toISOString() }, { merge: true });
}

export async function getUserCardsConfig(uid: string): Promise<UserCardsConfig | null> {
  const ref = doc(db, 'users', uid, 'config', 'cards');
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  const rawCards = Array.isArray(data.cards) ? data.cards : [];
  const cards: CreditCardConfig[] = rawCards
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: String(item.id || `card_${idx + 1}`),
      nome: String(item.nome || '').trim(),
      diaFechamento: Math.max(1, Math.min(31, Number(item.diaFechamento) || 1)),
      diaVencimento: Math.max(1, Math.min(31, Number(item.diaVencimento) || 1)),
      padrao: Boolean(item.padrao),
    }))
    .filter((c) => c.nome.length > 0);

  return {
    cards,
    updatedAt: String(data.updatedAt || ''),
  };
}

export async function saveUserCardsConfig(
  uid: string,
  cards: CreditCardConfig[]
): Promise<UserCardsConfig> {
  const ref = doc(db, 'users', uid, 'config', 'cards');
  const payload: UserCardsConfig = {
    cards: cards.map((c) => ({
      id: c.id,
      nome: c.nome.trim(),
      diaFechamento: Math.max(1, Math.min(31, Math.round(Number(c.diaFechamento) || 1))),
      diaVencimento: Math.max(1, Math.min(31, Math.round(Number(c.diaVencimento) || 1))),
      padrao: Boolean(c.padrao),
    })),
    updatedAt: new Date().toISOString(),
  };
  await setDoc(ref, payload, { merge: true });
  return payload;
}

export async function getUserDisplayPreferences(
  uid: string
): Promise<UserDisplayPreferences | null> {
  const ref = doc(db, 'users', uid, 'config', 'preferences');
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    showCaixaMode: Boolean(data.showCaixaMode),
    updatedAt: String(data.updatedAt || ''),
  };
}

export async function saveUserDisplayPreferences(
  uid: string,
  showCaixaMode: boolean
): Promise<UserDisplayPreferences> {
  const ref = doc(db, 'users', uid, 'config', 'preferences');
  const payload: UserDisplayPreferences = {
    showCaixaMode: Boolean(showCaixaMode),
    updatedAt: new Date().toISOString(),
  };
  await setDoc(ref, payload, { merge: true });
  return payload;
}

export async function recalculatePendingCreditCompetenciasBatch(
  uid: string,
  updates: PendingCreditCardCompetenciaUpdate[]
): Promise<void> {
  if (!updates || updates.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const upd of chunk) {
      const ref = doc(db, 'users', uid, 'lancamentos', upd.id);
      const patch: Record<string, unknown> = {
        competencia: upd.competencia,
      };
      if (upd.cartaoNome) {
        patch.cartaoNome = upd.cartaoNome;
      }
      batch.update(ref, patch);
    }
    await batch.commit();
  }
}

function parseInvoicePaymentDoc(
  id: string,
  data: Record<string, unknown>
): InvoicePaymentRecord {
  const rawPagamentos = Array.isArray(data.pagamentos) ? data.pagamentos : [];
  const pagamentos: InvoicePaymentEntry[] = rawPagamentos
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry, idx) => ({
      id: String(entry.id || `pay_${idx + 1}`),
      valor: Number(entry.valor || 0),
      dataPagamento: String(entry.dataPagamento || ''),
      descricaoExtrato: String(entry.descricaoExtrato || ''),
      registradoEm: String(entry.registradoEm || ''),
    }))
    .filter((p) => p.valor > 0);

  return {
    id,
    cardId: String(data.cardId || ''),
    cardNome: String(data.cardNome || ''),
    competencia: String(data.competencia || ''),
    valorPago: Number(data.valorPago || 0),
    dataPagamento: String(data.dataPagamento || ''),
    descricaoExtrato: String(data.descricaoExtrato || ''),
    pagamentos,
    updatedAt: String(data.updatedAt || ''),
  };
}

export function subscribeUserInvoicePayments(
  uid: string,
  onData: (items: InvoicePaymentRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, 'users', uid, 'invoicePayments');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        parseInvoicePaymentDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function recordInvoicePaymentDoc(
  uid: string,
  params: {
    card: Pick<CreditCardConfig, 'id' | 'nome'>;
    competencia: string;
    valor: number;
    dataPagamento: string;
    descricaoExtrato: string;
  }
): Promise<InvoicePaymentRecord> {
  const docId = getInvoicePaymentDocId(params.card.id, params.competencia);
  const ref = doc(db, 'users', uid, 'invoicePayments', docId);

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists()
      ? parseInvoicePaymentDoc(snap.id, snap.data() as Record<string, unknown>)
      : null;

    const merged = mergeInvoicePaymentRecord(existing, params);
    const payload = sanitizeForFirestore(merged as unknown as Record<string, unknown>);
    tx.set(ref, payload);
    return merged;
  });
}

export async function deleteInvoicePaymentDoc(
  uid: string,
  paymentId: string
): Promise<void> {
  const ref = doc(db, 'users', uid, 'invoicePayments', paymentId);
  await deleteDoc(ref);
}

export async function removeInvoicePaymentEntryDoc(
  uid: string,
  paymentId: string,
  entryId: string
): Promise<void> {
  const ref = doc(db, 'users', uid, 'invoicePayments', paymentId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const existing = parseInvoicePaymentDoc(snap.id, snap.data() as Record<string, unknown>);
    const next = removeInvoicePaymentEntry(existing, entryId);
    if (!next) {
      tx.delete(ref);
    } else {
      tx.set(ref, sanitizeForFirestore(next as unknown as Record<string, unknown>));
    }
  });
}

function parseBankAccountDoc(
  id: string,
  data: Record<string, unknown>,
  index: number
): BankAccountConfig {
  return {
    id,
    nome: String(data.nome || '').trim(),
    cor:
      typeof data.cor === 'string' && data.cor.trim()
        ? data.cor.trim()
        : BANK_ACCOUNT_COLORS[index % BANK_ACCOUNT_COLORS.length].hex,
    padrao: Boolean(data.padrao),
  };
}

export function subscribeUserBankAccounts(
  uid: string,
  onData: (accounts: BankAccountConfig[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, 'users', uid, 'accounts');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list = snapshot.docs
        .map((d, idx) => parseBankAccountDoc(d.id, d.data() as Record<string, unknown>, idx))
        .filter((a) => a.nome.length > 0)
        .sort((a, b) => {
          if (a.padrao !== b.padrao) return a.padrao ? -1 : 1;
          return a.nome.localeCompare(b.nome, 'pt-BR');
        });
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function ensureInitialBankAccount(uid: string): Promise<BankAccountConfig> {
  const initial: BankAccountConfig = {
    id: 'acc_principal',
    nome: 'Conta Principal',
    cor: BANK_ACCOUNT_COLORS[0].hex,
    padrao: true,
  };
  const ref = doc(db, 'users', uid, 'accounts', initial.id);
  await setDoc(
    ref,
    {
      ...initial,
      criadoEm: new Date().toISOString(),
    },
    { merge: true }
  );
  return initial;
}

export async function saveUserBankAccountsBatch(
  uid: string,
  prevAccounts: BankAccountConfig[],
  nextAccounts: BankAccountConfig[]
): Promise<void> {
  const batch = writeBatch(db);
  const nextIds = new Set(nextAccounts.map((a) => a.id));

  for (const prev of prevAccounts) {
    if (!nextIds.has(prev.id)) {
      batch.delete(doc(db, 'users', uid, 'accounts', prev.id));
    }
  }

  for (const acc of nextAccounts) {
    const ref = doc(db, 'users', uid, 'accounts', acc.id);
    batch.set(
      ref,
      {
        nome: acc.nome.trim(),
        cor: acc.cor,
        padrao: Boolean(acc.padrao),
        atualizadoEm: new Date().toISOString(),
      },
      { merge: true }
    );
  }

  await batch.commit();
}

function parseAccountTransferDoc(
  id: string,
  data: Record<string, unknown>
): AccountTransferRecord {
  return {
    id,
    competencia: String(data.competencia || ''),
    data: String(data.data || ''),
    valor: Number(data.valor || 0),
    tipoMovimento: data.tipoMovimento === 'entrada' ? 'entrada' : 'saida',
    origemAccountId: String(data.origemAccountId || ''),
    origemAccountNome: String(data.origemAccountNome || ''),
    destinoAccountId: data.destinoAccountId ? String(data.destinoAccountId) : undefined,
    destinoAccountNome: data.destinoAccountNome ? String(data.destinoAccountNome) : undefined,
    descricaoExtrato: String(data.descricaoExtrato || ''),
    criadoEm: String(data.criadoEm || ''),
  };
}

export function subscribeUserAccountTransfers(
  uid: string,
  onData: (transfers: AccountTransferRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const colRef = collection(db, 'users', uid, 'accountTransfers');
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => parseAccountTransferDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.data.localeCompare(a.data) || b.criadoEm.localeCompare(a.criadoEm));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function recordAccountTransferDoc(
  uid: string,
  transfer: Omit<AccountTransferRecord, 'id'>
): Promise<AccountTransferRecord> {
  const colRef = collection(db, 'users', uid, 'accountTransfers');
  const newRef = doc(colRef);
  const payload = sanitizeForFirestore(transfer as unknown as Record<string, unknown>);
  await setDoc(newRef, payload);
  return {
    ...transfer,
    id: newRef.id,
  };
}

export async function deleteAccountTransferDoc(
  uid: string,
  transferId: string
): Promise<void> {
  const ref = doc(db, 'users', uid, 'accountTransfers', transferId);
  await deleteDoc(ref);
}


