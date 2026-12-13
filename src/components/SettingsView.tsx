import React, { useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Shield,
  Star,
  Sun,
  Trash2,
} from 'lucide-react';
import type { CreditCardConfig } from '../types/finance';
import { normalizeCreditCards, validateCreditCard } from '../utils/finance';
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
  creditCards: CreditCardConfig[];
  onSaveCreditCards: (cards: CreditCardConfig[]) => Promise<void>;
  theme: 'light' | 'dark';
  onToggleTheme: (theme: 'light' | 'dark') => void;
  onSaveApiKey: (key: string) => Promise<void>;
  onClearApiKey: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onGoogleLogin: () => Promise<void>;
}

const RECOMMENDED_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}`;

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  savedApiKey,
  apiKeyUpdatedAt,
  creditCards,
  onSaveCreditCards,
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
  const [copiedRules, setCopiedRules] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);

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
      await onSaveCreditCards(normalized);
      resetCardForm();
      setCardStatus(
        user.isDemo
          ? 'Cartões atualizados nesta sessão de demonstração.'
          : `Cartões salvos com segurança em users/${user.uid}/config/cards no Firestore.`
      );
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
      await onSaveCreditCards(normalized);
      const selected = normalized.find((c) => c.id === cardId);
      setCardStatus(selected ? `"${selected.nome}" definido como cartão padrão.` : 'Cartão padrão atualizado.');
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

  const handleCopyRules = async () => {
    try {
      await navigator.clipboard.writeText(RECOMMENDED_FIRESTORE_RULES);
      setCopiedRules(true);
      setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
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
                Cadastre o dia de fechamento e vencimento para calcular automaticamente a competência das compras no crédito. Salvo em{' '}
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
                      Fecha dia {String(card.diaFechamento).padStart(2, '0')} · Vence dia{' '}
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

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6">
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

              <div className="sm:col-span-3">
                <label
                  htmlFor="card-fechamento-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Dia fechamento
                </label>
                <input
                  id="card-fechamento-input"
                  type="number"
                  min={1}
                  max={31}
                  value={cardFechamento}
                  onChange={(e) => setCardFechamento(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-white focus:border-teal-600 focus:outline-none min-h-[42px]"
                />
              </div>

              <div className="sm:col-span-3">
                <label
                  htmlFor="card-vencimento-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Dia vencimento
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

      {/* Firestore Rules Helper */}
      <details className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <summary className="flex items-center justify-between gap-2 cursor-pointer list-none font-display text-sm font-semibold text-slate-900 dark:text-white">
          <span className="inline-flex items-center gap-2">
            <Shield className="h-4 w-4 text-teal-700 dark:text-teal-400" aria-hidden="true" />
            <span>Regras recomendadas para o Firestore (control-cost-74148)</span>
          </span>
        </summary>
        <div className="mt-3 space-y-2.5">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Garanta no Console do Firebase que apenas o usuário autenticado possa ler e gravar em <code className="font-mono">users/&#123;uid&#125;</code>:
          </p>
          <div className="relative">
            <pre className="overflow-x-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-200">
              {RECOMMENDED_FIRESTORE_RULES}
            </pre>
            <button
              type="button"
              onClick={handleCopyRules}
              className="absolute right-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {copiedRules ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>
        </div>
      </details>
    </div>
  );
};
