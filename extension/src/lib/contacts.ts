import type { Family } from './networks';
import type { TrackedTx } from './chains/types';

export interface Contact {
  id: string;
  name: string;
  address: string;
  family: Family;
  createdAt: number;
}

export function sameAddress(family: Family, a: string, b: string): boolean {
  const x = a.trim();
  const y = b.trim();
  return family === 'evm' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

export function upsertContact(list: Contact[], input: { name: string; address: string; family: Family }): Contact[] {
  const name = input.name.trim();
  const address = input.address.trim();
  if (!name) throw new Error('Enter a contact name');
  if (!address) throw new Error('Enter an address');
  const existing = list.find((c) => c.family === input.family && sameAddress(input.family, c.address, address));
  if (existing) {
    return list.map((c) => (c.id === existing.id ? { ...c, name, address } : c));
  }
  return [{ id: crypto.randomUUID(), name, address, family: input.family, createdAt: Date.now() }, ...list];
}

export function removeContact(list: Contact[], id: string): Contact[] {
  return list.filter((c) => c.id !== id);
}

/** Recent unique recipients for `family` from past transactions, excluding saved contacts and self. */
export function recentRecipients(txs: TrackedTx[], family: Family, contacts: Contact[], selfAddress?: string, limit = 5): string[] {
  const out: string[] = [];
  for (const tx of txs) {
    if (tx.family !== family || tx.kind === 'cancel' || !tx.to) continue;
    if (selfAddress && sameAddress(family, tx.to, selfAddress)) continue;
    if (contacts.some((c) => c.family === family && sameAddress(family, c.address, tx.to))) continue;
    if (out.some((a) => sameAddress(family, a, tx.to))) continue;
    out.push(tx.to);
    if (out.length >= limit) break;
  }
  return out;
}
