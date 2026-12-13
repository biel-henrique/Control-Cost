import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  CreditCardConfig,
  Lancamento,
  ReconciliationUpdateItem,
  UserApiConfig,
  UserCardsConfig,
} from '../types/finance';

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
