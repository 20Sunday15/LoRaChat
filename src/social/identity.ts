import { bytesToHex } from '@noble/hashes/utils';
import * as SecureStore from 'expo-secure-store';
import { randomBytes } from '../utils/random';

// 去掉了易混淆的 I/O/0/1，好友码共 32 字符可用
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 我的好友码（6 位），首次启动生成并持久化，永不变化 */
export async function getMyCode(): Promise<string> {
  try {
    const code = await SecureStore.getItemAsync('lora-code');
    if (code) return code;
  } catch {}
  const code = genCode();
  try { await SecureStore.setItemAsync('lora-code', code); } catch {}
  return code;
}

/** 我的固定 salt（加好友时交换，用于派生双方会话密钥） */
export async function getMySalt(): Promise<string> {
  try {
    const salt = await SecureStore.getItemAsync('lora-salt');
    if (salt) return salt;
  } catch {}
  const salt = bytesToHex(randomBytes(16));
  try { await SecureStore.setItemAsync('lora-salt', salt); } catch {}
  return salt;
}

function genCode(): string {
  const b = randomBytes(6);
  let s = '';
  for (let i = 0; i < 6; i++) s += CHARS[b[i] % CHARS.length];
  return s;
}
