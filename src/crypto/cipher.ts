import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { deriveKey } from './keys';
import { randomBytes } from '../utils/random';

/** 加密后的一箱消息（线上格式，不含明文） */
export interface EncryptedBox {
  nonce: string;
  ciphertext: string;
}

/** AES-256-GCM 加密；密钥由 seed + 随机 nonce 派生 */
export function encrypt(seed: Uint8Array, plaintext: string): EncryptedBox {
  const nonce = randomBytes(12);
  const key = deriveKey(seed, nonce);
  const cipher = gcm(key, nonce);
  const ct = cipher.encrypt(new TextEncoder().encode(plaintext));
  return { nonce: bytesToHex(nonce), ciphertext: bytesToHex(ct) };
}

/** AES-256-GCM 解密；密钥不对或密文被篡改会抛异常 */
export function decrypt(seed: Uint8Array, nonceHex: string, ciphertextHex: string): string {
  const nonce = hexToBytes(nonceHex);
  const key = deriveKey(seed, nonce);
  const cipher = gcm(key, nonce);
  const pt = cipher.decrypt(hexToBytes(ciphertextHex));
  return new TextDecoder().decode(pt);
}
