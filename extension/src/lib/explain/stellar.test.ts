import { describe, expect, it } from 'vitest';
import { Account, Asset, Contract, Keypair, Memo, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { deriveStellarSeed, seedFromMnemonic } from '../keyring/derive';
import { STELLAR_TESTNET_PASSPHRASE as PASS } from '../networks';
import { explainStellarTransaction } from './stellar';

const seed = seedFromMnemonic('test test test test test test test test test test test junk');
const src = Keypair.fromRawEd25519Seed(Buffer.from(deriveStellarSeed(seed, 0)));
const dest = Keypair.fromRawEd25519Seed(Buffer.from(deriveStellarSeed(seed, 1))).publicKey();
const issuer = Keypair.fromRawEd25519Seed(Buffer.from(deriveStellarSeed(seed, 2))).publicKey();

describe('Stellar transaction explanation', () => {
  it('explains a native XLM payment with memo and fee', () => {
    const tx = new TransactionBuilder(new Account(src.publicKey(), '100'), { fee: '200', networkPassphrase: PASS })
      .addOperation(Operation.payment({ destination: dest, asset: Asset.native(), amount: '12.5' }))
      .addMemo(Memo.text('inv-42'))
      .setTimeout(30)
      .build();

    const exp = explainStellarTransaction(tx.toXDR(), { passphrase: PASS, network: 'Stellar Testnet', site: 'https://dapp.local' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.headline).toBe('Send XLM');
    expect(exp.sender).toBe(src.publicKey());
    expect(exp.target).toBe(dest);
    expect(exp.assets).toEqual(['12.5 XLM']);
    expect(exp.fee).toContain('0.00002 XLM');
    expect(exp.rawDetails.some((r) => r.label === 'Memo' && r.value === 'inv-42')).toBe(true);
  });

  it('explains changeTrust (trustline add & remove)', () => {
    const usdc = new Asset('USDC', issuer);
    const addTx = new TransactionBuilder(new Account(src.publicKey(), '100'), { fee: '100', networkPassphrase: PASS })
      .addOperation(Operation.changeTrust({ asset: usdc, limit: '500' }))
      .setTimeout(30)
      .build();
    const addExp = explainStellarTransaction(addTx.toXDR(), { passphrase: PASS, network: 'Stellar Testnet' });
    expect(addExp.isUnknown).toBe(false);
    expect(addExp.permissions).toHaveLength(1);
    expect(addExp.permissions[0]!.asset).toContain('USDC');
    expect(addExp.permissions[0]!.allowance).toBe('500');

    const rmTx = new TransactionBuilder(new Account(src.publicKey(), '100'), { fee: '100', networkPassphrase: PASS })
      .addOperation(Operation.changeTrust({ asset: usdc, limit: '0' }))
      .setTimeout(30)
      .build();
    const rmExp = explainStellarTransaction(rmTx.toXDR(), { passphrase: PASS, network: 'Stellar Testnet' });
    expect(rmExp.permissions[0]!.allowance).toContain('remove');
  });

  it('flags setOptions signer changes and accountMerge as broad permissions', () => {
    const signerTx = new TransactionBuilder(new Account(src.publicKey(), '100'), { fee: '100', networkPassphrase: PASS })
      .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: dest, weight: 1 }, masterWeight: 0 }))
      .setTimeout(30)
      .build();
    const signerExp = explainStellarTransaction(signerTx.toXDR(), { passphrase: PASS, network: 'Stellar Testnet' });
    expect(signerExp.isUnknown).toBe(false);
    expect(signerExp.permissions.some((p) => p.broad)).toBe(true);
    expect(signerExp.permissions.some((p) => p.grantee === dest)).toBe(true);

    const mergeTx = new TransactionBuilder(new Account(src.publicKey(), '100'), { fee: '100', networkPassphrase: PASS })
      .addOperation(Operation.accountMerge({ destination: dest }))
      .setTimeout(30)
      .build();
    const mergeExp = explainStellarTransaction(mergeTx.toXDR(), { passphrase: PASS, network: 'Stellar Testnet' });
    expect(mergeExp.permissions[0]!.broad).toBe(true);
    expect(mergeExp.permissions[0]!.warning).toContain('permanently deletes');
  });

  it('explains a FeeBumpTransaction wrapping an inner payment', () => {
    const inner = new TransactionBuilder(new Account(src.publicKey(), '100'), { fee: '100', networkPassphrase: PASS })
      .addOperation(Operation.payment({ destination: dest, asset: Asset.native(), amount: '3' }))
      .setTimeout(30)
      .build();
    const fb = TransactionBuilder.buildFeeBumpTransaction(src, '1000', inner, PASS);
    const exp = explainStellarTransaction(fb.toXDR(), { passphrase: PASS, network: 'Stellar Testnet' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.headline).toBe('Send XLM');
    expect(exp.fee).toContain('0.0002 XLM');
    expect(exp.rawDetails.some((r) => r.label === 'Fee bump payer')).toBe(true);
  });

  it('marks Soroban invokeHostFunction as Unknown transaction with contract/method details', () => {
    const contractId = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
    const contract = new Contract(contractId);
    const tx = new TransactionBuilder(new Account(src.publicKey(), '100'), { fee: '100', networkPassphrase: PASS })
      .addOperation(contract.call('swap'))
      .setTimeout(30)
      .build();

    const exp = explainStellarTransaction(tx.toXDR(), { passphrase: PASS, network: 'Stellar Testnet' });
    expect(exp.isUnknown).toBe(true);
    expect(exp.headline).toBe('Unknown transaction');
    expect(exp.unverifiedReasons[0]).toContain('Soroban');
    expect(exp.rawDetails.some((r) => r.value === 'swap')).toBe(true);
    expect(exp.rawDetails.some((r) => r.value === contractId)).toBe(true);
  });

  it('handles malformed or empty XDR as Unknown transaction', () => {
    const empty = explainStellarTransaction('', { passphrase: PASS, network: 'Stellar Testnet' });
    expect(empty.isUnknown).toBe(true);
    expect(empty.headline).toBe('Unknown transaction');

    const bad = explainStellarTransaction('not-valid-xdr', { passphrase: PASS, network: 'Stellar Testnet' });
    expect(bad.isUnknown).toBe(true);
    expect(bad.headline).toBe('Unknown transaction');
    expect(bad.rawDetails.some((r) => r.label === 'Raw XDR' && r.value === 'not-valid-xdr')).toBe(true);
  });
});
