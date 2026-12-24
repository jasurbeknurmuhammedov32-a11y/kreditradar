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
import { INITIAL_BANKS } from './data/banks.ts';
import { DEFAULT_LOGO_URL, type LoanType, type NavTab, type PublicAppState } from './types.ts';

const NAV_ITEMS: Array<{ id: NavTab; label: string; Icon: typeof Building2 }> = [
  { id: 'banklar', label: 'Banklar', Icon: Building2 },
  { id: 'kalkulyator', label: 'Kalkulyator', Icon: Calculator },
  { id: 'himoya', label: 'Himoya', Icon: ShieldCheck },
  { id: 'sos', label: 'Yordam', Icon: PhoneCall },
  { id: 'qarzlarim', label: 'Qarzlarim', Icon: Wallet },
];

const FALLBACK_STATE: PublicAppState = {
  banks: INITIAL_BANKS,
  settings: {
    brandLogo: 'KR',
    brandLogoUrl: DEFAULT_LOGO_URL,
    brandName: 'KreditRadar',
    theme: 'navy',
    channelUsername: '@kreditradar',
    telegramBotConfigured: false,
    banners: [
      {
        id: 'bnr-main',
        enabled: true,
        title: 'Kredit olishdan oldin haqiqiy stavkani tekshiring',
        subtitle: '35 ta bank bo‘yicha shaffof foizlar va 50% qarz yuki nazorati — mutlaqo bepul.',
        imageUrl: '/src/assets/images/fintech_hero_banner_1798143844339.jpg',
        ctaLabel: 'Kalkulyatorga o‘tish',
        ctaUrl: 'internal:kalkulyator',
        expiresAt: '2027-12-31',
      },
      {
        id: 'bnr-katm',
        enabled: true,
        title: 'Nomingizga yashirin kredit olinishidan himoyalaning',
        subtitle: 'KATM kredit taqiqini (stop-kredit) my.gov.uz orqali 1 daqiqada bepul yoqing.',
        ctaLabel: 'SOS markazga o‘tish',
        ctaUrl: 'internal:sos',
        expiresAt: '2027-12-31',
      },
    ],
    cbuIndicators: {
      policyRate: 13.5,
      npl: 4.1,
      ldr: 171.2,
      lcr: 148.6,
      car: 17.4,
      totalLoansTrln: 528.4,
      retailLoansTrln: 176.2,
      corporateLoansTrln: 352.2,
      borrowersMln: 6.4,
      updatedAt: '2026-12-20',
    },
    admins: [],
  },
  customQaCards: [],
  customScripts: [],
  customVideos: [],
  syncMeta: {
    lastSyncedAt: null,
    lastSyncDateDisplay: null,
    sourceSummary: 'CBU.uz / Bankxizmatlari.uz',
    updatedIndicatorsCount: 0,
    updatedBanksCount: 0,
    sources: [],
    status: 'idle',
  },
  stats: {
    totalUsers: 14820,
    activeToday: 1264,
    calculationsCount: 49312,
    appealsCount: 0,
    bankCount: 35,
    mmtCount: 0,
  },
};

export default function App() {
  const [appState, setAppState] = useState<PublicAppState>(FALLBACK_STATE);
  const [activeTab, setActiveTab] = useState<NavTab>('banklar');
  const [showDisclaimer, setShowDisclaimer] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('kr_disclaimer_seen') !== '1';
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

  // Load live backend state and silently trigger 24-hour official auto-sync if due
  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (res.ok) {
        const data = (await res.json()) as PublicAppState;
        setAppState(data);

        if (!autoSyncTriggeredRef.current) {
          const lastMs = data.syncMeta?.lastSyncedAt ? Date.parse(data.syncMeta.lastSyncedAt) : 0;
          const isStale = !lastMs || !Number.isFinite(lastMs) || Date.now() - lastMs >= 24 * 60 * 60 * 1000;
          if (isStale) {
            autoSyncTriggeredRef.current = true;
            fetch('/api/sync/auto', { method: 'POST' })
              .then((r) => (r.ok ? r.json() : null))
              .then((result) => {
                if (result?.state && !result.skipped) {
                  setAppState(result.state as PublicAppState);
                }
              })
              .catch(() => {
                // Silent background sync failure never interrupts user experience
              });
          }
        }
      }
    } catch {
      // Keep clean initial data if offline
    }
  }, []);

  useEffect(() => {
    void fetchState();
  }, [fetchState]);

  // Apply selected theme preset on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', appState.settings.theme);
  }, [appState.settings.theme]);

  const handleAcceptDisclaimer = () => {
    setShowDisclaimer(false);
    try {
      sessionStorage.setItem('kr_disclaimer_seen', '1');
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

  const handleAdminLogout = async () => {
    if (adminToken) {
      fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => {});
    }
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
    fetch('/api/events/calc', { method: 'POST' }).catch(() => {});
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
            onCopy={handleCopy}
            onAppealSubmitted={() => void fetchState()}
          />
        )}

        {activeTab === 'qarzlarim' && <DebtsTab onToast={showToast} />}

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
        <div className="fixed bottom-22 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white shadow-xl md:bottom-6 animate-pop-in whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
