import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { randomBytes } from '../utils/random';

const SALT = new TextEncoder().encode('lora-chat-v1');

/** 生成 32 字节共享种子（配对用） */
export function generateSeed(): Uint8Array {
  return randomBytes(32);
}

/** 从种子 + nonce 派生密钥（HKDF-SHA256），不依赖计数器/时间 */
export function deriveKey(seed: Uint8Array, nonce: Uint8Array): Uint8Array {
  return hkdf(sha256, seed, SALT, nonce, 32);
}

export const seedToHex = (b: Uint8Array): string => bytesToHex(b);
export const hexToSeed = (h: string): Uint8Array => hexToBytes(h);
