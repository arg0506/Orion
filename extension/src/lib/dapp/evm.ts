import { getAddress, hexToString, isHex, type Hex, formatEther } from 'viem';
import type { DappRequest } from '../messages';
import { ERR, perr, ProviderError } from '../messages';
import { requestApproval } from '../approvals';
import { activeNetwork, addresses, allNetworks, broadcastAccounts, getSettings, isPermitted, isUnlocked, keys, revoke, saveSettings, upsertTx } from '../wallet';
import { evmAdapter, evmClient, evmFees } from '../chains/evm';
import { explainEvmTransaction, extractTypedDataPermission, type SimulationResult } from '../explain';
import { ensureConnected, requirePermission } from './connect';
import { startTracking } from '../tracker';

const SIGNING_UNSUPPORTED = new Set(['eth_sign', 'eth_signTransaction', 'eth_signTypedData', 'eth_signTypedData_v1', 'eth_signTypedData_v3']);
const hexChain = (id: number) => '0x' + id.toString(16);

function readableMessage(hex: string) {
  if (!isHex(hex)) return hex;
  try {
    const s = hexToString(hex as Hex);
    return /^[\x09\x0A\x0D\x20-\x7E -￿]*$/.test(s) ? s : hex;
  } catch {
    return hex;
  }
}

export async function handleEvm(req: DappRequest): Promise<unknown> {
  const net = await activeNetwork('evm');
  const p = req.params ?? [];

  switch (req.method) {
    case 'eth_chainId':
      return hexChain(net.chainId!);
    case 'net_version':
      return String(net.chainId);
    case 'eth_accounts':
      return (await isPermitted(req.origin, 'evm')) && (await isUnlocked()) ? [(await addresses()).evm] : [];
    case 'eth_requestAccounts':
    case 'wallet_requestPermissions':
      await ensureConnected(req);
      await broadcastAccounts();
      return req.method === 'eth_requestAccounts' ? [(await addresses()).evm] : [{ parentCapability: 'eth_accounts' }];
    case 'wallet_getPermissions':
      return (await isPermitted(req.origin, 'evm')) ? [{ parentCapability: 'eth_accounts' }] : [];
    case 'wallet_revokePermissions':
      await revoke(req.origin, 'evm');
      return null;

    case 'wallet_switchEthereumChain': {
      const want = parseInt(p[0]?.chainId, 16);
      const s = await getSettings();
      const target = (await allNetworks()).find((n) => n.family === 'evm' && n.chainId === want && (s.showMainnets || n.kind !== 'mainnet'));
      if (!target) throw perr(ERR.unknownChain);
      await saveSettings({ active: { ...s.active, evm: target.id } });
      await broadcastAccounts();
      return null;
    }

    case 'wallet_addEthereumChain': {
      const c = p[0] ?? {};
      const chainId = parseInt(c.chainId, 16);
      if (!chainId || !c.rpcUrls?.[0]) throw new ProviderError(-32602, 'chainId and rpcUrls are required');
      const existing = (await allNetworks()).find((n) => n.family === 'evm' && n.chainId === chainId);
      if (!existing) {
        await requestApproval({
          kind: 'addChain',
          family: 'evm',
          origin: req.origin,
          favicon: req.favicon,
          details: { chainId, name: c.chainName ?? `Chain ${chainId}`, rpcUrl: c.rpcUrls[0], symbol: c.nativeCurrency?.symbol ?? 'ETH', explorerUrl: c.blockExplorerUrls?.[0] },
        });
        const s = await getSettings();
        await saveSettings({
          customNetworks: [...s.customNetworks, { chainId, name: c.chainName ?? `Chain ${chainId}`, rpcUrl: c.rpcUrls[0], symbol: c.nativeCurrency?.symbol ?? 'ETH', explorerUrl: c.blockExplorerUrls?.[0] }],
        });
      }
      const s = await getSettings();
      await saveSettings({ active: { ...s.active, evm: existing?.id ?? `evm:custom-${chainId}` } });
      await broadcastAccounts();
      return null;
    }

    case 'personal_sign': {
      await requirePermission(req);
      const [message, addr] = p;
      const me = (await addresses().catch(() => null))?.evm;
      if (me && addr && getAddress(addr) !== me) throw new ProviderError(4100, 'That address is not the connected account');
      await requestApproval({ kind: 'signMessage', family: 'evm', origin: req.origin, favicon: req.favicon, networkId: net.id, details: { message: readableMessage(message) } });
      const k = await keys();
      return k.evm.account.signMessage({ message: isHex(message) ? { raw: message as Hex } : message });
    }

    case 'eth_signTypedData_v4': {
      await requirePermission(req);
      const typed = typeof p[1] === 'string' ? JSON.parse(p[1]) : p[1];
      const permission = extractTypedDataPermission(typed);
      await requestApproval({
        kind: 'signTypedData',
        family: 'evm',
        origin: req.origin,
        favicon: req.favicon,
        networkId: net.id,
        details: { domain: typed.domain, primaryType: typed.primaryType, message: typed.message, permission },
      });
      const k = await keys();
      const { EIP712Domain: _ignored, ...types } = typed.types;
      return k.evm.account.signTypedData({ domain: typed.domain, types, primaryType: typed.primaryType, message: typed.message });
    }

    case 'eth_sendTransaction': {
      await requirePermission(req);
      const t = p[0] ?? {};
      const client = evmClient(net);
      const me = (await addresses().catch(() => null))?.evm;
      if (t.from && me && getAddress(t.from) !== me) throw new ProviderError(4100, 'That address is not the connected account');
      let value = 0n;
      let validValue = true;
      try {
        value = t.value ? BigInt(t.value) : 0n;
      } catch {
        validValue = false;
      }
      const data = (t.data ?? t.input) as Hex | undefined;
      // Simulate before asking: estimateGas fails with the revert reason if the call would revert.
      let gas: bigint | undefined;
      try {
        gas = t.gas ? BigInt(t.gas) : undefined;
      } catch {
        gas = undefined;
      }
      let simulationResult: SimulationResult = { status: 'passed' };
      if (!validValue) {
        simulationResult = { status: 'failed', reason: 'Transaction value could not be parsed' };
      } else {
        try {
          gas = gas ?? (await client.estimateGas({ account: (me ?? t.from) as Hex, to: t.to, value, data }));
        } catch (e: any) {
          simulationResult = { status: 'failed', reason: e?.shortMessage ?? e?.message ?? 'This transaction is expected to fail' };
        }
      }
      const fees = await evmFees(client, 'fast').catch(() => null);
      const estFee = gas && fees ? formatEther(gas * fees.maxFeePerGas) : undefined;
      const explanation = explainEvmTransaction({
        to: t.to,
        from: me ?? t.from,
        value: validValue ? value : String(t.value),
        data,
        network: net.name,
        symbol: net.symbol,
        site: req.origin,
        fee: estFee ? `Up to ${estFee} ${net.symbol}` : undefined,
      });
      const decision = await requestApproval({
        kind: 'sendTransaction',
        family: 'evm',
        origin: req.origin,
        favicon: req.favicon,
        networkId: net.id,
        details: {
          explanation,
          simulationResult,
          // Keep legacy fields for compatibility
          to: t.to ?? '(contract creation)',
          value: validValue ? formatEther(value) : String(t.value ?? '0'),
          symbol: net.symbol,
          gas: gas?.toString(),
          maxFee: estFee,
          simulation: { ok: simulationResult.status === 'passed', reason: simulationResult.reason },
        },
      });
      const k = await keys();
      const tracked = await evmAdapter.sendRaw(net, k.evm, { to: t.to, value, data, gas: gas ? (gas * 12n) / 10n : undefined }, decision?.speed === 'normal' ? 'normal' : 'fast');
      await upsertTx({ ...tracked, kind: 'dapp', origin: req.origin });
      startTracking();
      return tracked.hash;
    }
  }

  if (SIGNING_UNSUPPORTED.has(req.method)) throw perr(ERR.unsupported, `${req.method} is not supported. Use personal_sign or eth_signTypedData_v4.`);
  if (/^(eth_|net_|web3_)/.test(req.method)) {
    // Read-only JSON-RPC goes straight to the active network.
    return evmClient(net).request({ method: req.method as any, params: p as any });
  }
  throw perr(ERR.unsupported, `Orion does not support ${req.method}`);
}
