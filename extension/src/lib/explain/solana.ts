import { PublicKey, SystemProgram, VersionedTransaction } from '@solana/web3.js';
import { fromUnits } from '../chains/types';
import {
  U64_MAX,
  formatRawUnits,
  shortAddr,
  type TxActionItem,
  type TxExplanation,
  type TxPermission,
  type TxRawDetail,
} from './types';

export const COMPUTE_BUDGET_PROGRAM_ID = 'ComputeBudget111111111111111111111111111111';
export const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const ASSOCIATED_TOKEN_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const MEMO_V2_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
export const MEMO_V1_PROGRAM_ID = 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo';

const SYSTEM_PROGRAM_ID = SystemProgram.programId.toBase58();
const DEFAULT_CU_LIMIT = 200_000n;
const BASE_SIG_FEE_LAMPORTS = 5_000n;

const toHex = (b: Uint8Array) =>
  '0x' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

const dv = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

const SPL_AUTH_TYPES: Record<number, string> = {
  0: 'MintTokens',
  1: 'FreezeAccount',
  2: 'AccountOwner',
  3: 'CloseAccount',
};

export interface SolanaExplainInput {
  network: string;
  symbol?: string;
  site?: string;
}

export function explainSolanaTransaction(bytes: Uint8Array, input: SolanaExplainInput): TxExplanation {
  const symbol = input.symbol ?? 'SOL';
  const base = {
    family: 'solana' as const,
    network: input.network,
    site: input.site,
  };

  if (!bytes || bytes.length === 0) {
    return {
      ...base,
      isUnknown: true,
      headline: 'Unknown transaction',
      summary: 'Transaction payload is empty and could not be decoded.',
      assets: [],
      permissions: [],
      effects: [{ title: 'Empty payload', summary: 'No Solana transaction bytes provided', known: false }],
      unverifiedReasons: ['No transaction bytes were provided to decode.'],
      rawDetails: [{ label: 'Byte length', value: '0', mono: true }],
    };
  }

  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(bytes);
  } catch {
    return {
      ...base,
      isUnknown: true,
      headline: 'Unknown transaction',
      summary: 'Solana transaction bytes are malformed or incomplete and could not be decoded.',
      assets: [],
      permissions: [],
      effects: [{ title: 'Malformed transaction', summary: 'Failed to deserialize Solana wire bytes', known: false }],
      unverifiedReasons: ['Orion could not deserialize the Solana transaction bytes, so instructions and accounts cannot be verified.'],
      rawDetails: [
        { label: 'Byte length', value: String(bytes.length), mono: true },
        { label: 'Raw bytes (hex)', value: toHex(bytes).slice(0, 200), mono: true },
      ],
    };
  }

  const msg = tx.message;
  const staticKeys = msg.staticAccountKeys.map((k) => k.toBase58());
  const acctAt = (idx?: number) => (idx !== undefined && idx < staticKeys.length ? staticKeys[idx] : undefined);
  const sender = staticKeys[0];

  const effects: TxActionItem[] = [];
  const permissions: TxPermission[] = [];
  const assets: string[] = [];
  const unverifiedReasons: string[] = [];
  const rawDetails: TxRawDetail[] = [];

  if (sender) rawDetails.push({ label: 'Fee payer', value: sender, mono: true });
  rawDetails.push({ label: 'Instructions', value: String(msg.compiledInstructions.length), mono: true });

  let cuLimit = DEFAULT_CU_LIMIT;
  let cuPriceMicroLamports = 0n;
  let primaryTarget: string | undefined;
  let primaryTargetLabel: TxExplanation['targetLabel'];
  let hasLookupUnresolved = false;

  if (msg.compiledInstructions.length === 0) {
    unverifiedReasons.push('Transaction contains zero instructions.');
  }

  msg.compiledInstructions.forEach((ix, i) => {
    const program = acctAt(ix.programIdIndex);
    const data = ix.data;
    const label = `#${i + 1}`;

    if (!program) {
      hasLookupUnresolved = true;
      effects.push({
        title: `${label} Lookup-table program`,
        summary: `Program index ${ix.programIdIndex} lives in an Address Lookup Table`,
        known: false,
      });
      return;
    }

    const resolveAccount = (pos: number) => {
      const keyIdx = ix.accountKeyIndexes[pos];
      if (keyIdx === undefined) return undefined;
      const resolved = acctAt(keyIdx);
      if (!resolved) hasLookupUnresolved = true;
      return resolved;
    };

    rawDetails.push({
      label: `Ix ${label} program`,
      value: program,
      mono: true,
    });
    if (data.length > 0) {
      rawDetails.push({
        label: `Ix ${label} data`,
        value: toHex(data),
        mono: true,
      });
    }

    // ── Compute Budget ──
    if (program === COMPUTE_BUDGET_PROGRAM_ID) {
      if (data.length >= 1) {
        const tag = data[0];
        if (tag === 2 && data.length >= 5) {
          cuLimit = BigInt(dv(data).getUint32(1, true));
          effects.push({ title: 'Set compute unit limit', summary: `${formatRawUnits(cuLimit)} compute units`, programOrContract: program, known: true });
          return;
        }
        if (tag === 3 && data.length >= 9) {
          cuPriceMicroLamports = dv(data).getBigUint64(1, true);
          effects.push({ title: 'Set priority fee', summary: `${formatRawUnits(cuPriceMicroLamports)} micro-lamports / CU`, programOrContract: program, known: true });
          return;
        }
        if (tag === 1 && data.length >= 5) {
          const bytesReq = dv(data).getUint32(1, true);
          effects.push({ title: 'Request heap frame', summary: `${formatRawUnits(BigInt(bytesReq))} bytes`, programOrContract: program, known: true });
          return;
        }
        if (tag === 4 && data.length >= 5) {
          const limit = dv(data).getUint32(1, true);
          effects.push({ title: 'Set loaded accounts data limit', summary: `${formatRawUnits(BigInt(limit))} bytes`, programOrContract: program, known: true });
          return;
        }
      }
      effects.push({ title: `${label} Unknown ComputeBudget ix`, summary: `Unrecognized or truncated ComputeBudget instruction`, programOrContract: program, known: false });
      unverifiedReasons.push(`Instruction ${label} uses an unrecognized or truncated ComputeBudget layout.`);
      return;
    }

    // ── System Program ──
    if (program === SYSTEM_PROGRAM_ID) {
      if (data.length >= 4) {
        const tag = dv(data).getUint32(0, true);
        if (tag === 2 && data.length >= 12) {
          const lamports = dv(data).getBigUint64(4, true);
          const from = resolveAccount(0);
          const to = resolveAccount(1);
          const sol = fromUnits(lamports, 9);
          assets.push(`${sol} ${symbol}`);
          if (!primaryTarget && to) {
            primaryTarget = to;
            primaryTargetLabel = 'Recipient';
          }
          effects.push({
            title: `Transfer ${symbol}`,
            summary: `Send ${sol} ${symbol} from ${shortAddr(from) || 'unresolved'} to ${shortAddr(to) || 'unresolved'}`,
            programOrContract: program,
            known: true,
          });
          return;
        }
        if (tag === 0 && data.length >= 52) {
          const lamports = dv(data).getBigUint64(4, true);
          const space = dv(data).getBigUint64(12, true);
          const owner = new PublicKey(data.slice(20, 52)).toBase58();
          const newAcct = resolveAccount(1);
          const sol = fromUnits(lamports, 9);
          assets.push(`${sol} ${symbol}`);
          if (!primaryTarget && newAcct) {
            primaryTarget = newAcct;
            primaryTargetLabel = 'Target';
          }
          effects.push({
            title: 'Create system account',
            summary: `Create ${shortAddr(newAcct) || 'account'} funded with ${sol} ${symbol} (${space.toString()} bytes, owner ${shortAddr(owner)})`,
            programOrContract: program,
            known: true,
          });
          return;
        }
        if (tag === 1 && data.length >= 36) {
          const owner = new PublicKey(data.slice(4, 36)).toBase58();
          const acct = resolveAccount(0);
          permissions.push({
            grantee: owner,
            asset: `Solana account ${shortAddr(acct) || 'unresolved'}`,
            allowance: 'Program ownership',
            broad: true,
            warning: `Reassigns ownership of account ${shortAddr(acct) || 'unresolved'} to program ${shortAddr(owner)}.`,
          });
          effects.push({
            title: 'Assign account owner',
            summary: `Reassign ${shortAddr(acct) || 'account'} owner to ${shortAddr(owner)}`,
            programOrContract: program,
            known: true,
          });
          return;
        }
      }
      effects.push({ title: `${label} System Program ix`, summary: 'Unrecognized or truncated System Program instruction', programOrContract: program, known: false });
      unverifiedReasons.push(`Instruction ${label} is a System Program call that Orion could not decode.`);
      return;
    }

    // ── SPL Token / Token-2022 ──
    if (program === SPL_TOKEN_PROGRAM_ID || program === TOKEN_2022_PROGRAM_ID) {
      const tokenKind = program === TOKEN_2022_PROGRAM_ID ? 'Token-2022' : 'SPL Token';
      if (data.length >= 1) {
        const tag = data[0];
        if ((tag === 3 || tag === 7 || tag === 8) && data.length >= 9) {
          const amount = dv(data).getBigUint64(1, true);
          const amt = formatRawUnits(amount);
          const name = tag === 3 ? 'Transfer' : tag === 7 ? 'MintTo' : 'Burn';
          const acct0 = resolveAccount(0);
          const acct1 = resolveAccount(1);
          assets.push(`${amt} raw token units`);
          if (!primaryTarget && (acct1 || acct0)) {
            primaryTarget = tag === 3 ? acct1 : acct0;
            primaryTargetLabel = 'Target';
          }
          effects.push({
            title: `${tokenKind} ${name}`,
            summary: `${name} ${amt} raw units (${shortAddr(acct0) || '?'} → ${shortAddr(acct1) || '?'})`,
            programOrContract: program,
            known: true,
          });
          return;
        }
        if ((tag === 12 || tag === 14 || tag === 15) && data.length >= 10) {
          const amount = dv(data).getBigUint64(1, true);
          const decimals = data[9]!;
          const amt = fromUnits(amount, decimals);
          const mint = resolveAccount(1);
          const dest = resolveAccount(2);
          const name = tag === 12 ? 'Transfer' : tag === 14 ? 'MintTo' : 'Burn';
          assets.push(`${amt} (${shortAddr(mint) || 'token'})`);
          if (!primaryTarget && (dest || mint)) {
            primaryTarget = dest ?? mint;
            primaryTargetLabel = dest ? 'Recipient' : 'Target';
          }
          effects.push({
            title: `${tokenKind} ${name}Checked`,
            summary: `${name} ${amt} of mint ${shortAddr(mint) || 'unresolved'}`,
            programOrContract: program,
            known: true,
          });
          return;
        }
        if (tag === 4 && data.length >= 9) {
          const amount = dv(data).getBigUint64(1, true);
          const source = resolveAccount(0);
          const delegate = resolveAccount(1);
          const unlimited = amount === U64_MAX;
          const allowance = amount === 0n ? '0 (revoked)' : unlimited ? `Unlimited (${amount.toString()})` : `${formatRawUnits(amount)} raw units`;
          permissions.push({
            grantee: delegate ?? 'unresolved',
            asset: `Token account ${shortAddr(source) || 'unresolved'}`,
            allowance,
            broad: unlimited,
            warning: unlimited ? `Unlimited delegate approval on token account ${shortAddr(source) || ''}.` : undefined,
          });
          effects.push({
            title: `${tokenKind} Approve`,
            summary: `Delegate ${allowance} to ${shortAddr(delegate) || 'unresolved'}`,
            programOrContract: program,
            known: true,
          });
          return;
        }
        if (tag === 13 && data.length >= 10) {
          const amount = dv(data).getBigUint64(1, true);
          const decimals = data[9]!;
          const source = resolveAccount(0);
          const mint = resolveAccount(1);
          const delegate = resolveAccount(2);
          const unlimited = amount === U64_MAX;
          const formatted = fromUnits(amount, decimals);
          const allowance = amount === 0n ? '0 (revoked)' : unlimited ? `Unlimited (${formatted})` : formatted;
          permissions.push({
            grantee: delegate ?? 'unresolved',
            asset: `Mint ${shortAddr(mint) || 'unresolved'} (account ${shortAddr(source) || '?'})`,
            allowance,
            broad: unlimited,
            warning: unlimited ? `Unlimited delegate approval for mint ${shortAddr(mint) || ''}.` : undefined,
          });
          effects.push({
            title: `${tokenKind} ApproveChecked`,
            summary: `Delegate ${allowance} of ${shortAddr(mint) || 'token'} to ${shortAddr(delegate) || 'unresolved'}`,
            programOrContract: program,
            known: true,
          });
          return;
        }
        if (tag === 5) {
          const source = resolveAccount(0);
          permissions.push({
            grantee: 'Existing delegate',
            asset: `Token account ${shortAddr(source) || 'unresolved'}`,
            allowance: 'Revoked',
            broad: false,
          });
          effects.push({ title: `${tokenKind} Revoke`, summary: `Revoke delegate on ${shortAddr(source) || 'token account'}`, programOrContract: program, known: true });
          return;
        }
        if (tag === 6 && data.length >= 3) {
          const authType = SPL_AUTH_TYPES[data[1]!] ?? `AuthorityType(${data[1]})`;
          const hasNew = data[2] === 1;
          const newAuth = hasNew && data.length >= 35 ? new PublicKey(data.slice(3, 35)).toBase58() : 'None (permanently removed)';
          const targetAcct = resolveAccount(0);
          permissions.push({
            grantee: newAuth,
            asset: `Token account/mint ${shortAddr(targetAcct) || 'unresolved'}`,
            allowance: `SetAuthority (${authType})`,
            broad: true,
            warning: `Changes ${authType} authority on ${shortAddr(targetAcct) || 'account'} to ${hasNew ? shortAddr(newAuth) : 'None'}.`,
          });
          effects.push({ title: `${tokenKind} SetAuthority`, summary: `Set ${authType} authority → ${hasNew ? shortAddr(newAuth) : 'None'}`, programOrContract: program, known: true });
          return;
        }
        if (tag === 9) {
          const acct = resolveAccount(0);
          const dest = resolveAccount(1);
          effects.push({ title: `${tokenKind} CloseAccount`, summary: `Close ${shortAddr(acct) || 'token account'} and reclaim rent to ${shortAddr(dest) || '?'}`, programOrContract: program, known: true });
          return;
        }
      }
      effects.push({ title: `${label} ${tokenKind} ix`, summary: `Unrecognized ${tokenKind} instruction`, programOrContract: program, known: false });
      unverifiedReasons.push(`Instruction ${label} uses an unrecognized ${tokenKind} instruction tag.`);
      return;
    }

    // ── Associated Token Account Program ──
    if (program === ASSOCIATED_TOKEN_PROGRAM_ID && (data.length === 0 || data[0] === 0 || data[0] === 1)) {
      const ata = resolveAccount(1);
      const owner = resolveAccount(2);
      const mint = resolveAccount(3);
      if (!primaryTarget && ata) {
        primaryTarget = ata;
        primaryTargetLabel = 'Target';
      }
      effects.push({
        title: 'Create Associated Token Account',
        summary: `Create ATA ${shortAddr(ata) || '?'} for owner ${shortAddr(owner) || '?'} (mint ${shortAddr(mint) || '?'})`,
        programOrContract: program,
        known: true,
      });
      return;
    }

    // ── SPL Memo ──
    if (program === MEMO_V2_PROGRAM_ID || program === MEMO_V1_PROGRAM_ID) {
      let memoText = '';
      try {
        memoText = new TextDecoder('utf-8', { fatal: true }).decode(data);
      } catch {
        memoText = toHex(data);
      }
      effects.push({ title: 'Memo', summary: memoText || '(empty memo)', programOrContract: program, known: true });
      return;
    }

    // ── Unrecognized Program ──
    effects.push({
      title: `${label} Unknown program call`,
      summary: `Calls ${shortAddr(program)} (${data.length} bytes)`,
      programOrContract: program,
      known: false,
    });
    unverifiedReasons.push(`Orion does not recognize program ${program} and cannot verify what instruction ${label} does.`);
  });

  if (hasLookupUnresolved) {
    unverifiedReasons.push('Transaction references an Address Lookup Table account that Orion cannot resolve offline.');
  }

  const priorityLamports = (cuLimit * cuPriceMicroLamports + 999_999n) / 1_000_000n;
  const sigCount = BigInt(Math.max(1, msg.header.numRequiredSignatures));
  const totalFeeLamports = sigCount * BASE_SIG_FEE_LAMPORTS + priorityLamports;
  const fee = `${fromUnits(totalFeeLamports, 9)} ${symbol}`;

  const isUnknown = unverifiedReasons.length > 0;
  const actionEffects = effects.filter(
    (e) => !e.title.startsWith('Set compute') && !e.title.startsWith('Set priority') && !e.title.startsWith('Request heap') && !e.title.startsWith('Set loaded')
  );

  let headline = 'Unknown transaction';
  let summary = 'This transaction includes instructions or accounts that Orion could not fully verify.';

  if (!isUnknown) {
    if (permissions.length > 0) {
      headline = permissions.some((p) => p.allowance.includes('Authority')) ? 'Change token authority' : 'Approve token delegate';
      summary = permissions[0]!.warning ?? `${permissions[0]!.allowance} for ${shortAddr(permissions[0]!.grantee)}.`;
    } else if (actionEffects.length === 1) {
      headline = actionEffects[0]!.title;
      summary = actionEffects[0]!.summary;
    } else if (actionEffects.length > 1) {
      headline = actionEffects[0]!.title;
      summary = `${actionEffects[0]!.summary} (+${actionEffects.length - 1} more instruction${actionEffects.length - 1 === 1 ? '' : 's'})`;
    } else {
      headline = 'Compute budget update';
      summary = effects[0]!.summary;
    }
  } else if (effects.length > 0) {
    const knownCount = effects.filter((e) => e.known).length;
    summary = knownCount > 0
      ? `Decoded ${knownCount} of ${effects.length} instruction(s), but unverified program calls or accounts remain.`
      : `Contains ${effects.length} unrecognized instruction(s) whose effects Orion cannot verify.`;
  }

  return {
    ...base,
    isUnknown,
    headline,
    summary,
    sender,
    target: primaryTarget,
    targetLabel: primaryTargetLabel,
    assets,
    fee,
    permissions,
    effects,
    unverifiedReasons,
    rawDetails,
  };
}
