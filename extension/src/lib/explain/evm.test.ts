import { describe, expect, it } from 'vitest';
import { encodeFunctionData, maxUint256, parseAbi, parseEther } from 'viem';
import { explainEvmTransaction, extractTypedDataPermission } from './evm';

const ABI = parseAbi([
  'function transfer(address to, uint256 amount)',
  'function approve(address spender, uint256 amount)',
  'function setApprovalForAll(address operator, bool approved)',
  'function safeTransferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)',
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
  'function deposit()',
]);

const FROM = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const TOKEN = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const SPENDER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

describe('EVM transaction explanation', () => {
  it('explains a plain native ETH transfer', () => {
    const exp = explainEvmTransaction({
      from: FROM,
      to: TO,
      value: parseEther('0.25'),
      network: 'Sepolia',
      symbol: 'ETH',
      site: 'https://app.example.com',
      fee: 'Up to 0.00021 ETH',
    });
    expect(exp.isUnknown).toBe(false);
    expect(exp.headline).toBe('Send ETH');
    expect(exp.target).toBe(TO);
    expect(exp.targetLabel).toBe('Recipient');
    expect(exp.assets).toEqual(['0.25 ETH']);
    expect(exp.fee).toBe('Up to 0.00021 ETH');
    expect(exp.permissions).toEqual([]);
  });

  it('explains an ERC-20 transfer', () => {
    const data = encodeFunctionData({ abi: ABI, functionName: 'transfer', args: [TO, 5_000_000n] });
    const exp = explainEvmTransaction({ from: FROM, to: TOKEN, value: 0n, data, network: 'Sepolia', symbol: 'ETH' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.headline).toBe('Transfer token');
    expect(exp.target).toBe(TO);
    expect(exp.summary).toContain('5,000,000');
  });

  it('explains bounded vs unlimited ERC-20 approvals and flags unlimited spending', () => {
    const boundedData = encodeFunctionData({ abi: ABI, functionName: 'approve', args: [SPENDER, 1_000_000n] });
    const bounded = explainEvmTransaction({ from: FROM, to: TOKEN, data: boundedData, network: 'Sepolia', symbol: 'ETH' });
    expect(bounded.isUnknown).toBe(false);
    expect(bounded.headline).toBe('Approve token spending');
    expect(bounded.permissions).toHaveLength(1);
    expect(bounded.permissions[0]!.grantee).toBe(SPENDER);
    expect(bounded.permissions[0]!.broad).toBe(false);

    const unlimData = encodeFunctionData({ abi: ABI, functionName: 'approve', args: [SPENDER, maxUint256] });
    const unlimited = explainEvmTransaction({ from: FROM, to: TOKEN, data: unlimData, network: 'Sepolia', symbol: 'ETH' });
    expect(unlimited.permissions[0]!.broad).toBe(true);
    expect(unlimited.permissions[0]!.allowance).toContain('Unlimited');
    expect(unlimited.permissions[0]!.warning).toBeTruthy();

    const revokeData = encodeFunctionData({ abi: ABI, functionName: 'approve', args: [SPENDER, 0n] });
    const revoked = explainEvmTransaction({ from: FROM, to: TOKEN, data: revokeData, network: 'Sepolia', symbol: 'ETH' });
    expect(revoked.headline).toBe('Revoke token approval');
    expect(revoked.permissions[0]!.broad).toBe(false);
  });

  it('explains NFT setApprovalForAll and flags broad collection access', () => {
    const data = encodeFunctionData({ abi: ABI, functionName: 'setApprovalForAll', args: [SPENDER, true] });
    const exp = explainEvmTransaction({ from: FROM, to: TOKEN, data, network: 'Ethereum', symbol: 'ETH' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.headline).toBe('Approve all NFTs');
    expect(exp.permissions[0]!.broad).toBe(true);
    expect(exp.permissions[0]!.warning).toContain('every NFT');
  });

  it('explains Permit2 approve and EIP-2612 Permit typed data', () => {
    const permit2Data = encodeFunctionData({
      abi: ABI,
      functionName: 'approve',
      args: [TOKEN, SPENDER, (1n << 160n) - 1n, 1_800_000_000],
    });
    const exp = explainEvmTransaction({ from: FROM, to: '0x000000000022D473030F116dDEE9F6B43aC78BA3', data: permit2Data, network: 'Sepolia', symbol: 'ETH' });
    expect(exp.isUnknown).toBe(false);
    expect(exp.permissions[0]!.broad).toBe(true);
    expect(exp.permissions[0]!.grantee).toBe(SPENDER);

    const typedPerm = extractTypedDataPermission({
      domain: { name: 'USD Coin', verifyingContract: TOKEN },
      primaryType: 'Permit',
      message: { owner: FROM, spender: SPENDER, value: maxUint256.toString(), nonce: '0', deadline: '1800000000' },
    });
    expect(typedPerm).not.toBeNull();
    expect(typedPerm!.broad).toBe(true);
    expect(typedPerm!.grantee).toBe(SPENDER);
  });

  it('explains ERC-721 and ERC-1155 transfers and WETH deposit', () => {
    const nftData = encodeFunctionData({ abi: ABI, functionName: 'safeTransferFrom', args: [FROM, TO, 42n] });
    const nft = explainEvmTransaction({ from: FROM, to: TOKEN, data: nftData, network: 'Sepolia', symbol: 'ETH' });
    expect(nft.headline).toBe('Transfer NFT');
    expect(nft.assets[0]).toContain('#42');

    const erc1155Data = encodeFunctionData({ abi: ABI, functionName: 'safeTransferFrom', args: [FROM, TO, 7n, 3n, '0x'] });
    const semi = explainEvmTransaction({ from: FROM, to: TOKEN, data: erc1155Data, network: 'Sepolia', symbol: 'ETH' });
    expect(semi.headline).toBe('Transfer ERC-1155 asset');

    const wrapData = encodeFunctionData({ abi: ABI, functionName: 'deposit' });
    const wrap = explainEvmTransaction({ from: FROM, to: TOKEN, value: parseEther('1'), data: wrapData, network: 'Sepolia', symbol: 'ETH' });
    expect(wrap.headline).toBe('Wrap ETH');
  });

  it('flags unknown contract selectors with raw details and unverified reason', () => {
    const data = '0xdeadbeef0000000000000000000000000000000000000000000000000000000000000001';
    const exp = explainEvmTransaction({ from: FROM, to: TOKEN, value: 0n, data, network: 'Sepolia', symbol: 'ETH' });
    expect(exp.isUnknown).toBe(true);
    expect(exp.headline).toBe('Unknown transaction');
    expect(exp.unverifiedReasons[0]).toContain('0xdeadbeef');
    expect(exp.rawDetails.some((r) => r.label === 'Raw calldata' && r.value === data)).toBe(true);
  });

  it('handles contract deployment, malformed calldata, malformed value, and missing target as Unknown transaction', () => {
    const deploy = explainEvmTransaction({ from: FROM, data: '0x6080604052', network: 'Sepolia', symbol: 'ETH' });
    expect(deploy.isUnknown).toBe(true);
    expect(deploy.headline).toBe('Unknown transaction');

    const badHex = explainEvmTransaction({ from: FROM, to: TOKEN, data: '0x123', network: 'Sepolia', symbol: 'ETH' });
    expect(badHex.isUnknown).toBe(true);
    expect(badHex.headline).toBe('Unknown transaction');
    expect(badHex.unverifiedReasons[0]).toContain('not valid');

    const shortData = explainEvmTransaction({ from: FROM, to: TOKEN, data: '0x1234', network: 'Sepolia', symbol: 'ETH' });
    expect(shortData.isUnknown).toBe(true);
    expect(shortData.headline).toBe('Unknown transaction');

    const badVal = explainEvmTransaction({ from: FROM, to: TO, value: 'not-a-wei-value', network: 'Sepolia', symbol: 'ETH' });
    expect(badVal.isUnknown).toBe(true);
    expect(badVal.headline).toBe('Unknown transaction');
  });
});
