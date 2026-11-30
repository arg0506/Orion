import { describe, expect, it } from 'vitest';
import { recentRecipients, removeContact, sameAddress, upsertContact } from './contacts';
import type { TrackedTx } from './chains/types';

const tx = (overrides: Partial<TrackedTx>): TrackedTx => ({
  id: crypto.randomUUID(),
  family: 'evm',
  networkId: 'evm:sepolia',
  hash: '0x1',
  from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
  to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  amount: '1',
  symbol: 'ETH',
  createdAt: 1,
  status: 'confirmed',
  kind: 'send',
  ...overrides,
});

describe('contacts', () => {
  it('compares EVM addresses case-insensitively and other chains case-sensitively', () => {
    expect(sameAddress('evm', '0xAbCd', '0xabcd')).toBe(true);
    expect(sameAddress('solana', 'AbCd', 'abcd')).toBe(false);
    expect(sameAddress('stellar', 'GABC', 'GABC')).toBe(true);
  });

  it('upserts by family + address and trims inputs', () => {
    const first = upsertContact([], { family: 'evm', name: ' Alice ', address: '0xAbCd' });
    expect(first).toHaveLength(1);
    expect(first[0]!.name).toBe('Alice');

    const updated = upsertContact(first, { family: 'evm', name: 'Alice Treasury', address: '0xabcd' });
    expect(updated).toHaveLength(1);
    expect(updated[0]!.name).toBe('Alice Treasury');
    expect(updated[0]!.address).toBe('0xabcd');
  });

  it('rejects empty contact names and removes by id', () => {
    expect(() => upsertContact([], { family: 'stellar', name: '   ', address: 'GABC' })).toThrow('Enter a contact name');
    const list = upsertContact([], { family: 'stellar', name: 'Bob', address: 'GABC' });
    expect(removeContact(list, list[0]!.id)).toEqual([]);
  });

  it('collects unique recent recipients excluding self, cancels, and saved contacts', () => {
    const saved = upsertContact([], { family: 'evm', name: 'Saved', address: '0x70997970c51812dc3a010c7d01b50e0d17dc79c8' });
    const txs: TrackedTx[] = [
      tx({ to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' }), // matches saved (different case)
      tx({ kind: 'cancel', to: '0x1111111111111111111111111111111111111111' }), // cancel ignored
      tx({ to: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' }), // self ignored
      tx({ to: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' }),
      tx({ to: '0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc' }), // duplicate
      tx({ family: 'solana', to: 'So11111111111111111111111111111111111111112' }), // other family
    ];
    expect(recentRecipients(txs, 'evm', saved, '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266')).toEqual([
      '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
    ]);
  });
});
