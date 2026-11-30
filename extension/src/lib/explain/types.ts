import type { Family } from '../networks';

export interface TxPermission {
  /** Who receives the permission (spender, operator, delegate, signer, etc.) */
  grantee: string;
  /** Affected asset, token, collection, or account */
  asset: string;
  /** Allowance amount or scope */
  allowance: string;
  /** Whether this grants unlimited or broad control */
  broad: boolean;
  /** Plain-language warning for broad/unlimited permissions */
  warning?: string;
}

export interface TxActionItem {
  title: string;
  summary: string;
  programOrContract?: string;
  known: boolean;
}

export interface TxRawDetail {
  label: string;
  value: string;
  mono?: boolean;
}

export interface TxExplanation {
  family: Family;
  /** True when any part is unfamiliar, incomplete, or undecodable */
  isUnknown: boolean;
  /** Prominent title: e.g. "Send ETH", "Approve token spending", or "Unknown transaction" */
  headline: string;
  /** Concise plain-language summary of what the tx does */
  summary: string;
  /** Network display name */
  network: string;
  /** Requesting site origin / host */
  site?: string;
  /** Sender / source / fee-payer address */
  sender?: string;
  /** Recipient, target contract, or destination */
  target?: string;
  targetLabel?: 'Recipient' | 'Contract' | 'Destination' | 'Target';
  /** Human-readable assets & amounts involved */
  assets: string[];
  /** Estimated or specified fee string */
  fee?: string;
  /** Permissions granted or modified */
  permissions: TxPermission[];
  /** Decoded actions or instructions */
  effects: TxActionItem[];
  /** What Orion could not verify (present whenever isUnknown is true) */
  unverifiedReasons: string[];
  /** Raw transaction details for inspection */
  rawDetails: TxRawDetail[];
}

export interface SimulationResult {
  status: 'passed' | 'failed' | 'unavailable';
  reason?: string;
  unitsConsumed?: string;
}

export const shortAddr = (a?: string, head = 6, tail = 4) =>
  !a ? '' : a.length <= head + tail + 2 ? a : `${a.slice(0, head)}…${a.slice(-tail)}`;

export const formatRawUnits = (v: bigint): string => {
  const s = v.toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

export const UNLIMITED_EVM_THRESHOLD = 10n ** 30n;
export const U64_MAX = 18_446_744_073_709_551_615n;
