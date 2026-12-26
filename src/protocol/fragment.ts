import { rsEncode, rsDecode } from '../codec/reedSolomon';
import { randomBytes, bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

// LoRa 单包约 255 字节，留出头和 base64 开销，每片数据上限取保守值
const MAX_SHARD = 180;

/** 一个可分片传输的分片（线上单位，乱序/丢失都不怕） */
export interface Fragment {
  msgId: string;      // 同一条消息的所有分片共用一个 ID
  dataShards: number; // k（数据片数）
  totalShards: number;// k + m（总片数）
  shardIndex: number; // 0..totalShards-1
  dataLength: number; // 原始密文字节数（去补零用）
  payload: string;    // 本片内容（hex）
}

/** 把密文串（hex）切成 k 片 + m 冗余片，返回全部 k+m 个分片 */
export function fragmentAndEncode(cipherHex: string, parity: number): Fragment[] {
  const bytes = hexToBytes(cipherHex);
  const k = Math.max(1, Math.ceil(bytes.length / MAX_SHARD));
  const L = Math.ceil(bytes.length / k); // 统一每片长度（RS 要求等长）
  const buf = new Uint8Array(k * L);
  buf.set(bytes);

  const dataShards: Uint8Array[] = [];
  for (let j = 0; j < k; j++) dataShards.push(buf.slice(j * L, (j + 1) * L));

  const encoded = rsEncode(dataShards, parity);
  const msgId = bytesToHex(randomBytes(8));

  return encoded.map((shard, i) => ({
    msgId,
    dataShards: k,
    totalShards: k + parity,
    shardIndex: i,
    dataLength: bytes.length,
    payload: bytesToHex(shard),
  }));
}

/** 从收到的分片（任意 ≥k 片、乱序也行）恢复出完整密文串 */
export function reassemble(fragments: Fragment[]): string {
  const k = fragments[0].dataShards;
  const total = fragments[0].totalShards;
  const received = fragments.map((f) => ({ index: f.shardIndex, data: hexToBytes(f.payload) }));
  const recovered = rsDecode(received, k, total);

  const L = recovered[0].length;
  const out = new Uint8Array(k * L);
  recovered.forEach((s, j) => out.set(s, j * L));
  return bytesToHex(out.slice(0, fragments[0].dataLength));
}
