import React, { useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  BarChart3,
  CheckCircle2,
  FileCheck2,
  ListFilter,
  Loader2,
  MessageSquarePlus,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import type {
  AccountTransferRecord,
  BankAccountConfig,
  CreditCardConfig,
  InvoicePaymentRecord,
  Lancamento,
  ReconciliationUpdateItem,
  ViewMode,
} from './types/finance';
import {
  formatCompetenciaShort,
  getCurrentCompetencia,
  getInvoicePaymentDocId,
  mergeInvoicePaymentRecord,
  normalizeBankAccounts,
  normalizeCreditCards,
  recalculatePendingCreditLancamentosForCards,
  removeInvoicePaymentEntry,
  roundCents,
} from './utils/finance';
import {
  buildDemoSeedBankAccounts,
  buildDemoSeedCreditCards,
  buildDemoSeedLancamentos,
} from './utils/seedData';
import {
  addLancamentosBatch,
  applyReconciliationBatch,
  auth,
  clearUserApiConfig,
  deleteAccountTransferDoc,
  deleteInvoicePaymentDoc,
  deleteLancamentoDoc,
  ensureInitialBankAccount,
  getUserApiConfig,
  getUserCardsConfig,
  getUserDisplayPreferences,
  googleProvider,
  recalculatePendingCreditCompetenciasBatch,
  recordAccountTransferDoc,
  recordInvoicePaymentDoc,
  removeInvoicePaymentEntryDoc,
  saveUserApiConfig,
  saveUserBankAccountsBatch,
  saveUserCardsConfig,
  saveUserDisplayPreferences,
  subscribeUserAccountTransfers,
  subscribeUserBankAccounts,
  subscribeUserInvoicePayments,
  subscribeUserLancamentos,
  updateLancamentoDoc,
} from './lib/firebase';
import { LoginScreen } from './components/LoginScreen';
import { DashboardView } from './components/DashboardView';
import { QuickChatEntryView } from './components/QuickChatEntryView';
import { LancamentosListView } from './components/LancamentosListView';
import { ReconciliationView } from './components/ReconciliationView';
import { SettingsView } from './components/SettingsView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

type ActiveTab = 'dashboard' | 'chat' | 'lancamentos' | 'conciliacao' | 'configuracoes';

const DEMO_STORAGE_KEY = 'finfluxo_demo_lancamentos_v3';
const DEMO_KEY_STORAGE = 'finfluxo_demo_gemini_key_v1';
const DEMO_CARDS_STORAGE = 'finfluxo_demo_cards_v1';
const DEMO_ACCOUNTS_STORAGE = 'finfluxo_demo_accounts_v1';
const DEMO_INVOICE_PAYMENTS_STORAGE = 'finfluxo_demo_invoice_payments_v1';
const DEMO_TRANSFERS_STORAGE = 'finfluxo_demo_account_transfers_v1';
const DEMO_PREFS_STORAGE = 'finfluxo_demo_prefs_v1';
const THEME_STORAGE_KEY = 'finfluxo_theme_v1';
const VIEW_MODE_STORAGE_KEY = 'finfluxo_view_mode_v1';

function loadDemoShowCaixaMode(): boolean {
  try {
    const raw = localStorage.getItem(DEMO_PREFS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as { showCaixaMode?: boolean };
      return Boolean(parsed?.showCaixaMode);
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

function loadDemoInvoicePayments(): InvoicePaymentRecord[] {
  try {
    const raw = localStorage.getItem(DEMO_INVOICE_PAYMENTS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as InvoicePaymentRecord[];
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function loadDemoAccountTransfers(): AccountTransferRecord[] {
  try {
    const raw = localStorage.getItem(DEMO_TRANSFERS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as AccountTransferRecord[];
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function loadDemoBankAccounts(): BankAccountConfig[] {
  try {
    const raw = localStorage.getItem(DEMO_ACCOUNTS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return normalizeBankAccounts(parsed as BankAccountConfig[]);
      }
    }
  } catch {
    // fallback to seed
  }
  const seed = buildDemoSeedBankAccounts();
  try {
    localStorage.setItem(DEMO_ACCOUNTS_STORAGE, JSON.stringify(seed));
  } catch {
    // ignore storage quota
  }
  return seed;
}

function loadDemoCreditCards(): CreditCardConfig[] {
  try {
    const raw = localStorage.getItem(DEMO_CARDS_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return normalizeCreditCards(parsed as CreditCardConfig[]);
    }
  } catch {
    // fallback to seed
  }
  const seed = buildDemoSeedCreditCards();
  try {
    localStorage.setItem(DEMO_CARDS_STORAGE, JSON.stringify(seed));
  } catch {
    // ignore storage quota
  }
  return seed;
}

function loadDemoLancamentos(): Lancamento[] {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as Lancamento[];
    }
  } catch {
    // fallback to seed
  }
  const seed = buildDemoSeedLancamentos();
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seed));
  } catch {
    // ignore storage quota
  }
  return seed;
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  shortLabel: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Início', Icon: BarChart3 },
  { id: 'chat', label: 'Lançar com IA', shortLabel: 'Lançar', Icon: MessageSquarePlus },
  { id: 'lancamentos', label: 'Lançamentos', shortLabel: 'Lista', Icon: ListFilter },
  { id: 'conciliacao', label: 'Conciliação', shortLabel: 'Conciliar', Icon: FileCheck2 },
  { id: 'configuracoes', label: 'Configurações', shortLabel: 'Ajustes', Icon: Settings },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [competencia, setCompetencia] = useState<string>(() => getCurrentCompetencia());
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [savedApiKey, setSavedApiKey] = useState('');
  const [apiKeyUpdatedAt, setApiKeyUpdatedAt] = useState('');
  const [creditCards, setCreditCards] = useState<CreditCardConfig[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountConfig[]>([]);
  const [invoicePayments, setInvoicePayments] = useState<InvoicePaymentRecord[]>([]);
  const [accountTransfers, setAccountTransfers] = useState<AccountTransferRecord[]>([]);
  const [showCaixaMode, setShowCaixaMode] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);
  const seededAccountUidsRef = useRef<Set<string>>(new Set());
  const [lastSavedNotice, setLastSavedNotice] = useState<{
    estabelecimento: string;
    competencia: string;
    dataCompra: string;
    tipo?: Lancamento['tipo'];
    formaPagamento?: Lancamento['formaPagamento'];
    cartaoId?: string;
    cartaoNome?: string;
    accountId?: string;
    accountNome?: string;
    count: number;
  } | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'consumo';
    try {
      const stored = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
      if (stored === 'caixa' || stored === 'consumo') return stored;
    } catch {
      // ignore storage read errors
    }
    return 'consumo';
  });

  const effectiveViewMode: ViewMode = showCaixaMode ? viewMode : 'consumo';

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // ignore storage write errors
    }
  }, [viewMode]);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === 'dark' ? 'dark' : 'light';
  });

  // Sync Tailwind dark class on <html> and PWA status bar theme-color
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0f172a' : '#0f766e');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const handleToggleDarkMode = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const showToast = (msg: string, durationMs = 3800) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, durationMs);
  };

  // Subscribe to Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        setIsDemoMode(false);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Load Firestore data or Demo seed data
  useEffect(() => {
    if (!authReady) return;

    if (isDemoMode && !firebaseUser) {
      setLancamentos(loadDemoLancamentos());
      setCreditCards(loadDemoCreditCards());
      setBankAccounts(loadDemoBankAccounts());
      setInvoicePayments(loadDemoInvoicePayments());
      setAccountTransfers(loadDemoAccountTransfers());
      setShowCaixaMode(loadDemoShowCaixaMode());
      setDataLoading(false);
      setDataError(null);
      try {
        const storedKey = localStorage.getItem(DEMO_KEY_STORAGE) || '';
        setSavedApiKey(storedKey);
      } catch {
        setSavedApiKey('');
      }
      return;
    }

    if (!firebaseUser) {
      setLancamentos([]);
      setCreditCards([]);
      setBankAccounts([]);
      setInvoicePayments([]);
      setAccountTransfers([]);
      setShowCaixaMode(false);
      setSavedApiKey('');
      return;
    }

    setDataLoading(true);
    setDataError(null);

    getUserApiConfig(firebaseUser.uid)
      .then((cfg) => {
        if (cfg) {
          setSavedApiKey(cfg.geminiApiKey);
          setApiKeyUpdatedAt(cfg.updatedAt);
        }
      })
      .catch(() => {
        // Firestore rule or offline read error handled gracefully
      });

    getUserCardsConfig(firebaseUser.uid)
      .then((cfg) => {
        if (cfg) {
          setCreditCards(normalizeCreditCards(cfg.cards));
        } else {
          setCreditCards([]);
        }
      })
      .catch(() => {
        setCreditCards([]);
      });

    getUserDisplayPreferences(firebaseUser.uid)
      .then((prefs) => {
        setShowCaixaMode(Boolean(prefs?.showCaixaMode));
      })
      .catch(() => {
        setShowCaixaMode(false);
      });

    const unsubLancamentos = subscribeUserLancamentos(
      firebaseUser.uid,
      (items) => {
        setLancamentos(items);
        setDataLoading(false);
        setDataError(null);
      },
      (err) => {
        setDataLoading(false);
        setDataError(
          err.message.includes('permission')
            ? 'Sem permissão para ler seus lançamentos no Firestore. Verifique as regras de segurança em Configurações.'
            : `Erro ao sincronizar Firestore: ${err.message}`
        );
      }
    );

    const unsubInvoicePayments = subscribeUserInvoicePayments(
      firebaseUser.uid,
      (payments) => {
        setInvoicePayments(payments);
      },
      () => {
        // Non-blocking fallback if user's Firestore rules haven't added invoicePayments yet
      }
    );

    const unsubBankAccounts = subscribeUserBankAccounts(
      firebaseUser.uid,
      (accounts) => {
        if (accounts.length === 0 && !seededAccountUidsRef.current.has(firebaseUser.uid)) {
          seededAccountUidsRef.current.add(firebaseUser.uid);
          ensureInitialBankAccount(firebaseUser.uid)
            .then((seeded) => setBankAccounts([seeded]))
            .catch(() => {
              // Non-blocking fallback if user's Firestore rules haven't added accounts yet
            });
          return;
        }
        setBankAccounts(normalizeBankAccounts(accounts));
      },
      () => {
        // Non-blocking fallback if user's Firestore rules haven't added accounts yet
      }
    );

    const unsubAccountTransfers = subscribeUserAccountTransfers(
      firebaseUser.uid,
      (transfers) => {
        setAccountTransfers(transfers);
      },
      () => {
        // Non-blocking fallback if user's Firestore rules haven't added accountTransfers yet
      }
    );

    return () => {
      unsubLancamentos();
      unsubInvoicePayments();
      unsubBankAccounts();
      unsubAccountTransfers();
    };
  }, [authReady, firebaseUser, isDemoMode]);

  // Persist Demo edits to localStorage
  const persistDemoList = (next: Lancamento[]) => {
    setLancamentos(next);
    try {
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const persistDemoInvoicePayments = (next: InvoicePaymentRecord[]) => {
    setInvoicePayments(next);
    try {
      localStorage.setItem(DEMO_INVOICE_PAYMENTS_STORAGE, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const persistDemoBankAccounts = (next: BankAccountConfig[]) => {
    setBankAccounts(next);
    try {
      localStorage.setItem(DEMO_ACCOUNTS_STORAGE, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const persistDemoAccountTransfers = (next: AccountTransferRecord[]) => {
    setAccountTransfers(next);
    try {
      localStorage.setItem(DEMO_TRANSFERS_STORAGE, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setIsDemoMode(false);
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(
            redirectErr instanceof Error
              ? redirectErr.message
              : 'Falha ao redirecionar para login Google.'
          );
        }
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          'Este domínio precisa ser autorizado no Console do Firebase (Authentication > Settings > Authorized domains). Enquanto isso, você pode testar no modo demonstração.'
        );
      } else if (code !== 'auth/popup-closed-by-user') {
        setAuthError(
          err instanceof Error ? err.message : 'Não foi possível concluir o login com Google.'
        );
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (firebaseUser) {
      await signOut(auth);
    }
    setIsDemoMode(false);
    setActiveTab('dashboard');
  };

  const handleSaveEntries = async (entries: Omit<Lancamento, 'id'>[]) => {
    if (!entries || entries.length === 0) return;

    if (firebaseUser) {
      await addLancamentosBatch(firebaseUser.uid, entries);
    } else {
      const baseTs = Date.now();
      const withIds: Lancamento[] = entries.map((e, i) => ({
        ...e,
        id: `demo_${baseTs}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      }));
      setLancamentos((prev) => {
        const next = [...withIds, ...prev];
        try {
          localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }

    const first = entries[0];
    setLastSavedNotice({
      estabelecimento: first.estabelecimento,
      competencia: first.competencia,
      dataCompra: first.dataCompra,
      tipo: first.tipo,
      formaPagamento: first.formaPagamento,
      cartaoId: first.cartaoId,
      cartaoNome: first.cartaoNome,
      accountId: first.accountId,
      accountNome: first.accountNome,
      count: entries.length,
    });

    showToast(
      entries.length > 1
        ? `${entries.length} parcelas registradas com sucesso.`
        : 'Lançamento salvo com sucesso.'
    );
  };

  const handleUpdateLancamento = async (id: string, patch: Partial<Omit<Lancamento, 'id'>>) => {
    if (firebaseUser) {
      await updateLancamentoDoc(firebaseUser.uid, id, patch);
    } else {
      persistDemoList(lancamentos.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    }
    showToast('Lançamento atualizado.');
  };

  const handleDeleteLancamento = async (id: string) => {
    if (firebaseUser) {
      await deleteLancamentoDoc(firebaseUser.uid, id);
    } else {
      persistDemoList(lancamentos.filter((l) => l.id !== id));
    }
    showToast('Lançamento excluído.');
  };

  const handleApplyReconciliation = async (
    updates: ReconciliationUpdateItem[],
    newEntries: Omit<Lancamento, 'id'>[],
    meta?: { ignoredCount?: number; emAnaliseCount?: number }
  ) => {
    if (updates.length > 0 || newEntries.length > 0) {
      if (firebaseUser) {
        await applyReconciliationBatch(firebaseUser.uid, updates, newEntries);
      } else {
        const updateMap = new Map(updates.map((u) => [u.id, u]));
        const updatedList = lancamentos.map((l) => {
          const upd = updateMap.get(l.id);
          if (!upd) return l;
          return {
            ...l,
            conciliado: 'conciliado' as const,
            descricaoExtrato: upd.descricaoExtrato,
            ...(typeof upd.valorAjustado === 'number' && Number.isFinite(upd.valorAjustado)
              ? { valor: roundCents(upd.valorAjustado) }
              : {}),
            ...(upd.accountId ? { accountId: upd.accountId } : {}),
            ...(upd.accountNome ? { accountNome: upd.accountNome } : {}),
          };
        });
        const created: Lancamento[] = newEntries.map((e, i) => ({
          ...e,
          id: `demo_ext_${Date.now()}_${i}`,
        }));
        persistDemoList([...created, ...updatedList]);
      }
    }

    const adjustedCount = updates.filter(
      (u) => typeof u.valorAjustado === 'number' && Number.isFinite(u.valorAjustado)
    ).length;
    const emAnaliseCount = meta?.emAnaliseCount || 0;
    const ignoredCount = meta?.ignoredCount || 0;

    if (adjustedCount > 0) {
      showToast(
        `Conciliação concluída · ${adjustedCount} ${
          adjustedCount === 1 ? 'lançamento ajustado' : 'lançamentos ajustados'
        } por arredondamento do extrato`,
        4800
      );
    } else if (emAnaliseCount > 0) {
      showToast(
        `Conciliação concluída · ${emAnaliseCount} ${
          emAnaliseCount === 1 ? 'item enviado' : 'itens enviados'
        } para análise com o banco`,
        4500
      );
    } else if (updates.length === 0 && newEntries.length === 0 && ignoredCount > 0) {
      showToast(
        `${ignoredCount} ${ignoredCount === 1 ? 'item ignorado' : 'itens ignorados'} nesta conciliação.`
      );
    } else {
      showToast('Conciliação concluída com sucesso.');
    }
  };

  const handleSaveApiKey = async (key: string) => {
    const now = new Date().toISOString();
    if (firebaseUser) {
      await saveUserApiConfig(firebaseUser.uid, key);
    } else {
      try {
        localStorage.setItem(DEMO_KEY_STORAGE, key);
      } catch {
        // ignore
      }
    }
    setSavedApiKey(key);
    setApiKeyUpdatedAt(now);
    showToast('Chave Gemini API salva.');
  };

  const handleClearApiKey = async () => {
    if (firebaseUser) {
      await clearUserApiConfig(firebaseUser.uid);
    } else {
      try {
        localStorage.removeItem(DEMO_KEY_STORAGE);
      } catch {
        // ignore
      }
    }
    setSavedApiKey('');
    setApiKeyUpdatedAt('');
    showToast('Chave Gemini API removida.');
  };

  const handleToggleShowCaixaMode = async (enabled: boolean) => {
    if (firebaseUser) {
      await saveUserDisplayPreferences(firebaseUser.uid, enabled);
    } else {
      try {
        localStorage.setItem(
          DEMO_PREFS_STORAGE,
          JSON.stringify({ showCaixaMode: enabled, updatedAt: new Date().toISOString() })
        );
      } catch {
        // ignore storage quota
      }
    }
    setShowCaixaMode(enabled);
    if (!enabled) {
      setViewMode('consumo');
    }
    showToast(
      enabled
        ? 'Visão de Caixa habilitada no Dashboard e em Lançamentos.'
        : 'Visão de Caixa ocultada.'
    );
  };

  const handleSaveCreditCards = async (nextCards: CreditCardConfig[]): Promise<number> => {
    const normalized = normalizeCreditCards(nextCards);
    const pendingUpdates = recalculatePendingCreditLancamentosForCards(
      lancamentos,
      creditCards,
      normalized
    );

    if (firebaseUser) {
      await saveUserCardsConfig(firebaseUser.uid, normalized);
      if (pendingUpdates.length > 0) {
        await recalculatePendingCreditCompetenciasBatch(firebaseUser.uid, pendingUpdates);
      }
    } else {
      try {
        localStorage.setItem(DEMO_CARDS_STORAGE, JSON.stringify(normalized));
      } catch {
        // ignore storage quota
      }
      if (pendingUpdates.length > 0) {
        const updateMap = new Map(pendingUpdates.map((u) => [u.id, u]));
        persistDemoList(
          lancamentos.map((l) => {
            const upd = updateMap.get(l.id);
            if (!upd) return l;
            return {
              ...l,
              competencia: upd.competencia,
              ...(upd.cartaoNome ? { cartaoNome: upd.cartaoNome } : {}),
            };
          })
        );
      }
    }
    setCreditCards(normalized);
    showToast(
      pendingUpdates.length > 0
        ? `Cartões salvos · ${pendingUpdates.length} ${
            pendingUpdates.length === 1
              ? 'lançamento pendente recalculado'
              : 'lançamentos pendentes recalculados'
          }.`
        : 'Cartões de crédito salvos.'
    );
    return pendingUpdates.length;
  };

  const handleRecordInvoicePayment = async (params: {
    card: Pick<CreditCardConfig, 'id' | 'nome'>;
    competencia: string;
    valor: number;
    dataPagamento: string;
    descricaoExtrato: string;
  }) => {
    if (firebaseUser) {
      await recordInvoicePaymentDoc(firebaseUser.uid, params);
    } else {
      const docId = getInvoicePaymentDocId(params.card.id, params.competencia);
      const existing = invoicePayments.find((p) => p.id === docId);
      const merged = mergeInvoicePaymentRecord(existing, params);
      const next = existing
        ? invoicePayments.map((p) => (p.id === docId ? merged : p))
        : [...invoicePayments, merged];
      persistDemoInvoicePayments(next);
    }
    showToast(
      `Fatura ${params.card.nome} (${formatCompetenciaShort(params.competencia)}) quitada sem duplicar despesas.`,
      4400
    );
  };

  const handleSaveBankAccounts = async (nextAccounts: BankAccountConfig[]) => {
    const normalized = normalizeBankAccounts(nextAccounts);
    if (firebaseUser) {
      await saveUserBankAccountsBatch(firebaseUser.uid, bankAccounts, normalized);
      setBankAccounts(normalized);
    } else {
      persistDemoBankAccounts(normalized);
    }
    showToast('Contas bancárias salvas.');
  };

  const handleRecordAccountTransfer = async (transfer: Omit<AccountTransferRecord, 'id'>) => {
    if (firebaseUser) {
      await recordAccountTransferDoc(firebaseUser.uid, transfer);
    } else {
      const created: AccountTransferRecord = {
        ...transfer,
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      };
      persistDemoAccountTransfers([created, ...accountTransfers]);
    }
    showToast('Transferência entre contas registrada (sem impacto nos gastos do mês).', 4400);
  };

  const handleUndoAccountTransfer = async (transferId: string) => {
    if (firebaseUser) {
      await deleteAccountTransferDoc(firebaseUser.uid, transferId);
    } else {
      persistDemoAccountTransfers(accountTransfers.filter((t) => t.id !== transferId));
    }
    showToast('Transferência entre contas removida.');
  };

  const handleUndoInvoicePayment = async (paymentId: string, entryId?: string) => {
    if (firebaseUser) {
      if (entryId) {
        await removeInvoicePaymentEntryDoc(firebaseUser.uid, paymentId, entryId);
      } else {
        await deleteInvoicePaymentDoc(firebaseUser.uid, paymentId);
      }
    } else {
      if (entryId) {
        const target = invoicePayments.find((p) => p.id === paymentId);
        if (target) {
          const updated = removeInvoicePaymentEntry(target, entryId);
          const next = updated
            ? invoicePayments.map((p) => (p.id === paymentId ? updated : p))
            : invoicePayments.filter((p) => p.id !== paymentId);
          persistDemoInvoicePayments(next);
        }
      } else {
        persistDemoInvoicePayments(invoicePayments.filter((p) => p.id !== paymentId));
      }
    }
    showToast(entryId ? 'Pagamento parcial removido da fatura.' : 'Quitação da fatura desfeita.');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <Loader2 className="h-5 w-5 animate-spin text-teal-700" />
          <span>Carregando FinFluxo...</span>
        </div>
      </div>
    );
  }

  if (!firebaseUser && !isDemoMode) {
    return (
      <>
        <LoginScreen
          onGoogleLogin={handleGoogleLogin}
          onDemoMode={() => setIsDemoMode(true)}
          loading={authLoading}
          error={authError}
          theme={theme}
          onToggleTheme={setTheme}
        />
        <OfflineIndicator />
      </>
    );
  }

  const activeUserInfo = firebaseUser
    ? {
        uid: firebaseUser.uid,
        displayName: firebaseUser.displayName || 'Usuário Google',
        email: firebaseUser.email || '',
        photoURL: firebaseUser.photoURL,
        isDemo: false,
      }
    : {
        uid: 'demo-local',
        displayName: 'Conta Demonstração',
        email: 'dados locais de exemplo',
        photoURL: null,
        isDemo: true,
      };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 z-30">
        <div className="flex items-center gap-2.5 px-6 h-16 border-b border-slate-100 dark:border-slate-800">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white font-display font-bold text-sm shrink-0">
            FF
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            FinFluxo
          </span>
        </div>

        <nav aria-label="Navegação principal" className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors min-h-[44px] whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <button
            type="button"
            onClick={handleToggleDarkMode}
            aria-pressed={theme === 'dark'}
            data-testid="menu-theme-toggle-desktop"
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/90 dark:border-slate-700/90 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[42px]"
          >
            <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
              )}
              <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
            </span>
            <span
              aria-hidden="true"
              className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors shrink-0 ${
                theme === 'dark' ? 'bg-teal-600 justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="h-4 w-4 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <PWAInstallButton compact />
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
              {activeUserInfo.displayName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {activeUserInfo.displayName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {activeUserInfo.email}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Top Bar (52px <= 15% combined cap with 64px bottom bar) */}
      <header className="md:hidden sticky top-0 z-30 flex h-[52px] items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-4">
        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-700 text-white font-display font-bold text-xs">
            FF
          </span>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
            FinFluxo
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleDarkMode}
            aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
            aria-pressed={theme === 'dark'}
            data-testid="menu-theme-toggle-mobile"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors shrink-0"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-slate-600" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lançar</span>
          </button>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-5 sm:py-7">
          {dataError && (
            <div
              role="alert"
              className="mb-5 rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
            >
              {dataError}
            </div>
          )}

          {dataLoading ? (
            <div className="space-y-4 animate-pulse" aria-label="Carregando dados financeiros">
              <div className="h-8 w-48 rounded-lg bg-slate-200 dark:bg-slate-800" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-28 rounded-2xl bg-slate-200/80 dark:bg-slate-800/80" />
                ))}
              </div>
              <div className="h-72 rounded-2xl bg-slate-200/80 dark:bg-slate-800/80" />
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  lancamentos={lancamentos}
                  competencia={competencia}
                  viewMode={effectiveViewMode}
                  showCaixaMode={showCaixaMode}
                  creditCards={creditCards}
                  bankAccounts={bankAccounts}
                  invoicePayments={invoicePayments}
                  theme={theme}
                  onChangeViewMode={setViewMode}
                  onChangeCompetencia={setCompetencia}
                  onUndoInvoicePayment={handleUndoInvoicePayment}
                  onNavigateQuickAdd={() => setActiveTab('chat')}
                  onNavigateReconcile={() => setActiveTab('conciliacao')}
                />
              )}
              {activeTab === 'chat' && (
                <QuickChatEntryView
                  competencia={competencia}
                  userApiKey={savedApiKey}
                  creditCards={creditCards}
                  bankAccounts={bankAccounts}
                  onSaveEntries={handleSaveEntries}
                  onNavigateList={(targetComp?: string) => {
                    if (targetComp && /^\d{4}-\d{2}$/.test(targetComp)) {
                      setCompetencia(targetComp);
                    }
                    setActiveTab('lancamentos');
                  }}
                  onNavigateSettings={() => setActiveTab('configuracoes')}
                />
              )}
              {activeTab === 'lancamentos' && (
                <LancamentosListView
                  lancamentos={lancamentos}
                  competencia={competencia}
                  viewMode={effectiveViewMode}
                  showCaixaMode={showCaixaMode}
                  onChangeViewMode={setViewMode}
                  creditCards={creditCards}
                  bankAccounts={bankAccounts}
                  invoicePayments={invoicePayments}
                  lastSavedNotice={lastSavedNotice}
                  onDismissLastSavedNotice={() => setLastSavedNotice(null)}
                  onChangeCompetencia={setCompetencia}
                  onUpdate={handleUpdateLancamento}
                  onDelete={handleDeleteLancamento}
                  onNavigateQuickAdd={() => setActiveTab('chat')}
                />
              )}
              {activeTab === 'conciliacao' && (
                <ReconciliationView
                  lancamentos={lancamentos}
                  competencia={competencia}
                  userApiKey={savedApiKey}
                  creditCards={creditCards}
                  bankAccounts={bankAccounts}
                  invoicePayments={invoicePayments}
                  accountTransfers={accountTransfers}
                  userDisplayName={activeUserInfo.displayName}
                  onChangeCompetencia={setCompetencia}
                  onApplyReconciliation={handleApplyReconciliation}
                  onRecordInvoicePayment={handleRecordInvoicePayment}
                  onUndoInvoicePayment={handleUndoInvoicePayment}
                  onRecordAccountTransfer={handleRecordAccountTransfer}
                  onUndoAccountTransfer={handleUndoAccountTransfer}
                  onUpdateLancamento={handleUpdateLancamento}
                  onNavigateSettings={() => setActiveTab('configuracoes')}
                />
              )}
              {activeTab === 'configuracoes' && (
                <SettingsView
                  user={activeUserInfo}
                  savedApiKey={savedApiKey}
                  apiKeyUpdatedAt={apiKeyUpdatedAt}
                  bankAccounts={bankAccounts}
                  onSaveBankAccounts={handleSaveBankAccounts}
                  creditCards={creditCards}
                  onSaveCreditCards={handleSaveCreditCards}
                  showCaixaMode={showCaixaMode}
                  onToggleShowCaixaMode={handleToggleShowCaixaMode}
                  theme={theme}
                  onToggleTheme={setTheme}
                  onSaveApiKey={handleSaveApiKey}
                  onClearApiKey={handleClearApiKey}
                  onSignOut={handleSignOut}
                  onGoogleLogin={handleGoogleLogin}
                />
              )}
            </>
          )}
        </div>
      </main>

      {/* Mobile Fixed Bottom Tab Bar (64px) */}
      <nav
        aria-label="Navegação inferior"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {NAV_ITEMS.map(({ id, shortLabel, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 h-full min-h-[44px] transition-colors ${
                  active
                    ? 'text-teal-700 dark:text-teal-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="text-[10px] tracking-tight whitespace-nowrap">{shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Subtle feedback toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-toast"
          className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-50 flex items-center gap-2 max-w-[calc(100vw-2rem)] sm:max-w-md rounded-xl bg-slate-900 dark:bg-white px-4 py-2.5 text-xs font-medium text-white dark:text-slate-900 shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 text-teal-400 dark:text-teal-700 shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
