import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Info, ShieldAlert, Zap } from 'lucide-react';
import { call } from './api';
import { Badge, Button, Card, Copy_, FamilyTile, OrionMark, Rise, SplitWords, cx, short } from './kit';
import Unlock from './screens/Unlock';
import { Annotation, Astrolabe, Orrery, Stipple } from './art/Engraving';
import type { Approval as A, WalletView } from '../lib/messages';
import type { SimulationResult, TxExplanation, TxPermission } from '../lib/explain/types';

const TITLES: Record<A['kind'], string> = {
  connect: 'Connect to this site?',
  signMessage: 'Sign this message?',
  signTypedData: 'Sign this data?',
  sendTransaction: 'Send this transaction?',
  signTransaction: 'Sign this transaction?',
  addChain: 'Add this network?',
};

export default function Approval() {
  const id = location.hash.slice(1);
  const [a, setA] = useState<A | null | undefined>(undefined);
  const [view, setView] = useState<WalletView | null>(null);
  const [speed, setSpeed] = useState<'fast' | 'normal'>('fast');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<A | null>({ type: 'ui:approval:get', id }).then(setA);
    call<WalletView>({ type: 'ui:state' }).then(setView);
  }, [id]);

  const resolve = async (approved: boolean) => {
    setBusy(true);
    await call({ type: 'ui:approval:resolve', id, approved, payload: { speed } } as any);
    window.close();
  };

  if (a === undefined || !view) return <div className="h-full grid place-items-center"><OrionMark className="w-10 h-10 animate-pulse" /></div>;
  if (a === null)
    return (
      <div className="h-full grid place-items-center text-center p-8">
        <div>
          <p className="font-serif text-[22px]">This request expired</p>
          <p className="text-[13px] text-muted mt-2">The site may have reloaded. Try again from the site.</p>
          <Button className="mt-5" onClick={() => window.close()}>Close</Button>
        </div>
      </div>
    );
  if (!view.unlocked) return <Unlock compact onDone={setView} />;

  const net = view.networks.find((n) => n.id === a.networkId);
  const host = (() => {
    try {
      return new URL(a.origin).host;
    } catch {
      return a.origin;
    }
  })();
  const d = a.details;
  const isTxApproval = a.kind === 'sendTransaction' || a.kind === 'signTransaction';
  const explanation: TxExplanation | undefined = isTxApproval
    ? (d.explanation ?? {
        family: a.family,
        isUnknown: true,
        headline: 'Unknown transaction',
        summary: 'Orion could not decode this transaction.',
        network: net?.name ?? d.network ?? a.family,
        site: host,
        assets: [],
        permissions: [],
        effects: [],
        unverifiedReasons: ['No decoded transaction explanation was available.'],
        rawDetails: [{ label: 'Raw payload', value: JSON.stringify(d), mono: true }],
      })
    : undefined;
  const simResult: SimulationResult | undefined =
    d.simulationResult ??
    (d.simulation ? { status: d.simulation.ok ? 'passed' : 'failed', reason: d.simulation.reason } : undefined);
  const typedPerm: TxPermission | undefined = a.kind === 'signTypedData' ? d.permission ?? undefined : undefined;
  const hasBroadPerm = (explanation?.permissions.some((p) => p.broad) ?? false) || !!typedPerm?.broad;
  const danger =
    simResult?.status === 'failed' ||
    !!explanation?.isUnknown ||
    hasBroadPerm ||
    !!d.call?.warn ||
    net?.kind === 'mainnet';

  return (
    <div className="relative isolate h-full flex flex-col dots">
      <div className="relative px-5 pt-4 pb-3 border-b border-white/[0.07] bg-card/85 backdrop-blur-sm">
        <div className="flex items-center gap-2.5">
          {a.favicon ? <img src={a.favicon} className="w-9 h-9 rounded-[10px] border border-line bg-card" alt="" /> : <span className="w-9 h-9 rounded-[10px] bg-inset border border-white/[0.06]" />}
          <div className="min-w-0">
            <p className="text-[14px] font-medium truncate">{host}</p>
            <p className="text-[11px] text-subtle truncate">{a.origin.startsWith('https://') ? 'Secure connection' : /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(a.origin) ? 'Local development site' : 'Not using HTTPS'}</p>
          </div>
          <span className="ml-auto flex items-center gap-1.5">
            <FamilyTile family={a.family} size={22} />
            {net && <Badge tone={net.kind === 'mainnet' ? 'bad' : net.kind === 'local' ? 'info' : 'ok'} dot>{net.name}</Badge>}
          </span>
        </div>
      </div>

      <div className="relative px-5 pt-4 flex items-center justify-between gap-3">
        <h1 className="font-serif text-[28px] leading-[1.04]">
          <SplitWords text={TITLES[a.kind]} />
        </h1>
        <motion.div className="shrink-0 flex flex-col items-end" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4, delay: 0.1 }}>
          {danger ? <Stipple kind="eclipse" size={64} seed={13} /> : a.kind === 'connect' ? <Orrery size={64} families={[a.family]} period={10} /> : a.kind === 'addChain' ? <Stipple kind="ringed" size={64} seed={5} /> : <Astrolabe size={64} />}
          {danger && <Annotation tone="bad">check carefully</Annotation>}
        </motion.div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
        <Rise delay={0.15}>
          {a.kind === 'connect' && (
            <Card className="p-4 space-y-2 text-[13px]">
              <p>{host} will be able to:</p>
              <ul className="space-y-1.5 text-muted">
                <li className="flex gap-2"><CheckCircle2 size={15} className="text-ok shrink-0 mt-0.5" />See your {a.family === 'evm' ? 'EVM' : a.family === 'solana' ? 'Solana' : 'Stellar'} address: <span className="font-mono text-ink">{short(view.accounts[a.family], 6, 6)}</span></li>
                <li className="flex gap-2"><CheckCircle2 size={15} className="text-ok shrink-0 mt-0.5" />Ask you to sign. Nothing is signed without approval.</li>
              </ul>
            </Card>
          )}

          {(a.kind === 'signMessage') && (
            <Card className="p-4">
              <p className="text-[11px] text-subtle mb-2">Message</p>
              <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed max-h-60 overflow-y-auto">{d.message}</pre>
            </Card>
          )}

          {a.kind === 'signTypedData' && (
            <div className="space-y-3">
              {typedPerm && <PermissionsList permissions={[typedPerm]} />}
              <Card className="p-4 space-y-2 text-[12px]">
                <p><span className="text-subtle">Type </span><span className="font-medium">{d.primaryType}</span></p>
                {d.domain?.name && <p><span className="text-subtle">App </span>{d.domain.name}{d.domain.chainId ? ` · chain ${d.domain.chainId}` : ''}</p>}
                {d.domain?.verifyingContract && <p className="font-mono break-all"><span className="text-subtle font-sans">Contract </span>{d.domain.verifyingContract}</p>}
                <pre className="whitespace-pre-wrap break-words font-mono text-[11px] bg-inset rounded-[10px] p-2.5 max-h-48 overflow-y-auto">{JSON.stringify(d.message, null, 2)}</pre>
              </Card>
            </div>
          )}

          {a.kind === 'addChain' && (
            <Card className="p-4 space-y-1.5 text-[13px]">
              <p className="font-medium">{d.name}</p>
              <p className="text-muted">Chain ID {d.chainId} · {d.symbol}</p>
              <p className="font-mono text-[11px] break-all text-muted">{d.rpcUrl}</p>
              <p className="text-[12px] text-subtle pt-1">Only add networks you trust. A malicious RPC can show you false balances.</p>
            </Card>
          )}

          {isTxApproval && explanation && (
            <div className="space-y-3">
              <TxExplanationCard exp={explanation} host={host} />
              {explanation.permissions.length > 0 && <PermissionsList permissions={explanation.permissions} />}
              {simResult && <SimulationCard sim={simResult} />}
              {a.family === 'evm' && a.kind === 'sendTransaction' && (
                <Card className="p-3">
                  <div className="flex p-1 rounded-[12px] bg-inset">
                    {(['fast', 'normal'] as const).map((s) => (
                      <button key={s} onClick={() => setSpeed(s)} className={cx('relative flex-1 h-8 rounded-[9px] text-[12px] flex items-center justify-center gap-1.5 cursor-pointer', speed === s ? 'text-ink' : 'text-muted')}>
                        {speed === s && <motion.span layoutId="ap-speed" className="absolute inset-0 rounded-[9px] bg-card shadow-sm" />}
                        <span className="relative flex items-center gap-1.5">{s === 'fast' ? <Zap size={13} /> : <Clock size={13} />}{s === 'fast' ? 'Fast' : 'Normal'}</span>
                      </button>
                    ))}
                  </div>
                </Card>
              )}
              {a.family === 'solana' && (
                <p className="text-[12px] text-muted px-1">
                  {d.send ? 'Orion will send it and rebroadcast until it lands.' : 'The site will send it after you sign.'}
                </p>
              )}
            </div>
          )}
        </Rise>

        {danger && net?.kind === 'mainnet' && (
          <p className="flex items-start gap-1.5 text-[12px] text-bad"><AlertTriangle size={14} className="shrink-0 mt-0.5" />This is a mainnet request. Real funds are at stake.</p>
        )}
      </div>

      <div className="p-4 grid grid-cols-2 gap-2 border-t border-line bg-paper">
        <Button size="lg" disabled={busy} onClick={() => resolve(false)}>
          Reject
        </Button>
        <Button size="lg" variant="primary" loading={busy} onClick={() => resolve(true)}>
          {a.kind === 'connect' ? 'Connect' : a.kind === 'addChain' ? 'Add network' : a.kind === 'sendTransaction' ? 'Send' : 'Sign'}
        </Button>
      </div>
    </div>
  );
}

function TxExplanationCard({ exp, host }: { exp: TxExplanation; host: string }) {
  const [showRaw, setShowRaw] = useState(exp.isUnknown);
  return (
    <Card className={cx('p-4 space-y-3 text-[12px]', exp.isUnknown && 'border-bad/40')}>
      {exp.isUnknown ? (
        <div className="rounded-[12px] bg-bad/12 border border-bad/30 p-3 space-y-1.5">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-bad">
            <AlertTriangle size={15} className="shrink-0" />
            Unknown transaction
          </p>
          <p className="text-[12px] text-ink leading-snug">{exp.summary}</p>
          {exp.unverifiedReasons.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-[11.5px] text-bad/95">
              {exp.unverifiedReasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div>
          <p className="text-[11px] uppercase tracking-wide text-subtle">Decoded intent</p>
          <p className="font-serif text-[21px] leading-tight mt-0.5">{exp.headline}</p>
          <p className="text-[12.5px] text-muted mt-1 leading-snug">{exp.summary}</p>
        </div>
      )}

      <div className="rounded-[12px] bg-inset px-3 py-1 divide-y divide-line">
        <MetaRow label="Network" value={exp.network} />
        <MetaRow label="Site" value={exp.site ? (() => { try { return new URL(exp.site).host; } catch { return exp.site; } })() : host} />
        {exp.sender && <MetaRow label="Sender" value={short(exp.sender, 6, 5)} copy={exp.sender} mono />}
        {exp.target && <MetaRow label={exp.targetLabel ?? 'Target'} value={short(exp.target, 6, 5)} copy={exp.target} mono />}
        {exp.assets.length > 0 && <MetaRow label="Assets" value={exp.assets.join(', ')} />}
        <MetaRow label="Fee" value={exp.fee ?? 'Unknown (not specified)'} />
      </div>

      {exp.effects.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-wide text-subtle">Effects ({exp.effects.length})</p>
          <ul className="space-y-1.5">
            {exp.effects.map((ef, i) => (
              <li key={i} className={cx('rounded-[10px] border px-2.5 py-2', ef.known ? 'bg-inset/70 border-line' : 'bg-bad/[0.06] border-bad/25')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink">{ef.title}</span>
                  <Badge tone={ef.known ? 'neutral' : 'bad'}>{ef.known ? 'Decoded' : 'Unverified'}</Badge>
                </div>
                <p className="text-[11.5px] text-muted mt-0.5 break-words">{ef.summary}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {exp.rawDetails.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowRaw((v) => !v)} className="inline-flex items-center gap-1 text-[11.5px] text-muted hover:text-ink cursor-pointer">
            <ChevronDown size={13} className={cx('transition-transform', showRaw && 'rotate-180')} />
            {showRaw ? 'Hide raw details' : 'Show raw details'}
          </button>
          {showRaw && (
            <div className="mt-2 rounded-[10px] bg-inset p-2.5 space-y-1.5 text-[11px]">
              {exp.rawDetails.map((r, i) => (
                <div key={i} className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-subtle">{r.label}</span>
                    <Copy_ value={r.value} className="!h-5 !px-1" />
                  </div>
                  <p className={cx('break-all text-muted leading-snug', r.mono && 'font-mono')}>{r.value}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function MetaRow({ label, value, copy, mono }: { label: string; value: string; copy?: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5 text-[12px]">
      <span className="text-subtle shrink-0">{label}</span>
      <span className="min-w-0 flex items-center gap-1 text-right">
        <span className={cx('truncate', mono && 'font-mono')}>{value}</span>
        {copy && <Copy_ value={copy} className="!h-5 !px-1" />}
      </span>
    </div>
  );
}

function PermissionsList({ permissions }: { permissions: TxPermission[] }) {
  return (
    <Card className="p-4 space-y-2.5 text-[12px] border-warn/30">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium text-ink">
          <ShieldAlert size={15} className="text-warn" />
          Permissions granted
        </span>
        {permissions.some((p) => p.broad) && <Badge tone="bad">Unlimited / Broad</Badge>}
      </div>
      <div className="space-y-2">
        {permissions.map((p, i) => (
          <div key={i} className={cx('rounded-[12px] p-2.5 border space-y-1', p.broad ? 'bg-bad/[0.07] border-bad/30' : 'bg-inset border-line')}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-subtle">Receives permission</span>
              <span className="font-mono text-ink truncate max-w-[190px]" title={p.grantee}>{short(p.grantee, 6, 5)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-subtle">Affected asset</span>
              <span className="text-ink truncate max-w-[190px]" title={p.asset}>{p.asset}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-subtle">Allowance</span>
              <span className={cx('font-medium text-right', p.broad ? 'text-bad' : 'text-ink')}>{p.allowance}</span>
            </div>
            {p.warning && (
              <p className="flex items-start gap-1.5 text-[11.5px] text-warn pt-1 leading-snug">
                <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                {p.warning}
              </p>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function SimulationCard({ sim }: { sim: SimulationResult }) {
  return (
    <Card className={cx('p-3.5 text-[12px] space-y-1', sim.status === 'failed' && 'border-bad/35')}>
      <p className="text-[10.5px] uppercase tracking-wide text-subtle">Pre-sign simulation</p>
      {sim.status === 'passed' && (
        <>
          <p className="flex items-center gap-1.5 text-ok font-medium">
            <CheckCircle2 size={14} />
            Simulation succeeded{sim.unitsConsumed ? ` (${sim.unitsConsumed} CU)` : ''}
          </p>
          <p className="text-[11.5px] text-muted leading-snug">
            Simulation only checks execution against current chain state; it does not mean this transaction is safe.
          </p>
        </>
      )}
      {sim.status === 'failed' && (
        <p className="flex items-start gap-1.5 text-bad">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>Simulation failed: {sim.reason ?? 'Transaction is expected to revert or fail.'}</span>
        </p>
      )}
      {sim.status === 'unavailable' && (
        <p className="flex items-start gap-1.5 text-muted">
          <Info size={14} className="shrink-0 mt-0.5" />
          <span>Simulation unavailable: {sim.reason ?? 'Could not simulate before signing.'}</span>
        </p>
      )}
    </Card>
  );
}
