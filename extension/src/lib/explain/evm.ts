import { decodeFunctionData, formatEther, isHex, parseAbi, type Hex } from 'viem';
import {
  UNLIMITED_EVM_THRESHOLD,
  formatRawUnits,
  shortAddr,
  type TxExplanation,
  type TxPermission,
  type TxRawDetail,
} from './types';

const KNOWN_EVM_ABI = parseAbi([
  'function transfer(address to, uint256 amount)',
  'function approve(address spender, uint256 amount)',
  'function increaseAllowance(address spender, uint256 addedValue)',
  'function decreaseAllowance(address spender, uint256 subtractedValue)',
  'function transferFrom(address from, address to, uint256 amount)',
  'function safeTransferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)',
  'function setApprovalForAll(address operator, bool approved)',
  'function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)',
  'function deposit()',
  'function withdraw(uint256 wad)',
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
]);

export interface EvmExplainInput {
  to?: string;
  from?: string;
  value?: bigint | string;
  data?: string;
  network: string;
  symbol: string;
  site?: string;
  fee?: string;
}

function parseValue(v?: bigint | string): { ok: true; value: bigint } | { ok: false; raw: string } {
  if (v === undefined || v === null || v === '') return { ok: true, value: 0n };
  if (typeof v === 'bigint') return v >= 0n ? { ok: true, value: v } : { ok: false, raw: v.toString() };
  try {
    const parsed = BigInt(v);
    return parsed >= 0n ? { ok: true, value: parsed } : { ok: false, raw: String(v) };
  } catch {
    return { ok: false, raw: String(v) };
  }
}

function buildRawDetails(input: EvmExplainInput, valueStr: string, selector?: string): TxRawDetail[] {
  const raw: TxRawDetail[] = [];
  if (input.from) raw.push({ label: 'From', value: input.from, mono: true });
  if (input.to) raw.push({ label: 'To', value: input.to, mono: true });
  raw.push({ label: 'Value', value: valueStr, mono: true });
  if (selector) raw.push({ label: 'Selector', value: selector, mono: true });
  if (input.data && input.data !== '0x') {
    raw.push({ label: 'Raw calldata', value: input.data, mono: true });
  }
  return raw;
}

export function explainEvmTransaction(input: EvmExplainInput): TxExplanation {
  const valRes = parseValue(input.value);
  const valueStr = valRes.ok ? `${formatEther(valRes.value)} ${input.symbol}` : String(valRes.raw);
  const data = input.data?.trim();

  const base = {
    family: 'evm' as const,
    network: input.network,
    site: input.site,
    sender: input.from,
    fee: input.fee,
  };

  if (!valRes.ok) {
    return {
      ...base,
      isUnknown: true,
      headline: 'Unknown transaction',
      summary: 'Orion could not verify this transaction because its native value is malformed.',
      target: input.to,
      targetLabel: input.to ? 'Target' : undefined,
      assets: [],
      permissions: [],
      effects: [{ title: 'Malformed value', summary: `Unparseable value: ${valRes.raw}`, known: false }],
      unverifiedReasons: ['The transaction value could not be parsed as a valid non-negative integer.'],
      rawDetails: buildRawDetails(input, valRes.raw),
    };
  }

  const nativeValue = valRes.value;
  const nativeFormatted = formatEther(nativeValue);
  const hasNative = nativeValue > 0n;

  if (data && data !== '0x') {
    const validHex = isHex(data) && (data.length - 2) % 2 === 0;
    if (!validHex) {
      return {
        ...base,
        isUnknown: true,
        headline: 'Unknown transaction',
        summary: 'Calldata is malformed hex and could not be decoded.',
        target: input.to,
        targetLabel: input.to ? 'Contract' : undefined,
        assets: hasNative ? [`${nativeFormatted} ${input.symbol}`] : [],
        permissions: [],
        effects: [{ title: 'Malformed calldata', summary: 'Invalid hexadecimal payload', programOrContract: input.to, known: false }],
        unverifiedReasons: ['Transaction calldata is not valid even-length hex, so Orion cannot decode what it does.'],
        rawDetails: buildRawDetails(input, valueStr),
      };
    }
  }

  // Contract deployment (no `to`)
  if (!input.to) {
    const hasInitCode = !!data && data !== '0x';
    return {
      ...base,
      isUnknown: true,
      headline: 'Unknown transaction',
      summary: hasInitCode
        ? `Deploys a new smart contract (${(data.length - 2) / 2} bytes of initcode).`
        : 'Incomplete transaction with no recipient address and no contract data.',
      target: undefined,
      assets: hasNative ? [`${nativeFormatted} ${input.symbol}`] : [],
      permissions: [],
      effects: [
        {
          title: hasInitCode ? 'Deploy contract' : 'Incomplete transaction',
          summary: hasInitCode ? `Deploys ${(data.length - 2) / 2} bytes of bytecode` : 'Missing recipient address',
          known: false,
        },
      ],
      unverifiedReasons: [
        hasInitCode
          ? 'Orion cannot inspect or verify arbitrary contract deployment bytecode.'
          : 'No recipient address ("to") or contract bytecode was provided.',
      ],
      rawDetails: buildRawDetails(input, valueStr),
    };
  }

  // Plain native transfer
  if (!data || data === '0x') {
    return {
      ...base,
      isUnknown: false,
      headline: `Send ${input.symbol}`,
      summary: `Send ${nativeFormatted} ${input.symbol} to ${shortAddr(input.to)}.`,
      target: input.to,
      targetLabel: 'Recipient',
      assets: [`${nativeFormatted} ${input.symbol}`],
      permissions: [],
      effects: [
        {
          title: `Transfer ${input.symbol}`,
          summary: `Send ${nativeFormatted} ${input.symbol} from ${shortAddr(input.from) || 'your account'} to ${shortAddr(input.to)}`,
          known: true,
        },
      ],
      unverifiedReasons: [],
      rawDetails: buildRawDetails(input, valueStr),
    };
  }

  const hexData = data as Hex;
  if (hexData.length < 10) {
    return {
      ...base,
      isUnknown: true,
      headline: 'Unknown transaction',
      summary: `Sends short raw data (${(hexData.length - 2) / 2} bytes) to ${shortAddr(input.to)}.`,
      target: input.to,
      targetLabel: 'Contract',
      assets: hasNative ? [`${nativeFormatted} ${input.symbol}`] : [],
      permissions: [],
      effects: [{ title: 'Short calldata', summary: `Unrecognized ${(hexData.length - 2) / 2}-byte payload`, programOrContract: input.to, known: false }],
      unverifiedReasons: ['Calldata is shorter than a 4-byte function selector, so Orion cannot identify any contract method.'],
      rawDetails: buildRawDetails(input, valueStr),
    };
  }

  const selector = hexData.slice(0, 10);
  try {
    const decoded = decodeFunctionData({ abi: KNOWN_EVM_ABI, data: hexData });
    const args = decoded.args ?? [];
    const contract = input.to;
    const assets: string[] = [];
    if (hasNative) assets.push(`${nativeFormatted} ${input.symbol}`);

    switch (decoded.functionName) {
      case 'transfer': {
        const [to, amount] = args as [string, bigint];
        const amt = formatRawUnits(amount);
        assets.push(`${amt} token units (${shortAddr(contract)})`);
        return {
          ...base,
          isUnknown: false,
          headline: 'Transfer token',
          summary: `Transfer ${amt} raw token units from ${shortAddr(contract)} to ${shortAddr(to)}.`,
          target: to,
          targetLabel: 'Recipient',
          assets,
          permissions: [],
          effects: [{ title: 'ERC-20 transfer', summary: `Send ${amt} raw units to ${shortAddr(to)}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }

      case 'approve': {
        // Distinguish ERC-20 approve(spender, amount) vs Permit2 approve(token, spender, amount, expiration)
        if (args.length === 4) {
          const [token, spender, amount, expiration] = args as [string, string, bigint, number | bigint];
          const unlimited = amount >= (1n << 159n) || amount >= UNLIMITED_EVM_THRESHOLD;
          const isRevoke = amount === 0n;
          const allowance = isRevoke ? '0 (revoked)' : unlimited ? `Unlimited (${amount.toString()})` : `${formatRawUnits(amount)} raw units`;
          const perm: TxPermission = {
            grantee: spender,
            asset: `Token ${token} (via Permit2 ${shortAddr(contract)})`,
            allowance: `${allowance} · expires ${expiration.toString()}`,
            broad: unlimited,
            warning: unlimited ? `Unlimited Permit2 approval: ${shortAddr(spender)} could spend all of token ${shortAddr(token)}.` : undefined,
          };
          return {
            ...base,
            isUnknown: false,
            headline: isRevoke ? 'Revoke Permit2 approval' : 'Approve Permit2 spending',
            summary: isRevoke
              ? `Revoke ${shortAddr(spender)} Permit2 allowance for token ${shortAddr(token)}.`
              : `Allow ${shortAddr(spender)} to spend ${unlimited ? 'unlimited' : formatRawUnits(amount)} raw units of ${shortAddr(token)} via Permit2.`,
            target: contract,
            targetLabel: 'Contract',
            assets,
            permissions: [perm],
            effects: [{ title: 'Permit2 approve', summary: `${isRevoke ? 'Revoke' : 'Approve'} ${shortAddr(spender)} for ${shortAddr(token)}`, programOrContract: contract, known: true }],
            unverifiedReasons: [],
            rawDetails: buildRawDetails(input, valueStr, selector),
          };
        }

        const [spender, amount] = args as [string, bigint];
        const unlimited = amount >= UNLIMITED_EVM_THRESHOLD;
        const isRevoke = amount === 0n;
        const allowance = isRevoke ? '0 (revoked)' : unlimited ? `Unlimited (${amount.toString()})` : `${formatRawUnits(amount)} raw units`;
        const perm: TxPermission = {
          grantee: spender,
          asset: `Token ${contract}`,
          allowance,
          broad: unlimited,
          warning: unlimited ? `Unlimited token approval: ${shortAddr(spender)} could spend all of this token in your wallet.` : undefined,
        };
        return {
          ...base,
          isUnknown: false,
          headline: isRevoke ? 'Revoke token approval' : 'Approve token spending',
          summary: isRevoke
            ? `Revoke ${shortAddr(spender)}'s spending approval on token ${shortAddr(contract)}.`
            : `Allow ${shortAddr(spender)} to spend ${unlimited ? 'unlimited' : `${formatRawUnits(amount)} raw units`} of token ${shortAddr(contract)}.`,
          target: contract,
          targetLabel: 'Contract',
          assets,
          permissions: [perm],
          effects: [{ title: 'ERC-20 approve', summary: `${isRevoke ? 'Revoke' : 'Grant'} allowance to ${shortAddr(spender)}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }

      case 'increaseAllowance':
      case 'decreaseAllowance': {
        const [spender, delta] = args as [string, bigint];
        const inc = decoded.functionName === 'increaseAllowance';
        const broad = inc && delta >= UNLIMITED_EVM_THRESHOLD;
        const amt = formatRawUnits(delta);
        return {
          ...base,
          isUnknown: false,
          headline: inc ? 'Increase token allowance' : 'Decrease token allowance',
          summary: `${inc ? 'Increase' : 'Decrease'} ${shortAddr(spender)}'s allowance on ${shortAddr(contract)} by ${amt} raw units.`,
          target: contract,
          targetLabel: 'Contract',
          assets,
          permissions: [
            {
              grantee: spender,
              asset: `Token ${contract}`,
              allowance: `${inc ? '+' : '-'}${amt} raw units`,
              broad,
              warning: broad ? `Large allowance increase for ${shortAddr(spender)}.` : undefined,
            },
          ],
          effects: [{ title: decoded.functionName, summary: `${inc ? '+' : '-'}${amt} raw units for ${shortAddr(spender)}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }

      case 'transferFrom': {
        const [from, to, amountOrId] = args as [string, string, bigint];
        const val = formatRawUnits(amountOrId);
        assets.push(`${val} token units or ID (${shortAddr(contract)})`);
        return {
          ...base,
          isUnknown: false,
          headline: 'Transfer token or NFT',
          summary: `Transfer ${val} (raw units or token ID) on ${shortAddr(contract)} from ${shortAddr(from)} to ${shortAddr(to)}.`,
          target: contract,
          targetLabel: 'Contract',
          assets,
          permissions: [],
          effects: [{ title: 'transferFrom', summary: `Move ${val} from ${shortAddr(from)} to ${shortAddr(to)}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }

      case 'safeTransferFrom': {
        if (args.length === 5) {
          const [from, to, id, amount] = args as [string, string, bigint, bigint, Hex];
          assets.push(`${formatRawUnits(amount)} × ID #${id.toString()} (${shortAddr(contract)})`);
          return {
            ...base,
            isUnknown: false,
            headline: 'Transfer ERC-1155 asset',
            summary: `Transfer ${formatRawUnits(amount)} of token #${id.toString()} on ${shortAddr(contract)} from ${shortAddr(from)} to ${shortAddr(to)}.`,
            target: contract,
            targetLabel: 'Contract',
            assets,
            permissions: [],
            effects: [{ title: 'ERC-1155 safeTransferFrom', summary: `Send ${formatRawUnits(amount)} × #${id.toString()} to ${shortAddr(to)}`, programOrContract: contract, known: true }],
            unverifiedReasons: [],
            rawDetails: buildRawDetails(input, valueStr, selector),
          };
        }
        const [from, to, tokenId] = args as [string, string, bigint];
        assets.push(`NFT #${tokenId.toString()} (${shortAddr(contract)})`);
        return {
          ...base,
          isUnknown: false,
          headline: 'Transfer NFT',
          summary: `Transfer NFT #${tokenId.toString()} on ${shortAddr(contract)} from ${shortAddr(from)} to ${shortAddr(to)}.`,
          target: contract,
          targetLabel: 'Contract',
          assets,
          permissions: [],
          effects: [{ title: 'ERC-721 safeTransferFrom', summary: `Send NFT #${tokenId.toString()} to ${shortAddr(to)}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }

      case 'setApprovalForAll': {
        const [operator, approved] = args as [string, boolean];
        const perm: TxPermission = {
          grantee: operator,
          asset: `Collection ${contract}`,
          allowance: approved ? 'All items in collection (unlimited)' : 'Revoked (false)',
          broad: approved,
          warning: approved ? `Grants ${shortAddr(operator)} control over every NFT you own in collection ${shortAddr(contract)}.` : undefined,
        };
        return {
          ...base,
          isUnknown: false,
          headline: approved ? 'Approve all NFTs' : 'Revoke collection approval',
          summary: approved
            ? `Grant ${shortAddr(operator)} permission to transfer all NFTs from collection ${shortAddr(contract)}.`
            : `Revoke ${shortAddr(operator)}'s operator permission on collection ${shortAddr(contract)}.`,
          target: contract,
          targetLabel: 'Contract',
          assets,
          permissions: [perm],
          effects: [{ title: 'setApprovalForAll', summary: `${approved ? 'Approve' : 'Revoke'} operator ${shortAddr(operator)}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }

      case 'deposit': {
        return {
          ...base,
          isUnknown: false,
          headline: `Wrap ${input.symbol}`,
          summary: `Deposit ${nativeFormatted} ${input.symbol} into wrapped token contract ${shortAddr(contract)}.`,
          target: contract,
          targetLabel: 'Contract',
          assets: hasNative ? [`${nativeFormatted} ${input.symbol}`] : [`0 ${input.symbol}`],
          permissions: [],
          effects: [{ title: 'Wrapped native deposit', summary: `Wrap ${nativeFormatted} ${input.symbol}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }

      case 'withdraw': {
        const [wad] = args as [bigint];
        const amt = formatEther(wad);
        assets.push(`${amt} wrapped ${input.symbol}`);
        return {
          ...base,
          isUnknown: false,
          headline: `Unwrap ${input.symbol}`,
          summary: `Withdraw ${amt} ${input.symbol} from wrapped token contract ${shortAddr(contract)}.`,
          target: contract,
          targetLabel: 'Contract',
          assets,
          permissions: [],
          effects: [{ title: 'Wrapped native withdraw', summary: `Unwrap ${amt} ${input.symbol}`, programOrContract: contract, known: true }],
          unverifiedReasons: [],
          rawDetails: buildRawDetails(input, valueStr, selector),
        };
      }
    }
  } catch {
    // Unknown function selector or invalid ABI arguments
  }

  return {
    ...base,
    isUnknown: true,
    headline: 'Unknown transaction',
    summary: `Calls unrecognized contract method ${selector} on ${shortAddr(input.to)}.`,
    target: input.to,
    targetLabel: 'Contract',
    assets: hasNative ? [`${nativeFormatted} ${input.symbol}`] : [],
    permissions: [],
    effects: [{ title: `Contract call ${selector}`, summary: `Unrecognized method on ${shortAddr(input.to)}`, programOrContract: input.to, known: false }],
    unverifiedReasons: [
      `Orion does not recognize function selector ${selector} (or its parameters are malformed) and cannot verify what this contract call will do.`,
    ],
    rawDetails: buildRawDetails(input, valueStr, selector),
  };
}

/** Detect EIP-2612 Permit / Permit2 typed data approvals so Approval UI can highlight permissions. */
export function extractTypedDataPermission(typed: { domain?: any; primaryType?: string; message?: any }): TxPermission | null {
  const m = typed?.message;
  const pt = typed?.primaryType;
  if (!m || typeof m !== 'object') return null;

  if (pt === 'Permit' && m.spender && m.value !== undefined) {
    try {
      const val = BigInt(m.value);
      const unlimited = val >= UNLIMITED_EVM_THRESHOLD;
      const asset = typed.domain?.name
        ? `${typed.domain.name}${typed.domain.verifyingContract ? ` (${shortAddr(typed.domain.verifyingContract)})` : ''}`
        : String(typed.domain?.verifyingContract ?? 'Token');
      return {
        grantee: String(m.spender),
        asset,
        allowance: val === 0n ? '0 (revoked)' : unlimited ? `Unlimited (${val.toString()})` : `${formatRawUnits(val)} raw units`,
        broad: unlimited,
        warning: unlimited ? `Unlimited off-chain Permit signature: ${shortAddr(String(m.spender))} could spend all of this token.` : undefined,
      };
    } catch {
      return null;
    }
  }

  if (pt === 'PermitSingle' && m.spender && m.details?.token && m.details?.amount !== undefined) {
    try {
      const val = BigInt(m.details.amount);
      const unlimited = val >= (1n << 159n) || val >= UNLIMITED_EVM_THRESHOLD;
      return {
        grantee: String(m.spender),
        asset: `Token ${String(m.details.token)} (Permit2)`,
        allowance: val === 0n ? '0 (revoked)' : unlimited ? `Unlimited (${val.toString()})` : `${formatRawUnits(val)} raw units`,
        broad: unlimited,
        warning: unlimited ? `Unlimited Permit2 signature for ${shortAddr(String(m.spender))}.` : undefined,
      };
    } catch {
      return null;
    }
  }

  return null;
}
