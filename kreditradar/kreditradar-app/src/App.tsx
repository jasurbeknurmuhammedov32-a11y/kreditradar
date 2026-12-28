import {
  Building2,
  Calculator,
  PhoneCall,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminPanel } from './components/AdminPanel.tsx';
import { BanksTab } from './components/BanksTab.tsx';
import { BrandLogo } from './components/BrandLogo.tsx';
import { CalculatorTab } from './components/CalculatorTab.tsx';
import { DebtsTab } from './components/DebtsTab.tsx';
import { DisclaimerModal } from './components/DisclaimerModal.tsx';
import { PinModal } from './components/PinModal.tsx';
import { ProtectionTab } from './components/ProtectionTab.tsx';
import { SosTab } from './components/SosTab.tsx';
import { type LoanType, type NavTab, type PublicAppState } from './types.ts';
import { syncOfficialDataClient } from './utils/clientAi.ts';
import {
  fetchBanksFromSupabase,
  fetchVideoLessonsFromSupabase,
  getPublicStateFromStorage,
  recordCalculationLocally,
} from './utils/clientStore.ts';

const NAV_ITEMS: Array<{ id: NavTab; label: string; Icon: typeof Building2 }> = [
  { id: 'banklar', label: 'Banklar', Icon: Building2 },
  { id: 'kalkulyator', label: 'Kalkulyator', Icon: Calculator },
  { id: 'himoya', label: 'Himoya', Icon: ShieldCheck },
  { id: 'sos', label: 'Yordam', Icon: PhoneCall },
  { id: 'qarzlarim', label: 'Qarzlarim', Icon: Wallet },
];

export interface TelegramWebAppUser {
  id: string;
  firstName?: string;
}

interface TelegramWebAppInstance {
  ready?: () => void;
  expand?: () => void;
  initData?: string;
  initDataUnsafe?: {
    user?: { id?: number | string; first_name?: string };
  };
}

interface TelegramWindow extends Window {
  Telegram?: { WebApp?: TelegramWebAppInstance };
}

const TG_USER_ID_CACHE_KEY = 'kreditradar_tg_user_id';

function cacheTelegramUserId(id: string): void {
  if (!/^\d{4,20}$/.test(id)) return;
  try {
    localStorage.setItem(TG_USER_ID_CACHE_KEY, id);
  } catch {
    // Ignore storage errors
  }
}

function readCachedTelegramUserId(): string | null {
  try {
    const cached = (localStorage.getItem(TG_USER_ID_CACHE_KEY) || '').replace(/[^\d]/g, '');
    return /^\d{4,20}$/.test(cached) ? cached : null;
  } catch {
    return null;
  }
}

export function getTelegramWebAppUser(): TelegramWebAppUser | null {
  const tg = (window as TelegramWindow).Telegram?.WebApp;

  // 1) Check initDataUnsafe.user
  const unsafeUser = tg?.initDataUnsafe?.user;
  if (unsafeUser?.id !== undefined && unsafeUser?.id !== null && String(unsafeUser.id).trim()) {
    const cleanId = String(unsafeUser.id).replace(/[^\d]/g, '');
    if (cleanId) {
      cacheTelegramUserId(cleanId);
      return { id: cleanId, firstName: unsafeUser.first_name };
    }
  }

  // 2) Parse user JSON from initData, then tgWebAppData from window.location.hash and window.location.search
  try {
    const hashStr = window.location.hash.replace(/^#/, '');
    const hashParams = new URLSearchParams(hashStr);
    const searchParams = new URLSearchParams(window.location.search);
    const candidates = [
      tg?.initData || '',
      hashParams.get('tgWebAppData') || '',
      searchParams.get('tgWebAppData') || '',
      hashStr,
    ].filter(Boolean);

    for (const rawData of candidates) {
      const variants = [rawData];
      try {
        const once = decodeURIComponent(rawData);
        if (once !== rawData) variants.push(once);
        const twice = decodeURIComponent(once);
        if (twice !== once) variants.push(twice);
      } catch {
        // Keep raw variant
      }

      for (const variant of variants) {
        const userParam = new URLSearchParams(variant).get('user');
        if (!userParam) continue;
        const userJson = userParam.startsWith('{') ? userParam : decodeURIComponent(userParam);
        const parsed = JSON.parse(userJson) as { id?: number | string; first_name?: string };
        const cleanId = parsed?.id !== undefined ? String(parsed.id).replace(/[^\d]/g, '') : '';
        if (cleanId) {
          cacheTelegramUserId(cleanId);
          return { id: cleanId, firstName: parsed.first_name };
        }
      }
    }
  } catch {
    // Fall through to cached ID
  }

  // 3) Fallback to previously cached real Telegram user ID (survives Direct Link launches omitting initDataUnsafe)
  const cachedId = readCachedTelegramUserId();
  return cachedId ? { id: cachedId } : null;
}

export function getTelegramUserId(): string | null {
  const user = getTelegramWebAppUser();
  if (user?.id) {
    cacheTelegramUserId(user.id);
    return user.id;
  }
  return readCachedTelegramUserId();
}

export default function App() {
  const [appState, setAppState] = useState<PublicAppState>(() => getPublicStateFromStorage());
  const [telegramUser, setTelegramUser] = useState<TelegramWebAppUser | null>(() =>
    getTelegramWebAppUser(),
  );
  const [activeTab, setActiveTab] = useState<NavTab>('banklar');
  const [showDisclaimer, setShowDisclaimer] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kreditradar_disclaimer_seen') !== 'true';
    } catch {
      return true;
    }
  });

  // Hidden Admin access via 3 consecutive taps on logo
  const logoTapsRef = useRef<number[]>([]);
  const [showPinModal, setShowPinModal] = useState(false);
  // Admin session token held strictly in memory (never stored in localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);

  // Calculator prefill from BankDetailSheet
  const [prefill, setPrefill] = useState<{ rate?: number; bankName?: string; loanType?: LoanType }>(
    {},
  );

  // Lightweight toast notification
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const autoSyncTriggeredRef = useRef(false);

  const fetchState = useCallback(() => {
    setAppState(getPublicStateFromStorage());
  }, []);

  // Initialize Telegram WebApp SDK on mount and retry briefly for mobile/Desktop detection
  useEffect(() => {
    const detectAndStore = () => {
      const tg = (window as TelegramWindow).Telegram?.WebApp;
      try {
        tg?.ready?.();
        tg?.expand?.();
      } catch {
        // Ignore outside Telegram environment
      }
      const detected = getTelegramWebAppUser();
      if (detected) {
        cacheTelegramUserId(detected.id);
        setTelegramUser((prev) =>
          prev?.id === detected.id && prev?.firstName === detected.firstName ? prev : detected,
        );
        return Boolean(detected.firstName);
      }
      return false;
    };

    if (detectAndStore()) return;
    const timers = [100, 300, 750].map((delay) =>
      setTimeout(() => {
        detectAndStore();
      }, delay),
    );
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);

  // Fetch video lessons and synced bank tariffs from Supabase on load
  useEffect(() => {
    fetchVideoLessonsFromSupabase()
      .then((res) => {
        if (res.fromSupabase) {
          setAppState(res.state);
        }
      })
      .catch(() => {
        // Keep local cache silently
      });
    fetchBanksFromSupabase()
      .then((res) => {
        if (res.fromSupabase) {
          setAppState(res.state);
        }
      })
      .catch(() => {
        // Keep local cache silently
      });
  }, []);

  // Silently trigger 24-hour direct Gemini official auto-sync when app opens
  useEffect(() => {
    if (autoSyncTriggeredRef.current) return;
    autoSyncTriggeredRef.current = true;
    const current = getPublicStateFromStorage();
    const lastMs = current.syncMeta?.lastSyncedAt ? Date.parse(current.syncMeta.lastSyncedAt) : 0;
    const isStale = !lastMs || !Number.isFinite(lastMs) || Date.now() - lastMs >= 24 * 60 * 60 * 1000;
    if (isStale) {
      syncOfficialDataClient('auto')
        .then((result) => {
          if (result?.state && !result.skipped) {
            setAppState(result.state);
          }
        })
        .catch(() => {
          // Silent background failure
        });
    }
  }, []);

  // Apply selected theme preset on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', appState.settings.theme);
  }, [appState.settings.theme]);

  const handleAcceptDisclaimer = () => {
    setShowDisclaimer(false);
    try {
      localStorage.setItem('kreditradar_disclaimer_seen', 'true');
    } catch {
      // Ignore
    }
  };

  const handleLogoTap = () => {
    const now = Date.now();
    const recent = [...logoTapsRef.current.filter((t) => now - t < 1800), now];
    logoTapsRef.current = recent;
    if (recent.length >= 3) {
      logoTapsRef.current = [];
      if (adminToken) {
        setShowAdminPanel(true);
      } else {
        setShowPinModal(true);
      }
    }
  };

  const handleAdminLogout = () => {
    setAdminToken(null);
    setShowAdminPanel(false);
    showToast('Admin sessiyasi yopildi.');
  };

  const handleCopy = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(label);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(label);
      }
    },
    [showToast],
  );

  const handleShareText = useCallback(
    async (title: string, text: string) => {
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, text });
          return;
        } catch {
          // Fallback to copy
        }
      }
      await handleCopy(text, 'Hisob natijasi ulashish uchun nusxalandi');
    },
    [handleCopy],
  );

  const handleCalculateWithRate = (rate: number, bankName: string, loanType: LoanType) => {
    setPrefill({ rate, bankName, loanType });
    setActiveTab('kalkulyator');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogCalc = () => {
    setAppState(recordCalculationLocally());
  };

  const handleNavigate = (tab: NavTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#EEF2F6] text-[#0F172A]">
      {/* Sticky Top Header (Clean 3-zone contract; NO visible Admin button) */}
      <header className="kr-glass-header sticky top-0 z-30 pt-safe">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-6 px-4 md:px-6">
          {/* Zone 1: Brand mark (3 consecutive taps open hidden Admin PIN modal) */}
          <button
            type="button"
            onClick={handleLogoTap}
            aria-label={appState.settings.brandName}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] rounded-xl"
          >
            <BrandLogo
              src={appState.settings.brandLogoUrl}
              alt={appState.settings.brandName}
              fallbackText={appState.settings.brandLogo}
              className="h-9 w-9 rounded-xl"
            />
            <span className="text-[17px] font-bold tracking-tight text-[#0F172A]">
              {appState.settings.brandName}
            </span>
          </button>

          {/* Zone 2: Desktop top navigation */}
          <nav className="hidden items-center gap-6 md:flex" aria-label="Asosiy menyu">
            {NAV_ITEMS.map(({ id, label }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNavigate(id)}
                  className={`relative py-1 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-[#1E3A8A]' : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full bg-[#1E3A8A]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <a
            href="tel:712000044"
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-xl bg-[#0F172A] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] whitespace-nowrap"
          >
            71 200-00-44
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pb-28 pt-5 md:px-6 md:pb-12">
        {activeTab === 'banklar' && (
          <BanksTab
            banks={appState.banks}
            banners={appState.settings.banners}
            policyRate={appState.settings.cbuIndicators.policyRate}
            onNavigate={handleNavigate}
            onCalculateWithRate={handleCalculateWithRate}
          />
        )}

        {activeTab === 'kalkulyator' && (
          <CalculatorTab
            banners={appState.settings.banners}
            prefillRate={prefill.rate}
            prefillBankName={prefill.bankName}
            prefillLoanType={prefill.loanType}
            onNavigate={handleNavigate}
            onShareText={handleShareText}
            onCalculationLogged={handleLogCalc}
          />
        )}

        {activeTab === 'himoya' && (
          <ProtectionTab
            customQaCards={appState.customQaCards}
            customVideos={appState.customVideos}
            onCopy={handleCopy}
          />
        )}

        {activeTab === 'sos' && (
          <SosTab
            customScripts={appState.customScripts}
            telegramUser={telegramUser}
            onCopy={handleCopy}
            onAppealSubmitted={() => void fetchState()}
          />
        )}

        {activeTab === 'qarzlarim' && (
          <DebtsTab telegramUser={telegramUser} onToast={showToast} />
        )}

        {/* Quiet Footer */}
        <footer className="mt-10 border-t border-slate-200/80 pt-5 text-center text-xs text-slate-500">
          {appState.settings.brandName} · Mustaqil axborot va moliyaviy himoya platformasi · Bank yoki MMT emas
        </footer>
      </main>

      {/* Glass Bottom Navigation (5 buttons — mobile Telegram Mini App ergonomics) */}
      <nav
        className="kr-glass-nav fixed bottom-0 left-0 right-0 z-40 pb-safe md:hidden"
        aria-label="Pastki menyu"
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-1">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleNavigate(id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                  active ? 'text-[#1E3A8A]' : 'text-slate-500 hover:text-[#0F172A]'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} />
                <span className="text-[10px] font-semibold tracking-tight">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Entry Disclaimer */}
      {showDisclaimer && (
        <DisclaimerModal
          brandName={appState.settings.brandName}
          logoUrl={appState.settings.brandLogoUrl}
          onAccept={handleAcceptDisclaimer}
        />
      )}

      {/* Hidden Admin PIN Modal */}
      {showPinModal && (
        <PinModal
          onClose={() => setShowPinModal(false)}
          onSuccess={(token) => {
            setAdminToken(token);
            setShowPinModal(false);
            setShowAdminPanel(true);
            showToast('Admin panelga muvaffaqiyatli kirildi.');
          }}
        />
      )}

      {/* Full Admin Panel */}
      {showAdminPanel && adminToken && (
        <AdminPanel
          token={adminToken}
          state={appState}
          onStateUpdate={setAppState}
          onClose={() => setShowAdminPanel(false)}
          onLogout={handleAdminLogout}
          onCopy={handleCopy}
          onToast={showToast}
        />
      )}

      {/* Non-blocking Toast */}
      {toast && (
        <div className="fixed bottom-22 left-1/2 z-50 w-max max-w-[92vw] -translate-x-1/2 mx-auto rounded-xl bg-[#0F172A] px-4 py-2.5 text-center text-xs font-semibold leading-snug text-white shadow-xl break-words md:bottom-6 animate-pop-in">
          {toast}
        </div>
      )}
    </div>
  );
}
