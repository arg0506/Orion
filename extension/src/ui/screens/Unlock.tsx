import React, { useState } from 'react';
import { motion } from 'motion/react';
import { call } from '../api';
import { Button, ErrorText, Rise, SplitWords, inputCls } from '../kit';
import { Annotation, Stipple } from '../art/Engraving';
import type { WalletView } from '../../lib/messages';

export default function Unlock({ onDone, compact = false }: { onDone: (v: WalletView) => void; compact?: boolean }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);
  return (
    <form
      className={`relative isolate flex flex-col items-center justify-center text-center px-6 ${compact ? 'py-6' : 'h-full pb-8 dots'}`}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
          onDone(await call<WalletView>({ type: 'ui:unlock', password: pw }));
        } catch (err: any) {
          setError(err.message === 'Wrong password' ? 'That password is not right.' : err.message);
          setShake((s) => s + 1);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="relative grid place-items-center">
        <div className="absolute w-32 h-32 rounded-full bg-rigel/[0.06] blur-xl pointer-events-none" />
        <Stipple kind={error ? 'eclipse' : 'keyhole'} size={compact ? 92 : 148} seed={4} />
      </div>
      {error && <div className="-mt-1 mb-1"><Annotation tone="bad">fig. — locked</Annotation></div>}
      <h1 className={`font-serif ${compact ? 'text-[26px] mt-2' : 'text-[34px] mt-2'} leading-none`}>
        <SplitWords text="Welcome back" delay={0.15} />
      </h1>
      <Rise delay={0.3} className="w-full max-w-[320px]">
        <p className="text-[13px] text-muted mt-2">Enter your password to unlock Orion.</p>
        <motion.div key={shake} animate={shake ? { x: [0, -8, 8, -5, 5, 0] } : undefined} transition={{ duration: 0.35 }} className="mt-5 text-left space-y-2">
          <input type="password" autoFocus placeholder="Password" className={inputCls(!!error)} value={pw} onChange={(e) => setPw(e.target.value)} />
          <ErrorText>{error}</ErrorText>
        </motion.div>
        <Button type="submit" variant="primary" size="lg" className="w-full mt-3.5" loading={busy} disabled={!pw}>
          Unlock
        </Button>
      </Rise>
    </form>
  );
}
