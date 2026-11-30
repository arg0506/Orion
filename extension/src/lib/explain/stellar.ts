import { Address, FeeBumpTransaction, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { fromUnits } from '../chains/types';
import { shortAddr, type TxActionItem, type TxExplanation, type TxPermission, type TxRawDetail } from './types';

const MAX_STELLAR_TRUST_LIMIT = '922337203685.4775807';

function trimAmount(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

function formatAsset(asset: any): string {
  if (!asset) return 'Unknown asset';
  if (typeof asset.isNative === 'function' ? asset.isNative() : asset.type === 'native' || !asset.code) return 'XLM';
  return asset.issuer ? `${asset.code} (${shortAddr(asset.issuer)})` : String(asset.code);
}

export interface StellarExplainInput {
  passphrase: string;
  network: string;
  site?: string;
}

export function explainStellarTransaction(xdrStr: string, input: StellarExplainInput): TxExplanation {
  const base = {
    family: 'stellar' as const,
    network: input.network,
    site: input.site,
  };

  if (!xdrStr || !xdrStr.trim()) {
    return {
      ...base,
      isUnknown: true,
      headline: 'Unknown transaction',
      summary: 'Stellar transaction XDR is empty and could not be decoded.',
      assets: [],
      permissions: [],
      effects: [{ title: 'Empty XDR', summary: 'No Stellar XDR provided', known: false }],
      unverifiedReasons: ['No transaction XDR was provided.'],
      rawDetails: [{ label: 'Network passphrase', value: input.passphrase, mono: true }],
    };
  }

  let parsed: Transaction | FeeBumpTransaction;
  try {
    parsed = TransactionBuilder.fromXDR(xdrStr, input.passphrase);
  } catch {
    return {
      ...base,
      isUnknown: true,
      headline: 'Unknown transaction',
      summary: 'Stellar XDR is malformed or does not match the network passphrase.',
      assets: [],
      permissions: [],
      effects: [{ title: 'Malformed XDR', summary: 'Could not decode Stellar transaction envelope', known: false }],
      unverifiedReasons: ['Orion could not parse this XDR envelope with the specified network passphrase.'],
      rawDetails: [
        { label: 'Network passphrase', value: input.passphrase, mono: true },
        { label: 'Raw XDR', value: xdrStr, mono: true },
      ],
    };
  }

  const feeBump = parsed instanceof FeeBumpTransaction ? parsed : null;
  const inner = feeBump ? feeBump.innerTransaction : (parsed as Transaction);
  const sender = feeBump ? feeBump.feeSource : inner.source;
  const fee = `${fromUnits(BigInt(parsed.fee), 7)} XLM (${parsed.fee} stroops)`;

  const effects: TxActionItem[] = [];
  const permissions: TxPermission[] = [];
  const assets: string[] = [];
  const unverifiedReasons: string[] = [];
  const rawDetails: TxRawDetail[] = [
    { label: 'Source', value: inner.source, mono: true },
    { label: 'Sequence', value: inner.sequence, mono: true },
    { label: 'Max fee', value: fee, mono: true },
  ];
  if (feeBump) {
    rawDetails.unshift({ label: 'Fee bump payer', value: feeBump.feeSource, mono: true });
  }
  const memoVal = inner.memo?.value ? String(inner.memo.value) : undefined;
  if (memoVal) rawDetails.push({ label: 'Memo', value: memoVal, mono: false });
  rawDetails.push({ label: 'Raw XDR', value: xdrStr, mono: true });

  let primaryTarget: string | undefined;
  let primaryTargetLabel: TxExplanation['targetLabel'];

  if (inner.operations.length === 0) {
    unverifiedReasons.push('Transaction contains zero operations.');
  }

  inner.operations.forEach((op: any, idx: number) => {
    const num = `#${idx + 1}`;
    switch (op.type) {
      case 'payment': {
        const asset = formatAsset(op.asset);
        const amt = trimAmount(String(op.amount));
        assets.push(`${amt} ${asset}`);
        if (!primaryTarget && op.destination) {
          primaryTarget = op.destination;
          primaryTargetLabel = 'Destination';
        }
        effects.push({
          title: `Send ${asset}`,
          summary: `Send ${amt} ${asset} to ${shortAddr(op.destination)}`,
          known: true,
        });
        break;
      }

      case 'createAccount': {
        const amt = trimAmount(String(op.startingBalance));
        assets.push(`${amt} XLM`);
        if (!primaryTarget && op.destination) {
          primaryTarget = op.destination;
          primaryTargetLabel = 'Destination';
        }
        effects.push({
          title: 'Create Stellar account',
          summary: `Create & fund ${shortAddr(op.destination)} with ${amt} XLM`,
          known: true,
        });
        break;
      }

      case 'pathPaymentStrictReceive':
      case 'pathPaymentStrictSend': {
        const sendAsset = formatAsset(op.sendAsset);
        const destAsset = formatAsset(op.destAsset);
        const sendAmt = trimAmount(String(op.sendMax ?? op.sendAmount));
        const destAmt = trimAmount(String(op.destAmount ?? op.destMin));
        assets.push(`${sendAmt} ${sendAsset} → ${destAmt} ${destAsset}`);
        if (!primaryTarget && op.destination) {
          primaryTarget = op.destination;
          primaryTargetLabel = 'Destination';
        }
        effects.push({
          title: 'Path payment swap',
          summary: `Swap ${sendAmt} ${sendAsset} for ${destAmt} ${destAsset} to ${shortAddr(op.destination)}`,
          known: true,
        });
        break;
      }

      case 'changeTrust': {
        const line = formatAsset(op.line);
        const limitClean = op.limit ? trimAmount(String(op.limit)) : '';
        const isRemove = limitClean === '0';
        const isUnlimited = op.limit === MAX_STELLAR_TRUST_LIMIT || !op.limit;
        const allowance = isRemove ? '0 (remove trustline)' : isUnlimited ? 'Max / unlimited trustline' : limitClean;
        permissions.push({
          grantee: op.line?.issuer ? String(op.line.issuer) : 'Asset issuer',
          asset: line,
          allowance,
          broad: false,
          warning: isRemove ? undefined : `Allows your account to hold and receive ${line}.`,
        });
        effects.push({
          title: isRemove ? 'Remove trustline' : 'Add or update trustline',
          summary: `${isRemove ? 'Remove' : 'Trust'} ${line} (limit: ${allowance})`,
          known: true,
        });
        break;
      }

      case 'setOptions': {
        const changes: string[] = [];
        if (op.signer) {
          const signerKey =
            op.signer.ed25519PublicKey ?? op.signer.sha256Hash ?? op.signer.preAuthTx ?? 'custom signer';
          const weight = op.signer.weight ?? 0;
          permissions.push({
            grantee: String(signerKey),
            asset: `Stellar account ${shortAddr(op.source ?? inner.source)}`,
            allowance: `Signer weight ${weight}`,
            broad: weight > 0,
            warning:
              weight > 0
                ? `Adds or modifies account signer ${shortAddr(String(signerKey))} with weight ${weight} — could grant control over your account.`
                : `Removes signer ${shortAddr(String(signerKey))} (weight 0).`,
          });
          changes.push(`signer ${shortAddr(String(signerKey))} (weight ${weight})`);
        }
        if (op.masterWeight !== undefined) {
          permissions.push({
            grantee: 'Master key',
            asset: `Stellar account ${shortAddr(op.source ?? inner.source)}`,
            allowance: `Master weight ${op.masterWeight}`,
            broad: true,
            warning: `Changes master key weight to ${op.masterWeight}. Setting weight to 0 disables signing with your main key.`,
          });
          changes.push(`masterWeight=${op.masterWeight}`);
        }
        if (op.lowThreshold !== undefined || op.medThreshold !== undefined || op.highThreshold !== undefined) {
          const thresh = `low=${op.lowThreshold ?? 'unchanged'}, med=${op.medThreshold ?? 'unchanged'}, high=${op.highThreshold ?? 'unchanged'}`;
          permissions.push({
            grantee: 'Account thresholds',
            asset: `Stellar account ${shortAddr(op.source ?? inner.source)}`,
            allowance: thresh,
            broad: true,
            warning: `Modifies account signing thresholds (${thresh}).`,
          });
          changes.push(`thresholds (${thresh})`);
        }
        if (op.homeDomain !== undefined) changes.push(`homeDomain="${op.homeDomain}"`);
        if (op.inflationDest) changes.push(`inflationDest=${shortAddr(op.inflationDest)}`);
        if (op.setFlags) changes.push(`setFlags=${op.setFlags}`);
        if (op.clearFlags) changes.push(`clearFlags=${op.clearFlags}`);
        effects.push({
          title: 'Update account options',
          summary: changes.length ? changes.join(', ') : 'Account option update',
          known: true,
        });
        break;
      }

      case 'accountMerge': {
        if (!primaryTarget && op.destination) {
          primaryTarget = op.destination;
          primaryTargetLabel = 'Destination';
        }
        permissions.push({
          grantee: op.destination,
          asset: `Entire Stellar account (${shortAddr(op.source ?? inner.source)})`,
          allowance: 'All XLM & closes account',
          broad: true,
          warning: `Account merge permanently deletes this account and sends all remaining XLM to ${shortAddr(op.destination)}.`,
        });
        effects.push({
          title: 'Merge account',
          summary: `Send all XLM and merge account into ${shortAddr(op.destination)}`,
          known: true,
        });
        break;
      }

      case 'manageBuyOffer':
      case 'manageSellOffer':
      case 'createPassiveSellOffer': {
        const selling = formatAsset(op.selling);
        const buying = formatAsset(op.buying);
        const amt = op.amount ?? op.buyAmount;
        assets.push(`${amt} ${op.type === 'manageBuyOffer' ? buying : selling}`);
        effects.push({
          title: 'Stellar DEX offer',
          summary: `${op.type}: ${amt} (${selling} ↔ ${buying} @ ${op.price})`,
          known: true,
        });
        break;
      }

      case 'manageData': {
        effects.push({
          title: op.value ? 'Set account data' : 'Delete account data',
          summary: `Key "${op.name}"`,
          known: true,
        });
        break;
      }

      case 'bumpSequence': {
        effects.push({
          title: 'Bump sequence',
          summary: `Bump account sequence to ${op.bumpTo}`,
          known: true,
        });
        break;
      }

      case 'invokeHostFunction': {
        let detail = 'Soroban smart contract call';
        let contractId: string | undefined;
        try {
          const sw = op.func?.switch?.()?.name;
          if (sw === 'hostFunctionTypeInvokeContract') {
            const inv = op.func.invokeContract();
            contractId = Address.fromScAddress(inv.contractAddress()).toString();
            const fnName = inv.functionName().toString();
            const argCount = inv.args().length;
            detail = `Invoke ${fnName}(${argCount} arg${argCount === 1 ? '' : 's'}) on ${shortAddr(contractId)}`;
            if (!primaryTarget) {
              primaryTarget = contractId;
              primaryTargetLabel = 'Contract';
            }
            rawDetails.push({ label: `Op ${num} contract`, value: contractId, mono: true });
            rawDetails.push({ label: `Op ${num} method`, value: fnName, mono: true });
          } else if (sw === 'hostFunctionTypeCreateContract' || sw === 'hostFunctionTypeCreateContractV2') {
            detail = 'Deploy Soroban smart contract';
          } else if (sw === 'hostFunctionTypeUploadContractWasm') {
            detail = 'Upload Soroban contract WASM';
          }
        } catch {
          /* fall back to generic Soroban label */
        }
        effects.push({
          title: `${num} Soroban host function`,
          summary: detail,
          programOrContract: contractId,
          known: false,
        });
        unverifiedReasons.push(`${detail}: Orion cannot verify Soroban smart contract execution or inner asset transfers.`);
        break;
      }

      default: {
        effects.push({
          title: `${num} Unknown operation (${String(op.type ?? 'unknown')})`,
          summary: `Operation type "${String(op.type ?? 'unknown')}" is not decoded by Orion`,
          known: false,
        });
        unverifiedReasons.push(`Operation ${num} (${String(op.type ?? 'unknown')}) is unfamiliar and could not be verified.`);
      }
    }
  });

  const isUnknown = unverifiedReasons.length > 0;
  let headline = 'Unknown transaction';
  let summary = 'This Stellar transaction includes operations Orion could not verify.';

  if (!isUnknown) {
    if (permissions.some((p) => p.broad)) {
      headline = effects[0]!.title;
      summary = permissions.find((p) => p.broad)?.warning ?? effects[0]!.summary;
    } else if (effects.length === 1) {
      headline = effects[0]!.title;
      summary = effects[0]!.summary;
    } else {
      headline = effects[0]!.title;
      summary = `${effects[0]!.summary} (+${effects.length - 1} more operation${effects.length - 1 === 1 ? '' : 's'})`;
    }
  } else if (effects.length > 0) {
    const knownCount = effects.filter((e) => e.known).length;
    summary = knownCount > 0
      ? `Decoded ${knownCount} of ${effects.length} operation(s), but unverified Soroban or unfamiliar operations remain.`
      : effects[0]!.summary;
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
