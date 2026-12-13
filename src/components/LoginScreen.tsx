import React from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  MessageSquareText,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<void>;
  onDemoMode: () => void;
  loading: boolean;
  error: string | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: (theme: 'light' | 'dark') => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onGoogleLogin,
  onDemoMode,
  loading,
  error,
  theme = 'light',
  onToggleTheme,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-5 py-3.5">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white font-display font-bold text-sm">
              FF
            </span>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              FinFluxo
            </span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {onToggleTheme && (
              <button
                type="button"
                onClick={() => onToggleTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label={theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'}
                aria-pressed={theme === 'dark'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors min-h-[36px] whitespace-nowrap"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    <span className="hidden sm:inline">Modo claro</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                    <span className="hidden sm:inline">Modo escuro</span>
                  </>
                )}
              </button>
            )}
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-5 py-10 md:py-16">
        <div className="grid w-full grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
          {/* Left editorial value column */}
          <div className="lg:col-span-7 space-y-6">
            <p className="text-sm font-medium text-teal-700 dark:text-teal-400">
              Controle financeiro pessoal em Reais (R$)
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12] max-w-2xl">
              Registre gastos conversando, concilie extratos e domine suas parcelas.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
              Lance despesas em linguagem natural com IA Gemini, gere automaticamente parcelas futuras no Firebase Firestore e acompanhe cada categoria e serviço no celular ou desktop.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="space-y-1.5 pt-3">
                <MessageSquareText className="h-5 w-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Chat com IA Gemini
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Digite &ldquo;300 tênis na Centauro em 3x&rdquo; e confirme as 3 parcelas mensais prontas.
                </p>
              </div>
              <div className="space-y-1.5 pt-3">
                <CheckCircle2 className="h-5 w-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Conciliação Inteligente
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Suba seu CSV ou cole o extrato para cruzar datas, valores e itens só do banco.
                </p>
              </div>
              <div className="space-y-1.5 pt-3">
                <BarChart3 className="h-5 w-5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Dashboard Interativo
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Clique nas categorias para abrir subcategorias, ranking de serviços e parcelas futuras.
                </p>
              </div>
            </div>
          </div>

          {/* Right sign-in panel */}
          <div className="lg:col-span-5">
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
              <div className="space-y-2">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Acesse sua conta
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Entre com sua conta Google para sincronizar lançamentos e sua chave Gemini no Firestore.
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
                >
                  {error}
                </div>
              )}

              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  onClick={onGoogleLogin}
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-3 rounded-xl bg-teal-700 px-5 py-3.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors min-h-[48px]"
                >
                  <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                    />
                  </svg>
                  <span>{loading ? 'Conectando ao Google...' : 'Entrar com Google'}</span>
                </button>

                <button
                  type="button"
                  onClick={onDemoMode}
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-5 py-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[44px]"
                >
                  <span>Explorar modo demonstração</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-6 flex items-start gap-2.5 border-t border-slate-100 dark:border-slate-800 pt-5 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-4 w-4 shrink-0 text-teal-700 dark:text-teal-400 mt-0.5" aria-hidden="true" />
                <p>
                  Seus dados ficam isolados sob o seu identificador Firebase (<code className="font-mono text-[11px]">users/&#123;uid&#125;</code>) e sua chave Gemini é configurada por você em Configurações.
                </p>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
};
