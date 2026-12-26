import { encrypt, decrypt, EncryptedBox } from '../crypto/cipher';
import { hexToSeed } from '../crypto/keys';

/** 一条消息的线上格式（无网传输时就是这一串文本，将来由蓝牙/无线电搬运） */
export interface WireMessage {
  v: number;          // 协议版本
  from: string;       // 发送者标识
  seq: number;        // 发送方递增序号（仅用于防重放，不参与密钥派生）
  body: EncryptedBox; // 加密正文
}

/** 把明文打包成可传输的密文串 */
export function packMessage(seedHex: string, from: string, seq: number, plaintext: string): string {
  const body = encrypt(hexToSeed(seedHex), plaintext);
  const msg: WireMessage = { v: 1, from, seq, body };
  return JSON.stringify(msg);
}

/** 把收到的密文串解包成明文 */
export function unpackMessage(seedHex: string, wire: string): { from: string; seq: number; text: string } {
  const msg = JSON.parse(wire) as WireMessage;
  const text = decrypt(hexToSeed(seedHex), msg.body.nonce, msg.body.ciphertext);
  return { from: msg.from, seq: msg.seq, text };
}
