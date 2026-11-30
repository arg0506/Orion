import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Ban, ExternalLink, Gauge, Globe, Loader2, Zap } from 'lucide-react';
import { call } from '../api';
import { Badge, Button, Copy_, ErrorText, Sheet, ago, cx, fmt, short } from '../kit';
import { explorerTxUrl, type Network } from '../../lib/networks';
import type { TrackedTx } from '../../lib/chains/types';
import { Comet, Medallion, PlanetEmblem, Stipple } from '../art/Engraving';
import { NetworkLogo } from '../art/ChainLogo';

const STATUS: Record<TrackedTx['status'], { label: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' | 'info' }> = {
  pending: { label: 'Pending', tone: 'info' },
  confirmed: { label: 'Confirmed', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
  expired: { label: 'Expired', tone: 'warn' },
  replaced: { label: 'Replaced', tone: 'neutral' },
};

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export default function Activity({ txs, networks, onChange }: { txs: TrackedTx[]; networks: Network[]; onChange: () => void }) {
  const anyPending = txs.some((t) => t.status === 'pending');
  const now = useNow(anyPending);
  const [selected, setSelected] = useState<TrackedTx | null>(null);
  const activeTx = selected ? txs.find((t) => t.id === selected.id) ?? selected : null;
  const activeNet = activeTx ? networks.find((n) => n.id === activeTx.networkId) : undefined;
  return (
    <section className="mt-5">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-serif text-[20px]">Activity</h2>
        {txs.length > 0 && (
          <span className="flex items-center gap-1 text-[12px] text-subtle">
            {anyPending && <Comet width={44} height={18} />}
            {txs.filter((t) => t.status === 'pending').length} pending
          </span>
        )}
      </div>
      {txs.length === 0 ? (
        <div className="rounded-[18px] border border-white/[0.07] bg-card/85 px-5 py-5 text-center">
          <PlanetEmblem kind="ringed" size={78} seed={19} className="mx-auto mb-1" />
          <p className="font-serif text-[18px] leading-tight">Nothing yet</p>
          <p className="text-[12px] text-muted mt-1 leading-relaxed max-w-[260px] mx-auto">Transactions you send from Orion or approve for a site show up here.</p>
        </div>
      ) : (
        <ul className="space-y-2">
          <AnimatePresence initial={false}>
            {txs.slice(0, 30).map((t, i) => (
              <motion.li key={t.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, delay: Math.min(i, 6) * 0.03 }}>
                <TxRow tx={t} net={networks.find((n) => n.id === t.networkId)} now={now} onChange={onChange} onInspect={() => setSelected(t)} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      <Sheet open={!!activeTx} onClose={() => setSelected(null)} title="Transaction details">
        {activeTx && <TxDetails tx={activeTx} net={activeNet} />}
      </Sheet>
    </section>
  );
}

function TxRow({ tx, net, now, onChange, onInspect }: { tx: TrackedTx; net?: Network; now: number; onChange: () => void; onInspect: () => void }) {
  const [busy, setBusy] = useState<'' | 'speed' | 'cancel'>('');
  const [error, setError] = useState('');
  const pending = tx.status === 'pending';
  const canReplace = pending && (tx.family === 'evm' || tx.family === 'stellar') && !tx.replacedBy && tx.kind !== 'cancel';
  const secondsLeft = tx.expiresAt ? Math.max(0, Math.round((tx.expiresAt - now) / 1000)) : null;

  const act = async (kind: 'speed' | 'cancel') => {
    setBusy(kind);
    setError('');
    try {
      await call({ type: kind === 'speed' ? 'ui:speedUp' : 'ui:cancel', id: tx.id });
      onChange();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const title =
    tx.kind === 'cancel' ? 'Cancellation' : tx.kind === 'speedup' ? `Sped up · ${fmt(tx.amount)} ${tx.symbol}` : tx.kind === 'dapp' && !tx.amount ? 'Site transaction' : `Sent ${fmt(tx.amount || '0')} ${tx.symbol}`;

  return (
    <div onClick={onInspect} className={cx('rounded-[16px] border bg-card p-3 transition-colors cursor-pointer hover:border-line-strong', pending ? 'border-rigel/30' : 'border-line')}>
      <div className="flex items-center gap-3">
        <span className="relative shrink-0">
        <span
          className={cx('tile w-9 h-9 shrink-0', tx.kind === 'cancel' ? 'text-muted' : 'text-betel')}
          style={{ background: tx.kind === 'cancel' ? 'linear-gradient(160deg,#232632,#181a22)' : tx.kind === 'dapp' ? 'linear-gradient(160deg,#1d253a,#151b2b)' : 'linear-gradient(160deg,#262328,#1a181c)' }}
        >
          {tx.kind === 'cancel' ? <Ban size={16} /> : tx.kind === 'dapp' ? <Globe size={16} className="text-rigel" /> : tx.kind === 'speedup' ? <Zap size={16} /> : <ArrowUpRight size={16} />}
        </span>
          <span className="absolute -bottom-1 -right-1 grid place-items-center w-[18px] h-[18px] rounded-full bg-[#14161c] border-[1.5px] border-white/25">
            <NetworkLogo networkId={tx.networkId} family={tx.family} size={12} />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium truncate">{title}</p>
          <p className="text-[11px] text-subtle truncate">
            {tx.to && tx.kind !== 'cancel' ? `to ${short(tx.to, 4, 4)} · ` : ''}
            {tx.origin ? `${new URL(tx.origin).host} · ` : ''}
            {net?.name ?? tx.networkId} · {ago(tx.createdAt)}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Badge tone={STATUS[tx.status].tone} dot={pending}>
            {pending && <Loader2 size={10} className="animate-spin -ml-0.5" />}
            {STATUS[tx.status].label}
          </Badge>
          {net?.explorer && tx.hash && (
            <a href={explorerTxUrl(net, tx.hash)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="p-1 text-subtle hover:text-ink" aria-label="Open in explorer">
              <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>

      {pending && (
        <div className="mt-2.5 pt-2.5 border-t border-line" onClick={(e) => e.stopPropagation()}>
          {secondsLeft !== null && (
            <div className="mb-2">
              <div className="flex justify-between text-[11px] text-muted">
                <span>{tx.family === 'solana' ? 'Rebroadcasting until it lands' : 'Valid for'}</span>
                <span className="num">{secondsLeft}s left</span>
              </div>
              <div className="h-1 rounded-full bg-inset mt-1 overflow-hidden">
                <motion.div className="h-full bg-rigel" animate={{ width: `${Math.min(100, (secondsLeft / Math.max(1, Math.round(((tx.expiresAt ?? 0) - tx.createdAt) / 1000))) * 100)}%` }} transition={{ duration: 0.9, ease: 'linear' }} />
              </div>
            </div>
          )}
          {canReplace ? (
            <div className="grid grid-cols-2 gap-2">
              <Button size="sm" icon={<Gauge size={14} />} loading={busy === 'speed'} disabled={!!busy} onClick={() => act('speed')}>
                Speed up
              </Button>
              <Button size="sm" variant="danger" icon={<Ban size={14} />} loading={busy === 'cancel'} disabled={!!busy} onClick={() => act('cancel')}>
                Cancel
              </Button>
            </div>
          ) : tx.family === 'solana' ? (
            <p className="text-[11px] text-subtle leading-snug">Solana can't cancel a sent transaction, but it can't land after its blockhash expires. If it does, no funds move.</p>
          ) : tx.kind === 'cancel' ? (
            <div className="flex items-center gap-2">
              <Stipple kind="eclipse" size={40} seed={9} />
              <p className="text-[11px] text-subtle leading-snug">Racing the original. Whichever lands first wins; the other can never go through.</p>
            </div>
          ) : null}
          <div className="mt-2">
            <ErrorText>{error}</ErrorText>
          </div>
        </div>
      )}
      {tx.error && !pending && <p className="text-[11px] text-subtle mt-2">{tx.error}</p>}
    </div>
  );
}

function DetailRow({ label, value, copyValue, mono = true }: { label: string; value: string; copyValue?: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-2 py-2 border-b border-line last:border-b-0">
      <span className="text-[11.5px] text-subtle shrink-0 pt-0.5">{label}</span>
      <div className="min-w-0 flex items-center gap-1 text-right">
        <span className={cx('text-[12px] break-all', mono && 'font-mono')}>{value}</span>
        {copyValue && <Copy_ value={copyValue} />}
      </div>
    </div>
  );
}

function TxDetails({ tx, net }: { tx: TrackedTx; net?: Network }) {
  const gwei = (wei?: string) => (wei ? `${(Number(wei) / 1e9).toFixed(3).replace(/\.?0+$/, '')} gwei` : '');
  const json = JSON.stringify(tx, null, 2);
  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-3 rounded-[16px] bg-card border border-line p-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Medallion family={tx.family} networkId={tx.networkId} size={34} />
          <div className="min-w-0">
            <p className="font-serif text-[22px] leading-none num">
              {tx.amount ? `${fmt(tx.amount, 6)} ${tx.symbol}` : tx.kind === 'cancel' ? 'Cancellation' : 'Site transaction'}
            </p>
            <p className="text-[11.5px] text-subtle mt-1 truncate">
              {net?.name ?? tx.networkId} · {new Date(tx.createdAt).toLocaleString()}
            </p>
          </div>
        </div>
        <Badge tone={STATUS[tx.status].tone} dot={tx.status === 'pending'}>
          {STATUS[tx.status].label}
        </Badge>
      </div>

      <div className="rounded-[16px] bg-card border border-line px-3.5 py-1">
        <DetailRow label="Kind" value={tx.kind} mono={false} />
        {tx.hash && <DetailRow label="Hash" value={short(tx.hash, 10, 8)} copyValue={tx.hash} />}
        <DetailRow label="From" value={short(tx.from, 8, 6)} copyValue={tx.from} />
        {tx.to && <DetailRow label="To" value={short(tx.to, 8, 6)} copyValue={tx.to} />}
        {tx.origin && <DetailRow label="Site" value={new URL(tx.origin).host} copyValue={tx.origin} mono={false} />}
        {tx.memo && <DetailRow label="Memo" value={tx.memo} mono={false} />}
        {tx.error && <DetailRow label="Error" value={tx.error} mono={false} />}
      </div>

      {tx.evm && (
        <div className="rounded-[16px] bg-card border border-line px-3.5 py-1">
          <DetailRow label="Chain ID" value={String(tx.evm.chainId)} />
          <DetailRow label="Nonce" value={String(tx.evm.nonce)} />
          <DetailRow label="Gas limit" value={tx.evm.gas} />
          <DetailRow label="Max fee" value={gwei(tx.evm.maxFeePerGas)} />
          <DetailRow label="Priority fee" value={gwei(tx.evm.maxPriorityFeePerGas)} />
          {tx.evm.data && <DetailRow label="Calldata" value={short(tx.evm.data, 14, 10)} copyValue={tx.evm.data} />}
        </div>
      )}

      {tx.solana && (
        <div className="rounded-[16px] bg-card border border-line px-3.5 py-1">
          <DetailRow label="Valid until block" value={String(tx.solana.lastValidBlockHeight)} />
        </div>
      )}

      {tx.stellar && (
        <div className="rounded-[16px] bg-card border border-line px-3.5 py-1">
          <DetailRow label="Sequence" value={tx.stellar.sequence} />
          <DetailRow label="Fee" value={`${Number(tx.stellar.fee) / 1e7} XLM (${tx.stellar.fee} stroops)`} />
          {tx.stellar.feeBumpOf && <DetailRow label="Fee-bump of" value={short(tx.stellar.feeBumpOf, 8, 6)} copyValue={tx.stellar.feeBumpOf} />}
          <DetailRow label="XDR" value={short(tx.stellar.xdr, 12, 8)} copyValue={tx.stellar.xdr} />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        <Copy_ value={json} label="Copy JSON" className="h-9 px-3 rounded-[10px] border border-line bg-card" />
        {net?.explorer && tx.hash && (
          <a href={explorerTxUrl(net, tx.hash)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] bg-ink text-paper text-[12.5px] font-medium hover:bg-white">
            <ExternalLink size={13} />
            Open in explorer
          </a>
        )}
      </div>
    </div>
  );
}
