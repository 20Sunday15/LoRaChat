import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { randomBytes } from '../utils/random';

/** 好友会话密钥：双方好友码排序 + 各自 salt 派生，加好友时交换 salt */
export function deriveSessionKey(codeA: string, codeB: string, saltA: string, saltB: string): Uint8Array {
  const codes = [codeA, codeB].sort();
  const salts = [saltA, saltB].sort();
  const ikm = new TextEncoder().encode('lora|' + codes.join('|'));
  const info = new TextEncoder().encode('session|' + salts.join('|'));
  return hkdf(sha256, ikm, undefined, info, 32);
}

export function randomSalt(): string {
  return bytesToHex(randomBytes(16));
}

export function sessionKeyToHex(k: Uint8Array): string {
  return bytesToHex(k);
}
export function sessionKeyFromHex(h: string): Uint8Array {
  return new Uint8Array((h.match(/.{2}/g) ?? []).map((x) => parseInt(x, 16)));
}
