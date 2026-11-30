import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, BookmarkPlus, Check, ChevronDown, Droplets, ExternalLink, RefreshCw, User, X, Zap, Clock } from 'lucide-react';
import { call } from '../api';
import { Button, Copy_, ErrorText, FAMILY_TILE, FamilyTile, Field, Sheet, cx, ease, fmt, inputCls, short } from '../kit';
import type { Contact, WalletView } from '../../lib/messages';
import { recentRecipients, sameAddress } from '../../lib/contacts';
import { explorerAddressUrl, type Family, type Network } from '../../lib/networks';
import type { TrackedTx } from '../../lib/chains/types';
import Activity from './Activity';
import { NetworkLogo } from '../art/ChainLogo';
import { BETEL, Comet, Medallion, PlanetEmblem, RIGEL, Starburst, type BodyKind } from '../art/Engraving';

function AnimatedNumber({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const [prev, setPrev] = useState(0);
  useEffect(() => {
    if (reduced) return setShown(value);
    const c = animate(prev, value, { duration: 1.1, ease, onUpdate: setShown });
    setPrev(value);
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <>{fmt(shown)}</>;
}

export default function Home({ view, setView, family, setFamily }: { view: WalletView; setView: (v: WalletView) => void; family: Family; setFamily: (f: Family) => void }) {
  const net = view.networks.find((n) => n.id === view.active[family])!;
  const address = view.accounts[family] ?? '';
  const [balance, setBalance] = useState<{ amount: string; exists: boolean } | null>(null);
  const [balErr, setBalErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [sheet, setSheet] = useState<null | 'send' | 'receive' | 'networks'>(null);
  const [faucetMsg, setFaucetMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [faucetBusy, setFaucetBusy] = useState(false);
  const [txs, setTxs] = useState<TrackedTx[]>([]);
  const [party, setParty] = useState<null | string>(null);
  const reqSeq = useRef(0);
  const celebrate = (text: string) => {
    setParty(text);
    setTimeout(() => setParty(null), 1900);
  };

  const loadBalance = useCallback(async () => {
    const id = ++reqSeq.current;
    setLoading(true);
    setBalErr('');
    try {
      const res = await call<{ amount: string; exists: boolean }>({ type: 'ui:balance', family });
      if (reqSeq.current !== id) return;
      setBalance(res);
    } catch (e: any) {
      if (reqSeq.current !== id) return;
      setBalance(null);
      console.warn('balance failed', e);
      setBalErr(net.kind === 'local' ? `Can't reach ${net.rpcUrl.replace(/^https?:\/\//, '')}. Is your local node running?` : `Can't reach ${net.name} right now. Check your connection or switch networks.`);
    } finally {
      if (reqSeq.current === id) setLoading(false);
    }
  }, [family, net.id]);

  const loadTxs = useCallback(async () => setTxs(await call<TrackedTx[]>({ type: 'ui:txs' })), []);

  useEffect(() => {
    setBalance(null);
    setFaucetMsg(null);
    loadBalance();
  }, [loadBalance]);
  useEffect(() => {
    loadTxs();
    const id = setInterval(() => {
      loadTxs();
    }, 2000);
    return () => clearInterval(id);
  }, [loadTxs]);
  // Refresh the balance when one of this chain's transactions settles.
  const settledKey = txs.filter((t) => t.family === family && t.status !== 'pending').length;
  useEffect(() => {
    if (settledKey) loadBalance();
  }, [settledKey]);

  const faucet = async () => {
    if (net.faucet?.kind === 'link') return window.open(net.faucet.url, '_blank');
    setFaucetBusy(true);
    setFaucetMsg(null);
    try {
      const text = await call<string>({ type: 'ui:faucet', family });
      setFaucetMsg({ ok: true, text });
      celebrate('Funded.');
      loadBalance();
    } catch (e: any) {
      setFaucetMsg({ ok: false, text: e.message });
    } finally {
      setFaucetBusy(false);
    }
  };

  const familyTxs = txs.filter((t) => t.family === family);
  const pendingHere = familyTxs.some((t) => t.status === 'pending');
  const heroPlanet: { kind: BodyKind; accent: string; seed: number } = balErr
    ? { kind: 'eclipse', accent: '#d93b4b', seed: 13 }
    : family === 'evm'
      ? { kind: 'ringed', accent: RIGEL, seed: 7 }
      : family === 'solana'
        ? { kind: 'crescent', accent: '#7ef0c8', seed: 17 }
        : { kind: 'sphere', accent: BETEL, seed: 29 };

  return (
    <div className="relative h-full flex flex-col">
      {/* Chain switcher */}
      <div className="px-4 pt-3 pb-2">
        <div className="flex p-1 rounded-[13px] bg-[#161820] border border-white/[0.07]">
          {(['evm', 'solana', 'stellar'] as Family[]).map((f) => (
            <button key={f} onClick={() => setFamily(f)} className={cx('relative flex-1 h-9 rounded-[10px] flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer', family === f ? 'text-ink' : 'text-muted hover:text-ink')}>
              {family === f && <motion.span layoutId="family-pill" className="absolute inset-0 rounded-[10px] bg-[#242733] border border-white/[0.08] shadow-[0_2px_8px_-2px_rgba(0,0,0,0.45)]" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
              <span className="relative flex items-center gap-1.5">
                <FamilyTile family={f} size={20} />
                {FAMILY_TILE[f].label}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {/* Balance hero card */}
        <AnimatePresence mode="wait">
          <motion.div key={family} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.24, ease }}>
            <div className="hero-card relative mt-1 rounded-[20px] p-4 text-ink overflow-hidden">
              <div className="pointer-events-none absolute -right-5 top-4 opacity-45">
                <PlanetEmblem kind={heroPlanet.kind} size={118} seed={heroPlanet.seed} tone="light" accent={heroPlanet.accent} />
              </div>

              <div className="relative z-10 flex items-center justify-between gap-2">
                <button onClick={() => setSheet('networks')} className="inline-flex items-center gap-1.5 h-7 pl-1.5 pr-2 rounded-[9px] bg-white/[0.09] hover:bg-white/[0.15] text-[12px] font-medium text-ink transition-colors cursor-pointer">
                  <NetworkLogo networkId={net.id} family={family} size={16} />
                  <span className="truncate max-w-[125px]">{net.name}</span>
                  <span className={cx('w-1.5 h-1.5 rounded-full', net.kind === 'mainnet' ? 'bg-bad' : net.kind === 'local' ? 'bg-rigel' : 'bg-ok')} />
                  <ChevronDown size={12} className="text-white/60" />
                </button>
                <div className="flex items-center gap-0.5">
                  <Copy_ value={address} label={short(address, 5, 4)} className="!text-white/80 hover:!text-white hover:!bg-white/[0.1]" />
                  {net.explorer && (
                    <a href={explorerAddressUrl(net, address)} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.1] transition-colors" aria-label="Open in explorer">
                      <ExternalLink size={13} />
                    </a>
                  )}
                </div>
              </div>

              <div className="relative z-10 mt-4 flex items-end gap-2 min-h-[46px]">
                {balance ? (
                  <p className="min-w-0 font-serif text-[38px] leading-[0.95] tracking-[-0.03em] num truncate text-ink">
                    <AnimatedNumber value={Number(balance.amount)} />
                    <span className="text-[18px] text-white/55 ml-2 tracking-normal">{net.symbol}</span>
                  </p>
                ) : balErr ? (
                  <div className="min-w-0 flex-1 flex items-start gap-2 rounded-[12px] bg-bad/15 border border-bad/25 px-3 py-2">
                    <AlertCircle size={15} className="text-[#ff8f99] shrink-0 mt-0.5" />
                    <p className="text-[12px] text-[#ffd4d8] leading-snug">{balErr}</p>
                  </div>
                ) : (
                  <span className="h-10 w-40 rounded-lg bg-white/[0.1] animate-pulse" />
                )}
                <button onClick={loadBalance} className="ml-auto mb-0.5 p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/[0.1] shrink-0 transition-colors cursor-pointer" aria-label="Refresh balance">
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
              </div>

              {balance && !balance.exists && (
                <p className="relative z-10 text-[11.5px] text-amber-200/90 bg-amber-400/10 border border-amber-300/20 rounded-[10px] px-2.5 py-1.5 mt-3 leading-snug">
                  Not activated on ledger yet — use Faucet or send at least 1 {net.symbol}.
                </p>
              )}
              {net.kind === 'mainnet' && (
                <p className="relative z-10 text-[11.5px] text-rose-200 bg-rose-500/15 border border-rose-400/25 rounded-[10px] px-2.5 py-1.5 mt-3">
                  Mainnet active: real funds are at stake.
                </p>
              )}

              <div className="relative z-10 mt-4 grid grid-cols-3 gap-2">
                <Button
                  className="!bg-ink !text-paper hover:!bg-white !border-0 shadow-[0_6px_16px_-8px_rgba(0,0,0,0.85)]"
                  icon={<ArrowUpRight size={15} />}
                  onClick={() => setSheet('send')}
                >
                  Send
                </Button>
                <Button
                  className="!bg-white/[0.09] !text-ink !border-white/[0.12] hover:!bg-white/[0.16]"
                  icon={<ArrowDownLeft size={15} />}
                  onClick={() => setSheet('receive')}
                >
                  Receive
                </Button>
                <Button
                  className="!bg-white/[0.09] !text-ink !border-white/[0.12] hover:!bg-white/[0.16]"
                  icon={<Droplets size={14} />}
                  disabled={!net.faucet}
                  loading={faucetBusy}
                  onClick={faucet}
                  title={net.faucet?.label ?? 'No faucet on this network'}
                >
                  Faucet
                </Button>
              </div>

              <AnimatePresence>
                {faucetMsg && (
                  <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className={cx('relative z-10 text-[12px] mt-3 px-2.5 py-1.5 rounded-[10px]', faucetMsg.ok ? 'text-emerald-200 bg-emerald-500/15' : 'text-rose-200 bg-rose-500/15')}>
                    {faucetMsg.text}
                  </motion.p>
                )}
              </AnimatePresence>
            </div>

            {pendingHere && (
              <div className="mt-2.5 flex items-center justify-between rounded-[12px] bg-rigel/[0.08] border border-rigel/20 px-3 py-1.5 text-[12px] text-rigel font-medium">
                <span>Transaction in flight</span>
                <Comet width={68} height={18} />
              </div>
            )}
          </motion.div>
        </AnimatePresence>

        <Activity txs={familyTxs} networks={view.networks} onChange={loadTxs} />
      </div>

      <Sheet open={sheet === 'send'} onClose={() => setSheet(null)} title={`Send ${net.symbol}`}>
        <SendForm family={family} net={net} balance={balance} address={address} txs={familyTxs} onSent={() => { setSheet(null); loadTxs(); celebrate('Sent.'); }} />
      </Sheet>
      {/* Celebration: an engraved starburst */}
      <Starburst show={!!party} word={party ?? undefined} />

      <Sheet open={sheet === 'receive'} onClose={() => setSheet(null)} title="Receive">
        <div className="flex flex-col items-center text-center">
          <motion.div initial={{ rotate: -6, scale: 0.9, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 140, damping: 14 }} className="p-3.5 rounded-[20px] bg-white border border-white/20 shadow-[0_12px_30px_-14px_rgba(0,0,0,0.8)]">
            <QRCodeSVG value={address} size={168} bgColor="#ffffff" fgColor="#141414" />
          </motion.div>
          <p className="font-mono text-[12px] break-all mt-4 px-2 leading-relaxed">{address}</p>
          <div className="mt-2">
            <Copy_ value={address} label="Copy address" />
          </div>
          <p className="text-[12px] text-subtle mt-3">Only send {net.symbol} on {net.name} to this address.</p>
        </div>
      </Sheet>
      <Sheet open={sheet === 'networks'} onClose={() => setSheet(null)} title="Network">
        <NetworkList view={view} family={family} onPick={async (id) => { setView(await call({ type: 'ui:setNetwork', family, networkId: id })); setSheet(null); }} />
      </Sheet>
    </div>
  );
}

export { Sheet };

function NetworkList({ view, family, onPick }: { view: WalletView; family: Family; onPick: (id: string) => void }) {
  const nets = view.networks.filter((n) => n.family === family && (view.showMainnets || n.kind !== 'mainnet'));
  const groups: [string, Network[]][] = [
    ['Testnets', nets.filter((n) => n.kind === 'testnet')],
    ['Local', nets.filter((n) => n.kind === 'local')],
    ['Mainnets', nets.filter((n) => n.kind === 'mainnet')],
  ];
  return (
    <div className="space-y-4">
      {groups.filter(([, l]) => l.length).map(([label, list]) => (
        <div key={label}>
          <p className="text-[11px] font-medium text-subtle mb-1.5 uppercase tracking-wide">{label}</p>
          <div className="rounded-[16px] bg-card border border-line divide-y divide-line overflow-hidden">
            {list.map((n) => (
              <button key={n.id} onClick={() => onPick(n.id)} className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-white/[0.04] cursor-pointer">
                <span className="relative">
                  <Medallion family={n.family} networkId={n.id} size={32} />
                  <span className={cx('absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#14161c]', n.kind === 'mainnet' ? 'bg-bad' : n.kind === 'local' ? 'bg-rigel' : 'bg-ok')} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px]">{n.name}</span>
                  <span className="block text-[11px] text-subtle font-mono truncate">{n.chainId ? `chain ${n.chainId} · ` : ''}{n.rpcUrl.replace(/^https?:\/\//, '')}</span>
                </span>
                {view.active[family] === n.id && <Check size={16} />}
              </button>
            ))}
          </div>
        </div>
      ))}
      {!view.showMainnets && <p className="text-[12px] text-subtle">Mainnets are hidden. Turn them on in Settings.</p>}
    </div>
  );
}

function SendForm({ family, net, balance, address, txs, onSent }: { family: Family; net: Network; balance: { amount: string } | null; address: string; txs: TrackedTx[]; onSent: () => void }) {
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [speed, setSpeed] = useState<'fast' | 'normal'>('fast');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [saving, setSaving] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactErr, setContactErr] = useState('');

  useEffect(() => {
    call<Contact[]>({ type: 'ui:contacts' }).then(setContacts).catch(() => {});
  }, []);

  const familyContacts = contacts.filter((c) => c.family === family);
  const recents = recentRecipients(txs, family, contacts, address, 4);
  const alreadySaved = !!to.trim() && familyContacts.some((c) => sameAddress(family, c.address, to));

  const saveContact = async () => {
    setContactErr('');
    try {
      const next = await call<Contact[]>({ type: 'ui:saveContact', family, name: contactName, address: to });
      setContacts(next);
      setContactName('');
      setSaving(false);
    } catch (e: any) {
      setContactErr(e.message);
    }
  };

  const removeContact = async (id: string) => {
    setContacts(await call<Contact[]>({ type: 'ui:deleteContact', id }));
  };

  const memoBytes = new TextEncoder().encode(memo).length;
  const amt = Number(amount);
  const tooMuch = balance && amt > Number(balance.amount);
  const speedHelp: Record<Family, string> = {
    evm: 'Fast tips 2x the suggested priority fee. You can still speed up or cancel while it is pending.',
    solana: 'Fast pays a higher priority fee and Orion rebroadcasts until it lands or the blockhash expires (~60s).',
    stellar: 'Fast uses the 90th-percentile fee and a 30-second window. You can speed up or cancel while pending.',
  };
  return (
    <form
      className="space-y-3.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          await call({ type: 'ui:send', family, to, amount, memo: memo || undefined, speed });
          onSent();
        } catch (err: any) {
          setError(err.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field
        label="To"
        trailing={
          to.trim().length > 6 && !alreadySaved && (
            <button type="button" onClick={() => { setSaving((s) => !s); setContactErr(''); }} className="inline-flex items-center gap-1 text-rigel hover:underline cursor-pointer">
              <BookmarkPlus size={12} />
              {saving ? 'Cancel' : 'Save contact'}
            </button>
          )
        }
      >
        <input className={cx(inputCls(), 'font-mono text-[13px]')} spellCheck={false} autoComplete="off" placeholder={family === 'evm' ? '0x…' : family === 'stellar' ? 'G…' : 'Solana address'} value={to} onChange={(e) => setTo(e.target.value)} autoFocus />
      </Field>

      <AnimatePresence>
        {saving && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="rounded-[12px] bg-inset p-2.5 space-y-2">
            <div className="flex gap-2">
              <input className="flex-1 h-8 rounded-[8px] bg-card border border-line px-2.5 text-[12.5px] focus:outline-none focus:border-ink" placeholder="Contact name (e.g. Treasury)" value={contactName} onChange={(e) => setContactName(e.target.value)} />
              <Button type="button" size="sm" variant="primary" disabled={!contactName.trim()} onClick={saveContact}>
                Save
              </Button>
            </div>
            {contactErr && <p className="text-[11.5px] text-bad">{contactErr}</p>}
          </motion.div>
        )}
      </AnimatePresence>

      {(familyContacts.length > 0 || recents.length > 0) && (
        <div className="flex flex-wrap gap-1.5">
          {familyContacts.map((c) => (
            <span key={c.id} className={cx('inline-flex items-center gap-1 h-7 pl-2 pr-1 rounded-full border text-[11.5px] transition-colors', sameAddress(family, to, c.address) ? 'bg-ink text-paper border-ink' : 'bg-card border-line text-ink hover:border-line-strong')}>
              <button type="button" onClick={() => { setTo(c.address); setSaving(false); }} className="inline-flex items-center gap-1 cursor-pointer">
                <User size={11} className="opacity-70" />
                <span className="font-medium max-w-[90px] truncate">{c.name}</span>
              </button>
              <button type="button" onClick={() => removeContact(c.id)} className="p-0.5 rounded-full opacity-55 hover:opacity-100 cursor-pointer" aria-label={`Remove ${c.name}`}>
                <X size={11} />
              </button>
            </span>
          ))}
          {recents.map((addr) => (
            <button key={addr} type="button" onClick={() => setTo(addr)} className={cx('inline-flex items-center gap-1 h-7 px-2 rounded-full border text-[11px] font-mono transition-colors cursor-pointer', sameAddress(family, to, addr) ? 'bg-ink text-paper border-ink' : 'bg-inset border-white/[0.08] text-muted hover:text-ink')}>
              <Clock size={10} />
              {short(addr, 4, 4)}
            </button>
          ))}
        </div>
      )}
      <Field label="Amount" error={tooMuch ? 'More than your balance' : undefined} trailing={balance && <button type="button" className="text-rigel" onClick={() => setAmount(balance.amount)}>Balance {fmt(balance.amount)}</button>}>
        <div className="relative">
          <input className={cx(inputCls(!!tooMuch), 'font-serif !text-[22px] !h-14 pr-14 num')} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(',', '.'))} />
          <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-muted">{net.symbol}</span>
        </div>
      </Field>
      {family === 'stellar' && (
        <Field label="Memo (optional)" error={memoBytes > 28 ? `${memoBytes}/28 bytes` : undefined} trailing={<span className="text-subtle num">{memoBytes}/28</span>}>
          <input className={inputCls(memoBytes > 28)} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="e.g. invoice 1042" />
        </Field>
      )}
      <div>
        <div className="flex p-1 rounded-[12px] bg-inset">
          {(['fast', 'normal'] as const).map((s) => (
            <button type="button" key={s} onClick={() => setSpeed(s)} className={cx('relative flex-1 h-9 rounded-[9px] text-[13px] flex items-center justify-center gap-1.5', speed === s ? 'text-ink' : 'text-muted')}>
              {speed === s && <motion.span layoutId="speed-pill" className="absolute inset-0 rounded-[9px] bg-card shadow-sm" />}
              <span className="relative flex items-center gap-1.5">{s === 'fast' ? <Zap size={14} /> : <Clock size={14} />}{s === 'fast' ? 'Fast' : 'Normal'}</span>
            </button>
          ))}
        </div>
        <p className="text-[12px] text-subtle mt-1.5 leading-snug">{speedHelp[family]}</p>
      </div>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" variant="primary" size="lg" className="w-full" loading={busy} disabled={!to || !amount || !!tooMuch || memoBytes > 28}>
        {amount && !isNaN(amt) && amt > 0 ? `Send ${fmt(amount)} ${net.symbol}` : 'Send'}
      </Button>
    </form>
  );
}
