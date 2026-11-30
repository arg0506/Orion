import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Trash2 } from 'lucide-react';
import { call } from '../api';
import { Button, Copy_, FamilyTile, cx } from '../kit';
import { BETEL, PlanetEmblem } from '../art/Engraving';
import type { LogEntry } from '../../lib/messages';
import type { Family } from '../../lib/networks';

const FAMILIES: { id: 'all' | Family; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'evm', label: 'EVM' },
  { id: 'solana', label: 'Solana' },
  { id: 'stellar', label: 'Stellar' },
];

/** Every request a dapp sent to Orion, with params, result and timing — for debugging integrations. */
export default function DevLog() {
  const [log, setLog] = useState<LogEntry[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [family, setFamily] = useState<'all' | Family>('all');
  const [errorsOnly, setErrorsOnly] = useState(false);

  useEffect(() => {
    const load = () => call<LogEntry[]>({ type: 'ui:log' }).then(setLog);
    load();
    const id = setInterval(load, 1500);
    return () => clearInterval(id);
  }, []);

  const q = filter.trim().toLowerCase();
  const shown = log.filter((l) => {
    if (family !== 'all' && l.family !== family) return false;
    if (errorsOnly && l.ok) return false;
    if (q && !l.method.toLowerCase().includes(q) && !l.origin.toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <div className="px-4 pt-4 pb-6">
      <div className="flex items-end justify-between gap-2">
        <h1 className="font-serif text-[28px] leading-none">Request log</h1>
        {log.length > 0 && (
          <div className="flex items-center gap-1">
            {shown.length > 0 && <Copy_ value={JSON.stringify(shown, null, 2)} label="Export" />}
            <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={async () => setLog(await call({ type: 'ui:clearLog' }))}>
              Clear
            </Button>
          </div>
        )}
      </div>
      <p className="text-[12px] text-muted mt-2 leading-relaxed">Every call a site made to Orion, newest first. Handy when your dapp integration misbehaves.</p>
      <input className="mt-3 w-full h-9 rounded-[10px] bg-card border border-line px-3 text-[13px] font-mono focus:outline-none focus:border-ink" placeholder="Filter by method or site" value={filter} onChange={(e) => setFilter(e.target.value)} />

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {FAMILIES.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFamily(f.id)}
              className={cx('h-7 px-2.5 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer', family === f.id ? 'bg-ink text-paper' : 'bg-inset text-muted hover:text-ink')}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setErrorsOnly((v) => !v)}
          className={cx('h-7 px-2.5 rounded-full text-[11.5px] font-medium border transition-colors cursor-pointer', errorsOnly ? 'bg-bad/10 text-bad border-bad/30' : 'bg-card text-muted border-line hover:text-ink')}
        >
          Errors
        </button>
      </div>

      {shown.length === 0 && (
        <div className="mt-5 rounded-[18px] border border-white/[0.07] bg-card/85 px-5 py-6 text-center">
          <PlanetEmblem kind="crescent" size={82} seed={31} accent={BETEL} className="mx-auto mb-1" />
          <p className="font-serif text-[18px] leading-tight">{filter || family !== 'all' || errorsOnly ? 'No matching requests' : 'No requests yet'}</p>
          <p className="text-[12px] text-muted mt-1.5 leading-relaxed max-w-[250px] mx-auto">{filter || family !== 'all' || errorsOnly ? 'Try clearing or changing your filters.' : 'Connect a dapp and watch RPC calls roll in here.'}</p>
        </div>
      )}
      <ul className="mt-3 space-y-1.5">
        {shown.slice(0, 120).map((l) => (
          <motion.li key={l.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-[12px] border border-line bg-card">
            <button className="w-full flex items-center gap-2 px-3 py-2 text-left cursor-pointer" onClick={() => setOpen(open === l.id ? null : l.id)}>
              <FamilyTile family={l.family} size={16} />
              <span className="font-mono text-[12px] flex-1 truncate">{l.method}</span>
              <span className={cx('text-[11px] num', l.ok ? 'text-subtle' : 'text-bad')}>{l.ok ? `${l.ms}ms` : 'error'}</span>
            </button>
            {open === l.id && (
              <div className="px-3 pb-3 pt-1 border-t border-line space-y-1.5 text-[11px] font-mono break-all">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-subtle">{new Date(l.at).toLocaleTimeString()} · {new URL(l.origin).host}</p>
                  <Copy_ value={JSON.stringify(l, null, 2)} label="JSON" className="!h-6 !px-1.5 !text-[11px] font-sans" />
                </div>
                {l.params && <p><span className="text-subtle">params </span>{l.params}</p>}
                {l.ok ? <p><span className="text-subtle">result </span>{l.result ?? 'null'}</p> : <p className="text-bad">{l.error}</p>}
              </div>
            )}
          </motion.li>
        ))}
      </ul>
    </div>
  );
}
