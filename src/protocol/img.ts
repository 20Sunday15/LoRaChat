import { bytesToHex } from '@noble/hashes/utils.js';
import { randomBytes } from '../utils/random';
import { fragmentAndEncode, reassemble, Fragment } from './fragment';
import { encrypt } from '../crypto/cipher';

/** 图片发送准备：加密 + RS 分片，返回 imgId 和所有分片 */
export interface ImgSend {
  imgId: string;
  nonce: string;
  frags: Fragment[];
}

export function prepareImage(seed: Uint8Array, imgB64: string, parity: number): ImgSend {
  const box = encrypt(seed, imgB64);
  const frags = fragmentAndEncode(box.ciphertext, parity);
  return { imgId: bytesToHex(randomBytes(6)), nonce: box.nonce, frags };
}

/** 图片接收器：按 imgId 收集分片，集齐后返回 { nonce, ciphertext }（交给解密） */
export class ImgCollector {
  private map = new Map<string, { nonce: string; frags: Map<number, Fragment> }>();

  add(imgId: string, nonce: string, fragment: Fragment): { nonce: string; ciphertext: string } | null {
    let p = this.map.get(imgId);
    if (!p) { p = { nonce, frags: new Map() }; this.map.set(imgId, p); }
    p.frags.set(fragment.shardIndex, fragment);
    if (p.frags.size >= fragment.dataShards) {
      const frags = Array.from(p.frags.values());
      this.map.delete(imgId);
      return { nonce: p.nonce, ciphertext: reassemble(frags) };
    }
    return null;
  }
}
