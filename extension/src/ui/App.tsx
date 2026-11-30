import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Wallet, Globe, ScrollText, Settings as Cog, Lock, PanelRight } from 'lucide-react';
import { call } from './api';
import { OrionMark, cx, ease } from './kit';
import type { WalletView } from '../lib/messages';
import type { Family } from '../lib/networks';
import Onboarding from './screens/Onboarding';
import Unlock from './screens/Unlock';
import Home from './screens/Home';
import Sites from './screens/Sites';
import DevLog from './screens/DevLog';
import Settings from './screens/Settings';

type Tab = 'wallet' | 'sites' | 'log' | 'settings';
const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'wallet', label: 'Wallet', icon: Wallet },
  { id: 'sites', label: 'Sites', icon: Globe },
  { id: 'log', label: 'Log', icon: ScrollText },
  { id: 'settings', label: 'Settings', icon: Cog },
];

export default function App() {
  const [view, setView] = useState<WalletView | null>(null);
  const [tab, setTab] = useState<Tab>('wallet');
  const [family, setFamilyState] = useState<Family>(() => (localStorage.getItem('orion:family') as Family) || 'evm');
  const setFamily = (f: Family) => {
    localStorage.setItem('orion:family', f);
    setFamilyState(f);
  };

  useEffect(() => {
    call<WalletView>({ type: 'ui:state' }).then(setView);
  }, []);

  if (!view) return <div className="h-full grid place-items-center"><OrionMark className="w-10 h-10 animate-pulse" /></div>;
  if (!view.hasVault) return <Onboarding onDone={setView} />;
  if (!view.unlocked) return <Unlock onDone={setView} />;

  const isSidePanel = typeof location !== 'undefined' && location.pathname.includes('sidepanel');
  const canOpenSidePanel = !isSidePanel && typeof chrome !== 'undefined' && !!chrome.sidePanel?.open;
  const openSidePanel = async () => {
    try {
      const win = await chrome.windows.getCurrent();
      if (win?.id) {
        await chrome.sidePanel.open({ windowId: win.id });
        window.close();
      }
    } catch {
      /* ignore if browser denies opening side panel */
    }
  };

  return (
    <div className="h-full flex flex-col bg-paper">
      <header className="h-12 px-4 flex items-center justify-between shrink-0 border-b border-white/[0.07] bg-paper/90 backdrop-blur-sm">
        <span className="flex items-center gap-2">
          <OrionMark className="w-6 h-6 text-ink" />
          <span className="font-serif text-[19px] leading-none tracking-[-0.01em]">Orion</span>
          <span className="text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-white/[0.08] text-muted">Dev</span>
        </span>
        <div className="flex items-center gap-1">
          {canOpenSidePanel && (
            <button onClick={openSidePanel} className="inline-flex items-center gap-1 h-8 px-2 rounded-lg text-[11.5px] font-medium text-muted hover:text-ink hover:bg-white/[0.07] transition-colors cursor-pointer" aria-label="Open side panel" title="Dock in Side Panel">
              <PanelRight size={14} />
              <span>Dock</span>
            </button>
          )}
          <button onClick={async () => setView(await call({ type: 'ui:lock' }))} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] text-muted hover:text-ink hover:bg-white/[0.07] transition-colors cursor-pointer" aria-label="Lock" title="Lock wallet">
            <Lock size={14} />
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 relative overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div key={tab} className="absolute inset-0 overflow-y-auto" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.22, ease }}>
            {tab === 'wallet' && <Home view={view} setView={setView} family={family} setFamily={setFamily} />}
            {tab === 'sites' && <Sites />}
            {tab === 'log' && <DevLog />}
            {tab === 'settings' && <Settings view={view} setView={setView} />}
          </motion.div>
        </AnimatePresence>
      </main>

      <nav className="shrink-0 px-3 pb-3 pt-1.5 bg-gradient-to-t from-paper via-paper to-transparent">
        <div className="flex p-1 rounded-[15px] bg-[#161820]/95 border border-white/[0.08] shadow-[0_10px_28px_-10px_rgba(0,0,0,0.8)]">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)} className={cx('relative flex-1 h-11 rounded-[11px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer', tab === id ? 'text-ink' : 'text-muted hover:text-ink/85')}>
              {tab === id && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-[11px] bg-[#242733] border border-white/[0.08] shadow-[0_2px_10px_-2px_rgba(0,0,0,0.5)]" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
              <Icon size={16} className="relative" />
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
