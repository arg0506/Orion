import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeFunctionData, parseAbi } from 'viem';

const mockRequestApproval = vi.fn();
const mockSendRaw = vi.fn();
const mockEstimateGas = vi.fn();

vi.mock('../approvals', () => ({
  requestApproval: (...args: any[]) => mockRequestApproval(...args),
}));

vi.mock('../tracker', () => ({
  startTracking: vi.fn(),
}));

vi.mock('../wallet', () => ({
  activeNetwork: vi.fn(async () => ({
    id: 'evm:sepolia',
    family: 'evm',
    name: 'Sepolia',
    symbol: 'ETH',
    decimals: 18,
    chainId: 11155111,
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    kind: 'testnet',
  })),
  addresses: vi.fn(async () => ({ evm: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' })),
  allNetworks: vi.fn(async () => []),
  broadcastAccounts: vi.fn(),
  getSettings: vi.fn(async () => ({ showMainnets: false, active: {}, customNetworks: [] })),
  isPermitted: vi.fn(async () => true),
  isUnlocked: vi.fn(async () => true),
  keys: vi.fn(async () => ({ evm: { account: { address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' } } })),
  revoke: vi.fn(),
  saveSettings: vi.fn(),
  upsertTx: vi.fn(),
}));

vi.mock('../chains/evm', () => ({
  evmClient: () => ({ estimateGas: (...args: any[]) => mockEstimateGas(...args) }),
  evmFees: vi.fn(async () => ({ maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n })),
  evmAdapter: {
    sendRaw: (...args: any[]) => mockSendRaw(...args),
  },
}));

import { handleEvm } from '../dapp/evm';

const ABI = parseAbi(['function approve(address spender, uint256 amount)']);

describe('handleEvm approval explanation & simulation separation', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('passes separate simulation failure and decoded approval explanation, and preserves exact tx params on approval', async () => {
    mockEstimateGas.mockRejectedValue(Object.assign(new Error('execution reverted: ERC20: paused'), { shortMessage: 'execution reverted: ERC20: paused' }));
    mockRequestApproval.mockResolvedValue({ speed: 'normal' });
    mockSendRaw.mockResolvedValue({ id: '1', hash: '0xabc', family: 'evm', networkId: 'evm:sepolia', from: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', to: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', amount: '0', symbol: 'ETH', createdAt: 1, status: 'pending', kind: 'send' });

    const data = encodeFunctionData({ abi: ABI, functionName: 'approve', args: ['0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', 10n ** 32n] });
    const to = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
    const hash = await handleEvm({
      family: 'evm',
      method: 'eth_sendTransaction',
      origin: 'https://app.example.com',
      params: [{ to, value: '0x0', data }],
    });

    expect(hash).toBe('0xabc');
    expect(mockRequestApproval).toHaveBeenCalledTimes(1);
    const approvalArg = mockRequestApproval.mock.calls[0]![0];
    expect(approvalArg.details.explanation.isUnknown).toBe(false);
    expect(approvalArg.details.explanation.permissions[0].broad).toBe(true);
    expect(approvalArg.details.simulationResult).toEqual({
      status: 'failed',
      reason: 'execution reverted: ERC20: paused',
    });

    // Exact recipient, value, and calldata forwarded unchanged
    expect(mockSendRaw).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      { to, value: 0n, data, gas: undefined },
      'normal'
    );
  });
});
