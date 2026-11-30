import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Connection,
  Keypair,
  MessageV0,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { buildTransfer, solanaAdapter } from '../chains/solana';
import { deriveSolanaSeed, seedFromMnemonic } from '../keyring/derive';
import { BUILTIN_NETWORKS } from '../networks';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  MEMO_V2_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  explainSolanaTransaction,
} from './solana';
import { U64_MAX } from './types';

const seed = seedFromMnemonic('test test test test test test test test test test test junk');
const payer = Keypair.fromSeed(deriveSolanaSeed(seed, 0));
const recipient = Keypair.fromSeed(deriveSolanaSeed(seed, 1)).publicKey;
const mint = Keypair.fromSeed(deriveSolanaSeed(seed, 2)).publicKey;
const delegate = Keypair.fromSeed(deriveSolanaSeed(seed, 3)).publicKey;
const recentBlockhash = '11111111111111111111111111111111';

function encodeU64LE(v: bigint) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, v, true);
  return b;
}

function makeTxBytes(ixs: TransactionInstruction[]): Uint8Array {
  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash,
    instructions: ixs,
  }).compileToV0Message();
  return new VersionedTransaction(msg).serialize();
}

describe('Solana transaction explanation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('explains a SystemProgram transfer with compute budget fee', () => {
    const tx = buildTransfer({ from: payer, to: recipient, lamports: 1_500_000_000n, blockhash: recentBlockhash, microLamports: 50_000 });
    const exp = explainSolanaTransaction(tx.serialize(), { network: 'Solana Devnet', site: 'https://dapp.local' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.headline).toBe('Transfer SOL');
    expect(exp.sender).toBe(payer.publicKey.toBase58());
    expect(exp.target).toBe(recipient.toBase58());
    expect(exp.assets).toEqual(['1.5 SOL']);
    expect(exp.fee).toBe('0.00000505 SOL');
  });

  it('explains SPL Token TransferChecked, ApproveChecked, and flags unlimited delegate', () => {
    const tokenProg = new PublicKey(SPL_TOKEN_PROGRAM_ID);
    // TransferChecked: tag 12 + u64 amount + u8 decimals
    const transferData = new Uint8Array(10);
    transferData[0] = 12;
    transferData.set(encodeU64LE(2_500_000n), 1);
    transferData[9] = 6;

    const transferIx = new TransactionInstruction({
      programId: tokenProg,
      keys: [
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: recipient, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.from(transferData),
    });

    const tExp = explainSolanaTransaction(makeTxBytes([transferIx]), { network: 'Solana Devnet' });
    expect(tExp.isUnknown).toBe(false);
    expect(tExp.headline).toBe('SPL Token TransferChecked');
    expect(tExp.assets[0]).toContain('2.5');

    // ApproveChecked unlimited (u64::MAX)
    const approveData = new Uint8Array(10);
    approveData[0] = 13;
    approveData.set(encodeU64LE(U64_MAX), 1);
    approveData[9] = 6;

    const approveIx = new TransactionInstruction({
      programId: tokenProg,
      keys: [
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: delegate, isSigner: false, isWritable: false },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.from(approveData),
    });

    const aExp = explainSolanaTransaction(makeTxBytes([approveIx]), { network: 'Solana Devnet' });
    expect(aExp.isUnknown).toBe(false);
    expect(aExp.headline).toBe('Approve token delegate');
    expect(aExp.permissions).toHaveLength(1);
    expect(aExp.permissions[0]!.grantee).toBe(delegate.toBase58());
    expect(aExp.permissions[0]!.broad).toBe(true);
    expect(aExp.permissions[0]!.allowance).toContain('Unlimited');
  });

  it('explains SPL SetAuthority as a broad permission change', () => {
    const tokenProg = new PublicKey(SPL_TOKEN_PROGRAM_ID);
    const data = new Uint8Array(35);
    data[0] = 6; // SetAuthority
    data[1] = 2; // AccountOwner
    data[2] = 1; // new authority present
    data.set(delegate.toBytes(), 3);

    const ix = new TransactionInstruction({
      programId: tokenProg,
      keys: [
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.from(data),
    });

    const exp = explainSolanaTransaction(makeTxBytes([ix]), { network: 'Solana Devnet' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.permissions[0]!.broad).toBe(true);
    expect(exp.permissions[0]!.allowance).toContain('AccountOwner');
  });

  it('explains Associated Token Account creation and SPL Memo', () => {
    const ataIx = new TransactionInstruction({
      programId: new PublicKey(ASSOCIATED_TOKEN_PROGRAM_ID),
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: recipient, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: new PublicKey(SPL_TOKEN_PROGRAM_ID), isSigner: false, isWritable: false },
      ],
      data: Buffer.from([1]),
    });
    const memoIx = new TransactionInstruction({
      programId: new PublicKey(MEMO_V2_PROGRAM_ID),
      keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from('hello orion'),
    });

    const exp = explainSolanaTransaction(makeTxBytes([ataIx, memoIx]), { network: 'Solana Devnet' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.effects.map((e) => e.title)).toEqual(['Create Associated Token Account', 'Memo']);
  });

  it('marks unrecognized custom programs and unresolved lookup tables as Unknown transaction', () => {
    const customProg = Keypair.fromSeed(deriveSolanaSeed(seed, 9)).publicKey;
    const customIx = new TransactionInstruction({
      programId: customProg,
      keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: true }],
      data: Buffer.from([0xaa, 0xbb, 0xcc]),
    });
    const exp = explainSolanaTransaction(makeTxBytes([customIx]), { network: 'Solana Devnet' });
    expect(exp.isUnknown).toBe(true);
    expect(exp.headline).toBe('Unknown transaction');
    expect(exp.unverifiedReasons[0]).toContain(customProg.toBase58());
    expect(exp.rawDetails.some((r) => r.value === '0xaabbcc')).toBe(true);

    // Lookup table unresolved program index
    const altMsg = new MessageV0({
      header: { numRequiredSignatures: 1, numReadonlySignedAccounts: 0, numReadonlyUnsignedAccounts: 0 },
      staticAccountKeys: [payer.publicKey],
      recentBlockhash,
      compiledInstructions: [{ programIdIndex: 1, accountKeyIndexes: [0], data: new Uint8Array([1, 2]) }],
      addressTableLookups: [{ accountKey: mint, writableIndexes: [0], readonlyIndexes: [] }],
    });
    const altExp = explainSolanaTransaction(new VersionedTransaction(altMsg).serialize(), { network: 'Solana Devnet' });
    expect(altExp.isUnknown).toBe(true);
    expect(altExp.headline).toBe('Unknown transaction');
    expect(altExp.unverifiedReasons.some((r) => r.includes('Address Lookup Table'))).toBe(true);
  });

  it('handles malformed or empty Solana bytes as Unknown transaction', () => {
    const empty = explainSolanaTransaction(new Uint8Array(), { network: 'Solana Devnet' });
    expect(empty.isUnknown).toBe(true);
    expect(empty.headline).toBe('Unknown transaction');

    const bad = explainSolanaTransaction(new Uint8Array([1, 2, 3, 4]), { network: 'Solana Devnet' });
    expect(bad.isUnknown).toBe(true);
    expect(bad.headline).toBe('Unknown transaction');
    expect(bad.rawDetails.some((r) => r.label === 'Raw bytes (hex)')).toBe(true);
  });

  it('reports simulation failures and RPC unavailability separately', async () => {
    const net = BUILTIN_NETWORKS.find((n) => n.id === 'solana:devnet')!;
    const bytes = buildTransfer({ from: payer, to: recipient, lamports: 1000n, blockhash: recentBlockhash, microLamports: 1 }).serialize();

    const simSpy = vi.spyOn(Connection.prototype, 'simulateTransaction').mockResolvedValue({
      context: { slot: 1 },
      value: { err: { InsufficientFundsForRent: { account_index: 1 } }, logs: null, unitsConsumed: 150 },
    } as any);
    const failed = await solanaAdapter.simulateTransactionBytes(net, bytes);
    expect(failed.status).toBe('failed');
    expect(failed.reason).toContain('InsufficientFundsForRent');

    simSpy.mockRejectedValue(new Error('Network error'));
    const unavail = await solanaAdapter.simulateTransactionBytes(net, bytes);
    expect(unavail.status).toBe('unavailable');
    expect(unavail.reason).toContain('Network error');
  });
});
