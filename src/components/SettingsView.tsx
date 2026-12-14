import React, { useState } from 'react';
import {
  Check,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Star,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  BANK_ACCOUNT_COLORS,
  type BankAccountConfig,
  type CreditCardConfig,
} from '../types/finance';
import {
  normalizeBankAccounts,
  normalizeCreditCards,
  validateBankAccount,
  validateCreditCard,
} from '../utils/finance';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsUserInfo {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string | null;
  isDemo: boolean;
}

interface SettingsViewProps {
  user: SettingsUserInfo;
  savedApiKey: string;
  apiKeyUpdatedAt: string;
  bankAccounts: BankAccountConfig[];
  onSaveBankAccounts: (accounts: BankAccountConfig[]) => Promise<void>;
  creditCards: CreditCardConfig[];
  onSaveCreditCards: (cards: CreditCardConfig[]) => Promise<number | void>;
  showCaixaMode: boolean;
  onToggleShowCaixaMode: (enabled: boolean) => Promise<void>;
  theme: 'light' | 'dark';
  onToggleTheme: (theme: 'light' | 'dark') => void;
  onSaveApiKey: (key: string) => Promise<void>;
  onClearApiKey: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onGoogleLogin: () => Promise<void>;
}


export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  savedApiKey,
  apiKeyUpdatedAt,
  bankAccounts,
  onSaveBankAccounts,
  creditCards,
  onSaveCreditCards,
  showCaixaMode,
  onToggleShowCaixaMode,
  theme,
  onToggleTheme,
  onSaveApiKey,
  onClearApiKey,
  onSignOut,
  onGoogleLogin,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState(savedApiKey);
  const [showKey, setShowKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [avatarBroken, setAvatarBroken] = useState(false);

  // Bank Accounts CRUD state
  const [accountFormOpen, setAccountFormOpen] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accountNome, setAccountNome] = useState('');
  const [accountCor, setAccountCor] = useState<string>(BANK_ACCOUNT_COLORS[0].hex);
  const [accountPadrao, setAccountPadrao] = useState(false);
  const [savingAccounts, setSavingAccounts] = useState(false);
  const [accountStatus, setAccountStatus] = useState<string | null>(null);
  const [accountErrors, setAccountErrors] = useState<string[]>([]);

  // Credit Cards CRUD state
  const [cardFormOpen, setCardFormOpen] = useState(false);
  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [cardNome, setCardNome] = useState('');
  const [cardFechamento, setCardFechamento] = useState('25');
  const [cardVencimento, setCardVencimento] = useState('5');
  const [cardPadrao, setCardPadrao] = useState(false);
  const [savingCards, setSavingCards] = useState(false);
  const [cardStatus, setCardStatus] = useState<string | null>(null);
  const [cardErrors, setCardErrors] = useState<string[]>([]);
  const [savingDisplayPrefs, setSavingDisplayPrefs] = useState(false);
  const [displayPrefsError, setDisplayPrefsError] = useState<string | null>(null);

  const resetAccountForm = () => {
    setAccountFormOpen(false);
    setEditingAccountId(null);
    setAccountNome('');
    setAccountCor(BANK_ACCOUNT_COLORS[bankAccounts.length % BANK_ACCOUNT_COLORS.length].hex);
    setAccountPadrao(bankAccounts.length === 0);
    setAccountErrors([]);
  };

  const openNewAccountForm = () => {
    setEditingAccountId(null);
    setAccountNome('');
    setAccountCor(BANK_ACCOUNT_COLORS[bankAccounts.length % BANK_ACCOUNT_COLORS.length].hex);
    setAccountPadrao(bankAccounts.length === 0);
    setAccountErrors([]);
    setAccountStatus(null);
    setAccountFormOpen(true);
  };

  const openEditAccountForm = (acc: BankAccountConfig) => {
    setEditingAccountId(acc.id);
    setAccountNome(acc.nome);
    setAccountCor(acc.cor || BANK_ACCOUNT_COLORS[0].hex);
    setAccountPadrao(acc.padrao);
    setAccountErrors([]);
    setAccountStatus(null);
    setAccountFormOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors = validateBankAccount(
      { nome: accountNome, cor: accountCor },
      bankAccounts,
      editingAccountId || undefined
    );
    if (errors.length > 0) {
      setAccountErrors(errors);
      return;
    }

    setSavingAccounts(true);
    setAccountErrors([]);
    setAccountStatus(null);
    try {
      const targetId =
        editingAccountId || `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const updatedList = editingAccountId
        ? bankAccounts.map((a) =>
            a.id === editingAccountId
              ? {
                  ...a,
                  nome: accountNome.trim(),
                  cor: accountCor,
                  padrao: accountPadrao,
                }
              : a
          )
        : [
            ...bankAccounts,
            {
              id: targetId,
              nome: accountNome.trim(),
              cor: accountCor,
              padrao: accountPadrao || bankAccounts.length === 0,
            },
          ];

      const normalized = normalizeBankAccounts(
        updatedList,
        accountPadrao ? targetId : undefined
      );
      await onSaveBankAccounts(normalized);
      resetAccountForm();
      setAccountStatus(
        user.isDemo
          ? 'Contas bancárias atualizadas nesta sessão de demonstração.'
          : `Contas salvas com segurança em users/${user.uid}/accounts no Firestore.`
      );
    } catch (err) {
      setAccountErrors([err instanceof Error ? err.message : 'Erro ao salvar conta bancária.']);
    } finally {
      setSavingAccounts(false);
    }
  };

  const handleSetDefaultAccount = async (accountId: string) => {
    setSavingAccounts(true);
    setAccountErrors([]);
    setAccountStatus(null);
    try {
      const normalized = normalizeBankAccounts(bankAccounts, accountId);
      await onSaveBankAccounts(normalized);
      const selected = normalized.find((a) => a.id === accountId);
      setAccountStatus(
        selected
          ? `"${selected.nome}" definida como conta principal.`
          : 'Conta principal atualizada.'
      );
    } catch (err) {
      setAccountErrors([
        err instanceof Error ? err.message : 'Erro ao atualizar conta principal.',
      ]);
    } finally {
      setSavingAccounts(false);
    }
  };

  const handleDeleteAccount = async (acc: BankAccountConfig) => {
    if (bankAccounts.length <= 1) {
      setAccountErrors(['Mantenha pelo menos uma conta bancária cadastrada.']);
      return;
    }
    setSavingAccounts(true);
    setAccountErrors([]);
    setAccountStatus(null);
    try {
      const remaining = normalizeBankAccounts(
        bankAccounts.filter((a) => a.id !== acc.id)
      );
      await onSaveBankAccounts(remaining);
      if (editingAccountId === acc.id) {
        resetAccountForm();
      }
      setAccountStatus(`Conta "${acc.nome}" removida.`);
    } catch (err) {
      setAccountErrors([err instanceof Error ? err.message : 'Erro ao remover conta bancária.']);
    } finally {
      setSavingAccounts(false);
    }
  };

  const resetCardForm = () => {
    setCardFormOpen(false);
    setEditingCardId(null);
    setCardNome('');
    setCardFechamento('25');
    setCardVencimento('5');
    setCardPadrao(creditCards.length === 0);
    setCardErrors([]);
  };

  const openNewCardForm = () => {
    setEditingCardId(null);
    setCardNome('');
    setCardFechamento('25');
    setCardVencimento('5');
    setCardPadrao(creditCards.length === 0);
    setCardErrors([]);
    setCardStatus(null);
    setCardFormOpen(true);
  };

  const openEditCardForm = (card: CreditCardConfig) => {
    setEditingCardId(card.id);
    setCardNome(card.nome);
    setCardFechamento(String(card.diaFechamento));
    setCardVencimento(String(card.diaVencimento));
    setCardPadrao(card.padrao);
    setCardErrors([]);
    setCardStatus(null);
    setCardFormOpen(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const fech = Number(cardFechamento);
    const venc = Number(cardVencimento);
    const errors = validateCreditCard(
      { nome: cardNome, diaFechamento: fech, diaVencimento: venc },
      creditCards,
      editingCardId || undefined
    );
    if (errors.length > 0) {
      setCardErrors(errors);
      return;
    }

    setSavingCards(true);
    setCardErrors([]);
    setCardStatus(null);
    try {
      const targetId = editingCardId || `card_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const updatedList = editingCardId
        ? creditCards.map((c) =>
            c.id === editingCardId
              ? {
                  ...c,
                  nome: cardNome.trim(),
                  diaFechamento: fech,
                  diaVencimento: venc,
                  padrao: cardPadrao,
                }
              : c
          )
        : [
            ...creditCards,
            {
              id: targetId,
              nome: cardNome.trim(),
              diaFechamento: fech,
              diaVencimento: venc,
              padrao: cardPadrao || creditCards.length === 0,
            },
          ];

      const normalized = normalizeCreditCards(
        updatedList,
        cardPadrao ? targetId : undefined
      );
      const recalculatedCount = (await onSaveCreditCards(normalized)) || 0;
      resetCardForm();
      const baseMsg = user.isDemo
        ? 'Cartões atualizados nesta sessão de demonstração.'
        : `Cartões salvos com segurança em users/${user.uid}/config/cards no Firestore.`;
      const recalcSuffix =
        recalculatedCount > 0
          ? ` ${recalculatedCount} ${
              recalculatedCount === 1
                ? 'lançamento pendente recalculado.'
                : 'lançamentos pendentes recalculados.'
            }`
          : '';
      setCardStatus(`${baseMsg}${recalcSuffix}`);
    } catch (err) {
      setCardErrors([err instanceof Error ? err.message : 'Erro ao salvar cartão de crédito.']);
    } finally {
      setSavingCards(false);
    }
  };

  const handleSetDefaultCard = async (cardId: string) => {
    setSavingCards(true);
    setCardErrors([]);
    setCardStatus(null);
    try {
      const normalized = normalizeCreditCards(creditCards, cardId);
      const recalculatedCount = (await onSaveCreditCards(normalized)) || 0;
      const selected = normalized.find((c) => c.id === cardId);
      const baseMsg = selected
        ? `"${selected.nome}" definido como cartão padrão.`
        : 'Cartão padrão atualizado.';
      const recalcSuffix =
        recalculatedCount > 0
          ? ` ${recalculatedCount} ${
              recalculatedCount === 1
                ? 'lançamento pendente recalculado.'
                : 'lançamentos pendentes recalculados.'
            }`
          : '';
      setCardStatus(`${baseMsg}${recalcSuffix}`);
    } catch (err) {
      setCardErrors([err instanceof Error ? err.message : 'Erro ao atualizar cartão padrão.']);
    } finally {
      setSavingCards(false);
    }
  };

  const handleDeleteCard = async (card: CreditCardConfig) => {
    setSavingCards(true);
    setCardErrors([]);
    setCardStatus(null);
    try {
      const remaining = normalizeCreditCards(creditCards.filter((c) => c.id !== card.id));
      await onSaveCreditCards(remaining);
      if (editingCardId === card.id) {
        resetCardForm();
      }
      setCardStatus(`Cartão "${card.nome}" removido.`);
    } catch (err) {
      setCardErrors([err instanceof Error ? err.message : 'Erro ao remover cartão.']);
    } finally {
      setSavingCards(false);
    }
  };

  const handleToggleCaixaPreference = async () => {
    if (savingDisplayPrefs) return;
    setSavingDisplayPrefs(true);
    setDisplayPrefsError(null);
    try {
      await onToggleShowCaixaMode(!showCaixaMode);
    } catch (err) {
      setDisplayPrefsError(
        err instanceof Error ? err.message : 'Erro ao salvar preferência de exibição.'
      );
    } finally {
      setSavingDisplayPrefs(false);
    }
  };

  const initials = user.displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || 'FF';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyInput.trim()) {
      setKeyError('Cole uma chave válida da Gemini API antes de salvar.');
      return;
    }
    setKeyError(null);
    setKeyStatus(null);
    setSavingKey(true);
    try {
      await onSaveApiKey(apiKeyInput.trim());
      setKeyStatus(
        user.isDemo
          ? 'Chave salva nesta sessão de demonstração.'
          : `Chave salva com segurança em users/${user.uid}/config/api no Firestore.`
      );
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Erro ao salvar chave.');
    } finally {
      setSavingKey(false);
    }
  };

  const handleClear = async () => {
    setSavingKey(true);
    setKeyError(null);
    setKeyStatus(null);
    try {
      await onClearApiKey();
      setApiKeyInput('');
      setKeyStatus('Chave removida.');
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Erro ao remover chave.');
    } finally {
      setSavingKey(false);
    }
  };


  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Configurações
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Conta conectada, sua chave Gemini API no Firestore e preferências do aplicativo
        </p>
      </div>

      {/* Account Card */}
      <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {user.photoURL && !avatarBroken ? (
              <img
                src={user.photoURL}
                alt={`Foto de ${user.displayName}`}
                referrerPolicy="no-referrer"
                onError={() => setAvatarBroken(true)}
                className="h-12 w-12 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-700 text-white font-display font-bold text-sm shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-base font-semibold text-slate-900 dark:text-white truncate">
                {user.displayName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.email}
                {user.isDemo ? ' · Modo demonstração local' : ' · Sincronizado com Firebase'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user.isDemo && (
              <button
                type="button"
                onClick={onGoogleLogin}
                className="rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 transition-colors min-h-[42px] whitespace-nowrap"
              >
                Entrar com Google
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[42px] whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{user.isDemo ? 'Sair da demo' : 'Sair da conta'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Gemini API Key Config (Firestore users/{uid}/config/api) */}
      <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <KeyRound className="h-5 w-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Chave da API Gemini (BYOK)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Armazenada exclusivamente no seu documento privado{' '}
              <code className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                users/{user.uid}/config/api
              </code>{' '}
              no Firestore para que nenhuma chave fique fixa no código-fonte.
            </p>
          </div>
        </div>

        {keyStatus && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
          >
            {keyStatus}
          </div>
        )}

        {keyError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            {keyError}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label htmlFor="gemini-api-key-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Gemini API Key
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  id="gemini-api-key-input"
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-3.5 pr-11 py-2.5 font-mono text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? 'Ocultar chave API' : 'Mostrar chave API'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {apiKeyUpdatedAt && savedApiKey && (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Chave configurada · Atualizada em{' '}
                {new Date(apiKeyUpdatedAt).toLocaleString('pt-BR')}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={savingKey}
              className="rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[44px]"
            >
              {savingKey ? 'Salvando...' : 'Salvar chave'}
            </button>
            {savedApiKey && (
              <button
                type="button"
                disabled={savingKey}
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors min-h-[44px]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Remover chave</span>
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Bank Accounts & Credit Cards side-by-side on desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Bank Accounts Management (Firestore users/{uid}/accounts) */}
        <section
          data-testid="settings-bank-accounts"
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Landmark className="h-5 w-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Contas Bancárias
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Origem de receitas e gastos à vista (Pix, débito, boleto). Sem saldo acumulado. Salvo em{' '}
                  <code className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    users/{user.uid}/accounts
                  </code>
                  .
                </p>
              </div>
            </div>

            {!accountFormOpen && (
              <button
                type="button"
                onClick={openNewAccountForm}
                data-testid="add-bank-account-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors min-h-[40px] whitespace-nowrap shrink-0 self-start"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Adicionar conta</span>
              </button>
            )}
          </div>

          {accountStatus && (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
            >
              {accountStatus}
            </div>
          )}

          {accountErrors.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-1"
            >
              {accountErrors.map((err) => (
                <p key={err}>{err}</p>
              ))}
            </div>
          )}

          {bankAccounts.length === 0 && !accountFormOpen ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-4 py-6 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Nenhuma conta cadastrada
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Cadastre bancos como Itaú, C6 Bank ou Nubank para separar Pix, débito e extratos por conta.
              </p>
            </div>
          ) : (
            bankAccounts.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                {bankAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    data-testid={`bank-account-row-${acc.id}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-slate-50/50 dark:bg-slate-950/40"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span
                          aria-hidden="true"
                          className="h-3 w-3 rounded-xs shrink-0"
                          style={{ backgroundColor: acc.cor }}
                        />
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {acc.nome}
                        </p>
                        {acc.padrao && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap">
                            <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                            <span>Principal</span>
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {acc.padrao
                          ? 'Pré-selecionada em Pix, débito, boletos e recebimentos'
                          : 'Disponível para seleção e conciliação de extrato'}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!acc.padrao && (
                        <button
                          type="button"
                          disabled={savingAccounts}
                          onClick={() => handleSetDefaultAccount(acc.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-300 disabled:opacity-50 transition-colors min-h-[36px] whitespace-nowrap"
                        >
                          <Star className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Principal</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingAccounts}
                        onClick={() => openEditAccountForm(acc)}
                        aria-label={`Editar conta ${acc.nome}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={savingAccounts || bankAccounts.length <= 1}
                        onClick={() => handleDeleteAccount(acc)}
                        title={
                          bankAccounts.length <= 1
                            ? 'Mantenha ao menos uma conta cadastrada'
                            : `Remover conta ${acc.nome}`
                        }
                        aria-label={`Remover conta ${acc.nome}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-40 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {accountFormOpen && (
            <form
              onSubmit={handleSaveAccount}
              data-testid="bank-account-form"
              className="rounded-xl border border-teal-200/80 dark:border-teal-900/70 bg-teal-50/40 dark:bg-teal-950/20 p-4 space-y-3.5"
            >
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {editingAccountId ? 'Editar conta bancária' : 'Nova conta bancária'}
              </p>

              <div>
                <label
                  htmlFor="account-nome-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Nome do banco / conta
                </label>
                <input
                  id="account-nome-input"
                  type="text"
                  value={accountNome}
                  onChange={(e) => setAccountNome(e.target.value)}
                  placeholder="Ex.: Itaú, C6 Bank, Nubank"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Cor de identificação
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {BANK_ACCOUNT_COLORS.map((colorOpt) => {
                    const selected = accountCor === colorOpt.hex;
                    return (
                      <button
                        key={colorOpt.hex}
                        type="button"
                        onClick={() => setAccountCor(colorOpt.hex)}
                        aria-label={`Cor ${colorOpt.label}`}
                        aria-pressed={selected}
                        title={colorOpt.label}
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-transform ${
                          selected
                            ? 'border-slate-900 dark:border-white scale-105 ring-2 ring-teal-600/40'
                            : 'border-slate-200 dark:border-slate-700 hover:scale-105'
                        }`}
                        style={{ backgroundColor: colorOpt.hex }}
                      >
                        {selected && <Check className="h-4 w-4 text-white" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={accountPadrao}
                  onChange={(e) => setAccountPadrao(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>Definir como conta principal (padrão)</span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingAccounts}
                  onClick={resetAccountForm}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[40px]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingAccounts}
                  data-testid="save-bank-account-btn"
                  className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[40px]"
                >
                  {savingAccounts
                    ? 'Salvando...'
                    : editingAccountId
                    ? 'Salvar alterações'
                    : 'Salvar conta'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Credit Cards Management (Firestore users/{uid}/config/cards) */}
        <section
          data-testid="settings-credit-cards"
          className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
        >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <CreditCard className="h-5 w-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Cartões de Crédito
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Cadastre o dia de virada da fatura e o vencimento para calcular automaticamente a competência das compras no crédito. Salvo em{' '}
                <code className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  users/{user.uid}/config/cards
                </code>
                .
              </p>
            </div>
          </div>

          {!cardFormOpen && (
            <button
              type="button"
              onClick={openNewCardForm}
              data-testid="add-credit-card-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors min-h-[40px] whitespace-nowrap shrink-0 self-start"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Adicionar cartão</span>
            </button>
          )}
        </div>

        {cardStatus && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
          >
            {cardStatus}
          </div>
        )}

        {cardErrors.length > 0 && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-1"
          >
            {cardErrors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        )}

        {/* Registered Cards List */}
        {creditCards.length === 0 && !cardFormOpen ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Nenhum cartão de crédito cadastrado
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Cadastre seus cartões (ex.: Nubank, Itaú) para lançar compras na fatura correta automaticamente.
            </p>
          </div>
        ) : (
          creditCards.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
              {creditCards.map((card) => (
                <div
                  key={card.id}
                  data-testid={`credit-card-row-${card.id}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-slate-50/50 dark:bg-slate-950/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {card.nome}
                      </p>
                      {card.padrao && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                          <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span>Padrão</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Vira dia {String(card.diaFechamento).padStart(2, '0')} · Vence dia{' '}
                      {String(card.diaVencimento).padStart(2, '0')}
                      {card.diaVencimento < card.diaFechamento && (
                        <span className="font-sans text-slate-400 dark:text-slate-500">
                          {' '}
                          (fatura vence no mês seguinte)
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!card.padrao && (
                      <button
                        type="button"
                        disabled={savingCards}
                        onClick={() => handleSetDefaultCard(card.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-600 hover:text-teal-700 dark:hover:text-teal-300 disabled:opacity-50 transition-colors min-h-[36px] whitespace-nowrap"
                      >
                        <Star className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Definir padrão</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingCards}
                      onClick={() => openEditCardForm(card)}
                      aria-label={`Editar cartão ${card.nome}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={savingCards}
                      onClick={() => handleDeleteCard(card)}
                      aria-label={`Remover cartão ${card.nome}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {/* Inline Add / Edit Card Form */}
        {cardFormOpen && (
          <form
            onSubmit={handleSaveCard}
            data-testid="credit-card-form"
            className="rounded-xl border border-teal-200/80 dark:border-teal-900/70 bg-teal-50/40 dark:bg-teal-950/20 p-4 space-y-3.5"
          >
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {editingCardId ? 'Editar cartão de crédito' : 'Novo cartão de crédito'}
            </p>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="card-nome-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Nome do cartão
                </label>
                <input
                  id="card-nome-input"
                  type="text"
                  value={cardNome}
                  onChange={(e) => setCardNome(e.target.value)}
                  placeholder="Ex.: Nubank, Itaú, Inter"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                <div className="sm:col-span-8">
                  <label
                    htmlFor="card-fechamento-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Dia de virada da fatura (Melhor dia de compra)
                  </label>
                  <input
                    id="card-fechamento-input"
                    type="number"
                    min={1}
                    max={31}
                    aria-describedby="card-fechamento-help"
                    value={cardFechamento}
                    onChange={(e) => setCardFechamento(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
                  />
                  <p
                    id="card-fechamento-help"
                    className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400"
                  >
                    Primeiro dia em que a compra já cai na próxima fatura. Se o banco mostra &apos;Melhor dia&apos; (ex.: C6), use o mesmo número; se mostra &apos;Fecha em&apos; (ex.: XP), some +1 (ex.: fecha 28 → coloque 29).
                  </p>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="card-vencimento-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Dia de vencimento
                  </label>
                  <input
                    id="card-vencimento-input"
                    type="number"
                    min={1}
                    max={31}
                    value={cardVencimento}
                    onChange={(e) => setCardVencimento(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
                  />
                </div>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={cardPadrao}
                onChange={(e) => setCardPadrao(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Definir como cartão padrão para compras no crédito</span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingCards}
                onClick={resetCardForm}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[40px]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingCards}
                data-testid="save-credit-card-btn"
                className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[40px]"
              >
                {savingCards ? 'Salvando...' : editingCardId ? 'Salvar alterações' : 'Salvar cartão'}
              </button>
            </div>
          </form>
        )}
        </section>
      </div>

      {/* Display Preferences (Firestore users/{uid}/config/preferences) */}
      <section
        data-testid="settings-display-preferences"
        className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-3"
      >
        <div>
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Preferências de exibição
          </h2>
        </div>

        {displayPrefsError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs text-rose-800 dark:text-rose-200"
          >
            {displayPrefsError}
          </div>
        )}

        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <label
              htmlFor="toggle-show-caixa-mode"
              className="block text-sm font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              Exibir visão de Caixa (vencimento das faturas)
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Mostra o seletor Consumo / Caixa no Dashboard e em Lançamentos para enxergar as faturas de cartão no mês em que o boleto vence.
            </p>
          </div>

          <button
            id="toggle-show-caixa-mode"
            type="button"
            role="switch"
            aria-checked={showCaixaMode}
            disabled={savingDisplayPrefs}
            data-testid="toggle-show-caixa-mode"
            onClick={handleToggleCaixaPreference}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-2 dark:focus:ring-offset-slate-900 disabled:opacity-60 mt-0.5 ${
              showCaixaMode ? 'bg-teal-700' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span className="sr-only">Exibir visão de Caixa (vencimento das faturas)</span>
            <span
              aria-hidden="true"
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                showCaixaMode ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Appearance & PWA Install */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Aparência
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Escolha o tema visual do aplicativo
          </p>
          <div className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => onToggleTheme('light')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors min-h-[38px] ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Claro</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleTheme('dark')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors min-h-[38px] ${
                theme === 'dark'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Escuro</span>
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Instalar no dispositivo (PWA)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Use em tela cheia como aplicativo nativo no celular ou computador
          </p>
          <PWAInstallButton />
        </section>
      </div>
    </div>
  );
};
