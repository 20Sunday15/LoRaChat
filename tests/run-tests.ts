/**
 * LoRaChat 回归测试：加密 / 纠错 / 分片全链路
 * 跑法：npx tsx tests/run-tests.ts
 */
import { encrypt, decrypt } from '../src/crypto/cipher';
import { generateSeed } from '../src/crypto/keys';
import { rsEncode, rsDecode } from '../src/codec/reedSolomon';
import { fragmentAndEncode, reassemble } from '../src/protocol/fragment';

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean) {
  if (ok) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name); }
}

console.log('=== 1. 加密（AES-256-GCM + 浮动密钥）===');
const seed = generateSeed();
const msg = '邯郸到别墅区的加密短信测试';
const box = encrypt(seed, msg);
check('正确密钥解密还原', decrypt(seed, box.nonce, box.ciphertext) === msg);

const b1 = encrypt(seed, '第1条（丢了）');
const b2 = encrypt(seed, '第2条（也丢了）');
const b3 = encrypt(seed, '第3条（收到）');
check('丢2条后第3条照样解密（不靠计数器）', decrypt(seed, b3.nonce, b3.ciphertext) === '第3条（收到）');
check('每条消息 nonce 不同（浮动密钥）', b1.nonce !== b2.nonce && b2.nonce !== b3.nonce);

let tamperCaught = false;
try {
  const tampered = box.ciphertext.slice(0, -2) + (box.ciphertext.endsWith('00') ? '01' : '00');
  decrypt(seed, box.nonce, tampered);
} catch { tamperCaught = true; }
check('篡改密文被拦截', tamperCaught);

console.log('=== 2. Reed-Solomon 纠错 ===');
const k = 6, L = 16, m = 3;
const text = 'ReedSolomon 测试消息'.repeat(3);
const bytes = new TextEncoder().encode(text);
const buf = new Uint8Array(k * L);
buf.set(bytes);
const shards: Uint8Array[] = [];
for (let j = 0; j < k; j++) shards.push(buf.slice(j * L, (j + 1) * L));
const all = rsEncode(shards, m);
check('编码出 k+m 片', all.length === k + m);

const lost = new Set([0, 3, 5]); // 丢满 3 片，全是数据片
const rec = all.map((data, index) => ({ index, data })).filter((s) => !lost.has(s.index));
const out = rsDecode(rec, k, k + m);
const merged = new Uint8Array(k * L);
out.forEach((s, j) => merged.set(s, j * L));
check('丢满3片全数据片也恢复', new TextDecoder().decode(merged.slice(0, bytes.length)) === text);

console.log('=== 3. 分片协议端到端 ===');
const longText = '这是一条很长的加密消息，通过 LoRa 分片传输，路上会丢片，但 Reed-Solomon 纠错码能把它完整恢复。'.repeat(6);
const longBox = encrypt(seed, longText);
const frags = fragmentAndEncode(longBox.ciphertext, 4);
check('长密文切成多片', frags.length > 4);

const lost2 = new Set([0, 2, 5, 9]);
let received = frags.filter((f) => !lost2.has(f.shardIndex)).sort(() => Math.random() - 0.5);
const recoveredCipher = reassemble(received);
check('丢4片乱序仍恢复密文', recoveredCipher === longBox.ciphertext);
check('恢复后解密还原原文', decrypt(seed, longBox.nonce, recoveredCipher) === longText);

console.log('');
console.log(pass + ' 通过, ' + fail + ' 失败');
if (fail > 0) process.exit(1);
